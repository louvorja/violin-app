"use strict";

/**
 * videoEngine — reprodução de vídeo local pelo libmpv, com a imagem entregue
 * às janelas como textura compartilhada.
 *
 * Por que existe: o `<video>` do Chromium morre no primeiro pacote H.264
 * corrompido (`VTDecompressionOutputCallback`/`Failed to send video packet`) e
 * não existe flag que o faça pular o quadro. O mpv erra, avisa e continua — o
 * arquivo toca até o fim. O Chromium decodifica a trilha de vídeo até num
 * `<audio>` e morre no mesmo ponto, então quando imagem e som vêm do MESMO
 * arquivo o mpv toca os dois (`withAudio`), no processo principal. As janelas
 * de projeção continuam mudas: elas só recebem imagem.
 *
 * Uma sessão só, servindo todas as janelas: a principal (prévia do player), a
 * projeção, o retorno e o operador. Cada uma registra a sua `canvas` pelo
 * preload; os frames saem do processo principal como textura compartilhada
 * (`sharedTexture`), sem cópia de bytes pelo IPC.
 *
 * @category processo-principal — Requer Electron, addon nativo e libmpv.
 */

const fs = require("node:fs");
const path = require("node:path");
const { ipcMain, sharedTexture } = require("electron");
const protocol = require("../protocol.js");
const mediaResolver = require("../mediaResolver.js");
const onlineVideo = require("../onlineVideo/index.js");

/** Saída do mpv. 1080p cobre o telão; a prévia é reduzida no desenho. */
const FRAME_WIDTH = 1920;
const FRAME_HEIGHT = 1080;

/**
 * Intervalo mínimo entre dois `time` enviados à janela principal.
 *
 * O mpv emite `time-pos` a cada quadro; a janela só precisa de ~4 Hz para a
 * barra e o controle remoto. Antes ela perguntava o estado por IPC 4×/s; agora
 * o main empurra o relógio e a consulta vira rede de segurança.
 */
const TIME_EVENT_MS = 250;

/** Extensões que nunca são vídeo (evita abrir áudio/imagem no motor). */
const NON_VIDEO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|opus|oga|jpg|jpeg|png|gif|webp|bmp|heic|heif|pdf)$/i;

const MAX_PENDING_FRAMES = 3;

/**
 * Quanto esperar antes de procurar o addon/libmpv de novo depois de uma falha.
 *
 * A falha não é definitiva: o operador pode instalar o mpv (ou o addon) com o
 * app aberto e tentar o vídeo outra vez. Sem a carência, cada `canPlay` de cada
 * vídeo repetiria a varredura de disco e a inicialização do addon.
 */
const RETRY_UNAVAILABLE_MS = 30_000;

let _Mpv = null;
let _addonError = null;
let _player = null;
let _init = null;
let _libmpvPath = null;
let _libmpvScanAt = 0;
let _initFailed = false;
let _initFailedAt = 0;
let _session = null;
/** Janelas com uma `canvas` registrada (recebem frames). */
const _viewers = new Map();
/** Janela que carregou o arquivo: recebe os eventos de estado. */
let _controller = null;
let _pendingFrames = 0;
/** Só o pedido de carga mais novo pode mexer no player (ver `load`). */
let _loadRequest = 0;
let _softwareFramesLogged = false;
let _lastLogAt = 0;
/** Trilha de vídeo ligada no mpv (`vid`). Desligada quando ninguém vê a tela. */
let _videoTrackOn = true;
let _videoTrackTimer = null;

function _log(...args) {
  console.log("[videoEngine]", ...args);
}

function _warn(...args) {
  console.warn("[videoEngine]", ...args);
}

// ---------------------------------------------------------------------------
// Resolução do libmpv
// ---------------------------------------------------------------------------

/**
 * Onde procurar o `libmpv` desta plataforma.
 *
 * Distribuição: o arquivo deve ir em `Resources/libmpv/`. Também aceitamos a
 * instalação do sistema (Homebrew, distro) — útil em desenvolvimento e para
 * quem já tem o mpv, sem depender de um binário embarcado. `LJ_LIBMPV_PATH`
 * tem prioridade e é o que aponta um build LGPL local sem mexer no código.
 */
