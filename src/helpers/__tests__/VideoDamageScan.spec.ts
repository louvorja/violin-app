/**
 * A varredura decide quais GOPs vão ser regravados: GOP danificado que passa
 * despercebido derruba a projeção; GOP bom marcado à toa custa regravação. O
 * decodificador aqui é falso e recusa o quadro cujo primeiro byte é 0xBD, como o
 * VideoToolbox recusa o trecho danificado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readLayoutAt = vi.fn();
vi.mock("@/helpers/Mp4Source", () => ({ readLayoutAt: (...a: unknown[]) => readLayoutAt(...a) }));

/** Layout falso: o que o leitor compartilhado devolveria para este plano (µs = escala da mídia). */
function layoutFor(p: { offsets: number[]; sizes: number[]; sync: number[]; pts: number[]; frameUs: number }) {
  return {
    fileSize: 1000,
    moovPos: 0,
    count: p.sizes.length,
    offsets: p.offsets,
    sizes: p.sizes,
    sync: p.sync,
    dts: p.pts,
    cts: null,
    timescale: 1_000_000,
    frameDelta: p.frameUs,
    codec: { codecString: "avc1.640028", description: new Uint8Array([1]), lengthSize: 4 },
  };
}

const fetchWithTimeout = vi.fn();
vi.mock("@/helpers/Http", () => ({
  NET_TIMEOUT: { MEDIA: 30000 },
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeout(...args),
}));

import { decodeChunks, gopAt, gopRanges, isGopDamaged, loadScanPlan, readSamples } from "@/helpers/VideoDamageScan";

const BAD = 0xbd;
let failOnce = new Set<number>();
let decoders = 0;

class FakeDecoder extends EventTarget {
  state = "unconfigured";
  decodeQueueSize = 0;
  private failed = false;
  constructor(private init: { output: (f: { timestamp: number; close: () => void }) => void; error: (e: Error) => void }) {
    super();
    decoders++;
  }
  configure() {
    this.state = "configured";
  }
  decode(chunk: { data: Uint8Array; timestamp: number }) {
    if (this.failed) return;
    const transient = failOnce.has(chunk.timestamp);
    if (chunk.data[0] === BAD || transient) {
      failOnce.delete(chunk.timestamp);
      this.failed = true;
      this.state = "closed";
      queueMicrotask(() => this.init.error(new Error("Decoding error.")));
      return;
    }
    this.init.output({ timestamp: chunk.timestamp, close() {} });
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
  const pts = Array.from({ length: 12 }, (_, i) => i * 1_000_000);
  return {
    file,
    plan: { ok: true, codec: "avc1.640028", description: new Uint8Array([1]), offsets, sizes, sync: [0, 4, 8], pts, frameUs: 1_000_000 },
  };
}

function serve(file: Uint8Array) {
  return vi.fn(async (_url: string, init: { headers: { Range: string } }) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range)!;
    const slice = file.slice(Number(a), Number(b) + 1);
    return { status: 206, arrayBuffer: async () => slice.buffer };
  });
}

const URL_ = "louvorja://local/v.mp4";

beforeEach(() => {
  failOnce = new Set();
  decoders = 0;
  vi.stubGlobal("VideoDecoder", FakeDecoder);
  vi.stubGlobal("EncodedVideoChunk", FakeChunk);
});

afterEach(() => vi.unstubAllGlobals());

describe("gopRanges / gopAt", () => {
  it("um pedido de faixa por GOP, dividido quando passa do teto", () => {
    expect(gopRanges([0, 30, 60], [10, 10, 10], 0, 3)).toEqual([{ start: 0, end: 70, first: 0, last: 2 }]);
    expect(gopRanges([0, 30, 60], [10, 10, 10], 0, 3, 45)).toEqual([
      { start: 0, end: 40, first: 0, last: 1 },
      { start: 60, end: 70, first: 2, last: 2 },
    ]);
  });

  it("o GOP na tela num instante", async () => {
    readLayoutAt.mockResolvedValue(layoutFor(fixture().plan));
    const { plan } = (await loadScanPlan(URL_))!;
    expect(gopAt(plan, 0)).toBe(0);
    expect(gopAt(plan, 5.5)).toBe(1);
    expect(gopAt(plan, 99)).toBe(2);
  });
});

describe("loadScanPlan", () => {
  it("não varre o que não sabe: MP4 ilegível, sem chave no começo, sem H.264, codec sem suporte ou sem WebCodecs", async () => {
    const { plan } = fixture();
    readLayoutAt.mockRejectedValue(new Error("no_moov"));
    expect(await loadScanPlan(URL_)).toBeNull();
    readLayoutAt.mockResolvedValue(layoutFor({ ...plan, sync: [1, 4] }));
    expect(await loadScanPlan(URL_)).toBeNull();
    readLayoutAt.mockResolvedValue({ ...layoutFor(plan), codec: null });
    expect(await loadScanPlan(URL_)).toBeNull();

    readLayoutAt.mockResolvedValue(layoutFor(plan));
    vi.stubGlobal("VideoDecoder", Object.assign(class extends FakeDecoder {}, { isConfigSupported: async () => ({ supported: false }) }));
    expect(await loadScanPlan(URL_)).toBeNull();
    vi.stubGlobal("VideoDecoder", undefined);
    expect(await loadScanPlan(URL_)).toBeNull();
    vi.stubGlobal("VideoDecoder", FakeDecoder);
    expect(await loadScanPlan(URL_)).toMatchObject({ config: { codec: "avc1.640028" } });
  });
});

describe("decodeChunks / isGopDamaged", () => {
  it("quadros entregues antes do erro apontam o pacote culpado; pular o pacote passa", async () => {
    const { file, plan } = fixture(6);
    readLayoutAt.mockResolvedValue(layoutFor(plan));
    fetchWithTimeout.mockImplementation(serve(file));
    const loaded = (await loadScanPlan(URL_))!;
    const samples = await readSamples(URL_, loaded.plan, 4, 8);
    const pts = plan.pts.slice(4, 8);
    expect(await decodeChunks(loaded.config, samples, pts, plan.frameUs)).toMatchObject({ ok: false, outputsBeforeError: 2 });
    expect(await decodeChunks(loaded.config, samples, pts, plan.frameUs, { skip: new Set([2]) })).toMatchObject({ ok: true, outputs: 3 });
  });

  it("acha só o GOP do quadro recusado, com um decodificador novo por tentativa", async () => {
    const { file, plan } = fixture(6);
    readLayoutAt.mockResolvedValue(layoutFor(plan));
    fetchWithTimeout.mockImplementation(serve(file));
    const loaded = (await loadScanPlan(URL_))!;
    const results = [];
    for (let g = 0; g < 3; g++) results.push(await isGopDamaged(URL_, loaded, g));
    expect(results).toEqual([false, true, false]);
    expect(decoders).toBe(4);
  });

  it("falha passageira (uma vez só) não marca o GOP", async () => {
    const { file, plan } = fixture();
    readLayoutAt.mockResolvedValue(layoutFor(plan));
    fetchWithTimeout.mockImplementation(serve(file));
    failOnce.add(9_000_000);
    expect(await isGopDamaged(URL_, (await loadScanPlan(URL_))!, 2)).toBe(false);
  });
});
