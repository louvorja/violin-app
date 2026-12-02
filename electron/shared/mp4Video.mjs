/**
 * MP4/MOV lido só do `moov`, e o anexo do reparo virtual — o MESMO código no main
 * do Electron (via `require`) e no navegador (via `@root/electron/shared/...`).
 *
 * Quem chama entrega `read(pos, len)`: no main, o arquivo do disco; no navegador,
 * pedidos `Range` à própria URL da mídia (`louvorja://` no desktop, `/__opfs/` no
 * web). Tudo aqui trabalha sobre `Uint8Array` (o `Buffer` do Node também serve).
 *
 * O índice diz onde ficam os quadros-chave (para onde a imagem salta depois de um
 * trecho danificado) e onde está o tipo de cada caixa `trak` de vídeo: trocá-lo por
 * `free` (4 bytes, sem mudar tamanho nem posição de nada) entrega ao player uma
 * visão só de áudio do mesmo arquivo.
 *
 * O anexo: o arquivo original fica intacto e é entregue seguido de
 * `[mdat com as amostras regravadas][moov novo]`, com o tipo do `moov` original
 * trocado por `free`. Cada revisão vai no fim do anexo, depois das anteriores:
 * quem ainda toca uma revisão antiga lê os mesmos bytes de antes.
 */

const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAX_SAMPLES = 2_000_000;
const U32_MAX = 0xffffffff;
/** Áudio que o Chromium decodifica num MP4: sem isto a visão só de áudio ficaria muda. */
const PLAYABLE_AUDIO = new Set(["mp4a", "Opus", ".mp3", "fLaC"]);

export class Mp4VideoUnsupported extends Error {
  constructor(reason) {
    super(reason);
    this.name = "Mp4VideoUnsupported";
    this.reason = reason;
  }
}

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

export function u32(buf, at) {
  return buf[at] * 0x1000000 + ((buf[at + 1] << 16) | (buf[at + 2] << 8) | buf[at + 3]);
}

function i32(buf, at) {
  return u32(buf, at) | 0;
}

function u64(buf, at) {
  return u32(buf, at) * 0x100000000 + u32(buf, at + 4);
}

function i64(buf, at) {
  return i32(buf, at) * 0x100000000 + u32(buf, at + 4);
}

export function fourcc(buf, at) {
  return String.fromCharCode(buf[at], buf[at + 1], buf[at + 2], buf[at + 3]);
}

