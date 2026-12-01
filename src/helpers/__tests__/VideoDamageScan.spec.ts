/**
 * A varredura decide quais GOPs o ffmpeg vai regravar: GOP danificado que passa
 * despercebido derruba a projeção; GOP bom marcado à toa custa regravação. O
 * decodificador aqui é falso e recusa o quadro cujo primeiro byte é 0xBD, como o
 * VideoToolbox recusa o trecho danificado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const scanPlan = vi.fn();
vi.mock("@/helpers/Platform", () => ({
  default: {
    get videoResilience() {
      return { scanPlan };
    },
  },
}));

const fetchWithTimeout = vi.fn();
vi.mock("@/helpers/Http", () => ({
  NET_TIMEOUT: { MEDIA: 30000 },
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeout(...args),
}));

import { findDamagedGops, gopRanges } from "@/helpers/VideoDamageScan";

const BAD = 0xbd;
let failOnce = new Set<number>();
let decoders = 0;

class FakeDecoder {
  state = "unconfigured";
  decodeQueueSize = 0;
  private failed = false;
  constructor(private init: { output: (f: { close: () => void }) => void; error: (e: Error) => void }) {
    decoders++;
  }
  configure() {
    this.state = "configured";
  }
  decode(chunk: { data: Uint8Array; timestamp: number }) {
    const transient = failOnce.has(chunk.timestamp);
    if (chunk.data[0] === BAD || transient) {
      failOnce.delete(chunk.timestamp);
      this.failed = true;
      this.state = "closed";
      queueMicrotask(() => this.init.error(new Error("Decoding error.")));
      return;
    }
    this.init.output({ close() {} });
  }
  async flush() {
    await Promise.resolve();
    if (this.failed) throw new Error("closed");
  }
  close() {
    this.state = "closed";
  }
  static async isConfigSupported() {
    return { supported: true };
  }
}

class FakeChunk {
  data: Uint8Array;
  timestamp: number;
  constructor(init: { data: Uint8Array; timestamp: number }) {
    this.data = init.data;
    this.timestamp = init.timestamp;
  }
}

/** Arquivo falso: 3 GOPs de 4 amostras de 10 bytes, intercaladas com "áudio". */
function fixture(badSample?: number) {
  const offsets: number[] = [];
  const sizes: number[] = [];
  const file = new Uint8Array(400);
  for (let i = 0; i < 12; i++) {
    offsets.push(i * 30 + 5);
    sizes.push(10);
    file.fill(i + 1, i * 30 + 5, i * 30 + 15);
  }
  if (badSample !== undefined) file[offsets[badSample]] = BAD;
  return { file, plan: { ok: true, codec: "avc1.640028", description: new Uint8Array([1]), offsets, sizes, sync: [0, 4, 8], frameUs: 1000 } };
}

function serve(file: Uint8Array) {
  return vi.fn(async (_url: string, init: { headers: { Range: string } }) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range)!;
    const slice = file.slice(Number(a), Number(b) + 1);
    return { status: 206, arrayBuffer: async () => slice.buffer };
  });
}

beforeEach(() => {
  failOnce = new Set();
  decoders = 0;
  vi.stubGlobal("VideoDecoder", FakeDecoder);
  vi.stubGlobal("EncodedVideoChunk", FakeChunk);
});

afterEach(() => vi.unstubAllGlobals());

describe("gopRanges", () => {
  it("um pedido de faixa por GOP, dividido quando passa do teto", () => {
    expect(gopRanges([0, 30, 60], [10, 10, 10], 0, 3)).toEqual([{ start: 0, end: 70, first: 0, last: 2 }]);
    expect(gopRanges([0, 30, 60], [10, 10, 10], 0, 3, 45)).toEqual([
      { start: 0, end: 40, first: 0, last: 1 },
      { start: 60, end: 70, first: 2, last: 2 },
    ]);
  });
});

describe("findDamagedGops", () => {
  it("acha só o GOP do quadro recusado", async () => {
    const { file, plan } = fixture(6);
    scanPlan.mockResolvedValue(plan);
    fetchWithTimeout.mockImplementation(serve(file));
    const waitTurn = vi.fn(async () => {});
    const result = await findDamagedGops("louvorja://local/v.mp4", { waitTurn });
    expect(result?.gops).toEqual([1]);
    expect(result?.checked).toBe(3);
    expect(waitTurn).toHaveBeenCalledTimes(3);
  });

  it("falha passageira (uma vez só) não marca o GOP", async () => {
    const { file, plan } = fixture();
    scanPlan.mockResolvedValue(plan);
    fetchWithTimeout.mockImplementation(serve(file));
    failOnce.add(9 * 1000);
    expect((await findDamagedGops("louvorja://local/v.mp4"))?.gops).toEqual([]);
  });

  it("vídeo limpo: nenhum GOP, um decodificador por GOP", async () => {
    const { file, plan } = fixture();
    scanPlan.mockResolvedValue(plan);
    fetchWithTimeout.mockImplementation(serve(file));
    expect((await findDamagedGops("louvorja://local/v.mp4"))?.gops).toEqual([]);
    expect(decoders).toBe(3);
  });

  it("não varre o que não sabe: plano inválido, codec sem suporte, sem WebCodecs ou cancelado", async () => {
    const { file, plan } = fixture();
    fetchWithTimeout.mockImplementation(serve(file));
    scanPlan.mockResolvedValue({ ok: false, reason: "codec" });
    expect(await findDamagedGops("louvorja://local/v.mp4")).toBeNull();
    scanPlan.mockResolvedValue({ ...plan, sync: [1, 4] });
    expect(await findDamagedGops("louvorja://local/v.mp4")).toBeNull();

    scanPlan.mockResolvedValue(plan);
    vi.stubGlobal("VideoDecoder", Object.assign(class extends FakeDecoder {}, { isConfigSupported: async () => ({ supported: false }) }));
    expect(await findDamagedGops("louvorja://local/v.mp4")).toBeNull();

    vi.stubGlobal("VideoDecoder", FakeDecoder);
    const controller = new AbortController();
    controller.abort();
    expect(await findDamagedGops("louvorja://local/v.mp4", { signal: controller.signal })).toBeNull();
  });
});
