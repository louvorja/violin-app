import { ref, shallowRef, getCurrentScope, onScopeDispose, type Ref } from "vue";
import { detachMediaSource as _detachSource } from "@/helpers/Dom";
import Telemetry from "@/helpers/Telemetry";
import { mediaElementDetails, mediaDiagnosticMessage } from "@/helpers/MediaDiagnostics";
import {
  IDLE_CLOCK,
  clockPosition,
  nextPlaybackClock,
  type PlaybackClock,
} from "@/helpers/PlaybackClock";

type TimeCallback = (currentTime: number, duration: number) => void;
export type MediaElementKind = "audio" | "video";

export interface AudioTelemetryContext {
  playback_id: string;
  parent_playback_id?: string;
  id_music?: string | number | null;
  mode?: string;
  source_type?: string;
  video_id?: string;
  media_stage_epoch?: number;
  fallback_origin?: Record<string, unknown>;
  lazy?: boolean;
  title?: string;
  /** Source descriptor retained when an XHR source becomes an opaque blob URL. */
  original_source?: Record<string, unknown>;
}

export interface AudioPlayback {
  volume: Ref<number>;
  currentTime: Ref<number>;
  duration: Ref<number>;
  progress: Ref<number>;
  buffered: Ref<number>;
  isPaused: Ref<boolean>;
  isFading: Ref<boolean>;
  /** Relógio da reprodução; muda só quando ela pausa, volta, salta ou se desvia. */
  clock: Readonly<Ref<PlaybackClock>>;
  /** Relógio de uma mídia que toca fora deste elemento (o YouTube em outra janela). */
  setExternalClock: (sample: PlaybackClock) => void;
  getElement: () => HTMLMediaElement;
  /** Troca o elemento de mídia usado pelo player sem perder o estado reativo. */
  setElementKind: (kind: MediaElementKind) => HTMLMediaElement;
  setTelemetryContext: (context: AudioTelemetryContext | null) => void;
  setSrc: (src: string, lazy?: boolean, ownsSource?: boolean) => void;
  prepare: (
    src: string,
    lazy?: boolean,
    seekHint?: number,
    telemetryContext?: AudioTelemetryContext,
    ownsSource?: boolean
  ) => Promise<HTMLAudioElement>;
  release: (el: HTMLMediaElement) => void;
  takeOver: (
    next: HTMLMediaElement,
    startTime: (duration: number) => number,
    play: boolean,
    isCurrent?: () => boolean
  ) => Promise<void>;
  setDurationHint: (seconds: number) => void;
  play: (onError?: (e: unknown) => void, onStarted?: () => void) => void;
  pause: (callback?: () => void) => void;
  stop: (callback?: () => void) => void;
  setVolume: (val: number) => void;
  seekTo: (time: number) => void;
  advanceTime: (delta: number) => void;
  fadeIn: (maxVolume: number, callback?: () => void) => void;
  /** `onInterrupted`: outro comando cancelou o fade antes do fim; `callback` não virá. */
  fadeOut: (callback?: () => void, onInterrupted?: () => void) => void;
  onTimeUpdate: (cb: TimeCallback) => () => void;
  reset: () => void;
  cleanup: () => void;
}

let _shared: AudioPlayback | null = null;

