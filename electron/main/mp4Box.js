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

/**
 * Posição e tamanho de cada amostra de uma trilha (`stsz` + `stsc` + `stco`/`co64`).
 * `fail(motivo)` cria o erro que quem chama lança.
 */
function sampleTable(buf, trak, fileSize, fail) {
  const MAX_SAMPLES = 2_000_000;
  const stbl = findPath(buf, trak, "mdia", "minf", "stbl");
  if (!stbl) throw fail("no_stbl");
  const stsz = child(buf, stbl, "stsz");
  if (!stsz) throw fail(child(buf, stbl, "stz2") ? "stz2" : "no_stsz");
  const uniform = buf.readUInt32BE(stsz.start + 4);
  const count = buf.readUInt32BE(stsz.start + 8);
  if (count === 0) throw fail("no_samples");
  if (count > MAX_SAMPLES) throw fail("too_many_samples");
  const sizes = new Uint32Array(count);
  if (uniform) sizes.fill(uniform);
  else {
    if (stsz.start + 12 + count * 4 > stsz.end) throw fail("stsz_truncated");
    for (let i = 0; i < count; i++) sizes[i] = buf.readUInt32BE(stsz.start + 12 + i * 4);
  }

  const stco = child(buf, stbl, "stco");
  const co64 = stco ? null : child(buf, stbl, "co64");
  const offsetsBox = stco || co64;
  if (!offsetsBox) throw fail("no_chunk_offsets");
  const chunkCount = buf.readUInt32BE(offsetsBox.start + 4);
  const width = stco ? 4 : 8;
  if (offsetsBox.start + 8 + chunkCount * width > offsetsBox.end)
    throw fail("chunk_offsets_truncated");
  const chunkOffsets = new Float64Array(chunkCount);
  for (let c = 0; c < chunkCount; c++) {
    const at = offsetsBox.start + 8 + c * width;
    chunkOffsets[c] = stco ? buf.readUInt32BE(at) : Number(buf.readBigUInt64BE(at));
  }

  const stsc = child(buf, stbl, "stsc");
  if (!stsc) throw fail("no_stsc");
  const stscCount = buf.readUInt32BE(stsc.start + 4);
  if (stsc.start + 8 + stscCount * 12 > stsc.end) throw fail("stsc_truncated");

  const positions = new Float64Array(count);
  let i = 0;
  for (let e = 0; e < stscCount && i < count; e++) {
    const at = stsc.start + 8 + e * 12;
    const firstChunk = buf.readUInt32BE(at);
    const perChunk = buf.readUInt32BE(at + 4);
    const nextFirst = e + 1 < stscCount ? buf.readUInt32BE(at + 12) : chunkCount + 1;
    for (let c = firstChunk; c < nextFirst && c <= chunkCount && i < count; c++) {
      let offset = chunkOffsets[c - 1];
      for (let s = 0; s < perChunk && i < count; s++) {
        positions[i] = offset;
        offset += sizes[i];
        i++;
      }
    }
  }
  if (i !== count) throw fail("sample_table_mismatch");
  for (let k = 0; k < count; k++) {
    if (positions[k] + sizes[k] > fileSize) throw fail("sample_outside_file");
  }

  // Menor posição a partir de cada amostra: o que ainda não foi conferido
  // começa, no arquivo, em `minFrom[próxima]` — mesmo que a ordem das amostras
  // não siga a ordem dos bytes.
  const minFrom = new Float64Array(count);
  let min = Infinity;
  for (let k = count - 1; k >= 0; k--) {
    if (positions[k] < min) min = positions[k];
    minFrom[k] = min;
  }
  return { positions, sizes, minFrom };
}

module.exports = { readAt, topLevelBox, boxes, child, children, findPath, handler, sampleEntry, sampleTable };
