/**
 * A fila prepara os vídeos da liturgia antes do culto e repara ao vivo o vídeo
 * projetado sem preparo. Antes do culto ela não pode varrer durante a projeção
 * (usa o mesmo decodificador); ao vivo ela não pode esperar, começa onde o som
 * está e avisa cada revisão; e não repete o trabalho de um arquivo já conferido.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = { state: vi.fn(), markClean: vi.fn(), saveRevision: vi.fn(), completeRepair: vi.fn() };
vi.mock("@/helpers/VideoRepairStore", () => ({
  repairStoreFor: (url: string) => (/^(louvorja:|\/__opfs\/)/.test(url) ? store : null),
}));
const buildRevision = vi.fn();
vi.mock("@root/electron/shared/mp4Video.mjs", () => ({ buildRevision: (...a: unknown[]) => buildRevision(...a) }));
vi.mock("@/helpers/IndexedDB", () => ({ default: { get: async () => null } }));
const SYNC = [0, 10, 20, 30, 40];
const loadScanPlan = vi.fn();
const isGopDamaged = vi.fn();
vi.mock("@/helpers/VideoDamageScan", () => ({
  loadScanPlan: (...a: unknown[]) => loadScanPlan(...a),
  isGopDamaged: (...a: unknown[]) => isGopDamaged(...a),
  readSamples: async (_u: string, _p: unknown, b: number) => [new Uint8Array([0, 0, 0, 1, 0x65, b])],
  gopAt: (_plan: unknown, seconds: number) => Math.floor(seconds / 10),
  gopBounds: (_plan: unknown, g: number) => [SYNC[g], g + 1 < SYNC.length ? SYNC[g + 1] : 50],
}));
const repairRun = vi.fn();
vi.mock("@/helpers/VideoDamageRepair", () => ({ repairRun: (...a: unknown[]) => repairRun(...a) }));
let playing = false;
vi.mock("@/helpers/AppData", () => ({ default: { get: () => playing } }));
vi.mock("@/helpers/Telemetry", () => ({ default: { track: vi.fn() } }));
vi.mock("@/helpers/Path", () => ({ default: { media: (dir: string) => `louvorja://local${encodeURI(dir)}` } }));
vi.mock("@/helpers/UserData", () => ({ default: { get: () => ({}) } }));

import { liturgyVideoUrl, prepareLocalVideo, repairedUrlFor } from "@/helpers/VideoRepairQueue";

let seq = 0;
const url = () => `louvorja://local/C:/videos/culto-${seq++}.mp4`;
const LAYOUT = { fileSize: 1000, moovPos: 100, count: 50 };
const plan = { plan: { sync: SYNC, sizes: Array(50).fill(1) }, config: {}, layout: LAYOUT };

function damaged(gops: number[]) {
  isGopDamaged.mockImplementation(async (_u: string, _l: unknown, g: number) => gops.includes(g));
}

beforeEach(() => {
  playing = false;
  loadScanPlan.mockReset().mockResolvedValue(plan);
  isGopDamaged.mockReset();
  repairRun.mockReset().mockImplementation(async (_u: string, _l: unknown, a: number, b: number) => ({
    ok: true,
    samples: Array.from({ length: b - a }, () => new Uint8Array([0, 0, 0, 1, a])),
    skippedPackets: 0,
    fromPreviousGop: false,
    passes: 1,
    encoder: "hardware/avc1.640028/quantizer",
  }));
  for (const fn of Object.values(store)) fn.mockReset();
  store.state.mockResolvedValue({ ok: true, verdict: null, revision: null, complete: false, fileSize: 1000, sidecarSize: 0, revs: [] });
  store.markClean.mockResolvedValue(true);
  store.saveRevision.mockImplementation(async (_u: string, r: { entry: { rev: number } }) => r.entry.rev);
  store.completeRepair.mockResolvedValue(true);
  // Cada revisão: 10 bytes por trecho; o moov novo depois deles.
  buildRevision.mockReset().mockImplementation((_l: unknown, runs: unknown[], _a: unknown, base: number) => ({
    sidecar: new Uint8Array(runs.length * 10),
    moovTypeOffset: base + runs.length * 10 - 6,
    videoTrakTypeOffset: base + runs.length * 10 - 2,
  }));
  damaged([]);
});

describe("liturgyVideoUrl", () => {
  it("só arquivo de vídeo MP4/MOV no disco", () => {
    expect(liturgyVideoUrl({ tipo: "arquivo" as never, dir: "/Users/a/culto.mp4" })).toBe("louvorja://local/Users/a/culto.mp4");
    expect(liturgyVideoUrl({ tipo: "arquivo" as never, dir: "louvorja://local/C:/v.MOV?x=1" })).toBe("louvorja://local/C:/v.MOV");
    expect(liturgyVideoUrl({ tipo: "arquivo" as never, dir: "/Users/a/culto.avi" })).toBeNull();
    expect(liturgyVideoUrl({ tipo: "arquivo" as never, dir: "/Users/a/culto.mp4", ref_id: "web-1" })).toBeNull();
    expect(liturgyVideoUrl({ tipo: "musica" as never, dir: "/Users/a/culto.mp4" })).toBeNull();
  });
});

describe("prepareLocalVideo (antes do culto)", () => {
  it("limpo: marca e não regrava", async () => {
    const u = url();
    await prepareLocalVideo(u);
    expect(isGopDamaged).toHaveBeenCalledTimes(5);
    expect(store.markClean).toHaveBeenCalledWith(u, 1000);
    expect(repairRun).not.toHaveBeenCalled();
  });

  it("danificado: regrava cada trecho e acrescenta ao anexo uma revisão com tudo até ali", async () => {
    damaged([1, 2, 4]);
    const u = url();
    await prepareLocalVideo(u);
    expect(repairRun.mock.calls.map((c) => [c[2], c[3]])).toEqual([
      [10, 30],
      [40, 50],
    ]);
    // A segunda revisão traz os dois trechos, começa onde a primeira terminou e vira
    // `free` o moov original e o da primeira.
    expect(buildRevision.mock.calls[1][1].map((r: { a: number; b: number }) => [r.a, r.b])).toEqual([
      [10, 30],
      [40, 50],
    ]);
    expect(buildRevision.mock.calls.map((c) => c[3])).toEqual([1000, 1010]);
    expect(store.saveRevision.mock.calls.map((c) => [c[1].start, c[1].entry])).toEqual([
      [0, { rev: 1, end: 10, free: [104], moovTypeOffset: 1004, videoTrakTypeOffset: 1008 }],
      [10, { rev: 2, end: 30, free: [104, 1004], moovTypeOffset: 1024, videoTrakTypeOffset: 1028 }],
    ]);
    // O quadro-chave depois de cada trecho volta ao SPS/PPS original: a amostra original vai junto.
    expect([...buildRevision.mock.calls[1][2].keys()]).toEqual([30]);
    expect(store.completeRepair).toHaveBeenCalledWith(u, 2);
    expect(store.markClean).not.toHaveBeenCalled();
  });

  it("reparo ao vivo interrompido: a revisão nova continua o anexo que já existe", async () => {
    damaged([3]);
    const prior = { rev: 2, end: 40, free: [104, 1010], moovTypeOffset: 1034, videoTrakTypeOffset: 1038 };
    store.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 2, complete: false, fileSize: 1000, sidecarSize: 40, revs: [prior] });
    await prepareLocalVideo(url());
    expect(buildRevision.mock.calls[0][3]).toBe(1040);
    expect(store.saveRevision.mock.calls[0][1]).toMatchObject({ start: 40, entry: { rev: 3, end: 50, free: [104, 1034] } });
  });

  it("trecho que não deu para regravar não impede os outros", async () => {
    damaged([0, 3]);
    repairRun.mockImplementationOnce(async () => ({ ok: false, reason: "keyframe" }));
    const u = url();
    await prepareLocalVideo(u);
    expect(store.saveRevision).toHaveBeenCalledTimes(1);
    expect(buildRevision.mock.calls[0][1].map((r: { a: number }) => r.a)).toEqual([30]);
    expect(store.completeRepair).toHaveBeenCalledWith(u, 1);
  });

  it("arquivo já conferido inteiro não é varrido de novo; reparo ao vivo interrompido é", async () => {
    store.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 3, complete: true });
    await prepareLocalVideo(url());
    expect(loadScanPlan).not.toHaveBeenCalled();
    store.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 3, complete: false });
    await prepareLocalVideo(url());
    expect(loadScanPlan).toHaveBeenCalledTimes(1);
  });

  it("o mesmo vídeo pedido duas vezes entra na fila uma vez; formato sem índice nem entra", async () => {
    const u = url();
    await Promise.all([prepareLocalVideo(u), prepareLocalVideo(`${u}?lj_track=audio`)]);
    expect(loadScanPlan).toHaveBeenCalledTimes(1);
    await prepareLocalVideo("louvorja://local/C:/videos/culto.webm");
    expect(loadScanPlan).toHaveBeenCalledTimes(1);
  });

  it("espera a mídia parar antes de varrer", async () => {
    vi.useFakeTimers();
    try {
      playing = true;
      const done = prepareLocalVideo(url());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(loadScanPlan).not.toHaveBeenCalled();
      playing = false;
      await vi.advanceTimersByTimeAsync(6000);
      await done;
      expect(loadScanPlan).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("prepareLocalVideo (ao vivo)", () => {
  it("não espera a mídia, começa no GOP que toca e avisa cada revisão", async () => {
    playing = true;
    damaged([0, 3]);
    const onRevision = vi.fn();
    const u = url();
    await prepareLocalVideo(u, { live: { startAt: () => 25, onRevision } });
    // Som aos 25 s → GOP 2; um antes pela folga → 1, 2, 3, 4 e depois o 0.
    expect(isGopDamaged.mock.calls.map((c) => c[2])).toEqual([1, 2, 3, 4, 0]);
    expect(repairRun.mock.calls.map((c) => c[2])).toEqual([30, 0]);
    expect(onRevision.mock.calls).toEqual([[1], [2]]);
    expect(store.completeRepair).toHaveBeenCalledWith(u, 2);
  });

  it("vídeo da fila promovido ao vivo: o mesmo trabalho, sem esperar a mídia", async () => {
    vi.useFakeTimers();
    try {
      playing = true;
      damaged([2]);
      const u = url();
      const queued = prepareLocalVideo(u);
      await vi.advanceTimersByTimeAsync(1000);
      expect(loadScanPlan).not.toHaveBeenCalled();
      const onRevision = vi.fn();
      const live = prepareLocalVideo(u, { live: { startAt: () => 0, onRevision } });
      await vi.advanceTimersByTimeAsync(10);
      await live;
      expect(onRevision).toHaveBeenCalledWith(1);
      await vi.advanceTimersByTimeAsync(6000);
      await queued;
      expect(loadScanPlan).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("repairedUrlFor", () => {
  it("abre a revisão só quando o arquivo inteiro foi conferido", async () => {
    const u = url();
    store.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 4, complete: true });
    expect(await repairedUrlFor(u)).toBe(`${u}?lj_fix=4`);
    expect(await repairedUrlFor(`${u}?a=1#x`)).toBe(`${u}?a=1&lj_fix=4#x`);
    expect(await repairedUrlFor(`${u}?lj_fix=2`)).toBe(`${u}?lj_fix=4`);
    store.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 4, complete: false });
    expect(await repairedUrlFor(u)).toBe(u);
    store.state.mockResolvedValue({ ok: true, verdict: "clean", revision: null, complete: true });
    expect(await repairedUrlFor(u)).toBe(u);
    expect(await repairedUrlFor("blob:louvorja://app/1")).toBe("blob:louvorja://app/1");
    store.state.mockRejectedValue(new Error("ipc"));
    expect(await repairedUrlFor(u)).toBe(u);
  });
});
