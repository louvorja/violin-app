/**
 * A regravação substitui o ffmpeg: decodifica por software, pula o que nem ele
 * aceita e codifica com o VideoEncoder. Um quadro a menos desalinharia a imagem
 * do som pelo resto do vídeo; um pacote ruim não pulado derrubaria a regravação;
 * um quadro-chave estragado sem a volta ao GOP anterior deixaria o trecho sem
 * reparo. Decodificador e codificador são falsos: o primeiro recusa o pacote cujo
 * primeiro byte é 0xBD; o segundo registra de qual quadro de origem veio cada
 * quadro codificado.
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

import { loadScanPlan } from "@/helpers/VideoDamageScan";
import { repairRun } from "@/helpers/VideoDamageRepair";

const BAD = 0xbd;
const AVCC = new Uint8Array([1, 0x42, 0xe0, 0x28, 0xff, 0xe1, 0, 3, 0x67, 0x42, 0xe0, 1, 0, 2, 0x68, 0xce]);
let frameWidth = 1920;
let encoderSupported = true;
const encoded: { ts: number; source: number; key: boolean }[] = [];

class FakeFrame {
  timestamp: number;
  source: number;
  displayWidth = frameWidth;
  displayHeight = 1080;
  constructor(from: { timestamp: number; source?: number }, init?: { timestamp: number }) {
    this.timestamp = init?.timestamp ?? from.timestamp;
    this.source = from.source ?? from.timestamp;
  }
  close() {}
}

class FakeDecoder extends EventTarget {
  state = "unconfigured";
  decodeQueueSize = 0;
  private failed = false;
  constructor(private init: { output: (f: FakeFrame) => void; error: (e: Error) => void }) {
    super();
  }
  configure() {
    this.state = "configured";
  }
  decode(chunk: { data: Uint8Array; timestamp: number }) {
    if (this.failed) return;
    if (chunk.data[0] === BAD) {
      this.failed = true;
      this.state = "closed";
      queueMicrotask(() => this.init.error(new Error("Failed to send video packet")));
      return;
    }
    this.init.output(new FakeFrame({ timestamp: chunk.timestamp }));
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

class FakeEncoder extends EventTarget {
  state = "unconfigured";
  encodeQueueSize = 0;
  private first = true;
  constructor(private init: { output: (c: unknown, m?: unknown) => void; error: (e: Error) => void }) {
    super();
  }
  configure() {
    this.state = "configured";
  }
  encode(frame: FakeFrame, opts: { keyFrame?: boolean }) {
    encoded.push({ ts: frame.timestamp, source: frame.source, key: opts.keyFrame === true });
    const data = new Uint8Array([0, 0, 0, 1, opts.keyFrame ? 0x65 : 0x41]);
    const chunk = { timestamp: frame.timestamp, byteLength: data.length, copyTo: (dst: Uint8Array) => dst.set(data) };
    const meta = this.first ? { decoderConfig: { description: AVCC.buffer.slice(0) } } : undefined;
    this.first = false;
    this.init.output(chunk, meta);
  }
  async flush() {}
  close() {
    this.state = "closed";
  }
  static async isConfigSupported() {
    return { supported: encoderSupported };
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

/** 3 GOPs de 4 quadros de 1 s; `bad` são as amostras que o software recusa. */
function setup(bad: number[] = []) {
  const offsets = Array.from({ length: 12 }, (_, i) => i * 20);
  const sizes = Array(12).fill(10);
  const file = new Uint8Array(240);
  for (let i = 0; i < 12; i++) file.fill(i + 1, offsets[i], offsets[i] + 10);
  for (const i of bad) file[offsets[i]] = BAD;
  readLayoutAt.mockResolvedValue(layoutFor({
    offsets,
    sizes,
    sync: [0, 4, 8],
    pts: Array.from({ length: 12 }, (_, i) => i * 1_000_000),
    frameUs: 1_000_000,
  }));
  fetchWithTimeout.mockImplementation(async (_url: string, init: { headers: { Range: string } }) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range)!;
    const slice = file.slice(Number(a), Number(b) + 1);
    return { status: 206, arrayBuffer: async () => slice.buffer };
  });
  return loadScanPlan("louvorja://local/v.mp4").then((loaded) => loaded!);
}

beforeEach(() => {
  encoded.length = 0;
  frameWidth = 1920;
  encoderSupported = true;
  vi.stubGlobal("VideoDecoder", FakeDecoder);
  vi.stubGlobal("VideoEncoder", FakeEncoder);
  vi.stubGlobal("VideoFrame", FakeFrame);
  vi.stubGlobal("EncodedVideoChunk", FakeChunk);
});

afterEach(() => vi.unstubAllGlobals());

describe("repairRun", () => {
  it("trecho que o software decodifica: os mesmos quadros, SPS/PPS do codificador no primeiro, uma passada", async () => {
    const result = await repairRun("louvorja://local/v.mp4", await setup(), 4, 8);
    expect(result).toMatchObject({ ok: true, passes: 1, skippedPackets: 0, fromPreviousGop: false });
    if (!result.ok) return;
    expect(result.samples).toHaveLength(4);
    // [0,0,0,4 SPS][0,0,0,2 PPS] do avcC do codificador, depois o quadro-chave.
    expect(Array.from(result.samples[0].subarray(0, 4))).toEqual([0, 0, 0, 3]);
    expect(encoded.map((e) => [e.ts, e.source, e.key])).toEqual([
      [4e6, 4e6, true],
      [5e6, 5e6, false],
      [6e6, 6e6, false],
      [7e6, 7e6, false],
    ]);
  });

  it("pacote que derruba o software é pulado e o quadro anterior se repete no lugar dele", async () => {
    const result = await repairRun("louvorja://local/v.mp4", await setup([6]), 4, 8);
    expect(result).toMatchObject({ ok: true, passes: 2, skippedPackets: 1 });
    expect(encoded.slice(-4).map((e) => [e.ts, e.source])).toEqual([
      [4e6, 4e6],
      [5e6, 5e6],
      [6e6, 5e6],
      [7e6, 7e6],
    ]);
  });

  it("dano em sequência: os vizinhos também saem", async () => {
    const result = await repairRun("louvorja://local/v.mp4", await setup([5, 6]), 4, 8);
    expect(result).toMatchObject({ ok: true, skippedPackets: 2 });
    expect(encoded.slice(-4).map((e) => e.source)).toEqual([4e6, 4e6, 4e6, 7e6]);
  });

  it("quadro-chave estragado: começa no GOP anterior, pula a chave e parte da última imagem boa", async () => {
    const result = await repairRun("louvorja://local/v.mp4", await setup([4]), 4, 8);
    expect(result).toMatchObject({ ok: true, fromPreviousGop: true, skippedPackets: 1 });
    if (!result.ok) return;
    expect(result.samples).toHaveLength(4);
    expect(encoded.slice(-4).map((e) => [e.ts, e.source, e.key])).toEqual([
      [4e6, 3e6, true],
      [5e6, 5e6, false],
      [6e6, 6e6, false],
      [7e6, 7e6, false],
    ]);
  });

  it("quadro-chave do primeiro GOP estragado não tem de onde partir", async () => {
    expect(await repairRun("louvorja://local/v.mp4", await setup([0]), 0, 4)).toEqual({ ok: false, reason: "keyframe" });
  });

  it("sem codificador H.264 nesta máquina, o trecho fica para a rede ao vivo", async () => {
    encoderSupported = false;
    frameWidth = 1280;
    expect(await repairRun("louvorja://local/v.mp4", await setup(), 4, 8)).toEqual({ ok: false, reason: "no_encoder" });
  });
});
