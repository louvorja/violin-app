import { ref, shallowRef, watch } from "vue";
import $dev from "@/helpers/Dev";
import $appdata from "@/helpers/AppData";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { PROGRESS_UI_INTERVAL_MS } from "@/constants/Playback";
import { createRateGate } from "@/helpers/RateGate";
import $datetime from "@/helpers/DateTime";
import $path from "@/helpers/Path";
import $alert from "@/helpers/Alert";
import $snackbar from "@/helpers/Snackbar";
import { NET_TIMEOUT, fetchWithTimeout, ehRemota } from "@/helpers/Http";
import { isWebFileStoreSupported, readDownloadedAudio } from "@/helpers/WebFileStore";
import { reportReliabilityFailure } from "@/helpers/ReliabilityDiagnostics";
import { reportNetworkResult } from "@/composables/useConnectivity";
import { i18nAtual } from "@/i18n";
import $modules from "@/helpers/Modules";
import $database from "@/helpers/Database";
import $history from "@/helpers/History";
import $broadcast from "@/helpers/Broadcast";
import { useAudioPlayback, type AudioTelemetryContext } from "@/composables/useAudioPlayback";
import { useSlides } from "@/composables/useSlides";
import type { Slide } from "@/composables/useSlides";
import { useLyric } from "@/composables/useLyric";
import { useAlbum } from "@/composables/useAlbum";
import {
  openProjectionWindows,
  openVideoProjectionWindows,
  isVideoProjectionOpen,
  openFileProjectionWindows,
  closeProjectionWindows,
  closeFileProjectionWindows,
  closeMusicProjectionWindows,
} from "@/helpers/ProjectionWindows";
import { Music } from "@/types/Music";
import type { Lyric } from "@/types/Lyric";
import { LyricOpenParams } from "@/types/Lyric";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { moverPaginaPdf } from "@/helpers/FileProjectionPage";
import { MediaOpenParams, FileProjectionState } from "@/types/Media";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import AudioLibrary from "@/helpers/AudioLibrary";
import { slideTimes } from "@/helpers/CustomSongs";
import { plainSlideText } from "@/helpers/SlideText";
import Telemetry from "@/helpers/Telemetry";
import PlayerKeyboard from "@/helpers/PlayerKeyboard";
import { decodeOpusToWav, isOpusUrl, opusNeedsFallback } from "@/helpers/OpusFallback";
import Platform from "@/helpers/Platform";
import * as OnlineVideo from "@/helpers/OnlineVideo";
import { useBackgroundTasks } from "@/composables/useBackgroundTasks";
import { useOnlineVideoDownloads } from "@/composables/useOnlineVideoDownloads";
import { VideoStateRevisionCounter } from "@/helpers/VideoStateVersion";
import {
  createVideoPlaybackSnapshot,
  shouldRespondToVideoStateRequest,
} from "@/helpers/VideoPlaybackSnapshot";
import { nextFileProjectionEpoch } from "@/presentation/FileProjectionActivation";
import { audioFailure } from "@/helpers/AudioFailure";
import { prepareLocalMediaAudio } from "@/helpers/AudioPacketScan";
import LocalVideoEngine from "@/helpers/LocalVideoEngine";
import {
  canLocalVideoEnginePlay,
  localVideoEngineOwnsAudio,
  onLocalVideoEngineFailure,
  restartLocalVideoPlayback,
} from "@/composables/useLocalVideoPlayback";
import {
  mediaSourceDetails,
  mediaElementDetails,
  mediaFormatDetails,
  mediaDiagnosticMessage,
  mediaBlobDetails,
  mediaDiagnosticLog,
} from "@/helpers/MediaDiagnostics";

const _audio = useAudioPlayback();
const _slides = useSlides();
const _lyric = useLyric();
const _album = useAlbum();
function _closeAlbumForPresentation(): void {
  if (_album.loading.value || _album.id_album.value !== null) _album.close();
}
let _loadingId: string | number | null = null;
let _playlistOnEnd: (() => boolean) | null = null;
let _playlistOnClose: (() => void) | null = null;
let _playlistOnPlayback: ((_idMusic: unknown, _videoId?: string) => void) | null = null;
/**
 * O que está carregado no player agora é um ARQUIVO DE ÁUDIO avulso (Biblioteca
 * de Mídia), não uma música?
 *
 * O fim de faixa tem um caminho próprio: música/chamada encerram o culto
 * (`close(true, true)`), mas um áudio avulso apenas termina. Sem esta marca, o
 * fim de um áudio da Biblioteca FECHARIA as janelas de projeção — inclusive um
 * PDF que estivesse no telão por baixo.
 */
let _arquivoDeAudio = false;
/**
 * A reprodução atual é uma música do acervo do programa (álbum oficial ou
 * coletânea personalizada)?
 *
 * Nesse caso o Player não expõe o nome do arquivo: o título (e o álbum, quando
 * houver) já identificam a música. Arquivos avulsos da Biblioteca/liturgia e
 * vídeos continuam mostrando o nome do arquivo.
 */
let _acervoPlayback = false;
/**
 * Encerra o modo "arquivo de áudio".
 *
 * O player deixa de ser "mídia tocando": a janela da Mídia fecha e as setas
 * voltam ao que estava antes. NÃO toca no telão — o palco é de quem projetou
 * (um PDF, por exemplo) e continua lá.
 */
function _encerrarAudioArquivo(): void {
  if (!_arquivoDeAudio) return;
  _arquivoDeAudio = false;
  $appdata.set(KEYS.MODULES.MEDIA.IS_PLAYING, false);
  $appdata.set(KEYS.MODULES.MEDIA.SHOW, false);
  $appdata.set(KEYS.MODULES.MEDIA.MINIMIZED, false);
}

/**
 * Quem tem a lista no ar AGORA — setas de avançar/retroceder.
 *
 * As setas são registradas uma única vez, em `main-shell.js`, e chegam aqui.
 * Quem responde depende do que está no telão:
 *
 * - PDF projetado → `_pdfPageStep`, que vira a página;
 * - lista de MÓDULO (a Biblioteca de Mídia toca por `projectFile`, não pelo
 *   deck de música) → o dono registrado aqui;
 * - música → `_slides`.
 *
 * Sem o delegado, a seta de uma imagem da Biblioteca caía no deck de música,
 * que não tem essa lista: o evento era consumido e nada acontecia.
 */
interface NavigationDelegate {
  next: () => void | Promise<void>;
  prev: () => void | Promise<void>;
}

let _navigationDelegate: NavigationDelegate | null = null;

/**
 * Há MÚSICA tocando agora?
 *
 * É o desempate entre o dono registrado e o deck: se a música voltou ao palco,
 * quem responde às setas é ela. E é confiável porque a Biblioteca sempre projeta
 * com `stopExistingAudio: true` — `projectFile` zera `IS_PLAYING` nesse caminho,
 * então item de biblioteca no telão e música tocando nunca coexistem.
 *
 * Áudio de ARQUIVO (Biblioteca/liturgia) toca pelo mesmo player, mas NÃO é
 * música: quem o abriu é quem conduz, e as setas continuam no delegado de quem
 * está no palco.
 */
function _isPlayingMusic(): boolean {
  return !_arquivoDeAudio && Boolean($appdata.get(KEYS.MODULES.MEDIA.IS_PLAYING));
}
// Database pode tentar dois hosts, cada um com NET_TIMEOUT.DEFAULT até os
// headers. A margem cobre leitura do cache e JSON sem deixar um corpo travado
// manter a abertura pendurada. Esse orçamento só vale para metadata musical.
const MUSIC_METADATA_TIMEOUT_MS = 2 * NET_TIMEOUT.DEFAULT + 5000;
// Cancela só a espera deste player. A busca deduplicada do Database continua
// atendendo outros consumidores e preenchendo o cache.
let _cancelMusicMetadataWait: (() => void) | null = null;
// XHR atual de download de áudio — abortado ao trocar de música rapidamente
// para liberar conexão e evitar callbacks de respostas obsoletas (mesmo que
// o early-return pelo _loadingId já as ignore, a request continuava
// drenando bytes da rede e ocupando handlers).
let _audioXhr: XMLHttpRequest | null = null;
let _audioLoadEpoch = 0;
// Troca de modo em andamento: a faixa antiga segue tocando até a nova assumir,
// e chegar ao fim dela não é motivo para encerrar a música.
let _switchingMode = false;
/**
 * O vídeo atual toca pelo mpv, som incluído: o elemento de mídia do renderer
 * não entra (o pipeline do Chromium morre no mesmo pacote corrompido mesmo
 * para áudio). Ver `localVideoEngineOwnsAudio`.
 */
let _engineOwnsAudio = false;
/** Últimos parâmetros de `openAudio` — o que reabrir quando o mpv desiste. */
let _lastAudioParams: MediaOpenParams | null = null;

/** Música personalizada como o player a recebe: os slides do cantado e até duas faixas. */
export interface CustomSongSource {
  id?: string;
  nome?: string;
  audio_token?: string;
  audio_name?: string;
  playback_token?: string;
  playback_name?: string;
  slides?: Array<{
    tipo?: string;
    letra?: string;
    letra_aux?: string;
    cor_letra?: string;
    cor_letra_aux?: string;
    imagem?: string;
    imagem_posicao?: number | string;
    tamanho_letra?: number;
    tamanho_letra_aux?: number;
    tempo_seconds?: number;
    tempo_seconds_pb?: number;
  }>;
}

// Música personalizada no ar. As faixas e os tempos dela não vêm do acervo, e é
// daqui que a troca de modo os tira para não ter de reabrir a música.
let _customPlayback: {
  song: CustomSongSource;
  urls: Partial<Record<string, string>>;
  times: Record<string, number[]>;
} | null = null;
let _activePlayback: AudioTelemetryContext | null = null;
let _mediaActivitySent = false;
const _videoStateRevisions = new VideoStateRevisionCounter();
const _VOLUME_BREADCRUMB_MERGE_MS = 1000;
let _volumeChange: { from: number; at: number } | null = null;
let _volumeBeforeMute = 100;

// typeof null === "object": sem tratar null aqui, open(null) estourava lendo params.mode.
function _openParams(
  params: MediaOpenParams | string | number | null | undefined
): MediaOpenParams {
  return params != null && typeof params === "object" ? params : { id_music: params ?? undefined };
}

