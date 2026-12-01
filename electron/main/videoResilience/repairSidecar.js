"use strict";

/**
 * Anexo do reparo virtual: o arquivo original fica intacto e o protocolo o
 * entrega seguido deste anexo — `[mdat com as amostras regravadas][moov novo]`,
 * com o tipo do `moov` original trocado por `free`. O `moov` novo é o original
 * com a trilha de vídeo apontando as amostras trocadas para o anexo; todo o
 * resto (áudio, amostras boas) continua apontando para os bytes de sempre, que
 * não mudam de lugar.
 *
 * Cada revisão (o reparo ao vivo acrescenta um trecho por vez) vai no fim do
 * anexo, depois das anteriores: quem ainda toca uma revisão antiga lê os mesmos
 * bytes de antes.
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
 * @param {number} [base]  onde este anexo começa no arquivo entregue (depois das revisões anteriores)
 * @returns {{ sidecar: Buffer, videoTrakTypeOffset: number, moovTypeOffset: number }}
 */
function buildSidecar(layout, replaced, newCts, base = layout.fileSize) {
  const { moovBuf: buf, boxes: B, count } = layout;
  const indices = [...replaced.keys()].sort((a, b) => a - b);
  const payload = indices.reduce((sum, i) => sum + replaced.get(i).length, 0);
  const largeMdat = 16 + payload > U32_MAX;
  const mdatHeader = largeMdat ? 16 : 8;

  const offsets = Float64Array.from(layout.offsets);
  const sizes = Uint32Array.from(layout.sizes);
  let rel = 0;
  for (const i of indices) {
    offsets[i] = base + mdatHeader + rel;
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
    videoTrakTypeOffset: base + mdat.length + moov.childAt + 4,
    moovTypeOffset: base + mdat.length + 4,
  };
}

/** SPS/PPS do `avcC` como NALs com prefixo de tamanho, para voltarem a valer em banda. */
function parameterSetsInBand(codec) {
  return Buffer.concat(
    codec.parameterSets.map((nal) => {
      const len = Buffer.alloc(codec.lengthSize);
      len.writeUIntBE(nal.length, 0, codec.lengthSize);
      return Buffer.concat([len, nal]);
    })
  );
}

/**
 * Revisão do reparo a partir dos trechos regravados. Cada trecho `[a, b)` começa num
 * quadro-chave e traz os quadros novos em ordem de exibição (sem B-frames): os instantes
 * de exibição originais são redistribuídos em ordem. O trecho trouxe outro SPS/PPS, então
 * o quadro-chave seguinte (`afterRuns.get(b)`, a amostra original) volta ao original.
 *
 * @param {Parameters<typeof buildSidecar>[0]} layout
 * @param {{ a: number, b: number, samples: Buffer[] }[]} runs
 * @param {Map<number, Buffer>} afterRuns  amostra original de cada `b` que não é começo de outro trecho
 * @param {number} base
 */
function buildRevision(layout, runs, afterRuns, base) {
  const replaced = new Map();
  const newCts = new Map();
  const starts = new Set(runs.map((r) => r.a));
  for (const { a, b, samples } of runs) {
    const pts = [];
    for (let i = a; i < b; i++) pts.push(layout.dts[i] + (layout.cts ? layout.cts[i] : 0));
    pts.sort((x, y) => x - y);
    samples.forEach((sample, j) => {
      replaced.set(a + j, sample);
      newCts.set(a + j, pts[j] - layout.dts[a + j]);
    });
  }
  const params = parameterSetsInBand(layout.codec);
  for (const { b } of runs) {
    if (b < layout.count && !starts.has(b)) replaced.set(b, Buffer.concat([params, afterRuns.get(b)]));
  }
  return buildSidecar(layout, replaced, newCts, base);
}

module.exports = { buildSidecar, buildRevision };