function _create(): AudioPlayback {
  const volume = ref(100);
  const currentTime = ref(0);
  const duration = ref(0);
  const progress = ref(0);
  const buffered = ref(0);
  const isPaused = ref(true);
  const isFading = ref(false);
  const isLazy = ref(false);
  const clock = shallowRef<PlaybackClock>(IDLE_CLOCK);

  let _el: HTMLMediaElement | null = null;
  let _elementKind: MediaElementKind = "audio";
  let _clockTimer: ReturnType<typeof setInterval> | null = null;
  let _fadeTimer: ReturnType<typeof setInterval> | null = null;
  let _fadeInTarget: number | null = null;
  let _onFadeInterrupted: (() => void) | null = null;
  let _playbackSequence = 0;
  let _playRequestSequence = 0;
  let _pendingTakeOver: HTMLMediaElement | null = null;
  let _pendingTakeOverShouldPlay = false;
  let _playing = false;
  const _timeCallbacks: TimeCallback[] = [];
  let _telemetryContext: AudioTelemetryContext | null = null;
  const _elementTelemetryContext = new WeakMap<HTMLMediaElement, AudioTelemetryContext>();
  const _ownedSources = new WeakMap<HTMLMediaElement, string>();
  const _listening = new WeakSet<HTMLMediaElement>();
  let _bufferingSince = 0;
  let _lastProgressAt = 0;
  let _lastProgressTime = 0;
  let _watchdog: ReturnType<typeof setInterval> | null = null;
  let _listenedSeconds = 0;
  let _lastListenedTime = 0;
  let _lastListeningReportAt = 0;
  let _listeningStartedReported = false;
  let _listeningCompletedReported = false;
  let _bufferingTimer: ReturnType<typeof setTimeout> | null = null;
  let _bufferingPhase = "initial_load";
  let _clockStalled = false;
  const _mediaStates = new WeakMap<
    HTMLMediaElement,
    { key: string; started: boolean; phase: string; startedAt: number }
  >();
  const _sourceStartedAt = new WeakMap<HTMLMediaElement, number>();
  const LISTENING_REPORT_INTERVAL_MS = 30_000;
  // A UI e o transporte de projeção já publicam progresso a no máximo 10 Hz.
  // Amostrar o relógio do elemento a 60 Hz fazia Vue recalcular refs/watchers
  // seis vezes além do que qualquer consumidor consegue exibir, justamente no
  // renderer do operador durante a apresentação.
  const PLAYBACK_CLOCK_INTERVAL_MS = 100;
  // Tocando sem o tempo andar por mais que isso é travamento, mesmo sem `waiting`.
  // Também segura a barra no play() até o som sair de fato.
  const CLOCK_STALL_MS = 250;
  const CLOCK_EVENTS = ["play", "playing", "pause", "waiting", "seeking", "seeked", "ratechange", "ended"];
  const CLOCK_START_EVENTS = new Set(["play", "playing", "seeked"]);
  // Depois de um desses, o som volta em algumas dezenas de ms: conferir a cada
  // quadro solta a barra no instante certo, em vez de no próximo tique (100 ms).
  const CLOCK_START_WATCH_MS = 1000;
  let _clockSeenTime = Number.NaN;
  let _clockSeenAt = 0;
  let _clockStartFrame = 0;

  // Só a extensão: o suficiente para separar formato sem suporte de arquivo bloqueado.
  function _srcExtension(el: HTMLMediaElement): string | undefined {
    try {
      const name = new URL(el.currentSrc || el.src).pathname.split("/").pop() || "";
      const ext = name.includes(".") ? (name.split(".").pop() as string).toLowerCase() : "";
      return /^[a-z0-9]{1,5}$/.test(ext) ? ext : undefined;
    } catch {
      return undefined;
    }
  }

  function _mediaErrorName(code: number | undefined): string | undefined {
    return code === 1
      ? "MEDIA_ERR_ABORTED"
      : code === 2
        ? "MEDIA_ERR_NETWORK"
        : code === 3
          ? "MEDIA_ERR_DECODE"
          : code === 4
            ? "MEDIA_ERR_SRC_NOT_SUPPORTED"
            : undefined;
  }

  function _sourceKind(sourceType: string | undefined): string {
    if (sourceType === "youtube") return "youtube";
    if (sourceType === "cached" || sourceType === "cache") return "cached";
    if (sourceType === "remote" || sourceType === "network") return "remote";
    return "local";
  }

  function _telemetryProps(
    el: HTMLMediaElement,
    extra: Record<string, unknown> = {}
  ): Record<string, unknown> {
    const error = el.error;
    const context: Partial<AudioTelemetryContext> =
      _elementTelemetryContext.get(el) || _telemetryContext || {};
    const sourceType = typeof context.source_type === "string" ? context.source_type : undefined;
    const api = typeof window !== "undefined" ? window.louvorjaApi : undefined;
    return {
      ...context,
      current_time: Number.isFinite(el.currentTime) ? Number(el.currentTime.toFixed(3)) : 0,
      duration: Number.isFinite(el.duration) ? Number(el.duration.toFixed(3)) : 0,
      ready_state: el.readyState,
      network_state: el.networkState,
      media_error_code: error?.code,
      media_error_name: _mediaErrorName(error?.code),
      media_error_message: mediaDiagnosticMessage(error?.message),
      source_kind: _sourceKind(sourceType),
      is_desktop: !!api,
      platform: api?.platform || "web",
      buffered_seconds: (() => {
        try {
          if (!el.buffered.length) return 0;
          return Number(
            Math.max(0, el.buffered.end(el.buffered.length - 1) - el.currentTime).toFixed(3)
          );
        } catch {
          return 0;
        }
      })(),
      ...extra,
    };
  }

  function _reportListening(el: HTMLMediaElement, reason: string, force = false): void {
    if (!_telemetryContext) return;
    const current = Number.isFinite(el.currentTime) ? el.currentTime : _lastListenedTime;
    const delta = current - _lastListenedTime;
    // Saltos grandes normalmente são seek/troca de faixa, não tempo ouvido.
    if (delta > 0 && delta <= 5) _listenedSeconds += delta;
    _lastListenedTime = current;
    const now = Date.now();
    if (!force && now - _lastListeningReportAt < LISTENING_REPORT_INTERVAL_MS) return;
    const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    const completionRatio = duration > 0 ? Math.min(1, current / duration) : undefined;
    Telemetry.track(
      "music_listening_progress",
      _telemetryProps(el, {
        listened_seconds: Number(_listenedSeconds.toFixed(2)),
        completion_ratio: completionRatio,
        listening_reason: reason,
      })
    );
    Telemetry.histogram("louvorja.music.listened.seconds", _listenedSeconds, {
      mode: _telemetryContext.mode || "unknown",
    });
    if (
      !_listeningCompletedReported &&
      (reason === "ended" || (completionRatio !== undefined && completionRatio >= 0.9))
    ) {
      _listeningCompletedReported = true;
      Telemetry.track(
        "music_listening_completed",
        _telemetryProps(el, {
          listened_seconds: Number(_listenedSeconds.toFixed(2)),
          completion_ratio: completionRatio,
        })
      );
    }
    _lastListeningReportAt = now;
  }

  function _trackMediaEvent(el: HTMLMediaElement, eventName: string): void {
    if (!_elementTelemetryContext.has(el) && !_telemetryContext) return;
    const now = Date.now();
    const context = _elementTelemetryContext.get(el) || _telemetryContext;
    const key = `${context?.playback_id}:${context?.media_stage_epoch ?? 0}`;
    let state = _mediaStates.get(el);
    if (!state || state.key !== key) {
      state = { key, started: false, phase: "loading", startedAt: now };
      _mediaStates.set(el, state);
    }
    if (eventName === "waiting" || eventName === "stalled") {
      if (!_bufferingSince) {
        _bufferingSince = now;
        _bufferingPhase = el.seeking ? "seek" : state.started ? "playback" : "initial_load";
        const details = _telemetryProps(el, {
          trigger: eventName,
          buffering_phase: _bufferingPhase,
        });
        Telemetry.breadcrumb?.("music_buffering", details, "diagnostic");
        _bufferingTimer = setTimeout(() => {
          _bufferingTimer = null;
          if (
            !_bufferingSince ||
            (_elementTelemetryContext.get(el) || _telemetryContext)?.playback_id !==
              context?.playback_id
          )
            return;
          Telemetry.track("music_buffering_started", {
            ...details,
            buffering_ms: Date.now() - _bufferingSince,
          });
          Telemetry.log("warn", "music media buffering", details);
        }, 1000);
      }
      state.phase = "buffering";
      return;
    }
    if (eventName === "playing") {
      if (_bufferingTimer) clearTimeout(_bufferingTimer);
      _bufferingTimer = null;
      if (_bufferingSince) {
        const bufferingMs = now - _bufferingSince;
        Telemetry.histogram("louvorja.music.buffering.duration", bufferingMs, {
          phase: _bufferingPhase,
        });
        Telemetry.track(
          "music_buffering_recovered",
          _telemetryProps(el, {
            buffering_ms: bufferingMs,
            buffering_phase: _bufferingPhase,
          })
        );
        _bufferingSince = 0;
      }
      if (!state.started || state.phase !== "playing") {
        Telemetry.track(
          state.started ? "music_playback_resumed" : "music_play_started",
          _telemetryProps(el, { previous_state: state.phase })
        );
      }
      state.started = true;
      state.phase = "playing";
      if (!_listeningStartedReported) {
        _listeningStartedReported = true;
        _lastListenedTime = Number.isFinite(el.currentTime) ? el.currentTime : 0;
        _lastListeningReportAt = now;
        Telemetry.track(
          "music_listening_started",
          _telemetryProps(el, { listening_mode: "audio" })
        );
      }
      return;
    }
    if (
      eventName === "loadedmetadata" ||
      eventName === "canplay" ||
      eventName === "canplaythrough"
    ) {
      const readyStartedAt = _sourceStartedAt.get(el) ?? state.startedAt;
      Telemetry.track(
        "music_media_ready",
        _telemetryProps(el, {
          readiness: eventName,
          elapsed_ms: Math.max(0, now - readyStartedAt),
        })
      );
      return;
    }
    if (eventName === "error") {
      state.phase = "failed";
      const reason =
        el.error?.code === 1
          ? "aborted"
          : el.error?.code === 2
            ? "network"
            : el.error?.code === 3
              ? "decode"
              : el.error?.code === 4
                ? "source_not_supported"
                : "unknown";
      const failure = {
        ...mediaElementDetails(el),
        stage: "media_element",
        reason,
        error_name: _mediaErrorName(el.error?.code),
        file_ext: _srcExtension(el),
      };
      Telemetry.track("music_playback_failed", _telemetryProps(el, failure));
      Telemetry.log("error", "music media error", _telemetryProps(el, failure));
      return;
    }
    if (eventName === "ended") {
      state.phase = "ended";
      _reportListening(el, "ended", true);
      Telemetry.track("music_playback_ended", _telemetryProps(el, { ended_reason: "media_ended" }));
      return;
    }
    if (eventName === "pause") {
      state.phase = "paused";
      _reportListening(el, "paused", true);
      Telemetry.track("music_playback_paused", _telemetryProps(el, { stage: "media_element" }));
      return;
    }
    if (eventName === "abort") {
      state.phase = "aborted";
      _reportListening(el, "aborted", true);
      Telemetry.track("music_playback_aborted", _telemetryProps(el, { stage: "media_element" }));
    }
  }

  function _onMediaEvent(event: Event): void {
    const el = event.currentTarget as HTMLMediaElement | null;
    if (!el) return;
    _trackMediaEvent(el, event.type);
  }

  function _startWatchdog(): void {
    if (_watchdog) return;
    _lastProgressAt = Date.now();
    _lastProgressTime = currentTime.value;
    _watchdog = setInterval(() => {
      const el = _el;
      if (!el || !_playing || el.paused) return;
      const now = Date.now();
      const current = Number.isFinite(el.currentTime) ? el.currentTime : 0;
      if (current !== _lastProgressTime) {
        if (_clockStalled) {
          _clockStalled = false;
          Telemetry.track("music_playback_progress_recovered", _telemetryProps(el));
        }
        _lastProgressTime = current;
        _lastProgressAt = now;
        return;
      }
      if (now - _lastProgressAt >= 5000 && _telemetryContext) {
        _clockStalled = true;
        Telemetry.track(
          "music_playback_stalled",
          _telemetryProps(el, {
            stage: "clock",
            reason: "time_not_advancing",
            stalled_ms: now - _lastProgressAt,
          })
        );
        _lastProgressAt = now;
      }
    }, 2000);
  }

  function _stopWatchdog(): void {
    if (_watchdog) clearInterval(_watchdog);
    _watchdog = null;
    _bufferingSince = 0;
    if (_bufferingTimer) clearTimeout(_bufferingTimer);
    _bufferingTimer = null;
    _clockStalled = false;
  }

  function _publishClock(sample: PlaybackClock): void {
    const next = nextPlaybackClock(clock.value, sample);
    if (next !== clock.value) clock.value = next;
  }

  /** Só anda o que o relógio do elemento confirma andando. */
  function _syncClock(): void {
    const el = _el;
    if (!el) return;
    const now = Date.now();
    const position = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    if (position !== _clockSeenTime) {
      _clockSeenTime = position;
      _clockSeenAt = now;
    }
    // Chegar ao alvo de uma busca não é andar: o som só retoma um pouco depois,
    // e a barra que saísse já teria de voltar.
    if (el.seeking) _clockSeenAt = 0;
    const rate = Number.isFinite(el.playbackRate) && el.playbackRate > 0 ? el.playbackRate : 1;
    const playing =
      !el.paused &&
      !el.ended &&
      !el.seeking &&
      el.readyState >= 3 &&
      now - _clockSeenAt < CLOCK_STALL_MS;
    _publishClock({ sampledAt: now, position, playing, rate });
  }

  function _stopClockStartWatch(): void {
    if (_clockStartFrame) cancelAnimationFrame(_clockStartFrame);
    _clockStartFrame = 0;
  }

  function _watchClockStart(): void {
    if (_clockStartFrame || typeof requestAnimationFrame !== "function") return;
    const until = Date.now() + CLOCK_START_WATCH_MS;
    const step = (): void => {
      _clockStartFrame = 0;
      _syncClock();
      const el = _el;
      if (el && !el.paused && !clock.value.playing && Date.now() < until) {
        _clockStartFrame = requestAnimationFrame(step);
      }
    };
    _clockStartFrame = requestAnimationFrame(step);
  }

  function _onClockEvent(event: Event): void {
    _syncClock();
    if (CLOCK_START_EVENTS.has(event.type)) _watchClockStart();
  }

  function _syncTime(): void {
    if (!_el) return;
    const ct = isNaN(_el.currentTime) || !isFinite(_el.currentTime) ? 0 : _el.currentTime;
    const rawD = _el.duration;
    const d = isNaN(rawD) || !isFinite(rawD) || rawD < 0 ? duration.value : rawD;
    currentTime.value = ct;
    duration.value = d;
    progress.value = d <= 0 ? 0 : (ct / d) * 100;
    if (!isLazy.value) {
      buffered.value = 100;
    } else {
      const b = _el.buffered;
      buffered.value = b.length > 0 ? (b.end(0) / _el.duration) * 100 : 0;
    }
    for (const cb of _timeCallbacks) cb(ct, d);
    _syncClock();
    if (ct !== _lastProgressTime) {
      if (_clockStalled) {
        _clockStalled = false;
        Telemetry.track("music_playback_progress_recovered", _telemetryProps(_el));
      }
      _lastProgressTime = ct;
      _lastProgressAt = Date.now();
    }
  }

  function _startClock(): void {
    if (_clockTimer) return;
    const tick = () => {
      if (!_playing) return;
      _syncTime();
      if (_el && _playing) _reportListening(_el, "heartbeat");
    };
    tick();
    _clockTimer = setInterval(tick, PLAYBACK_CLOCK_INTERVAL_MS);
  }

  function _stopClock(): void {
    if (_clockTimer) {
      clearInterval(_clockTimer);
      _clockTimer = null;
    }
    _playing = false;
    _stopWatchdog();
  }

  /**
   * Onde a faixa pode ser posicionada sem encostar no fim. Encostar dispara
   * `ended`, e o fim de faixa encerra a música — nenhuma navegação de slide
   * deve conseguir isso, ainda mais porque a duração conhecida pode ser só o
   * pedaço já baixado.
   */
  const _MARGEM_DO_FIM = 0.25;

  function _posicaoSegura(time: number, duracao: number): number {
    if (!Number.isFinite(duracao) || duracao <= 0) return Math.max(0, time);
    return Math.max(0, Math.min(time, Math.max(0, duracao - _MARGEM_DO_FIM)));
  }

  function _listen(el: HTMLMediaElement): void {
    if (_listening.has(el)) return;
    el.addEventListener("timeupdate", _syncTime);
    el.addEventListener("progress", _syncTime);
    el.addEventListener("loadedmetadata", _syncTime);
    for (const eventName of CLOCK_EVENTS) el.addEventListener(eventName, _onClockEvent);
    for (const eventName of [
      "loadstart",
      "loadedmetadata",
      "canplay",
      "canplaythrough",
      "playing",
      "waiting",
      "stalled",
      "suspend",
      "durationchange",
      "pause",
      "ended",
      "error",
      "abort",
    ]) {
      el.addEventListener(eventName, _onMediaEvent);
    }
    _listening.add(el);
  }

  function _unlisten(el: HTMLMediaElement): void {
    _mediaStates.delete(el);
    _sourceStartedAt.delete(el);
    if (!_listening.has(el)) return;
    el.removeEventListener("timeupdate", _syncTime);
    el.removeEventListener("progress", _syncTime);
    el.removeEventListener("loadedmetadata", _syncTime);
    for (const eventName of CLOCK_EVENTS) el.removeEventListener(eventName, _onClockEvent);
    for (const eventName of [
      "loadstart",
      "loadedmetadata",
      "canplay",
      "canplaythrough",
      "playing",
      "waiting",
      "stalled",
      "suspend",
      "durationchange",
      "pause",
      "ended",
      "error",
      "abort",
    ]) {
      el.removeEventListener(eventName, _onMediaEvent);
    }
    _listening.delete(el);
  }

  function getElement(): HTMLMediaElement {
    if (!_el) {
      _el = document.getElementById("__audio") as HTMLAudioElement | null;
      if (_el && _el.tagName.toLowerCase() !== _elementKind) {
        _el.remove();
        _el = null;
      }
      if (!_el) {
        _el = document.createElement(_elementKind);
        _el.id = "__audio";
        _el.preload = "auto";
        _el.setAttribute("aria-hidden", "true");
        _el.style.display = "none";
        document.body.appendChild(_el);
      }
    }
    // O elemento é a fonte de áudio/relógio do player; nunca deve aparecer
    // como um retângulo preto na janela principal quando o tipo for vídeo.
    _el.setAttribute("aria-hidden", "true");
    _el.style.display = "none";
    _listen(_el);
    _el.autoplay = true;
    return _el;
  }

  function setElementKind(kind: MediaElementKind): HTMLMediaElement {
    if (kind !== "audio" && kind !== "video") kind = "audio";
    if (_elementKind === kind && _el) return getElement();
    _invalidatePlayback();
    if (_el) {
      _stopClock();
      _unlisten(_el);
      _descartar(_el);
      _el = null;
    }
    _elementKind = kind;
    return getElement();
  }

  /**
   * Carrega uma faixa num elemento à parte, sem tocar em quem está no ar.
   * Resolve quando ela já dá para tocar — é o que permite trocar de faixa sem
   * o buraco de silêncio da decodificação.
   */
  function prepare(
    src: string,
    lazy = false,
    seekHint = 0,
    telemetryContext?: AudioTelemetryContext,
    ownsSource = false
  ): Promise<HTMLAudioElement> {
    return new Promise((resolve, reject) => {
      const el = document.createElement("audio");
      const context = telemetryContext || _telemetryContext;
      if (context) _elementTelemetryContext.set(el, context);
      el.preload = "auto";
      el.autoplay = false;
      el.volume = volume.value / 100;
      el.dataset.lazy = lazy ? "1" : "";
      if (ownsSource && src.startsWith("blob:")) _ownedSources.set(el, src);
      _sourceStartedAt.set(el, Date.now());
      el.src = src;
      for (const eventName of [
        "loadstart",
        "loadedmetadata",
        "canplay",
        "canplaythrough",
        "playing",
        "waiting",
        "stalled",
        "suspend",
        "durationchange",
        "pause",
        "ended",
        "error",
        "abort",
      ]) {
        el.addEventListener(eventName, _onMediaEvent);
      }

      // Faixa que vem por streaming bufferiza a partir do zero; sem levá-la já
      // para perto do ponto de entrada, o salto na hora da troca vira espera
      // de rede — justo o silêncio que se quer evitar.
      const posicionar = (): void => {
        const d = el.duration;
        if (seekHint > 0 && Number.isFinite(d) && d > 0) {
          el.currentTime = _posicaoSegura(seekHint, d);
        }
      };

      let encerrado = false;
      const encerrar = (): void => {
        encerrado = true;
        clearTimeout(prazo);
        el.removeEventListener("loadedmetadata", posicionar);
        el.removeEventListener("canplay", pronto);
        el.removeEventListener("error", falhou);
        for (const eventName of [
          "loadstart",
          "loadedmetadata",
          "canplay",
          "canplaythrough",
          "playing",
          "waiting",
          "stalled",
          "suspend",
          "durationchange",
          "pause",
          "ended",
          "error",
          "abort",
        ]) {
          el.removeEventListener(eventName, _onMediaEvent);
        }
      };
      const pronto = (): void => {
        if (encerrado) return;
        encerrar();
        resolve(el);
      };
      const falhou = (): void => {
        if (encerrado) return;
        // load(), chamado ao soltar a fonte, limpa el.error. Guarde apenas os
        // valores do erro nativo antes do descarte, sem reter o elemento/MediaError.
        const nativeError = el.error;
        const error = nativeError
          ? Object.freeze({
              code: nativeError.code,
              name: _mediaErrorName(nativeError.code),
              message: mediaDiagnosticMessage(nativeError.message),
            })
          : undefined;
        const failure = new Error(
          "prepare: falha ao carregar áudio",
          error ? { cause: error } : undefined
        );
        failure.name =
          error?.code === 3
            ? "DecodeError"
            : error?.code === 4
              ? "NotSupportedError"
              : "MediaLoadError";
        encerrar();
        _descartar(el);
        reject(failure);
      };
      // Rede ruim não pode deixar a troca pendurada — quem chamou decide o que
      // fazer com um elemento que ainda vai engasgar.
      const prazo = setTimeout(() => {
        if (encerrado) return;
        encerrar();
        _descartar(el);
        const failure = new Error("prepare: timeout aguardando canplay");
        failure.name = "TimeoutError";
        reject(failure);
      }, 10000);

      el.addEventListener("loadedmetadata", posicionar);
      el.addEventListener("canplay", pronto);
      el.addEventListener("error", falhou);
      el.load();
    });
  }

  function _releaseOwnedSource(el: HTMLMediaElement): void {
    const src = _ownedSources.get(el);
    _ownedSources.delete(el);
    if (src) {
      try {
        URL.revokeObjectURL(src);
      } catch (_) {
        /* ignore */
      }
    }
  }

  function _descartar(el: HTMLMediaElement): void {
    el.pause();
    _releaseOwnedSource(el);
    _detachSource(el);
    el.remove();
  }

  function _cancelFade(): void {
    if (_fadeTimer) clearInterval(_fadeTimer);
    _fadeTimer = null;
    _fadeInTarget = null;
    isFading.value = false;
    const interrupted = _onFadeInterrupted;
    _onFadeInterrupted = null;
    interrupted?.();
  }

  /** Pending playback/fade callbacks belong to the source that requested them. */
  function _invalidatePlayback(): void {
    ++_playbackSequence;
    ++_playRequestSequence;
    _cancelFade();
    if (_pendingTakeOver) {
      const pending = _pendingTakeOver;
      _pendingTakeOver = null;
      _descartar(pending);
    }
  }

  /**
   * Promove ao ar a faixa preparada, posicionada em `startTime`. Quando ela
   * entra tocando, a anterior só sai depois que a nova começou de fato — sem
   * isso sobra um silêncio entre uma e outra.
   */
  function takeOver(
    next: HTMLMediaElement,
    startTime: (duration: number) => number,
    play: boolean,
    isCurrent: () => boolean = () => true
  ): Promise<void> {
    _invalidatePlayback();
    const sequence = _playbackSequence;
    _pendingTakeOver = next;
    _pendingTakeOverShouldPlay = play;
    const d = isNaN(next.duration) || !isFinite(next.duration) ? 0 : next.duration;
    const alvo = startTime(d);
    if (Number.isFinite(alvo) && alvo > 0) {
      next.currentTime = _posicaoSegura(alvo, d);
    }
    next.volume = volume.value / 100;

    const promover = (): void => {
      if (sequence !== _playbackSequence || !isCurrent()) {
        if (_pendingTakeOver === next) {
          _pendingTakeOver = null;
          _descartar(next);
        }
        throw new DOMException("A reprodução foi substituída.", "AbortError");
      }
      _pendingTakeOver = null;
      const anterior = _el;
      if (anterior && anterior !== next) {
        _unlisten(anterior);
        _descartar(anterior);
      }
      next.id = "__audio";
      next.autoplay = true;
      if (!next.isConnected) document.body.appendChild(next);
      _el = next;
      if (!_elementTelemetryContext.has(next) && _telemetryContext) {
        _elementTelemetryContext.set(next, _telemetryContext);
      }
      isLazy.value = next.dataset.lazy === "1";
      _listen(next);
      _syncTime();
    };

    if (!play) {
      _stopClock();
      promover();
      next.pause();
      isPaused.value = true;
      _syncClock();
      return Promise.resolve();
    }

    const tocando = (): void => {
      promover();
      // A pausa pedida enquanto o navegador aguardava play() vale também
      // para a faixa preparada, sem reabrir a música nem perder a posição.
      if (!_pendingTakeOverShouldPlay) next.pause();
      _playing = !next.paused;
      isPaused.value = next.paused;
      if (_playing) {
        _startClock();
        _startWatchdog();
      } else _stopClock();
      _syncClock();
      if (_playing) _watchClockStart();
    };
    let p: Promise<void> | undefined;
    try {
      p = next.play();
    } catch (error) {
      _pendingTakeOver = null;
      _descartar(next);
      return Promise.reject(error);
    }
    if (!p) {
      tocando();
      return Promise.resolve();
    }
    return p.then(tocando, (error) => {
      if (_pendingTakeOver === next) {
        _pendingTakeOver = null;
        _descartar(next);
      }
      throw error;
    });
  }

  function setSrc(src: string, lazy = false, ownsSource = false): void {
    _invalidatePlayback();
    const el = getElement();
    // Só as cópias criadas pelo player pertencem a ele. URLs da AudioLibrary
    // continuam no cache dela e precisam sobreviver à troca cantado/playback.
    _releaseOwnedSource(el);
    if (ownsSource && src.startsWith("blob:")) _ownedSources.set(el, src);
    isLazy.value = lazy;
    _sourceStartedAt.set(el, Date.now());
    el.src = src;
    el.load();
  }

  function setDurationHint(seconds: number): void {
    if (!duration.value) duration.value = seconds;
  }

  function play(onError?: (e: unknown) => void, onStarted?: () => void): void {
    _cancelFade();
    _pendingTakeOverShouldPlay = true;
    const sequence = _playbackSequence;
    const requestSequence = ++_playRequestSequence;
    const el = getElement();
    // Sem fonte anexada o play() rejeita com NotSupportedError e vira um
    // alerta de "erro ao carregar áudio" — mas aqui o áudio só ainda não
    // chegou: o onload do XHR chama play() de novo assim que o blob existir.
    if (!el.getAttribute("src")) {
      if (_telemetryContext || _elementTelemetryContext.has(el)) {
        Telemetry.track(
          "music_play_deferred",
          _telemetryProps(el, { stage: "play_request", reason: "source_not_ready" })
        );
      }
      return;
    }
    const requestSource = el.getAttribute("src");
    const requestContext = { ...(_elementTelemetryContext.get(el) || _telemetryContext || {}) };
    const playPromise = el.play();
    if (playPromise) {
      playPromise
        .then(() => {
          if (sequence !== _playbackSequence || requestSequence !== _playRequestSequence ||
            _el !== el || el.paused) return;
          _playing = true;
          isPaused.value = false;
          _startClock();
          _startWatchdog();
          onStarted?.();
        })
        .catch((e) => {
          // Interromper um play() pendente — com pause(), com load() ao trocar
          // de faixa, ou soltando a fonte — rejeita a promise com AbortError.
          // É o desfecho esperado dessas ações, não uma falha de carregamento:
          // reportar viraria um alerta de erro a cada troca rápida de música.
          if ((e as { name?: string } | null)?.name === "AbortError") return;
          const stale =
            sequence !== _playbackSequence ||
            requestSequence !== _playRequestSequence ||
            requestSource !== el.getAttribute("src") ||
            requestContext.playback_id !==
              (_elementTelemetryContext.get(el) || _telemetryContext)?.playback_id;
          const diagnostics = {
            ...(stale
              ? { ...requestContext, snapshot_omitted: "source_replaced" }
              : _telemetryProps(el, mediaElementDetails(el))),
            stale_context: stale,
            stage: "play_promise",
            reason: (e as { name?: string } | null)?.name || "unknown",
            message: mediaDiagnosticMessage((e as { message?: string } | null)?.message),
          };
          Telemetry.track("music_playback_failed", diagnostics);
          Telemetry.log("error", "music play promise rejected", diagnostics);
          if (!stale && onError) onError(e);
        });
    } else if (!el.paused) {
      _playing = true;
      isPaused.value = false;
      _startClock();
      _startWatchdog();
      onStarted?.();
    }
  }

  function pause(callback?: () => void): void {
    _cancelFade();
    ++_playRequestSequence;
    _pendingTakeOverShouldPlay = false;
    _stopClock();
    isPaused.value = true;
    const el = getElement();
    el.pause();
    _syncClock();
    if (callback) callback();
  }

  function stop(callback?: () => void): void {
    _invalidatePlayback();
    _stopClock();
    if (_el) {
      _el.onerror = null;
      _el.pause();
      _releaseOwnedSource(_el);
      _detachSource(_el);
    }
    isPaused.value = true;
    const stoppedAt = Date.now();
    _publishClock({
      ...clock.value,
      position: clockPosition(clock.value, stoppedAt),
      sampledAt: stoppedAt,
      playing: false,
    });
    if (callback) callback();
  }

  function setVolume(val: number): void {
    volume.value = val;
    if (_el) _el.volume = val / 100;
    if (_pendingTakeOver) _pendingTakeOver.volume = val / 100;
    // A retomada não pode restaurar o volume anterior depois de silenciar ou
    // ajustar o controle. O fade de pausa continua até parar, como solicitado.
    if (_fadeInTarget !== null) _fadeInTarget = val / 100;
  }

  function seekTo(time: number): void {
    const el = getElement();
    if (!Number.isFinite(time) || time < 0) return;
    const d = isNaN(el.duration) || !isFinite(el.duration) ? duration.value : el.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    const target = _posicaoSegura(time, d);
    el.currentTime = target;
    // `el.currentTime` já aponta para o alvo, mas o ref só acompanha no próximo
    // `timeupdate`/tick do relógio (~100 ms).
    currentTime.value = target;
    progress.value = d <= 0 ? 0 : (target / d) * 100;
    _syncClock();
  }

  function advanceTime(delta: number): void {
    if (!Number.isFinite(delta)) return;
    seekTo(Math.max(0, currentTime.value + delta));
  }

  // Fade rápido para UX: ~200ms total. Antes era ~1200ms (0.05 a cada 60ms),
  // perceptivelmente lento ao trocar/fechar/pausar música. Agora 0.1 a cada
  // 20ms = 10 ticks ≈ 200ms — suave o suficiente pra não cortar abruptamente
  // o áudio, rápido o suficiente pra não atrasar o usuário.
  const _FADE_STEP = 0.1;
  const _FADE_INTERVAL_MS = 20;

  function fadeIn(maxVolume: number, callback?: () => void): void {
    _cancelFade();
    isFading.value = true;
    _fadeInTarget = maxVolume / 100;
    const el = getElement();
    _fadeTimer = setInterval(() => {
      const target = _fadeInTarget ?? el.volume;
      if (el.volume < target) {
        el.volume = Math.min(el.volume + _FADE_STEP, target);
      } else {
        _cancelFade();
        if (callback) callback();
      }
    }, _FADE_INTERVAL_MS);
  }

  function fadeOut(callback?: () => void, onInterrupted?: () => void): void {
    _cancelFade();
    const el = getElement();
    if (el.paused) {
      if (callback) callback();
      return;
    }
    isFading.value = true;
    _onFadeInterrupted = onInterrupted ?? null;
    _fadeTimer = setInterval(() => {
      if (el.volume > 0) {
        el.volume = Math.max(el.volume - _FADE_STEP, 0);
      } else {
        _onFadeInterrupted = null;
        _cancelFade();
        if (callback) callback();
      }
    }, _FADE_INTERVAL_MS);
  }

  function onTimeUpdate(cb: TimeCallback): () => void {
    _timeCallbacks.push(cb);
    return () => {
      const i = _timeCallbacks.indexOf(cb);
      if (i >= 0) _timeCallbacks.splice(i, 1);
    };
  }

  function reset(): void {
    _invalidatePlayback();
    _stopClock();
    volume.value = 100;
    currentTime.value = 0;
    duration.value = 0;
    progress.value = 0;
    buffered.value = 0;
    isPaused.value = true;
    isFading.value = false;
    isLazy.value = false;
    _stopClockStartWatch();
    clock.value = IDLE_CLOCK;
    _clockSeenTime = Number.NaN;
    _clockSeenAt = 0;
    _telemetryContext = null;
    _listenedSeconds = 0;
    _lastListenedTime = 0;
    _lastListeningReportAt = 0;
    _listeningStartedReported = false;
    _listeningCompletedReported = false;
    if (_el) {
      // Não deixe eventos enfileirados da faixa anterior atravessarem o novo
      // contexto no mesmo elemento DOM. `getElement` reinstala de forma
      // idempotente os listeners quando a próxima faixa precisar dele.
      _unlisten(_el);
      _elementTelemetryContext.delete(_el);
    }
    _stopWatchdog();
  }

  function cleanup(): void {
    _invalidatePlayback();
    _stopClock();
    _stopClockStartWatch();
    if (_el) {
      _unlisten(_el);
      _descartar(_el);
      _el = null;
    }
  }

  return {
    volume,
    currentTime,
    duration,
    progress,
    buffered,
    isPaused,
    isFading,
    clock,
    setExternalClock: _publishClock,
    getElement,
    setElementKind,
    setTelemetryContext: (context) => {
      if (context?.playback_id !== _telemetryContext?.playback_id) {
        _listenedSeconds = 0;
        _lastListenedTime = 0;
        _lastListeningReportAt = 0;
        _listeningStartedReported = false;
        _listeningCompletedReported = false;
      }
      _telemetryContext = context;
      if (_el) {
        if (context) _elementTelemetryContext.set(_el, context);
        else _elementTelemetryContext.delete(_el);
      }
    },
    setSrc,
    prepare,
    release: _descartar,
    takeOver,
    setDurationHint,
    play,
    pause,
    stop,
    setVolume,
    seekTo,
    advanceTime,
    fadeIn,
    fadeOut,
    onTimeUpdate,
    reset,
    cleanup,
  };
}

export function useAudioPlayback(): AudioPlayback {
  if (!_shared) _shared = _create();
  if (getCurrentScope()) {
    onScopeDispose(() => {
      // não destrói o singleton — só remove referências locais se necessário
    });
  }
  return _shared;
}
