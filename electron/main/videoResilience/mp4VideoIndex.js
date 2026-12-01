"use strict";

/**
 * Índice do vídeo de um MP4/MOV, lido só do `moov`.
 *
 * Diz onde ficam os quadros-chave, em segundos de apresentação — é para onde a
 * imagem salta quando o Chromium recusa um trecho danificado — e onde está o
 * tipo de cada caixa `trak` de vídeo: trocá-lo por `free` (4 bytes, sem mudar
 * tamanho nem posição de nada) entrega ao player uma visão só de áudio do
 * mesmo arquivo.
 */

const fs = require("node:fs");
const {
  readAt,
  topLevelBox,
  boxes,
  child,
  children,
  findPath,
  handler,
  sampleEntry,
  sampleTable,
} = require("../mp4Box.js");

const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAX_SAMPLES = 2_000_000;
/** Áudio que o Chromium decodifica num MP4: sem isto a visão só de áudio ficaria muda. */
const PLAYABLE_AUDIO = new Set(["mp4a", "Opus", ".mp3", "fLaC"]);

class Mp4VideoUnsupported extends Error {
  constructor(reason) {
    super(reason);
    this.name = "Mp4VideoUnsupported";
    this.reason = reason;
  }
}

function _need(box, bytes, reason) {
  if (!box || box.end - box.start < bytes) throw new Mp4VideoUnsupported(reason);
}

function _timescale(buf, box) {
  const version = buf[box.start];
  _need(box, version === 1 ? 24 : 16, "timescale_truncated");
  const scale = buf.readUInt32BE(box.start + (version === 1 ? 20 : 12));
  if (!scale) throw new Mp4VideoUnsupported("timescale_zero");
  return scale;
}

/** Tempo de decodificação de cada amostra, em unidades da mídia. */
function _decodeTimes(buf, stbl, count) {
  const stts = child(buf, stbl, "stts");
  _need(stts, 8, "no_stts");
  const entries = buf.readUInt32BE(stts.start + 4);
  if (stts.start + 8 + entries * 8 > stts.end) throw new Mp4VideoUnsupported("stts_truncated");
  const dts = new Float64Array(count);
  let t = 0;
  let i = 0;
  for (let e = 0; e < entries && i < count; e++) {
    const n = buf.readUInt32BE(stts.start + 8 + e * 8);
    const delta = buf.readUInt32BE(stts.start + 12 + e * 8);
    for (let k = 0; k < n && i < count; k++) {
      dts[i++] = t;
      t += delta;
    }
  }
  if (i !== count) throw new Mp4VideoUnsupported("stts_mismatch");
  return dts;
}

/** Deslocamento de composição (B-frames); versão 1 é com sinal. */
function _compositionOffsets(buf, stbl, count) {
  const ctts = child(buf, stbl, "ctts");
  if (!ctts) return null;
  _need(ctts, 8, "ctts_truncated");
  const signed = buf[ctts.start] === 1;
  const entries = buf.readUInt32BE(ctts.start + 4);
  if (ctts.start + 8 + entries * 8 > ctts.end) throw new Mp4VideoUnsupported("ctts_truncated");
  const offsets = new Float64Array(count);
  let i = 0;
  for (let e = 0; e < entries && i < count; e++) {
    const n = buf.readUInt32BE(ctts.start + 8 + e * 8);
    const at = ctts.start + 12 + e * 8;
    const offset = signed ? buf.readInt32BE(at) : buf.readUInt32BE(at);
    for (let k = 0; k < n && i < count; k++) offsets[i++] = offset;
  }
  return offsets;
}

/**
 * Quanto somar ao tempo da mídia para chegar ao de apresentação, em segundos:
 * edições vazias no começo atrasam; a primeira edição real corta o início
 * (o atraso dos B-frames). É o mesmo cálculo do `pts_time` do ffprobe.
 */
function _editShift(buf, trak, movieScale, mediaScale) {
  const elst = findPath(buf, trak, "edts", "elst");
  if (!elst) return 0;
  _need(elst, 8, "elst_truncated");
  const version = buf[elst.start];
  const entries = buf.readUInt32BE(elst.start + 4);
  const width = version === 1 ? 20 : 12;
  if (elst.start + 8 + entries * width > elst.end) throw new Mp4VideoUnsupported("elst_truncated");
  let empty = 0;
  for (let e = 0; e < entries; e++) {
    const at = elst.start + 8 + e * width;
    const segment = version === 1 ? Number(buf.readBigUInt64BE(at)) : buf.readUInt32BE(at);
    const mediaTime = version === 1 ? Number(buf.readBigInt64BE(at + 8)) : buf.readInt32BE(at + 4);
    if (mediaTime === -1) {
      empty += segment / movieScale;
      continue;
    }
    return empty - mediaTime / mediaScale;
  }
  return empty;
}

