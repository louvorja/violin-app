"use strict";

/**
 * Vídeo local que não morre no meio por causa de um trecho danificado.
 *
 * O Chromium encerra o `<video>` inteiro no primeiro pacote que o decodificador
 * recusa, e o elemento de som da janela principal — que também decodifica o
 * vídeo — morre junto. Daqui saem as peças para isso não acontecer:
 *
 * - o índice de quadros-chave, para a imagem recomeçar logo depois do dano;
 * - a visão só de áudio (`?lj_track=audio` no protocolo), em que o tipo de cada
 *   `trak` de vídeo vira `free`: o som não decodifica imagem e segue até o fim;
 * - o reparo virtual (`?lj_fix=<revisão>`): o renderer acha os GOPs que o
 *   decodificador do player recusa e os regrava com o próprio WebCodecs; aqui só
 *   se monta o anexo. O arquivo do usuário não muda: o protocolo o entrega
 *   seguido do anexo com os quadros regravados.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { readVideoIndex, readVideoLayout, Mp4VideoUnsupported } = require("./mp4VideoIndex.js");
const { buildRevision } = require("./repairSidecar.js");

const AUDIO_TRACK_PARAM = "lj_track";
const REPAIRED_PARAM = "lj_fix";
const FREE = Buffer.from("free", "latin1");
const MAX_CACHED = 64;
const MAX_URL_LENGTH = 4096;
const MAX_RUNS = 1000;
/** Teto do que o renderer manda numa revisão: quadros regravados de trechos danificados, não o vídeo. */
const MAX_REVISION_BYTES = 512 * 1024 * 1024;
const VERDICT_VERSION = 2;

/** caminho → { size, mtimeMs, result: Promise } */
const _cache = new Map();
/** caminho → veredito gravado (limpo ou reparado) */
const _verdicts = new Map();
let _repairDir = null;
/** caminho → fila das gravações de revisão daquele arquivo */
const _writes = new Map();
/** caminho → { size, mtimeMs, layout: Promise } */
const _layouts = new Map();

/** @param {{ repairDir: () => string }} opts */
function configure({ repairDir }) {
  _repairDir = repairDir;
}

/** Pasta dos vereditos e anexos; o perfil só fica definido depois do boot. */
function _dir() {
  return _repairDir ? _repairDir() : null;
}

function _inspectFile(caminho, stat) {
  const known = _cache.get(caminho);
  if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) return known.result;
  const result = readVideoIndex(caminho, stat.size).then(
    (index) => ({ ok: true, ...index }),
    (error) => ({
      ok: false,
      reason: error instanceof Mp4VideoUnsupported ? error.reason : "read_failed",
    })
  );
  _cache.delete(caminho);
  _cache.set(caminho, { size: stat.size, mtimeMs: stat.mtimeMs, result });
  if (_cache.size > MAX_CACHED) _cache.delete(_cache.keys().next().value);
  return result;
}

