"use strict";

/**
 * Nome sugerido no "Salvar como" de qualquer exportação do app.
 *
 * O nome vem do renderer (título do item, do vídeo, da liturgia) e por isso é
 * fronteira: tira o que o Windows recusa (e control chars nos demais), colapsa
 * espaço, limita o tamanho e garante a extensão REAL do arquivo — o título pode
 * já trazer `.mp4` ou não. Sem extensão (arquivo sem sufixo), o nome sai como
 * está.
 */

const INVALID_FILE_NAME = /[\\/:*?"<>|\u0000-\u001f]+/g;

/**
 * @param {unknown} value nome sugerido
 * @param {string} ext extensão do arquivo, com ou sem ponto (`.mp4`); vazia é aceita
 * @param {string} [fallback] nome quando a sugestão fica vazia
 */
function exportFileName(value, ext, fallback = "arquivo") {
  const suffix = typeof ext === "string" && ext ? (ext.startsWith(".") ? ext : `.${ext}`) : "";
  let base = String(value == null ? "" : value)
    .replace(INVALID_FILE_NAME, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .trim();
  if (suffix && base.toLowerCase().endsWith(suffix.toLowerCase())) {
    base = base.slice(0, -suffix.length).trim();
  }
  return `${base || fallback}${suffix}`;
}

module.exports = { exportFileName };
