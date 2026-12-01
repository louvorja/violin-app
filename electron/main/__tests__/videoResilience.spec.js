// @vitest-environment node
/**
 * O índice decide para onde a imagem salta depois de um trecho danificado, e a
 * visão só de áudio troca exatamente 4 bytes do arquivo: um quadro-chave fora do
 * lugar faria a imagem cair de novo no trecho estragado, e um byte trocado no
 * lugar errado estragaria o som. Os arquivos são montados aqui com tempos
 * conhecidos (B-frames, lista de edição, edição vazia, `ctts` com sinal).
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const { readVideoIndex } = require("../videoResilience/mp4VideoIndex.js");
const videoResilience = require("../videoResilience/index.js");
const { buildVideoMp4 } = require("./fixtures/mp4Builder.cjs");

const root = fs.mkdtempSync(join(tmpdir(), "lj-video-resilience-"));
let n = 0;

function write(built) {
  const file = join(root, `v${n++}.mp4`);
  fs.writeFileSync(file, built.file);
  return file;
}

async function index(opts) {
  const built = buildVideoMp4(opts);
  const file = write(built);
  return { built, file, index: await readVideoIndex(file, built.file.length) };
}

async function reason(opts) {
  try {
    await index(opts);
  } catch (error) {
    return error.reason;
  }
  return null;
}

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("readVideoIndex — quadros-chave em segundos de apresentação", () => {
  it("vídeo simples: chave a cada 4 amostras de 1001/30000 s", async () => {
    const { index: r } = await index({ deltas: Array(12).fill(1001), sync: [1, 5, 9] });
    expect(r.keyframes).toEqual([0, 4004 / 30000, 8008 / 30000].map((t) => Math.round(t * 1e6) / 1e6));
  });

  it("B-frames: soma o deslocamento de composição e desconta a primeira edição (como o ffprobe)", async () => {
    // Padrão I P B B com atraso de 2 quadros; a edição corta esse atraso.
    const cts = [2002, 5005, 2002, 0, 2002, 5005, 2002, 0];
    const { index: r } = await index({
      deltas: Array(8).fill(1001),
      cts,
      sync: [1, 5],
      edits: [{ segment: 8000, mediaTime: 2002 }],
    });
    expect(r.keyframes).toEqual([0, (4 * 1001) / 30000].map((t) => Math.round(t * 1e6) / 1e6));
  });

  it("edição vazia no começo atrasa a apresentação (escala do filme)", async () => {
    const { index: r } = await index({
      deltas: Array(4).fill(1000),
      mediaScale: 1000,
      movieScale: 600,
      sync: [1, 3],
      edits: [
        { segment: 300, mediaTime: -1 },
        { segment: 4000, mediaTime: 0 },
      ],
    });
    expect(r.keyframes).toEqual([0.5, 2.5]);
  });

  it("`ctts` versão 1 aceita deslocamento negativo", async () => {
    const { index: r } = await index({
      deltas: Array(4).fill(1000),
      mediaScale: 1000,
      cts: [0, -500, 0, 0],
      ctsSigned: true,
      sync: [1, 2],
    });
    expect(r.keyframes).toEqual([0, 0.5]);
  });

  it("caixas de 64 bits (`mdhd` e `elst` versão 1)", async () => {
    const { index: r } = await index({
      deltas: Array(6).fill(512),
      mediaScale: 12800,
      mdhd64: true,
      edits64: true,
      edits: [{ segment: 6000, mediaTime: 1024 }],
      cts: [1024, 1024, 1024, 1024, 1024, 1024],
      sync: [1, 4],
    });
    expect(r.keyframes).toEqual([0, 0.12]);
  });

  it("ordena e não repete chaves", async () => {
    const { index: r } = await index({ deltas: Array(6).fill(1000), mediaScale: 1000, sync: [4, 1, 4] });
    expect(r.keyframes).toEqual([0, 3]);
  });

  it("sem `stss` toda amostra é chave: não devolve lista (salto sem índice)", async () => {
    const { index: r } = await index({ deltas: Array(4).fill(1000), sync: null });
    expect(r.keyframes).toBeNull();
  });

  it("recusa o que não sabe ler, com o motivo", async () => {
    expect(await reason({ deltas: [1000], fragmented: true })).toBe("fragmented");
    expect(await reason({ deltas: [1000], sync: [9] })).toBe("stss_outside");
  });
});

describe("visão só de áudio", () => {
  it("só existe com áudio que o Chromium toca", async () => {
    expect((await index({ deltas: [1000] })).index.playableAudio).toBe(true);
    expect((await index({ deltas: [1000], audioCodec: "Opus" })).index.playableAudio).toBe(true);
    expect((await index({ deltas: [1000], audioCodec: "ac-3" })).index.playableAudio).toBe(false);
    expect((await index({ deltas: [1000], audioCodec: null })).index.playableAudio).toBe(false);
  });

  it("aponta o tipo do `trak` de vídeo e troca só esses 4 bytes, mesmo partidos entre pedaços", async () => {
    const built = buildVideoMp4({ deltas: Array(4).fill(1000), sync: [1] });
    const file = write(built);
    const stat = fs.statSync(file);
    expect(built.file.toString("latin1", built.videoTrakTypeOffset, built.videoTrakTypeOffset + 4)).toBe("trak");

    const view = await videoResilience.audioOnlyView(file, stat);
    expect(view.waitFor()).toBeNull();
    const at = built.videoTrakTypeOffset;
    for (const split of [at - 3, at, at + 1, at + 2, at + 3, at + 4]) {
      const served = Buffer.from(built.file);
      const a = served.subarray(0, split);
      const b = served.subarray(split);
      view.apply(a, 0);
      view.apply(b, split);
      const expected = Buffer.from(built.file);
      expected.write("free", at, "latin1");
      expect(Buffer.concat([a, b]).equals(expected)).toBe(true);
    }
  });

  it("sem áudio tocável não há visão: o protocolo serve o arquivo como está", async () => {
    const file = write(buildVideoMp4({ deltas: [1000], audioCodec: "ac-3" }));
    expect(await videoResilience.audioOnlyView(file, fs.statSync(file))).toBeNull();
  });

  it("reconhece o pedido pelo parâmetro da URL", () => {
    expect(videoResilience.wantsAudioOnly("louvorja://local/C:/v.mp4?lj_track=audio")).toBe(true);
    expect(videoResilience.wantsAudioOnly("louvorja://local/C:/v.mp4")).toBe(false);
    expect(videoResilience.wantsAudioOnly("louvorja://local/C:/v.mp4?lj_track=video")).toBe(false);
    expect(videoResilience.wantsAudioOnly("não é url")).toBe(false);
  });
});

describe("inspect e IPC", () => {
  it("devolve chaves e se há visão só de áudio; motivo quando não lê", async () => {
    const file = write(buildVideoMp4({ deltas: Array(8).fill(1000), mediaScale: 1000, sync: [1, 5] }));
    expect(await videoResilience.inspect(file)).toEqual({ ok: true, keyframes: [0, 4], audioOnly: true });
    expect(await videoResilience.inspect(join(root, "nao-existe.mp4"))).toEqual({ ok: false, reason: "not_found" });
    expect(await videoResilience.inspect(root)).toEqual({ ok: false, reason: "not_file" });
    const fragmented = write(buildVideoMp4({ deltas: [1000], fragmented: true }));
    expect(await videoResilience.inspect(fragmented)).toEqual({ ok: false, reason: "fragmented" });
  });

  it("arquivo trocado no disco é relido (tamanho/mtime)", async () => {
    const file = join(root, "trocado.mp4");
    fs.writeFileSync(file, buildVideoMp4({ deltas: Array(4).fill(1000), mediaScale: 1000, sync: [1] }).file);
    expect((await videoResilience.inspect(file)).keyframes).toEqual([0]);
    fs.writeFileSync(file, buildVideoMp4({ deltas: Array(6).fill(1000), mediaScale: 1000, sync: [1, 3, 5] }).file);
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect((await videoResilience.inspect(file)).keyframes).toEqual([0, 2, 4]);
  });

  it("o IPC valida a URL e só lê arquivo local resolvido pelo protocolo", async () => {
    const handlers = {};
    const ipcMain = { handle: (name, fn) => (handlers[name] = fn) };
    const file = write(buildVideoMp4({ deltas: Array(4).fill(1000), mediaScale: 1000, sync: [1, 3] }));
    const filePathForUrl = vi.fn(async (url) => (url === "louvorja://local/ok.mp4" ? file : null));
    videoResilience.registerIpc(ipcMain, filePathForUrl);
    const inspect = handlers["videoResilience:inspect"];
    expect(await inspect({}, 42)).toEqual({ ok: false, reason: "invalid_url" });
    expect(await inspect({}, "x".repeat(5000))).toEqual({ ok: false, reason: "invalid_url" });
    expect(await inspect({}, "https://exemplo.com/v.mp4")).toEqual({ ok: false, reason: "not_local" });
    expect(await inspect({}, "louvorja://local/ok.mp4")).toEqual({ ok: true, keyframes: [0, 2], audioOnly: true });
  });
});
