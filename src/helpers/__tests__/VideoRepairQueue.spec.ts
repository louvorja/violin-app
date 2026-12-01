/**
 * A fila prepara os vídeos da liturgia antes do culto e repara ao vivo o vídeo
 * projetado sem preparo. Antes do culto ela não pode varrer durante a projeção
 * (usa o mesmo decodificador); ao vivo ela não pode esperar, começa onde o som
 * está e avisa cada revisão; e não repete o trabalho de um arquivo já conferido.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = { state: vi.fn(), markClean: vi.fn(), saveRepair: vi.fn(), completeRepair: vi.fn() };
vi.mock("@/helpers/Platform", () => ({
  default: {
    get videoResilience() {
      return api;
    },
  },
}));
const SYNC = [0, 10, 20, 30, 40];
const loadScanPlan = vi.fn();
const isGopDamaged = vi.fn();
vi.mock("@/helpers/VideoDamageScan", () => ({
  loadScanPlan: (...a: unknown[]) => loadScanPlan(...a),
  isGopDamaged: (...a: unknown[]) => isGopDamaged(...a),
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
const plan = { plan: { sync: SYNC, sizes: Array(50).fill(1) }, config: {} };

function damaged(gops: number[]) {
  isGopDamaged.mockImplementation(async (_u: string, _l: unknown, g: number) => gops.includes(g));
}

beforeEach(() => {
  playing = false;
  for (const fn of Object.values(api)) fn.mockReset();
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
  let revision = 0;
  api.state.mockResolvedValue({ ok: true, verdict: null, revision: null, complete: false });
  api.markClean.mockResolvedValue({ ok: true });
  api.saveRepair.mockImplementation(async () => ({ ok: true, revision: ++revision, sidecar_bytes: 1000 }));
  api.completeRepair.mockResolvedValue({ ok: true });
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
    expect(api.markClean).toHaveBeenCalledWith(u);
    expect(repairRun).not.toHaveBeenCalled();
  });

  it("danificado: regrava cada trecho, grava uma revisão com tudo até ali e fecha a última", async () => {
    damaged([1, 2, 4]);
    const u = url();
    await prepareLocalVideo(u);
    expect(repairRun.mock.calls.map((c) => [c[2], c[3]])).toEqual([
      [10, 30],
      [40, 50],
    ]);
    expect(api.saveRepair).toHaveBeenCalledTimes(2);
    expect(api.saveRepair.mock.calls[1][1].map((r: { a: number; b: number }) => [r.a, r.b])).toEqual([
      [10, 30],
      [40, 50],
    ]);
    expect(api.completeRepair).toHaveBeenCalledWith(u, 2);
    expect(api.markClean).not.toHaveBeenCalled();
  });

  it("trecho que não deu para regravar não impede os outros", async () => {
    damaged([0, 3]);
    repairRun.mockImplementationOnce(async () => ({ ok: false, reason: "keyframe" }));
    const u = url();
    await prepareLocalVideo(u);
    expect(api.saveRepair).toHaveBeenCalledTimes(1);
    expect(api.saveRepair.mock.calls[0][1].map((r: { a: number }) => r.a)).toEqual([30]);
    expect(api.completeRepair).toHaveBeenCalledWith(u, 1);
  });

  it("arquivo já conferido inteiro não é varrido de novo; reparo ao vivo interrompido é", async () => {
    api.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 3, complete: true });
    await prepareLocalVideo(url());
    expect(loadScanPlan).not.toHaveBeenCalled();
    api.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 3, complete: false });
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
    expect(api.completeRepair).toHaveBeenCalledWith(u, 2);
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
    api.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 4, complete: true });
    expect(await repairedUrlFor(u)).toBe(`${u}?lj_fix=4`);
    expect(await repairedUrlFor(`${u}?a=1#x`)).toBe(`${u}?a=1&lj_fix=4#x`);
    expect(await repairedUrlFor(`${u}?lj_fix=2`)).toBe(`${u}?lj_fix=4`);
    api.state.mockResolvedValue({ ok: true, verdict: "repaired", revision: 4, complete: false });
    expect(await repairedUrlFor(u)).toBe(u);
    api.state.mockResolvedValue({ ok: true, verdict: "clean", revision: null, complete: true });
    expect(await repairedUrlFor(u)).toBe(u);
    expect(await repairedUrlFor("blob:louvorja://app/1")).toBe("blob:louvorja://app/1");
    api.state.mockRejectedValue(new Error("ipc"));
    expect(await repairedUrlFor(u)).toBe(u);
  });
});
