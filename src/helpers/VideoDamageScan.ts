/**
 * Varredura de um vídeo local com o decodificador do próprio player (WebCodecs).
 *
 * Decodifica GOP por GOP — cada um esvaziado antes do próximo — para que um
 * erro caia exatamente no GOP que o causou. É o mesmo decodificador que o
 * `<video>` usa nesta máquina, então acha o que de fato derrubaria a projeção
 * (o VideoToolbox recusa trechos que o ffmpeg só oculta).
 *
 * @category helper-puro
 */
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import Platform from "@/helpers/Platform";

export type ScanPlanResult =
  | {
      ok: true;
      codec: string;
      description: Uint8Array;
      offsets: number[];
      sizes: number[];
      sync: number[];
      frameUs: number;
    }
  | { ok: false; reason: string };

type ScanPlan = Extract<ScanPlanResult, { ok: true }>;

export interface ScanResult {
  /** Índices dos quadros-chave cujos GOPs o decodificador recusou. */
  gops: number[];
  checked: number;
  durationMs: number;
}

export interface ScanOptions {
  signal?: AbortSignal;
  /** Chamada antes de cada GOP: resolve quando a varredura pode seguir (ex.: nada tocando). */
  waitTurn?: () => Promise<void>;
}

type VideoResilienceApi = NonNullable<Window["louvorjaApi"]>["videoResilience"];

const QUEUE_LIMIT = 8;
/** Um pedido de faixa por GOP; GOP enorme (alta taxa, chave rara) é dividido. */
const MAX_RANGE_BYTES = 32 * 1024 * 1024;

function _validPlan(raw: unknown): ScanPlan | null {
  if (!raw || typeof raw !== "object" || (raw as { ok?: unknown }).ok !== true) return null;
  const p = raw as ScanPlan;
  const n = p.sizes?.length;
  if (
    typeof p.codec !== "string" ||
    !(p.description instanceof Uint8Array) ||
    !Array.isArray(p.offsets) ||
    !Array.isArray(p.sizes) ||
    !Array.isArray(p.sync) ||
    !n ||
    p.offsets.length !== n ||
    !p.sync.length ||
    p.sync[0] !== 0 ||
    !p.sync.every((s, i) => Number.isInteger(s) && s >= 0 && s < n && (i === 0 || s > p.sync[i - 1]))
  ) {
    return null;
  }
  return p;
}

/** Faixas de bytes contíguas que cobrem as amostras `[from, to)`. */
export function gopRanges(
  offsets: number[],
  sizes: number[],
  from: number,
  to: number,
  maxBytes = MAX_RANGE_BYTES
): { start: number; end: number; first: number; last: number }[] {
  const ranges: { start: number; end: number; first: number; last: number }[] = [];
  for (let i = from; i < to; i++) {
    const lo = offsets[i];
    const hi = offsets[i] + sizes[i];
    const cur = ranges[ranges.length - 1];
    if (cur && Math.max(cur.end, hi) - Math.min(cur.start, lo) <= maxBytes) {
      cur.start = Math.min(cur.start, lo);
      cur.end = Math.max(cur.end, hi);
      cur.last = i;
    } else {
      ranges.push({ start: lo, end: hi, first: i, last: i });
    }
  }
  return ranges;
}

async function _gopSamples(
  url: string,
  plan: ScanPlan,
  from: number,
  to: number,
  signal?: AbortSignal
): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (const range of gopRanges(plan.offsets, plan.sizes, from, to)) {
    const res = await fetchWithTimeout(url, {
      headers: { Range: `bytes=${range.start}-${range.end - 1}` },
      signal,
      timeout: NET_TIMEOUT.MEDIA,
      source: "file",
    });
    if (res.status !== 206) throw new Error(`range_${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    for (let i = range.first; i <= range.last; i++) {
      const at = plan.offsets[i] - range.start;
      out.push(bytes.subarray(at, at + plan.sizes[i]));
    }
  }
  return out;
}

/** Decodifica um GOP inteiro; `false` se o decodificador recusou algum quadro. */
async function _decodes(
  config: VideoDecoderConfig,
  samples: Uint8Array[],
  firstIndex: number,
  frameUs: number
): Promise<boolean> {
  let failed = false;
  const decoder = new VideoDecoder({
    output: (frame) => frame.close(),
    error: () => {
      failed = true;
    },
  });
  try {
    decoder.configure(config);
    for (let j = 0; j < samples.length && !failed; j++) {
      while (decoder.decodeQueueSize > QUEUE_LIMIT && !failed) {
        await new Promise((r) => setTimeout(r, 1));
      }
      if (failed) break;
      decoder.decode(
        new EncodedVideoChunk({
          type: j === 0 ? "key" : "delta",
          timestamp: (firstIndex + j) * frameUs,
          duration: frameUs,
          data: samples[j],
        })
      );
    }
    if (!failed) await decoder.flush();
  } catch {
    failed = true;
  } finally {
    if (decoder.state !== "closed") decoder.close();
  }
  return !failed;
}

/**
 * GOPs que o decodificador do player recusa. `null` quando não dá para varrer
 * (web, codec que não é H.264, decodificador indisponível).
 */
export async function findDamagedGops(url: string, opts: ScanOptions = {}): Promise<ScanResult | null> {
  const api = Platform.videoResilience as VideoResilienceApi | null;
  if (!api || typeof VideoDecoder === "undefined") return null;
  const started = performance.now();
  const plan = _validPlan(await api.scanPlan(url).catch(() => null));
  if (!plan) return null;
  const config: VideoDecoderConfig = { codec: plan.codec, description: plan.description };
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null);
  if (!support?.supported) return null;

  const gops: number[] = [];
  const count = plan.sizes.length;
  for (let g = 0; g < plan.sync.length; g++) {
    if (opts.signal?.aborted) return null;
    await opts.waitTurn?.();
    const from = plan.sync[g];
    const to = g + 1 < plan.sync.length ? plan.sync[g + 1] : count;
    const samples = await _gopSamples(url, plan, from, to, opts.signal);
    // Uma segunda tentativa com decodificador novo: falha passageira da GPU não vira reparo.
    if (
      !(await _decodes(config, samples, from, plan.frameUs)) &&
      !(await _decodes(config, samples, from, plan.frameUs))
    ) {
      gops.push(g);
    }
  }
  return { gops, checked: plan.sync.length, durationMs: Math.round(performance.now() - started) };
}
