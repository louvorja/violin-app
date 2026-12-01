"use strict";

/**
 * Leitura das caixas de um MP4/MOV, compartilhada por quem consulta só o índice
 * (`moov`): o reparo de áudio e o índice de vídeo.
 */

async function readAt(fh, pos, len) {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, pos);
  return bytesRead === len ? buf : buf.subarray(0, bytesRead);
}

async function topLevelBox(fh, fileSize, type) {
  let pos = 0;
  while (pos + 8 <= fileSize) {
    const h = await readAt(fh, pos, 16);
    if (h.length < 8) return null;
    let size = h.readUInt32BE(0);
    let header = 8;
    if (size === 1) {
      if (h.length < 16) return null;
      size = Number(h.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) {
      size = fileSize - pos;
    }
    if (size < header) return null;
    if (h.toString("latin1", 4, 8) === type) return { pos, size, header };
    pos += size;
  }
  return null;
}

/** `pos` é onde a caixa começa no buffer; `start`, onde começa o conteúdo. */
function* boxes(buf, start, end) {
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    let header = 8;
    if (size === 1) {
      if (pos + 16 > end) return;
      size = Number(buf.readBigUInt64BE(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header || pos + size > end) return;
    yield { type: buf.toString("latin1", pos + 4, pos + 8), pos, start: pos + header, end: pos + size };
    pos += size;
  }
}

function child(buf, box, type) {
  for (const b of boxes(buf, box.start, box.end)) if (b.type === type) return b;
  return null;
}

function children(buf, box, type) {
  const found = [];
  for (const b of boxes(buf, box.start, box.end)) if (b.type === type) found.push(b);
  return found;
}

function findPath(buf, box, ...types) {
  let current = box;
  for (const type of types) {
    current = current && child(buf, current, type);
  }
  return current;
}

function handler(buf, trak) {
  const hdlr = findPath(buf, trak, "mdia", "hdlr");
  return hdlr && hdlr.end - hdlr.start >= 12 ? buf.toString("latin1", hdlr.start + 8, hdlr.start + 12) : null;
}

/** Primeira entrada da `stsd`: o fourcc do codec e a caixa dela. */
function sampleEntry(buf, trak) {
  const stsd = findPath(buf, trak, "mdia", "minf", "stbl", "stsd");
  if (!stsd || stsd.end - stsd.start < 8) return null;
  const entry = boxes(buf, stsd.start + 8, stsd.end).next().value;
  return entry || null;
}

module.exports = { readAt, topLevelBox, boxes, child, children, findPath, handler, sampleEntry };
