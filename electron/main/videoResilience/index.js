"use strict";

/**
 * Vídeo local com trecho danificado — a parte do desktop que guarda e entrega.
 *
 * Quem decide é o renderer, com o mesmo código no desktop e no navegador
 * (`electron/shared/mp4Video.mjs` + `src/helpers/Video*.ts`): ele lê o MP4 pela
 * própria URL, varre, regrava os trechos e monta cada revisão do anexo. Aqui:
 *
 * - o veredito e o anexo de cada arquivo, em `<perfil>/temp/video-repair/`
 *   (o arquivo do usuário não muda);
 * - a entrega pelo protocolo: `?lj_fix=<revisão>` serve o original seguido do
 *   anexo até o fim daquela revisão, com os `moov` anteriores virados `free`;
 *   `?lj_free=<posições>` vira `free` o tipo dessas caixas (a visão só de áudio
 *   troca o `trak` de vídeo) — só onde os bytes forem mesmo `trak`/`moov`.
 *
 * O web entrega igual pelo service worker do OPFS (`public/opfs-sw.js`).
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  currentRepairMeta,
  repairState,
  cleanRepairMeta,
  appendRepairRevision,
  completeRepairMeta,
} = require("../../shared/mp4Video.mjs");

const REPAIRED_PARAM = "lj_fix";
const FREE_PARAM = "lj_free";
const FREE = Buffer.from("free", "latin1");
const FREEABLE = new Set(["trak", "moov", "free"]);
const MAX_FREES = 16;
const MAX_URL_LENGTH = 4096;

/** caminho → veredito gravado (limpo ou reparado) */
const _verdicts = new Map();
/** caminho → fila das gravações daquele arquivo */
const _writes = new Map();
let _repairDir = null;

/** @param {{ repairDir: () => string }} opts */
function configure({ repairDir }) {
  _repairDir = repairDir;
}

function _dir() {
  return _repairDir ? _repairDir() : null;
}

