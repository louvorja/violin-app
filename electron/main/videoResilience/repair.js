"use strict";

/**
 * Reparo de um vídeo com trechos que o decodificador recusa, sem converter o
 * arquivo: só os GOPs danificados são decodificados pelo ffmpeg — que oculta o
 * dano como o mpv, com a mesma libavcodec — e regravados com o mesmo número de
 * quadros. O resultado é o anexo do reparo virtual (ver `repairSidecar.js`).
 */

const fs = require("node:fs");
const path = require("node:path");
const { readVideoLayout, Mp4VideoUnsupported } = require("./mp4VideoIndex.js");
const { buildSidecar } = require("./repairSidecar.js");

/** Dois núcleos: o PC segue livre e o pico de memória fica perto de 180 MB num 1080p. */
const FFMPEG_THREADS = "2";
const PROFILES = { 66: "baseline", 77: "main", 100: "high" };

/** GOPs (índices de quadro-chave) em trechos contínuos `[primeiro, depois do último)`. */
function gopRuns(gops, syncCount) {
  const sorted = [...new Set(gops)].filter((g) => Number.isInteger(g) && g >= 0 && g < syncCount).sort((a, b) => a - b);
  const runs = [];
  for (const g of sorted) {
    const last = runs[runs.length - 1];
    if (last && last[1] === g) last[1] = g + 1;
    else runs.push([g, g + 1]);
  }
  return runs;
}

async function _readSamples(file, offsets, sizes, from, to) {
  const fh = await fs.promises.open(file, "r");
  try {
    const out = [];
    for (let i = from; i < to; i++) {
      const buf = Buffer.alloc(sizes[i]);
      const { bytesRead } = await fh.read(buf, 0, sizes[i], offsets[i]);
      if (bytesRead !== sizes[i]) throw new Mp4VideoUnsupported("sample_truncated");
      out.push(buf);
    }
    return out;
  } finally {
    await fh.close().catch(() => {});
  }
}

/** SPS/PPS do `avcC` como NALs com prefixo de tamanho, para voltar a valer em banda. */
function _parameterSetsInBand(codec) {
  return Buffer.concat(
    codec.parameterSets.map((nal) => {
      const len = Buffer.alloc(codec.lengthSize);
      len.writeUIntBE(nal.length, 0, codec.lengthSize);
      return Buffer.concat([len, nal]);
    })
  );
}

/**
 * @param {{
 *   caminho: string,
 *   stat: { size: number },
 *   gops: number[],
 *   workDir: string,
 *   runFfmpeg: (args: string[]) => Promise<void>,
 * }} opts
 * @returns {Promise<{ sidecar: Buffer, moovTypeOffset: number, videoTrakTypeOffset: number, frames: number, runs: number }>}
 */
async function repairVideo({ caminho, stat, gops, workDir, runFfmpeg }) {
  const layout = await readVideoLayout(caminho, stat.size);
  const { codec } = layout;
  if (!codec) throw new Mp4VideoUnsupported("codec");
  if (codec.lengthSize !== 4) throw new Mp4VideoUnsupported("nal_length");
  const profile = PROFILES[codec.profile];
  if (!profile) throw new Mp4VideoUnsupported("profile");
  if (!layout.frameDelta) throw new Mp4VideoUnsupported("frame_rate");
  const runs = gopRuns(gops, layout.sync.length);
  if (!runs.length) throw new Mp4VideoUnsupported("no_gops");
  await fs.promises.mkdir(workDir, { recursive: true });

  const replaced = new Map();
  const newCts = new Map();
  let frames = 0;
  for (const [ga, gb] of runs) {
    const a = layout.sync[ga];
    const b = gb < layout.sync.length ? layout.sync[gb] : layout.count;
    const n = b - a;
    const tmp = path.join(workDir, `trecho-${process.pid}-${Date.now()}-${ga}.mp4`);
    try {
      await runFfmpeg([
        "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
        "-threads", FFMPEG_THREADS,
        "-ss", layout.keyframeTimes[ga].toFixed(6),
        "-i", caminho,
        "-map", "0:v:0", "-an", "-sn", "-dn",
        "-frames:v", String(n),
        "-c:v", "libx264", "-threads", FFMPEG_THREADS,
        "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-profile:v", profile,
        // SPS/PPS em cada IDR e sem B-frames: a ordem de decodificação é a de exibição.
        "-x264-params", `repeat-headers=1:keyint=${n}:min-keyint=${n}:scenecut=0:bframes=0`,
        "-fps_mode", "cfr", "-r", `${layout.timescale}/${layout.frameDelta}`,
        "-f", "mp4", tmp,
      ]);
      const out = await readVideoLayout(tmp, (await fs.promises.stat(tmp)).size);
      if (out.count !== n) throw new Mp4VideoUnsupported("frame_count");
      if (out.codec?.lengthSize !== codec.lengthSize) throw new Mp4VideoUnsupported("nal_length");
      const samples = await _readSamples(tmp, out.offsets, out.sizes, 0, n);
      // Mesmos instantes de exibição do trecho original, agora em ordem.
      const pts = [];
      for (let i = a; i < b; i++) pts.push(layout.dts[i] + (layout.cts ? layout.cts[i] : 0));
      pts.sort((x, y) => x - y);
      for (let j = 0; j < n; j++) {
        replaced.set(a + j, samples[j]);
        newCts.set(a + j, pts[j] - layout.dts[a + j]);
      }
      frames += n;
    } finally {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
    // O trecho regravado trouxe outro SPS/PPS; o quadro-chave seguinte volta ao original.
    if (b < layout.count) {
      const [next] = await _readSamples(caminho, layout.offsets, layout.sizes, b, b + 1);
      replaced.set(b, Buffer.concat([_parameterSetsInBand(codec), next]));
    }
  }

  const { sidecar, videoTrakTypeOffset } = buildSidecar(layout, replaced, newCts);
  return { sidecar, moovTypeOffset: layout.moovPos + 4, videoTrakTypeOffset, frames, runs: runs.length };
}

module.exports = { repairVideo, gopRuns };
