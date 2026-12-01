/**
 * A fila prepara os vídeos da liturgia antes do culto. Ela não pode varrer
 * durante a projeção (usa o mesmo decodificador), nem repetir o trabalho de um
 * arquivo já conferido, e a projeção só pode abrir o reparo quando ele existe.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = { state: vi.fn(), markClean: vi.fn(), repair: vi.fn() };
vi.mock("@/helpers/Platform", () => ({
  default: {
    get videoResilience() {
      return api;
    },
  },
}));
const findDamagedGops = vi.fn();
vi.mock("@/helpers/VideoDamageScan", () => ({ findDamagedGops: (...a: unknown[]) => findDamagedGops(...a) }));
let playing = false;
vi.mock("@/helpers/AppData", () => ({ default: { get: () => playing } }));
vi.mock("@/helpers/Telemetry", () => ({ default: { track: vi.fn() } }));
vi.mock("@/helpers/Path", () => ({ default: { media: (dir: string) => `louvorja://local${encodeURI(dir)}` } }));
vi.mock("@/helpers/UserData", () => ({ default: { get: () => ({}) } }));

import { liturgyVideoUrl, prepareLocalVideo, repairedUrlFor } from "@/helpers/VideoRepairQueue";

let seq = 0;
const url = () => `louvorja://local/C:/videos/culto-${seq++}.mp4`;

beforeEach(() => {
  playing = false;
  for (const fn of Object.values(api)) fn.mockReset();
  findDamagedGops.mockReset();
  api.state.mockResolvedValue({ ok: true, verdict: null });
  api.markClean.mockResolvedValue({ ok: true });
  api.repair.mockResolvedValue({ ok: true, frames: 120, runs: 1, sidecar_bytes: 5_000_000, duration_ms: 3000 });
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

describe("prepareLocalVideo", () => {
  it("limpo: marca e não repara", async () => {
    findDamagedGops.mockResolvedValue({ gops: [], checked: 60, durationMs: 4000 });
    const u = url();
    await prepareLocalVideo(u);
    expect(api.markClean).toHaveBeenCalledWith(u);
    expect(api.repair).not.toHaveBeenCalled();
  });

  it("danificado: pede o reparo dos GOPs achados", async () => {
    findDamagedGops.mockResolvedValue({ gops: [11, 12, 50], checked: 121, durationMs: 4900 });
    const u = url();
    await prepareLocalVideo(u);
    expect(api.repair).toHaveBeenCalledWith(u, [11, 12, 50]);
  });

  it("arquivo já conferido não é varrido de novo", async () => {
    api.state.mockResolvedValue({ ok: true, verdict: "repaired" });
    await prepareLocalVideo(url());
    expect(findDamagedGops).not.toHaveBeenCalled();
  });

  it("o mesmo vídeo pedido duas vezes entra na fila uma vez", async () => {
    findDamagedGops.mockResolvedValue({ gops: [], checked: 1, durationMs: 1 });
    const u = url();
    await Promise.all([prepareLocalVideo(u), prepareLocalVideo(`${u}?lj_track=audio`)]);
    expect(findDamagedGops).toHaveBeenCalledTimes(1);
  });

  it("espera a mídia parar antes de varrer", async () => {
    vi.useFakeTimers();
    playing = true;
    findDamagedGops.mockResolvedValue({ gops: [], checked: 1, durationMs: 1 });
    const done = prepareLocalVideo(url());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(findDamagedGops).not.toHaveBeenCalled();
    playing = false;
    await vi.advanceTimersByTimeAsync(6000);
    await done;
    expect(findDamagedGops).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("repairedUrlFor", () => {
  it("só pede o reparo quando ele existe", async () => {
    const u = url();
    api.state.mockResolvedValue({ ok: true, verdict: "repaired" });
    expect(await repairedUrlFor(u)).toBe(`${u}?lj_fix=1`);
    expect(await repairedUrlFor(`${u}?a=1#x`)).toBe(`${u}?a=1&lj_fix=1#x`);
    api.state.mockResolvedValue({ ok: true, verdict: "clean" });
    expect(await repairedUrlFor(u)).toBe(u);
    expect(await repairedUrlFor("blob:louvorja://app/1")).toBe("blob:louvorja://app/1");
    api.state.mockRejectedValue(new Error("ipc"));
    expect(await repairedUrlFor(u)).toBe(u);
  });
});