function _u32Bytes(n) {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

export function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const _latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

// ---------------------------------------------------------------------------
// Caixas
// ---------------------------------------------------------------------------

/** Caixa de primeiro nível pelo tipo, lendo só os cabeçalhos. */
export async function topLevelBox(read, fileSize, type) {
  let pos = 0;
  while (pos + 8 <= fileSize) {
    const h = await read(pos, Math.min(16, fileSize - pos));
    if (h.length < 8) return null;
    let size = u32(h, 0);
    let header = 8;
    if (size === 1) {
      if (h.length < 16) return null;
      size = u64(h, 8);
      header = 16;
    } else if (size === 0) {
      size = fileSize - pos;
    }
    if (size < header) return null;
    if (fourcc(h, 4) === type) return { pos, size, header };
    pos += size;
  }
  return null;
}

/** `pos` é onde a caixa começa no buffer; `start`, onde começa o conteúdo. */
export function* boxes(buf, start, end) {
  let pos = start;
  while (pos + 8 <= end) {
    let size = u32(buf, pos);
    let header = 8;
    if (size === 1) {
      if (pos + 16 > end) return;
      size = u64(buf, pos + 8);
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header || pos + size > end) return;
    yield { type: fourcc(buf, pos + 4), pos, start: pos + header, end: pos + size };
    pos += size;
  }
}

export function child(buf, box, type) {
  for (const b of boxes(buf, box.start, box.end)) if (b.type === type) return b;
  return null;
}

export function children(buf, box, type) {
  const found = [];
  for (const b of boxes(buf, box.start, box.end)) if (b.type === type) found.push(b);
  return found;
}

export function findPath(buf, box, ...types) {
  let current = box;
  for (const type of types) current = current && child(buf, current, type);
  return current;
}

export function handler(buf, trak) {
  const hdlr = findPath(buf, trak, "mdia", "hdlr");
  return hdlr && hdlr.end - hdlr.start >= 12 ? fourcc(buf, hdlr.start + 8) : null;
}

/** Primeira entrada da `stsd`: o fourcc do codec e a caixa dela. */
export function sampleEntry(buf, trak) {
  const stsd = findPath(buf, trak, "mdia", "minf", "stbl", "stsd");
  if (!stsd || stsd.end - stsd.start < 8) return null;
  return boxes(buf, stsd.start + 8, stsd.end).next().value || null;
}

/**
 * Posição e tamanho de cada amostra de uma trilha (`stsz` + `stsc` + `stco`/`co64`).
 * `fail(motivo)` cria o erro que quem chama lança.
 */
export function sampleTable(buf, trak, fileSize, fail) {
  const stbl = findPath(buf, trak, "mdia", "minf", "stbl");
  if (!stbl) throw fail("no_stbl");
  const stsz = child(buf, stbl, "stsz");
  if (!stsz) throw fail(child(buf, stbl, "stz2") ? "stz2" : "no_stsz");
  const uniform = u32(buf, stsz.start + 4);
  const count = u32(buf, stsz.start + 8);
  if (count === 0) throw fail("no_samples");
  if (count > MAX_SAMPLES) throw fail("too_many_samples");
  const sizes = new Uint32Array(count);
  if (uniform) sizes.fill(uniform);
  else {
    if (stsz.start + 12 + count * 4 > stsz.end) throw fail("stsz_truncated");
    for (let i = 0; i < count; i++) sizes[i] = u32(buf, stsz.start + 12 + i * 4);
  }

  const stco = child(buf, stbl, "stco");
  const co64 = stco ? null : child(buf, stbl, "co64");
  const offsetsBox = stco || co64;
  if (!offsetsBox) throw fail("no_chunk_offsets");
  const chunkCount = u32(buf, offsetsBox.start + 4);
  const width = stco ? 4 : 8;
  if (offsetsBox.start + 8 + chunkCount * width > offsetsBox.end) throw fail("chunk_offsets_truncated");
  const chunkOffsets = new Float64Array(chunkCount);
  for (let c = 0; c < chunkCount; c++) {
    const at = offsetsBox.start + 8 + c * width;
    chunkOffsets[c] = stco ? u32(buf, at) : u64(buf, at);
  }

  const stsc = child(buf, stbl, "stsc");
  if (!stsc) throw fail("no_stsc");
  const stscCount = u32(buf, stsc.start + 4);
  if (stsc.start + 8 + stscCount * 12 > stsc.end) throw fail("stsc_truncated");

  const positions = new Float64Array(count);
  let i = 0;
  for (let e = 0; e < stscCount && i < count; e++) {
    const at = stsc.start + 8 + e * 12;
    const firstChunk = u32(buf, at);
    const perChunk = u32(buf, at + 4);
    const nextFirst = e + 1 < stscCount ? u32(buf, at + 12) : chunkCount + 1;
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

  // Menor posição a partir de cada amostra: o que ainda não foi conferido começa,
  // no arquivo, em `minFrom[próxima]` — mesmo que a ordem das amostras não siga a
  // ordem dos bytes.
  const minFrom = new Float64Array(count);
  let min = Infinity;
  for (let k = count - 1; k >= 0; k--) {
    if (positions[k] < min) min = positions[k];
    minFrom[k] = min;
  }
  return { positions, sizes, minFrom };
}

// ---------------------------------------------------------------------------
// Índice e layout do vídeo
// ---------------------------------------------------------------------------

function _need(box, bytes, reason) {
  if (!box || box.end - box.start < bytes) throw new Mp4VideoUnsupported(reason);
}

function _timescale(buf, box) {
  const version = buf[box.start];
  _need(box, version === 1 ? 24 : 16, "timescale_truncated");
  const scale = u32(buf, box.start + (version === 1 ? 20 : 12));
  if (!scale) throw new Mp4VideoUnsupported("timescale_zero");
  return scale;
}

/** Tempo de decodificação de cada amostra, em unidades da mídia. */
function _decodeTimes(buf, stbl, count) {
  const stts = child(buf, stbl, "stts");
  _need(stts, 8, "no_stts");
  const entries = u32(buf, stts.start + 4);
  if (stts.start + 8 + entries * 8 > stts.end) throw new Mp4VideoUnsupported("stts_truncated");
  const dts = new Float64Array(count);
  let t = 0;
  let i = 0;
  for (let e = 0; e < entries && i < count; e++) {
    const n = u32(buf, stts.start + 8 + e * 8);
    const delta = u32(buf, stts.start + 12 + e * 8);
    for (let k = 0; k < n && i < count; k++) {
      dts[i++] = t;
      t += delta;
    }
  }
  if (i !== count) throw new Mp4VideoUnsupported("stts_mismatch");
  return dts;
}

/** Deslocamento de composição (B-frames); versão 1 é com sinal. */
function _compositionOffsets(buf, stbl, count) {
  const ctts = child(buf, stbl, "ctts");
  if (!ctts) return null;
  _need(ctts, 8, "ctts_truncated");
  const signed = buf[ctts.start] === 1;
  const entries = u32(buf, ctts.start + 4);
  if (ctts.start + 8 + entries * 8 > ctts.end) throw new Mp4VideoUnsupported("ctts_truncated");
  const offsets = new Float64Array(count);
  let i = 0;
  for (let e = 0; e < entries && i < count; e++) {
    const n = u32(buf, ctts.start + 8 + e * 8);
    const at = ctts.start + 12 + e * 8;
    const offset = signed ? i32(buf, at) : u32(buf, at);
    for (let k = 0; k < n && i < count; k++) offsets[i++] = offset;
  }
  return offsets;
}

/**
 * Quanto somar ao tempo da mídia para chegar ao de apresentação, em segundos:
 * edições vazias no começo atrasam; a primeira edição real corta o início (o
 * atraso dos B-frames). É o mesmo cálculo do `pts_time` do ffprobe.
 */
function _editShift(buf, trak, movieScale, mediaScale) {
  const elst = findPath(buf, trak, "edts", "elst");
  if (!elst) return 0;
  _need(elst, 8, "elst_truncated");
  const version = buf[elst.start];
  const entries = u32(buf, elst.start + 4);
  const width = version === 1 ? 20 : 12;
  if (elst.start + 8 + entries * width > elst.end) throw new Mp4VideoUnsupported("elst_truncated");
  let empty = 0;
  for (let e = 0; e < entries; e++) {
    const at = elst.start + 8 + e * width;
    const segment = version === 1 ? u64(buf, at) : u32(buf, at);
    const mediaTime = version === 1 ? i64(buf, at + 8) : i32(buf, at + 4);
    if (mediaTime === -1) {
      empty += segment / movieScale;
      continue;
    }
    return empty - mediaTime / mediaScale;
  }
  return empty;
}

function _keyframes(buf, trak, movieScale) {
  const mdhd = findPath(buf, trak, "mdia", "mdhd");
  const stbl = findPath(buf, trak, "mdia", "minf", "stbl");
  if (!mdhd || !stbl) throw new Mp4VideoUnsupported("no_stbl");
  const mediaScale = _timescale(buf, mdhd);
  const stsz = child(buf, stbl, "stsz") || child(buf, stbl, "stz2");
  _need(stsz, 12, "no_stsz");
  const count = u32(buf, stsz.start + 8);
  if (count === 0) throw new Mp4VideoUnsupported("no_samples");
  if (count > MAX_SAMPLES) throw new Mp4VideoUnsupported("too_many_samples");

  // Sem `stss`, toda amostra é chave: não há para onde saltar além do quadro seguinte.
  const stss = child(buf, stbl, "stss");
  if (!stss) return null;
  _need(stss, 8, "stss_truncated");
  const syncCount = u32(buf, stss.start + 4);
  if (stss.start + 8 + syncCount * 4 > stss.end) throw new Mp4VideoUnsupported("stss_truncated");

  const dts = _decodeTimes(buf, stbl, count);
  const cts = _compositionOffsets(buf, stbl, count);
  const shift = _editShift(buf, trak, movieScale, mediaScale);
  const times = [];
  for (let s = 0; s < syncCount; s++) {
    const sample = u32(buf, stss.start + 8 + s * 4) - 1;
    if (sample < 0 || sample >= count) throw new Mp4VideoUnsupported("stss_outside");
    const media = dts[sample] + (cts ? cts[sample] : 0);
    times.push(Math.round((media / mediaScale + shift) * 1e6) / 1e6);
  }
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t !== times[i - 1]);
}

/** O `moov`, com as trilhas de vídeo e de áudio separadas. */
async function _readMoov(read, fileSize) {
  const moovBox = await topLevelBox(read, fileSize, "moov");
  if (!moovBox) throw new Mp4VideoUnsupported("no_moov");
  if (moovBox.size > MAX_MOOV_BYTES) throw new Mp4VideoUnsupported("moov_too_large");
  const buf = await read(moovBox.pos, moovBox.size);
  if (buf.length < moovBox.size) throw new Mp4VideoUnsupported("moov_truncated");
  const moov = { start: moovBox.header, end: buf.length };
  if (child(buf, moov, "mvex")) throw new Mp4VideoUnsupported("fragmented");
  const mvhd = child(buf, moov, "mvhd");
  if (!mvhd) throw new Mp4VideoUnsupported("no_mvhd");
  const traks = children(buf, moov, "trak");
  const videoTraks = traks.filter((t) => handler(buf, t) === "vide");
  if (!videoTraks.length) throw new Mp4VideoUnsupported("no_video_track");
  return {
    moovBox,
    buf,
    movieScale: _timescale(buf, mvhd),
    videoTraks,
    audioTraks: traks.filter((t) => handler(buf, t) === "soun"),
  };
}

/**
 * Quadros-chave, onde está o tipo de cada `trak` de vídeo e se o áudio toca sozinho.
 *
 * @param {(pos: number, len: number) => Promise<Uint8Array>} read
 * @param {number} fileSize
 * @returns {Promise<{ keyframes: number[] | null, videoTrakTypeOffsets: number[], playableAudio: boolean }>}
 */
export async function readVideoIndex(read, fileSize) {
  const { moovBox, buf, movieScale, videoTraks, audioTraks } = await _readMoov(read, fileSize);
  return {
    keyframes: _keyframes(buf, videoTraks[0], movieScale),
    videoTrakTypeOffsets: videoTraks.map((t) => moovBox.pos + t.pos + 4),
    playableAudio:
      audioTraks.length > 0 && audioTraks.every((t) => PLAYABLE_AUDIO.has(sampleEntry(buf, t)?.type)),
  };
}

/** `avcC`: SPS/PPS, tamanho do prefixo de cada NAL e a string de codec do WebCodecs. */
function _avcConfig(buf, trak) {
  const entry = sampleEntry(buf, trak);
  if (!entry || (entry.type !== "avc1" && entry.type !== "avc3")) return null;
  let avcC = null;
  for (const b of boxes(buf, entry.start + 78, entry.end)) if (b.type === "avcC") avcC = b;
  if (!avcC || avcC.end - avcC.start < 7) return null;
  const at = avcC.start;
  const hex = (n) => n.toString(16).padStart(2, "0");
  const parameterSets = [];
  let p = at + 5;
  for (const mask of [0x1f, 0xff]) {
    const n = buf[p++] & mask;
    for (let i = 0; i < n; i++) {
      if (p + 2 > avcC.end) return null;
      const len = (buf[p] << 8) | buf[p + 1];
      if (p + 2 + len > avcC.end) return null;
      parameterSets.push(buf.slice(p + 2, p + 2 + len));
      p += 2 + len;
    }
  }
  return {
    entry: entry.type,
    profile: buf[at + 1],
    lengthSize: (buf[at + 4] & 3) + 1,
    parameterSets,
    codecString: `${entry.type}.${hex(buf[at + 1])}${hex(buf[at + 2])}${hex(buf[at + 3])}`,
    description: buf.slice(at, avcC.end),
  };
}

/**
 * Tudo da trilha de vídeo que a varredura e o reparo precisam: posição, tamanho e
 * tempos de cada amostra, quadros-chave e a configuração do H.264.
 *
 * @param {(pos: number, len: number) => Promise<Uint8Array>} read
 * @param {number} fileSize
 */
export async function readVideoLayout(read, fileSize) {
  const { moovBox, buf, movieScale, videoTraks } = await _readMoov(read, fileSize);
  const trak = videoTraks[0];
  const mdia = findPath(buf, trak, "mdia");
  const minf = findPath(buf, trak, "mdia", "minf");
  const stbl = findPath(buf, trak, "mdia", "minf", "stbl");
  const mdhd = findPath(buf, trak, "mdia", "mdhd");
  if (!mdia || !minf || !stbl || !mdhd) throw new Mp4VideoUnsupported("no_stbl");
  const timescale = _timescale(buf, mdhd);
  const { positions, sizes } = sampleTable(buf, trak, fileSize, (reason) => new Mp4VideoUnsupported(reason));
  const count = sizes.length;
  const dts = _decodeTimes(buf, stbl, count);
  const cts = _compositionOffsets(buf, stbl, count);
  const shift = _editShift(buf, trak, movieScale, timescale);
  const stss = child(buf, stbl, "stss");
  if (!stss) throw new Mp4VideoUnsupported("no_stss");
  _need(stss, 8, "stss_truncated");
  const syncCount = u32(buf, stss.start + 4);
  if (!syncCount || stss.start + 8 + syncCount * 4 > stss.end) throw new Mp4VideoUnsupported("stss_truncated");
  const sync = new Uint32Array(syncCount);
  const keyframeTimes = new Float64Array(syncCount);
  for (let s = 0; s < syncCount; s++) {
    const sample = u32(buf, stss.start + 8 + s * 4) - 1;
    if (sample < 0 || sample >= count || (s > 0 && sample <= sync[s - 1])) {
      throw new Mp4VideoUnsupported("stss_order");
    }
    sync[s] = sample;
    keyframeTimes[s] = Math.round(((dts[sample] + (cts ? cts[sample] : 0)) / timescale + shift) * 1e6) / 1e6;
  }
  const deltas = new Map();
  for (let i = 1; i < count; i++) {
    const d = dts[i] - dts[i - 1];
    deltas.set(d, (deltas.get(d) || 0) + 1);
  }
  const frameDelta = [...deltas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  return {
    fileSize,
    moovPos: moovBox.pos,
    moovBuf: buf,
    boxes: { moov: { pos: 0, start: moovBox.header, end: buf.length }, trak, mdia, minf, stbl },
    timescale,
    count,
    sizes,
    offsets: positions,
    dts,
    cts,
    sync,
    keyframeTimes,
    frameDelta,
    codec: _avcConfig(buf, trak),
  };
}

// ---------------------------------------------------------------------------
// Anexo do reparo virtual
// ---------------------------------------------------------------------------

function _box(type, ...parts) {
  const body = concatBytes(parts);
  return concatBytes([_u32Bytes(body.length + 8), _latin1(type), body]);
}

function _fullbox(type, version, ...parts) {
  return _box(type, new Uint8Array([version, 0, 0, 0]), ...parts);
}

/**
 * Caixa com um filho trocado. Devolve os bytes e onde o filho novo ficou. As caixas
 * de contêiner do caminho (moov/trak/mdia/minf) não têm versão.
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
  return { bytes: _box(fourcc(buf, container.pos + 4), ...parts), childAt };
}

function _ctts(cts) {
  const runs = [];
  for (const c of cts) {
    const last = runs[runs.length - 1];
    if (last && last[1] === c) last[0]++;
    else runs.push([1, c]);
  }
  const signed = cts.some((c) => c < 0);
  const body = new Uint8Array(4 + runs.length * 8);
  const view = new DataView(body.buffer);
  view.setUint32(0, runs.length);
  runs.forEach(([n, c], i) => {
    view.setUint32(4 + i * 8, n);
    if (signed) view.setInt32(8 + i * 8, c);
    else view.setUint32(8 + i * 8, c);
  });
  return _fullbox("ctts", signed ? 1 : 0, body);
}

/**
 * @param {Awaited<ReturnType<typeof readVideoLayout>>} layout
 * @param {Map<number, Uint8Array>} replaced  amostra → bytes novos (índices da trilha de vídeo)
 * @param {Map<number, number>} newCts  amostra → deslocamento de composição novo
 * @param {number} [base]  onde este anexo começa no arquivo entregue (depois das revisões anteriores)
 * @returns {{ sidecar: Uint8Array, videoTrakTypeOffset: number, moovTypeOffset: number }}
 */
export function buildSidecar(layout, replaced, newCts, base = layout.fileSize) {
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

  const head = new Uint8Array(mdatHeader);
  const headView = new DataView(head.buffer);
  if (largeMdat) {
    headView.setUint32(0, 1);
    head.set(_latin1("mdat"), 4);
    headView.setBigUint64(8, BigInt(mdatHeader + payload));
  } else {
    headView.setUint32(0, mdatHeader + payload);
    head.set(_latin1("mdat"), 4);
  }
  const mdat = concatBytes([head, ...indices.map((i) => replaced.get(i))]);

  const stszBody = new Uint8Array(8 + count * 4);
  const stszView = new DataView(stszBody.buffer);
  stszView.setUint32(4, count);
  for (let i = 0; i < count; i++) stszView.setUint32(8 + i * 4, sizes[i]);
  const use64 = offsets.some((o) => o > U32_MAX);
  const coBody = new Uint8Array(4 + count * (use64 ? 8 : 4));
  const coView = new DataView(coBody.buffer);
  coView.setUint32(0, count);
  for (let i = 0; i < count; i++) {
    if (use64) coView.setBigUint64(4 + i * 8, BigInt(offsets[i]));
    else coView.setUint32(4 + i * 4, offsets[i]);
  }
  const tables = [
    _fullbox("stsz", 0, stszBody),
    // Uma amostra por bloco: as trocadas moram no anexo, as outras onde sempre estiveram.
    _fullbox("stsc", 0, _u32Bytes(1), _u32Bytes(1), _u32Bytes(1), _u32Bytes(1)),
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
    sidecar: concatBytes([mdat, moov.bytes]),
    videoTrakTypeOffset: base + mdat.length + moov.childAt + 4,
    moovTypeOffset: base + mdat.length + 4,
  };
}

/** SPS/PPS do `avcC` como NALs com prefixo de tamanho, para voltarem a valer em banda. */
export function parameterSetsInBand(codec) {
  return concatBytes(
    codec.parameterSets.flatMap((nal) => {
      const len = new Uint8Array(codec.lengthSize);
      for (let i = 0; i < codec.lengthSize; i++) len[i] = (nal.length >>> (8 * (codec.lengthSize - 1 - i))) & 255;
      return [len, nal];
    })
  );
}

/**
 * Revisão do reparo a partir dos trechos regravados. Cada trecho `[a, b)` começa num
 * quadro-chave e traz os quadros novos em ordem de exibição (sem B-frames): os
 * instantes de exibição originais são redistribuídos em ordem. O trecho trouxe outro
 * SPS/PPS, então o quadro-chave seguinte (`afterRuns.get(b)`, a amostra original)
 * volta ao original.
 *
 * @param {Awaited<ReturnType<typeof readVideoLayout>>} layout
 * @param {{ a: number, b: number, samples: Uint8Array[] }[]} runs
 * @param {Map<number, Uint8Array>} afterRuns  amostra original de cada `b` que não é começo de outro trecho
 * @param {number} base
 */
export function buildRevision(layout, runs, afterRuns, base) {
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
    if (b < layout.count && !starts.has(b)) replaced.set(b, concatBytes([params, afterRuns.get(b)]));
  }
  return buildSidecar(layout, replaced, newCts, base);
}

// ---------------------------------------------------------------------------
// Veredito do reparo (as mesmas regras no main e no OPFS do navegador)
// ---------------------------------------------------------------------------

export const REPAIR_META_VERSION = 3;
/** Teto de uma revisão: quadros regravados de trechos danificados, não o vídeo. */
const MAX_REVISION_BYTES = 512 * 1024 * 1024;
const MAX_REVISIONS = 1000;

/**
 * O veredito gravado ainda vale para o arquivo como ele está? `identity` é o tamanho e
 * o carimbo de modificação (mtime no disco, `lastModified` no OPFS); `sidecarBytes`, o
 * tamanho do anexo gravado.
 *
 * @param {any} meta
 * @param {{ size: number, stamp: number }} identity
 * @param {number} sidecarBytes
 */
export function currentRepairMeta(meta, identity, sidecarBytes) {
  if (!meta || meta.v !== REPAIR_META_VERSION || meta.size !== identity.size || meta.stamp !== identity.stamp) {
    return null;
  }
  if (meta.verdict === "repaired" && !(sidecarBytes >= meta.sidecarSize)) return null;
  return meta;
}

/** O que o renderer precisa saber do veredito (ver VideoRepairStore). */
export function repairState(meta, identity) {
  const repaired = meta?.verdict === "repaired";
  return {
    ok: true,
    verdict: meta?.verdict ?? null,
    revision: repaired ? meta.rev : null,
    complete: meta ? meta.verdict === "clean" || meta.complete === true : false,
    fileSize: identity.size,
    sidecarSize: repaired ? meta.sidecarSize : 0,
    revs: repaired ? meta.revs : [],
  };
}

export function cleanRepairMeta(identity) {
  return { v: REPAIR_META_VERSION, verdict: "clean", size: identity.size, stamp: identity.stamp, at: Date.now() };
}

function _validEntry(entry, rev, end) {
  return (
    !!entry &&
    entry.rev === rev &&
    entry.end === end &&
    Number.isInteger(entry.moovTypeOffset) &&
    Number.isInteger(entry.videoTrakTypeOffset) &&
    Array.isArray(entry.free) &&
    entry.free.length <= MAX_REVISIONS + 1 &&
    entry.free.every((o) => Number.isInteger(o) && o >= 0)
  );
}

/**
 * Uma revisão nova acrescentada ao veredito atual (`meta`, já conferido contra o
 * arquivo). Ela tem de começar exatamente onde o anexo termina.
 *
 * @param {any} meta
 * @param {{ fileSize: number, start: number, chunk: Uint8Array, complete?: boolean, entry: any }} revision
 * @param {{ size: number, stamp: number }} identity
 * @returns {{ ok: true, meta: any, rev: number } | { ok: false, reason: string }}
 */
export function appendRepairRevision(meta, revision, identity) {
  const { fileSize, start, chunk, entry, complete } = revision || {};
  if (identity.size !== fileSize) return { ok: false, reason: "changed" };
  if (!(chunk instanceof Uint8Array) || !chunk.length || chunk.length > MAX_REVISION_BYTES) {
    return { ok: false, reason: "invalid_revision" };
  }
  const appendTo = meta?.verdict === "repaired" ? meta : null;
  const rev = (appendTo?.rev || 0) + 1;
  if (start !== (appendTo ? appendTo.sidecarSize : 0) || (appendTo?.revs?.length || 0) >= MAX_REVISIONS) {
    return { ok: false, reason: "stale" };
  }
  if (!_validEntry(entry, rev, start + chunk.length)) return { ok: false, reason: "invalid_revision" };
  const { end, free, moovTypeOffset, videoTrakTypeOffset } = entry;
  return {
    ok: true,
    rev,
    meta: {
      v: REPAIR_META_VERSION,
      verdict: "repaired",
      complete: complete === true,
      size: identity.size,
      stamp: identity.stamp,
      rev,
      revs: [...(appendTo?.revs || []), { rev, end, free, moovTypeOffset, videoTrakTypeOffset }],
      sidecarSize: end,
      at: Date.now(),
    },
  };
}

/** A varredura cobriu o arquivo inteiro e a revisão `revision` é a final. */
export function completeRepairMeta(meta, revision) {
  if (meta?.verdict !== "repaired" || meta.rev !== revision) return { ok: false, reason: "stale" };
  return { ok: true, meta: meta.complete ? meta : { ...meta, complete: true } };
}
