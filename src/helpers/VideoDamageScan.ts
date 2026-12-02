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
import { readLayoutAt, type VideoLayout } from "@/helpers/Mp4Source";

export interface ScanPlan {
  codec: string;
  description: Uint8Array;
  offsets: number[];
  sizes: number[];
  sync: number[];
  /** Instante de exibição de cada amostra, em µs. */
  pts: number[];
  frameUs: number;
}

export interface LoadedPlan {
  plan: ScanPlan;
  config: VideoDecoderConfig;
  /** O índice completo do arquivo, para montar as revisões do reparo. */
  layout: VideoLayout;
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

const QUEUE_LIMIT = 6;
/** Um pedido de faixa por GOP; GOP enorme (alta taxa, chave rara) é dividido. */
const MAX_RANGE_BYTES = 32 * 1024 * 1024;

/** O plano da varredura a partir do índice; `null` quando não é H.264 que dê para varrer. */
export function planFromLayout(layout: VideoLayout): ScanPlan | null {
  const codec = layout.codec;
  if (!codec || codec.lengthSize !== 4 || !layout.count || !layout.sync.length || layout.sync[0] !== 0) return null;
  return {
    codec: codec.codecString,
    description: codec.description,
    offsets: Array.from(layout.offsets),
    sizes: Array.from(layout.sizes),
    sync: Array.from(layout.sync),
    pts: Array.from({ length: layout.count }, (_, i) =>
      Math.round(((layout.dts[i] + (layout.cts ? layout.cts[i] : 0)) / layout.timescale) * 1e6)
    ),
    frameUs: layout.frameDelta ? Math.round((layout.frameDelta / layout.timescale) * 1e6) : 33_333,
  };
}

/** Plano da varredura e configuração do decodificador; `null` quando não dá para varrer. */
export async function loadScanPlan(url: string): Promise<LoadedPlan | null> {
  if (typeof VideoDecoder === "undefined") return null;
  const layout = await readLayoutAt(url).catch(() => null);
  const plan = layout && planFromLayout(layout);
  if (!layout || !plan) return null;
  const config: VideoDecoderConfig = { codec: plan.codec, description: plan.description };
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null);
  return support?.supported ? { plan, config, layout } : null;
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
