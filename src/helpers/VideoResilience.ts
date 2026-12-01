/**
 * Vídeo local que segue depois de um trecho danificado — no desktop e no navegador.
 *
 * O Chromium encerra o `<video>` no primeiro pacote que o decodificador recusa.
 * Duas peças evitam que isso derrube a reprodução no telão:
 *
 * - **Som**: o elemento de som da janela principal toca a visão só de áudio do
 *   arquivo (`?lj_free=<posições>`: quem entrega — o protocolo no desktop, o
 *   service worker do OPFS no navegador — vira `free` o tipo dos `trak` de vídeo).
 *   Ele não decodifica imagem, então nenhum quadro danificado o atinge.
 * - **Imagem**: quando um `<video>` morre, ele é recarregado e espera parado no
 *   primeiro quadro-chave depois do erro até o som chegar lá; daí volta à
 *   sincronia normal. O trecho que fica parado é o que o arquivo tem estragado.
 *
 * O índice vem da própria URL (ver Mp4Source): o mesmo leitor no desktop e no web.
 * Um `blob:` (navegador sem service worker) não tem quem entregue as trocas: a
 * visão só de áudio vira um `Blob` montado aqui, com fatias do original.
 *
 * @category helper-puro
 */
import { blobOf, readIndexAt } from "@/helpers/Mp4Source";

export interface VideoInspection {
  /** Quadros-chave em segundos de apresentação; `null` sem índice. */
  keyframes: number[] | null;
  /** Há uma visão só de áudio que toca. */
  audioOnly: boolean;
  /** Onde está o tipo de cada `trak` de vídeo (do arquivo como esta URL o entrega). */
  videoTrakTypeOffsets: number[];
}

export interface VideoRecovery {
  errorAt: number;
  resumeAt: number;
  attempt: number;
  withIndex: boolean;
}

export type HoldDecision = "none" | "hold" | "released";