function _libmpvCandidates() {
  const env = typeof process.env.LJ_LIBMPV_PATH === "string" ? process.env.LJ_LIBMPV_PATH : "";
  const resources = process.resourcesPath ? path.join(process.resourcesPath, "libmpv") : "";
  const packagedNative = process.resourcesPath
    ? path.join(process.resourcesPath, "native", "libmpv")
    : "";
  // `npm run player:setup -- --libmpv ...` grava aqui no desenvolvimento.
  const devNative = path.join(__dirname, "..", "..", "..", "native", "libmpv");
  if (process.platform === "darwin") {
    return [
      env,
      resources && path.join(resources, "libmpv.2.dylib"),
      packagedNative && path.join(packagedNative, "libmpv.2.dylib"),
      path.join(devNative, "libmpv.2.dylib"),
      "/opt/homebrew/opt/mpv/lib/libmpv.2.dylib",
      "/opt/homebrew/lib/libmpv.2.dylib",
      "/usr/local/opt/mpv/lib/libmpv.2.dylib",
      "/usr/local/lib/libmpv.2.dylib",
      "/Library/Frameworks/libmpv.2.dylib",
    ];
  }
  if (process.platform === "win32") {
    return [
      env,
      resources && path.join(resources, "libmpv-2.dll"),
      resources && path.join(resources, "mpv-2.dll"),
      packagedNative && path.join(packagedNative, "libmpv-2.dll"),
      path.join(devNative, "libmpv-2.dll"),
      path.join(path.dirname(process.execPath), "libmpv-2.dll"),
    ];
  }
  return [
    env,
    resources && path.join(resources, "libmpv.so.2"),
    packagedNative && path.join(packagedNative, "libmpv.so.2"),
    path.join(devNative, "libmpv.so.2"),
    "/usr/lib/x86_64-linux-gnu/libmpv.so.2",
    "/usr/lib/aarch64-linux-gnu/libmpv.so.2",
    "/usr/lib64/libmpv.so.2",
    "/usr/lib/libmpv.so.2",
    "/usr/local/lib/libmpv.so.2",
  ];
}

function resolveLibmpvPath() {
  if (_libmpvPath) return _libmpvPath;
  const now = Date.now();
  // Já procurou e não achou: só reexamina depois da carência (ver
  // RETRY_UNAVAILABLE_MS). Também é o caminho de quem instala o mpv depois.
  if (_libmpvPath === "" && now - _libmpvScanAt < RETRY_UNAVAILABLE_MS) return "";
  _libmpvPath = "";
  _libmpvScanAt = now;
  for (const candidate of _libmpvCandidates()) {
    if (!candidate) continue;
    try {
      if (fs.statSync(candidate).isFile()) {
        _libmpvPath = candidate;
        break;
      }
    } catch {
      /* próximo candidato */
    }
  }
  return _libmpvPath;
}

// ---------------------------------------------------------------------------
// Fontes
// ---------------------------------------------------------------------------

/**
 * Caminho real do arquivo por trás de uma URL do app.
 *
 * Só arquivos locais entram no motor: `blob:`/`data:`/`http(s)` e o vídeo do
 * YouTube ainda em download (`onlinestream`) continuam no `<video>` — o
 * protocolo já os serve com Range e não há arquivo estável para o mpv abrir.
 */
