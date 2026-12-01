// @vitest-environment node
/**
 * Reparo virtual de vídeo: o arquivo do usuário não muda, e o protocolo entrega
 * o original seguido de um anexo com os GOPs regravados. Um ponteiro errado no
 * `moov` novo mostraria lixo no telão; um SPS/PPS esquecido depois do trecho
 * regravado estragaria todo o resto do vídeo; uma revisão nova que mexesse nos
 * bytes de uma anterior quebraria o `<video>` que ainda a toca. Os filmes são
 * montados aqui com amostras de bytes conhecidos; as amostras "regravadas" (que
 * o renderer produz com o WebCodecs) também.
 */
import { afterAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const { readVideoLayout } = require("../videoResilience/mp4VideoIndex.js");
const { buildSidecar, buildRevision } = require("../videoResilience/repairSidecar.js");
const videoResilience = require("../videoResilience/index.js");
const { buildVideoMp4 } = require("./fixtures/mp4Builder.cjs");

const root = fs.mkdtempSync(join(tmpdir(), "lj-video-repair-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;

const SPS = Buffer.from([0x67, 0x64, 0x00, 0x28, 0xac, 0xd9]);
const PPS = Buffer.from([0x68, 0xee, 0x3c, 0x80]);
const ENCODER_SPS = Buffer.from([0x67, 0x42, 0xe0, 0x28, 0x11, 0x22]);

function nal(type, fill, len) {
  const body = Buffer.alloc(len, fill);
  body[0] = type;
  const head = Buffer.alloc(4);
  head.writeUInt32BE(len);
  return Buffer.concat([head, body]);
}

/** Filme de `count` quadros de 1 s, chaves em `sync` (a partir de 1), bytes distintos por amostra. */
function film({ count = 12, sync = [1, 5, 9], profile = 100, sps = SPS, cts, edits, fill = 0 } = {}) {
  const samples = Array.from({ length: count }, (_, i) =>
    nal(sync.includes(i + 1) ? 0x65 : 0x41, ((i + fill) % 200) + 20, 12 + i)
  );
  return buildVideoMp4({
    deltas: Array(count).fill(1000),
    mediaScale: 1000,
    sync,
    cts,
    edits,
    samples,
    avcC: { profile, sps, pps: PPS },
  });
}

function write(built) {
  const file = join(root, `f${n++}.mp4`);
  fs.writeFileSync(file, built.file);
  return file;
}

async function layoutOf(built) {
  return readVideoLayout(write(built), built.file.length);
}

function virtualFile(original, moovTypeOffset, sidecar) {
  const bytes = Buffer.from(original);
  bytes.write("free", moovTypeOffset, "latin1");
  return Buffer.concat([bytes, sidecar]);
}

async function sampleBytes(buf, layout, i) {
  return buf.subarray(layout.offsets[i], layout.offsets[i] + layout.sizes[i]);
}

/** Quadros "regravados" de um trecho: o primeiro traz o SPS/PPS do codificador. */
function encodedRun(a, b, fill) {
  return Array.from({ length: b - a }, (_, j) => {
    const frame = nal(j === 0 ? 0x65 : 0x41, fill + j, 9 + j);
    return j === 0 ? Buffer.concat([nal(ENCODER_SPS[0], ENCODER_SPS[1], ENCODER_SPS.length), nal(0x68, 0x11, 4), frame]) : frame;
  });
}

const PARAMS_IN_BAND = Buffer.concat([Buffer.from([0, 0, 0, SPS.length]), SPS, Buffer.from([0, 0, 0, PPS.length]), PPS]);

/** Todos os bytes de uma revisão como o protocolo os entrega (com os `moov` antigos virados `free`). */
async function served(file, view) {
  const handle = await videoResilience.openRepaired(file, view);
  const buf = Buffer.alloc(view.size);
  const { bytesRead } = await handle.read(buf, 0, view.size, 0);
  await handle.close();
  expect(bytesRead).toBe(view.size);
  view.patch.apply(buf, 0);
  const tmp = join(root, `servido-${n++}.mp4`);
  fs.writeFileSync(tmp, buf);
  return { buf, layout: await readVideoLayout(tmp, buf.length) };
}

describe("readVideoLayout", () => {
  it("lê posições, tamanhos, chaves e a configuração do H.264", async () => {
    const built = film();
    const layout = await layoutOf(built);
    expect(layout.count).toBe(12);
    expect(Array.from(layout.offsets)).toEqual(built.sampleOffsets);
    expect(Array.from(layout.sync)).toEqual([0, 4, 8]);
    expect(Array.from(layout.keyframeTimes)).toEqual([0, 4, 8]);
    expect(layout.frameDelta).toBe(1000);
    expect(layout.codec).toMatchObject({ entry: "avc1", profile: 100, lengthSize: 4, codecString: "avc1.640028" });
    expect(layout.codec.parameterSets).toEqual([SPS, PPS]);
  });
});

describe("buildSidecar", () => {
  it("aponta só as amostras trocadas para o anexo; o resto e o original ficam onde estavam", async () => {
    const built = film({ cts: Array(12).fill(0) });
    const layout = await layoutOf(built);
    const replaced = new Map([4, 5, 6, 7].map((i) => [i, Buffer.from(`novo-${i}-`.repeat(3))]));
    const newCts = new Map([4, 5, 6, 7].map((i) => [i, 0]));
    const { sidecar, videoTrakTypeOffset } = buildSidecar(layout, replaced, newCts);
    const virtual = virtualFile(built.file, layout.moovPos + 4, sidecar);
    const tmp = join(root, `virtual-${n++}.mp4`);
    fs.writeFileSync(tmp, virtual);

    const after = await readVideoLayout(tmp, virtual.length);
    expect(after.count).toBe(12);
    expect(Array.from(after.sync)).toEqual([0, 4, 8]);
    for (const i of [0, 1, 2, 3, 8, 11]) {
      expect(after.offsets[i]).toBe(layout.offsets[i]);
      expect(await sampleBytes(virtual, after, i)).toEqual(await sampleBytes(built.file, layout, i));
    }
    for (const i of [4, 5, 6, 7]) {
      expect(after.offsets[i]).toBeGreaterThanOrEqual(built.file.length);
      expect(await sampleBytes(virtual, after, i)).toEqual(replaced.get(i));
    }
    expect(virtual.toString("latin1", videoTrakTypeOffset, videoTrakTypeOffset + 4)).toBe("trak");
    expect(virtual.toString("latin1", layout.moovPos + 4, layout.moovPos + 8)).toBe("free");
  });

  it("deslocamento de composição novo só nas amostras trocadas", async () => {
    const cts = [2000, 5000, 2000, 0, 2000, 5000, 2000, 0, 2000, 5000, 2000, 0];
    const built = film({ cts, edits: [{ segment: 12000, mediaTime: 2000 }] });
    const layout = await layoutOf(built);
    const replaced = new Map([4, 5, 6, 7].map((i) => [i, Buffer.from([1, 2, 3])]));
    const newCts = new Map([4, 5, 6, 7].map((i) => [i, 2000]));
    const { sidecar } = buildSidecar(layout, replaced, newCts);
    const virtual = virtualFile(built.file, layout.moovPos + 4, sidecar);
    const tmp = join(root, `virtual-${n++}.mp4`);
    fs.writeFileSync(tmp, virtual);
    const after = await readVideoLayout(tmp, virtual.length);
    expect(Array.from(after.cts)).toEqual([2000, 5000, 2000, 0, 2000, 2000, 2000, 2000, 2000, 5000, 2000, 0]);
    expect(Array.from(after.keyframeTimes)).toEqual(Array.from(layout.keyframeTimes));
  });
});

describe("buildRevision", () => {
  it("regrava só o trecho, mantém a contagem e devolve o SPS/PPS original ao quadro-chave seguinte", async () => {
    const built = film();
    const layout = await layoutOf(built);
    const samples = encodedRun(4, 8, 100);
    const original8 = await sampleBytes(built.file, layout, 8);
    const rev = buildRevision(layout, [{ a: 4, b: 8, samples }], new Map([[8, original8]]), built.file.length);
    const virtual = virtualFile(built.file, layout.moovPos + 4, rev.sidecar);
    const tmp = join(root, `virtual-${n++}.mp4`);
    fs.writeFileSync(tmp, virtual);
    const after = await readVideoLayout(tmp, virtual.length);
    expect(after.count).toBe(12);
    for (let j = 0; j < 4; j++) expect(await sampleBytes(virtual, after, 4 + j)).toEqual(samples[j]);
    expect(await sampleBytes(virtual, after, 8)).toEqual(Buffer.concat([PARAMS_IN_BAND, original8]));
    expect(await sampleBytes(virtual, after, 9)).toEqual(await sampleBytes(built.file, layout, 9));
    expect(virtual.toString("latin1", rev.moovTypeOffset, rev.moovTypeOffset + 4)).toBe("moov");
  });

  it("trechos vizinhos: o começo do segundo não ganha o SPS/PPS do primeiro", async () => {
    const built = film();
    const layout = await layoutOf(built);
    const first = encodedRun(0, 4, 60);
    const second = encodedRun(4, 8, 120);
    const original8 = await sampleBytes(built.file, layout, 8);
    const rev = buildRevision(
      layout,
      [
        { a: 0, b: 4, samples: first },
        { a: 4, b: 8, samples: second },
      ],
      new Map([[8, original8]]),
      built.file.length
    );
    const virtual = virtualFile(built.file, layout.moovPos + 4, rev.sidecar);
    const tmp = join(root, `virtual-${n++}.mp4`);
    fs.writeFileSync(tmp, virtual);
    const after = await readVideoLayout(tmp, virtual.length);
    expect(await sampleBytes(virtual, after, 4)).toEqual(second[0]);
    expect(await sampleBytes(virtual, after, 8)).toEqual(Buffer.concat([PARAMS_IN_BAND, original8]));
  });
});

describe("revisões do reparo, veredito e arquivo virtual", () => {
  it("cada revisão vai no fim do anexo; as anteriores seguem legíveis e completas", async () => {
    videoResilience.configure({ repairDir: () => join(root, "repair") });
    const built = film();
    const file = write(built);
    const original = await layoutOf(built);
    const runA = { a: 4, b: 8, samples: encodedRun(4, 8, 100) };
    const runB = { a: 0, b: 4, samples: encodedRun(0, 4, 150) };

    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: null, revision: null, complete: false });
    expect(await videoResilience.saveRepair(file, [runA])).toMatchObject({ ok: true, revision: 1 });
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: "repaired", revision: 1, complete: false });
    expect(await videoResilience.saveRepair(file, [runB, runA])).toMatchObject({ ok: true, revision: 2 });

    const stat = fs.statSync(file);
    const one = await served(file, await videoResilience.repairedView(file, stat, 1));
    const two = await served(file, await videoResilience.repairedView(file, stat, 2));
    expect(one.layout.count).toBe(12);
    expect(two.layout.count).toBe(12);
    expect(await sampleBytes(one.buf, one.layout, 0)).toEqual(await sampleBytes(built.file, original, 0));
    expect(await sampleBytes(two.buf, two.layout, 0)).toEqual(runB.samples[0]);
    for (const { buf, layout } of [one, two]) {
      for (let j = 0; j < 4; j++) expect(await sampleBytes(buf, layout, 4 + j)).toEqual(runA.samples[j]);
      expect(await sampleBytes(buf, layout, 11)).toEqual(await sampleBytes(built.file, original, 11));
    }
    // A revisão 1 é um prefixo exato do que a 2 entrega: quem a toca não vê byte mudar.
    expect(two.buf.length).toBeGreaterThan(one.buf.length);

    expect(await videoResilience.completeRepair(file, 1)).toEqual({ ok: false, reason: "stale" });
    expect(await videoResilience.completeRepair(file, 2)).toEqual({ ok: true });
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: "repaired", revision: 2, complete: true });
    expect(await videoResilience.repairedView(file, stat, 3)).toBeNull();

    // O operador trocou o arquivo: o reparo antigo não vale mais.
    fs.utimesSync(file, new Date(), new Date(Date.now() + 10_000));
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: null, revision: null, complete: false });
    expect(await videoResilience.markClean(file)).toEqual({ ok: true });
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: "clean", revision: null, complete: true });
  });

  it("recusa trecho que não bate com o índice do arquivo, sem gravar nada", async () => {
    videoResilience.configure({ repairDir: () => join(root, "repair-invalido") });
    const file = write(film());
    for (const runs of [
      [],
      [{ a: 1, b: 4, samples: encodedRun(1, 4, 10) }],
      [{ a: 4, b: 8, samples: encodedRun(4, 7, 10) }],
      [{ a: 4, b: 8, samples: ["x", "y", "z", "w"] }],
      [{ a: 4, b: 9, samples: encodedRun(4, 9, 10) }],
      [
        { a: 0, b: 8, samples: encodedRun(0, 8, 10) },
        { a: 4, b: 8, samples: encodedRun(4, 8, 10) },
      ],
    ]) {
      expect(await videoResilience.saveRepair(file, runs)).toEqual({ ok: false, reason: "invalid_runs" });
    }
    expect((await videoResilience.state(file)).verdict).toBeNull();
  });

  it("o pedido escolhe a revisão pela URL", () => {
    expect(videoResilience.repairedRevision("louvorja://local/C:/v.mp4?lj_fix=2")).toBe(2);
    expect(videoResilience.repairedRevision("louvorja://local/C:/v.mp4?lj_fix=1&lj_track=audio")).toBe(1);
    expect(videoResilience.repairedRevision("louvorja://local/C:/v.mp4")).toBeNull();
    expect(videoResilience.repairedRevision("louvorja://local/C:/v.mp4?lj_fix=0")).toBeNull();
    expect(videoResilience.repairedRevision("louvorja://local/C:/v.mp4?lj_fix=abc")).toBeNull();
  });
});
