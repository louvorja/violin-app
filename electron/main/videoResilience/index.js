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
 * - o reparo virtual (`?lj_fix=1`): o renderer acha os GOPs que o decodificador
 *   do player recusa e o ffmpeg regrava só eles; o arquivo do usuário não muda,
 *   e o protocolo o entrega seguido de um anexo com os quadros regravados.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { readVideoIndex, readVideoLayout, Mp4VideoUnsupported } = require("./mp4VideoIndex.js");
const { repairVideo } = require("./repair.js");

const AUDIO_TRACK_PARAM = "lj_track";
const REPAIRED_PARAM = "lj_fix";
const FREE = Buffer.from("free", "latin1");
const MAX_CACHED = 64;
const MAX_URL_LENGTH = 4096;
const MAX_GOPS = 10_000;
const FFMPEG_TIMEOUT_MS = 10 * 60_000;
const VERDICT_VERSION = 1;

/** caminho → { size, mtimeMs, result: Promise } */
const _cache = new Map();
/** caminho → veredito gravado (limpo ou reparado) */
const _verdicts = new Map();
let _repairDir = null;
let _ffmpeg = null;
let _repairQueue = Promise.resolve();

/**
 * @param {{ repairDir: () => string, ffmpeg: () => { ensure: Function, spawn: Function, killTree: Function } }} opts
 */
function configure({ repairDir, ffmpeg }) {
  _repairDir = repairDir;
  _ffmpeg = ffmpeg;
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

/** O pedido aceita o arquivo reparado? Só quem abriu depois do reparo pede — trocar no meio misturaria bytes. */
function wantsRepaired(requestUrl) {
  return _param(requestUrl, REPAIRED_PARAM) === "1";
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
    if (!side || side.size !== meta.sidecarSize) return null;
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

/** `{ verdict: "clean" | "repaired" | null }` do arquivo como ele está agora. */
async function state(caminho) {
  caminho = path.normalize(caminho);
  const stat = await _stat(caminho);
  if (!stat) return { ok: false, reason: "not_found" };
  const meta = await _verdict(caminho, stat);
  return { ok: true, verdict: meta?.verdict ?? null };
}

async function markClean(caminho) {
  caminho = path.normalize(caminho);
  const stat = await _stat(caminho);
  if (!stat || !_repairDir) return { ok: false, reason: stat ? "unavailable" : "not_found" };
  await _writeVerdict(caminho, { v: VERDICT_VERSION, verdict: "clean", size: stat.size, mtimeMs: stat.mtimeMs, at: Date.now() });
  return { ok: true };
}

/**
 * O arquivo reparado, como o protocolo o entrega: o original (com o `moov`
 * antigo virado `free`) seguido do anexo. `null` sem reparo válido.
 */
async function repairedView(caminho, stat) {
  caminho = path.normalize(caminho);
  const meta = await _verdict(caminho, stat);
  if (meta?.verdict !== "repaired") return null;
  return {
    size: stat.size + meta.sidecarSize,
    originalSize: stat.size,
    sidecarPath: _sidecarPath(caminho),
    videoTrakTypeOffset: meta.videoTrakTypeOffset,
    patch: _patcher([meta.moovTypeOffset]),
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
      while (done < length) {
        const at = position + done;
        const inOriginal = at < view.originalSize;
        const fh = inOriginal ? original : sidecar;
        const from = inOriginal ? at : at - view.originalSize;
        const max = inOriginal ? Math.min(length - done, view.originalSize - at) : length - done;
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

function _runFfmpeg(runner, ffmpegPath) {
  return (args) =>
    new Promise((resolve, reject) => {
      let child;
      try {
        child = runner.spawn(ffmpegPath, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
      } catch (error) {
        reject(error);
        return;
      }
      let stderr = "";
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      const timer = setTimeout(() => {
        runner.killTree(child);
        finish(reject, new Error("ffmpeg_timeout"));
      }, FFMPEG_TIMEOUT_MS);
      child.stderr?.setEncoding?.("utf8");
      child.stderr?.on("data", (chunk) => {
        stderr = (stderr + chunk).slice(-4096);
      });
      child.on("error", (error) => finish(reject, error));
      child.on("close", (code) =>
        code === 0
          ? finish(resolve)
          : finish(reject, Object.assign(new Error(`ffmpeg_exit_${code}`), { stderr }))
      );
    });
}

/**
 * Regrava os GOPs danificados e grava o anexo. Um reparo por vez: o ffmpeg
 * usa dois núcleos e o PC do culto segue livre.
 *
 * @param {string} caminho
 * @param {number[]} gops  índices dos quadros-chave cujos GOPs o decodificador recusou
 */
function repair(caminho, gops) {
  const job = _repairQueue.then(() => _repairNow(path.normalize(caminho), gops));
  _repairQueue = job.catch(() => {});
  return job;
}

async function _repairNow(caminho, gops) {
  if (!_repairDir || !_ffmpeg) return { ok: false, reason: "unavailable" };
  const stat = await _stat(caminho);
  if (!stat) return { ok: false, reason: "not_found" };
  const started = Date.now();
  const runner = _ffmpeg();
  let ffmpegPath;
  try {
    ffmpegPath = await runner.ensure();
  } catch {
    return { ok: false, reason: "ffmpeg_unavailable" };
  }
  const workDir = path.join(_dir(), "work");
  try {
    const result = await repairVideo({ caminho, stat, gops, workDir, runFfmpeg: _runFfmpeg(runner, ffmpegPath) });
    const now = await _stat(caminho);
    if (!now || now.size !== stat.size || now.mtimeMs !== stat.mtimeMs) return { ok: false, reason: "changed" };
    await fs.promises.mkdir(_dir(), { recursive: true });
    const tmp = `${_sidecarPath(caminho)}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, result.sidecar);
    await fs.promises.rename(tmp, _sidecarPath(caminho));
    await _writeVerdict(caminho, {
      v: VERDICT_VERSION,
      verdict: "repaired",
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      sidecarSize: result.sidecar.length,
      moovTypeOffset: result.moovTypeOffset,
      videoTrakTypeOffset: result.videoTrakTypeOffset,
      gops: [...new Set(gops)].sort((a, b) => a - b),
      frames: result.frames,
      at: Date.now(),
    });
    return {
      ok: true,
      frames: result.frames,
      runs: result.runs,
      sidecar_bytes: result.sidecar.length,
      duration_ms: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Mp4VideoUnsupported ? error.reason : String(error?.message || "repair_failed").slice(0, 80),
    };
  }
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
  handle("videoResilience:repair", (caminho, gops) => {
    if (!Array.isArray(gops) || !gops.length || gops.length > MAX_GOPS || !gops.every(Number.isInteger)) {
      return { ok: false, reason: "invalid_gops" };
    }
    return repair(caminho, gops);
  });
}

module.exports = {
  configure,
  inspect,
  state,
  markClean,
  repair,
  scanPlan,
  wantsAudioOnly,
  wantsRepaired,
  audioOnlyView,
  repairedView,
  openRepaired,
  registerIpc,
  AUDIO_TRACK_PARAM,
  REPAIRED_PARAM,
};