const FREE_PARAM = "lj_free";
const REPAIRED_PARAM = "lj_fix";
const LOCAL_MEDIA = /^louvorja:\/\/(local|files|onlinevideo)\//i;
/** Arquivo da biblioteca do navegador, servido pelo service worker do OPFS. */
const OPFS_MEDIA = /^(?:https?:\/\/[^/?#]+)?\/(?:[^?#]*\/)?__opfs\/[^?#]+/i;
const INSPECTION_TTL_MS = 5 * 60_000;
/** Um arquivo inteiro estragado não vira laço de recargas; saltos do operador ao longo do culto não esgotam a conta. */
export const MAX_RECOVERIES = 24;
const RECOVERY_WINDOW_MS = 120_000;
/** Sem índice, cada salto seguido no mesmo trecho vai mais longe. */
const FALLBACK_STEPS_S = [1, 2, 4, 8];
/** Erro até 1 s depois da chave em que a imagem retomou: o mesmo trecho falhou de novo. */
const SAME_STRETCH_S = 1;
const SAME_STRETCH_BEFORE_S = 0.1;
/** Voltar para antes do trecho danificado (o operador buscou) desfaz a espera. */
const SEEK_BACK_RELEASE_S = 1;
const HOLD_POSITION_TOLERANCE_S = 0.04;

interface RecoveryState {
  url: string;
  elementSrc: string;
  lastKey: number;
  streak: number;
  count: number;
  recent: number[];
  hold: { from: number; until: number } | null;
}

const _inspections = new Map<string, { at: number; result: Promise<VideoInspection | null> }>();
const _recoveries = new WeakMap<HTMLMediaElement, RecoveryState>();

/** Mídia local que alguém do app entrega com faixas e com as trocas `lj_free`/`lj_fix`. */
export function isLocalMediaUrl(url: unknown): url is string {
  return typeof url === "string" && (LOCAL_MEDIA.test(url) || OPFS_MEDIA.test(url));
}

function _withParam(url: string, name: string, value: string): string {
  const hash = url.indexOf("#");
  const head = hash < 0 ? url : url.slice(0, hash);
  const tail = hash < 0 ? "" : url.slice(hash);
  return `${head}${head.includes("?") ? "&" : "?"}${name}=${value}${tail}`;
}

function _withoutParams(url: string, names: string[]): string {
  const hash = url.indexOf("#");
  const head = hash < 0 ? url : url.slice(0, hash);
  const q = head.indexOf("?");
  if (q < 0) return url;
  const params = head
    .slice(q + 1)
    .split("&")
    .filter((p) => !names.some((name) => p.startsWith(`${name}=`)));
  return `${head.slice(0, q)}${params.length ? `?${params.join("&")}` : ""}${hash < 0 ? "" : url.slice(hash)}`;
}

/**
 * Índice do vídeo como esta URL o entrega (a revisão do reparo conta: é outro
 * arquivo); `null` fora da mídia local ou sem MP4 legível.
 */
export function inspectVideo(url: string): Promise<VideoInspection | null> {
  if (!url.startsWith("blob:") && !isLocalMediaUrl(url)) return Promise.resolve(null);
  const key = _withoutParams(url, [FREE_PARAM]);
  const known = _inspections.get(key);
  if (known && Date.now() - known.at < INSPECTION_TTL_MS) return known.result;
  const result = readIndexAt(key).then(
    (index) => ({
      keyframes: index.keyframes,
      audioOnly: index.playableAudio && index.videoTrakTypeOffsets.length > 0,
      videoTrakTypeOffsets: index.videoTrakTypeOffsets,
    }),
    () => null
  );
  _inspections.set(key, { at: Date.now(), result });
  return result;
}

/** A visão só de áudio: os `trak` de vídeo, nestas posições, entregues como `free`. */
export function audioOnlyUrl(url: string, videoTrakTypeOffsets: number[]): string {
  return _withParam(_withoutParams(url, [FREE_PARAM]), FREE_PARAM, videoTrakTypeOffsets.join(","));
}

/** A URL sem a revisão do reparo: a mesma mídia, qualquer que seja a revisão. */
export function withoutRepair(url: string): string {
  return _withoutParams(url, [REPAIRED_PARAM]);
}

/**
 * A URL de uma revisão nova do reparo para a reprodução em curso; `null` quando a
 * mensagem é de outra reprodução ou de outra mídia.
 */
export function repairUpgrade(payload: unknown, playbackId: string | null | undefined, currentUrl: string): string | null {
  const p = payload as { playback_id?: unknown; url?: unknown } | null;
  if (!p || typeof p.url !== "string" || !playbackId || p.playback_id !== playbackId) return null;
  if (p.url === currentUrl || withoutRepair(p.url) !== withoutRepair(currentUrl)) return null;
  return p.url;
}

/** A URL de uma revisão do reparo virtual (cada `<video>` fica na revisão com que abriu). */
export function repairedUrl(url: string, revision: number): string {
  return _withParam(withoutRepair(url), REPAIRED_PARAM, String(revision));
}

let _lastAudioOnlyBlob: string | null = null;

/** A visão só de áudio de um `blob:`: o mesmo arquivo em fatias, com o tipo dos `trak` de vídeo trocado. */
async function _audioOnlyBlobUrl(url: string, offsets: number[]): Promise<string> {
  const blob = await blobOf(url);
  const parts: BlobPart[] = [];
  let pos = 0;
  for (const at of [...offsets].sort((a, b) => a - b)) {
    if (at < pos || at + 4 > blob.size) continue;
    parts.push(blob.slice(pos, at), "free");
    pos = at + 4;
  }
  parts.push(blob.slice(pos));
  // Um som de cada vez: a visão anterior (que só referencia o original) é solta.
  if (_lastAudioOnlyBlob) URL.revokeObjectURL(_lastAudioOnlyBlob);
  _lastAudioOnlyBlob = URL.createObjectURL(new Blob(parts, { type: blob.type || "video/mp4" }));
  return _lastAudioOnlyBlob;
}

/** Fonte do elemento de som de um vídeo local: a visão só de áudio, quando existe. */
export async function soundSourceFor(url: string): Promise<string> {
  const inspection = await inspectVideo(url);
  if (!inspection?.audioOnly) return url;
  if (url.startsWith("blob:")) return _audioOnlyBlobUrl(url, inspection.videoTrakTypeOffsets).catch(() => url);
  return audioOnlyUrl(url, inspection.videoTrakTypeOffsets);
}

/** O pacote recusado, quando a mensagem traz (decodificador por software). */
export function failedPacketTime(message: string | undefined): number | null {
  const m = /timestamp=(\d+)/.exec(message || "");
  return m ? Number(m[1]) / 1e6 : null;
}

/** Erro de decodificação no meio do arquivo — o único que um salto resolve. */
export function isDecodeError(el: HTMLMediaElement | null | undefined): boolean {
  return el?.error?.code === 3;
}

/**
 * Para onde a imagem salta: o primeiro quadro-chave depois do erro e do último
 * salto (o mesmo trecho pode falhar de novo). `null` quando não sobra chão.
 */
export function resumePoint(
  keyframes: number[] | null,
  errorAt: number,
  lastKey: number,
  streak: number,
  duration: number
): number | null {
  const after = Math.max(errorAt, lastKey);
  const k = keyframes?.length
    ? keyframes.find((t) => t > after + 0.001)
    : after + FALLBACK_STEPS_S[Math.min(streak, FALLBACK_STEPS_S.length - 1)];
  if (k === undefined) return null;
  if (Number.isFinite(duration) && duration > 0 && k >= duration - 0.05) return null;
  return k;
}

/**
 * Recarrega um `<video>` que morreu num trecho danificado e o deixa esperando
 * no próximo quadro-chave (ver `holdVideoAtResume`). `null` quando não dá para
 * seguir — aí vale o aviso de falha de sempre.
 */
export async function recoverVideo(
  el: HTMLMediaElement,
  url: string
): Promise<VideoRecovery | null> {
  if (!isDecodeError(el)) return null;
  let st = _recoveries.get(el);
  if (!st || st.url !== url || st.elementSrc !== el.src) {
    st = { url, elementSrc: el.src, lastKey: -Infinity, streak: 0, count: 0, recent: [], hold: null };
    _recoveries.set(el, st);
  }
  const now = Date.now();
  st.recent = st.recent.filter((at) => now - at < RECOVERY_WINDOW_MS);
  if (st.recent.length >= MAX_RECOVERIES) return null;
  const errorAt = Math.max(
    Number.isFinite(el.currentTime) ? el.currentTime : 0,
    failedPacketTime(el.error?.message) ?? 0
  );
  const inspection = await inspectVideo(url);
  if (_recoveries.get(el) !== st || st.elementSrc !== el.src) return null;
  // O último salto só vale quando o erro vem logo depois dele. Antes dele (o operador voltou a um
  // trecho já passado) ou bem depois (outro trecho), a conta recomeça do erro — senão a imagem
  // esperaria numa chave lá na frente e não voltaria.
  const sameStretch = errorAt >= st.lastKey - SAME_STRETCH_BEFORE_S && errorAt < st.lastKey + SAME_STRETCH_S;
  st.streak = sameStretch ? st.streak + 1 : 0;
  if (!sameStretch) st.lastKey = -Infinity;
  const resumeAt = resumePoint(inspection?.keyframes ?? null, errorAt, st.lastKey, st.streak, el.duration);
  if (resumeAt === null) return null;
  st.lastKey = resumeAt;
  st.count++;
  st.recent.push(now);
  st.hold = { from: errorAt, until: resumeAt };
  el.load();
  return { errorAt, resumeAt, attempt: st.count, withIndex: Boolean(inspection?.keyframes?.length) };
}

/** Até quando a imagem espera; `null` sem espera. */
export function heldUntil(el: HTMLMediaElement): number | null {
  const st = _recoveries.get(el);
  return st?.hold && st.elementSrc === el.src ? st.hold.until : null;
}

/**
 * Decide, a cada alinhamento com o relógio do som, se a imagem ainda espera no
 * quadro-chave. `expected` é onde o som está. Enquanto espera, mantém o vídeo
 * parado exatamente nele; quem chama não deve tocar nem buscar.
 */
export function holdVideoAtResume(el: HTMLMediaElement, expected: number | null): HoldDecision {
  const st = _recoveries.get(el);
  if (!st?.hold) return "none";
  if (st.elementSrc !== el.src) {
    _recoveries.delete(el);
    return "none";
  }
  const { from, until } = st.hold;
  if (expected !== null && (expected >= until || expected < from - SEEK_BACK_RELEASE_S)) {
    if (expected < from - SEEK_BACK_RELEASE_S) {
      st.lastKey = -Infinity;
      st.streak = 0;
    }
    st.hold = null;
    return "released";
  }
  if (!el.paused) el.pause();
  if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - until) > HOLD_POSITION_TOLERANCE_S) {
    try {
      el.currentTime = until;
    } catch {
      /* metadata ainda não chegou; o próximo alinhamento posiciona */
    }
  }
  return "hold";
}
