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
const SYNC_INTERVAL_MS = 250;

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
 * O motor deve tocar o som deste vídeo?
 *
 * Só quando a imagem e o som vêm do mesmo arquivo. Com trilhas separadas o
 * som continua no elemento de mídia do renderer.
 */
export async function localVideoEngineOwnsAudio(
  videoUrl: string,
  audioUrl: string
): Promise<boolean> {
  if (!videoUrl || !audioUrl || videoUrl !== audioUrl) return false;
  return LocalVideoEngine.canPlay(videoUrl);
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

  function processStatus(status: VideoEngineStatus | null): void {
    const session = status?.session;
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
        processStatus(status);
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
    timer = setInterval(reconcile, SYNC_INTERVAL_MS);
  }

  async function loadSource(url: string, withAudio: boolean): Promise<void> {
    const current = ++generation;
    _session.value = { active: false, source: url, pending: true };
    const canPlay = await LocalVideoEngine.canPlay(url);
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
    const el = audio.getElement();
    const startTime = Number.isFinite(el.currentTime) ? Math.max(0, el.currentTime) : 0;
    const result = await LocalVideoEngine.load({
      url,
      startTime,
      withAudio,
      volume: Number($appdata.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME) ?? 100),
      // O estado da UI manda no primeiro play: com o som ainda em buffer o
      // `paused` do elemento já é false, mas o player continua mostrando pausa.
      paused: withAudio ? audio.isPaused.value : el.paused || audio.isPaused.value,
    });
    if (current !== generation) {
      /* O main invalida a carga antiga quando outra chega (`superseded`), então
       * não mandamos `stop` aqui: ele pararia o vídeo novo. */
      return;
    }
    if (!result.ok) {
      if (result.reason === "superseded") return;
      _session.value = { active: false, source: "", pending: false };
      // Sem mpv não há player para este arquivo; não deixa o spinner aceso.
      if (withAudio) $appdata.set(KEYS.MODULES.MEDIA.LOADING, false);
      console.warn("[LocalVideoPlayback] mpv não abriu o vídeo:", result.reason || "?");
      return;
    }
    source = url;
    _session.value = { active: true, source: url, pending: false };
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
    void loadSource(url, !videoSource || videoSource === audioSource);
  }

  LocalVideoEngine.onEvent((event) => {
    if (event?.type !== "ended") return;
    // `stop` é o fechamento normal (trocamos de vídeo/fechamos a mídia); só
    // erro de verdade merece aviso.
    if (event.reason && event.reason !== "eof") {
      if (event.reason !== "stop") {
        console.warn("[LocalVideoPlayback] mpv encerrou:", {
          reason: event.reason,
          error: event.error || "",
        });
      }
      return;
    }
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
  });

  // `watchEffect` registra as chaves lidas dentro de `sync()` (AppData é Pinia).
  watchEffect(sync);

  _reloadRequested = () => {
    attemptedSource = "";
    sync();
  };
}
