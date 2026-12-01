"use strict";

/**
 * Anexo do reparo virtual: o arquivo original fica intacto e o protocolo o
 * entrega seguido deste anexo — `[mdat com as amostras regravadas][moov novo]`,
 * com o tipo do `moov` original trocado por `free`. O `moov` novo é o original
 * com a trilha de vídeo apontando as amostras trocadas para o anexo; todo o
 * resto (áudio, amostras boas) continua apontando para os bytes de sempre, que
 * não mudam de lugar.
 */

const { boxes } = require("../mp4Box.js");

const U32_MAX = 0xffffffff;

function _u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function _box(type, ...parts) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

function _fullbox(type, version, ...parts) {
  return _box(type, Buffer.from([version, 0, 0, 0]), ...parts);
}

/**
 * Caixa com um filho trocado. Devolve os bytes e onde o filho novo ficou.
 * As caixas de contêiner do caminho (moov/trak/mdia/minf) não têm versão.
 */
function _withChild(buf, container, target, replacement) {
  const parts = [];
  let at = 8;
  let childAt = -1;
  for (const b of boxes(buf, container.start, container.end)) {
    const bytes = b.pos === target.pos ? replacement : buf.subarray(b.pos, b.end);
    if (b.pos === target.pos) childAt = at;
    parts.push(bytes);
    at += bytes.length;
  }
  return { bytes: _box(buf.toString("latin1", container.pos + 4, container.pos + 8), ...parts), childAt };
}

function _ctts(cts) {
  const runs = [];
  for (const c of cts) {
    const last = runs[runs.length - 1];
    if (last && last[1] === c) last[0]++;
    else runs.push([1, c]);
  }
  const signed = cts.some((c) => c < 0);
  const body = Buffer.alloc(4 + runs.length * 8);
  body.writeUInt32BE(runs.length, 0);
  runs.forEach(([n, c], i) => {
    body.writeUInt32BE(n, 4 + i * 8);
    if (signed) body.writeInt32BE(c, 8 + i * 8);
    else body.writeUInt32BE(c, 8 + i * 8);
  });
  return _fullbox("ctts", signed ? 1 : 0, body);
}

/**
 * @param {ReturnType<import("./mp4VideoIndex.js").readVideoLayout> extends Promise<infer L> ? L : never} layout
 * @param {Map<number, Buffer>} replaced  amostra → bytes novos (índices da trilha de vídeo)
 * @param {Map<number, number>} newCts  amostra → deslocamento de composição novo
 * @returns {{ sidecar: Buffer, videoTrakTypeOffset: number }}
 */
function buildSidecar(layout, replaced, newCts) {
  const { fileSize, moovBuf: buf, boxes: B, count } = layout;
  const indices = [...replaced.keys()].sort((a, b) => a - b);
  const payload = indices.reduce((sum, i) => sum + replaced.get(i).length, 0);
  const largeMdat = fileSize + 16 + payload > U32_MAX;
  const mdatHeader = largeMdat ? 16 : 8;

  const offsets = Float64Array.from(layout.offsets);
  const sizes = Uint32Array.from(layout.sizes);
  let rel = 0;
  for (const i of indices) {
    offsets[i] = fileSize + mdatHeader + rel;
    sizes[i] = replaced.get(i).length;
    rel += sizes[i];
  }

  const head = Buffer.alloc(mdatHeader);
  if (largeMdat) {
    head.writeUInt32BE(1, 0);
    head.write("mdat", 4, "latin1");
    head.writeBigUInt64BE(BigInt(mdatHeader + payload), 8);
  } else {
    head.writeUInt32BE(mdatHeader + payload, 0);
    head.write("mdat", 4, "latin1");
  }
  const mdat = Buffer.concat([head, ...indices.map((i) => replaced.get(i))]);

  const stszBody = Buffer.alloc(8 + count * 4);
  stszBody.writeUInt32BE(0, 0);
  stszBody.writeUInt32BE(count, 4);
  for (let i = 0; i < count; i++) stszBody.writeUInt32BE(sizes[i], 8 + i * 4);
  const use64 = offsets.some((o) => o > U32_MAX);
  const coBody = Buffer.alloc(4 + count * (use64 ? 8 : 4));
  coBody.writeUInt32BE(count, 0);
  for (let i = 0; i < count; i++) {
    if (use64) coBody.writeBigUInt64BE(BigInt(offsets[i]), 4 + i * 8);
    else coBody.writeUInt32BE(offsets[i], 4 + i * 4);
  }
  const tables = [
    _fullbox("stsz", 0, stszBody),
    // Uma amostra por bloco: as trocadas moram no anexo, as outras onde sempre estiveram.
    _fullbox("stsc", 0, _u32(1), _u32(1), _u32(1), _u32(1)),
    _fullbox(use64 ? "co64" : "stco", 0, coBody),
  ];
  if (layout.cts || newCts.size) {
    const cts = Array.from({ length: count }, (_, i) =>
      newCts.has(i) ? newCts.get(i) : layout.cts ? layout.cts[i] : 0
    );
    tables.unshift(_ctts(cts));
  }

  const kept = [];
  for (const b of boxes(buf, B.stbl.start, B.stbl.end)) {
    if (!["stsz", "stz2", "stsc", "stco", "co64", "ctts"].includes(b.type)) kept.push(buf.subarray(b.pos, b.end));
  }
  const stbl = _box("stbl", ...kept, ...tables);
  const minf = _withChild(buf, B.minf, B.stbl, stbl);
  const mdia = _withChild(buf, B.mdia, B.minf, minf.bytes);
  const trak = _withChild(buf, B.trak, B.mdia, mdia.bytes);
  const moov = _withChild(buf, B.moov, B.trak, trak.bytes);
  return {
    sidecar: Buffer.concat([mdat, moov.bytes]),
    videoTrakTypeOffset: fileSize + mdat.length + moov.childAt + 4,
  };
}

module.exports = { buildSidecar };