async function _stat(caminho) {
  try {
    const stat = await fs.promises.stat(caminho);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

function _param(requestUrl, name) {
  try {
    return new URL(requestUrl).searchParams.get(name);
  } catch {
    return null;
  }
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

/** Posições (do arquivo entregue) cujo tipo de caixa o pedido quer como `free`. */
function freedOffsets(requestUrl) {
  const raw = _param(requestUrl, FREE_PARAM);
  if (!raw) return [];
  const out = [];
  for (const part of raw.split(",").slice(0, MAX_FREES)) {
    if (/^\d{1,15}$/.test(part)) out.push(Number(part));
  }
  return out;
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

// ---------------------------------------------------------------------------
// Veredito e anexo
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

const _identity = (stat) => ({ size: stat.size, stamp: stat.mtimeMs });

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
  const side = meta?.verdict === "repaired" ? await _stat(_sidecarPath(caminho)) : null;
  return currentRepairMeta(meta, _identity(stat), side ? side.size : 0);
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

/**
 * O veredito do arquivo como ele está agora. `complete: false` é um reparo ao vivo
 * interrompido: ainda falta varrer parte do arquivo. `revs` traz o que a próxima
 * revisão precisa (onde o anexo termina e onde ficam os `moov` anteriores).
 */
async function state(caminho) {
  caminho = path.normalize(caminho);
  const stat = await _stat(caminho);
  if (!stat) return { ok: false, reason: "not_found" };
  return repairState(await _verdict(caminho, stat), _identity(stat));
}

function markClean(caminho, fileSize) {
  caminho = path.normalize(caminho);
  return _serial(caminho, async () => {
    const stat = await _stat(caminho);
    if (!stat || !_repairDir) return { ok: false, reason: stat ? "unavailable" : "not_found" };
    if (stat.size !== fileSize) return { ok: false, reason: "changed" };
    await _writeVerdict(caminho, cleanRepairMeta(_identity(stat)));
    return { ok: true };
  });
}

/**
 * Acrescenta uma revisão montada pelo renderer: `chunk` vai em `start` do anexo (o fim
 * atual), e a revisão passa a ser servida com `lj_fix=<entry.rev>`.
 *
 * @param {string} caminho
 * @param {{ fileSize: number, start: number, chunk: Uint8Array, complete?: boolean,
 *   entry: { rev: number, end: number, free: number[], moovTypeOffset: number, videoTrakTypeOffset: number } }} revision
 */
function saveRevision(caminho, revision) {
  caminho = path.normalize(caminho);
  return _serial(caminho, async () => {
    if (!_repairDir) return { ok: false, reason: "unavailable" };
    const stat = await _stat(caminho);
    if (!stat) return { ok: false, reason: "not_found" };
    const previous = await _verdict(caminho, stat);
    const next = appendRepairRevision(previous, revision, _identity(stat));
    if (!next.ok) return next;
    const appending = previous?.verdict === "repaired";
    await fs.promises.mkdir(_dir(), { recursive: true });
    const side = await fs.promises.open(_sidecarPath(caminho), appending ? "r+" : "w");
    try {
      await side.write(revision.chunk, 0, revision.chunk.length, revision.start);
      await side.truncate(next.meta.sidecarSize);
    } finally {
      await side.close().catch(() => {});
    }
    await _writeVerdict(caminho, next.meta);
    return { ok: true, revision: next.rev };
  });
}

/** A varredura terminou sem trecho novo: a revisão gravada já cobre o arquivo inteiro. */
function completeRepair(caminho, revision) {
  caminho = path.normalize(caminho);
  return _serial(caminho, async () => {
    const stat = await _stat(caminho);
    if (!stat) return { ok: false, reason: "not_found" };
    const meta = await _verdict(caminho, stat);
    const done = completeRepairMeta(meta, revision);
    if (!done.ok) return done;
    if (done.meta !== meta) await _writeVerdict(caminho, done.meta);
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Entrega
// ---------------------------------------------------------------------------

/** Leitura do original seguido do anexo (até `size`), com a assinatura de `FileHandle.read`. */
async function _openVirtual(caminho, sidecarPath, originalSize, size) {
  const original = await fs.promises.open(caminho, "r");
  let sidecar = null;
  if (sidecarPath) {
    try {
      sidecar = await fs.promises.open(sidecarPath, "r");
    } catch (error) {
      await original.close().catch(() => {});
      throw error;
    }
  }
  return {
    async read(buffer, offset, length, position) {
      let done = 0;
      const end = Math.min(position + length, size);
      while (position + done < end) {
        const at = position + done;
        const inOriginal = at < originalSize;
        const fh = inOriginal ? original : sidecar;
        if (!fh) break;
        const from = inOriginal ? at : at - originalSize;
        const max = (inOriginal ? Math.min(end, originalSize) : end) - at;
        const { bytesRead } = await fh.read(buffer, offset + done, max, from);
        if (bytesRead === 0) break;
        done += bytesRead;
      }
      return { bytesRead: done };
    },
    async close() {
      await Promise.allSettled([original.close(), sidecar?.close()]);
    },
  };
}

/**
 * Como o protocolo entrega este pedido: a revisão do reparo (`lj_fix`) e as caixas a
 * virar `free` (`lj_free`, conferidas no próprio byte). `null` quando o pedido não pede
 * nada disso — o arquivo vai como está.
 *
 * @returns {Promise<{ size: number, open: () => Promise<{ read: Function, close: Function }>, patch: object } | null>}
 */
async function view(caminho, stat, requestUrl) {
  if (typeof requestUrl !== "string" || requestUrl.length > MAX_URL_LENGTH) return null;
  caminho = path.normalize(caminho);
  const rev = repairedRevision(requestUrl);
  const asked = freedOffsets(requestUrl);
  if (!rev && !asked.length) return null;
  const meta = rev ? await _verdict(caminho, stat) : null;
  const entry = meta?.verdict === "repaired" ? meta.revs.find((r) => r.rev === rev) : null;
  const size = stat.size + (entry ? entry.end : 0);
  const sidecarPath = entry ? _sidecarPath(caminho) : null;
  const open = () => _openVirtual(caminho, sidecarPath, stat.size, size);
  const frees = entry ? [...entry.free] : [];
  if (asked.length) {
    const handle = await open();
    try {
      const four = Buffer.alloc(4);
      for (const at of asked) {
        if (at + 4 > size) continue;
        const { bytesRead } = await handle.read(four, 0, 4, at);
        if (bytesRead === 4 && FREEABLE.has(four.toString("latin1"))) frees.push(at);
      }
    } finally {
      await handle.close();
    }
  }
  return { size, open, patch: _patcher(frees) };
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
  handle("videoResilience:state", (caminho) => state(caminho));
  handle("videoResilience:markClean", (caminho, fileSize) => markClean(caminho, fileSize));
  handle("videoResilience:saveRevision", (caminho, revision) => saveRevision(caminho, revision));
  handle("videoResilience:completeRepair", (caminho, revision) =>
    Number.isInteger(revision) ? completeRepair(caminho, revision) : { ok: false, reason: "invalid_revision" }
  );
}

module.exports = {
  configure,
  state,
  markClean,
  saveRevision,
  completeRepair,
  repairedRevision,
  freedOffsets,
  view,
  registerIpc,
  REPAIRED_PARAM,
  FREE_PARAM,
};