function _keyframes(buf, trak, movieScale) {
  const mdhd = findPath(buf, trak, "mdia", "mdhd");
  const stbl = findPath(buf, trak, "mdia", "minf", "stbl");
  if (!mdhd || !stbl) throw new Mp4VideoUnsupported("no_stbl");
  const mediaScale = _timescale(buf, mdhd);
  const stsz = child(buf, stbl, "stsz") || child(buf, stbl, "stz2");
  _need(stsz, 12, "no_stsz");
  const count = buf.readUInt32BE(stsz.start + 8);
  if (count === 0) throw new Mp4VideoUnsupported("no_samples");
  if (count > MAX_SAMPLES) throw new Mp4VideoUnsupported("too_many_samples");

  // Sem `stss`, toda amostra é chave: não há para onde saltar além do quadro seguinte.
  const stss = child(buf, stbl, "stss");
  if (!stss) return null;
  _need(stss, 8, "stss_truncated");
  const syncCount = buf.readUInt32BE(stss.start + 4);
  if (stss.start + 8 + syncCount * 4 > stss.end) throw new Mp4VideoUnsupported("stss_truncated");

  const dts = _decodeTimes(buf, stbl, count);
  const cts = _compositionOffsets(buf, stbl, count);
  const shift = _editShift(buf, trak, movieScale, mediaScale);
  const times = [];
  for (let s = 0; s < syncCount; s++) {
    const sample = buf.readUInt32BE(stss.start + 8 + s * 4) - 1;
    if (sample < 0 || sample >= count) throw new Mp4VideoUnsupported("stss_outside");
    const media = dts[sample] + (cts ? cts[sample] : 0);
    times.push(Math.round((media / mediaScale + shift) * 1e6) / 1e6);
  }
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t !== times[i - 1]);
}

/** Índice do filme, com as trilhas de vídeo e de áudio separadas. */
async function _readMoov(caminho, fileSize) {
  const fh = await fs.promises.open(caminho, "r");
  try {
    const moovBox = await topLevelBox(fh, fileSize, "moov");
    if (!moovBox) throw new Mp4VideoUnsupported("no_moov");
    if (moovBox.size > MAX_MOOV_BYTES) throw new Mp4VideoUnsupported("moov_too_large");
    const buf = await readAt(fh, moovBox.pos, moovBox.size);
    if (buf.length < moovBox.size) throw new Mp4VideoUnsupported("moov_truncated");
    const moov = { start: moovBox.header, end: buf.length };
    if (child(buf, moov, "mvex")) throw new Mp4VideoUnsupported("fragmented");
    const mvhd = child(buf, moov, "mvhd");
    if (!mvhd) throw new Mp4VideoUnsupported("no_mvhd");
    const traks = children(buf, moov, "trak");
    const videoTraks = traks.filter((t) => handler(buf, t) === "vide");
    if (!videoTraks.length) throw new Mp4VideoUnsupported("no_video_track");
    return {
      moovBox,
      buf,
      movieScale: _timescale(buf, mvhd),
      videoTraks,
      audioTraks: traks.filter((t) => handler(buf, t) === "soun"),
    };
  } finally {
    await fh.close().catch(() => {});
  }
}

/**
 * @param {string} caminho
 * @param {number} fileSize
 * @returns {Promise<{ keyframes: number[] | null, videoTrakTypeOffsets: number[], playableAudio: boolean }>}
 */
async function readVideoIndex(caminho, fileSize) {
  const { moovBox, buf, movieScale, videoTraks, audioTraks } = await _readMoov(caminho, fileSize);
  return {
    keyframes: _keyframes(buf, videoTraks[0], movieScale),
    videoTrakTypeOffsets: videoTraks.map((t) => moovBox.pos + t.pos + 4),
    playableAudio:
      audioTraks.length > 0 && audioTraks.every((t) => PLAYABLE_AUDIO.has(sampleEntry(buf, t)?.type)),
  };
}