function _newPlaybackId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
      return crypto.randomUUID();
  } catch {
    /* ambientes antigos sem randomUUID */
  }
  return `playback-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function _mediaClockMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function _mediaElapsedMs(startedAt: number): number {
  return Math.max(0, Math.min(180_000, Math.round(_mediaClockMs() - startedAt)));
}

function _audioTelemetry(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...(_activePlayback || {}), ...extra };
}

function _telemetryFor(
  context: AudioTelemetryContext,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return { ...context, ...extra };
}

function _sourceType(url: string): string {
  if (url.startsWith("louvorja://")) return "desktop_protocol";
  if (url.startsWith("blob:")) return "blob";
  if (url.startsWith("data:")) return "data";
  if (/^https?:/i.test(url)) return "http";
  return "local_or_unknown";
}

/** Aviso sem modal: no meio do culto o operador não pode ter de fechar um diálogo. */
function _warnNoTrack(playback: boolean): void {
  const t = i18nAtual()?.global?.t;
  const key = playback ? "modules.media.alerts.no_playback" : "modules.media.alerts.no_audio";
  const fallback = playback ? "Esta música não tem playback." : "Esta música não tem áudio.";
  $snackbar.warning(t ? t(key) : fallback, { key: "media-no-track", timeout: 6000 });
}

function _setPlaybackContext(context: AudioTelemetryContext | null): void {
  _activePlayback = context;
  // Toda reprodução nova passa por aqui: música, música personalizada, arquivo e vídeo.
  if (context) _playlistOnPlayback?.(context.id_music, context.video_id);
  const active = context !== null;
  if (active !== _mediaActivitySent) {
    _mediaActivitySent = active;
    try {
      Platform.presentation?.setMediaActive(active);
    } catch {
      /* diagnóstico não afeta projeção */
    }
  }
  if (!context) _videoStateRevisions.reset();
  Telemetry.setRuntimeContext({
    playback_id: context?.playback_id ?? null,
    presentation_revision: null,
  });
  _audio.setTelemetryContext(context);
}

// YouTube mode
let _ytUnlisten: (() => void) | null = null;
let _ytWatchdog: ReturnType<typeof setTimeout> | null = null;
let _ytLastState: number | null = null;
let _ytStateReceived = false;
let _youtubePlaybackSample: { currentTime: number; duration: number; isPaused: boolean } | null =
  null;
let _ytLastSampledAt = 0;

function _broadcastYoutubeStateForRequest(): void {
  // The embedded player lives in an auxiliary window. After that window closes
  // its clock stops, so a reopened window resumes the last confirmed position.
  const sample = _youtubePlaybackSample;
  if (!sample) return;
  const version = _videoStateRevisions.next(_activePlayback?.playback_id);
  if (!version) return;
  const sampledAt = Date.now();
  const snapshot = createVideoPlaybackSnapshot(
    {
      ...version,
      currentTime: sample.currentTime,
      isPaused: sample.isPaused,
      rate: 1,
    },
    sampledAt
  );
  if (!snapshot) return;
  $broadcast.send(BROADCAST_TYPE.VIDEO_STATE, {
    ...version,
    ...snapshot,
    currentTime: sample.currentTime,
    duration: sample.duration,
    isPaused: sample.isPaused,
    sentAt: sampledAt,
  });
}

function _broadcastVideoState(currentTime?: number, isPaused?: boolean): void {
  if (!$appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE)) return;
  const version = _videoStateRevisions.next(_activePlayback?.playback_id);
  if (!version) return;
  const el = _audio.getElement();
  const position =
    currentTime ?? (Number.isFinite(el.currentTime) ? el.currentTime : _audio.currentTime.value);
  // Enquanto o áudio ainda faz buffer inicial (antes do play() resolver),
  // `el.paused` já é false mas `_audio.isPaused.value` segue true: mantenha o
  // vídeo pausado até a trilha começar de fato.
  const paused = isPaused ?? (el.paused || _audio.isPaused.value);
  const sampledAt = Date.now();
  const snapshot = createVideoPlaybackSnapshot(
    {
      ...version,
      currentTime: position,
      isPaused: paused,
      rate: el.playbackRate,
    },
    sampledAt
  );
  if (!snapshot) return;
  $broadcast.send(BROADCAST_TYPE.VIDEO_STATE, {
    currentTime: position,
    isPaused: paused,
    duration: _audio.duration.value,
    sentAt: sampledAt,
    ...snapshot,
    ...version,
  });
}

/** Snapshot do player de mídia consumido pela API/SSE do controle remoto. */
export interface MediaSnapshot {
  active: boolean;
  playing: boolean;
  loading: boolean;
  minimized: boolean;
  source: "file" | "youtube";
  title: string;
  /** Álbum (música) ou canal/categoria (vídeo); vazio quando não há. */
  subtitle: string;
  fileName: string;
  position: number;
  duration: number;
  canPlay: boolean;
  canPause: boolean;
  canSeek: boolean;
  /** Há item anterior/próximo na fila de músicas ativa? */
  canPrevious: boolean;
  canNext: boolean;
  seq: number;
}

let _mediaStateSeq = 0;
let _mediaStateTimer: ReturnType<typeof setInterval> | null = null;
/** Provider registrado pela fila de músicas (evita import circular). */
interface MediaPlaylistNavigation {
  isActive: () => boolean;
  canNext: () => boolean;
  canPrevious: () => boolean;
  next: () => void;
  previous: () => void;
}
let _playlistNavigation: MediaPlaylistNavigation | null = null;

function _mediaBasename(value: string): string {
  if (!value) return "";
  const clean = value.split(/[?#]/)[0];
  const index = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return index >= 0 ? clean.slice(index + 1) : clean;
}

function _mediaActive(): boolean {
  return Boolean(
    $appdata.get(KEYS.MODULES.MEDIA.SHOW, false) ||
      $appdata.get(KEYS.MODULES.MEDIA.IS_PLAYING, false) ||
      $appdata.get(KEYS.MODULES.MEDIA.MINIMIZED, false)
  );
}

function _round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Estado do player para o remoto. Não expõe caminho completo (só o basename)
 * e usa segundos, igual ao `<audio>`/YouTube.
 */
function _mediaSnapshot(): MediaSnapshot {
  const active = _mediaActive();
  const youtube = _isYouTube();
  const audio = String($appdata.get(KEYS.MODULES.MEDIA.CONFIG.AUDIO, "") || "");
  const video = String($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, "") || "");
  const loading = Boolean($appdata.get(KEYS.MODULES.MEDIA.LOADING, false));
  const paused = _audio.isPaused.value;
  const rawPosition = Number(_audio.currentTime.value);
  const rawDuration = Number(_audio.duration.value);
  // Live streams/YouTube podem reportar Infinity/NaN na duração; o contrato
  // da API/SSE exige números finitos e não negativos.
  const position = active && Number.isFinite(rawPosition) ? Math.max(0, rawPosition) : 0;
  const duration = active && Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0;
  const minimized = Boolean($appdata.get(KEYS.MODULES.MEDIA.MINIMIZED, false));
  const nav = _playlistNavigation;
  const playlistActive = nav?.isActive() === true;
  // Testes/composables parciais podem omitir o deck; o snapshot não pode quebrar.
  const slidesValue = (_slides as { slides?: { value?: unknown } }).slides?.value;
  const slideIndexValue = (_slides as { slideIndex?: { value?: unknown } }).slideIndex?.value;
  const slideCount = Array.isArray(slidesValue) ? slidesValue.length : 0;
  const slideIndex = typeof slideIndexValue === "number" ? slideIndexValue : 0;
  const canPrevious = active && (
    playlistActive ? nav.canPrevious() : slideCount > 0 && slideIndex > 0
  );
  const canNext = active && (
    playlistActive ? nav.canNext() : slideCount > 0 && slideIndex < slideCount - 1
  );
  return {
    active,
    playing: active && !paused && !loading,
    loading,
    minimized,
    source: youtube ? "youtube" : "file",
    title: String($appdata.get(KEYS.MODULES.MEDIA.CONFIG.TITLE, "") || ""),
    subtitle: String($appdata.get(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, "") || ""),
    fileName: _acervoPlayback || youtube ? "" : _mediaBasename(audio || video || ""),
    position: _round3(position),
    duration: _round3(duration),
    canPlay: active && paused,
    canPause: active && !paused,
    canSeek: active && duration > 0,
    canPrevious,
    canNext,
    seq: ++_mediaStateSeq,
  };
}

function _broadcastMediaState(): void {
  $broadcast.send(BROADCAST_TYPE.MEDIA_STATE, _mediaSnapshot());
}

function _startMediaStateTimer(): void {
  if (_mediaStateTimer) return;
  _mediaStateTimer = setInterval(() => {
    if (_mediaActive()) _broadcastMediaState();
    else _stopMediaStateTimer();
  }, 1000);
}

function _stopMediaStateTimer(): void {
  if (!_mediaStateTimer) return;
  clearInterval(_mediaStateTimer);
  _mediaStateTimer = null;
}

/**
 * Publica o player como inativo e encerra o timer de estado.
 *
 * Usado no fechamento efetivo (close/stop/fim do áudio avulso). O
 * `clearVariables()` apenas limpa a configuração: se ele publicasse o snapshot
 * antes de `SHOW`/`IS_PLAYING`/`MINIMIZED` virarem false, o SSE receberia
 * `active: true` com título/arquivo vazios e não receberia mais nada.
 */
function _publishInactiveMediaState(): void {
  $appdata.set(KEYS.MODULES.MEDIA.SHOW, false);
  $appdata.set(KEYS.MODULES.MEDIA.IS_PLAYING, false);
  $appdata.set(KEYS.MODULES.MEDIA.MINIMIZED, false);
  $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
  _broadcastMediaState();
  _stopMediaStateTimer();
}

/**
 * Os fluxos de liturgia/acervo abrem a janela antes do player principal.
 * Assim que `openAudio` reserva o playback, republicamos o mesmo payload com
 * sua identidade para que estados atrasados do vídeo anterior sejam rejeitados.
 */
function _publishVideoProjectionIdentity(playbackId: string, projectionUrl: string): void {
  try {
    const stored = localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
    if (!stored) return;
    const payload = JSON.parse(stored) as Record<string, unknown>;
    if (payload.type !== "video" || payload.url !== projectionUrl) return;
    if (payload.playback_id === playbackId) return;
    const versionedPayload = { ...payload, playback_id: playbackId };
    mediaDiagnosticLog("debug", "media projection identity linked", {
      playback_id: playbackId,
      previous_playback_id:
        typeof payload.playback_id === "string" ? payload.playback_id.slice(0, 128) : null,
      projection_epoch: payload.stage_epoch,
      requested_source: mediaSourceDetails(projectionUrl),
    });
    localStorage.setItem(KEYS.PROJECTION.LJ_FILE_PROJECTION, JSON.stringify(versionedPayload));
    $broadcast.send(BROADCAST_TYPE.FILE_PROJECTION, versionedPayload);
  } catch {
    /* cache opcional; o primeiro VIDEO_STATE ainda pode vincular um receiver legado */
  }
}

function _isYouTube(): boolean {
  return !!$appdata.get(KEYS.MODULES.MEDIA.CONFIG.IS_YOUTUBE);
}

function _keepVideoProjectionOnLoadError(): boolean {
  return Boolean($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, false));
}

// ─── Vídeo do YouTube baixado (ver helpers/OnlineVideo.ts) ───────────────────

type DownloadedOutcome = "playing" | "stopped" | "embed";

let _ytPrepareSeq = 0;
let _ytFallbackDiagnostics: Record<string, unknown> | null = null;
let _ytPreparation: { id: string; promise: Promise<DownloadedOutcome>; owns: boolean } | null =
  null;
// Vídeo que ainda está sendo baixado (some assim que o download termina).
let _ytDownloading: string | null = null;
// Esse download nasceu deste pedido de tocar. Se o operador o pediu de propósito antes (botão de
// baixar, link novo), ele é dele: desistir de tocar só deixa de esperar, e o download segue.
let _ytOwnsDownload = false;
// Vídeo aberto por links diretos, esperando o som ficar pronto para tocar.
let _ytStarting: string | null = null;
const _videoWindowOpenings = new Set<Promise<void>>();
let _stageEpoch = 0;
// Espelho reativo de `_stageEpoch`: a tela que pôs algo no palco precisa saber quando ele mudou de dono.
const _stageEpochSignal = ref(0);
function _nextStageEpoch(): number {
  _stageEpochSignal.value = ++_stageEpoch;
  return _stageEpoch;
}
let _stageWindowTransition: Promise<void> = Promise.resolve();
const VIDEO_WINDOW_RELEASE_WAIT_MS = 2500;
// O vídeo do YouTube que o operador acabou de pedir, do clique até o som estar pronto (ou ele desistir). Enquanto o
// yt-dlp resolve os links (~5 s) nada mais aparece na tela: sem isto o clique parece não ter feito nada.
const _opening = shallowRef<{ id: string | null; title: string } | null>(null);

/**
 * O operador desistiu do vídeo que ainda baixava — fechou a mídia ou abriu outra
 * coisa. Sem isso o vídeo apareceria sozinho no telão quando terminasse.
 */
function _dropPendingDownload(): void {
  const preparation = _ytPreparation;
  if (preparation) {
    _ytPrepareSeq++;
    _ytPreparation = null;
  }
  if (_ytStarting) {
    // Fechou a mídia ou abriu outra coisa antes de o vídeo começar: quem espera o som
    // ficar pronto não pode, ao estourar o prazo, abrir o player do YouTube por cima.
    _ytStarting = null;
    if (!preparation) _ytPrepareSeq++;
  }
  if (!_ytDownloading) return;
  if (_ytOwnsDownload) OnlineVideo.cancel(_ytDownloading);
  _ytDownloading = null;
  _ytOwnsDownload = false;
  if (!preparation) _ytPrepareSeq++; // o resultado que chegar já não interessa
  // Quem pedir o mesmo vídeo agora começa um preparo novo: reaproveitar o cancelado,
  // que ainda está encerrando, o faria terminar em "parado" e o vídeo nunca abriria.
  _ytPreparation = null;
}

function _clearFileProjectionCache(): void {
  try {
    localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
    localStorage.removeItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION);
  } catch {
    /* armazenamento indisponível */
  }
}

/** Tipo do que está projetado em cache (para não derrubar vídeo sem querer). */
function _tipoProjecaoEmCache(): string | null {
  try {
    const raw = localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.type === "string" ? parsed.type : null;
  } catch {
    return null;
  }
}

function _hasFileProjectionCache(): boolean {
  try {
    return Boolean(
      localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION) ||
      localStorage.getItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION)
    );
  } catch {
    return false;
  }
}

function _queueStageWindows(stageEpoch: number, action: () => Promise<void>): Promise<void> {
  const transition = _stageWindowTransition.then(async () => {
    if (stageEpoch === _stageEpoch) await action();
  });
  _stageWindowTransition = transition.catch(() => {});
  return transition;
}

/** Wait for older close operations without making a native window open block later stage changes. */
async function _afterStageWindowCloses(
  stageEpoch: number,
  action: () => Promise<void>
): Promise<void> {
  await _stageWindowTransition;
  if (stageEpoch === _stageEpoch) await action();
}

function _closeFileWindowsAfterPendingOpen(stageEpoch: number): void {
  if (!_videoWindowOpenings.size) return;
  void Promise.allSettled([..._videoWindowOpenings]).then(() => {
    if (stageEpoch === _stageEpoch) {
      void _queueStageWindows(stageEpoch, closeFileProjectionWindows).catch(() => {});
    }
  });
}

async function _waitForPreviousVideoWindows(stageEpoch: number): Promise<void> {
  if (!_videoWindowOpenings.size) return;
  const finished = Promise.allSettled([..._videoWindowOpenings]);
  let settled = false;
  const done = finished.then(() => {
    settled = true;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    done,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, VIDEO_WINDOW_RELEASE_WAIT_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (!settled) {
    // A chamada nativa demorou além do limite. Não atrasa a nova música;
    // se a janela antiga aparecer depois, fecha-a apenas se este palco ainda for dono.
    void done.then(() => {
      if (stageEpoch === _stageEpoch) {
        void _queueStageWindows(stageEpoch, closeFileProjectionWindows).catch(() => {});
      }
    });
  }
}

/** Encerra o palco de arquivo/vídeo antes de um novo slide musical ou do editor. */
async function _releaseFileVideoStage(
  stageEpoch: number,
  wasVisibleAlready = false
): Promise<void> {
  const wasVisible =
    _isYouTube() ||
    _keepVideoProjectionOnLoadError() ||
    _hasFileProjectionCache() ||
    _videoWindowOpenings.size > 0 ||
    wasVisibleAlready;
  if (!wasVisible) return;
  if (_ytUnlisten) {
    _ytUnlisten();
    _ytUnlisten = null;
  }
  if (_ytWatchdog) clearTimeout(_ytWatchdog);
  _ytWatchdog = null;
  _clearFileProjectionCache();
  $broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE);
  await _queueStageWindows(stageEpoch, async () => {
    // A abertura Electron já enviada pode terminar depois do pedido de troca.
    await _waitForPreviousVideoWindows(stageEpoch);
    if (stageEpoch === _stageEpoch) await closeFileProjectionWindows();
  });
}

async function _openTrackedVideoWindows(): Promise<void> {
  const opening = openVideoProjectionWindows();
  _videoWindowOpenings.add(opening);
  try {
    await opening;
  } finally {
    _videoWindowOpenings.delete(opening);
  }
}

async function _openTrackedFileWindows(): Promise<void> {
  const opening = openFileProjectionWindows();
  _videoWindowOpenings.add(opening);
  try {
    await opening;
  } finally {
    _videoWindowOpenings.delete(opening);
  }
}

async function _claimVideoWindows(stageEpoch: number): Promise<boolean> {
  // O close de MUSIC/RETURN termina antes de um novo pedido de música poder
  // abrir essas features. FILE permanece intacta ao trocar vídeo por vídeo.
  await _queueStageWindows(stageEpoch, closeMusicProjectionWindows);
  if (stageEpoch !== _stageEpoch) return false;
  await _afterStageWindowCloses(stageEpoch, () => _openTrackedVideoWindows());
  return stageEpoch === _stageEpoch;
}

/**
 * Baixa o vídeo (ou o acha em cache) e o projeta. O download aparece na lista de
 * processos em segundo plano, com barra e botão de cancelar. Pedir outro vídeo
 * cancela o que ainda está baixando; pedir o mesmo de novo aproveita o pedido em
 * curso em vez de abrir uma segunda projeção.
 */
function _prepareYouTube(
  id: string,
  run: (seq: number) => Promise<DownloadedOutcome>
): Promise<DownloadedOutcome> {
  if (_ytPreparation?.id === id) return _ytPreparation.promise;
  // Trocar de vídeo cancela o que ainda não começou — menos o download que o operador pediu de
  // propósito (botão de baixar, link novo), que só deixa de ser esperado.
  if (_ytPreparation?.owns) OnlineVideo.cancel(_ytPreparation.id);

  const owns = !useOnlineVideoDownloads().pending[id];
  _ytOwnsDownload = owns;
  const seq = ++_ytPrepareSeq;
  const promise = run(seq).finally(() => {
    if (_ytPreparation?.promise === promise) _ytPreparation = null;
  });
  _ytPreparation = { id, promise, owns };
  return promise;
}

function _prepareDownloadedYouTube(id: string, title: string): Promise<DownloadedOutcome> {
  return _prepareYouTube(id, (seq) => _runDownloadedYouTube(id, title, seq));
}

function _prepareStreamedYouTube(id: string, title: string): Promise<DownloadedOutcome> {
  return _prepareYouTube(id, (seq) => _runStreamedYouTube(id, title, seq));
}

async function _runDownloadedYouTube(
  id: string,
  title: string,
  seq: number
): Promise<DownloadedOutcome> {
  const diagnosticContext = { video_id: id, media_stage_epoch: _stageEpoch, prepare_sequence: seq };
  const t = i18nAtual()?.global?.t;
  const say = (key: string): string => (t ? String(t(key)) : key);
  const tasks = useBackgroundTasks();
  const downloads = useOnlineVideoDownloads();
  const taskId = `online-video:${id}`;
  let registered = false;

  _ytDownloading = id;
  const res = await OnlineVideo.ensure(
    id,
    (p) => {
      if (seq !== _ytPrepareSeq) return;
      downloads.mark(id, p); // o cartão do vídeo mostra o andamento, e o "✕" cancela
      // Só entra na lista quando há trabalho de verdade: um vídeo em cache não tem
      // progresso, e não vale piscar um "preparando" para algo instantâneo.
      if (!registered) {
        registered = true;
        tasks.registerTask(taskId, title || id, () => OnlineVideo.cancel(id));
        $snackbar.info(say("online_video.preparing"), { key: `ov-prep-${id}`, timeout: 5000 });
      }
      tasks.updateTask(taskId, { progress: p.percent, detail: OnlineVideo.phaseText(p) });
    },
    { origin: "playback", stageEpoch: diagnosticContext.media_stage_epoch }
  );
  mediaDiagnosticLog(res.ok ? "debug" : "warn", "youtube download resolution", {
    ...diagnosticContext,
    phase: "download_resolution",
    ...(res.ok
      ? {
          cached: res.cached,
          source: mediaSourceDetails(res.url),
          formats: mediaFormatDetails(res.meta),
        }
      : {
          reason: res.error.kind,
          message: mediaDiagnosticMessage(res.error.message),
          fallback_action: OnlineVideo.actionForFailure(res.error.kind),
        }),
  });
  if (_ytDownloading === id) _ytDownloading = null;
  // Baixou de verdade: o cartão passa a mostrar "baixado" sem piscar "não baixado" no meio.
  if (res.ok && registered) await downloads.refresh();
  downloads.unmark(id);

  const dropTask = (): void => {
    if (registered) tasks.dismissTask(taskId);
  };

  // O operador já pediu outro vídeo: este resultado não interessa mais.
  if (seq !== _ytPrepareSeq) {
    dropTask();
    return "stopped";
  }

  if (res.ok) {
    if (registered) tasks.completeTask(taskId);
    return (await _openVideoFileProjection(res.url, title, res.url, seq, id))
      ? "playing"
      : "stopped";
  }

  const kind = res.error.kind;
  const action = OnlineVideo.actionForFailure(kind);
  if (action === "silent") {
    dropTask();
    return "stopped";
  }
  if (registered) tasks.updateTask(taskId, { status: "error", error: res.error.message });
  const text = say(OnlineVideo.messageKeyForFailure(kind));
  if (action === "error") {
    $snackbar.error(text, { key: `ov-error-${id}`, timeout: 8000 });
    return "stopped";
  }
  $snackbar.warning(text, { key: `ov-fallback-${id}`, timeout: 8000 });
  _ytFallbackDiagnostics = {
    from_stage_epoch: diagnosticContext.media_stage_epoch,
    prepare_sequence: seq,
    from_phase: "download_resolution",
    reason: kind,
  };
  return "embed";
}

/**
 * Entra pelo mesmo caminho de um vídeo local da liturgia: as janelas de projeção
 * e retorno tocam o arquivo sem som, sincronizadas por VIDEO_STATE, e o operador
 * mostra a prévia; o áudio sai da janela principal.
 */
async function _openVideoFileProjection(
  url: string,
  title: string,
  audioUrl: string = url,
  seq?: number,
  videoId?: string
): Promise<boolean> {
  if (seq !== undefined && seq !== _ytPrepareSeq) return false;
  const projectionEpoch = nextFileProjectionEpoch();
  // Se o que estava no ar era o player embutido, as janelas dele saem primeiro.
  if (_isYouTube()) _self.close(true, true, true, true);
  const stageEpoch = _stageEpoch;

  const payload: Record<string, unknown> = {
    url,
    type: "video",
    title,
    stage_epoch: projectionEpoch,
  };
  if (await canLocalVideoEnginePlay(url)) payload.engine = true;
  try {
    localStorage.setItem(KEYS.PROJECTION.LJ_FILE_PROJECTION, JSON.stringify(payload));
    localStorage.removeItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION);
  } catch {
    /* ignore */
  }

  try {
    if (!(await _claimVideoWindows(stageEpoch))) return false;
  } catch (error) {
    Telemetry.captureException(error, { operation: "online_video_projection_open" });
  }
  if (stageEpoch !== _stageEpoch || (seq !== undefined && seq !== _ytPrepareSeq)) return false;
  $broadcast.send(BROADCAST_TYPE.FILE_PROJECTION, payload);
  // As janelas levam um instante para abrir; se o operador pediu outra coisa nesse
  // meio-tempo, este vídeo já não é o do telão.
  await _self.openAudio(
    {
      url: audioUrl,
      title,
      mediaType: "video",
      ...(videoId ? { videoId } : {}),
      // Imagem e som em arquivos diferentes: o player do app mostra a imagem por conta própria.
      ...(audioUrl !== url ? { videoUrl: url } : {}),
    },
    true
  );
  return true;
}

/** Sem o som pronto neste prazo, os links diretos não estão servindo (rede, bloqueio, link vencido). */
const STREAM_START_TIMEOUT_MS = 20_000;
const STREAM_START_POLL_MS = 200;

/**
 * O som do vídeo aberto por links diretos ficou pronto para tocar? Não se prende ao
 * que o operador fizer no meio: se ele fechou a mídia ou abriu outra coisa, é "stopped"
 * e ninguém cai no player do YouTube por cima disso.
 */
async function _waitForStreamStart(seq: number): Promise<"started" | "failed" | "stopped"> {
  const deadline = Date.now() + STREAM_START_TIMEOUT_MS;
  for (;;) {
    if (seq !== _ytPrepareSeq) return "stopped";
    const el = _audio.getElement();
    if (el.error) return "failed";
    if (el.readyState >= 3) return "started";
    if (Date.now() > deadline) return "failed";
    await new Promise((resolve) => setTimeout(resolve, STREAM_START_POLL_MS));
  }
}

/**
 * Toca já, sem esperar o download e sem o player do YouTube — logo, sem anúncio. O main
 * baixa o vídeo uma vez, aos pedaços, e todas as janelas leem do mesmo arquivo em
 * crescimento (nada de uma conexão por janela). Entra pelo mesmo caminho do vídeo
 * baixado (imagem sem som nas janelas, som na principal), só que imagem e som vêm de
 * duas trilhas. Quando o download termina, ele vira o arquivo em cache.
 */
async function _runStreamedYouTube(
  id: string,
  title: string,
  seq: number
): Promise<DownloadedOutcome> {
  const diagnosticContext = { video_id: id, media_stage_epoch: _stageEpoch, prepare_sequence: seq };
  const t = i18nAtual()?.global?.t;
  const say = (key: string): string => (t ? String(t(key)) : key);
  const startedAt = _mediaClockMs();
  let phaseStartedAt = startedAt;
  let resolutionMs: number | null = null;
  let projectionOpenMs: number | null = null;
  let mediaReadyMs: number | null = null;
  let outcome = "error";

  try {
    _ytDownloading = id; // até os links chegarem, cancelar ou abrir outra coisa desiste do pedido
    const res = await OnlineVideo.stream(id, diagnosticContext.media_stage_epoch);
    mediaDiagnosticLog(res.ok ? "debug" : "warn", "youtube stream resolution", {
      ...diagnosticContext,
      phase: "stream_resolution",
      ...(res.ok
        ? {
            muxed: res.muxed,
            cached: res.cached ?? false,
            video_source: mediaSourceDetails(res.video.url),
            audio_source: mediaSourceDetails(res.audio.url),
            video_format: mediaFormatDetails(res.video),
            audio_format: mediaFormatDetails(res.audio),
          }
        : {
            reason: res.error.kind,
            message: mediaDiagnosticMessage(res.error.message),
            fallback_action: OnlineVideo.actionForFailure(res.error.kind),
          }),
    });
    resolutionMs = _mediaElapsedMs(phaseStartedAt);
    if (_ytDownloading === id) _ytDownloading = null;
    if (seq !== _ytPrepareSeq) {
      outcome = "superseded";
      return "stopped";
    }

    if (!res.ok) {
      const kind = res.error.kind;
      console.warn("[OnlineVideo] abrir direto falhou:", {
        id,
        kind,
        message: mediaDiagnosticMessage(res.error.message),
      });
      // Já há um download comum em curso para este vídeo (um pré-download, por exemplo): não
      // dá para tocar dele antes de terminar, então o operador o acompanha, com barra.
      if (kind === "busy") {
        outcome = "download_fallback";
        return _runDownloadedYouTube(id, title, seq);
      }
      const action = OnlineVideo.actionForFailure(kind);
      if (action === "silent") {
        outcome = "cancelled";
        return "stopped";
      }
      if (action === "error") {
        outcome = "unplayable";
        $snackbar.error(say(OnlineVideo.messageKeyForFailure(kind)), {
          key: `ov-error-${id}`,
          timeout: 8000,
        });
        return "stopped";
      }
      // Ferramentas ainda sendo instaladas (primeiro uso): o download ao fundo as instala,
      // e não há falha a explicar.
      if (kind !== "tools") {
        $snackbar.warning(say(OnlineVideo.messageKeyForStreamFailure(kind)), {
          key: `ov-fallback-${id}`,
          timeout: 8000,
        });
      }
      outcome = "embed_fallback";
      _ytFallbackDiagnostics = {
        from_stage_epoch: diagnosticContext.media_stage_epoch,
        prepare_sequence: seq,
        from_phase: "stream_resolution",
        reason: kind,
      };
      return "embed";
    }

    phaseStartedAt = _mediaClockMs();
    if (!(await _openVideoFileProjection(res.video.url, title, res.audio.url, seq, id))) {
      projectionOpenMs = _mediaElapsedMs(phaseStartedAt);
      outcome = "superseded";
      return "stopped";
    }
    projectionOpenMs = _mediaElapsedMs(phaseStartedAt);
    mediaDiagnosticLog("debug", "youtube stream projection activated", {
      ...diagnosticContext,
      phase: "media_ready_wait",
      playback_id: _activePlayback?.playback_id,
      video_format: mediaFormatDetails(res.video),
      audio_format: mediaFormatDetails(res.audio),
    });
    _ytStarting = id;
    phaseStartedAt = _mediaClockMs();
    const started = await _waitForStreamStart(seq);
    mediaReadyMs = _mediaElapsedMs(phaseStartedAt);
    if (_ytStarting === id) _ytStarting = null;
    if (started === "stopped") {
      outcome = "superseded";
      return "stopped";
    }
    if (started === "failed") {
      outcome = "media_not_ready";
      const el = _audio.getElement();
      const detail = {
        ready_state: el.readyState,
        network_state: el.networkState,
        error_code: el.error?.code ?? null,
        error_message: mediaDiagnosticMessage(el.error?.message) ?? null,
      };
      console.warn("[OnlineVideo] o vídeo aberto direto não chegou a tocar:", { id, ...detail });
      Telemetry.track("online_video_stream_start_failed", {
        video_id: id,
        ...detail,
        ...OnlineVideo.telemetryDiagnostics(res.diagnostic),
        playback_id: _activePlayback?.playback_id,
        request_origin: "playback",
        media_stage_epoch: _stageEpoch,
      });
      mediaDiagnosticLog("warn", "youtube stream media not ready", {
        ...diagnosticContext,
        phase: "media_ready_wait",
        playback_id: _activePlayback?.playback_id,
        elapsed_ms: mediaReadyMs,
        fallback_action: "embed",
        ...mediaElementDetails(el),
      });
      _ytFallbackDiagnostics = {
        from_stage_epoch: diagnosticContext.media_stage_epoch,
        prepare_sequence: seq,
        from_phase: "media_ready_wait",
        reason: "media_not_ready",
        playback_id: _activePlayback?.playback_id,
      };
      _self.close(true, true, true, true);
      $snackbar.warning(say(OnlineVideo.messageKeyForStreamFailure("unknown")), {
        key: `ov-fallback-${id}`,
        timeout: 8000,
      });
      return "embed";
    }

    void useOnlineVideoDownloads().download(id, title, {
      keep: false,
      quiet: true,
      background: true,
    });
    outcome = "playing";
    return "playing";
  } finally {
    // Um resumo por tentativa, sem título/URL/ID e sem log por chunk ou frame.
    try {
      Telemetry.track("online_video_stream_start_latency", {
        resolution_ms: resolutionMs,
        projection_open_ms: projectionOpenMs,
        media_ready_ms: mediaReadyMs,
        total_ms: _mediaElapsedMs(startedAt),
        outcome,
      });
    } catch {
      /* diagnóstico nunca substitui o resultado da reprodução */
    }
  }
}

function _alertAudioFailure(error: unknown, retry?: () => void): void {
  const { text, retryable } = audioFailure(error, {
    streaming: !!$appdata.get(KEYS.MODULES.MEDIA.CONFIG.LAZY),
    // IS_ONLINE só cai na segunda falha; o navegador sabe antes que a rede saiu.
    online: $appdata.get(KEYS.SHELL.IS_ONLINE) !== false && navigator.onLine !== false,
  });
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error || "");
  const canRetry = retryable && !!retry;
  // `show`, e não `error`: este fixa os botões em "Fechar" e some com o "Tentar de novo".
  $alert.show(
    {
      title: "modules.media.alerts.not_loaded_title",
      text,
      error: detail ? mediaDiagnosticMessage(detail) || detail : "",
      color: "error",
      buttons: [
        ...(canRetry ? [{ text: "alert.retry", color: "primary", value: "retry" }] : []),
        { text: "alert.close", color: "error", value: "close" },
      ],
    },
    (a?: unknown) => {
      if (a === "retry") retry?.();
    }
  );
}

async function _loadAudioSrc(
  audioUrl: string,
  idCheck: string | number | null,
  retryFn: (id: string | number) => void,
  onSource: (
    src: string,
    lazy: boolean,
    _sourceDetails?: Record<string, unknown>,
    _ownsSource?: boolean
  ) => void = (
    src,
    lazy,
    _sourceDetails,
    ownsSource = false
  ) => {
    _audio.setSrc(src, lazy, ownsSource);
    _self.pause(false);
  },
  deferAudioContext = false
): Promise<void> {
  const loadEpoch = ++_audioLoadEpoch;
  let cacheStatus = "not_checked";
  // Captura o contexto desta tentativa. Callbacks de XHR podem chegar depois
  // que outra faixa assumiu `_activePlayback`; usar o contexto global nesse
  // ponto misturaria um erro antigo com o playback novo.
  let requestContext: AudioTelemetryContext | null = _activePlayback
    ? {
        ..._activePlayback,
        source_type: _sourceType(audioUrl),
        original_source: mediaSourceDetails(audioUrl),
      }
    : null;
  const requestTelemetry = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
    requestContext
      ? _telemetryFor(requestContext, { web_cache_status: cacheStatus, ...extra })
      : extra;
  const isCurrentLoad = () =>
    loadEpoch === _audioLoadEpoch &&
    _loadingId === idCheck &&
    _activePlayback?.playback_id === requestContext?.playback_id;
  const startedAt = Date.now();
  const requestRetry = (): void => {
    Telemetry.track(
      "music_retry_requested",
      requestTelemetry({ id_music: idCheck, source_type: _sourceType(audioUrl) })
    );
    if (idCheck != null) retryFn(idCheck);
  };
  if (_activePlayback) {
    _activePlayback = {
      ..._activePlayback,
      source_type: _sourceType(audioUrl),
      original_source: mediaSourceDetails(audioUrl),
    };
    if (!deferAudioContext) _audio.setTelemetryContext(_activePlayback);
  }
  Telemetry.track(
    "music_audio_load_started",
    requestTelemetry({
      id_music: idCheck,
      remote: ehRemota(audioUrl),
      source_type: _sourceType(audioUrl),
    })
  );
  // Vídeo do YouTube já baixado: o arquivo está no disco e o protocolo atende
  // `Range`, então o <video> lê direto dele. Passar pelo XHR/blob abaixo traria o
  // arquivo inteiro (dezenas a centenas de MB) para a memória antes de tocar — e
  // é justamente o caminho que se usaria sem internet, quando o vídeo baixado
  // mais faz falta.
  // O vídeo que ainda baixa (tocar já) é lido do arquivo em crescimento: passar pelo XHR
  // traria a trilha inteira antes de tocar, que é justamente a espera que se quer evitar.
  const streamsFromDisk =
    audioUrl.startsWith("louvorja://onlinevideo/") || OnlineVideo.isProgressiveUrl(audioUrl);
  if (_audioXhr) {
    const previousRequest = _audioXhr;
    _audioXhr = null;
    try {
      previousRequest.abort();
    } catch (_) {
      /* ignore */
    }
  }
  const needsOpusDecode = isOpusUrl(audioUrl) && opusNeedsFallback();

  const acceptBlob = (blob: Blob, status: number, responseContentType: string | null): void => {
    if (!isCurrentLoad()) return;
    const elapsed = Date.now() - startedAt;
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAZY, false);
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    const originalSource = {
      ...mediaSourceDetails(audioUrl),
      ...mediaBlobDetails(blob, responseContentType),
    };
    if (requestContext) requestContext = { ...requestContext, original_source: originalSource };
    if (_activePlayback?.playback_id === requestContext?.playback_id && _activePlayback) {
      _activePlayback = { ..._activePlayback, original_source: originalSource };
      if (!deferAudioContext) _audio.setTelemetryContext(_activePlayback);
    }
    Telemetry.histogram("louvorja.music.audio.load.duration", elapsed, {
      outcome: "completed",
      source_type: _sourceType(audioUrl),
    });
    Telemetry.track(
      "music_audio_loaded",
      requestTelemetry({
        id_music: idCheck,
        status: status,
        bytes: blob.size,
        content_type: blob.type,
        elapsed_ms: elapsed,
      })
    );
    Telemetry.track(
      cacheStatus === "hit" ? "music_audio_cache_loaded" : "music_audio_transfer_completed",
      requestTelemetry({
        id_music: idCheck,
        status: status,
        bytes: blob.size,
        content_type: blob.type,
        elapsed_ms: elapsed,
      })
    );
    if (cacheStatus !== "hit" && ehRemota(audioUrl)) reportNetworkResult(true, "media");
    const finish = (blob: Blob): void => {
      if (!isCurrentLoad()) return;
      onSource(URL.createObjectURL(blob), false, requestContext?.original_source, true);
    };
    if (needsOpusDecode) {
      $appdata.set(KEYS.MODULES.MEDIA.LOADING, true);
      decodeOpusToWav(blob as Blob).then(
        (wav) => {
          if (!isCurrentLoad()) return;
          $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
          finish(wav);
        },
        (error) => {
          Telemetry.captureException(
            error,
            requestTelemetry({ operation: "music_opus_decode", id_music: idCheck })
          );
          if (!isCurrentLoad()) return;
          $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
          _switchingMode = false;
          if (!_keepVideoProjectionOnLoadError()) _self.close(true);
          _alertAudioFailure(error, requestRetry);
        }
      );
    } else {
      finish(blob as Blob);
    }
    console.info("[Media] áudio preparado:", {
      web_cache_status: cacheStatus,
      source_type: _sourceType(audioUrl),
      bytes: blob.size,
      content_type: blob.type || "unknown",
      elapsed_ms: elapsed,
    });
  };
  // A mesma cópia que aparece como baixada tem prioridade, inclusive sem SW
  // controlador, com endereço legado ou com a conexão marcada como disponível.
  if (!Platform.isDesktop && ehRemota(audioUrl) && isWebFileStoreSupported()) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cached: Blob | null = null;
    try {
      cached = await Promise.race([
        readDownloadedAudio(audioUrl),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new DOMException("Leitura do áudio local demorou demais", "TimeoutError")),
            10_000
          );
        }),
      ]);
      cacheStatus = cached ? "hit" : "miss";
    } catch (error) {
      cacheStatus = "read_error";
      reportReliabilityFailure(
        "music_audio_cache_read_failed",
        error,
        requestTelemetry({ stage: "read_local", id_music: idCheck })
      );
    } finally {
      clearTimeout(timer);
    }
    if (!isCurrentLoad()) return;
    if (cached) {
      acceptBlob(cached, 200, cached.type);
      return;
    }
  }

  if (
    !needsOpusDecode &&
    (!ehRemota(audioUrl) || streamsFromDisk || $appdata.get(KEYS.SHELL.IS_ONLINE))
  ) {
    if (_activePlayback) {
      _activePlayback = { ..._activePlayback, lazy: true };
      if (!deferAudioContext) _audio.setTelemetryContext(_activePlayback);
      requestContext = { ...requestContext, ..._activePlayback };
    }
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAZY, true);
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    Telemetry.track(
      "music_audio_streaming_started",
      requestTelemetry({ id_music: idCheck, source_type: _sourceType(audioUrl) })
    );
    onSource(audioUrl, true, requestContext?.original_source);
    console.info("[Media] arquivo direto em streaming:", {
      kind: $appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, false) ? "video" : "audio",
      source_type: _sourceType(audioUrl),
      id_music: idCheck,
    });
    return;
  }

  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAZY, false);
  const request = new XMLHttpRequest();
  _audioXhr = request;
  try {
    request.open("GET", audioUrl, true);
  } catch (error) {
    if (_audioXhr === request) _audioXhr = null;
    _switchingMode = false;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    Telemetry.captureException(
      error,
      requestTelemetry({ operation: "music_audio_request_open", id_music: idCheck })
    );
    if (!_keepVideoProjectionOnLoadError()) _self.close(true);
    _alertAudioFailure(error, requestRetry);
    return;
  }

  request.responseType = "blob";
  request.timeout = NET_TIMEOUT.STALLED;
  request.onload = function (this: XMLHttpRequest) {
    const isCurrentRequest = _audioXhr === request;
    if (isCurrentRequest) _audioXhr = null;
    if (!isCurrentRequest || !isCurrentLoad()) return;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    const elapsed = Date.now() - startedAt;
    if (
      this.status >= 200 &&
      this.status < 300 &&
      this.response instanceof Blob &&
      this.response.size > 0
    ) {
      let responseContentType: string | null = null;
      try {
        responseContentType = this.getResponseHeader("Content-Type");
      } catch {
        /* optional metadata */
      }
      acceptBlob(this.response, this.status, responseContentType);
    } else {
      Telemetry.histogram("louvorja.music.audio.load.duration", elapsed, {
        outcome: "invalid_response",
        source_type: _sourceType(audioUrl),
      });
      _switchingMode = false;
      if (!_keepVideoProjectionOnLoadError()) _self.close(true);
      Telemetry.track(
        "music_audio_load_failed",
        requestTelemetry({
          id_music: idCheck,
          reason: this.status >= 200 && this.status < 300 ? "empty_or_invalid_body" : "http_status",
          status: this.status,
          status_text: request.statusText,
          bytes: this.response?.size,
          content_type: this.response?.type,
          elapsed_ms: elapsed,
        })
      );
      Telemetry.track(
        "music_playback_failed",
        requestTelemetry({
          stage: "transfer",
          reason: this.status >= 200 && this.status < 300 ? "empty_or_invalid_body" : "http_status",
          status: this.status,
          elapsed_ms: elapsed,
        })
      );
      _alertAudioFailure(request.statusText || "", requestRetry);
    }
  };
  const falhaDeRede = function (event?: Event) {
    const isCurrentRequest = _audioXhr === request;
    if (isCurrentRequest) _audioXhr = null;
    if (!isCurrentRequest || !isCurrentLoad()) return;
    _switchingMode = false;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    // No desktop o áudio vem por `louvorja://`, que é o protocolo lendo disco:
    // falhar ali é arquivo ausente, não internet fora. Reportar isso derrubava
    // o app para offline com a rede intacta.
    if (ehRemota(audioUrl)) reportNetworkResult(false, "media");
    if (!_keepVideoProjectionOnLoadError()) _self.close(true);
    const reason =
      event?.type === "timeout"
        ? "timeout"
        : cacheStatus === "read_error"
          ? "cache_read_failed"
          : cacheStatus === "miss" && navigator.onLine === false
            ? "offline_cache_miss"
            : "network_error";
    const elapsed = Date.now() - startedAt;
    Telemetry.histogram("louvorja.music.audio.load.duration", elapsed, {
      outcome: reason,
      source_type: _sourceType(audioUrl),
    });
    Telemetry.track(
      "music_audio_load_failed",
      requestTelemetry({
        id_music: idCheck,
        reason,
        remote: ehRemota(audioUrl),
        elapsed_ms: elapsed,
      })
    );
    Telemetry.track(
      "music_playback_failed",
      requestTelemetry({
        stage: "transfer",
        reason,
        remote: ehRemota(audioUrl),
        elapsed_ms: Date.now() - startedAt,
      })
    );
    // Um modal aqui obriga o operador a fechar diálogo com o culto rolando, e
    // sem rede ele volta a cada música. O aviso leva a repetição no clique.
    const t = i18nAtual()?.global?.t;
    $snackbar.warning(
      t
        ? t(
            cacheStatus === "read_error"
              ? "modules.media.alerts.local_read_failed"
              : cacheStatus === "miss" && navigator.onLine === false
                ? "modules.media.alerts.offline_not_downloaded"
                : "modules.media.alerts.not_loaded_offline"
          )
        : "Não foi possível carregar este áudio.",
      {
        key: "media-offline",
        timeout: 6000,
        action: requestRetry,
      }
    );
  };
  request.onerror = falhaDeRede;
  request.ontimeout = falhaDeRede;
  request.onabort = function () {
    const isCurrentRequest = _audioXhr === request;
    if (isCurrentRequest) _audioXhr = null;
    if (!isCurrentRequest || _loadingId !== idCheck) return;
    _switchingMode = false;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    Telemetry.track(
      "music_audio_load_failed",
      requestTelemetry({ id_music: idCheck, reason: "aborted", elapsed_ms: Date.now() - startedAt })
    );
    Telemetry.track(
      "music_playback_failed",
      requestTelemetry({ stage: "transfer", reason: "aborted" })
    );
  };

  // LOADING só cai nos handlers: o blob ainda está sendo baixado aqui, e
  // liberar a UI antes disso deixa o usuário apertar Play num <audio> sem
  // fonte — que rejeita com "no supported source was found".
  try {
    request.send();
  } catch (error) {
    if (_audioXhr === request) _audioXhr = null;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
    Telemetry.captureException(
      error,
      requestTelemetry({ operation: "music_audio_request_send", id_music: idCheck })
    );
    Telemetry.track(
      "music_playback_failed",
      requestTelemetry({ stage: "transfer", reason: "request_send" })
    );
    if (!_keepVideoProjectionOnLoadError()) _self.close(true);
  }
}

