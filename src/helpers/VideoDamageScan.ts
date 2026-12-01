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
      /** Instante de exibição de cada amostra, em µs. */
      pts: number[];
      frameUs: number;
    }
  | { ok: false; reason: string };

export type ScanPlan = Extract<ScanPlanResult, { ok: true }>;

export interface LoadedPlan {
  plan: ScanPlan;
  config: VideoDecoderConfig;
}

export interface DecodeOptions {
  /** Índices (do trecho) que não vão ao decodificador. */
  skip?: Set<number>;
  /** Decodifica só `[0, upto)`. */
  upto?: number;
  /** Recebe cada quadro (e passa a ser dono dele); sem isso, o quadro é descartado. */
  onFrame?: (frame: VideoFrame) => void;
  /** Segura a entrega enquanto quem recebe os quadros está atrasado. */
  throttle?: () => boolean;
}

export interface DecodeResult {
  ok: boolean;
  /** Quadros entregues antes do erro: piso exato do pacote culpado (nada depois dele decodificou). */
  outputsBeforeError: number;
  outputs: number;
}

type VideoResilienceApi = NonNullable<Window["louvorjaApi"]>["videoResilience"];

const QUEUE_LIMIT = 6;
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
    !Array.isArray(p.pts) ||
    !n ||
    p.offsets.length !== n ||
    p.pts.length !== n ||
    !p.sync.length ||
    p.sync[0] !== 0 ||
    !p.sync.every((s, i) => Number.isInteger(s) && s >= 0 && s < n && (i === 0 || s > p.sync[i - 1]))
  ) {
    return null;
  }
  return p;
}

/** Plano da varredura e configuração do decodificador; `null` quando não dá para varrer. */
export async function loadScanPlan(url: string): Promise<LoadedPlan | null> {
  const api = Platform.videoResilience as VideoResilienceApi | null;
  if (!api || typeof VideoDecoder === "undefined") return null;
  const plan = _validPlan(await api.scanPlan(url).catch(() => null));
  if (!plan) return null;
  const config: VideoDecoderConfig = { codec: plan.codec, description: plan.description };
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null);
  return support?.supported ? { plan, config } : null;
}

/** Amostras `[from, to)` do GOP `g`. */
export function gopBounds(plan: ScanPlan, g: number): [number, number] {
  return [plan.sync[g], g + 1 < plan.sync.length ? plan.sync[g + 1] : plan.sizes.length];
}

/** O GOP que está na tela no instante `seconds`. */
export function gopAt(plan: ScanPlan, seconds: number): number {
  const us = seconds * 1e6;
  let g = 0;
  while (g + 1 < plan.sync.length && plan.pts[plan.sync[g + 1]] <= us) g++;
  return g;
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

/** Bytes das amostras `[from, to)`, pelo mesmo protocolo que o player lê. */
export async function readSamples(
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

function _dequeued(target: EventTarget): Promise<void> {
  return new Promise((resolve) => {
    target.addEventListener("dequeue", () => resolve(), { once: true });
    // Rede de segurança: nem todo navegador dispara `dequeue`.
    setTimeout(resolve, 4);
  });
}

/**
 * Decodifica um trecho que começa num quadro-chave, com um decodificador novo, até o
 * fim (`flush`). O primeiro pacote entregue vai como chave.
 */
export async function decodeChunks(
  config: VideoDecoderConfig,
  samples: Uint8Array[],
  pts: number[],
  frameUs: number,
  { skip, upto = samples.length, onFrame, throttle }: DecodeOptions = {}
): Promise<DecodeResult> {
  let failed = false;
  let outputs = 0;
  let outputsBeforeError = -1;
  const decoder = new VideoDecoder({
    output: (frame) => {
      outputs++;
      if (onFrame) onFrame(frame);
      else frame.close();
    },
    error: () => {
      if (!failed) outputsBeforeError = outputs;
      failed = true;
    },
  });
  try {
    decoder.configure(config);
    let first = true;
    for (let j = 0; j < upto && !failed; j++) {
      if (skip?.has(j)) continue;
      // Sem quadro a guardar a fila não cresce: entrega tudo de uma vez.
      while (onFrame && !failed && (decoder.decodeQueueSize > QUEUE_LIMIT || throttle?.())) {
        await _dequeued(decoder);
      }
      if (failed) break;
      decoder.decode(
        new EncodedVideoChunk({ type: first ? "key" : "delta", timestamp: pts[j], duration: frameUs, data: samples[j] })
      );
      first = false;
    }
    if (!failed) await decoder.flush();
  } catch {
    if (!failed) outputsBeforeError = outputs;
    failed = true;
  } finally {
    if (decoder.state !== "closed") decoder.close();
  }
  return { ok: !failed, outputs, outputsBeforeError: failed ? outputsBeforeError : outputs };
}

/**
 * O decodificador do player recusa este GOP? Uma segunda tentativa com decodificador
 * novo: falha passageira da GPU não vira reparo.
 */
export async function isGopDamaged(
  url: string,
  { plan, config }: LoadedPlan,
  g: number,
  signal?: AbortSignal
): Promise<boolean> {
  const [from, to] = gopBounds(plan, g);
  const samples = await readSamples(url, plan, from, to, signal);
  const pts = plan.pts.slice(from, to);
  return (
    !(await decodeChunks(config, samples, pts, plan.frameUs)).ok &&
    !(await decodeChunks(config, samples, pts, plan.frameUs)).ok
  );
}
