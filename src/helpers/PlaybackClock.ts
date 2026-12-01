import { playbackPositionAt, type VideoPlaybackSnapshot } from "@/helpers/VideoPlaybackSnapshot";

/**
 * Relógio de uma reprodução: onde a mídia estava em `sampledAt` e se andava
 * desde então. `sampledAt` é `Date.now()`, comum às janelas do mesmo
 * computador — por isso o relógio atravessa o BroadcastChannel sem ajuste.
 *
 * É o mesmo formato da amostra de vídeo entre janelas; aqui a diferença é que
 * ele só muda quando a reprodução muda de comportamento, não a cada leitura.
 */
export type PlaybackClock = Pick<VideoPlaybackSnapshot, "sampledAt" | "position" | "playing" | "rate">;

/** Trecho da mídia, em segundos, que uma barra percorre de vazia a cheia. */
export interface PlaybackSpan {
  start: number;
  end: number;
}

export interface ClockProgress extends PlaybackSpan {
  clock: PlaybackClock;
}

export const IDLE_CLOCK: PlaybackClock = Object.freeze({
  sampledAt: 0,
  position: 0,
  playing: false,
  rate: 1,
});

/**
 * Diferença entre a previsão e a mídia que justifica republicar o relógio.
 * Abaixo disso ninguém percebe; e cada republicação reposiciona as barras.
 */
export const CLOCK_RESYNC_S = 0.1;

export function clockPosition(clock: PlaybackClock, now: number = Date.now()): number {
  return playbackPositionAt(clock, now, Number.POSITIVE_INFINITY) ?? clock.position;
}

/**
 * O relógio que vale depois de uma leitura da mídia. Devolve o próprio
 * `current` enquanto ele ainda prevê a leitura: quem observa o relógio só é
 * acordado quando a reprodução pausa, volta, salta ou se desvia.
 */
export function nextPlaybackClock(current: PlaybackClock, sample: PlaybackClock): PlaybackClock {
  if (
    current.playing === sample.playing &&
    current.rate === sample.rate &&
    Math.abs(clockPosition(current, sample.sampledAt) - sample.position) <= CLOCK_RESYNC_S
  ) {
    return current;
  }
  return Object.freeze({ ...sample });
}

/** Valida um relógio vindo de outra janela. */
export function readPlaybackClock(value: unknown): PlaybackClock | null {
  if (!value || typeof value !== "object") return null;
  const { sampledAt, position, playing, rate } = value as Record<string, unknown>;
  if (typeof sampledAt !== "number" || !Number.isFinite(sampledAt) || sampledAt < 0) return null;
  if (typeof position !== "number" || !Number.isFinite(position) || position < 0) return null;
  if (typeof playing !== "boolean") return null;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) return null;
  return Object.freeze({ sampledAt, position, playing, rate });
}

export function readPlaybackSpan(start: unknown, end: unknown): PlaybackSpan | null {
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
  return { start, end };
}

/** A barra que percorre `start..end` seguindo `clock`, ou null quando falta algum dos dois. */
export function clockProgress(
  clock: PlaybackClock | null | undefined,
  start: unknown,
  end: unknown
): ClockProgress | null {
  const span = readPlaybackSpan(start, end);
  return clock && span ? { clock, start: span.start, end: span.end } : null;
}

export interface ReceivedPlaybackClock {
  clock: PlaybackClock;
  duration: number;
  slideSpan: PlaybackSpan | null;
}

/** Relógio, duração e trecho do slide de um `SLIDE_PROGRESS`; null se o relógio não vier ou for inválido. */
export function readSlideProgressClock(payload: unknown): ReceivedPlaybackClock | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const clock = readPlaybackClock(p.clock);
  if (!clock) return null;
  const duration =
    typeof p.duration === "number" && Number.isFinite(p.duration) && p.duration > 0 ? p.duration : 0;
  return { clock, duration, slideSpan: readPlaybackSpan(p.slide_start, p.slide_end) };
}