async function _stat(caminho) {
  try {
    const stat = await fs.promises.stat(caminho);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} caminho
 * @returns {Promise<{ ok: true, keyframes: number[] | null, audioOnly: boolean } | { ok: false, reason: string }>}
 */
async function inspect(caminho) {
  caminho = path.normalize(caminho);
  let stat;
  try {
    stat = await fs.promises.stat(caminho);
  } catch {
    return { ok: false, reason: "not_found" };
  }
  if (!stat.isFile()) return { ok: false, reason: "not_file" };
  const index = await _inspectFile(caminho, stat);
  if (!index.ok) return index;
  return { ok: true, keyframes: index.keyframes, audioOnly: index.playableAudio };
}

function _param(requestUrl, name) {
  try {
    return new URL(requestUrl).searchParams.get(name);
  } catch {
    return null;
  }
}

/** O pedido é da visão só de áudio? */
function wantsAudioOnly(requestUrl) {
  return _param(requestUrl, AUDIO_TRACK_PARAM) === "audio";
}

/**
 * A revisão do reparo que o pedido quer, ou `null`. Cada `<video>` fica na revisão
 * com que abriu: o `moov` que ele leu só vale para os bytes daquela revisão.
 */
function repairedRevision(requestUrl) {
  const raw = _param(requestUrl, REPAIRED_PARAM);
  const rev = raw && /^\d{1,6}$/.test(raw) ? Number(raw) : 0;
  return rev >= 1 ? rev : null;
}

function _patcher(offsets) {
  return {
    waitFor: () => null,
    apply(chunk, pos) {
      for (const at of offsets) {
        for (let i = 0; i < FREE.length; i++) {
          const k = at + i - pos;
          if (k >= 0 && k < chunk.length) chunk[k] = FREE[i];
        }
      }
    },
  };
}

/**
 * Troca o tipo das caixas `trak` de vídeo por `free` nos bytes entregues.
 * `null` quando o arquivo não tem uma visão só de áudio que toque. Com o reparo
 * virtual, a trilha de vídeo que vale é a do `moov` novo, no anexo.
 *
 * @param {string} caminho
 * @param {{ size: number, mtimeMs: number }} stat
 * @param {{ videoTrakTypeOffset: number } | null} [repaired]
 */
async function audioOnlyView(caminho, stat, repaired = null) {
  const index = await _inspectFile(path.normalize(caminho), stat);
  if (!index.ok || !index.playableAudio) return null;
  return _patcher(repaired ? [repaired.videoTrakTypeOffset] : index.videoTrakTypeOffsets);
}

// ---------------------------------------------------------------------------
// Vereditos e reparo virtual
// ---------------------------------------------------------------------------

function _key(caminho) {
  return crypto.createHash("sha1").update(path.normalize(caminho)).digest("hex").slice(0, 24);
}

function _metaPath(caminho) {
  return path.join(_dir(), `${_key(caminho)}.json`);
}

function _sidecarPath(caminho) {
  return path.join(_dir(), `${_key(caminho)}.bin`);
}

async function _verdict(caminho, stat) {
  if (!_repairDir) return null;
  let meta = _verdicts.get(caminho);
  if (meta === undefined) {
    try {
      meta = JSON.parse(await fs.promises.readFile(_metaPath(caminho), "utf8"));
    } catch {
      meta = null;
    }
    _verdicts.set(caminho, meta);
  }
  if (!meta || meta.v !== VERDICT_VERSION || meta.size !== stat.size || meta.mtimeMs !== stat.mtimeMs) return null;
  if (meta.verdict === "repaired") {
    const side = await _stat(_sidecarPath(caminho));
    if (!side || side.size < meta.sidecarSize) return null;
  }
  return meta;
}

async function _writeVerdict(caminho, meta) {
  await fs.promises.mkdir(_dir(), { recursive: true });
  const tmp = `${_metaPath(caminho)}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(meta));
  await fs.promises.rename(tmp, _metaPath(caminho));
  _verdicts.set(caminho, meta);
}

/** Uma gravação por vez por arquivo: duas revisões ao mesmo tempo disputariam o fim do anexo. */
function _serial(caminho, fn) {
  const job = (_writes.get(caminho) || Promise.resolve()).then(fn);
  const tail = job.catch(() => {});
  _writes.set(caminho, tail);
  tail.then(() => {
    if (_writes.get(caminho) === tail) _writes.delete(caminho);
  });
  return job;
}

function _layoutFor(caminho, stat) {
  const known = _layouts.get(caminho);
  if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) return known.layout;
  const layout = readVideoLayout(caminho, stat.size);
  _layouts.set(caminho, { size: stat.size, mtimeMs: stat.mtimeMs, layout });
  layout.catch(() => _layouts.delete(caminho));
  return layout;
}

/**
 * `{ verdict: "clean" | "repaired" | null, revision, complete }` do arquivo como ele está agora.
 * `complete: false` é um reparo ao vivo interrompido: ainda falta varrer parte do arquivo.
 */
async function state(caminho) {
  caminho = path.normalize(caminho);
  const stat = await _stat(caminho);
  if (!stat) return { ok: false, reason: "not_found" };
  const meta = await _verdict(caminho, stat);
  return {
    ok: true,
    verdict: meta?.verdict ?? null,
    revision: meta?.verdict === "repaired" ? meta.rev : null,
    complete: meta ? meta.verdict === "clean" || meta.complete === true : false,
  };
}

function markClean(caminho) {
  caminho = path.normalize(caminho);
  return _serial(caminho, async () => {
    const stat = await _stat(caminho);
    if (!stat || !_repairDir) return { ok: false, reason: stat ? "unavailable" : "not_found" };
    await _writeVerdict(caminho, { v: VERDICT_VERSION, verdict: "clean", size: stat.size, mtimeMs: stat.mtimeMs, at: Date.now() });
    return { ok: true };
  });
}

/** Trechos que o renderer mandou, conferidos contra o índice do arquivo. */
function _validRuns(runs, layout) {
  if (!Array.isArray(runs) || !runs.length || runs.length > MAX_RUNS) return null;
  const sync = new Set(layout.sync);
  let bytes = 0;
  let lastEnd = -1;
  const out = [];
  for (const run of [...runs].sort((x, y) => (x?.a ?? 0) - (y?.a ?? 0))) {
    const { a, b, samples } = run || {};
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b > layout.count) return null;
    if (a < lastEnd || !sync.has(a) || (b < layout.count && !sync.has(b))) return null;
    if (!Array.isArray(samples) || samples.length !== b - a) return null;
    const buffers = [];
    for (const s of samples) {
      if (!(s instanceof Uint8Array) || s.length < 5) return null;
      bytes += s.length;
      buffers.push(Buffer.from(s.buffer, s.byteOffset, s.length));
    }
    if (bytes > MAX_REVISION_BYTES) return null;
    lastEnd = b;
    out.push({ a, b, samples: buffers });
  }
  return out;
}

/**
 * Grava uma revisão do reparo com TODOS os trechos regravados até agora (o anexo cresce
 * no fim; as revisões anteriores seguem legíveis para quem ainda as toca).
 *
 * @param {string} caminho
 * @param {{ a: number, b: number, samples: Uint8Array[] }[]} runs
 * @param {{ complete?: boolean }} [opts]  `complete`: a varredura cobriu o arquivo inteiro
 */
function saveRepair(caminho, runs, { complete = false } = {}) {
  caminho = path.normalize(caminho);
  return _serial(caminho, async () => {
    if (!_repairDir) return { ok: false, reason: "unavailable" };
    const stat = await _stat(caminho);
    if (!stat) return { ok: false, reason: "not_found" };
    try {
      const layout = await _layoutFor(caminho, stat);
      if (!layout.codec || layout.codec.lengthSize !== 4) return { ok: false, reason: "codec" };
      const valid = _validRuns(runs, layout);
      if (!valid) return { ok: false, reason: "invalid_runs" };
      const afterRuns = new Map();
      const fh = await fs.promises.open(caminho, "r");
      try {
        for (const { b } of valid) {
          if (b >= layout.count) continue;
          const buf = Buffer.alloc(layout.sizes[b]);
          const { bytesRead } = await fh.read(buf, 0, buf.length, layout.offsets[b]);
          if (bytesRead !== buf.length) return { ok: false, reason: "sample_truncated" };
          afterRuns.set(b, buf);
        }
      } finally {
        await fh.close().catch(() => {});
      }
      const previous = await _verdict(caminho, stat);
      const appendTo = previous?.verdict === "repaired" ? previous : null;
      const sidecarStart = appendTo ? appendTo.sidecarSize : 0;
      const revision = buildRevision(layout, valid, afterRuns, stat.size + sidecarStart);
      await fs.promises.mkdir(_dir(), { recursive: true });
      const side = await fs.promises.open(_sidecarPath(caminho), appendTo ? "r+" : "w");
      try {
        await side.write(revision.sidecar, 0, revision.sidecar.length, sidecarStart);
        await side.truncate(sidecarStart + revision.sidecar.length);
      } finally {
        await side.close().catch(() => {});
      }
      const rev = (appendTo?.rev || 0) + 1;
      const sidecarSize = sidecarStart + revision.sidecar.length;
      await _writeVerdict(caminho, {
        v: VERDICT_VERSION,
        verdict: "repaired",
        complete: complete === true,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        originalMoovTypeOffset: layout.moovPos + 4,
        rev,
        revs: [
          ...(appendTo?.revs || []),
          { rev, end: sidecarSize, moovTypeOffset: revision.moovTypeOffset, videoTrakTypeOffset: revision.videoTrakTypeOffset },
        ],
        sidecarSize,
        runs: valid.map((r) => [r.a, r.b]),
        at: Date.now(),
      });
      return { ok: true, revision: rev, sidecar_bytes: revision.sidecar.length };
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Mp4VideoUnsupported ? error.reason : String(error?.message || "repair_failed").slice(0, 80),
      };
    }
  });
}

/** A varredura terminou sem trecho novo: a revisão gravada já cobre o arquivo inteiro. */
function completeRepair(caminho, revision) {
  caminho = path.normalize(caminho);
  return _serial(caminho, async () => {
    const stat = await _stat(caminho);
    if (!stat) return { ok: false, reason: "not_found" };
    const meta = await _verdict(caminho, stat);
    if (meta?.verdict !== "repaired" || meta.rev !== revision) return { ok: false, reason: "stale" };
    if (!meta.complete) await _writeVerdict(caminho, { ...meta, complete: true });
    return { ok: true };
  });
}

/**
 * Uma revisão do arquivo reparado, como o protocolo a entrega: o original (com o `moov`
 * antigo virado `free`) seguido do anexo até o fim daquela revisão, com os `moov` das
 * revisões anteriores também virados `free`. `null` sem essa revisão.
 */
async function repairedView(caminho, stat, rev) {
  caminho = path.normalize(caminho);
  const meta = await _verdict(caminho, stat);
  if (meta?.verdict !== "repaired" || !Array.isArray(meta.revs)) return null;
  const entry = meta.revs.find((r) => r.rev === rev);
  if (!entry) return null;
  const older = meta.revs.filter((r) => r.rev < rev).map((r) => r.moovTypeOffset);
  return {
    size: stat.size + entry.end,
    originalSize: stat.size,
    sidecarPath: _sidecarPath(caminho),
    videoTrakTypeOffset: entry.videoTrakTypeOffset,
    patch: _patcher([meta.originalMoovTypeOffset, ...older]),
  };
}

/** Leitura do arquivo virtual com a mesma assinatura de `FileHandle.read`. */
async function openRepaired(caminho, view) {
  const original = await fs.promises.open(caminho, "r");
  let sidecar;
  try {
    sidecar = await fs.promises.open(view.sidecarPath, "r");
  } catch (error) {
    await original.close().catch(() => {});
    throw error;
  }
  return {
    async read(buffer, offset, length, position) {
      let done = 0;
      const end = Math.min(position + length, view.size);
      while (position + done < end) {
        const at = position + done;
        const inOriginal = at < view.originalSize;
        const fh = inOriginal ? original : sidecar;
        const from = inOriginal ? at : at - view.originalSize;
        const max = (inOriginal ? Math.min(end, view.originalSize) : end) - at;
        const { bytesRead } = await fh.read(buffer, offset + done, max, from);
        if (bytesRead === 0) break;
        done += bytesRead;
      }
      return { bytesRead: done };
    },
    async close() {
      await Promise.allSettled([original.close(), sidecar.close()]);
    },
  };
}

/**
 * O que o renderer precisa para decodificar o vídeo com o WebCodecs, GOP por
 * GOP: onde está cada amostra, quais são chave e a configuração do H.264.
 */
async function scanPlan(caminho) {
  caminho = path.normalize(caminho);
  const stat = await _stat(caminho);
  if (!stat) return { ok: false, reason: "not_found" };
  let layout;
  try {
    layout = await readVideoLayout(caminho, stat.size);
  } catch (error) {
    return { ok: false, reason: error instanceof Mp4VideoUnsupported ? error.reason : "read_failed" };
  }
  if (!layout.codec) return { ok: false, reason: "codec" };
  return {
    ok: true,
    codec: layout.codec.codecString,
    description: new Uint8Array(layout.codec.description),
    offsets: Array.from(layout.offsets),
    sizes: Array.from(layout.sizes),
    sync: Array.from(layout.sync),
    // Instante de exibição de cada amostra (µs): o reparo devolve os quadros nesta ordem.
    pts: Array.from({ length: layout.count }, (_, i) =>
      Math.round(((layout.dts[i] + (layout.cts ? layout.cts[i] : 0)) / layout.timescale) * 1e6)
    ),
    frameUs: layout.frameDelta ? Math.round((layout.frameDelta / layout.timescale) * 1e6) : 33_333,
  };
}

/**
 * @param {Electron.IpcMain} ipcMain
 * @param {(url: string) => Promise<string | null>} filePathForUrl
 */
function registerIpc(ipcMain, filePathForUrl) {
  const local = async (url) => {
    if (typeof url !== "string" || !url || url.length > MAX_URL_LENGTH) return { error: "invalid_url" };
    const caminho = await filePathForUrl(url);
    return caminho ? { caminho } : { error: "not_local" };
  };
  const handle = (name, fn) =>
    ipcMain.handle(name, async (_event, url, ...rest) => {
      const target = await local(url);
      return target.error ? { ok: false, reason: target.error } : fn(target.caminho, ...rest);
    });
  handle("videoResilience:inspect", (caminho) => inspect(caminho));
  handle("videoResilience:state", (caminho) => state(caminho));
  handle("videoResilience:scanPlan", (caminho) => scanPlan(caminho));
  handle("videoResilience:markClean", (caminho) => markClean(caminho));
  handle("videoResilience:saveRepair", (caminho, runs, opts) =>
    saveRepair(caminho, runs, { complete: opts?.complete === true })
  );
  handle("videoResilience:completeRepair", (caminho, revision) =>
    Number.isInteger(revision) ? completeRepair(caminho, revision) : { ok: false, reason: "invalid_revision" }
  );
}

module.exports = {
  configure,
  inspect,
  state,
  markClean,
  saveRepair,
  completeRepair,
  scanPlan,
  wantsAudioOnly,
  repairedRevision,
  audioOnlyView,
  repairedView,
  openRepaired,
  registerIpc,
  AUDIO_TRACK_PARAM,
  REPAIRED_PARAM,
};
