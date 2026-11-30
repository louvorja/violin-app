/**
 * useLocalVideoPlayback — conduz o mpv pela janela principal.
 *
 * O vídeo local deixou de ser um `<video>`: o mpv decodifica o arquivo (e
 * tolera os pacotes corrompidos que derrubavam o Chromium) e entrega a imagem
 * a todas as janelas por textura compartilhada.
 *
 * Som:
 *  - vídeo e áudio no MESMO arquivo → o mpv toca os dois. O Chromium morre no
 *    mesmo pacote corrompido mesmo criando só um `<audio>` (o pipeline dele
 *    decodifica a trilha de vídeo), então o elemento não entra. O relógio do
 *    player passa a ser o mpv (`beginExternalClock`/`pushExternalClock`) e o
 *    som sai pelo processo principal, como sempre saiu da máquina do operador
 *    — nunca pelas janelas de projeção;
 *  - trilhas separadas (YouTube baixado/streaming) → o mpv faz só a imagem e
 *    o elemento de mídia (trilha de áudio isolada) continua sendo o relógio.
 *
 * Só a janela principal inicia o motor (ver `main-shell.js`): as auxiliares
 * apenas registram a `canvas` delas no preload.
 *
 * @category composable — Requer o renderer principal.
 */

import { ref, watchEffect } from "vue";
import $appdata from "@/helpers/AppData";
import { KEYS } from "@/constants/UserDataKeys";
import { useAudioPlayback } from "@/composables/useAudioPlayback";
import LocalVideoEngine from "@/helpers/LocalVideoEngine";
import { mediaDiagnosticLog } from "@/helpers/MediaDiagnostics";

/** Diferença tolerada entre o relógio do áudio e o tempo do mpv (segundos). */
const DRIFT_TOLERANCE_S = 0.45;
/**
 * Rede de segurança do relógio. Com o som no mpv o main empurra `time` a cada
 * 250 ms; a consulta fica lenta, só para o caso de um evento se perder. Com
 * trilhas separadas o elemento de mídia é o relógio e a correção de drift
 * precisa deste intervalo curto.
 */
const POLL_OWN_AUDIO_MS = 1000;
const POLL_EXTERNAL_CLOCK_MS = 250;

export interface LocalVideoSessionState {
  /** O mpv carregou o vídeo e está entregando frames. */
  active: boolean;
  /** URL do arquivo que o motor está tocando ("" fora de reprodução). */
  source: string;
  /** Uma carga está em andamento (o `<video>` fica escondido nesse intervalo). */
  pending: boolean;
}

const _session = ref<LocalVideoSessionState>({ active: false, source: "", pending: false });

/** Estado reativo do motor — usado pelas superfícies que mostram a `canvas`. */
export function useLocalVideoSession() {
  return _session;
}

/**
 * Fontes em que o mpv já falhou nesta sessão do app.
 *
 * Um `end-file` de erro (codec que o mpv não abre, arquivo removido no meio) é
 * definitivo para este arquivo: insistir no motor só repetiria a tela preta. A
 * fonte volta para o `<video>` — que é o fallback de sempre — e a marcação fica
 * até o app reiniciar, para não entrar em laço com o reenvio da projeção.
 */
const _failedSources = new Set<string>();

/** O motor pode tentar esta fonte? `false` depois de uma falha registrada. */
export function canLocalVideoEnginePlay(url: string): Promise<boolean> {
  const value = typeof url === "string" ? url : "";
  if (!value || _failedSources.has(value)) return Promise.resolve(false);
  return LocalVideoEngine.canPlay(value);
}

/** Falha do mpv que obriga o vídeo a voltar para o `<video>`. */
export interface LocalVideoEngineFailure {
  /** URL do arquivo que o motor estava tocando. */
  source: string;
  /** Motivo do `end-file` do mpv (`error`, `quit`…). */
  reason: string;
  error?: string;
}

type FailureListener = (failure: LocalVideoEngineFailure) => void;
const _failureListeners = new Set<FailureListener>();

/**
 * Avisa quando o mpv desiste de um arquivo.
 *
 * `useMedia` usa isto para devolver a projeção ao `<video>` (o payload perde
 * `engine`) e reabrir a mídia pelo caminho do Chromium.
 */
export function onLocalVideoEngineFailure(cb: FailureListener): () => void {
  _failureListeners.add(cb);
  return () => {
    _failureListeners.delete(cb);
  };
}

/**
 * O motor deve tocar o som deste vídeo?
 *
 * Só quando a imagem e o som vêm do mesmo arquivo. Com trilhas separadas o
 * som continua no elemento de mídia do renderer.
 */
export async function localVideoEngineOwnsAudio(
  videoUrl: string,
  audioUrl: string
): Promise<boolean> {
  if (!videoUrl || !audioUrl || !sameMediaUrl(videoUrl, audioUrl)) return false;
  return canLocalVideoEnginePlay(videoUrl);
}