// Mantém $appdata sincronizado com o estado reativo de useSlides
// (Player.vue, Footer.vue e media/Index.vue ainda leem de $appdata)
watch(
  _slides.slideIndex,
  (si) => {
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SLIDE_INDEX, si);
  },
  { flush: "sync" }
);
watch(
  _slides.slideProgress,
  (sp) => {
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SLIDE_PROGRESS, sp);
  },
  { flush: "sync" }
);
watch(
  _slides.totalSlides,
  (n) => {
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAST_SLIDE, n);
  },
  { flush: "sync" }
);

// Throttle para evitar sobrecarga de broadcasts de sincronia de vídeo
let _lastVideoSync = 0;
const _VIDEO_SYNC_INTERVAL = 500; // ms entre broadcasts de sincronia

const _uiSyncGate = createRateGate(PROGRESS_UI_INTERVAL_MS);
let _uiSyncTime = 0;
let _uiSyncDuration = 0;

// Callback de timeUpdate: mantém $appdata de timing e fecha ao fim da música.
_audio.onTimeUpdate((ct, d) => {
  // Salto de posição (seek) ou duração nova aparece na hora; o resto segue o ritmo do gate.
  const jumped = Math.abs(ct - _uiSyncTime) > 1 || d !== _uiSyncDuration;
  if (_uiSyncGate(jumped)) {
    _uiSyncTime = ct;
    _uiSyncDuration = d;
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.CURRENT_TIME, ct);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.DURATION, d);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.PROGRESS, _audio.progress.value);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.BUFFERED, _audio.buffered.value);
  }

  // Mantém o estado do remoto fresco enquanto houver reprodução.
  _startMediaStateTimer();

  if (!_audio.isPaused.value && ct >= d && d > 0 && !_switchingMode) {
    if (_arquivoDeAudio) {
      /* Áudio avulso: termina e fica parado. NÃO fecha as janelas de projeção —
       * o telão pode estar mostrando um PDF por baixo. */
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
      _encerrarAudioArquivo();
      _publishInactiveMediaState();
    } else if (_playlistOnEnd) {
      const handled = _playlistOnEnd();
      if (!handled) {
        _self.close(true, true);
      }
    } else {
      _self.close(true, true);
    }
  }

  // Sincronia contínua de vídeo: broadcast periódico para manter o <video>
  // das janelas de projeção sincronizado com o <audio> oculto.
  const now = Date.now();
  if (
    !$appdata.get(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED) &&
    now - _lastVideoSync >= _VIDEO_SYNC_INTERVAL
  ) {
    _lastVideoSync = now;
    _broadcastVideoState();
  }
});