async function localFilePathFor(url) {
  if (typeof url !== "string" || !url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "louvorja:") return null;
  const host = parsed.host;
  let candidate = null;
  if (host === "local") {
    candidate = protocol.localPathFromUrl(url);
  } else if (host === "files") {
    let relative = "";
    try {
      relative = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
    } catch {
      relative = parsed.pathname.replace(/^\/+/, "");
    }
    if (relative) candidate = mediaResolver.resolveReadSync(relative)?.path ?? null;
  } else if (host === "onlinevideo") {
    const match = /^\/([A-Za-z0-9_-]{11})\.mp4$/.exec(parsed.pathname);
    candidate = match ? await onlineVideo.fileFor(match[1]) : null;
  }
  if (!candidate || NON_VIDEO_EXT.test(candidate)) return null;
  try {
    const stat = await fs.promises.stat(candidate);
    return stat.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

function _loadAddon() {
  if (_Mpv) return _Mpv;
  if (_addonError) return null;
  try {
    // Require tardio: um addon ausente (build sem binário, plataforma sem
    // libmpv) não pode impedir o app de abrir — só desliga o motor.
    _Mpv = require("electron-libmpv");
    return _Mpv;
  } catch (error) {
    _addonError = error;
    _warn("addon indisponível:", error?.message || error);
    return null;
  }
}

function _sendEvent(payload) {
  if (!_controller || _controller.isDestroyed?.()) return;
  try {
    _controller.send("videoEngine:event", payload);
  } catch {
    /* janela fechando */
  }
}

function _updateSession(patch) {
  if (!_session) return;
  Object.assign(_session, patch);
}

let _lastTimeEventAt = 0;

/**
 * Empurra o relógio para a janela principal (a que carregou o arquivo).
 *
 * @param {boolean} [force] manda mesmo dentro da janela de throttle (fim de
 *   arquivo, pausa e `file-loaded`, em que a transição precisa ser imediata)
 */
function _sendTime(force = false) {
  if (!_session) return;
  const now = Date.now();
  if (!force && now - _lastTimeEventAt < TIME_EVENT_MS) return;
  _lastTimeEventAt = now;
  _sendEvent({
    type: "time",
    url: _session.url,
    time: _session.time,
    duration: _session.duration,
    paused: _session.paused,
    loaded: _session.loaded,
    withAudio: _session.withAudio,
  });
}

function _applyVideoTrack(on) {
  if (!_player || !_session || _videoTrackOn === on) return;
  _videoTrackOn = on;
  try {
    // `vid=no` mantém o áudio e para de decodificar imagem: quando um PDF ou
    // uma imagem cobre o vídeo no telão (e a prévia da Mídia está minimizada)
    // ninguém está vendo os frames, e antes só o `<audio>` escondido rodava.
    _player.property("vid", on ? "auto" : "no");
  } catch {
    /* o próximo attach/load acerta */
  }
}

/**
 * Liga a trilha de vídeo se há plateia; desliga depois de uma carência quando
 * a última janela sai. A carência evita reabrir o decoder no vaivém de
 * minimizar/maximizar a janela Mídia.
 */
function _scheduleVideoTrack() {
  if (_videoTrackTimer) {
    clearTimeout(_videoTrackTimer);
    _videoTrackTimer = null;
  }
  if (!_player || !_session) return;
  if (_viewers.size > 0) {
    _applyVideoTrack(true);
    return;
  }
  _videoTrackTimer = setTimeout(() => {
    _videoTrackTimer = null;
    _applyVideoTrack(false);
  }, 800);
  _videoTrackTimer.unref?.();
}

function _onEvent(event) {
  if (!event || typeof event.type !== "string") return;
  if (process.env.LJ_VIDEO_ENGINE_DEBUG === "1" && event.type !== "log-message") {
    console.log("[videoEngine:event]", event.type, event.name || "", event.value ?? "", event.reason || "");
  }
  if (event.type === "property-change") {
    if (event.name === "time-pos" && typeof event.value === "number") {
      _updateSession({ time: event.value });
      _sendTime();
    } else if (event.name === "duration" && typeof event.value === "number") {
      _updateSession({ duration: event.value });
    } else if (event.name === "pause" && typeof event.value === "boolean") {
      _updateSession({ paused: event.value });
      // Pausa/retomada muda a barra na hora, sem esperar o próximo quadro.
      _sendTime(true);
    }
    return;
  }
  if (event.type === "file-loaded") {
    const duration = Number(_player?.getRawProperty("duration"));
    if (Number.isFinite(duration) && duration > 0) _updateSession({ duration });
    _updateSession({ loaded: true });
    // `start=` como opção do loadfile não é aceito pelo parser de comandos do
    // mpv (é uma lista de opções, não uma string). O salto inicial vai depois
    // do arquivo abrir.
    const startTime = _session?.startTime ?? 0;
    if (startTime > 0.25) {
      try {
        _player.command("seek", startTime, "absolute");
      } catch {
        /* o próximo reconcile acerta */
      }
    }
    _log("arquivo carregado:", {
      duration: _session?.duration ?? null,
      start: startTime,
      hwdec: _player?.getRawProperty("hwdec-current") ?? null,
    });
    _sendEvent({ type: "loaded", duration: _session?.duration ?? 0 });
    _sendTime(true);
    return;
  }
  if (event.type === "end-file") {
    _updateSession({ loaded: false, paused: true });
    _log("fim do arquivo:", event.reason || "", event.error || "");
    _sendEvent({ type: "ended", reason: event.reason || "other", error: event.error || "" });
    return;
  }
  if (event.type === "log-message" && event.level === "error") {
    // O mpv reclama dos pacotes corrompidos a cada bloco: um resumo por minuto
    // basta para diagnóstico, sem copiar o arquivo inteiro para o terminal.
    const now = Date.now();
    if (now - _lastLogAt > 60_000) {
      _lastLogAt = now;
      _warn("mpv:", String(event.text || "").slice(0, 200));
    }
  }
}

function _releaseFrame(frame) {
  try {
    _player?.releaseFrame(frame.slotId, frame.generation);
  } catch {
    /* slot já devolvido */
  }
}

function _onFrame(frame) {
  if (!frame || frame.kind !== "sharedTexture" || !frame.handle) {
    if (!_softwareFramesLogged) {
      _softwareFramesLogged = true;
      _warn("frame sem textura compartilhada; renderização acelerada indisponível");
    }
    _releaseFrame(frame);
    return;
  }
  if (!_viewers.size || !sharedTexture) {
    _releaseFrame(frame);
    return;
  }
  if (_pendingFrames >= MAX_PENDING_FRAMES) {
    // Um renderer lento não pode segurar o mpv nem a fila de slots.
    _releaseFrame(frame);
    return;
  }
  let imported;
  try {
    imported = sharedTexture.importSharedTexture({
      textureInfo: {
        handle: frame.handle,
        codedSize: { width: frame.width, height: frame.height },
        pixelFormat: frame.pixelFormat,
        timestamp: Math.round(frame.timestamp * 1000),
      },
    });
  } catch (error) {
    _warn("importSharedTexture falhou:", error?.message || error);
    _releaseFrame(frame);
    return;
  }
  const targets = [..._viewers.values()].filter(
    (wc) => !wc.isDestroyed?.() && wc.mainFrame && !wc.mainFrame.detached
  );
  if (!targets.length) {
    try {
      imported.release();
    } catch {
      /* ignore */
    }
    _releaseFrame(frame);
    return;
  }
  _pendingFrames += 1;
  const sends = targets.map((wc) =>
    sharedTexture
      .sendSharedTexture(
        { frame: wc.mainFrame, importedSharedTexture: imported },
        frame.slotId,
        frame.generation
      )
      .catch(() => {
        /* janela fechou ou receiver ainda não registrou */
      })
  );
  void Promise.allSettled(sends).then(() => {
    try {
      imported.release();
    } catch {
      /* ignore */
    }
    _releaseFrame(frame);
    _pendingFrames = Math.max(0, _pendingFrames - 1);
  });
}

function _ensurePlayer() {
  if (_player) return true;
  if (_initFailed && Date.now() - _initFailedAt < RETRY_UNAVAILABLE_MS) return false;
  _initFailed = false;
  const fail = () => {
    _initFailed = true;
    _initFailedAt = Date.now();
    return false;
  };
  const Mpv = _loadAddon();
  if (!Mpv) return fail();
  const libmpv = resolveLibmpvPath();
  if (!libmpv) {
    _warn("libmpv não encontrado. Defina LJ_LIBMPV_PATH ou instale o mpv.");
    return fail();
  }
  let player = null;
  let init = null;
  try {
    player = new Mpv({
      libmpvPath: libmpv,
      width: FRAME_WIDTH,
      height: FRAME_HEIGHT,
      onEvent: _onEvent,
      onFrame: _onFrame,
    });
    init = player.initialize({
      width: FRAME_WIDTH,
      height: FRAME_HEIGHT,
      hdr: false,
      preferGpu: true,
    });
  } catch (error) {
    _warn("inicialização falhou:", error?.message || error);
    return fail();
  }
  if (!init?.ok || init.sharedTexture !== true) {
    _warn("sem textura compartilhada:", init);
    try {
      player.destroy();
    } catch {
      /* ignore */
    }
    return fail();
  }
  _player = player;
  _init = init;
  _libmpvPath = libmpv;
  _log("iniciado:", {
    backend: _init.backend,
    sharedTexture: _init.sharedTexture,
    libmpvPath: _libmpvPath,
  });
  // Nada de bindings/OSC por cima do culto. O áudio é decidido em `load`
  // (`withAudio`): some quando só a imagem vem do mpv.
  _player.property("keep-open", "yes");
  _player.property("idle", "yes");
  _player.property("terminal", "no");
  _player.property("osc", "no");
  _player.property("input-default-bindings", "no");
  _player.property("hwdec", process.env.LJ_MPV_HWDEC || "auto-safe");
  _player.observeProperty("time-pos", "double");
  _player.observeProperty("duration", "double");
  _player.observeProperty("pause", "flag");
  return true;
}

function status() {
  return {
    supported: !!resolveLibmpvPath(),
    ready: !!_player,
    session: _session ? { ..._session } : null,
    backend: _init
      ? {
          backend: _init.backend || "",
          sharedTexture: _init.sharedTexture === true,
          libmpvPath: _libmpvPath,
        }
      : null,
  };
}

async function load(event, payload) {
  if (!payload || typeof payload !== "object") return { ok: false, reason: "invalid_payload" };
  const url = typeof payload.url === "string" ? payload.url.slice(0, 8192) : "";
  if (!url) return { ok: false, reason: "invalid_payload" };
  const request = ++_loadRequest;
  const file = await localFilePathFor(url);
  /* Outra carga (ou um `stop`) chegou enquanto resolvíamos o caminho: este
   * pedido não pode mais tocar no player. Sem isso, trocar de vídeo rápido
   * deixava o mpv carregando o arquivo antigo por cima do novo. */
  if (request !== _loadRequest) return { ok: false, reason: "superseded" };
  if (!file) return { ok: false, reason: "unsupported_source" };
  if (!_ensurePlayer()) return { ok: false, reason: "engine_unavailable" };
  const startTime =
    typeof payload.startTime === "number" && Number.isFinite(payload.startTime)
      ? Math.max(0, payload.startTime)
      : 0;
  const paused = payload.paused !== false;
  // Quando o vídeo e o som vêm do MESMO arquivo, o mpv toca os dois: o
  // Chromium morre no pacote corrompido do H.264 mesmo criando só `<audio>`
  // (o pipeline dele decodifica a trilha de vídeo de qualquer jeito). Quando
  // são trilhas separadas (YouTube), o som continua no player do app e aqui
  // só a imagem.
  const withAudio = payload.withAudio !== false;
  const volume =
    typeof payload.volume === "number" && Number.isFinite(payload.volume)
      ? Math.min(100, Math.max(0, payload.volume))
      : 100;
  _controller = event.sender;
  _session = {
    url,
    startTime,
    time: startTime,
    duration: 0,
    paused,
    loaded: false,
    failed: false,
    withAudio,
  };
  // Uma sessão anterior sem tela pode ter deixado `vid=no`; a nova já pode ter
  // plateia (as janelas de projeção abrem antes do áudio).
  _scheduleVideoTrack();
  try {
    _player.property("audio", withAudio ? "yes" : "no");
    _player.property("mute", withAudio ? "no" : "yes");
    _player.property("volume", volume);
    _player.property("pause", paused ? "yes" : "no");
    _player.command("loadfile", file, "replace");
    console.log("[videoEngine] loadfile:", { file, startTime, paused, withAudio, volume });
  } catch (error) {
    _warn("loadfile falhou:", error?.message || error);
    _session.failed = true;
    return { ok: false, reason: "load_failed" };
  }
  // `loadfile` assíncrono: falha de decodificação chega em `end-file`.
  return { ok: true };
}

/**
 * Aplica um comando de transporte no player.
 *
 * Separado do IPC para ser testável sem Electron: devolve `true` quando a ação
 * foi reconhecida. `stop` fica de fora porque mexe no estado do módulo.
 *
 * @param {{ property: (name: string, value: string) => void, command: (...args: unknown[]) => void } | null} player
 * @param {unknown} action
 * @param {unknown} value
 */
function applyPlayerCommand(player, action, value) {
  if (!player) return false;
  if (action === "play") player.property("pause", "no");
  else if (action === "pause") player.property("pause", "yes");
  else if (action === "seek" && typeof value === "number" && Number.isFinite(value)) {
    player.command("seek", Math.max(0, value), "absolute");
  } else if (action === "volume" && typeof value === "number" && Number.isFinite(value)) {
    player.property("volume", Math.min(100, Math.max(0, value)));
  } else if (action === "mute") {
    player.property("mute", value ? "yes" : "no");
  } else if (action === "rate" && typeof value === "number" && Number.isFinite(value)) {
    player.property("speed", Math.min(4, Math.max(0.25, value)));
  } else {
    return false;
  }
  return true;
}

function command(event, payload) {
  if (!_player || !_session || !payload || typeof payload !== "object") return;
  // Só a janela que carregou o arquivo conduz o transporte: as outras só
  // desenham a textura (`attach`). Sem isso, qualquer janela com o preload
  // poderia pausar ou parar a apresentação de outra.
  if (!_controller || event?.sender !== _controller) return;
  const action = payload.action;
  if (action === "stop") {
    // Invalida uma carga em andamento: o `load` ainda não aplicado não pode
    // começar a tocar depois deste pedido.
    _loadRequest += 1;
    try {
      _player.command("stop");
    } catch (error) {
      _warn("comando falhou:", action, error?.message || error);
    }
    _session = null;
    if (_videoTrackTimer) {
      clearTimeout(_videoTrackTimer);
      _videoTrackTimer = null;
    }
    return;
  }
  try {
    applyPlayerCommand(_player, action, payload.value);
  } catch (error) {
    _warn("comando falhou:", action, error?.message || error);
  }
}

function _attach(event) {
  const wc = event.sender;
  if (!wc || wc.isDestroyed?.()) return { ok: false };
  const isNew = !_viewers.has(wc.id);
  _viewers.set(wc.id, wc);
  if (isNew) {
    wc.once("destroyed", () => {
      _viewers.delete(wc.id);
      if (_controller === wc) _controller = null;
      _scheduleVideoTrack();
    });
  }
  _scheduleVideoTrack();
  return { ok: true };
}

function _detach(event) {
  const wc = event.sender;
  if (!wc || wc.isDestroyed?.()) return;
  _viewers.delete(wc.id);
  _scheduleVideoTrack();
}

function destroy() {
  _loadRequest += 1;
  _viewers.clear();
  _controller = null;
  _session = null;
  if (_videoTrackTimer) {
    clearTimeout(_videoTrackTimer);
    _videoTrackTimer = null;
  }
  if (!_player) return;
  try {
    _player.destroy();
  } catch {
    /* ignore */
  }
  _player = null;
  _init = null;
}

function registerIpc() {
  ipcMain.handle("videoEngine:status", () => status());
  ipcMain.handle("videoEngine:canPlay", async (_event, url) => {
    if (typeof url !== "string") return false;
    if (!_loadAddon() || !resolveLibmpvPath()) return false;
    if (!_ensurePlayer()) return false;
    return !!(await localFilePathFor(url.slice(0, 8192)));
  });
  ipcMain.handle("videoEngine:load", load);
  ipcMain.on("videoEngine:command", command);
  ipcMain.on("videoEngine:attach", (event) => _attach(event));
  ipcMain.on("videoEngine:detach", (event) => _detach(event));
}

module.exports = {
  registerIpc,
  destroy,
  status,
  localFilePathFor,
  /** Só para teste: aplica um comando de transporte sem IPC. */
  applyPlayerCommand,
};