/**
 * Duas URLs apontam para o mesmo arquivo?
 *
 * O `?t=`/`#` de uma das pontas não muda o arquivo que o mpv vai abrir; sem
 * normalizar, o motor recusaria o som e o `<audio>` voltaria a decodificar a
 * trilha de vídeo que ele não consegue tocar.
 */
function sameMediaUrl(a: string, b: string): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  try {
    const first = new URL(a);
    const second = new URL(b);
    first.hash = "";
    second.hash = "";
    first.search = "";
    second.search = "";
    return first.href === second.href;
  } catch {
    return false;
  }
}

let _started = false;
let _reloadRequested: (() => void) | null = null;

/**
 * Pede uma nova carga do arquivo atual, mesmo que seja a mesma URL.
 *
 * `openAudio` chama isto quando começa uma reprodução nova do mesmo vídeo
 * (repetir um item da Biblioteca, por exemplo): o mpv ficou parado no fim e
 * sem recarregar não voltaria ao começo.
 */
export function restartLocalVideoPlayback(): void {
  _reloadRequested?.();
}

/** Liga uma vez, na janela principal. */
export function startLocalVideoPlayback(): void {
  if (_started || !LocalVideoEngine.available) return;
  _started = true;

  const audio = useAudioPlayback();
  let attemptedSource = "";
  let source = "";
  let generation = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let ticking = false;
  let warnedUnavailable = "";
  /** O mpv também toca o som desta sessão (decide o ritmo do poll). */
  let ownsAudio = false;

  function stopTimer(): void {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  function stop(): void {
    generation += 1;
    /* `_session.value.source` cobre a carga ainda em andamento: o `stop` no
     * main invalida esse pedido e evita o mpv começar a tocar com o player
     * já fechado. */
    const hadSource = !!source || !!_session.value.source || _session.value.active;
    source = "";
    attemptedSource = "";
    if (hadSource) LocalVideoEngine.command("stop");
    audio.endExternalClock();
    if (_session.value.active || _session.value.pending || _session.value.source) {
      _session.value = { active: false, source: "", pending: false };
    }
    stopTimer();
  }

  /**
   * Aplica um retrato da sessão do mpv (vindo do poll ou de um evento `time`).
   *
   * @param {VideoEngineSession | null | undefined} session
   */
  function applySession(session: VideoEngineSession | null | undefined): void {
    if (!session || session.url !== source) return;
    if (!session.loaded) {
      /* `keep-open` deixa o mpv parado no último quadro e `file-loaded` cai:
       * o tempo fica a um quadro da duração. Publica a duração como "ainda
       * tocando" para o fim de faixa do player valer também aqui. */
      if (session.withAudio && session.duration > 0 && session.time >= session.duration - 0.5) {
        audio.pushExternalClock(
          { currentTime: session.duration, duration: session.duration, paused: false },
          true
        );
      }
      return;
    }
    if (session.withAudio) {
      // Relógio externo: o mpv é a verdade do tempo, da duração e da pausa.
      if (session.paused && session.duration > 0 && session.time >= session.duration - 0.15) {
        /* `keep-open` para no último quadro sem emitir `end-file`; o tempo
         * fica a um frame da duração. Publica o fim como "ainda tocando" para
         * o mesmo encerramento do player valer aqui. */
        audio.pushExternalClock(
          { currentTime: session.duration, duration: session.duration, paused: false },
          true
        );
        return;
      }
      audio.pushExternalClock({
        currentTime: session.time,
        duration: session.duration,
        paused: session.paused,
      });
      return;
    }
    // Trilhas separadas: o elemento de mídia continua sendo o relógio.
    const el = audio.getElement();
    if (!el || !el.isConnected) return;
    const target = Number.isFinite(el.currentTime) ? Math.max(0, el.currentTime) : 0;
    if (Math.abs(session.time - target) > DRIFT_TOLERANCE_S) {
      LocalVideoEngine.command("seek", target);
      return;
    }
    if (session.paused !== el.paused) {
      LocalVideoEngine.command(el.paused ? "pause" : "play");
    }
  }

  function reconcile(): void {
    if (ticking || !_session.value.active) return;
    const current = generation;
    ticking = true;
    void LocalVideoEngine.status()
      .then((status) => {
        if (current !== generation || !_session.value.active) return;
        applySession(status?.session);
      })
      .catch(() => {
        /* status é diagnóstico; o próximo tick tenta de novo */
      })
      .finally(() => {
        ticking = false;
      });
  }

  function startTimer(): void {
    if (timer) return;
    timer = setInterval(reconcile, ownsAudio ? POLL_OWN_AUDIO_MS : POLL_EXTERNAL_CLOCK_MS);
  }

  async function loadSource(url: string, withAudio: boolean): Promise<void> {
    const current = ++generation;
    _session.value = { active: false, source: url, pending: true };
    const canPlay = await canLocalVideoEnginePlay(url);
    if (current !== generation) return;
    if (!canPlay) {
      _session.value = { active: false, source: "", pending: false };
      // Pode haver uma sessão de um vídeo anterior no mpv: este pedido não a
      // usa (o `<video>` assume), então ela não pode continuar tocando.
      LocalVideoEngine.command("stop");
      if (warnedUnavailable !== url) {
        warnedUnavailable = url;
        mediaDiagnosticLog("debug", "local video engine skipped source", {
          reason: "unsupported_source",
        });
      }
      return;
    }
    if (withAudio) audio.beginExternalClock();
    ownsAudio = withAudio;
    const el = audio.getElement();
    const startTime = Number.isFinite(el.currentTime) ? Math.max(0, el.currentTime) : 0;
    const pausedAtLoad = withAudio ? audio.isPaused.value : el.paused || audio.isPaused.value;
    const result = await LocalVideoEngine.load({
      url,
      startTime,
      withAudio,
      volume: Number($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME) ?? 100),
      // O estado da UI manda no primeiro play: com o som ainda em buffer o
      // `paused` do elemento já é false, mas o player continua mostrando pausa.
      paused: pausedAtLoad,
    });
    if (current !== generation) {
      /* O main invalida a carga antiga quando outra chega (`superseded`), então
       * não mandamos `stop` aqui: ele pararia o vídeo novo. */
      return;
    }
    if (!result.ok) {
      ownsAudio = false;
      if (result.reason === "superseded") return;
      _session.value = { active: false, source: "", pending: false };
      // Sem mpv não há player para este arquivo; não deixa o spinner aceso.
      if (withAudio) $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
      console.warn("[LocalVideoPlayback] mpv não abriu o vídeo:", result.reason || "?");
      return;
    }
    /* Play/pause durante o ida-e-volta do `load` ainda não têm sessão no main
     * e seriam descartados; reafirma o estado atual da UI depois que ela existe. */
    if (audio.isPaused.value !== pausedAtLoad) {
      LocalVideoEngine.command(audio.isPaused.value ? "pause" : "play");
    }
    source = url;
    _session.value = { active: true, source: url, pending: false };
    stopTimer();
    startTimer();
  }

  function sync(): void {
    const isVideo = $appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE) === true;
    const videoSource = String($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VIDEO_SRC) || "");
    const audioSource = String($appdata.get(KEYS.MODULES.MEDIA.CONFIG.AUDIO) || "");
    const url = videoSource || audioSource;
    if (!isVideo || !url) {
      stop();
      return;
    }
    if (url === attemptedSource) return;
    attemptedSource = url;
    // Mesma comparação canônica do `useMedia`: `?`/`#` não fazem das trilhas
    // dois arquivos diferentes — senão o som sairia do mpv E do elemento.
    void loadSource(url, !videoSource || sameMediaUrl(videoSource, audioSource));
  }

  LocalVideoEngine.onEvent((event) => {
    if (!event?.type) return;
    if (event.type === "time") {
      /* O main empurra o relógio (4 Hz). É o caminho normal da barra, do
       * controle remoto e do fim de faixa; o poll fica só como rede de
       * segurança. */
      if (!_session.value.active) return;
      applySession({
        url: typeof event.url === "string" ? event.url : "",
        time: typeof event.time === "number" ? event.time : 0,
        duration: typeof event.duration === "number" ? event.duration : 0,
        paused: event.paused === true,
        loaded: event.loaded === true,
        withAudio: event.withAudio === true,
        failed: false,
      });
      return;
    }
    if (event.type !== "ended") return;
    // `stop` é o fechamento normal (trocamos de vídeo/fechamos a mídia); só
    // erro de verdade merece aviso.
    if (!event.reason || event.reason === "eof") {
      // O mpv pausa no fim (`keep-open`); o player do app fecha a mídia quando
      // vê o tempo encostar na duração E ainda estar tocando. Publica esse
      // instante uma vez para o mesmo caminho de fim de faixa valer aqui.
      if (!_session.value.active || !source) return;
      void LocalVideoEngine.status().then((status) => {
        const session = status?.session;
        if (!session || session.url !== source || !session.withAudio) return;
        audio.pushExternalClock(
          { currentTime: session.duration, duration: session.duration, paused: false },
          true
        );
      });
      return;
    }
    if (event.reason === "stop") return;
    /* O mpv desistiu do arquivo (codec, I/O, arquivo removido). A tela ficaria
     * no último quadro para sempre: marca a fonte como falha — o `<video>` de
     * sempre assume no próximo pedido — e avisa quem reenvia a projeção. */
    const failed = source || _session.value.source;
    const failure: LocalVideoEngineFailure = {
      source: failed,
      reason: String(event.reason),
      error: event.error || "",
    };
    console.warn("[LocalVideoPlayback] mpv encerrou:", {
      reason: failure.reason,
      error: failure.error,
    });
    if (failed) _failedSources.add(failed);
    stop();
    for (const cb of _failureListeners) {
      try {
        cb(failure);
      } catch (error) {
        console.warn("[LocalVideoPlayback] fallback falhou:", error);
      }
    }
  });

  // `watchEffect` registra as chaves lidas dentro de `sync()` (AppData é Pinia).
  watchEffect(sync);

  _reloadRequested = () => {
    attemptedSource = "";
    sync();
  };
}