/** `avcC`: SPS/PPS, tamanho do prefixo de cada NAL e a string de codec do WebCodecs. */
function _avcConfig(buf, trak) {
  const entry = sampleEntry(buf, trak);
  if (!entry || (entry.type !== "avc1" && entry.type !== "avc3")) return null;
  let avcC = null;
  for (const b of boxes(buf, entry.start + 78, entry.end)) if (b.type === "avcC") avcC = b;
  if (!avcC || avcC.end - avcC.start < 7) return null;
  const at = avcC.start;
  const hex = (n) => n.toString(16).padStart(2, "0");
  const parameterSets = [];
  let p = at + 5;
  for (const mask of [0x1f, 0xff]) {
    const n = buf[p++] & mask;
    for (let i = 0; i < n; i++) {
      if (p + 2 > avcC.end) return null;
      const len = buf.readUInt16BE(p);
      if (p + 2 + len > avcC.end) return null;
      parameterSets.push(Buffer.from(buf.subarray(p + 2, p + 2 + len)));
      p += 2 + len;
    }
  }
  return {
    entry: entry.type,
    profile: buf[at + 1],
    lengthSize: (buf[at + 4] & 3) + 1,
    parameterSets,
    codecString: `${entry.type}.${hex(buf[at + 1])}${hex(buf[at + 2])}${hex(buf[at + 3])}`,
    description: Buffer.from(buf.subarray(at, avcC.end)),
  };
}

/**
 * Tudo da trilha de vídeo que a varredura e o reparo precisam: posição, tamanho
 * e tempos de cada amostra, quadros-chave e a configuração do H.264.
 *
 * @param {string} caminho
 * @param {number} fileSize
 */
async function readVideoLayout(caminho, fileSize) {
  const { moovBox, buf, movieScale, videoTraks } = await _readMoov(caminho, fileSize);
  const trak = videoTraks[0];
  const mdia = findPath(buf, trak, "mdia");
  const minf = findPath(buf, trak, "mdia", "minf");
  const stbl = findPath(buf, trak, "mdia", "minf", "stbl");
  const mdhd = findPath(buf, trak, "mdia", "mdhd");
  if (!mdia || !minf || !stbl || !mdhd) throw new Mp4VideoUnsupported("no_stbl");
  const timescale = _timescale(buf, mdhd);
  const { positions, sizes } = sampleTable(buf, trak, fileSize, (reason) => new Mp4VideoUnsupported(reason));
  const count = sizes.length;
  const dts = _decodeTimes(buf, stbl, count);
  const cts = _compositionOffsets(buf, stbl, count);
  const shift = _editShift(buf, trak, movieScale, timescale);
  const stss = child(buf, stbl, "stss");
  if (!stss) throw new Mp4VideoUnsupported("no_stss");
  _need(stss, 8, "stss_truncated");
  const syncCount = buf.readUInt32BE(stss.start + 4);
  if (!syncCount || stss.start + 8 + syncCount * 4 > stss.end) throw new Mp4VideoUnsupported("stss_truncated");
  const sync = new Uint32Array(syncCount);
  const keyframeTimes = new Float64Array(syncCount);
  for (let s = 0; s < syncCount; s++) {
    const sample = buf.readUInt32BE(stss.start + 8 + s * 4) - 1;
    if (sample < 0 || sample >= count || (s > 0 && sample <= sync[s - 1])) {
      throw new Mp4VideoUnsupported("stss_order");
    }
    sync[s] = sample;
    keyframeTimes[s] = Math.round(((dts[sample] + (cts ? cts[sample] : 0)) / timescale + shift) * 1e6) / 1e6;
  }
  const deltas = new Map();
  for (let i = 1; i < count; i++) {
    const d = dts[i] - dts[i - 1];
    deltas.set(d, (deltas.get(d) || 0) + 1);
  }
  const frameDelta = [...deltas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  return {
    fileSize,
    moovPos: moovBox.pos,
    moovBuf: buf,
    boxes: { moov: { pos: 0, start: moovBox.header, end: buf.length }, trak, mdia, minf, stbl },
    timescale,
    count,
    sizes,
    offsets: positions,
    dts,
    cts,
    sync,
    keyframeTimes,
    frameDelta,
    codec: _avcConfig(buf, trak),
  };
}

module.exports = { readVideoIndex, readVideoLayout, Mp4VideoUnsupported };
