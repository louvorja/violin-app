"use strict";

/**
 * Leitura das caixas de um MP4/MOV do disco. As regras das caixas são as de
 * `electron/shared/mp4Video.mjs` — o mesmo código que o navegador usa —; aqui só
 * fica o acesso ao arquivo.
 */

const shared = require("../shared/mp4Video.mjs");

async function readAt(fh, pos, len) {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, pos);
  return bytesRead === len ? buf : buf.subarray(0, bytesRead);
}

/** Leitor no formato que o módulo compartilhado espera. */
function fileReader(fh) {
  return (pos, len) => readAt(fh, pos, len);
}

function topLevelBox(fh, fileSize, type) {
  return shared.topLevelBox(fileReader(fh), fileSize, type);
}

module.exports = {
  readAt,
  fileReader,
  topLevelBox,
  boxes: shared.boxes,
  child: shared.child,
  children: shared.children,
  findPath: shared.findPath,
  handler: shared.handler,
  sampleEntry: shared.sampleEntry,
  sampleTable: shared.sampleTable,
};
