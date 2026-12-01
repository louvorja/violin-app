// @vitest-environment node
/**
 * Reparo virtual de vídeo: o arquivo do usuário não muda, e o protocolo entrega
 * o original seguido de um anexo com os GOPs regravados. Um ponteiro errado no
 * `moov` novo mostraria lixo no telão; um SPS/PPS esquecido depois do trecho
 * regravado estragaria todo o resto do vídeo. Os filmes são montados aqui com
 * amostras de bytes conhecidos; o ffmpeg é falso e grava um MP4 com o número de
 * quadros pedido.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const { readVideoLayout } = require("../videoResilience/mp4VideoIndex.js");
const { buildSidecar } = require("../videoResilience/repairSidecar.js");
const { repairVideo, gopRuns } = require("../videoResilience/repair.js");
const videoResilience = require("../videoResilience/index.js");
const { buildVideoMp4 } = require("./fixtures/mp4Builder.cjs");

const root = fs.mkdtempSync(join(tmpdir(), "lj-video-repair-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;

const SPS = Buffer.from([0x67, 0x64, 0x00, 0x28, 0xac, 0xd9]);
const PPS = Buffer.from([0x68, 0xee, 0x3c, 0x80]);
const X264_SPS = Buffer.from([0x67, 0x64, 0x00, 0x28, 0x11, 0x22]);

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

/** ffmpeg falso: grava, no último argumento, um MP4 com `-frames:v` quadros. */
function fakeRunFfmpeg({ frames } = {}) {
  return vi.fn(async (args) => {
    const out = args[args.length - 1];
    const count = frames ?? Number(args[args.indexOf("-frames:v") + 1]);
    const built = film({ count, sync: [1], sps: X264_SPS, fill: 100 });
    fs.writeFileSync(out, built.file);
  });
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

describe("gopRuns", () => {
  it("junta GOPs vizinhos e ignora índice inválido", () => {
    expect(gopRuns([5, 1, 2, 2, 9, -1, 1.5, 40], 10)).toEqual([[1, 3], [5, 6], [9, 10]]);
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

describe("repairVideo", () => {
  it("regrava só o trecho, mantém a contagem e devolve o SPS/PPS original ao quadro-chave seguinte", async () => {
    const built = film();
    const file = write(built);
    const runFfmpeg = fakeRunFfmpeg();
    const result = await repairVideo({
      caminho: file,
      stat: { size: built.file.length },
      gops: [1],
      workDir: join(root, "work"),
      runFfmpeg,
    });
    expect(result).toMatchObject({ frames: 4, runs: 1 });
    const args = runFfmpeg.mock.calls[0][0];
    expect(args.slice(args.indexOf("-ss"), args.indexOf("-ss") + 2)).toEqual(["-ss", "4.000000"]);
    expect(args).toContain("repeat-headers=1:keyint=4:min-keyint=4:scenecut=0:bframes=0");
    expect(args[args.indexOf("-threads") + 1]).toBe("2");

    const virtual = virtualFile(built.file, result.moovTypeOffset, result.sidecar);
    const tmp = join(root, `virtual-${n++}.mp4`);
    fs.writeFileSync(tmp, virtual);
    const after = await readVideoLayout(tmp, virtual.length);
    expect(after.count).toBe(12);
    const idr = await sampleBytes(virtual, after, 8);
    const prefix = Buffer.concat([Buffer.from([0, 0, 0, SPS.length]), SPS, Buffer.from([0, 0, 0, PPS.length]), PPS]);
    expect(idr.subarray(0, prefix.length)).toEqual(prefix);
    expect(idr.subarray(prefix.length)).toEqual(await sampleBytes(built.file, await layoutOf(built), 8));
    expect(fs.readdirSync(join(root, "work"))).toEqual([]);
  });

  it("recusa quando o ffmpeg não devolve o mesmo número de quadros", async () => {
    const built = film();
    await expect(
      repairVideo({
        caminho: write(built),
        stat: { size: built.file.length },
        gops: [0],
        workDir: join(root, "work"),
        runFfmpeg: fakeRunFfmpeg({ frames: 3 }),
      })
    ).rejects.toMatchObject({ reason: "frame_count" });
  });

  it("perfil que o x264 em 8 bits não reproduz não é reparado", async () => {
    const built = film({ profile: 110 });
    await expect(
      repairVideo({
        caminho: write(built),
        stat: { size: built.file.length },
        gops: [0],
        workDir: join(root, "work"),
        runFfmpeg: fakeRunFfmpeg(),
      })
    ).rejects.toMatchObject({ reason: "profile" });
  });
});

describe("veredito, reparo e arquivo virtual", () => {
  function fakeRunner() {
    const runFfmpeg = fakeRunFfmpeg();
    return {
      ensure: vi.fn(async () => "/bin/ffmpeg-falso"),
      killTree: vi.fn(),
      spawn: vi.fn((_bin, args) => {
        const child = new EventEmitter();
        child.stderr = null;
        runFfmpeg(args).then(
          () => child.emit("close", 0),
          () => child.emit("close", 1)
        );
        return child;
      }),
    };
  }

  it("limpo, reparado e invalidado quando o arquivo muda", async () => {
    const repairDir = join(root, "repair");
    const runner = fakeRunner();
    videoResilience.configure({ repairDir: () => repairDir, ffmpeg: () => runner });
    const built = film();
    const file = write(built);

    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: null });
    const result = await videoResilience.repair(file, [1]);
    expect(result).toMatchObject({ ok: true, frames: 4, runs: 1 });
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: "repaired" });

    const stat = fs.statSync(file);
    const view = await videoResilience.repairedView(file, stat);
    expect(view.size).toBe(stat.size + result.sidecar_bytes);
    const handle = await videoResilience.openRepaired(file, view);
    const buf = Buffer.alloc(view.size);
    const { bytesRead } = await handle.read(buf, 0, view.size, 0);
    await handle.close();
    expect(bytesRead).toBe(view.size);
    expect(buf.subarray(0, 64)).toEqual(built.file.subarray(0, 64));
    // Leitura que cruza a fronteira original → anexo.
    const cross = Buffer.alloc(32);
    const again = await videoResilience.openRepaired(file, view);
    await again.read(cross, 0, 32, stat.size - 16);
    await again.close();
    expect(cross).toEqual(buf.subarray(stat.size - 16, stat.size + 16));

    // O operador trocou o arquivo: o veredito antigo não vale mais.
    fs.utimesSync(file, new Date(), new Date(Date.now() + 10_000));
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: null });
    expect(await videoResilience.markClean(file)).toEqual({ ok: true });
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: "clean" });
  });

  it("sem ffmpeg o reparo diz o motivo e nada é gravado", async () => {
    const repairDir = join(root, "repair-sem-ffmpeg");
    videoResilience.configure({
      repairDir: () => repairDir,
      ffmpeg: () => ({ ensure: async () => Promise.reject(new Error("offline")), spawn: vi.fn(), killTree: vi.fn() }),
    });
    const file = write(film());
    expect(await videoResilience.repair(file, [1])).toEqual({ ok: false, reason: "ffmpeg_unavailable" });
    expect(await videoResilience.state(file)).toEqual({ ok: true, verdict: null });
  });

  it("o pedido só usa o reparo quando a URL traz lj_fix=1", () => {
    expect(videoResilience.wantsRepaired("louvorja://local/C:/v.mp4?lj_fix=1")).toBe(true);
    expect(videoResilience.wantsRepaired("louvorja://local/C:/v.mp4?lj_fix=1&lj_track=audio")).toBe(true);
    expect(videoResilience.wantsRepaired("louvorja://local/C:/v.mp4")).toBe(false);
  });

  it("o IPC recusa lista de GOPs inválida antes de qualquer trabalho", async () => {
    const handlers = {};
    videoResilience.registerIpc({ handle: (name, fn) => (handlers[name] = fn) }, async () => write(film()));
    const repair = handlers["videoResilience:repair"];
    for (const bad of [[], "1", [1.5], Array(10_001).fill(1)]) {
      expect(await repair({}, "louvorja://local/v.mp4", bad)).toEqual({ ok: false, reason: "invalid_gops" });
    }
  });
});