function _lyricEntries(data: Music): Lyric[] {
  const lyric = data?.lyric;
  if (Array.isArray(lyric)) return lyric;
  if (lyric && typeof lyric === "object") return Object.values(lyric);
  return [];
}

function _buildSlidesFrom(data: Music): Slide[] {
  let prev_image: string | undefined = data?.url_image as string | undefined;
  let prev_image_position: string | number | undefined = data?.image_position;
  const lyricEntries = _lyricEntries(data);

  return [
    {
      lyric: data?.name,
      cover: true,
      time: "00:00:00",
      instrumental_time: "00:00:00",
      url_image: data?.url_image as string | undefined,
      image_position: data?.image_position,
      id_music: data?.id_music,
    },
    ...lyricEntries
      .filter((lyric) => lyric.show_slide === 1)
      .sort((a, b) => a.order - b.order)
      .map((lyric) => {
        if (lyric.url_image) {
          prev_image = lyric.url_image as string;
          prev_image_position = lyric.image_position;
        }
        return {
          ...lyric,
          cover: false,
          lyric: lyric.lyric ? lyric.lyric.replace(/[\r\n]+/g, "<br>") : "",
          url_image: prev_image,
          image_position: prev_image_position,
          id_music: data?.id_music,
        };
      }),
  ];
}

/** Marcações de troca de slide da faixa pedida — cantada e playback têm as suas. */
function _timesFor(slides: Slide[], mode: string): number[] {
  if (mode !== MusicActionEnum.AUDIO && mode !== MusicActionEnum.INSTRUMENTAL) return [];
  return slides.map((item) =>
    $datetime.toNumber(
      (mode === MusicActionEnum.AUDIO ? item.time : item.instrumental_time) as string
    )
  );
}

/**
 * Avança/volta a PÁGINA do PDF que está no telão.
 *
 * As setas do operador andam nos slides de música (`_slides`), e um PDF
 * projetado — da lista ou da aba Canva — não tem slide nenhum: a tecla morria
 * em silêncio. Aqui a página é o documento compartilhado: o mesmo `page` que a
 * janela de projeção usa para retomar depois de fechar é lido do
 * `LJ_FILE_PROJECTION`, alterado e devolvido, e a janela recebe o comando pelo
 * `FILE_PROJECTION_PAGE` com `source: "operator"` — o mesmo caminho que o
 * player da lista já usava. O clamp final é da janela (`doc.numPages`), que é
 * quem sabe o tamanho real do documento.
 *
 * @returns true quando mexeu em página — quem chamou não deve seguir nos slides
 */
function _pdfPageStep(delta: number): boolean {
  let bruto: string | null = null;
  try {
    bruto = localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
  } catch {
    return false;
  }

  const movimento = moverPaginaPdf(bruto, delta);
  if (!movimento) return false;

  if (movimento.storage !== bruto) {
    try {
      localStorage.setItem(KEYS.PROJECTION.LJ_FILE_PROJECTION, movimento.storage);
    } catch {
      /* O comando abaixo já chega sem o cache de reabertura. */
    }
  }
  if (movimento.comando) $broadcast.send(BROADCAST_TYPE.FILE_PROJECTION_PAGE, movimento.comando);
  return true;
}

