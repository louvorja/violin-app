"use strict";

/**
 * Vídeo local que não morre no meio por causa de um trecho danificado.
 *
 * O Chromium encerra o `<video>` inteiro no primeiro pacote que o decodificador
 * recusa, e o elemento de som da janela principal — que também decodifica o
 * vídeo — morre junto. Daqui saem as duas peças para isso não acontecer:
 *
 * - o índice de quadros-chave, para a imagem recomeçar logo depois do dano;
 * - a visão só de áudio (`?lj_track=audio` no protocolo), em que o tipo de cada
 *   `trak` de vídeo vira `free`: o som não decodifica imagem e segue até o fim.
 */

const fs = require("node:fs");
const path = require("node:path");
const { readVideoIndex, Mp4VideoUnsupported } = require("./mp4VideoIndex.js");

const AUDIO_TRACK_PARAM = "lj_track";
const FREE = Buffer.from("free", "latin1");
const MAX_CACHED = 64;
const MAX_URL_LENGTH = 4096;

/** caminho → { size, mtimeMs, result: Promise } */
const _cache = new Map();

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

/** O pedido é da visão só de áudio? */
function wantsAudioOnly(requestUrl) {
  try {
    return new URL(requestUrl).searchParams.get(AUDIO_TRACK_PARAM) === "audio";
  } catch {
    return false;
  }
}

/**
 * Troca o tipo das caixas `trak` de vídeo por `free` nos bytes entregues.
 * `null` quando o arquivo não tem uma visão só de áudio que toque.
 *
 * @param {string} caminho
 * @param {{ size: number, mtimeMs: number }} stat
 * @returns {Promise<{ waitFor: () => null, apply: (chunk: Buffer, pos: number) => void } | null>}
 */
async function audioOnlyView(caminho, stat) {
  const index = await _inspectFile(path.normalize(caminho), stat);
  if (!index.ok || !index.playableAudio) return null;
  const offsets = index.videoTrakTypeOffsets;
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
 * @param {Electron.IpcMain} ipcMain
 * @param {(url: string) => Promise<string | null>} filePathForUrl
 */
function registerIpc(ipcMain, filePathForUrl) {
  ipcMain.handle("videoResilience:inspect", async (_event, url) => {
    if (typeof url !== "string" || !url || url.length > MAX_URL_LENGTH) {
      return { ok: false, reason: "invalid_url" };
    }
    const caminho = await filePathForUrl(url);
    if (!caminho) return { ok: false, reason: "not_local" };
    return inspect(caminho);
  });
}

module.exports = { inspect, wantsAudioOnly, audioOnlyView, registerIpc, AUDIO_TRACK_PARAM };