const _self = {
  /** Preparações externas só podem assumir a apresentação se nada a substituiu. */
  captureStageGuard(): () => boolean {
    const stageEpoch = _stageEpoch;
    return () => stageEpoch === _stageEpoch;
  },

  /**
   * Reativo: muda quando outra mídia assume o palco ou ele é fechado. Trocas
   * internas da mesma mídia (player embutido ↔ arquivo) o preservam.
   */
  stageEpoch(): number {
    return _stageEpochSignal.value;
  },

  /** ID da tentativa atual para os módulos que orquestram a reprodução. */
  getActivePlaybackId(): string | null {
    return _activePlayback?.playback_id || null;
  },

  /** Responde com o relógio atual, inclusive quando a reprodução está pausada. */
  broadcastVideoStateForRequest(playbackId?: string): void {
    if (
      _isYouTube() &&
      shouldRespondToVideoStateRequest(playbackId, _activePlayback?.playback_id, true)
    ) {
      _broadcastYoutubeStateForRequest();
      return;
    }
    if (
      !shouldRespondToVideoStateRequest(
        playbackId,
        _activePlayback?.playback_id,
        Boolean($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE))
      )
    )
      return;
    _broadcastVideoState();
  },

  async open(params: MediaOpenParams | string | number): Promise<boolean> {
    PlayerKeyboard.claim();
    params = _openParams(params);
    const requestedId = params.id_music;
    if (
      !(
        (typeof requestedId === "string" && requestedId.trim().length > 0) ||
        (typeof requestedId === "number" && Number.isFinite(requestedId))
      )
    )
      return false;
    /* Música assume o player: o áudio avulso acabou, e quem o iniciou precisa
     * saber (senão a barra da Biblioteca fica presa num áudio que já parou).
     * Depois da validação: um pedido inválido não pode matar o estado de um
     * áudio que continua tocando. */
    _encerrarAudioArquivo();
    _closeAlbumForPresentation();

    $dev.write("open media", params);
    const playback_id = _newPlaybackId();
    const requestedMode = params.mode || "no_audio";
    const playbackContext: AudioTelemetryContext = {
      playback_id,
      id_music: params.id_music,
      mode: requestedMode,
    };
    Telemetry.track("music_open_requested", {
      playback_id,
      id_music: params.id_music,
      mode: requestedMode,
      id_album: params.id_album,
      minimized: params.minimized,
    });

    // Conexão remota está ativada? Se sim, abre do programa desktop
    if ($userdata.get(KEYS.REMOTE.IS_CONNECTED)) {
      _setPlaybackContext(playbackContext);
      const tag = params.mode == "audio" ? 1 : params.mode == "instrumental" ? 2 : 3;
      const baseUrl = $userdata.get(KEYS.REMOTE.URL);
      const token = $userdata.get(KEYS.REMOTE.TOKEN);

      $alert.info("modules.media.alerts.open_remote");
      const remoteStartedAt = Date.now();
      Telemetry.track(
        "music_remote_open_started",
        _telemetryFor(playbackContext, { stage: "remote_request" })
      );
      try {
        const response = await fetchWithTimeout(`${baseUrl}/api/open-song?token=${token}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: params.id_music, tag }),
          mode: "cors",
          timeout: NET_TIMEOUT.DEFAULT,
          source: "open-song",
        });
        const ret = await response.json();
        Telemetry.track(
          "music_remote_open_completed",
          _telemetryFor(playbackContext, {
            status: response.status,
            ok: response.ok,
            elapsed_ms: Date.now() - remoteStartedAt,
            response_code: ret?.code,
          })
        );
        if (ret.status != "ok") {
          Telemetry.track(
            "music_playback_failed",
            _telemetryFor(playbackContext, {
              stage: "remote_request",
              reason: ret.code || "remote_rejected",
              status: response.status,
              response_code: ret.code,
            })
          );
          $alert.error({
            text:
              ret.code == "INVALID_TOKEN"
                ? "modules.remote_control.messages.invalid_token"
                : "modules.remote_control.messages.error",
            error: ret.code,
          });
        }
      } catch (error) {
        Telemetry.captureException(
          error,
          _telemetryFor(playbackContext, {
            operation: "music_remote_open",
            elapsed_ms: Date.now() - remoteStartedAt,
          })
        );
        Telemetry.track(
          "music_playback_failed",
          _telemetryFor(playbackContext, {
            stage: "remote_request",
            reason: "remote_open_failed",
            elapsed_ms: Date.now() - remoteStartedAt,
          })
        );
        $alert.error({ text: "modules.remote_control.messages.error", error });
      }
      return false;
    }

    const stageEpoch = _nextStageEpoch();
    _dropPendingDownload();
    _opening.value = null;
    await _releaseFileVideoStage(stageEpoch);
    if (stageEpoch !== _stageEpoch) return false;

    // Crossfade: se há audio tocando, faz fade out antes de carregar a nova música
    const _existingAudio = _audio.getElement();
    if (
      !_existingAudio.paused &&
      _existingAudio.src &&
      $userdata.get(KEYS.MODULES.MEDIA.FADE_AUDIO, false)
    ) {
      // Pausa, parada ou outra música no meio do fade o cancelam sem chamar o
      // callback: a abertura segue mesmo assim, ou ficaria esperando para sempre.
      await new Promise<void>((resolve) => {
        const encerrar = (): void => {
          _audio.stop();
          resolve();
        };
        _audio.fadeOut(encerrar, encerrar);
      });
    } else {
      _audio.stop();
    }

    this.clearVariables();
    _acervoPlayback = true;
    // O player compartilhado também reproduz arquivos de vídeo. Um
    // HTMLAudioElement consegue tocar alguns MP4, mas falha silenciosamente em
    // outros codecs e deixa a projeção visual sem relógio confiável.
    _audio.setElementKind("audio");
    // `clearVariables` encerra o contexto anterior; a requisição de metadata
    // pertence à tentativa que acabou de ser criada acima.
    _setPlaybackContext(playbackContext);

    const id_music = params.id_music;
    const minimizeOnStart = $userdata.get(KEYS.OPTIONS.MINIMIZE_ON_START, false);
    const minimized = params.minimized !== undefined ? params.minimized : minimizeOnStart;
    const id_album = params.id_album ? params.id_album : null;
    let mode: string = params.mode ? params.mode : "no_audio";

    _loadingId = id_music ?? null;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, true);

    let data: Music | null;
    const metadataStartedAt = Date.now();
    Telemetry.track("music_metadata_load_started", _telemetryFor(playbackContext, { id_music }));
    let metadataTimeout: ReturnType<typeof setTimeout> | null = null;
    let cancelMetadataWait: (() => void) | null = null;
    try {
      const metadataRequest = $database.get<Music>(`music_${id_music}`);
      const metadataDeadline = new Promise<never>((_, reject) => {
        cancelMetadataWait = () => reject(new Error("Music metadata wait superseded"));
        _cancelMusicMetadataWait = cancelMetadataWait;
        metadataTimeout = setTimeout(
          () => reject(new Error(`Music metadata timeout: ${id_music}`)),
          MUSIC_METADATA_TIMEOUT_MS
        );
      });
      data = await Promise.race([metadataRequest, metadataDeadline]);
    } catch (error) {
      if (_loadingId !== id_music || _activePlayback?.playback_id !== playback_id) {
        Telemetry.track(
          "music_open_failed",
          _telemetryFor(playbackContext, { id_music, reason: "superseded" })
        );
        return false;
      }
      const message = error instanceof Error ? error.message : String(error);
      const reason = message.includes("metadata timeout")
        ? "metadata_timeout"
        : "metadata_exception";
      Telemetry.captureException(
        error,
        _telemetryFor(playbackContext, {
          operation: "music_metadata_load",
          elapsed_ms: Date.now() - metadataStartedAt,
          reason,
        })
      );
      Telemetry.track(
        "music_open_failed",
        _telemetryFor(playbackContext, {
          id_music,
          reason,
          elapsed_ms: Date.now() - metadataStartedAt,
        })
      );
      if (_loadingId === id_music && _activePlayback?.playback_id === playback_id) this.close(true);
      return false;
    } finally {
      if (metadataTimeout) clearTimeout(metadataTimeout);
      if (_cancelMusicMetadataWait === cancelMetadataWait) _cancelMusicMetadataWait = null;
    }
    Telemetry.track(
      "music_metadata_load_completed",
      _telemetryFor(playbackContext, {
        id_music,
        found: data != null,
        elapsed_ms: Date.now() - metadataStartedAt,
      })
    );
    const isCurrentPlayback = _activePlayback?.playback_id === playback_id;
    if (data == null || _loadingId !== id_music || !isCurrentPlayback) {
      Telemetry.track(
        "music_open_failed",
        _telemetryFor(playbackContext, {
          id_music,
          reason: data == null ? "not_found" : "superseded",
        })
      );
      if (data == null && _loadingId === id_music && isCurrentPlayback) this.close(true);
      return false;
    }
    Telemetry.track("music_opened", {
      playback_id,
      id_music,
      name: data.name,
      mode,
      id_album,
      duration: data.duration,
      has_audio: !!data.url_music,
      has_instrumental_audio: !!data.url_instrumental_music,
      slides_count: _lyricEntries(data).length,
      stage: "metadata_only",
    });
    Telemetry.track(
      "music_metadata_resolved",
      _telemetryFor(playbackContext, {
        name: data.name,
        duration: data.duration,
        has_audio: !!data.url_music,
        has_instrumental_audio: !!data.url_instrumental_music,
        slides_count: _lyricEntries(data).length,
      })
    );
    $appdata.set(KEYS.MODULES.MEDIA.DATA, data);
    $history.add(id_music, data.name, !!data.url_instrumental_music);

    $appdata.set(KEYS.MODULES.MEDIA.ID_MUSIC, id_music);
    $appdata.set(KEYS.MODULES.MEDIA.ID_ALBUM, id_album);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TITLE, data.name);
    this.setAlbumInfo(id_album);

    const slidesArray = _buildSlidesFrom(data);
    const timesArray = _timesFor(slidesArray, mode);

    let audioUrl: string | null = null;
    if (mode == "audio" || mode == "instrumental") {
      const rawAudioPath = mode == "audio" ? data.url_music : data.url_instrumental_music;
      if (!rawAudioPath) {
        Telemetry.track(
          "music_playback_failed",
          _telemetryFor(playbackContext, {
            stage: "source_resolution",
            reason: "audio_path_missing",
          })
        );
        $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
        this.close(true);
        return false;
      }
      try {
        audioUrl = $path.file(rawAudioPath as string);
      } catch (error) {
        Telemetry.captureException(
          error,
          _telemetryFor(playbackContext, { operation: "music_source_resolution" })
        );
        Telemetry.track(
          "music_playback_failed",
          _telemetryFor(playbackContext, {
            stage: "source_resolution",
            reason: "invalid_audio_path",
          })
        );
        $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
        this.close(true);
        return false;
      }
    }

    this._launchProjection({
      slides: slidesArray,
      times: timesArray,
      title: data.name ?? "",
      audioUrl,
      idCheck: id_music,
      retryFn: (id) => _self.open(id),
      minimized: !!minimized,
      mode,
      playbackId: playback_id,
    });
    return true;
  },

  /**
   * Troca cantada ↔ playback ↔ sem áudio na música que já está no ar sem voltar
   * ao começo: o slide continua onde estava e a faixa nova entra no ponto
   * equivalente. Fora desse caso (YouTube, só-áudio, nada aberto) delega ao
   * `open`, que recomeça do zero.
   */
  switchMode(mode: MusicActionEnum): void {
    const idMusic = $appdata.get(KEYS.MODULES.MEDIA.ID_MUSIC) as string | number | null;
    const custom = _customPlayback;
    if (idMusic == null && !custom) return;
    const reopen = (): void => {
      if (custom) void _self.openCustomSong(custom.song, mode);
      else _self.open({ id_music: idMusic ?? undefined, mode, minimized: _self.isMinimized() });
    };
    const previousPlaybackId = _activePlayback?.playback_id;
    Telemetry.track("music_mode_switch_requested", {
      playback_id: previousPlaybackId,
      id_music: idMusic,
      mode,
      previous_mode: $appdata.get(KEYS.MODULES.MEDIA.CONFIG.MODE),
    });

    const keepsPosition =
      !_isYouTube() &&
      !$appdata.get(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY) &&
      _slides.totalSlides.value > 0;
    if (!keepsPosition) {
      reopen();
      return;
    }

    const current = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.MODE) as string;
    if (mode === current) return;

    const data = $appdata.get(KEYS.MODULES.MEDIA.DATA) as Music | null;
    const file =
      mode === MusicActionEnum.AUDIO
        ? (data?.url_music as string | undefined)
        : mode === MusicActionEnum.INSTRUMENTAL
          ? (data?.url_instrumental_music as string | undefined)
          : undefined;
    if (mode !== MusicActionEnum.NO_AUDIO && !file) {
      Telemetry.track(
        "music_mode_switch_failed",
        _audioTelemetry({
          id_music: idMusic,
          mode,
          previous_mode: current,
          reason: "audio_path_missing",
        })
      );
      return;
    }

    const hadAudio = current === MusicActionEnum.AUDIO || current === MusicActionEnum.INSTRUMENTAL;

    if (mode === MusicActionEnum.NO_AUDIO) {
      _slides.unbindAudio();
      _audio.stop();
      const noAudioContext: AudioTelemetryContext = {
        playback_id: _newPlaybackId(),
        id_music: idMusic,
        mode,
        source_type: "none",
        parent_playback_id: previousPlaybackId,
      };
      _setPlaybackContext(noAudioContext);
      _slides.setPlaybackId(noAudioContext.playback_id);
      Telemetry.track(
        "music_mode_switch_started",
        _telemetryFor(noAudioContext, { id_music: idMusic, mode, previous_mode: current })
      );
      _audio.currentTime.value = 0;
      _audio.duration.value = 0;
      _audio.progress.value = 0;
      _audio.buffered.value = 0;
      _slides.setTimes([]);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.MODE, mode);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, "");
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.CURRENT_TIME, 0);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.DURATION, 0);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.PROGRESS, 0);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.BUFFERED, 0);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
      _slides.broadcastSlide();
      Telemetry.track(
        "music_mode_switch_completed",
        _telemetryFor(noAudioContext, { id_music: idMusic, mode, previous_mode: current })
      );
      return;
    }

    let audioUrl: string;
    try {
      // A faixa da música personalizada já chega resolvida; a do acervo é um caminho.
      audioUrl = custom ? (file as string) : $path.file(file as string);
    } catch (error) {
      Telemetry.captureException(
        error,
        _audioTelemetry({ operation: "music_mode_source_resolution" })
      );
      Telemetry.track(
        "music_mode_switch_failed",
        _audioTelemetry({
          id_music: idMusic,
          mode,
          previous_mode: current,
          reason: "invalid_audio_path",
        })
      );
      return;
    }
    const switchPlaybackId = _newPlaybackId();
    const switchStageEpoch = _stageEpoch;
    const isCurrentSwitch = () =>
      switchStageEpoch === _stageEpoch &&
      _loadingId === idMusic &&
      _activePlayback?.playback_id === switchPlaybackId;
    const switchContext: AudioTelemetryContext = {
      playback_id: switchPlaybackId,
      id_music: idMusic,
      mode,
      source_type: _sourceType(audioUrl),
      parent_playback_id: previousPlaybackId,
    };
    // A faixa anterior continua audível enquanto a nova baixa. Mantemos o
    // contexto do elemento de áudio antigo até o takeover, mas já reservamos
    // o ID novo para callbacks da requisição e do preparo.
    _activePlayback = switchContext;
    Telemetry.track(
      "music_mode_switch_started",
      _telemetryFor(switchContext, { id_music: idMusic, mode, previous_mode: current })
    );
    _loadingId = idMusic;
    _switchingMode = true;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, true);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.MODE, mode);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, audioUrl);

    // A faixa que está no ar continua tocando enquanto a nova baixa: quem troca
    // no meio do louvor não pode ficar com a igreja em silêncio pelo tempo do
    // download. Por isso o ponto de retomada só é lido aqui, quando a faixa
    // nova assume — lê-lo no clique faria o áudio voltar o que tocou desde lá.
    _loadAudioSrc(
      audioUrl,
      idMusic,
      custom ? reopen : (id) => _self.open(id),
      (src, lazy, sourceDetails, ownsSource) => {
        _audio
          .prepare(
            src,
            lazy,
            _audio.currentTime.value,
            { ...switchContext, original_source: sourceDetails },
            ownsSource
          )
          .then((faixa) => {
            // Fechar, abrir outra música ou mudar de modo invalida o preparo,
            // mesmo quando o ID da música continua igual.
            if (!isCurrentSwitch()) {
              _audio.release(faixa);
              return;
            }
            _switchingMode = false;

            // Lido só agora, com a faixa nova pronta para entrar: ler no clique
            // faria o áudio voltar tudo que tocou enquanto ela carregava.
            const slideIndex = _slides.slideIndex.value;
            const fraction = hadAudio ? _slides.slideProgress.value / 100 : 0;
            const playing = !hadAudio || !_audio.isPaused.value;

            // Com o watcher ligado, o tempo da faixa nova ainda em zero jogaria a
            // projeção na capa e de volta, à vista da igreja.
            _slides.unbindAudio();
            _slides.setTimes(
              custom ? custom.times[mode] || [] : _timesFor(_slides.slides.value, mode)
            );

            return _audio
              .takeOver(
                faixa,
                (d) => _slides.timeForPosition(slideIndex, fraction, d),
                playing,
                isCurrentSwitch
              )
              .then(() => {
                if (!isCurrentSwitch()) return;
                _setPlaybackContext(switchContext);
                _slides.setPlaybackId(switchPlaybackId);
                _slides.bindAudio(_audio);
                $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, _audio.isPaused.value);
                if (_audio.isPaused.value) _self.broadcastSlide();
                Telemetry.track(
                  "music_mode_switch_completed",
                  _telemetryFor(switchContext, { id_music: idMusic, mode, previous_mode: current })
                );
              });
          })
          .catch((error) => {
            // Um erro atrasado não pode reabrir a música que o operador já deixou.
            if (!isCurrentSwitch()) return;
            // A faixa não quis carregar em paralelo; o caminho normal reabre a
            // música e traz junto o tratamento de erro de sempre.
            _switchingMode = false;
            Telemetry.captureException(
              error,
              _telemetryFor(switchContext, { operation: "music_mode_switch_prepare" })
            );
            Telemetry.track(
              "music_mode_switch_failed",
              _telemetryFor(switchContext, {
                id_music: idMusic,
                mode,
                previous_mode: current,
                reason: error?.name || "prepare_failed",
              })
            );
            reopen();
          });
      },
      true
    );
  },

  /**
   * Executa uma música personalizada (Coletâneas Pessoais / Editor de Músicas).
   *
   * Monta os slides no useSlides, toca a faixa do modo pedido com sincronia,
   * marca a mídia como ativa (para o ESC global oferecer confirmação de
   * encerramento) e abre as janelas de projeção.
   *
   * Sem faixa cantada a música entra só com os slides, que é o caso da música
   * feita sem áudio. Pedir playback de quem não tem é recusado: tocar a cantada
   * no lugar poria uma voz por cima de quem está cantando.
   */
  async openCustomSong(
    song: CustomSongSource,
    mode: MusicActionEnum | string = MusicActionEnum.AUDIO
  ): Promise<boolean> {
    PlayerKeyboard.claim();
    if (mode === MusicActionEnum.INSTRUMENTAL && !song?.playback_token) {
      Telemetry.track("custom_music_open_failed", {
        name: song?.nome,
        mode,
        reason: "no_playback",
      });
      _warnNoTrack(true);
      return false;
    }
    _closeAlbumForPresentation();
    const stageEpoch = _nextStageEpoch();
    _dropPendingDownload();
    _opening.value = null;
    await _releaseFileVideoStage(stageEpoch);
    if (stageEpoch !== _stageEpoch) return false;
    $dev.write("open custom song", song?.nome);
    const playback_id = _newPlaybackId();
    const playbackContext: AudioTelemetryContext = {
      playback_id,
      mode,
      title: song?.nome,
    };
    Telemetry.track("custom_music_opened", {
      playback_id,
      name: song?.nome,
      mode,
      slides_count: Array.isArray(song?.slides) ? song.slides.length : 0,
      has_audio: !!song?.audio_token,
      has_playback: !!song?.playback_token,
    });

    _audio.stop();
    this.clearVariables();
    _acervoPlayback = true;
    // O Player remoto lê o título do config; a música personalizada não passa
    // pelo `open` do acervo, então o nome precisa ser publicado aqui.
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TITLE, song?.nome || "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, "");
    _audio.setElementKind("audio");
    _setPlaybackContext(playbackContext);

    const superseded = (): boolean => {
      if (_activePlayback?.playback_id === playback_id) return false;
      Telemetry.track(
        "custom_music_open_failed",
        _telemetryFor(playbackContext, { reason: "superseded" })
      );
      return true;
    };

    const slidesArray: Slide[] = [];
    for (const s of song.slides || []) {
      let urlImage: string | undefined;
      if (s.imagem) {
        urlImage = (await AudioLibrary.resolveImage(s.imagem)) || undefined;
        if (superseded()) return false;
      }
      slidesArray.push({
        lyric: plainSlideText(s.letra),
        aux_lyric: plainSlideText(s.letra_aux),
        url_image: urlImage,
        image_position: typeof s.imagem_posicao === "number" ? s.imagem_posicao - 1 : 4,
        cover: s.tipo === "CAPA",
        tipo: s.tipo,
        color: s.cor_letra,
        color_aux: s.cor_letra_aux,
        font_size_pct: s.tamanho_letra,
        font_size_aux_pct: s.tamanho_letra_aux,
        name: plainSlideText(song.nome),
        // Quem acompanha o que está no ar (modo apresentação) reconhece a música pelo UUID.
        custom_song_id: song.id,
      });
    }
    if (!slidesArray.length) {
      this.close(true);
      return false;
    }

    // As duas faixas são resolvidas já na abertura: é só a referência do arquivo
    // na biblioteca, e é ela que deixa trocar de modo no ar sem reabrir a música.
    const urls: Partial<Record<string, string>> = {};
    for (const [track, token] of [
      [MusicActionEnum.AUDIO, song.audio_token],
      [MusicActionEnum.INSTRUMENTAL, song.playback_token],
    ] as const) {
      if (!token) continue;
      const url = await AudioLibrary.resolveAudio(token);
      if (superseded()) return false;
      if (url) {
        urls[track] = url;
      } else {
        Telemetry.track(
          "music_playback_failed",
          _telemetryFor(playbackContext, {
            stage: "source_resolution",
            reason: "custom_audio_not_found",
            track,
          })
        );
      }
    }
    if (mode === MusicActionEnum.INSTRUMENTAL && !urls[mode]) {
      _warnNoTrack(true);
      this.close(true);
      return false;
    }

    // tempo_seconds é o instante de INÍCIO do slide (mesma convenção do
    // Media.open com os campos time do banco) — usar direto, sem acumular.
    const times: Record<string, number[]> = {
      [MusicActionEnum.AUDIO]: slideTimes(song.slides || []),
      [MusicActionEnum.INSTRUMENTAL]: slideTimes(song.slides || [], true),
    };
    const audioUrl = urls[mode] || null;
    _customPlayback = { song, urls, times };
    $appdata.set(KEYS.MODULES.MEDIA.DATA, {
      name: song.nome || "",
      custom: true,
      url_music: urls[MusicActionEnum.AUDIO] || "",
      url_instrumental_music: urls[MusicActionEnum.INSTRUMENTAL] || "",
    });

    _loadingId = null;
    const minimizeOnStart = $userdata.get(KEYS.OPTIONS.MINIMIZE_ON_START, false);

    this._launchProjection({
      slides: slidesArray,
      times: audioUrl ? times[mode] : [],
      title: song.nome || "",
      audioUrl,
      idCheck: null,
      retryFn: () => {},
      minimized: !!minimizeOnStart,
      mode: audioUrl ? mode : MusicActionEnum.NO_AUDIO,
      playbackId: playback_id,
    });
    return true;
  },

  /**
   * Só o áudio de uma música personalizada, sem slides — o "Tocar Áudio" e o
   * "Tocar Playback" do acervo.
   *
   * @returns `true` quando a faixa foi entregue ao player.
   */
  async openCustomAudio(
    song: CustomSongSource,
    mode: MusicActionEnum | string = MusicActionEnum.AUDIO
  ): Promise<boolean> {
    PlayerKeyboard.claim();
    const playback = mode === MusicActionEnum.INSTRUMENTAL;
    const token = playback ? song?.playback_token : song?.audio_token;
    const url = token ? await AudioLibrary.resolveAudio(token) : null;
    if (!url) {
      Telemetry.track("custom_music_open_failed", {
        name: song?.nome,
        mode,
        audio_only: true,
        reason: token ? "custom_audio_not_found" : playback ? "no_playback" : "no_audio",
      });
      _warnNoTrack(playback);
      return false;
    }
    this.stop();
    await this.openAudio({
      url,
      title: song?.nome,
      mediaType: "audio",
      mode: playback ? MusicActionEnum.INSTRUMENTAL : MusicActionEnum.AUDIO,
      fromCollection: true,
    });
    return true;
  },

  /**
   * Helper compartilhado entre `open` e `openCustomSong`: registra os slides,
   * transmite SLIDES_DATA, marca a mídia ativa e dispara o pipeline de áudio
   * (via _loadAudioSrc — lazy-load/erro/retry) e a abertura das projeções.
   */
  _launchProjection(opts: {
    slides: Slide[];
    times: number[];
    title: string;
    audioUrl: string | null;
    idCheck: string | number | null;
    retryFn: (id: string | number) => void;
    minimized: boolean;
    mode: string;
    playbackId?: string;
  }): void {
    const projectionContext: AudioTelemetryContext | null = opts.playbackId
      ? {
          playback_id: opts.playbackId,
          id_music: opts.idCheck,
          mode: opts.mode,
          source_type: opts.audioUrl ? _sourceType(opts.audioUrl) : "none",
          title: opts.title,
        }
      : null;
    if (opts.playbackId) {
      _setPlaybackContext(projectionContext);
    }
    _slides.setSlides(opts.slides, opts.times, opts.title, opts.playbackId);
    // A capa precisa existir antes de carregar áudio, inclusive quando o
    // decoder falha, o player fica pausado ou uma janela abre nesse intervalo.
    // O core é a fonte visual; o relógio só seleciona slides posteriores.
    if (opts.slides.length > 0) _slides.broadcastSlide();
    const presentationSession = _slides.presentationSnapshot()?.sessionId;

    $broadcast.send(BROADCAST_TYPE.SLIDES_DATA, {
      slides: opts.slides,
      title: opts.title,
      slide_index: 0,
      playback_id: opts.playbackId,
      presentation_session: presentationSession,
    });

    if (opts.minimized) {
      this.minimize();
    } else {
      this.maximize();
    }

    if (opts.audioUrl) {
      const volume = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME);
      _audio.setVolume(volume as number);
      _audio.getElement().currentTime = 0;
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, opts.audioUrl);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY, false);
      _slides.bindAudio(_audio);
      _loadAudioSrc(opts.audioUrl, opts.idCheck, opts.retryFn);
    } else {
      Telemetry.track("music_playback_skipped", _audioTelemetry({ reason: "no_audio_mode" }));
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, "");
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY, false);
      $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
      // A capa já foi publicada antes de iniciar os efeitos de mídia.
    }

    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.MODE, opts.mode);

    // Replica fmMusica + fmMusicaRetorno + fmMusicaOperador do Delphi:
    // ao iniciar uma música, abre as janelas auxiliares conforme
    // configurado em "Configurações → Slides de Músicas".
    _afterStageWindowCloses(_stageEpoch, openProjectionWindows).catch((e) => {
      console.warn("[Media] openProjectionWindows falhou:", e);
      const properties = projectionContext
        ? _telemetryFor(projectionContext, { operation: "music_projection_open" })
        : { operation: "music_projection_open" };
      Telemetry.captureException(e, properties);
      Telemetry.track("music_projection_failed", {
        ...(projectionContext || {}),
        reason: "window_open_failed",
      });
    });
  },

  stop(): void {
    _nextStageEpoch();
    _dropPendingDownload();
    _opening.value = null;
    if (_ytUnlisten) {
      _ytUnlisten();
      _ytUnlisten = null;
    }
    _audio.stop();
    this.clearVariables();
    _slides.reset();
    _publishInactiveMediaState();
  },

  /**
   * Para o áudio de arquivo SEM tocar no telão.
   *
   * É o "Parar" da Biblioteca: cala a faixa e fecha a janela do player, mas não
   * apaga o PDF/versículo que está projetado.
   */
  stopAudioFile(): void {
    if (!_arquivoDeAudio) return;
    _audio.stop();
    _encerrarAudioArquivo();
    // O áudio avulso acabou: o remoto precisa ver o player inativo agora, e
    // não só no próximo polling.
    _publishInactiveMediaState();
  },

  /** O editor assume as janelas de slides; um player de arquivo/vídeo anterior precisa sair. */
  stopForSlideEditor(): Promise<void> {
    const wasFileVideo = _isYouTube() || _keepVideoProjectionOnLoadError();
    this.stop();
    const released = _releaseFileVideoStage(_stageEpoch, wasFileVideo);
    $appdata.set(KEYS.MODULES.MEDIA.IS_PLAYING, false);
    return released;
  },

  /** Serialized stage-window ownership for the editor's start/stop controls. */
  openProjectionStage(): Promise<void> {
    return _afterStageWindowCloses(_stageEpoch, openProjectionWindows);
  },

  closeProjectionStage(): Promise<void> {
    const stageEpoch = _nextStageEpoch();
    return _queueStageWindows(stageEpoch, closeProjectionWindows);
  },

  /** Reserva a projeção FILE para imagem, PDF ou vídeo vindos da liturgia, acervo ou controle remoto. */
  async projectFile(
    payload: {
      url: string;
      type: "image" | "pdf" | "video";
      title?: string;
      [key: string]: unknown;
    },
    videoAudioUrl?: string,
    { stopExistingAudio = false }: { stopExistingAudio?: boolean } = {}
  ): Promise<boolean> {
    PlayerKeyboard.claim();
    if (
      !payload ||
      typeof payload.url !== "string" ||
      !payload.url ||
      !["image", "pdf", "video"].includes(payload.type)
    )
      return false;
    const projection = {
      ...payload,
      stage_epoch: nextFileProjectionEpoch(),
      playback_id:
        typeof payload.playback_id === "string" && payload.playback_id
          ? payload.playback_id
          : _newPlaybackId(),
    };
    const effectiveVideoAudioUrl =
      projection.type === "video" ? videoAudioUrl || projection.url : undefined;
    const stageEpoch = _nextStageEpoch();
    /* O motor lê o arquivo local direto, sem passar pelo protocolo: a
     * conferência de pacotes de áudio (e a espera dela) só faz sentido para
     * quem vai tocar pelo `<video>`. */
    let engineVideo = false;
    if (projection.type === "video") {
      engineVideo = await canLocalVideoEnginePlay(projection.url);
      if (stageEpoch !== _stageEpoch) return false;
    }
    /* Antes de qualquer janela ler o arquivo: a partir do registro, o protocolo
       só entrega áudio já conferido (ver AudioPacketScan). */
    const audioChecked =
      projection.type === "video"
        ? Promise.all([
            ...(engineVideo ? [] : [prepareLocalMediaAudio(projection.url)]),
            ...(effectiveVideoAudioUrl && effectiveVideoAudioUrl !== projection.url
              ? [prepareLocalMediaAudio(effectiveVideoAudioUrl)]
              : []),
          ])
        : null;
    _dropPendingDownload();
    _opening.value = null;
    const wasYouTube = _isYouTube();
    const editorOrYouTube =
      wasYouTube || $userdata.get<boolean>(KEYS.MODULES.SLIDE_EDITOR.PROJECTING, false) === true;
    if (_ytUnlisten) {
      _ytUnlisten();
      _ytUnlisten = null;
    }
    if (wasYouTube || stopExistingAudio || projection.type === "video") {
      _audio.stop();
      /* O áudio avulso morreu aqui (não antes de validar o payload). */
      _encerrarAudioArquivo();
      this.clearVariables();
      _publishInactiveMediaState();
    } else {
      // Liturgia, timer e HTTP historicamente mostram imagem/PDF sobre uma
      // música ainda audível. Retira só o slide musical do telão.
      _slides.reset();
    }
    if (editorOrYouTube) $broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE);

    await _queueStageWindows(stageEpoch, closeMusicProjectionWindows);
    if (stageEpoch !== _stageEpoch) return false;
    if (audioChecked) {
      await audioChecked;
      if (stageEpoch !== _stageEpoch) return false;
    }
    /* Vídeo local com arquivo no disco toca pelo mpv (tolerante a pacotes
     * corrompidos). As janelas recebem a textura compartilhada; o `<video>`
     * fica para fontes que o motor não abre. */
    let enginePayload: typeof projection & { engine?: boolean } = projection;
    if (engineVideo) {
      enginePayload = { ...projection, engine: true };
    }
    try {
      localStorage.setItem(KEYS.PROJECTION.LJ_FILE_PROJECTION, JSON.stringify(enginePayload));
      localStorage.removeItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION);
    } catch {
      /* cache de reabertura opcional */
    }
    try {
      await _afterStageWindowCloses(stageEpoch, _openTrackedFileWindows);
    } catch (error) {
      Telemetry.captureException(error, { operation: "file_projection_open" });
    }
    if (stageEpoch !== _stageEpoch) return false;
    $broadcast.send(BROADCAST_TYPE.FILE_PROJECTION, enginePayload);
    if (projection.type === "video" && effectiveVideoAudioUrl) {
      await this.openAudio(
        {
          url: effectiveVideoAudioUrl,
          title: projection.title || "",
          mediaType: "video",
          playbackId: projection.playback_id,
        },
        true
      );
    }
    return stageEpoch === _stageEpoch;
  },

  /**
   * @param keepPendingDownload  o fim natural da mídia não cancela o vídeo do YouTube que
   *   o operador pediu enquanto ela tocava; qualquer outro fechamento cancela.
   */
  close(
    force = false,
    keepPendingDownload = false,
    keepProjectionWindows = false,
    preserveStageEpoch = false
  ): void {
    // Só o fechamento efetivo encerra a playlist: o pedido sem `force` ainda espera o "Sim",
    // e trocas internas entre player embutido e arquivo (`preserveStageEpoch`) mantêm a fila.
    if (force && !preserveStageEpoch) _playlistOnClose?.();
    if (force && !preserveStageEpoch) {
      _nextStageEpoch();
      _opening.value = null;
      _closeFileWindowsAfterPendingOpen(_stageEpoch);
    }
    if (force && !keepPendingDownload) _dropPendingDownload();
    if (_isYouTube()) {
      if (!force) {
        const key = "modules.media.alerts.close";
        const self = this;
        $alert.yesno({ title: key, default_button: "yes" }, function (btn?: string) {
          if (btn == "yes") self.close(true);
        });
        return;
      }

      if (_ytUnlisten) {
        _ytUnlisten();
        _ytUnlisten = null;
      }

      try {
        localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
        localStorage.removeItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION);
      } catch {
        /* ignore */
      }

      this.clearVariables();
      _publishInactiveMediaState();
      $broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE);
      if (!keepProjectionWindows)
        _queueStageWindows(_stageEpoch, closeProjectionWindows).catch((e) => {
          console.warn("[Media] closeProjectionWindows falhou:", e);
        });
      return;
    }

    if (!force) {
      const self = this;
      const key = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY)
        ? "modules.media.alerts.close_audio"
        : "modules.media.alerts.close";
      $alert.yesno({ title: key, default_button: "yes" }, function (btn?: string) {
        if (btn == "yes") self.close(true);
      });
      return;
    }

    _audio.stop();
    /* `close()` também cala o áudio: o modo "arquivo de áudio" acabou aqui. */
    _encerrarAudioArquivo();
    this.clearVariables();
    _publishInactiveMediaState();

    // Reseta o estado de slides — sem isso o `useSlides.slides` retém o
    // último array, e qualquer janela/cliente que reabra fica vendo a
    // música anterior.
    _slides.reset();

    // O payload de arquivo é apenas o cache de reabertura enquanto a mídia
    // está ativa. Remover no fechamento explícito evita ressuscitar um vídeo
    // antigo caso todas as janelas de projeção já tenham sido fechadas.
    try {
      localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
      localStorage.removeItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION);
    } catch {
      /* ignore */
    }

    // Avisa janelas locais (Projection, ProjectionReturn) e clients
    // remotos (SSE) para limparem a tela. Sem este broadcast, OBS continua
    // mostrando a letra mesmo depois de fechar a música.
    $broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE);

    // Fecha janelas auxiliares (espelha o fmMusica.Close do Delphi).
    if (!keepProjectionWindows)
      _queueStageWindows(_stageEpoch, closeProjectionWindows).catch((e) => {
        console.warn("[Media] closeProjectionWindows falhou:", e);
      });
  },

  async openLyric(params?: LyricOpenParams | string | number | null): Promise<void> {
    if (params == null || params == undefined) {
      params = {
        id_music: $appdata.get(KEYS.MODULES.MEDIA.ID_MUSIC) as string | number,
        id_album: $appdata.get(KEYS.MODULES.MEDIA.ID_ALBUM) as string | number | null,
      };
    } else if (typeof params != "object") {
      params = { id_music: params };
    }
    _closeAlbumForPresentation();
    _playlistOnPlayback?.(params.id_music);
    Telemetry.track("music_lyrics_opened", {
      id_music: params.id_music,
      id_album: params.id_album,
    });

    const ok = await _lyric.open(params as LyricOpenParams);
    if (!ok) {
      this.closeLyric();
      return;
    }

    $appdata.set(KEYS.MODULES.LYRIC.SHOW, true);
    $appdata.set(KEYS.MODULES.MEDIA.IS_PLAYING, true);
  },

  closeLyric(): void {
    _lyric.close();
    $appdata.set(KEYS.MODULES.LYRIC.SHOW, false);
  },

  async openAlbum(id_album: string | number): Promise<void> {
    Telemetry.track("music_album_open_requested", { id_album });
    const { redirect } = await _album.open(id_album);
    if (redirect) $modules.open(redirect);
  },

  closeAlbum(): void {
    _album.close();
  },

  async openAudio(
    params: MediaOpenParams | string | number,
    preserveProjectionStage = false
  ): Promise<void> {
    PlayerKeyboard.claim();
    params = _openParams(params);
    _lastAudioParams = params;
    /** Vídeo local com som no mesmo arquivo: imagens e áudio pelo mpv. */
    let engineOwnsAudio = false;
    _closeAlbumForPresentation();
    const stageEpoch = preserveProjectionStage ? _stageEpoch : _nextStageEpoch();
    if (!preserveProjectionStage) {
      _dropPendingDownload();
      _opening.value = null;
    }
    if (params.mediaType !== "video") {
      /*
       * Áudio de arquivo (Biblioteca de Mídia) preserva o que já está no telão:
       * um versículo projetado continua na tela com fundo musical. A exceção é
       * vídeo — ele tem som próprio e sobreporia o áudio.
       */
      const preservar =
        params.preserveFileProjection === true && _tipoProjecaoEmCache() !== "video";
      if (!preservar) {
        await _releaseFileVideoStage(stageEpoch);
        if (stageEpoch !== _stageEpoch) return;
      }
    } else if (!preserveProjectionStage) {
      if ($userdata.get<boolean>(KEYS.MODULES.SLIDE_EDITOR.PROJECTING, false) === true)
        $broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE);
      await _queueStageWindows(stageEpoch, closeMusicProjectionWindows);
      if (stageEpoch !== _stageEpoch) return;
    }
    if (params.url) {
      const videoRequest = params.mediaType === "video";
      if (videoRequest) {
        try {
          engineOwnsAudio = await localVideoEngineOwnsAudio(
            params.videoUrl || params.url,
            params.url
          );
        } catch {
          engineOwnsAudio = false;
        }
        if (stageEpoch !== _stageEpoch) return;
      }
      /* O mpv lê o arquivo local direto; a conferência de pacotes de áudio é
       * do protocolo, usada só pelo caminho do `<video>`/elemento. */
      if (!engineOwnsAudio) {
        await Promise.all([
          prepareLocalMediaAudio(params.url),
          prepareLocalMediaAudio(params.videoUrl),
        ]);
        if (stageEpoch !== _stageEpoch) return;
      }
    }
    const playback_id = params.playbackId || _newPlaybackId();
    const audioMode = params.mode || "audio";
    const playbackContext: AudioTelemetryContext = {
      playback_id,
      id_music: params.id_music,
      ...(params.videoId ? { video_id: params.videoId } : {}),
      mode: audioMode,
      media_stage_epoch: stageEpoch,
      title: params.title,
    };
    Telemetry.track("music_audio_open_requested", {
      playback_id,
      id_music: params.id_music,
      mode: audioMode,
    });
    $dev.write("open audio", params);

    _audio.stop();
    this.clearVariables();
    _engineOwnsAudio = params.mediaType === "video" && engineOwnsAudio;
    // `id_music` é sempre acervo; `fromCollection` marca o áudio de uma
    // coletânea personalizada aberto sem slides. Arquivo avulso continua com
    // nome de arquivo.
    _acervoPlayback = params.id_music != null || params.fromCollection === true;
    _audio.setElementKind(params.mediaType === "video" && !_engineOwnsAudio ? "video" : "audio");
    _setPlaybackContext(playbackContext);
    // Sinal para módulos como Som de Fundo (auto-pausa).
    $appdata.set(KEYS.MODULES.MEDIA.IS_PLAYING, true);

    const mode = params.mode || "audio";

    // Modo URL direta (ex: arquivo de áudio da liturgia) — pula busca no banco
    if (params.url) {
      const isVideo = params.mediaType === "video";
      /* Áudio de arquivo tem fim de faixa próprio (não fecha o telão) e não
       * conta como música para o desempate das setas. */
      _arquivoDeAudio = !isVideo;
      console.info("[Media] arquivo direto solicitado:", {
        kind: isVideo ? "video" : "audio",
        source_type: _sourceType(params.url),
        extension: params.url.split("?")[0].split(".").pop()?.toLowerCase() || "",
        title: params.title || "",
      });
      _loadingId = null;
      $appdata.set(KEYS.MODULES.MEDIA.LOADING, true);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TITLE, params.title || "");
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.MODE, mode);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SLIDE_INDEX, 0);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAST_SLIDE, 1);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY, !isVideo);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, isVideo);

      const audioUrl = params.url;
      _setPlaybackContext({
        playback_id,
        id_music: null,
        mode: audioMode,
        source_type: _sourceType(audioUrl),
        media_stage_epoch: stageEpoch,
        title: params.title,
      });
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, audioUrl);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_SRC, params.videoUrl || "");
      if (isVideo) {
        _publishVideoProjectionIdentity(playback_id, params.videoUrl || audioUrl);
      }

      const volume = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME);
      _audio.setVolume(volume as number);
      _audio.getElement().currentTime = 0;

      if (_engineOwnsAudio) {
        /* Relógio e som são do mpv; o player do app só espelha o estado.
         * O spinner de carga é desta janela: o mpv já assumiu o arquivo (o
         * `<video>`/XHR não vai rodar para limpar o flag). */
        $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
        _audio.beginExternalClock();
        _self.pause(false);
        // Mesmo arquivo de novo (repetir item): recarrega do começo.
        restartLocalVideoPlayback();
      } else {
        _loadAudioSrc(audioUrl, null, () => {});
      }
      /* `minimized: false` pede o player À MOSTRA (Biblioteca). Sem a
       * preferência, mantém o comportamento antigo de miniaturizar. */
      if (params.minimized === false) this.maximize();
      else this.minimize();
      return;
    }

    const id_music = params.id_music;
    _loadingId = id_music ?? null;
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, true);

    let data: Music | null;
    try {
      data = await $database.get<Music>(`music_${id_music}`);
    } catch (error) {
      Telemetry.captureException(
        error,
        _telemetryFor(playbackContext, { operation: "music_audio_metadata_load" })
      );
      Telemetry.track(
        "music_audio_open_failed",
        _telemetryFor(playbackContext, { id_music, reason: "metadata_exception" })
      );
      if (_loadingId === id_music && _activePlayback?.playback_id === playback_id) this.close(true);
      return;
    }
    const isCurrentPlayback = _activePlayback?.playback_id === playback_id;
    if (data == null || _loadingId !== id_music || !isCurrentPlayback) {
      Telemetry.track(
        "music_audio_open_failed",
        _telemetryFor(playbackContext, {
          id_music,
          reason: data == null ? "not_found" : "superseded",
        })
      );
      if (data == null && _loadingId === id_music && isCurrentPlayback) this.close(true);
      return;
    }

    $appdata.set(KEYS.MODULES.MEDIA.DATA, data);
    $appdata.set(KEYS.MODULES.MEDIA.ID_MUSIC, id_music);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TITLE, data.name);
    // `openAudio` limpa o config no início (inclusive o subtítulo). Reaplica o
    // álbum do playback atual para uma reabertura/retry desta música não perder
    // o subtítulo que o Player mostra.
    this.setAlbumInfo($appdata.get(KEYS.MODULES.MEDIA.ID_ALBUM) as string | number | null);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.MODE, mode);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SLIDE_INDEX, 0);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAST_SLIDE, 1);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY, true);

    const volume = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME);
    _audio.setVolume(volume as number);
    _audio.getElement().currentTime = 0;

    const rawAudioPath = mode == "instrumental" ? data.url_instrumental_music : data.url_music;
    if (!rawAudioPath) {
      Telemetry.track(
        "music_playback_failed",
        _telemetryFor(playbackContext, { stage: "source_resolution", reason: "audio_path_missing" })
      );
      this.close(true);
      return;
    }
    let audioUrl: string;
    try {
      audioUrl = $path.file(rawAudioPath as string);
    } catch (error) {
      Telemetry.captureException(
        error,
        _telemetryFor(playbackContext, { operation: "music_audio_source_resolution" })
      );
      Telemetry.track(
        "music_playback_failed",
        _telemetryFor(playbackContext, { stage: "source_resolution", reason: "invalid_audio_path" })
      );
      this.close(true);
      return;
    }
    _setPlaybackContext({
      playback_id,
      id_music,
      mode,
      source_type: _sourceType(audioUrl),
      media_stage_epoch: stageEpoch,
      title: data.name,
    });
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, audioUrl);

    _loadAudioSrc(audioUrl, id_music, (id) => _self.openAudio(id));

    this.minimize();
  },

  /**
   * Abre um vídeo do YouTube. No desktop ele toca pelo app, sem anúncios, como um vídeo local
   * — projeção, retorno e operador incluídos —: do arquivo, se já está no disco, ou já, das
   * trilhas que o main vai baixando (sem esperar o fim do download, e entrando nele se já
   * estava em curso). O player embutido fica como reserva.
   *
   * @returns true quando há algo tocando; false quando o operador cancelou ou o
   *          vídeo não pode ser reproduzido (privado, removido, restrito).
   */
  async openYouTube(
    url: string,
    title: string,
    options: { preferStream?: boolean; subtitle?: string } = {}
  ): Promise<boolean> {
    PlayerKeyboard.claim();
    // Música usa o álbum; vídeo usa o canal/categoria. Sem contexto, limpa
    // para não herdar o subtítulo da mídia anterior.
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, options.subtitle || "");
    const id = OnlineVideo.videoIdFromUrl(url);
    // Dois cliques no mesmo vídeo enquanto ele abre partilham a tentativa em
    // curso; um segundo vídeo de fato revoga a primeira tentativa.
    const stageEpoch = _opening.value?.id === id ? _stageEpoch : _nextStageEpoch();
    if (_ytFallbackDiagnostics?.from_stage_epoch !== stageEpoch) _ytFallbackDiagnostics = null;
    const opening = { id, title };
    _opening.value = opening;
    try {
      // Um vídeo que o operador já baixou toca do arquivo mesmo com o download desligado: é de
      // graça e sem anúncio.
      const downloaded = !!id && (await OnlineVideo.isDownloaded(id));
      if (stageEpoch !== _stageEpoch) return false;
      if (id && downloaded) {
        const outcome = await _prepareDownloadedYouTube(id, title);
        if (outcome !== "embed") {
          // O caminho de arquivo passa por `openAudio`, que limpa o config;
          // reaplica o canal/categoria do pedido original.
          if (outcome === "playing") {
            $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, options.subtitle || "");
          }
          return outcome === "playing";
        }
      } else if (id && OnlineVideo.downloadEnabled()) {
        if (options.preferStream === true) {
          // Modo antigo, mantido para diagnóstico/teste: tenta tocar das trilhas
          // diretas antes de abrir o embed.
          const outcome = await _prepareStreamedYouTube(id, title);
          if (outcome !== "embed") {
            if (outcome === "playing") {
              $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, options.subtitle || "");
            }
            return outcome === "playing";
          }
          void useOnlineVideoDownloads().download(id, title, {
            keep: false,
            quiet: true,
            background: true,
          });
        } else {
          // Padrão: o clique abre o vídeo imediatamente pelo YouTube e o
          // arquivo local é preparado em segundo plano. Na próxima abertura,
          // `isDownloaded` acha o MP4 e toca sem anúncio.
          void useOnlineVideoDownloads().download(id, title, {
            keep: false,
            quiet: true,
            background: true,
          });
        }
      }
      if (stageEpoch !== _stageEpoch) return false;
      await this.openEmbeddedYouTube(url, title, stageEpoch);
      if (stageEpoch !== _stageEpoch) return false;
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, options.subtitle || "");
      return true;
    } finally {
      if (_opening.value === opening) _opening.value = null;
    }
  },

  /** O vídeo do YouTube que está sendo aberto, ou null. Reativo: a tela mostra "Abrindo…" enquanto for não nulo. */
  opening(): { id: string | null; title: string } | null {
    return _opening.value;
  },

  /** O operador desistiu antes de o vídeo tocar: some o aviso e o pedido pendente é cancelado. */
  cancelOpening(): void {
    _opening.value = null;
    this.close(true);
  },

  async openEmbeddedYouTube(
    url: string,
    title: string,
    expectedStageEpoch?: number
  ): Promise<void> {
    PlayerKeyboard.claim();
    const stageEpoch = expectedStageEpoch ?? _nextStageEpoch();
    if (stageEpoch !== _stageEpoch) return;
    const fallbackOrigin =
      expectedStageEpoch !== undefined && _ytFallbackDiagnostics?.from_stage_epoch === stageEpoch
        ? { ..._ytFallbackDiagnostics }
        : undefined;
    const projectionEpoch = nextFileProjectionEpoch();
    if (expectedStageEpoch === undefined) _dropPendingDownload();
    $dev.write("open youtube", { url, title });
    const playback_id = _newPlaybackId();
    const youtubeContext: AudioTelemetryContext = {
      playback_id,
      mode: "youtube",
      source_type: "youtube",
      video_id: OnlineVideo.videoIdFromUrl(url) || undefined,
      media_stage_epoch: stageEpoch,
      fallback_origin: fallbackOrigin,
      title,
    };
    Telemetry.track("music_youtube_requested", { playback_id, title });
    mediaDiagnosticLog("debug", "youtube embed requested", {
      ...youtubeContext,
      title: undefined,
      phase: "embed_requested",
      requested_source: mediaSourceDetails(url),
    });

    // Trocar de um vídeo embutido para outro fica na MESMA janela (mesma feature "file"):
    // `_initYoutube` já destrói o player antigo antes de criar o novo. Fechar e reabrir aqui
    // corriam — o Electron ainda estava destruindo a janela antiga quando o pedido de abrir a
    // mesma feature chegava, reaproveitava a quase-morta em vez de recriar, e travava preta.
    if (_isYouTube()) {
      _dropPendingDownload();
      if (_ytUnlisten) {
        _ytUnlisten();
        _ytUnlisten = null;
      }
    }

    _audio.stop();
    this.clearVariables();
    _setPlaybackContext(youtubeContext);

    $appdata.set(KEYS.MODULES.MEDIA.SHOW, true);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TITLE, title);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_YOUTUBE, true);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.YOUTUBE_URL, url);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.YOUTUBE_PLAYBACK_ID, playback_id);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.YOUTUBE_PROJECTED, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.MODE, "audio");
    $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);

    _audio.currentTime.value = 0;
    _audio.duration.value = 0;
    _audio.isPaused.value = false;
    _audio.progress.value = 0;
    _youtubePlaybackSample = { currentTime: 0, duration: 0, isPaused: false };

    this.minimize();

    try {
      localStorage.setItem(
        KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION,
        JSON.stringify({ url, type: "youtube", title, playback_id, stage_epoch: projectionEpoch })
      );
      // Sem isto, uma janela recriada depois (retorno, operador, ou a própria
      // projeção reaberta) lia o vídeo por arquivo anterior em vez deste —
      // `_readPendingProjection` sempre prioriza LJ_FILE_PROJECTION.
      localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
    } catch {
      /* ignore */
    }

    try {
      if (!(await _claimVideoWindows(stageEpoch))) return;
      // Com janela de projeção, o som e o relógio são dela; sem ela, o vídeo toca na principal.
      const projected = await isVideoProjectionOpen();
      if (stageEpoch !== _stageEpoch) return;
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.YOUTUBE_PROJECTED, projected);
      // Sem janela de projeção o vídeo só existe na janela do Mídia: ela abre para ele ser visto.
      if (!projected) this.maximize();
      Telemetry.track("music_youtube_projection_opened", _telemetryFor(youtubeContext));
    } catch (error) {
      Telemetry.captureException(
        error,
        _telemetryFor(youtubeContext, { operation: "youtube_projection_open" })
      );
      Telemetry.track(
        "music_playback_failed",
        _telemetryFor(youtubeContext, { stage: "youtube_projection", reason: "window_open_failed" })
      );
      return;
    }

    $broadcast.send(BROADCAST_TYPE.ONLINE_VIDEO_PROJECTION, {
      url,
      type: "youtube",
      title,
      playback_id,
      stage_epoch: projectionEpoch,
    });

    const stateDiagnostics = {
      received_messages: 0,
      mismatched_playback_messages: 0,
      invalid_sample_messages: 0,
    };
    _ytUnlisten = $broadcast.listen((msg) => {
      if (msg.type !== BROADCAST_TYPE.YOUTUBE_STATE) return;
      stateDiagnostics.received_messages = Math.min(stateDiagnostics.received_messages + 1, 10000);
      const p = msg.payload as Record<string, unknown>;
      if (!p) return;
      // Retorno e operador só acompanham: o relógio é da projeção ou, sem ela, da principal.
      if (p.role === "return" || p.role === "operator") return;
      if (p.playback_id !== playback_id) {
        stateDiagnostics.mismatched_playback_messages = Math.min(
          stateDiagnostics.mismatched_playback_messages + 1,
          10000
        );
        return;
      }
      if (
        typeof p.sampledAt !== "number" ||
        !Number.isSafeInteger(p.sampledAt) ||
        p.sampledAt < _ytLastSampledAt
      ) {
        stateDiagnostics.invalid_sample_messages = Math.min(
          stateDiagnostics.invalid_sample_messages + 1,
          10000
        );
        return;
      }
      _ytLastSampledAt = p.sampledAt;
      if (
        typeof p.currentTime === "number" &&
        Number.isFinite(p.currentTime) &&
        p.currentTime >= 0 &&
        typeof p.duration === "number" &&
        Number.isFinite(p.duration) &&
        p.duration >= 0 &&
        typeof p.isPaused === "boolean"
      ) {
        _youtubePlaybackSample = {
          currentTime: p.currentTime,
          duration: p.duration,
          isPaused: p.isPaused,
        };
      }
      _ytStateReceived = true;
      if (typeof p.state === "number") {
        if (p.state !== _ytLastState) {
          if (p.state === 1)
            Telemetry.track(
              "music_youtube_play_started",
              _telemetryFor(youtubeContext, { state: p.state })
            );
          if (p.state === 3)
            Telemetry.track(
              "music_youtube_buffering_started",
              _telemetryFor(youtubeContext, { state: p.state })
            );
          if (p.state === 0)
            Telemetry.track(
              "music_playback_ended",
              _telemetryFor(youtubeContext, { ended_reason: "youtube_ended" })
            );
          _ytLastState = p.state;
        }
        if (
          p.state === 0 &&
          p.playback_id === playback_id &&
          _isYouTube() &&
          _activePlayback?.playback_id === playback_id
        ) {
          if (_playlistOnEnd?.()) return;
          // A janela apenas reporta o fim; a Shell é a dona do lifecycle e
          // publica MEDIA_CLOSE uma única vez para todas as projeções.
          _self.close(true);
          return;
        }
      }
      _audio.currentTime.value =
        typeof p.currentTime === "number" ? p.currentTime : _audio.currentTime.value;
      _audio.duration.value = typeof p.duration === "number" ? p.duration : _audio.duration.value;
      _audio.isPaused.value = typeof p.isPaused === "boolean" ? p.isPaused : _audio.isPaused.value;
      _audio.progress.value =
        _audio.duration.value > 0 ? (_audio.currentTime.value / _audio.duration.value) * 100 : 0;

      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.CURRENT_TIME, _audio.currentTime.value);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.DURATION, _audio.duration.value);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, _audio.isPaused.value);
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.PROGRESS, _audio.progress.value);
      _startMediaStateTimer();
      _broadcastMediaState();
    });
    _ytWatchdog = setTimeout(() => {
      if (_isYouTube() && !_ytStateReceived) {
        mediaDiagnosticLog("warn", "youtube player state watchdog", {
          ...youtubeContext,
          title: undefined,
          phase: "state_wait",
          reason: "no_player_state",
          timeout_ms: 15000,
          last_state: _ytLastState,
          ...stateDiagnostics,
        });
        Telemetry.track(
          "music_playback_failed",
          _telemetryFor(youtubeContext, {
            stage: "youtube_projection",
            reason: "no_player_state",
            timeout_ms: 15000,
          })
        );
      }
      _ytWatchdog = null;
    }, 15000);
  },

  clearVariables(): void {
    ++_audioLoadEpoch;
    _engineOwnsAudio = false;
    const cancelMetadataWait = _cancelMusicMetadataWait;
    _cancelMusicMetadataWait = null;
    cancelMetadataWait?.();
    _switchingMode = false;
    _customPlayback = null;
    if (_ytWatchdog) clearTimeout(_ytWatchdog);
    _ytWatchdog = null;
    _ytLastState = null;
    _ytStateReceived = false;
    _youtubePlaybackSample = null;
    _ytLastSampledAt = 0;
    _loadingId = null;
    if (_audioXhr) {
      const currentRequest = _audioXhr;
      _audioXhr = null;
      try {
        currentRequest.abort();
      } catch {
        /* troca/fechamento já em andamento */
      }
    }
    _slides.reset();
    _audio.reset();
    _acervoPlayback = false;
    _setPlaybackContext(null);
    $appdata.set(KEYS.MODULES.MEDIA.DATA, {});
    $appdata.set(KEYS.MODULES.MEDIA.ID_MUSIC, null);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TITLE, "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SUBTITLE, "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.TRACK, 0);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IMAGE, "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_SRC, "");
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.LAZY, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.CURRENT_TIME, 0);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.DURATION, 0);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.PROGRESS, 0);
    // O espelho de `_slides.slideIndex` só grava quando o índice muda: uma
    // música que parte do slide 0 nunca o dispara, e o contador da janela de
    // Mídia mostrava NaN/N com o slide ativo sem marcação.
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.SLIDE_INDEX, 0);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VOLUME, 100);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_FADING, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO_ONLY, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, false);
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_YOUTUBE, false);
    // O snapshot inativo é publicado pelo chamador (close/stop/fim do áudio),
    // depois que SHOW/IS_PLAYING/MINIMIZED já estão false. Publicar aqui daria
    // um `active: true` com título/arquivo vazios.
    _stopMediaStateTimer();
  },

  minimize(): void {
    $appdata.set(KEYS.MODULES.MEDIA.SHOW, false);
    $appdata.set(KEYS.MODULES.MEDIA.MINIMIZED, true);
    _broadcastMediaState();
  },

  maximize(): void {
    $appdata.set(KEYS.MODULES.MEDIA.SHOW, true);
    $appdata.set(KEYS.MODULES.MEDIA.MINIMIZED, false);
    _broadcastMediaState();
  },

  isMinimized(): boolean {
    return $appdata.get(KEYS.MODULES.MEDIA.MINIMIZED, false) as boolean;
  },

  isLoading(): boolean {
    return $appdata.get(KEYS.MODULES.MEDIA.LOADING, false) as boolean;
  },

  config(): unknown {
    return $appdata.get(KEYS.MODULES.MEDIA.CONFIG.ROOT);
  },

  /** Estado do player para o controle remoto (`/api/media`). */
  snapshot(): MediaSnapshot {
    return _mediaSnapshot();
  },

  /**
   * A fila de músicas informa se há anterior/próximo. Fica fora do `useMedia`
   * para não criar import circular (a fila importa o Media).
   */
  registerPlaylistNavigation(navigation: MediaPlaylistNavigation | null): void {
    _playlistNavigation = navigation;
  },

  /**
   * Seek pedido pelo remoto. Clampa na duração e devolve `false` quando não há
   * mídia ativa ou o valor é inválido. Emite o estado na hora.
   */
  seekTo(seconds: number): boolean {
    if (!_mediaActive()) return false;
    const value = Number(seconds);
    if (!Number.isFinite(value) || value < 0) return false;
    const duration = Number(_audio.duration.value) || 0;
    const target = duration > 0 ? Math.min(value, duration) : value;
    this.goToTime(target);
    _broadcastMediaState();
    return true;
  },

  slides(): Slide[] {
    return _slides.slides.value;
  },

  slide(): Slide | null {
    return _slides.slide.value;
  },

  broadcastSlide(): void {
    _slides.broadcastSlide();
  },

  goToSlide(index: number): void {
    _slides.goToSlide(index);
  },

  goToTime(time: number): void {
    Telemetry.breadcrumb?.("media_seek_requested", {
      playback_id: _activePlayback?.playback_id,
      from_time: _audio.currentTime.value,
      requested_time: time,
      mode: _isYouTube() ? "youtube" : "media",
    });
    if (_isYouTube()) {
      $broadcast.send(BROADCAST_TYPE.YOUTUBE_CONTROL, {
        action: "seekTo",
        value: time,
        playback_id: _activePlayback?.playback_id,
      });
    } else if (_engineOwnsAudio) {
      LocalVideoEngine.command("seek", Math.max(0, time));
      // A barra acompanha o pedido antes do próximo tick do mpv.
      _audio.pushExternalClock(
        { currentTime: time, duration: _audio.duration.value, paused: _audio.isPaused.value },
        true
      );
      _broadcastVideoState(time);
    } else {
      _audio.seekTo(time);
      _broadcastVideoState(time);
    }
  },

  advanceTime(time = 10): void {
    Telemetry.breadcrumb?.("media_seek_requested", {
      playback_id: _activePlayback?.playback_id,
      from_time: _audio.currentTime.value,
      delta: time,
    });
    if (_isYouTube()) {
      const newTime = Math.max(0, _audio.currentTime.value + time);
      $broadcast.send(BROADCAST_TYPE.YOUTUBE_CONTROL, {
        action: "seekTo",
        value: newTime,
        playback_id: _activePlayback?.playback_id,
      });
    } else if (_engineOwnsAudio) {
      this.goToTime(Math.max(0, _audio.currentTime.value + time));
    } else if (
      _audio.duration.value > 0 &&
      Number.isFinite(_audio.duration.value) &&
      $appdata.get(KEYS.MODULES.MEDIA.CONFIG.AUDIO) != ""
    ) {
      _audio.advanceTime(time);
      _broadcastVideoState();
    }
  },

  play(): void {
    this.pause(false);
  },

  pause(bool = true, callback?: () => void): void {
    Telemetry.breadcrumb?.("media_playback_requested", {
      playback_id: _activePlayback?.playback_id,
      action: bool ? "pause" : "play",
      current_time: _audio.currentTime.value,
      was_paused: _audio.isPaused.value,
    });
    if (_isYouTube()) {
      if (bool) {
        $broadcast.send(BROADCAST_TYPE.YOUTUBE_CONTROL, {
          action: "pause",
          playback_id: _activePlayback?.playback_id,
        });
        $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
        _audio.isPaused.value = true;
      } else {
        $broadcast.send(BROADCAST_TYPE.YOUTUBE_CONTROL, {
          action: "play",
          playback_id: _activePlayback?.playback_id,
        });
        $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, false);
        _audio.isPaused.value = false;
      }
      _broadcastMediaState();
      if (bool) _stopMediaStateTimer();
      else _startMediaStateTimer();
      if (callback) callback();
      return;
    }

    if (_engineOwnsAudio) {
      /* Vídeo local pelo mpv: o elemento de mídia não tem fonte — play/pause
       * são do mpv, e o estado da UI muda no pedido (como no fade). */
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, bool);
      _audio.isPaused.value = bool;
      LocalVideoEngine.command(bool ? "pause" : "play");
      _broadcastVideoState();
      _broadcastMediaState();
      if (bool) _stopMediaStateTimer();
      else _startMediaStateTimer();
      if (callback) callback();
      return;
    }

    const fade_audio = $userdata.get(KEYS.MODULES.MEDIA.FADE_AUDIO, false);
    const isVideo = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE);

    // O estado muda no pedido, não quando o áudio responde: o próximo toque no
    // botão ou no espaço lê "pausado" já durante o fade e retoma, em vez de
    // pausar de novo e parecer que travou.
    if (bool) {
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
      if (fade_audio && !isVideo) {
        _audio.fadeOut(() => {
          _audio.pause(callback);
          $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_FADING, false);
        });
      } else {
        _audio.pause(callback);
      }
      _broadcastVideoState();
    } else {
      $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, false);
      const self = this;
      _audio.play(
        (e) => {
          $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, true);
          // O "tocar já" do YouTube tem um fallback próprio (volta ao embed e
          // inicia o download). Um 403 do CDN no meio da trilha não pode abrir
          // o modal de áudio: o operador acabaria fechando um erro que o app
          // já está resolvendo.
          const source = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.AUDIO);
          if (typeof source === "string" && OnlineVideo.isProgressiveUrl(source)) return;
          const id = $appdata.get(KEYS.MODULES.MEDIA.ID_MUSIC) as string | number | null;
          // Arquivos diretos da liturgia não têm id_music: sem reabrir o banco com null.
          _alertAudioFailure(e, id != null ? () => self.open(id) : undefined);
        },
        () => {
          $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_PAUSED, false);
          _broadcastVideoState();
        }
      );
      if (fade_audio && !isVideo) {
        _audio.fadeIn($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME) as number, () => {
          $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_FADING, false);
          if (callback) callback();
        });
        $appdata.set(KEYS.MODULES.MEDIA.CONFIG.IS_FADING, true);
      } else {
        _audio.setVolume($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME) as number);
        if (callback) callback();
      }
    }

    _broadcastMediaState();
    if (bool) _stopMediaStateTimer();
    else _startMediaStateTimer();
  },

  firstSlide(): void {
    _slides.goFirst();
  },
  prevSlide(): void {
    /* Lista de módulo manda: a Biblioteca tem a sua, e o deck não a conhece. */
    if (_navigationDelegate && !_isPlayingMusic()) {
      void _navigationDelegate.prev();
      return;
    }
    /* PDF no telão manda: a página é o documento, não o slide da música. */
    if (_pdfPageStep(-1)) return;
    _slides.goPrev();
  },
  /** Próximo item: fila ativa → próxima música; senão → próximo slide. */
  nextItem(): void {
    const nav = _playlistNavigation;
    if (nav?.isActive()) {
      nav.next();
      return;
    }
    this.nextSlide();
  },

  /** Item anterior: fila ativa → música anterior; senão → slide anterior. */
  previousItem(): void {
    const nav = _playlistNavigation;
    if (nav?.isActive()) {
      nav.previous();
      return;
    }
    this.prevSlide();
  },

  nextSlide(): void {
    if (_navigationDelegate && !_isPlayingMusic()) {
      void _navigationDelegate.next();
      return;
    }
    if (_pdfPageStep(1)) return;
    _slides.goNext();
  },
  lastSlide(): void {
    _slides.goLast();
  },

  setVolume(val: number): void {
    const now = Date.now();
    if (!_volumeChange || now - _volumeChange.at >= _VOLUME_BREADCRUMB_MERGE_MS) {
      _volumeChange = { from: _audio.volume.value, at: now };
    }
    _volumeChange.at = now;
    // Arrastar até o zero também silencia: desfazer volta ao volume de antes do arrasto, não a 1%.
    if (val <= 0 && _volumeChange.from > 0) _volumeBeforeMute = _volumeChange.from;
    _audio.setVolume(val);
    if (_engineOwnsAudio) LocalVideoEngine.command("volume", val);
    Telemetry.breadcrumb?.(
      "media_volume_changed",
      {
        playback_id: _activePlayback?.playback_id,
        from_volume: _volumeChange.from,
        requested_volume: val,
        volume: _audio.volume.value,
      },
      "action",
      { mergeWithinMs: _VOLUME_BREADCRUMB_MERGE_MS }
    );
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VOLUME, val);
    if (_isYouTube()) {
      $broadcast.send(BROADCAST_TYPE.YOUTUBE_CONTROL, {
        action: "setVolume",
        value: val,
        playback_id: _activePlayback?.playback_id,
      });
    }
  },

  toogleVolume(): void {
    const volume = Number($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME) ?? 0);
    if (volume > 0) {
      this.setVolume(0);
      _volumeBeforeMute = volume;
    } else {
      this.setVolume(_volumeBeforeMute);
    }
  },

  fullscreen(value = true): void {
    if (value && this.isMinimized()) this.maximize();
    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.FULLSCREEN, value);
  },

  setAlbumInfo(id_album: string | number | null, module = "media"): void {
    _album.setAlbumInfo(id_album, module);
  },

  /**
   * Registra quem responde às setas de avançar/retroceder.
   *
   * Só um por vez: quem registra por último é quem está no ar (é o que a
   * Biblioteca faz ao tocar um item, e desfaz ao parar). `null` devolve as
   * setas para o PDF e para o deck de música.
   */
  registerNavigationDelegate(delegate: NavigationDelegate | null): void {
    _navigationDelegate = delegate;
  },
  unregisterNavigationDelegate(): void {
    _navigationDelegate = null;
  },

  registerPlaylistEndHandler(handler: () => boolean): void {
    _playlistOnEnd = handler;
  },

  unregisterPlaylistEndHandler(): void {
    _playlistOnEnd = null;
  },

  registerPlaylistCloseHandler(handler: () => void): void {
    _playlistOnClose = handler;
  },

  unregisterPlaylistCloseHandler(): void {
    _playlistOnClose = null;
  },

  registerPlaylistPlaybackHandler(handler: (_idMusic: unknown, _videoId?: string) => void): void {
    _playlistOnPlayback = handler;
  },

  unregisterPlaylistPlaybackHandler(): void {
    _playlistOnPlayback = null;
  },
};

/**
 * Tira `engine` da projeção de arquivo no ar e reenvia o payload.
 *
 * As janelas voltam a montar o `<video>` — com a mensagem de "indisponível" se
 * ele também não conseguir decodificar. O `stage_epoch` sobe porque o portão da
 * projeção ignora um payload com a mesma época (só aceita a primeira carga), e
 * o `playback_id` é preservado para o vídeo e o retorno continuarem casados com
 * o player que está sendo reaberto.
 */
function _demoteFileProjectionEngine(source: string): void {
  if (!source) return;
  let payload: FileProjectionState | null = null;
  try {
    const raw = localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
    payload = raw ? (JSON.parse(raw) as FileProjectionState) : null;
  } catch {
    payload = null;
  }
  if (!payload || payload.engine !== true) return;
  if (payload.type !== "video" || payload.url !== source) return;
  const next: FileProjectionState = { ...payload, stage_epoch: nextFileProjectionEpoch() };
  delete next.engine;
  try {
    localStorage.setItem(KEYS.PROJECTION.LJ_FILE_PROJECTION, JSON.stringify(next));
  } catch {
    /* cache de reabertura opcional */
  }
  $broadcast.send(BROADCAST_TYPE.FILE_PROJECTION, next);
}

let _localVideoFallbackBound = false;

/**
 * Devolve o vídeo local ao `<video>` quando o mpv desiste do arquivo.
 *
 * A janela principal é a única que conduz o motor, então o aviso chega aqui e
 * não nas janelas de projeção: a projeção recebe o payload sem `engine` e o som
 * volta ao caminho do Chromium (a fonte já está marcada como falha, então
 * `localVideoEngineOwnsAudio` responde `false` e não há laço).
 */
function _bindLocalVideoFallback(): void {
  if (_localVideoFallbackBound) return;
  _localVideoFallbackBound = true;
  onLocalVideoEngineFailure((failure) => {
    Telemetry.breadcrumb?.("local_video_engine_failed", {
      reason: failure.reason,
      error: failure.error ? String(failure.error).slice(0, 200) : null,
    });
    _demoteFileProjectionEngine(failure.source);
    const params = _lastAudioParams;
    if (!params) return;
    const urls = [params.url, params.videoUrl].filter(Boolean) as string[];
    if (!urls.includes(failure.source)) return;
    void _self.openAudio({ ...params }, true).catch((error) => {
      console.warn("[useMedia] fallback do vídeo local falhou:", error);
    });
  });
}

_bindLocalVideoFallback();

export default _self;
