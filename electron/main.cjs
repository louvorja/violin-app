"use strict";

const storageBootstrap = require("./main/storageBootstrap.js");
if (process.argv.includes(storageBootstrap.FLAG) && process.env[storageBootstrap.REQUEST_ENV]) {
  storageBootstrap.runHelper();
  return;
}
const bootTimeline = require("./main/bootTimeline.js");
bootTimeline.mark("script_start");

/**
 * Entry point do main process do LouvorJA Electron.
 *
 * Responsabilidades nesta fase (D0):
 * - Criar a BrowserWindow principal
 * - Carregar a app Vue via dev server (dev) ou arquivo estático (prod)
 * - Lifecycle padrão (quit, activate)
 *
 * Fases posteriores vão adicionar:
 *   D1: ipcMain handlers para userStore
 *   D2: protocolo customizado louvorja://
 *   D3: ipcMain handlers para download HTTPS de mídia
 *   D4: multi-monitor, windowFactory expandido
 *   D5: servidor HTTP embarcado
 *   D6: globalShortcut
 */

const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  session,
  dialog,
  Tray,
  Menu,
  nativeImage,
  shell,
  powerMonitor,
} = require("electron");
const path = require("path");
const { pathToFileURL } = require("node:url");
const os = require("os");
const { randomUUID } = require("crypto");
const fs = require("fs-extra");
const { configureSystemCertificates } = require("./main/systemCertificates.js");
const { safeSend } = require("./main/safeWebContents.js");
const { closeTabKeyScript } = require("./main/closeTabKey.js");

// O processo principal usa `https` para updater, catálogo e mídia. No
// Windows, acrescente as raízes que o SO confia antes de qualquer módulo poder
// abrir uma conexão; isso cobre proxy/antivírus da rede da igreja sem desligar
// a validação TLS.
const nodeTrustStore = configureSystemCertificates();
if (process.platform === "win32") {
  if (nodeTrustStore.error) {
    console.warn("[main] trust store do Windows indisponível:", nodeTrustStore.error);
  } else {
    console.info(
      "[main] trust store do Windows carregado:",
      JSON.stringify({
        defaults: nodeTrustStore.defaultCount,
        system: nodeTrustStore.systemCount,
        added: nodeTrustStore.addedCount,
      })
    );
  }
}

const paths = require("./main/paths.js");
const { createMainWindow, TRAFFIC_LIGHT_POSITION, TITLEBAR_OVERLAY } = require("./main/windows.js");
const userStore = require("./main/userStore.js");
const protocolModule = require("./main/protocol.js");
const jsonCache = require("./main/jsonCache.js");
const downloader = require("./main/download/index.js");
const displays = require("./main/displays.js");
const monitorConfig = require("./main/monitorConfig.js");
const displayManager = require("./main/displayManager.js");
const monitorIdentity = require("./main/monitorIdentityBridge.cjs");
const windowFactory = require("./main/windowFactory.js");
const identifyMonitors = require("./main/identifyMonitors.js");
const httpServer = require("./main/httpServer/index.js");
const devices = require("./main/devices.js");
const youtubeReferer = require("./main/youtubeReferer.js");
const onlineVideo = require("./main/onlineVideo/index.js");
const shortcuts = require("./main/shortcuts.js");
const updater = require("./main/updater.js");
const updateChannel = require("./main/updateChannel.js");
const powerBlocker = require("./main/powerBlocker.js");
const fileOpen = require("./main/fileOpen.js");
const splash = require("./main/splash.js");
const storage = require("./main/storage.js");
const docStore = require("./main/docStore.js");
const fileBrowser = require("./main/fileBrowser.js");
const fileAccess = require("./main/fileAccess.js");
const PRESENTATION_EXT = require("./shared/presentationExtensions.json");
const cloudFiles = require("./main/cloudFiles.js").createCloudFiles();
const seriesFile = require("./main/seriesFile.js");
const fileActions = require("./main/fileActions.js");
const churchFolder = require("./main/churchFolder.js");
const mediaVariants = require("./main/mediaVariants.js");
const mediaResolver = require("./main/mediaResolver.js");
const classicLibrary = require("./main/classicLibrary.js");
const netHealth = require("./main/netHealth.js");
const canva = require("./main/canva/index.js");
const pptx = require("./main/pptx/index.js");
const { ehPaginaDeLogin, hostCanva } = require("./main/windowRoute.js");

// Aberto por um terminal que depois foi fechado, o stdout vira um pipe morto:
// cada console.* lançava "write EPIPE" como exceção não tratada, e registrar
// essa exceção escrevia de novo — 20 erros em 85 ms. Log não pode derrubar o app.
for (const stream of [process.stdout, process.stderr]) {
  stream?.on?.("error", () => {});
}
const telemetryErrorQueue = require("./main/telemetryErrorQueue.js");
const { collectSystemInfo } = require("./main/telemetryEnvironment.js");
const { createRuntimeHealthMonitor } = require("./main/runtimeHealth.js");
const { createRuntimeWorkDiagnostics } = require("./main/runtimeWorkDiagnostics.js");
const { createCpuProfileCapture } = require("./main/cpuProfileCapture.js");
const { createRuntimeIncidentJournal } = require("./main/runtimeIncidentJournal.js");
const storageLocations = require("./main/storageLocations.js");
const storageAccess = require("./main/storageAccess.js");
const libraryFiles = require("./main/libraryFiles.js");
const collectionAccounts = require("./main/collectionAccounts.js");
const storageRecovery = require("./main/storageRecovery.js");
const { createPresentationActivity } = require("./main/presentationActivity.js");
const { buildCsp } = require("./main/csp.js");
const { backgroundWindows } = require("./main/e2eWindowMode.js");

const diagnosticLogsRequested =
  process.env.LJ_LOGS === "1" || process.argv.some((arg) => arg.toLowerCase() === "--lj-logs");
const presentationActivity = createPresentationActivity();
presentationActivity.subscribe((active) => {
  updater.setPresentationActive(active);
  onlineVideo.setPresentationActive(active);
});
windowFactory.setPresentationActivityObserver((active) => {
  presentationActivity.setSource("projection_window", active);
});

function configureAppPaths() {
  // Mantém o identificador técnico do pacote separado do nome exibido.
  app.setName("LouvorJA Violin");

  // O teste E2E do Electron precisa de um userData isolado: sem isso o lock de
  // instância única encontra a cópia que o operador já está usando e encerra
  // o processo de teste antes de criar a janela. A variável nunca é definida
  // em builds normais.
  const e2eUserData = process.env.LJ_E2E_USER_DATA?.trim();
  if (e2eUserData) {
    const isolatedRoot = path.resolve(e2eUserData);
    app.setPath("userData", isolatedRoot);
    app.setPath("documents", path.join(isolatedRoot, "documents"));
    app.setPath("videos", path.join(isolatedRoot, "videos"));
    return;
  }

  app.setPath("userData", path.join(app.getPath("appData"), "LouvorJA Violin"));
}

// Antes de tudo: o lock de instância única e a leitura de `_userDataMain` no
// topo deste módulo já resolvem `userData`. Configurado tarde, o main lia as
// preferências de um diretório vazio e depois gravava esse estado parcial por
// cima do arquivo bom — o que o usuário não reescrevesse na sessão sumia.
configureAppPaths();

// Com "só para mim" e "para todos" na mesma conta, a cópia mais antiga cede a
// vez antes de tocar no perfil — e antes do lock, que a outra vai precisar.
if (app.isPackaged && !process.env.LJ_E2E_USER_DATA && !process.env.LJ_HANDED_OVER) {
  try {
    const newer = require("./main/windowsInstallCopies.js").newerCopy({
      execPath: process.execPath, version: app.getVersion(), bootstrap: paths.bootstrapDir(),
      compareVersions: updater.compareVersions,
    });
    if (newer) {
      const child = require("node:child_process").spawn(newer, process.argv.slice(1), {
        detached: true, stdio: "ignore", env: { ...process.env, LJ_HANDED_OVER: "1" },
      });
      if (child.pid) {
        console.warn(`[LouvorJA] Abrindo a cópia mais nova instalada: ${newer}`);
        child.unref();
        app.exit(0);
        return;
      }
    }
  } catch (error) {
    console.warn("[LouvorJA] Não foi possível comparar as cópias instaladas:", error.message);
  }
}

// ---------------------------------------------------------------------------
// Instância única
// ---------------------------------------------------------------------------
// Duas cópias do app disputam o mesmo userData: a segunda não consegue o LOCK
// do IndexedDB, fica sem os dados e renderiza a janela quebrada. Quem chega
// depois encerra e devolve o foco para a janela que já está aberta.
if (!app.requestSingleInstanceLock()) {
  console.warn("[LouvorJA] Segunda instância detectada; encerrando este processo.");
  app.quit();
  // `app.quit()` é assíncrono. Sem sair do módulo aqui, o segundo processo
  // ainda registrava `whenReady` e podia criar a própria janela antes de
  // terminar — exatamente o duplo app observado no macOS.
  return;
}
console.log("[LouvorJA] Instância única: lock adquirido.");
try {
  try {
    if (paths.needsMigration()) {
      storageBootstrap.prepare(app, paths.migrationOptions());
      paths.acceptPreparedLayout();
    }
    paths.configureProfile();
    storageRecovery.recordSuccess(paths.bootstrapDir());
  } catch (error) {
    // Pasta sem acesso, disco desconectado ou cópia interrompida: a origem fica
    // intacta e a próxima abertura tenta de novo. Não abrir seria pior no culto.
    console.error("[storage] Dados não preparados; abrindo num perfil provisório:", error);
    let attempts = 1;
    try { attempts = storageRecovery.recordFailure(paths.bootstrapDir(), error); }
    catch (recordError) { console.warn("[storage] Falha ao registrar a tentativa:", recordError.message); }
    paths.useFallback(error, attempts);
    paths.configureProfile();
  }
  storageAccess.initialize(paths.storageLayout());
  // Antes de apagar músicas, a tela sabe se outra conta do computador também as usa.
  try {
    collectionAccounts.sign(paths.storageLayout().mediaDir, {
      shared: storageAccess.status().media?.shared === true,
    });
  } catch (error) {
    console.warn("[storage] Não foi possível registrar esta conta no acervo:", error.message);
  }
} catch (error) {
  console.error("[storage] Não foi possível preparar os dados:", error);
  dialog.showErrorBox("Não foi possível preparar os dados do LouvorJA", error.message);
  app.exit(1);
  return;
}
bootTimeline.mark("storage_ready");
// Mesmo AppUserModelID do instalador NSIS em todas as BrowserWindows. O Windows
// agrupa as projeções sob o app, em vez de mostrá-las como aplicativos distintos.
if (process.platform === "win32") app.setAppUserModelId("br.com.louvorja.app");

function focusMainWindow() {
  // A projeção pode continuar aberta depois de a janela principal ser
  // destruída (por exemplo, após uma falha de renderer no macOS). Nesse caso
  // a segunda instância e o clique no Dock precisam recriar a janela, em vez
  // de apenas registrar que ela ainda não existe.
  if ((!mainWindow || mainWindow.isDestroyed()) && appBootstrapped && app.isReady()) {
    try {
      createWindow();
    } catch (error) {
      console.error("[lifecycle] Falha ao recriar a janela principal:", error);
      return false;
    }
  }
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (backgroundWindows) {
    mainWindow.showInactive();
    return true;
  }
  mainWindow.show();
  if (process.platform === "darwin") app.focus({ steal: true });
  mainWindow.focus();
  return true;
}

// Arquivos .slja que o sistema pediu para abrir aqui (duplo clique, "Abrir com").
// O app aberto pelo próprio arquivo o recebe no argv; o renderer só liga o
// listener depois de subir, e a fila segura o que chegou até lá.
const fileOpenQueue = fileOpen.createQueue();
fileOpenQueue.push(fileOpen.extractSljaPaths(process.argv));

app.on("second-instance", (_event, argv, workingDirectory) => {
  fileOpenQueue.push(fileOpen.extractSljaPaths(argv, workingDirectory));
  // Durante o bootstrap a primeira janela ainda pode não existir. O processo
  // secundário já foi encerrado; a janela original continuará sendo criada,
  // portanto não abrimos outra nem perdemos o lock.
  if (!focusMainWindow()) {
    console.log("[LouvorJA] Instância principal ainda inicializando; mantendo a única janela.");
  }
});

// macOS entrega o arquivo por este evento, com o app aberto ou não — e ele
// pode disparar antes do `ready`, por isso o registro é feito já aqui.
app.on("open-file", (event, filePath) => {
  event.preventDefault();
  fileOpenQueue.push(fileOpen.extractSljaPaths([filePath]));
  focusMainWindow();
});

// -------------------------------------------------------------------------
// D2 — Registrar scheme louvorja:// como privilegiado ANTES do app.whenReady
// -------------------------------------------------------------------------
protocolModule.register();

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

const { DEV_URL } = require("./main/devUrl.js");
const isDev =
  process.env.ELECTRON_DEV === "1" || !app.isPackaged;

console.log("[LouvorJA] Runtime principal:", JSON.stringify({
  appVersion: app.getVersion(),
  packaged: app.isPackaged,
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  diagnosticLogs: diagnosticLogsRequested,
}));


// ---------------------------------------------------------------------------
// Estado da app
// ---------------------------------------------------------------------------

/** @type {BrowserWindow | null} */
let mainWindow = null;
let appBootstrapped = false;
let isQuitting = false;
let quitFlushStarted = false;
let quitFlushComplete = false;
/** @type {Electron.Tray | null} */
let appTray = null;
const pendingRuntimeIncidents = [];
const runtimeTelemetryReady = new Set();
const runtimeIncidentJournal = createRuntimeIncidentJournal({
  file: () => path.join(paths.dataDir(), "runtime-incidents.json"),
});
// Consentimento só é conhecido após carregar user_data. Até lá, o journal não
// persiste incidentes; a fila em memória ainda pode entregá-los ao renderer.
let runtimeJournalConsent = false;
const runtimeWorkDiagnostics = createRuntimeWorkDiagnostics({ enabled: () => runtimeJournalConsent });
windowFactory.setOperationMeasurer(runtimeWorkDiagnostics.measure);
const cpuProfileCapture = createCpuProfileCapture({
  enabled: () => runtimeJournalConsent && !isQuitting,
  appRoot: path.resolve(__dirname, ".."),
  onResult: (incident) => _emitRuntimeIncident(incident),
});

const mainErrorQueuePath = () => path.join(paths.dataDir(), "telemetry-main-errors.json");

function _readPendingMainErrors() {
  return telemetryErrorQueue.read(mainErrorQueuePath());
}

function _ackMainError(id) {
  return telemetryErrorQueue.acknowledge(mainErrorQueuePath(), id);
}

function _compactRuntimeSnapshot(details = {}) {
  let appMetrics = [];
  let gpuFeatureStatus = {};
  let windows = [];
  try {
    appMetrics = app.getAppMetrics().slice(0, 24).map((metric) => ({
      pid: metric.pid,
      process_type: metric.type,
      cpu_percent: Math.round((Number(metric.cpu?.percentCPUUsage) || 0) * 10) / 10,
      working_set_mb: Math.round((Number(metric.memory?.workingSetSize) || 0) / 1024),
      peak_working_set_mb: Math.round((Number(metric.memory?.peakWorkingSetSize) || 0) / 1024),
    }));
  } catch (_) {
    // Snapshot e best-effort; o incidente principal continua valido.
  }
  try {
    gpuFeatureStatus = app.getGPUFeatureStatus();
  } catch (_) {
    // Indisponivel antes do ready em alguns hosts.
  }
  try {
    windows = BrowserWindow.getAllWindows().slice(0, 24).map((win) => ({
      window_id: win.id,
      web_contents_id: win.webContents?.id,
      visible: win.isVisible(),
      minimized: win.isMinimized(),
      focused: win.isFocused(),
      fullscreen: win.isFullScreen(),
    }));
  } catch (_) {
    // Uma janela pode ser destruida enquanto o snapshot e montado.
  }

  const memory = process.memoryUsage();
  let updateStatus = "unknown";
  let httpStatus = null;
  let onlineVideoDiagnostics = {};
  try { updateStatus = updater.status()?.status || "unknown"; } catch (_) { /* noop */ }
  try { httpStatus = httpServer.status(); } catch (_) { /* noop */ }
  try { onlineVideoDiagnostics = onlineVideo.diagnosticSnapshot(); } catch (_) { /* noop */ }
  return {
    main_memory_rss_mb: Math.round(memory.rss / 1024 / 1024),
    main_heap_used_mb: Math.round(memory.heapUsed / 1024 / 1024),
    download_active: downloader.isDownloading(),
    presentation_active: presentationActivity.isActive(),
    update_status: updateStatus,
    http_server_running: httpStatus?.running === true,
    projection_features: windowFactory.listOpen().slice(0, 16),
    window_count: windows.length,
    windows,
    process_metrics: appMetrics,
    gpu_feature_status: gpuFeatureStatus,
    main_synchronous_operations: runtimeWorkDiagnostics.snapshot(details.main_sample_started_at_ms, details.main_sample_ended_at_ms),
    main_operation_coverage: "instrumented_window_calls",
    ...onlineVideoDiagnostics,
  };
}

function _deliverRuntimeIncident(incident, preferredTarget = null) {
  const affectedId = Number.isInteger(incident?.web_contents_id)
    ? incident.web_contents_id
    : null;
  let allWindows = [];
  try { allWindows = BrowserWindow.getAllWindows(); } catch (_) { /* noop */ }
  const candidates = [
    preferredTarget,
    mainWindow?.webContents?.id !== affectedId ? mainWindow : null,
    ...allWindows.filter((win) => win.webContents?.id !== affectedId),
    mainWindow,
  ].filter(Boolean);
  const visited = new Set();
  for (const target of candidates) {
    const webContents = target.webContents || target;
    const id = webContents?.id;
    if (!Number.isInteger(id) || visited.has(id) || !runtimeTelemetryReady.has(id)) continue;
    visited.add(id);
    if (safeSend(target, "telemetry:runtime-incident", incident)) return true;
  }
  return false;
}

function _flushPendingRuntimeIncidents(preferredTarget = null) {
  if (!pendingRuntimeIncidents.length) return;
  const remaining = [];
  for (const incident of pendingRuntimeIncidents.splice(0)) {
    if (!_deliverRuntimeIncident(incident, preferredTarget)) remaining.push(incident);
  }
  pendingRuntimeIncidents.push(...remaining.slice(-20));
}

function _emitRuntimeIncident(incident) {
  incident = { ...incident, ...cpuProfileCapture.handleIncident(incident) };
  const level = incident?.severity === "fatal" || incident?.severity === "error"
    ? "error"
    : incident?.incident_type === "cpu_profile_window" ? "info" : "warn";
  console[level]("[runtime-health]", {
    incident_type: incident?.incident_type,
    incident_status: incident?.incident_status,
    incident_id: incident?.incident_id,
    window_role: incident?.window_role,
    feature: incident?.feature,
    duration_ms: incident?.duration_ms,
    reason: incident?.reason,
  });
  // O backup local é raro e assíncrono: nunca espera disco/OneDrive no monitor
  // do event loop. O schema fechado do journal descarta rota, URL e título.
  if (runtimeJournalConsent) {
    void runtimeIncidentJournal.append(incident).catch((error) => {
      console.warn("[runtime-health] journal falhou:", error?.message || error);
    });
  }
  if (_deliverRuntimeIncident(incident)) return;
  pendingRuntimeIncidents.push(incident);
  if (pendingRuntimeIncidents.length > 20) pendingRuntimeIncidents.shift();
}

const runtimeHealth = createRuntimeHealthMonitor({
  emitIncident: _emitRuntimeIncident,
  getRuntimeSnapshot: _compactRuntimeSnapshot,
  getChildProcessContext: (details) => downloader.getChildProcessContext(details),
  onEventLoopSample: (sample) => cpuProfileCapture.observeEventLoopSample(sample),
  isAppHidden: () => BrowserWindow.getAllWindows()
    .every((win) => win.isDestroyed() || win.isMinimized() || !win.isVisible()),
});
onlineVideo.setStreamFailureReporter((failure) => {
  _emitRuntimeIncident({
    diagnostic_schema_version: 1,
    incident_id: randomUUID(),
    app_instance_id: runtimeHealth.appInstanceId,
    incident_type: "online_video_progressive_failure",
    incident_status: "detected",
    severity: "error",
    observed_at: new Date().toISOString(),
    window_role: "main",
    feature: "online_video",
    last_stream_failure: failure,
  });
});
// Esperas entre sondagens depois de acordar: o Wi-Fi costuma voltar em segundos.
const RESUME_PROBE_DELAYS_MS = [1000, 3000, 7000, 15000];
let _resumeProbeRun = 0;

/**
 * Ao acordar ou desbloquear a tela, as requisições dos primeiros segundos
 * falham com o Wi-Fi ainda reconectando, e o indicador ficava preso em "sem
 * internet". Ignora essas falhas, sonda até a rede responder e reenvia o
 * estado a todas as janelas, mesmo sem mudança, para quem contou falhas
 * por conta própria acertar o passo.
 */
async function recheckNetworkAfterWake() {
  const run = ++_resumeProbeRun;
  netHealth.holdFailures(RESUME_PROBE_DELAYS_MS.reduce((a, b) => a + b, 0) + 5000);
  for (const delay of RESUME_PROBE_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (run !== _resumeProbeRun) return;
    const result = await downloader.checkConnection().catch(() => ({ ok: false }));
    if (run !== _resumeProbeRun) return;
    if (result?.ok) {
      netHealth.report(true, "resume-probe");
      break;
    }
  }
  const estado = netHealth.status();
  for (const win of BrowserWindow.getAllWindows()) safeSend(win, "net:status", estado);
}

const handleSystemResume = () => {
  cpuProfileCapture.cancel();
  runtimeHealth.noteSystemResume();
  void recheckNetworkAfterWake();
};
const handleScreenUnlock = () => void recheckNetworkAfterWake();
windowFactory.setWindowObserver((win, context) => runtimeHealth.watchWindow(win, context));

/*
 * A projeção caiu na tela de login do Canva.
 *
 * É a verdade absoluta sobre a sessão do site: o `view_url` é de um design
 * privado e o site não deixou passar. Duas reações — zerar o selo da tela de
 * Integrações (que, sem isso, continuaria verde) e avisar a janela do app,
 * porque a de projeção não tem preload para ouvir nada.
 *
 * Só na transição e só do principal: o espelho carrega a MESMA URL, e dois
 * avisos virariam dois alertas para o mesmo fato.
 */
const _siteNaParede = new Map();
windowFactory.setSiteNavigationListener((_win, { feature, url }) => {
  const parede = ehPaginaDeLogin(url);
  if (_siteNaParede.get(feature) === parede) return;
  _siteNaParede.set(feature, parede);
  if (!parede) return;
  canva.setWebSession(false);
  if (feature !== "site") return;
  const payload = { url };
  for (const w of BrowserWindow.getAllWindows()) safeSend(w, "site:login-wall", payload);
});

/* -------------------------------------------------------------------------
 * Loader de projeção de Site
 *
 * A janela de Site é externa: ela só aparece no `did-finish-load`, e no Canva
 * ainda falta o gesto de apresentação + a espera de os controles sumirem. Sem
 * cobertura, o operador via a página "chegando" no telão — tela branca, barra
 * de ferramentas, botão de apresentação — no meio da congregação.
 *
 * Ciclo:
 *   renderer abre site_loader → site → [site_loader_return → site_return]
 *   renderer chama `site-loader:aguardar`  ← diz QUais janelas existem
 *   main espera cada uma ficar pronta      ← carregada; no Canva, também
 *                                             apresentada e com controles sumidos
 *   main manda {pronto:true} para OS DOIS loaders ao mesmo tempo
 *   loaders dão fade (CSS, o `fade_duration` da Projeção de Fundo) → main
 *     fecha os dois depois que o fade cabe inteiro
 *
 * Duas proteções, porque um loader que não sai deixa a tela presa na frente da
 * congregação: timeout de segurança e o fechamento da projeção (que também
 * fecha os loaders).
 * ---------------------------------------------------------------------- */
const SITE_FEATURES = ["site", "site_return"];
const SITE_LOADER_FEATURES = ["site_loader", "site_loader_return"];
const LOADER_FECHAR_MS = 550;
const LOADER_TIMEOUT_MS = 20000;

/**
 * Quanto tempo o loader fica na tela depois do aviso de saída.
 *
 * O loader dá o fade em CSS com o `fade_duration` da Projeção de Fundo, e o
 * fade_visible tem de caber inteiro antes da janela sumir — senão um fade
 * configurado em 2 s seria cortado aos 550 ms e o conteúdo de baixo apareceria
 * no meio. A folga é o que dá para o último quadro ser pintado; o piso mantém
 * o comportamento antigo quando ninguém mexeu na configuração.
 */
function _esperaFechamentoLoaderMs() {
  const configurado = Number(_walkGet(_userDataMain, "modules.background_projection.fade_duration"));
  if (!Number.isFinite(configurado) || configurado < 0) return LOADER_FECHAR_MS;
  return Math.max(LOADER_FECHAR_MS, configurado + 150);
}

/**
 * Janela de Site pronta desde que ELA NASCEU.
 *
 * Separado do `esperando` de propósito: o `did-finish-load` pode chegar antes
 * do renderer chamar `aguardar` (site em cache), e janela REUTILIZADA não
 * recarrega — sem guardar aqui, o segundo ciclo acharia uma janela que nunca
 * mais vai sinalizar.
 */
const _siteProntas = new Set();

/**
 * Resultado da apresentação do Canva, por janela: `true` entrou em tela cheia,
 * `false` não confirmou. Só janelas do Canva entram aqui.
 *
 * É o ÚNICO indicador de que o modo Site FUNCIONOU — abrir a janela não
 * garante nada, o design pode ficar no `VIEWER` sem nunca virar apresentação.
 * Nulo (mapa vazio) significa que não havia gesto a fazer: um Site de liturgia,
 * por exemplo.
 */
const _apresentacao = new Map();

const _loader = { esperando: new Set(), timer: null, fechamento: null };

/** `true` se alguma janela entrou, `false` se nenhuma confirmou, `null` se não havia Canva. */
function _resumoApresentacao() {
  const valores = [..._apresentacao.values()];
  if (!valores.length) return null;
  return valores.some((v) => v === true);
}

/** Uma janela de Site ficou pronta: marca e, se era a última pendente, avisa. */
function _sitePronto(feature) {
  if (!SITE_FEATURES.includes(feature)) return;
  _siteProntas.add(feature);
  if (!_loader.esperando.has(feature)) return;
  _loader.esperando.delete(feature);
  if (_loader.esperando.size === 0) _loaderAvisar(true);
}

/**
 * Uma janela de Site sumiu no meio da espera — alguém encerrou a projeção.
 *
 * Ela não vai mais sinalizar nada, e esperar por ela deixaria o loader cobrindo
 * a tela até o timeout de 20 s. Some da lista e libera o resto. Também tira a
 * janela de `_siteProntas`: janela fechada não é "pronta" para o próximo
 * ciclo, e manter a marca faria a próxima projeção revelar antes de carregar.
 */
function _siteSumiu(feature) {
  if (!SITE_FEATURES.includes(feature)) return;
  _siteProntas.delete(feature);
  if (!_loader.esperando.has(feature)) return;
  _loader.esperando.delete(feature);
  if (_loader.esperando.size === 0) _loaderAvisar(true);
}

/**
 * Ouvinte de `closed` por janela de Site.
 *
 * A escuta fica acesa enquanto a janela existir — é ela que tira a janela de
 * `_siteProntas` quando a projeção acaba — mas `aguardar` é chamado a cada
 * ciclo. Sem trocar o ouvinte anterior, dez projeções de Site na MESMA janela
 * (que é REAPROVEITADA) acumulariam dez escutas nela.
 */
const _siteFechamento = new Map();

function _escutarFechamento(feature) {
  const win = windowFactory.getWindow(feature);
  if (!win || win.isDestroyed()) return;
  const anterior = _siteFechamento.get(feature);
  if (anterior) anterior();
  const ouvir = () => {
    _siteFechamento.delete(feature);
    _siteSumiu(feature);
  };
  _siteFechamento.set(feature, ouvir);
  win.once("closed", ouvir);
}

/**
 * Envia o estado para as duas telas de loading.
 *
 * `false` é o início do ciclo: a janela de loader pode ter sido REUTILIZADA de
 * uma projeção anterior ainda com o fade aplicado, e ficaria invisível.
 * `true` começa o fade — as duas recebem no mesmo turno, então somem juntas.
 */
function _loaderAvisar(pronto) {
  if (_loader.timer) {
    clearTimeout(_loader.timer);
    _loader.timer = null;
  }
  /*
   * Um ciclo novo cancela o fechamento que o anterior agendou. Sem isto, o
   * loader que acabou de subir — janela REAPROVEITADA, ainda com o fade da
   * projeção anterior — fecharia no meio do ciclo novo, e a projeção apareceria
   * sem cobertura nenhuma. Precisa vir ANTES do `if (!pronto) return`: quem
   * abre um ciclo novo manda `false`.
   */
  if (_loader.fechamento) {
    clearTimeout(_loader.fechamento);
    _loader.fechamento = null;
  }
  for (const feature of SITE_LOADER_FEATURES) {
    const win = windowFactory.getWindow(feature);
    if (win && !win.isDestroyed()) {
      safeSend(win, "site-loader:pronto", {
        pronto,
        /* No início do ciclo não há resultado ainda; só o `true` interessa. */
        apresentou: pronto ? _resumoApresentacao() : null,
      });
    }
  }
  if (!pronto) return;
  _loader.fechamento = setTimeout(() => {
    _loader.fechamento = null;
    for (const feature of SITE_LOADER_FEATURES) void windowFactory.close(feature);
  }, _esperaFechamentoLoaderMs());
}

/*
 * Página do Canva pronta na projeção: clica em "Apresentar em tela cheia".
 *
 * O `view_url` abre a visualização, e sem este clique o operador precisa
 * achar o botão do canto inferior direito em toda projeção. Melhor esforço —
 * se o Canva mudar o botão, a projeção segue como está; e só para canva.com,
 * para não ficar clicando em link de liturgia aleatório.
 *
 * O `finally` é o que alimenta o loader: para o Canva a janela só conta como
 * pronta DEPOIS de `tentarApresentar`, que devolve true com a apresentação
 * confirmada e a espera de os controles sumirem já decorrida.
 */
windowFactory.setSiteReadyListener((win, { feature, url }) => {
  if (!SITE_FEATURES.includes(feature)) return;
  const ehCanva = hostCanva(url);
  const tentativa = ehCanva
    ? canva.tentarApresentar(win).catch((err) => {
        console.warn("[site-loader] apresentação falhou:", err?.message || err);
        return false;
      })
    : Promise.resolve(null);
  void tentativa.then((apresentou) => {
    if (ehCanva) _apresentacao.set(feature, apresentou);
    _sitePronto(feature);
  });
});

/**
 * O renderer já abriu TODAS as janelas deste ciclo.
 *
 * É o renderer quem declara, porque só ele sabe o que abriu: a de retorno pode
 * nem existir (opção desligada, ou ligada sem monitor de retorno). Aqui o main
 * só encontra as que existem, vê quais ainda não ficaram prontas e espera.
 */
ipcMain.handle("site-loader:aguardar", () => {
  const alvos = SITE_FEATURES.filter((feature) => !!windowFactory.getWindow(feature));
  _loader.esperando = new Set(alvos.filter((feature) => !_siteProntas.has(feature)));
/*
   * A saída com fade fecha a janela de Site e só depois avisa que pode esperar:
   * se ela morrer antes do aviso chegar, o `esperando` ficaria preso nela.
   *
   * A escuta vai em TODAS as janelas do ciclo, não só nas pendentes: é ela que
   * tira a janela de `_siteProntas` quando a projeção acaba, e uma janela que
   * carregou antes do `aguardar` nunca entra na lista de pendentes — a marca
   * sobraria e a próxima projeção revelaria antes de carregar.
   */
  for (const feature of alvos) _escutarFechamento(feature);
  _loaderAvisar(false);

  if (_loader.esperando.size === 0) {
    _loaderAvisar(true);
    return { ok: true };
  }
  _loader.timer = setTimeout(() => {
    console.warn(
      `[site-loader] timeout de ${LOADER_TIMEOUT_MS}ms sem todas as janelas prontas ` +
        `(${[..._loader.esperando].join(", ")}) — revelando mesmo assim`
    );
    _loaderAvisar(true);
  }, LOADER_TIMEOUT_MS);
  return { ok: true };
});
runtimeHealth.watchApp(app);
runtimeHealth.start();
bootTimeline.mark("monitor_start");

// Encaminha falhas do processo principal para o renderer enquanto ele ainda
// está vivo. O monitor não altera o comportamento padrão do Node após uma
// exceção não tratada, mas permite registrar o diagnóstico antes do crash.
function reportMainProcessError(source, error) {
  const id = randomUUID();
  const payload = {
    id,
    source,
    name: String(error?.name || "Error"),
    message: String(error?.message || error),
    stack: error?.stack ? String(error.stack).slice(0, 20_000) : undefined,
    at: new Date().toISOString(),
  };
  // O renderer pode estar travado ou o processo pode morrer antes de o IPC
  // chegar. A fila permite enviar o stack no próximo boot e evita perda muda
  // justamente no caso mais importante: uncaughtException.
  telemetryErrorQueue.enqueue(mainErrorQueuePath(), payload);
  safeSend(mainWindow, "telemetry:main-error", payload);
  console.error(`[${source}]`, payload.message);
}

process.on("uncaughtExceptionMonitor", (error) => reportMainProcessError("electron.uncaught_exception", error));
process.on("unhandledRejection", (reason) => reportMainProcessError("electron.unhandled_rejection", reason));

// ---------------------------------------------------------------------------
// Revelação da janela principal
// ---------------------------------------------------------------------------

/**
 * Prazo para o renderer avisar que montou. Esgotado, a janela aparece de
 * qualquer jeito: uma tela feia é melhor que um app que não abre.
 */
const REVEAL_FALLBACK_MS = 10000;

/** @type {NodeJS.Timeout | null} */
let _revealTimer = null;

/**
 * Mostra a janela principal e retira o splash, no mesmo instante.
 *
 * A janela nasce oculta e espera o "app:ready" que o renderer manda depois de
 * montar a UI. O sinal óbvio — "ready-to-show" — não serve: ele avisa que o
 * documento pintou o primeiro frame, e nesse ponto o Vue ainda está subindo,
 * então o que aparecia era o fundo vazio do index.html. O splash saía junto,
 * e sobrava uma tela preta entre ele e o app.
 */
function revealMainWindow() {
  if (_revealTimer) {
    clearTimeout(_revealTimer);
    _revealTimer = null;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    if (backgroundWindows) mainWindow.showInactive();
    else mainWindow.show();
  }
  splash.close();
}

function _trayIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "public", "ico", "favicon-32x32.png")
    : path.join(__dirname, "..", "public", "ico", "favicon-32x32.png");
}

/**
 * Mantém um caminho explícito para sair quando a janela principal está em
 * segundo plano por causa de uma projeção. A bandeja é criada só no Windows:
 * no macOS o Dock é o ponto nativo de reabertura e no Linux o gerenciador de
 * janelas já oferece o item minimizado.
 */
function createAppTray() {
  if (process.platform !== "win32" || appTray) return;

  try {
    let icon = nativeImage.createFromPath(_trayIconPath());
    if (icon.isEmpty()) icon = nativeImage.createEmpty();
    appTray = new Tray(icon);
    appTray.setToolTip("LouvorJA Violin");
    appTray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Abrir LouvorJA Violin", click: () => focusMainWindow() },
        { type: "separator" },
        { label: "Encerrar LouvorJA Violin", click: () => quitApplication() },
      ])
    );
    appTray.on("click", () => focusMainWindow());
    appTray.on("double-click", () => focusMainWindow());
    console.info("[lifecycle] Bandeja do Windows criada.");
  } catch (error) {
    // A bandeja é um mecanismo de recuperação, não pode impedir o app de
    // iniciar caso o shell não aceite o ícone ou o ambiente não tenha tray.
    appTray = null;
    console.warn("[lifecycle] Bandeja do Windows indisponível:", error?.message || error);
  }
}

function quitApplication() {
  isQuitting = true;
  cpuProfileCapture.cancel();
  console.info("[lifecycle] Encerramento solicitado pela bandeja.");
  try { windowFactory.closeAll(); } catch (error) {
    console.warn("[lifecycle] Falha ao fechar projeções antes de sair:", error?.message || error);
  }
  app.quit();
}

// ---------------------------------------------------------------------------
// Inicialização da janela principal
// ---------------------------------------------------------------------------

function createWindow() {
  const preloadPath = path.join(__dirname, "preload.cjs");
  const prodHtmlPath = path.join(paths.webBuild(), "index.html");

  console.log("[LouvorJA] Iniciando...");
  console.log("[LouvorJA] Modo:", isDev ? "desenvolvimento" : "produção");
  console.log("[LouvorJA] Electron:", process.versions.electron);
  console.log("[LouvorJA] Node:", process.versions.node);
  console.log("[LouvorJA] Chromium:", process.versions.chrome);
  if (isDev) {
    console.log("[LouvorJA] Dev server:", DEV_URL);
  } else {
    console.log("[LouvorJA] Build:", prodHtmlPath);
    console.log("[LouvorJA] userData:", paths.userData());
  }

  mainWindow = runtimeWorkDiagnostics.measure("main_window.construct", { feature: "main" }, () => createMainWindow(DEV_URL, prodHtmlPath, preloadPath, windowStateStore));
  runtimeHealth.watchWindow(mainWindow, { window_role: "main", feature: "main", route: "/" });

  // Fechar a janela principal durante uma projeção não pode destruir a fonte
  // de estado que alimenta as janelas auxiliares. No Windows mantemos o item
  // visível na barra de tarefas; no macOS escondemos a janela para preservar o
  // comportamento esperado do Dock. O menu da bandeja oferece o encerramento
  // real quando o operador terminar o culto.
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    const projections = windowFactory.listOpen();
    if (!projections.length) return;

    event.preventDefault();
    if (process.platform === "darwin") mainWindow.hide();
    else if (!mainWindow.isMinimized()) mainWindow.minimize();
    console.info("[lifecycle] Janela principal mantida em segundo plano:", projections);
  });

  // ⌘W / Ctrl+W fecha a aba, nunca o programa de uma vez: ver closeTabKey.js.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    const script = closeTabKeyScript(input, process.platform);
    if (script === null) return;
    event.preventDefault();
    if (!script) return;
    mainWindow.webContents
      .executeJavaScript(script)
      .catch(() => { /* janela recarregando ou destruída */ });
  });

  // Recarregar a página derruba o listener do renderer; até ele voltar a
  // avisar que está pronto, o que chegar precisa ficar na fila.
  mainWindow.webContents.on("did-start-loading", () => {
    fileOpenQueue.reset();
    presentationActivity.setSource("media_playback", false);
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    presentationActivity.setSource("media_playback", false);
    reportMainProcessError(
      "electron.render_process_gone",
      new Error(`${details.reason || "unknown"}:${details.exitCode ?? ""}`),
    );
  });

  if (_revealTimer) clearTimeout(_revealTimer);
  _revealTimer = setTimeout(revealMainWindow, REVEAL_FALLBACK_MS);

  // Se o documento não carregou, o "app:ready" não vem — e esperar o prazo
  // inteiro só atrasaria o que o operador tem de ver de qualquer jeito.
  mainWindow.webContents.on("did-fail-load", (_e, _code, _desc, _url, isMainFrame) => {
    if (isMainFrame) revealMainWindow();
  });

  // DevTools na janela principal. Não abre sozinho nem em dev: quem quer o
  // console liga em "Opções do Desenvolvedor" (options.dev.devtools_main_window),
  // usa LJ_DEVTOOLS=1 ou o atalho. A preferência salva vale também em produção.
  const devOpt = _userDataMain?.options?.dev?.devtools_main_window;
  const openDevTools = devOpt == null ? process.env.LJ_DEVTOOLS === "1" : devOpt === true;
  if (openDevTools) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }

  mainWindow.on("closed", () => {
    presentationActivity.setSource("media_playback", false);
    const projections = windowFactory.listOpen();
    mainWindow = null;
    try { httpServer.setMainWindow(null); } catch (_) { /* noop */ }
    try { windowFactory.setMainWindow(null); } catch (_) { /* noop */ }

    // Se o sistema fechar a janela sem entregar o evento cancelável (por
    // exemplo, uma falha do renderer ou encerramento pelo shell), não deixe
    // as projeções órfãs nem o lock de instância sem uma janela recuperável.
    if (!isQuitting && projections.length && app.isReady()) {
      console.warn("[lifecycle] Janela principal fechada durante projeção; recriando.", projections);
      setTimeout(() => {
        if (!isQuitting && !mainWindow) {
          try { createWindow(); } catch (error) {
            console.error("[lifecycle] Falha ao recuperar janela principal:", error);
          }
        }
      }, 100);
    }
  });

  // D6 — Registrar janela principal no módulo de atalhos globais
  shortcuts.setMainWindow(mainWindow);

  // HTTP server — o diálogo de aprovação de dispositivos é enviado para a
  // janela principal. Precisa ser re-registrada sempre que a janela é
  // (re)criada (boot e reabertura pelo dock no macOS).
  try { httpServer.setMainWindow(mainWindow); } catch (_) { /* noop */ }

  // D4 — Registrar janela principal no windowFactory: janelas auxiliares
  // (projeção/operador/retorno) devolvem o foco à main após abrir.
  windowFactory.setMainWindow(mainWindow);

  // D8 — Registrar janela principal no updater e inicializar (dev e prod)
  // As opções (useBeta/autoDownload) são sempre lidas das preferências
  // persistidas e aplicadas ao updater no boot. Assim o check ao iniciar
  // (disparado pelo renderer) usa o mesmo estado que o botão "Verificar"
  // do menu Atualizações — sem duplicar o fluxo.
  updater.setMainWindow(mainWindow);
  {
    // Lê as opções da tela Atualizações (persistidas em user_data).
    // O check ao iniciar NÃO roda aqui — o renderer (Shell.vue) dispara o
    // check no boot para poder mostrar o dialog quando encontrar versão nova.
    const opts = _userDataMain?.options || {};
    // Pré-versões: padrão ligado numa beta, desligado numa estável, e desligado de
    // novo ao chegar numa estável vindo de uma beta (updateChannel.js).
    const { useBeta, persist } = updateChannel.resolveUseBeta({
      currentVersion: app.getVersion(),
      lastRunVersion: updateChannel.readLastRunVersion(paths.bootstrapDir()),
      saved: opts.use_beta_updates,
    });
    if (persist) {
      _walkSet(_userDataMain, "options.use_beta_updates", useBeta);
      void _persistUserDataFromMain("options.use_beta_updates").catch(() => {});
    }
    updateChannel.writeLastRunVersion(paths.bootstrapDir(), app.getVersion());
    console.info("[main] updater.init → isPackaged:", app.isPackaged, "| useBeta:", useBeta, "| options:", JSON.stringify(opts));
    updater.init({
      channel: "latest",
      autoCheck: false,
      // Ligado por padrão; só um "não" salvo desliga (updateChannel.js).
      autoDownload: updateChannel.resolveAutoDownload(opts.auto_download_updates),
      useBeta,
    });
  }

  // Encaminha erros/warnings do renderer para o terminal. Em produção fica
  // disponível de forma explícita com LJ_LOGS=1; quando o exe foi chamado de
  // um CMD/PowerShell, liga automaticamente para facilitar diagnóstico da
  // instalação da igreja. A preferência do menu continua podendo desligar.
  const logsPreference = _userDataMain?.options?.dev?.logs_terminal;
  const logsEnabled = diagnosticLogsRequested
    || (isDev && logsPreference !== false)
    || ((process.stdout?.isTTY || process.stderr?.isTTY) && logsPreference !== false)
    || logsPreference === true;
  configureLogForwarding(mainWindow, logsEnabled);

  console.log("[LouvorJA] Logs do renderer:", logsEnabled ? "ativos" : "desligados", "(--lj-logs ou LJ_LOGS=1 para forçar)");

  console.log("[LouvorJA] Janela principal criada.");
}

// ---------------------------------------------------------------------------
// Lifecycle da Electron app
// ---------------------------------------------------------------------------

// Permite autoplay de vídeos (YouTube embarcado) sem gesto do usuário
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// No Windows o Chromium para de pintar a janela que julga coberta, e
// `backgroundThrottling: false` não impede isso. Na telemetria de out/2026, 34
// slides da projeção levaram ~1 s (985–1.015 ms) entre atualizar a tela e pintar,
// todos em /projection no Windows e nenhum no macOS ou Linux. A projeção e a
// captura do OBS precisam pintar mesmo com outra janela por cima.
if (process.platform === "win32") {
  app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
}

// Placa de vídeo dedicada no PC de mesa e integrada no notebook (gpuPreference.js).
const gpuPreference = require("./main/gpuPreference.js");
const _gpuChoice = gpuPreference.apply(app, paths.bootstrapDir());

// ---------------------------------------------------------------------------
// Linux — Forçar X11 e desabilitar sandbox
// ---------------------------------------------------------------------------
// O Ubuntu entrega sessão Wayland por padrão, e lá o Chromium não põe uma
// janela num monitor escolhido: o protocolo não deixa o cliente saber nem
// definir a própria posição. Medido no Ubuntu 24.04 com dois monitores — a
// projeção abria em tela cheia SOBRE a tela do operador, com o app relatando
// "resolvido" para o Monitor 2, e o projetor no papel de parede. A área útil
// também vinha igual aos limites da tela, jogando a janela principal para
// debaixo da barra do GNOME.
//
// Quem resolve é `--ozone-platform=x11`, que precisa vir da LINHA DE COMANDO:
// quando este arquivo é avaliado, a plataforma gráfica já foi escolhida.
// Ele mora no atalho .desktop, via `executableArgs` do electron-builder, e no
// lançador de desenvolvimento. Nem `--ozone-platform-hint=x11` nem
// `appendSwitch` daqui têm efeito — os dois foram medidos.
//
// O --no-sandbox é necessário para AppImage (ambiente isolado sem capabilities).
if (process.platform === "linux") {
  if (process.env.WAYLAND_DISPLAY && !app.commandLine.hasSwitch("ozone-platform")) {
    console.warn(
      "[LouvorJA] Sessão Wayland sem --ozone-platform=x11: a projeção pode abrir no monitor errado."
    );
  }
  app.commandLine.appendSwitch("no-sandbox");
}

// ---------------------------------------------------------------------------
// Monitores — migração v2 e ponte com o user_data vivo
// ---------------------------------------------------------------------------

/** Persiste `_userDataMain` e avisa as janelas abertas. */
function _persistUserDataFromMain(path) {
  const persistence = userStore.write("user_data", _userDataMain);
  persistence.catch((e) => {
    console.warn("[main] Falha ao persistir user_data:", e?.message || e);
  });
  const payload = { path, value: _walkGet(_userDataMain, path) };
  for (const w of BrowserWindow.getAllWindows()) {
    safeSend(w, "userdata:patch", payload);
  }
  return persistence;
}

function _walkGet(obj, path) {
  return String(path).split(".").reduce((cur, key) => (cur == null ? cur : cur[key]), obj);
}

/**
 * Migra as preferências de monitor para o formato v2 e promove as pendências.
 *
 * Roda depois do `screen` estar disponível e ANTES de qualquer janela de
 * projeção abrir, para que elas já usem o resolvedor novo.
 */
async function _bootstrapMonitorConfig() {
  // O algoritmo de identidade é ESM (compartilhado com o renderer); carregar
  // antes de qualquer janela de projeção abrir.
  await monitorIdentity.init();

  const bridge = {
    getUserData: () => _userDataMain,
    saveUserData: () => _persistUserDataFromMain("options.displays"),
    // Onde o operador está trabalhando. Projeção e Retorno usam isso para não
    // ocupar essa tela no lugar de um monitor que sumiu — ver
    // `_substituiTelaDoOperador` em monitorConfig.js.
    getOperatorDisplay: () =>
      mainWindow && !mainWindow.isDestroyed()
        ? screen.getDisplayMatching(mainWindow.getBounds())
        : null,
  };
  displays.configure(bridge);
  displayManager.init(bridge);

  try {
    const prefs = userStore.read("monitor_prefs") || {};
    // A UI e o resolvedor usam IDs únicos e ordem geométrica. Migração e
    // promoção precisam receber exatamente o mesmo retrato dos monitores.
    const connected = displays.connected();
    const alreadyV2 = !!monitorConfig.getConfig(_userDataMain);

    if (!alreadyV2 && Object.keys(prefs).length > 0) {
      // Backup antes da primeira escrita. `monitor_prefs` em si nunca é
      // alterado nem apagado, então um build antigo continua funcionando.
      try {
        if (!userStore.read("monitor_prefs_bak_v1")) {
          await userStore.write("monitor_prefs_bak_v1", prefs);
        }
      } catch (e) {
        console.warn("[monitors] Backup do formato antigo falhou:", e?.message || e);
      }
    }

    const migration = monitorConfig.migrateIfNeeded({
      userData: _userDataMain, prefs, connected,
    });
    if (migration.error) {
      console.warn("[monitors] Migração falhou, usando resolvedor antigo:", migration.error.message);
    }

    const reconciliation = monitorConfig.reconcile({ userData: _userDataMain, connected });
    if (migration.changed || reconciliation.changed) {
      await _persistUserDataFromMain("options.displays");
    }

    const config = monitorConfig.getConfig(_userDataMain);
    if (config) {
      const states = Object.entries(config.roles).map(([role, entry]) => `${role}=${entry.state}`);
      console.log(
        `[monitors] ${connected.length} monitor(es); papéis: ${states.join(", ")}` +
        (reconciliation.promoted.length ? `; promovidos: ${reconciliation.promoted.join(", ")}` : "")
      );
    }
  } catch (e) {
    console.warn("[monitors] Bootstrap falhou:", e?.message || e);
  }
}

app.whenReady().then(async () => {
  bootTimeline.mark("app_ready");
  // Vale a partir da próxima abertura; longe da abertura atual para não disputar CPU.
  setTimeout(() => gpuPreference.detect(paths.bootstrapDir()), 60_000).unref?.();
  powerMonitor.on("resume", handleSystemResume);
  powerMonitor.on("unlock-screen", handleScreenUnlock);
  if (backgroundWindows && process.platform === "darwin") app.dock?.hide();
  // Antes de qualquer trabalho: entre o clique no ícone e a janela existir há
  // bootstrap de monitores, limpeza de cache e a subida do servidor HTTP, e
  // nada disso dá sinal de vida ao operador.
  splash.show(_userDataMain);

  // Atualizou o app: tenta renovar os JSONs, mas conserva a cópia offline.
  // Falha aqui não pode travar o boot.
  try {
    await jsonCache.expireOnAppUpdate(app.getVersion());
  } catch (e) {
    console.warn("[main] Falha ao expirar o cache de JSON na atualização:", e?.message || e);
  }

  // A identificação de monitores e a limpeza dos caches de desenvolvimento
  // são independentes. Em máquinas lentas não faz sentido somar os dois
  // tempos, e o executável empacotado nem usa Service Worker: sua origem é
  // `louvorja://`, não o servidor PWA/dev.
  const monitorBootstrap = _bootstrapMonitorConfig();
  const devCacheCleanup = isDev
    ? session.defaultSession
        .clearStorageData({ storages: ["serviceworkers", "cachestorage"] })
        .catch((e) => {
          console.warn("[main] Falha ao limpar SW/caches:", e?.message || e);
        })
    : Promise.resolve();
  await Promise.all([monitorBootstrap, devCacheCleanup]);

  // Dock icon no macOS — SÓ em dev, onde não há bundle e o Dock mostraria o
  // ícone genérico do Electron. Em produção o bundle já inclui o catálogo
  // do Icon Composer e o .icns de compatibilidade; sobrescrevê-lo aqui
  // trocaria o ícone assim que o app abrisse.
  // `dock.setIcon` desenha o bitmap cru, sem o recorte que o macOS aplica ao
  // ícone do bundle. O icon-mac.png traz a placa desenhada para o Dock em dev;
  // os efeitos dinâmicos das camadas só existem no bundle de produção.
  if (isDev && process.platform === "darwin" && app.dock) {
    try {
      const iconPath = path.join(__dirname, "..", "build", "icon-mac.png");
      const { nativeImage } = require("electron");
      const img = nativeImage.createFromPath(iconPath);
      if (!img.isEmpty()) app.dock.setIcon(img);
    } catch (e) {
      console.warn("[LouvorJA] Falha ao definir dock icon:", e?.message || e);
    }
  }

  // D2 — Instalar handler do protocolo louvorja://
  protocolModule.handle();

  // Restos de downloads de vídeo interrompidos há mais de um dia viram lixo.
  onlineVideo.init().catch((e) => {
    console.warn("[onlineVideo] limpeza de parciais falhou:", e?.message || e);
  });

  // O embed do YouTube recusa (erro 153) quem não envia um Referer https.
  youtubeReferer.install(session.defaultSession, require("../package.json").homepage);

  // CSP via headers (defense-in-depth) apenas para dev / HTTP.
  // Em prod, CSP é gerenciado pelo protocol handler (protocol.js) que
  // inspeciona o hash da URL e relaxa para janelas de projeção de vídeo.
  // Em dev, libera 'unsafe-inline'/'unsafe-eval' para o HMR do Vite e
  // YouTube IFrame API (que usa http://localhost:5002, origem HTTP real).
  if (isDev) {
    const DEV_CSP = buildCsp("dev-desktop");
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [DEV_CSP],
        },
      });
    });
  }

  // D5 — Inicia o servidor HTTP no boot, antes de qualquer janela, para que
  // Controle Remoto, transmissão OBS/vMix e dispositivos autorizados já
  // estejam disponíveis sem o usuário precisar ligar nada. As janelas do
  // Electron NÃO dependem dele: em produção carregam por louvorja://app
  // (windowFactory.js), origem fixa que resolve BroadcastChannel e a IFrame
  // API do YouTube por conta própria (a hipótese de que o YouTube exigia
  // origem HTTP não se confirmou em teste — ver docs/architecture.md).
  // O usuário pode desabilitar rotas externas (SSE, API, aliases Delphi) via
  // httpServer:setExternalRoutes; o servidor em si nunca para sozinho —
  // desligá-lo pela UI derruba Controle Remoto, transmissão OBS/vMix e
  // dispositivos autorizados.
  try {
    const cfg = userStore.read("config") || {};
    await httpServer.start({
      port: cfg.httpServer?.port || 7070,
      mainWindow: null, // will be set after createWindow
    });
    // Guarda a porta no windowFactory — hoje sem uso: janelas de produção
    // carregam por louvorja://app, não por HTTP (ver comentário acima).
    const srvStatus = httpServer.status();
    if (srvStatus?.port) windowFactory.setHttpPort(srvStatus.port);
    // Aplica preferência de rotas externas salva (default: true)
    const externalEnabled = cfg.httpServer?.externalRoutesEnabled !== false;
    httpServer.setExternalRoutesEnabled(externalEnabled);
  } catch (e) {
    // Falha fatal: nenhuma porta disponível no range → avisa e fecha o app.
    if (e && e.portExhausted) {
      await dialog.showMessageBox({
        type: "error",
        title: "LouvorJA Violin",
        message: "Não foi possível iniciar o aplicativo.",
        detail: "Não foi possível reservar uma porta no computador. Feche o aplicativo e tente novamente.",
        buttons: ["OK"],
      });
      app.exit(1);
      return; // encerra o boot — nada mais roda
    }
    // As janelas carregam por louvorja:// de qualquer forma; sem o servidor o
    // que se perde são as rotas que o OBS consome.
    console.warn("[main] HTTP server não disponível:", e.message);
  }

  bootTimeline.mark("window_create");
  createWindow();
  bootTimeline.mark("window_created");
  appBootstrapped = true;
  createAppTray();
  // A janela principal já se registra no HTTP server dentro de createWindow().

  // macOS: reabrir janela quando o ícone do dock for clicado. Não usamos
  // getAllWindows() aqui: uma projeção aberta conta como janela e deixava o
  // Dock sem recriar a janela principal.
  app.on("activate", () => {
    if (!focusMainWindow()) {
      console.warn("[lifecycle] activate sem janela principal disponível.");
    }
  });

  // Aplicar preferências privadas de cache e a fonte opcional do Classic.
  try {
    const storageCfg = userStore.read("storage") || {};
    if (typeof storageCfg.autoCache === "boolean") {
      protocolModule.setAutoCacheEnabled(storageCfg.autoCache);
    }
    aplicarAcervoClassico(storageCfg);
  } catch (e) {
    console.warn("[main] Falha ao aplicar storage config:", e.message);
  }

  // D6 — Atalhos globais se configurados.
  try {
    const cfg = userStore.read("config") || {};
    if (cfg.shortcuts?.globalEnabled) {
      shortcuts.enable();
    }
  } catch (_) { /* ignore */ }

  // S2 — Quota: roda auto-limpeza ao iniciar se houver limite configurado.
  try {
    const storageCfg = userStore.read("storage") || {};
    if (storageCfg.maxBytes && storageCfg.maxBytes > 0) {
      storage.enforceQuota(storageCfg.maxBytes).catch(() => {});
    }
  } catch (_) { /* ignore */ }
});

// Fechar a app quando todas as janelas forem fechadas (exceto macOS)
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// D5 — Parar servidor HTTP e confirmar persistencia antes de quit. O Electron
// nao aguarda uma callback async de before-quit por conta propria: o primeiro
// evento e cancelado, e um segundo app.quit() e liberado depois dos flushes.
app.on("before-quit", (event) => {
  // O listener de close da janela principal usa esta flag para diferenciar um
  // encerramento explícito de um clique acidental no X durante projeção.
  isQuitting = true;
  cpuProfileCapture.cancel();

  if (quitFlushComplete) return;
  event.preventDefault();
  if (quitFlushStarted) return;
  quitFlushStarted = true;
  let downloadShutdownComplete = false;

  void (async () => {
    // Coloca o snapshot final na fila antes de flush(), sem fazer I/O sincrono.
    if (Object.keys(_userDataMain || {}).length > 0) {
      const favCount = Array.isArray(_userDataMain?.favorites)
        ? _userDataMain.favorites.length
        : 0;
      console.log("[before-quit] Sincronizando user_data:", {
        keys: Object.keys(_userDataMain),
        favCount,
      });
      _flushUserData();
    }

    // OneDrive/antivirus podem manter um handle preso por tempo indefinido.
    // Esperamos o bastante para o retry normal, mas nunca transformamos o
    // encerramento do app em outro travamento. As Promises continuam
    // best-effort ate o Electron efetivamente sair.
    let flushTimeout = null;
    const persistence = await Promise.race([
      Promise.allSettled([userStore.flush(), docStore.flush(), runtimeIncidentJournal.flush()]).finally(() => {
        if (flushTimeout) clearTimeout(flushTimeout);
      }),
      new Promise((resolve) => {
        flushTimeout = setTimeout(() => {
          resolve([{
            status: "rejected",
            reason: new Error("timeout de 10s ao sincronizar storage"),
          }]);
        }, 10_000);
        flushTimeout.unref?.();
      }),
    ]);
    for (const result of persistence) {
      if (result.status === "rejected") {
        console.warn("[before-quit] Falha ao sincronizar storage:", result.reason?.message || result.reason);
      }
    }
    if (persistence.every((result) => result.status === "fulfilled")) {
      console.log("[before-quit] user_data sincronizado com sucesso");
    }

    // Um yt-dlp em andamento seguiria baixando (e segurando o vídeo) depois do app
    // fechar. Vídeos e acervo usam processos utilitários separados e encerram juntos.
    // O lease de escrita só termina depois que o downloader saiu: falha de
    // encerramento dele mantém o main e o lease vivos.
    await Promise.all([onlineVideo.shutdown(), downloader.shutdown()]);
    downloadShutdownComplete = true;

    try {
      await httpServer.stop();
    } catch (e) {
      console.warn("[before-quit] Falha ao parar servidor HTTP:", e?.message || e);
    }
  })()
    .catch((e) => {
      console.warn("[before-quit] Falha durante encerramento:", e?.message || e);
      if (!downloadShutdownComplete) {
        dialog.showErrorBox("Não foi possível encerrar o LouvorJA", "O aplicativo foi mantido aberto para proteger os arquivos em uso pelo download. " + (e?.message || "Aguarde e tente fechar novamente."));
      }
    })
    .finally(() => {
      if (!downloadShutdownComplete) {
        quitFlushStarted = false;
        isQuitting = false;
        downloader.resumeAfterShutdownFailure();
        return;
      }
      quitFlushComplete = true;
      app.quit();
    });
});

// D6 — Desregistrar atalhos globais ao fechar (obrigatório no Electron)
app.on("will-quit", () => {
  powerMonitor.removeListener("resume", handleSystemResume);
  powerMonitor.removeListener("unlock-screen", handleScreenUnlock);
  runtimeHealth.stop();
  cpuProfileCapture.cancel();
  shortcuts.disable();
  powerBlocker.stop();
  // Os downloads já encerraram no before-quit; solta o lease de escrita antes
  // de o processo sair para um restart rápido não encontrar a pasta ocupada.
  try { storageAccess.release(); } catch (error) {
    console.warn("[storage] Falha ao liberar o lease de escrita:", error?.message || error);
  }
  if (appTray) {
    try { appTray.destroy(); } catch (_) { /* ignore */ }
    appTray = null;
  }
});

// ---------------------------------------------------------------------------
// IPC handlers básicos (D0)
// ---------------------------------------------------------------------------

// Handler de ping — útil para debug e para verificar que o IPC está funcional
ipcMain.handle("app:ping", () => {
  return {
    status: "ok",
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
  };
});

// Handler para obter informações de ambiente — usado pelo Platform.js
ipcMain.handle("app:info", () => {
  return {
    isPackaged: app.isPackaged,
    isDev,
    version: app.getVersion(),
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    userData: paths.userData(),
    appPath: paths.appRoot(),
  };
});

// Diagnóstico explícito do renderer. O console-message do Chromium cobre
// apenas warn/error (e pode estar desativado no build de produção); este canal
// leva o estado do PostHog ao mesmo terminal que iniciou o executável. O
// payload é validado aqui porque atravessa IPC, mesmo vindo do nosso preload.
ipcMain.on("telemetry:renderer-log", (_event, payload) => {
  if (!payload || typeof payload !== "object") return;
  const level = ["trace", "debug", "info", "warn", "error", "fatal"].includes(payload.level)
    ? payload.level
    : "info";
  const message = typeof payload.message === "string"
    ? payload.message.slice(0, 500)
    : "diagnóstico sem mensagem";
  let details = "";
  if (payload.details && typeof payload.details === "object") {
    try {
      details = ` ${JSON.stringify(payload.details).slice(0, 4000)}`;
    } catch (_) {
      details = " [detalhes não serializáveis]";
    }
  }
  const line = `[renderer:telemetry:${level}] ${message}${details}`;
  if (level === "error" || level === "fatal") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
});

// Heartbeats permanecem somente em memoria. Eles enriquecem um incidente raro
// com a ultima rota/operacao conhecida, sem criar um log por tick no PostHog.
ipcMain.on("telemetry:heartbeat", (event, payload) => {
  if (!runtimeHealth.acceptHeartbeat(event.sender.id, payload)) return;
  runtimeTelemetryReady.add(event.sender.id);
  _flushPendingRuntimeIncidents(event.sender);
});

ipcMain.handle("telemetry:pending-main-errors", () => _readPendingMainErrors());
// Metadados estáveis durante o processo; leitura única, sob demanda e sem argumentos do renderer.
let systemInfoPromise;
ipcMain.handle("telemetry:system-info", () => (systemInfoPromise ??= collectSystemInfo()));
// Só a janela principal mede a abertura, e só na primeira carga.
ipcMain.handle("telemetry:boot-timeline", (event) =>
  mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents
    ? bootTimeline.take()
    : null
);
// Qual placa o Chromium escolheu e a taxa de cada monitor: "aceleração ligada"
// não distingue a placa dedicada da integrada num computador com as duas.
ipcMain.handle("telemetry:graphics", async () => {
  const info = {
    gpu_feature_status: {}, gpu_devices: [], displays: [], cpu_model: "", cpu_cores: 0, memory_gb: 0,
    device_class: _gpuChoice.device_class, gpu_high_performance: _gpuChoice.high_performance,
  };
  try {
    const cpus = require("node:os").cpus();
    info.cpu_model = String(cpus[0]?.model || "").trim().slice(0, 80);
    info.cpu_cores = cpus.length;
    info.memory_gb = Math.round(require("node:os").totalmem() / 1024 ** 3);
  } catch (_) { /* noop */ }
  try { info.gpu_feature_status = app.getGPUFeatureStatus(); } catch (_) { /* noop */ }
  try {
    const gpu = await app.getGPUInfo("basic");
    info.gpu_devices = (Array.isArray(gpu?.gpuDevice) ? gpu.gpuDevice : []).slice(0, 4).map((d) => ({
      active: d.active === true,
      vendor_id: Number(d.vendorId) || 0,
      device_id: Number(d.deviceId) || 0,
    }));
  } catch (_) { /* noop */ }
  try {
    info.displays = screen.getAllDisplays().slice(0, 6).map((d) => ({
      width: d.size.width,
      height: d.size.height,
      scale: d.scaleFactor,
      hz: Math.round(d.displayFrequency || 0),
    }));
  } catch (_) { /* noop */ }
  return info;
});
ipcMain.handle("telemetry:ack-main-error", (_event, id) => ({
  ok: _ackMainError(typeof id === "string" ? id : ""),
}));

// ---------------------------------------------------------------------------
// Ferramentas de desenvolvimento (tela "Opções do Desenvolvedor")
// ---------------------------------------------------------------------------

// Estado do forward de console-message da janela principal para o terminal.
let _logForwarding = { win: null, handler: null, enabled: false };

/**
 * Liga/desliga o redirecionamento de warn/error do renderer para o terminal.
 * Apenas a janela principal é observada — as projeções usam o DevTools.
 * @param {Electron.BrowserWindow|null} win
 * @param {boolean} enabled
 */
function configureLogForwarding(win, enabled) {
  if (!win || win.isDestroyed()) return;
  // Remove listener anterior se existir.
  if (_logForwarding.win && _logForwarding.handler) {
    try {
      _logForwarding.win.webContents.removeListener("console-message", _logForwarding.handler);
    } catch (_) { /* ignore */ }
  }
  _logForwarding.win = win;
  _logForwarding.enabled = !!enabled;
  _logForwarding.handler = null;
  if (!enabled) return;

  const handler = (_e, level, message, line, source) => {
    // Os diagnósticos do PostHog usam o canal IPC dedicado abaixo; não
    // imprima a mesma linha uma segunda vez via console-message.
    if (typeof message === "string" && message.startsWith("[Telemetry]")) return;
    // Em modo diagnóstico (`LJ_LOGS=1`) ou quando o executável foi iniciado
    // de um terminal, inclui info/log para acompanhar o boot do renderer.
    // Sem isso, mantém o comportamento enxuto de só encaminhar warn/error.
    const verbose = diagnosticLogsRequested || !!process.stdout?.isTTY || !!process.stderr?.isTTY;
    if (level < 2 && !verbose) return;
    const tag = level === 0 ? "debug" : level === 1 ? "info" : level === 2 ? "warn" : "error";
    const src = source ? source.split("/").pop() : "";
    const prefix = `[renderer:${tag}]${src ? " " + src + ":" + line : ""}`;
    console.log(prefix, message);
  };
  win.webContents.on("console-message", handler);
  _logForwarding.handler = handler;
}

// Aplica o toggle de logs do terminal em runtime (sem reiniciar o app).
ipcMain.handle("dev:setLogForwarding", (_event, enabled) => {
  const on = !!enabled;
  if (mainWindow) configureLogForwarding(mainWindow, on);
  else _logForwarding.enabled = on;
  return { ok: true, enabled: on };
});

// Recarrega todas as janelas abertas (janela principal + projeções/operador).
ipcMain.handle("dev:reloadAll", () => {
  let count = 0;
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w || w.isDestroyed()) continue;
    try { w.webContents.reload(); count++; } catch (_) { /* ignore */ }
  }
  return { ok: true, count };
});

// Abre o DevTools a partir da janela que disparou a ação.
ipcMain.handle("dev:openDevTools", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return { ok: false };
  if (win.webContents.isDevToolsOpened()) {
    win.webContents.focus();
  } else {
    win.webContents.openDevTools({ mode: "detach" });
  }
  return { ok: true };
});

// ---------------------------------------------------------------------------
// IPC handlers do userStore (D1)
// ---------------------------------------------------------------------------

ipcMain.handle("userStore:read", (_event, key) => userStore.read(key));
ipcMain.handle("userStore:write", async (_event, key, value) => {
  if (key === "user_data" && (!value || typeof value !== "object" || Array.isArray(value))) {
    throw new TypeError("user_data deve ser um objeto");
  }
  const persistence = userStore.write(key, value);
  if (key === "user_data") _userDataMain = value;
  return persistence;
});
ipcMain.handle("userStore:remove", async (_event, key) => {
  const persistence = userStore.remove(key);
  if (key === "user_data") _userDataMain = {};
  return persistence;
});
ipcMain.handle("userStore:keys", () => userStore.keys());
ipcMain.handle("userStore:dir", () => userStore.dir());

// ---------------------------------------------------------------------------
// Sync de UserData entre janelas (fallback ao BroadcastChannel)
// ---------------------------------------------------------------------------
//
// O BroadcastChannel("louvorja") cruza BrowserWindows quando todas usam
// `sandbox: false` e mesma origem. Mas em alguns drivers/builds esse fan-out
// é flaky (mensagens chegam em uma janela, não em outra). Esse handler
// garante a entrega: o renderer manda um patch via IPC e o main reemite
// para TODAS as outras janelas via webContents.send. Idempotente — o
// listener no renderer faz dedup pelo `_src`.
// ---------------------------------------------------------------------------
// Espelho do user_data no main process — fonte da verdade cross-window.
//
// Antes, cada renderer mantinha seu Pinia store independente, e a sincronização
// dependia do timing entre saves debounceados, broadcasts e abertura de novas
// janelas. Resultado: abrir /projection logo após mudar uma opção fazia ela
// hidratar do disco velho (debounce 300ms) e perder o broadcast (registrado
// só após mount). Sintoma visível: opções de fundo personalizado não chegavam
// à projeção em monitor secundário.
//
// Estratégia agora: o main process mantém uma cópia completa de user_data em
// memória (_userDataMain). Toda chamada a `userdata:patch` atualiza essa cópia,
// agenda a revisão mais nova na fila assíncrona e faz fan-out para outras janelas. Janelas
// auxiliares chamam `userdata:fetch` no boot e recebem o snapshot mais fresco.
// ---------------------------------------------------------------------------

function _walkSet(obj, path, value) {
  if (!path || typeof path !== "string") return;
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur[keys[i]] === undefined || cur[keys[i]] === null) cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

let _userDataMain = userStore.read("user_data") || {};

/*
 * Allowlist do IPC de arquivos (fileAccess.js): só as pastas que o operador
 * escolheu — bibliotecas do Modo apresentação, pasta da igreja e as pastas do
 * próprio app — podem ser listadas/alteradas pelo renderer. As raízes são
 * (re)registradas quando a preferência muda; ficam valendo por esta sessão.
 */
let _fileRootsSignature = "";
async function _ensureFileRoots() {
  const prefs = _userDataMain?.modules?.presentation_mode || {};
  const folders = Array.isArray(prefs.library_folders) ? prefs.library_folders : [];
  const list = [
    paths.dataDir(),
    paths.privateMediaDir(),
    paths.mediaDir(),
    paths.videosDir(),
    paths.canvaDir(),
    paths.videoWorkDir(),
    prefs.church_folder,
    ...folders.map((f) => (f && typeof f === "object" ? f.path : null)),
  ].filter((p) => typeof p === "string" && p.length > 0);
  const signature = list.join("\n");
  if (signature === _fileRootsSignature) return;
  _fileRootsSignature = signature;
  await Promise.all(list.map((p) => fileAccess.allowRoot(p)));
}

/** Confere a allowlist (registrando as raízes configuradas antes). */
async function _fileAllowed(target) {
  await _ensureFileRoots();
  return fileAccess.isAllowed(target);
}

/** A mesma checagem para uma lista de caminhos (estado na nuvem, downloads). */
async function _filesAllowed(targets) {
  await _ensureFileRoots();
  const list = Array.isArray(targets) ? targets : [];
  const allowed = [];
  for (const p of list) if (await fileAccess.isAllowed(p)) allowed.push(p);
  return allowed;
}

/*
 * Estado das janelas COMUNS (operador e principal no Windows), em
 * `options.windows.<feature>` — o espelho de `KEYS.OPTIONS.WINDOWS` em
 * `src/constants/UserDataKeys.ts`. Guarda modo (maximizada), tamanho e posição
 * para a próxima abertura. O snapshot muda na hora e as escritas são agrupadas,
 * sem broadcast, porque nenhum renderer lê isto.
 */
const windowStateStore = {
  get: (feature) => _userDataMain?.options?.windows?.[feature] ?? null,
  save: (feature, estado) => {
    _walkSet(_userDataMain, `options.windows.${feature}`, estado);
    _scheduleUserDataFlush();
  },
};
windowFactory.setWindowStateStore(windowStateStore);

httpServer.setUserDataProvider(() => _userDataMain);
runtimeJournalConsent = _userDataMain?.options?.telemetry !== false;
downloader.setWorkerDiagnosticsEnabled(runtimeJournalConsent);
if (!runtimeJournalConsent) {
  void runtimeIncidentJournal.clear().catch((error) => {
    console.warn("[runtime-health] limpeza do journal falhou:", error?.message || error);
  });
}
console.log("[main] user_data carregado no boot:", {
  keys: Object.keys(_userDataMain || {}),
  favCount: Array.isArray(_userDataMain?.favorites) ? _userDataMain.favorites.length : 0,
});

ipcMain.handle("userdata:fetch", () => {
  // Snapshot defensivo — evita que renderer mute o objeto compartilhado.
  try {
    return JSON.parse(JSON.stringify(_userDataMain));
  } catch {
    return _userDataMain;
  }
});

/**
 * Grava `user_data` no máximo uma vez a cada 300ms.
 *
 * Um slider de fonte ou um item arrastado na liturgia disparam dezenas de
 * patches por segundo; o lote reduz gravações no perfil privado. A janela conta
 * a partir do primeiro patch, não do último — assim uma rajada longa ainda
 * chega ao disco enquanto acontece, em vez de esperar ela terminar.
 */
let _userDataFlushTimer = null;

function _flushUserData() {
  if (_userDataFlushTimer) {
    clearTimeout(_userDataFlushTimer);
    _userDataFlushTimer = null;
  }
  const persistence = userStore.write("user_data", _userDataMain);
  persistence.catch((e) => {
    console.warn("[userdata] persist falhou:", e?.message || e);
  });
  return persistence;
}

function _scheduleUserDataFlush() {
  if (_userDataFlushTimer) return;
  _userDataFlushTimer = setTimeout(() => {
    _userDataFlushTimer = null;
    _flushUserData();
  }, 300);
}

ipcMain.handle("userdata:patch", (event, payload) => {
  const sender = event.sender;
  if (payload && typeof payload.path === "string") {
    _walkSet(_userDataMain, payload.path, payload.value);
    if (payload.path === "options.telemetry" && typeof payload.value === "boolean") {
      runtimeJournalConsent = payload.value;
      downloader.setWorkerDiagnosticsEnabled(runtimeJournalConsent);
      if (!runtimeJournalConsent) {
        cpuProfileCapture.cancel();
        runtimeWorkDiagnostics.clear();
        void runtimeIncidentJournal.clear().catch((error) => {
          console.warn("[runtime-health] limpeza do journal falhou:", error?.message || error);
        });
      }
    }
    _scheduleUserDataFlush();
  } else {
    console.warn('[userdata:patch] payload inválido:', payload);
  }
  // Fan-out para todas as outras janelas — listener no preload aplica via
  // Pinia $patch no respectivo renderer.
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w || w.isDestroyed()) continue;
    if (w.webContents === sender) continue;
    safeSend(w, "userdata:patch", payload);
  }
  return { ok: true };
});

// ---------------------------------------------------------------------------
// IPC handlers do protocolo e cache JSON (D2)
// ---------------------------------------------------------------------------

/**
 * Atualiza as URLs remotas usadas pelo protocolo louvorja://.
 * O renderer lê as variáveis de ambiente do Vite e envia ao main process
 * logo após montar o app (src/main.js).
 */
ipcMain.handle("protocol:setRemoteConfig", (_event, cfg) => {
  protocolModule.setRemoteConfig(cfg);
});

/** Limpa todo o cache JSON em userData/json_db/ */
ipcMain.handle("jsonCache:expire", (_event, files) => jsonCache.expire(files));

/** Retorna o caminho do diretório de cache (debug / módulo update) */
ipcMain.handle("jsonCache:dir", () => {
  return jsonCache.dir();
});

// ---------------------------------------------------------------------------
// IPC handlers do downloader HTTPS (D3)
// ---------------------------------------------------------------------------

/** Atualiza configuração da API de download (paramsUrl, apiToken) */
ipcMain.handle("download:setApiConfig", (_event, cfg) => downloader.setApiConfig(cfg));

/** Busca params da API (com cache TTL diário). force=true força refetch. */
ipcMain.handle("download:getParams", (_event, force) => downloader.getParams(force));

/** Verifica se o servidor de arquivos está acessível */
// A sonda também corrige o estado do main: sem isso o renderer voltava a
// "online" e o main seguia "offline", e cada janela nova nascia sem internet.
ipcMain.handle("download:checkConnection", async () => {
  const result = await downloader.checkConnection();
  netHealth.report(!!result?.ok, "probe");
  return result;
});

/** Inicia download de uma lista de arquivos em background */
ipcMain.handle("download:start", (event, files) => downloader.startDownload(files, event.sender));

/** Cancela o download em andamento */
ipcMain.handle("download:cancel", () => downloader.cancelDownload());
ipcMain.handle("download:pause", () => downloader.pauseDownload());
ipcMain.handle("download:resume", () => downloader.resumeDownload());
ipcMain.handle("download:isDownloading", () => downloader.isDownloading());

/** Verifica integridade local de uma lista de arquivos (missing/damaged/ok) */
ipcMain.handle("download:checkFiles", (_event, files) => downloader.checkFiles(files));

// Só a janela principal declara a mídia ativa no diagnóstico de concorrência.
// Uma auxiliar, site remoto ou payload malformado não pode falsificar o estado.
ipcMain.on("presentation:media-active", (event, active) => {
  if (event.sender !== mainWindow?.webContents || typeof active !== "boolean") return;
  presentationActivity.setSource("media_playback", active);
});

// ---------------------------------------------------------------------------
// Vídeos online baixados para projeção sem anúncios (onlineVideo:*)
// ---------------------------------------------------------------------------
onlineVideo.registerIpc(ipcMain);

// ---------------------------------------------------------------------------
// Quadros de áudio que o Chromium recusa, trocados por silêncio (audioRepair:*)
// ---------------------------------------------------------------------------
require("./main/audioRepair/index.js").registerIpc(ipcMain, protocolModule.localPathFromUrl);
// Vídeo local com trecho danificado: índice, visão só de áudio e reparo virtual (videoResilience:*)
{
  const videoResilience = require("./main/videoResilience/index.js");
  videoResilience.configure({ repairDir: () => path.join(paths.dataDir(), "temp", "video-repair") });
  videoResilience.registerIpc(ipcMain, protocolModule.filePathForUrl);
}

// ---------------------------------------------------------------------------
// IPC handlers de displays e janelas (D4)
// ---------------------------------------------------------------------------

/** Lista todos os displays conectados com metadata */
ipcMain.handle("displays:list", () => displays.list());

/** Retorna o display preferido de uma feature (id + bounds) */
ipcMain.handle("displays:getPreferred", (_event, feature) => {
  const d = displays.getPreferred(feature);
  return d ? { id: d.id, bounds: d.bounds } : null;
});

/** Salva preferência de display para uma feature */
ipcMain.handle("displays:setPreferred", (_event, feature, displayId) =>
  displays.setPreferred(feature, displayId)
);

/** Retorna todas as preferências salvas de monitor por feature */
ipcMain.handle("displays:getPrefs", () => displays.getPrefs());

/** Estado de cada papel (Projeção / Retorno / Operador) */
ipcMain.handle("displays:getRoles", () => displays.getRoles());

/** Atribui um monitor a um papel */
ipcMain.handle("displays:setRole", (_event, role, displayId) =>
  displays.setRole(role, displayId ?? null)
);

/** Papel efetivo de uma feature */
ipcMain.handle("displays:getFeatureRole", (_event, feature) => displays.getFeatureRole(feature));

/** Define qual papel uma feature usa */
ipcMain.handle("displays:setFeatureRole", (_event, feature, role) =>
  displays.setFeatureRole(feature, role ?? null)
);

/** Abre janela de projeção em um monitor específico */
ipcMain.handle("windows:open", async (_event, options) => {
  const preloadPath = path.join(__dirname, "preload.cjs");
  const prodHtmlPath = path.join(paths.webBuild(), "index.html");
  // Todas as janelas Electron compartilham a mesma origem:
  //   - dev: http://localhost:5002 (Vite dev server)
  //   - prod: http://127.0.0.1:PORT (Express server)
  // Vazio em produção de propósito: sem `devUrl`, o windowFactory carrega a
  // rota por `louvorja://app`, a mesma origem da janela principal. O
  // BroadcastChannel exige isso — é o que leva o slide daqui até a projeção —
  // e essa origem, diferente da do servidor Express, não muda quando a porta
  // preferida está ocupada. Ver o comentário em windows.js.
  const devUrl = isDev ? DEV_URL : "";
  // DevTools automático em janelas de projeção — controlado pela tela
  // "Opções do Desenvolvedor" (options.dev.devtools_projections).
  // null → deixa o windowFactory decidir (_isDevMode). true/false → override.
  const devToolsOpt = _userDataMain?.options?.dev?.devtools_projections;
  /*
   * A abertura vai (re)carregar → zera a marcação de pronta, para o loader do
   * ciclo esperar o novo `did-finish-load`. Janela reutilizada COM A MESMA rota
   * mantém a marca: nada vai recarregar, e tratar isso como "pendente" fecharia
   * o loader só depois do timeout de20s.
   */
  if (
    SITE_FEATURES.includes(options.feature) &&
    windowFactory.willLoad(options.feature, options.route)
  ) {
    _siteProntas.delete(options.feature);
    /* Ciclo novo: o resultado da apresentação anterior não vale mais. */
    _apresentacao.delete(options.feature);
  }
  const windowAnimationOpt =
    options?.windowAnimation ?? _userDataMain?.options?.window_animation;
  const windowAnimationDurationOpt =
    options?.windowAnimationDuration ?? _userDataMain?.options?.window_animation_duration;
  const win = await windowFactory.openOnMonitor({
    ...options,
    preloadPath,
    devUrl,
    prodHtmlPath,
    devTools: devToolsOpt == null ? null : !!devToolsOpt,
    windowAnimation: windowAnimationOpt,
    windowAnimationDuration: windowAnimationDurationOpt,
  });
  if (win?.refused) return { id: null, refused: win.refused };
  // `null` quando o windowFactory recusou abrir na tela do operador. O
  // renderer avisa o operador em vez de deixar o clique sem resposta.
  return win ? { id: win.id } : { id: null, refused: "operator-screen" };
});

/** Fecha a janela de uma feature */
ipcMain.handle("windows:close", (_event, feature) =>
  windowFactory.close(feature, {
    windowAnimation: _userDataMain?.options?.window_animation,
    windowAnimationDuration: _userDataMain?.options?.window_animation_duration,
  })
);

/** Lista features com janelas abertas */
ipcMain.handle("windows:listOpen", () => windowFactory.listOpen());

/** Mostra overlays de identificação em todos os monitores por durationMs */
ipcMain.handle("displays:identify", (_event, durationMs = 5000) => {
  return identifyMonitors.show(durationMs);
});

// ---------------------------------------------------------------------------
// IPC handlers do servidor HTTP embarcado (D5)
// ---------------------------------------------------------------------------

/**
 * Inicia o servidor HTTP na porta especificada.
 * Retorna { port, token } do servidor iniciado.
 */
ipcMain.handle("httpServer:start", async (_e, opts) => {
  const result = await httpServer.start({ ...(opts || {}), mainWindow });
  if (result?.port) windowFactory.setHttpPort(result.port);
  return result;
});

/** Para o servidor HTTP. No-op se já parado. */
ipcMain.handle("httpServer:stop", () => httpServer.stop());

/** Retorna o estado atual do servidor { running, port, token, sse, externalRoutesEnabled }. */
ipcMain.handle("httpServer:status", () => httpServer.status());

/**
 * Ativa/desativa rotas externas do servidor HTTP.
 *
 * Quando desativadas, apenas localhost pode acessar SSE, API e aliases
 * Delphi. As rotas de projeção (SPA_ROUTES em spa.js) continuam acessíveis
 * de qualquer origem, para que um OBS/vMix remoto continue capturando.
 * Não afeta as janelas do próprio Electron, que não passam por este
 * servidor. A preferência é persistida em userStore para o próximo boot.
 */
ipcMain.handle("httpServer:setExternalRoutes", async (_e, enabled) => {
  httpServer.setExternalRoutesEnabled(enabled);
  try {
    const cfg = userStore.read("config") || {};
    if (!cfg.httpServer) cfg.httpServer = {};
    cfg.httpServer.externalRoutesEnabled = !!enabled;
    await userStore.write("config", cfg);
    return { ok: true };
  } catch (e) {
    console.warn("[httpServer] Falha ao persistir rotas externas:", e?.message || e);
    return { ok: false, error: e?.message || String(e) };
  }
});

/** Regenera o token e persiste em userStore. Retorna o novo token. */
ipcMain.handle("httpServer:resetToken", () => httpServer.resetToken());
ipcMain.handle("httpServer:setToken", (_e, token) => httpServer.setToken(token));

/** Retorna as configurações de dispositivos (only_authorized_devices etc.). */
ipcMain.handle("httpServer:getDeviceSettings", () => devices.getSettings());

/** Atualiza as configurações de dispositivos. */
ipcMain.handle("httpServer:setDeviceSettings", (_e, settings) => devices.updateSettings(settings));

/**
 * Bridge `Broadcast.send()` (renderer) → SSE clients remotos.
 *
 * O `Broadcast.ts` no renderer chama esse handler sempre que emite um
 * evento relayável (slide_change, bible_verse, module_projection_value…).
 * Aceitamos só do `mainWindow` para evitar duplicação quando a mensagem
 * cruza para janelas auxiliares (Projection, Operator, ObsBible) — todas
 * elas re-emitem o broadcast localmente, mas só a janela principal é a
 * fonte de verdade.
 */
ipcMain.on("transmission:broadcast", (event, msg) => {
  if (!mainWindow || event.sender.id !== mainWindow.webContents.id) return;
  try {
    httpServer.publish(msg);
  } catch (e) {
    console.warn("[transmission] publish falhou:", e?.message || e);
  }
  // Relay para todas as outras janelas Electron — necessário quando
  // janelas de projeção carregam via HTTP (origem diferente da principal)
  // e o BroadcastChannel cross-origin não funciona.
  for (const w of BrowserWindow.getAllWindows()) {
    if (w === mainWindow) continue;
    safeSend(w, "broadcast:relay", msg);
  }
});

/**
 * Retorna os endereços IP locais da máquina (IPv4, não-loopback).
 * Útil para o módulo Transmissão exibir a URL acessível na rede local.
 */
ipcMain.handle("httpServer:localIps", () => {
  const os = require("os");
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
});

/**
 * Retorna o nome da máquina na rede local (ex: "desktop.local").
 * Usado nas URLs de transmissão quando a opção "usar hostname" está ativa.
 */
ipcMain.handle("httpServer:hostname", () => {
  const os = require("os");
  const raw = os.hostname();
  return raw.includes(".") ? raw : `${raw}.local`;
});

// ---------------------------------------------------------------------------
// IPC handlers de atalhos globais (D6)
// ---------------------------------------------------------------------------

/** Registra os atalhos globais. Retorna { ok, registered, failed }. */
ipcMain.handle("shortcuts:enable", () => shortcuts.enable());

/** Desregistra todos os atalhos globais. Retorna { ok }. */
ipcMain.handle("shortcuts:disable", () => shortcuts.disable());

/** Retorna o estado atual { enabled, registered }. */
ipcMain.handle("shortcuts:status", () => shortcuts.status());

/**
 * Persiste a preferência globalEnabled no userStore para ser respeitada no próximo boot.
 * Separado do enable/disable para que o toggle na UI atualize config automaticamente.
 */
ipcMain.handle("shortcuts:savePreference", async (_e, enabled) => {
  try {
    const cfg = userStore.read("config") || {};
    if (!cfg.shortcuts) cfg.shortcuts = {};
    cfg.shortcuts.globalEnabled = !!enabled;
    await userStore.write("config", cfg);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---------------------------------------------------------------------------
// IPC handlers de dispositivos autorizados
// ---------------------------------------------------------------------------

/** Retorna a lista de dispositivos autorizados. */
ipcMain.handle("devices:list", () => devices.list());

/** Salva a lista completa de dispositivos (chamado pelo renderer). */
ipcMain.handle("devices:save", (_e, deviceList) => {
  const prevCount = devices.list().length;
  devices.save(deviceList);
  const newCount = devices.list().length;
  console.log(`[devices] save: ${prevCount} → ${newCount} devices`);
  if (newCount > 0) {
    for (const d of devices.list()) {
      console.log(`[devices]   - ${d.name} (${d.platform}) id=${d.id.slice(0, 8)}… token=${d.token.slice(0, 4)}… perms=[${(d.permissions || []).join(",")}]`);
    }
  }
  // Fan-out para todas as janelas
  for (const w of BrowserWindow.getAllWindows()) {
    safeSend(w, "devices:changed", deviceList);
  }
  return { ok: true };
});

// ---------------------------------------------------------------------------
// IPC handlers do powerSaveBlocker (D9.4)
// ---------------------------------------------------------------------------

/** Inicia o bloqueio de power save (impede tela dormir durante modo culto). */
ipcMain.handle("powerBlocker:start", () => powerBlocker.start());

/** Para o bloqueio de power save. */
ipcMain.handle("powerBlocker:stop", () => powerBlocker.stop());

/** Retorna { active, id }. */
ipcMain.handle("powerBlocker:status", () => powerBlocker.status());

// ---------------------------------------------------------------------------
// IPC handlers de window controls (min/max/close)
// ---------------------------------------------------------------------------

function focusedOrMain(event) {
  if (event && event.sender) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) return win;
  }
  return mainWindow;
}

// O renderer montou a UI e já pintou um frame — hora de mostrar a janela.
// Só a principal manda este sinal; projeção, operador e OBS carregam o mesmo
// bundle e chegariam aqui à toa.
ipcMain.on("app:ready", (event) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (event.sender !== mainWindow.webContents) return;
  revealMainWindow();
});

// O renderer da janela principal já escuta os arquivos abertos pelo sistema:
// entrega o que chegou antes dele e passa a encaminhar os seguintes.
ipcMain.handle("app:open-files-ready", (event) => {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  if (event.sender !== mainWindow.webContents) return [];
  return fileOpenQueue.ready(event.sender);
});

ipcMain.handle("window:toggleMaximize", (event) => {
  const win = focusedOrMain(event);
  if (!win) return { ok: false };
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
  return { ok: true, maximized: win.isMaximized() };
});

ipcMain.handle("window:close", (event) => {
  const win = focusedOrMain(event);
  if (win) win.close();
  return { ok: !!win };
});

// Duração do deslocamento dos botões da janela (semáforos no macOS, faixa do
// overlay no Windows/Linux). Espelha a transição de entrada e saída do painel
// do AppMenu (`--lj-transition-normal`, 0.2s): os botões são a metade nativa de
// uma barra cuja outra metade desliza por CSS, e pular direto para a posição
// final deixava as duas em ritmos diferentes.
const WINDOW_BUTTONS_ANIM_MS = 200;
const _trafficLightAnim = new Map();

/**
 * Leva os semáforos até `alvoY` ao longo de WINDOW_BUTTONS_ANIM_MS.
 *
 * A curva é um ease-out cúbico, aproximação do `cubic-bezier(0, 0, 0.2, 1)` que
 * o painel usa no transform — num percurso de poucos pontos as duas não se
 * distinguem. Só emite quando o valor inteiro muda, então o reposicionamento
 * nativo é chamado uma vez por ponto percorrido, não a cada frame.
 */
function moveTrafficLights(win, alvoY) {
  const emCurso = _trafficLightAnim.get(win.id);
  if (emCurso) clearInterval(emCurso);

  const origemY = (win.getWindowButtonPosition?.() || TRAFFIC_LIGHT_POSITION).y;
  if (origemY === alvoY) return;

  const inicio = Date.now();
  let ultimoY = origemY;
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      _trafficLightAnim.delete(win.id);
      return;
    }
    const t = Math.min(1, (Date.now() - inicio) / WINDOW_BUTTONS_ANIM_MS);
    const y = Math.round(origemY + (alvoY - origemY) * (1 - Math.pow(1 - t, 3)));
    if (y !== ultimoY) {
      win.setWindowButtonPosition({ x: TRAFFIC_LIGHT_POSITION.x, y });
      ultimoY = y;
    }
    if (t >= 1) {
      clearInterval(timer);
      _trafficLightAnim.delete(win.id);
    }
  }, 16);
  _trafficLightAnim.set(win.id, timer);
}

// Alinha os semáforos do macOS ao centro de uma barra de `barHeight` pontos.
// Existe porque camadas como o AppMenu cobrem a systembar com um cabeçalho mais
// alto: sem descer os botões, eles ficam fora do eixo do título e do X, e o
// conteúdo do cabeçalho tem de se espremer no topo para acompanhá-los.
// `barHeight` nulo devolve a posição de repouso. Fora do macOS não faz nada.
ipcMain.handle("window:alignTrafficLights", (event, barHeight) => {
  if (process.platform !== "darwin") return { ok: false };
  const win = focusedOrMain(event);
  if (!win || win.isDestroyed() || !win.setWindowButtonPosition) return { ok: false };

  let alvoY = TRAFFIC_LIGHT_POSITION.y;
  if (Number.isFinite(barHeight) && barHeight > 0) {
    // O macOS desenha o botão 1pt abaixo do pedido e ele tem 12pt: centro = y + 7.
    alvoY = Math.max(0, Math.round(barHeight / 2 - 7));
  }
  moveTrafficLights(win, alvoY);
  return { ok: true, y: alvoY };
});

// Windows/Linux: o Electron não expõe a altura atual do overlay, então o main a
// guarda, passo a passo. A janela nasce com a altura de repouso.
const _overlayState = new WeakMap();

function overlayState(win) {
  let estado = _overlayState.get(win);
  if (!estado) {
    estado = { atual: TITLEBAR_OVERLAY.height, timer: null };
    _overlayState.set(win, estado);
  }
  return estado;
}

/**
 * Leva a faixa dos botões nativos até `alvo` px ao longo de
 * WINDOW_BUTTONS_ANIM_MS, com a mesma curva dos semáforos (ease-out cúbico,
 * aproximação do `cubic-bezier(0, 0, 0.2, 1)` do painel). Parte da altura em
 * que a faixa está agora, então fechar o menu no meio da abertura não dá salto.
 * Só emite quando o valor inteiro muda.
 */
function moveOverlayHeight(win, alvo) {
  const estado = overlayState(win);
  clearInterval(estado.timer);
  estado.timer = null;

  const origem = estado.atual;
  if (origem === alvo) return;

  const inicio = Date.now();
  const parar = () => {
    clearInterval(estado.timer);
    estado.timer = null;
  };
  estado.timer = setInterval(() => {
    if (win.isDestroyed()) return parar();
    const t = Math.min(1, (Date.now() - inicio) / WINDOW_BUTTONS_ANIM_MS);
    const h = Math.round(origem + (alvo - origem) * (1 - Math.pow(1 - t, 3)));
    if (h !== estado.atual) {
      try {
        win.setTitleBarOverlay({ height: h });
        estado.atual = h;
      } catch {
        return parar();
      }
    }
    if (t >= 1) parar();
  }, 16);
}

// Windows/Linux: o equivalente de `alignTrafficLights`. O painel do AppMenu
// cobre a systembar com um cabeçalho mais alto e a faixa dos botões nativos
// cresce junto, para ficarem no eixo do título e do X em vez de presos ao topo.
// `barHeight` nulo devolve a altura de repouso. No macOS não faz nada.
ipcMain.handle("window:alignTitleBarOverlay", (event, barHeight) => {
  if (process.platform === "darwin") return { ok: false };
  const win = focusedOrMain(event);
  if (!win || win.isDestroyed() || !win.setTitleBarOverlay) return { ok: false };

  const alvo =
    Number.isFinite(barHeight) && barHeight > 0
      ? Math.round(barHeight)
      : TITLEBAR_OVERLAY.height;
  moveOverlayHeight(win, alvo);
  return { ok: true, height: alvo };
});

// ---------------------------------------------------------------------------
// IPC handlers do auto-updater (D8)
// ---------------------------------------------------------------------------

/** Verifica manualmente se há nova versão no GitHub Releases. */
ipcMain.handle("updater:check", () => updater.checkForUpdates());

/** Inicia o download da atualização disponível (quando autoDownload=false). */
ipcMain.handle("updater:download", (event) => updater.downloadUpdate(event.sender));

/** Cancela o download em andamento (manual ou electron-updater). */
ipcMain.handle("updater:cancel", () => updater.cancelDownload());

/** Fecha o app e instala a atualização baixada. */
ipcMain.handle("updater:install", () => updater.quitAndInstall());

/** Retorna o estado atual do updater (snapshot). */
ipcMain.handle("updater:status", () => updater.status());

/** Aplica as opções da tela Atualizações (useBeta/autoCheck/autoDownload). */
ipcMain.handle("updater:setOptions", (_e, opts) => {
  updater.setOptions(opts || {});
  return { ok: true };
});

/**
 * Linux deb/rpm: baixa o asset .deb/.rpm com progresso
 * (eventos "updater:package-progress"). Retorna { ok, path }.
 */
ipcMain.handle("updater:downloadPackage", (event) => updater.downloadPackage(event.sender));

/** Abre o .deb/.rpm baixado no gerenciador de pacotes. */
ipcMain.handle("updater:openPackage", () => updater.openPackage());

/** Abre a página da release no browser (fallback). */
ipcMain.handle("updater:openReleasePage", () => updater.openReleasePage());

/** Retorna os release notes da versão instalada (tag v<appVersion>). */
ipcMain.handle("updater:getReleaseNotes", (_e, version) => updater.getCurrentReleaseNotes(version));

/** Retorna o tipo de instalação atual: "appimage" | "deb" | "rpm" (linux). */
ipcMain.handle("updater:getInstallType", () => updater.getInstallType());

// ---------------------------------------------------------------------------
// IPC: Login item (F5.1) — iniciar com Windows/macOS
// ---------------------------------------------------------------------------

ipcMain.handle("app:setLoginItem", (_event, enabled) => {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      // No Windows o launcher EXE é resolvido automaticamente.
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
});

ipcMain.handle("app:getLoginItem", () => {
  try {
    const s = app.getLoginItemSettings();
    return { openAtLogin: !!s.openAtLogin };
  } catch {
    return { openAtLogin: false };
  }
});

// ---------------------------------------------------------------------------
// IPC: Always on top (F5.2) — aplica em janelas auxiliares
// ---------------------------------------------------------------------------

ipcMain.handle("windows:setAlwaysOnTop", (_event, feature, alwaysOnTop) => {
  try {
    const win = windowFactory.getWindow ? windowFactory.getWindow(feature) : null;
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(!!alwaysOnTop);
      return { ok: true };
    }
    return { ok: false, error: "window not found" };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

/*
 * IPC: encaminha uma tecla para uma janela de projeção (a do Site)
 *
 * A janela da URL externa carrega outra origem em outra partição e SEM preload,
 * então nenhum caminho de IPC a alcança: o BroadcastChannel é por origem e o
 * `broadcast:relay` exige listener no preload. O que atravessa tudo é uma
 * chamada do main para o `webContents` da janela.
 *
 * O método é `sendInputEvent`, e não `executeJavaScript` com
 * `dispatchEvent(new KeyboardEvent)`. O sintético nasce COM ALVO EM `window` —
 * escutadores em `document` ou no elemento focado não recebem, porque eventos
 * só sobem, não descem — e nasce com `isTrusted: false`, e o Chromium não
 * executa ação padrão de evento não confiável: não rola a página nem move o
 * cursor. `sendInputEvent` entra na fila de entrada real do renderer, como se
 * alguém tivesse apertado a tecla: chega no elemento focado e é confiável.
 * (Por isso /api/keyboard usa o sintético: lá o alvo é o Hotkeys do próprio
 * app, que escuta em `window` — e o motivo de trocá-lo dali não é este.)
 *
 * `keyCode` é nome de Accelerator, não DOM: `ArrowRight` vira `Right`
 * (`toInputKeyCode` em `windowKeys.mjs`).
 *
 * A janela não é focada antes de enviar: focar uma janela fullscreen de outro
 * monitor pode trocar de Espaço no macOS. Se algum site exigir foco, é uma
 * linha a adicionar.
 *
 * O contrato de fronteira (`feature` e `key` em allow-list fechada) mora em
 * `windowKeys.mjs`, que o renderer importa do mesmo arquivo. Carregado por
 * import dinâmico porque este arquivo é CommonJS e o módulo é ESM — o mesmo
 * motivo do `monitorIdentityBridge.cjs`.
 */
let _windowKeysPromise = null;
function _windowKeys() {
  if (!_windowKeysPromise) {
    _windowKeysPromise = import(pathToFileURL(path.join(__dirname, "main/windowKeys.mjs")).href);
  }
  return _windowKeysPromise;
}

ipcMain.handle("windows:sendKey", async (_event, payload) => {
  try {
    const { resolveKeyTarget, toInputKeyCode } = await _windowKeys();
    const alvo = resolveKeyTarget(payload && payload.feature, payload && payload.key);
    if (!alvo.ok) return { ok: false, reason: alvo.reason };

    const win = windowFactory.getWindow ? windowFactory.getWindow(alvo.feature) : null;
    if (!win || win.isDestroyed()) return { ok: false, reason: "window" };

    const keyCode = toInputKeyCode(alvo.key);
    if (!keyCode) return { ok: false, reason: "key" };

    win.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers: [] });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers: [] });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle("windows:setTaskbarVisibility", (_event, show) => {
  try {
    return windowFactory.setTaskbarVisibility(!!show);
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

// ---------------------------------------------------------------------------
// IPC: Integrações — Canva
//
// Fluxo OAuth2 + PKCE e todas as chamadas REST acontecem AQUI. O renderer
// recebe apenas `{ ok, code, message, ... }`: Client Secret, access token e
// refresh token não passam pelo contextBridge nem entram em `user_data`
// (o cofre é `storage/canva_secrets.json`, fora da sincronização entre
// janelas). Cada handler devolve resultado em vez de lançar, porque o
// Electron repassa ao renderer só `message`/`stack` e o código de erro
// sumiria da tela de Integrações.
// ---------------------------------------------------------------------------

canva.configure({
  setUserData: (pathKey, value) => {
    _walkSet(_userDataMain, pathKey, value);
    return _persistUserDataFromMain(pathKey);
  },
  getUserData: () => _userDataMain,
});

ipcMain.handle("canva:status", () => canva.status());

ipcMain.handle("canva:setCredentials", (_event, payload) => canva.setCredentials(payload));

/** Nada do renderer entra aqui: porta e redirectUri são fixas no portal. */
ipcMain.handle("canva:connect", () =>
  canva.connect({ openExternal: (url) => shell.openExternal(url) })
);

ipcMain.handle("canva:disconnect", () => canva.disconnect());

/**
 * Login no SITE do Canva (cookies), fora da projeção.
 *
 * O token da API não autentica `www.canva.com` — o design privado abre pelo
 * `view_url` e o site pede sessão. A janela usa a MESMA partição da projeção,
 * então os cookies valem para a janela de URL e para a tela de retorno.
 */
ipcMain.handle("canva:webLogin", () => canva.webLogin());

/**
 * Sai do SITE do Canva (cookies da partição) — mantém o token da API.
 * Só limpa canva.com: a partição é compartilhada com os Sites da liturgia.
 */
ipcMain.handle("canva:webLogout", () => canva.webLogout());

ipcMain.handle("canva:items", (_event, payload) => canva.items(payload));

ipcMain.handle("canva:designUrl", (_event, payload) => canva.designUrl(payload));

/**
 * Exporta o design como PDF e devolve o caminho local.
 * "Projetar como: PDF" — usa só o token da API, sem sessão web do Canva.
 * O invoke fica pendente durante o job (até ~1 min): a aba mostra o progresso.
 */
/*
 * Qualidade do export vem da tela de Integrações (default `regular`), lida AQUI
 * para o renderer não precisar repassar — o main é quem tem o user_data
 * atualizado, e a preferência não muda durante o job.
 */
ipcMain.handle("canva:exportPdf", (_event, payload) =>
  canva.exportDesign(payload, {
    exportQuality: _userDataMain?.options?.integrations?.canva?.export_quality,
  })
);

/**
 * Exporta o design como JPG (imagem inteira) e devolve o caminho local.
 * Caminho do controle remoto: a API do Canva só dá thumbnail (~595 px) ou
 * export — para projetar a imagem toda, o JPG é o arquivo.
 */
ipcMain.handle("canva:exportImg", (_event, payload) => canva.exportDesignImg(payload));

/**
 * Selos de cache da aba Canva.
 *
 * `cachedPdfs` devolve designId → `updated_at` de TUDO que tem `.pdf` E `.json`,
 * para o renderer comparar com o item da lista e só acender o selo quando o
 * PDF ainda vale. `clearCachedPdf` apaga um, a pedido do operador — a validação
 * do id acontece AQUI (fronteira) e de novo no export.js (defesa).
 * `clearCachedPdfs` apaga todos, porque trocar a qualidade do export invalida
 * o cache inteiro (ver `exportarPdf`).
 */
ipcMain.handle("canva:cachedPdfs", () => canva.cachedPdfs());

ipcMain.handle("canva:clearCachedPdf", (_event, payload) => {
  const designId = payload && typeof payload === "object" ? payload.designId : undefined;
  if (typeof designId !== "string" || !designId || designId.length > 100) {
    return { ok: false, code: "invalid_id", message: "Design sem identificador." };
  }
  return canva.clearCachedPdf({ designId });
});

/* Sem payload: não há id a validar — apagar tudo não recebe nada do renderer. */
ipcMain.handle("canva:clearCachedPdfs", () => canva.clearCachedPdfs());

// ---------------------------------------------------------------------------
// IPC: PowerPoint fiel — .pptx vira PDF desenhado pelo próprio PowerPoint
// (ou LibreOffice) depois de instalar as fontes que faltam. O PDF entra na
// Biblioteca de Mídia e segue pela projeção de arquivo (telão e retorno).
// ---------------------------------------------------------------------------

/** Conversor disponível neste computador (PowerPoint, LibreOffice ou nenhum). */
/** Programa escolhido em Opções → Player de Áudio/Vídeo (validado: só os três valores). */
function _pptxEngine(payload) {
  const e = payload && typeof payload === "object" ? payload.engine : undefined;
  return e === "powerpoint" || e === "libreoffice" ? e : "auto";
}

/**
 * Número da tela do PA na contagem do LibreOffice (1 = primeira). Ele põe a
 * principal primeiro e segue a ordem do sistema — a mesma do Electron.
 */
function _telaLibreOffice(display) {
  const todas = screen.getAllDisplays();
  const principal = screen.getPrimaryDisplay();
  const ordem = [principal, ...todas.filter((x) => x.id !== principal.id)];
  // Pela posição, não pelo id: com dois monitores iguais, `connected()` troca o id
  // de um deles e ele não seria achado na lista do sistema. Dois monitores não
  // ocupam o mesmo lugar na área de trabalho.
  const b = display && display.bounds;
  const i = b
    ? ordem.findIndex(
        (x) => x.bounds.x === b.x && x.bounds.y === b.y && x.bounds.width === b.width && x.bounds.height === b.height
      )
    : -1;
  return i >= 0 ? i + 1 : 0;
}

ipcMain.handle("pptx:status", (_event, payload) => pptx.status(_pptxEngine(payload)));

/**
 * Abre o painel onde o macOS 27 deixa autorizar o acesso ao container do
 * PowerPoint. Sem argumentos: o renderer não escolhe URL nem painel.
 */
ipcMain.handle("pptx:openPermissionSettings", () => {
  if (process.platform !== "darwin") return { ok: false };
  void shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders");
  return { ok: true };
});

/**
 * Converte e devolve o caminho do PDF. Fica pendente durante a conversão
 * (segundos a alguns minutos); o andamento chega por `pptx:progress`.
 * O caminho é validado no `pptx/index.js` (extensão, existência, tamanho).
 */
/*
 * Modo nativo: o próprio PowerPoint apresenta no monitor do PA (animações,
 * vídeos e áudios). O LouvorJA só manda os comandos e repassa o estado.
 */
pptx.onNativeState((state) => {
  for (const w of BrowserWindow.getAllWindows()) safeSend(w, "pptx:native-state", state);
});

ipcMain.handle("pptx:features", (_event, payload) => {
  const filePath = payload && typeof payload === "object" ? payload.path : undefined;
  if (typeof filePath !== "string") return { ok: false, code: "invalid_file", message: "Arquivo inválido." };
  return pptx.features(filePath);
});

ipcMain.handle("pptx:nativeStart", async (event, payload) => {
  const filePath = payload && typeof payload === "object" ? payload.path : undefined;
  if (typeof filePath !== "string") return { ok: false, code: "invalid_file", message: "Arquivo inválido." };
  const startIndex = Number.isInteger(payload.startIndex) ? payload.startIndex : 0;
  // Monitor do PA: o mesmo da projeção de arquivo (e, sem ele, o das músicas,
  // como a janela do slide). Sem nenhum, não abre na tela do operador.
  const d = displays.getFileProjectionDisplay();
  if (!d) {
    return {
      ok: false,
      code: "no_display",
      message: "Escolha o monitor de projeção em Opções → Player de Áudio/Vídeo → Projetar arquivos em.",
    };
  }
  const sender = event.sender;
  const r = await pptx.nativeStart(filePath, {
    bounds: d.bounds,
    display: _telaLibreOffice(d),
    engine: _pptxEngine(payload),
    startIndex,
    onProgress: (p) => safeSend(sender, "pptx:progress", { path: filePath, ...p }),
  });
  // A apresentação foi ativada (para a barra de tarefas sair de cima do PA);
  // o foco volta para o operador, que segue mandando pelo LouvorJA.
  if (r && r.ok) {
    const win = BrowserWindow.fromWebContents(sender);
    if (win && !win.isDestroyed()) setTimeout(() => !win.isDestroyed() && win.focus(), 400);
  }
  return r;
});

ipcMain.handle("pptx:nativeNav", (_event, payload) => {
  const action = payload && typeof payload === "object" ? payload.action : undefined;
  const index = payload && typeof payload === "object" ? payload.index : undefined;
  if (typeof action !== "string") return { ok: false, code: "invalid_action", message: "Ação inválida." };
  return pptx.nativeNav(action, Number.isInteger(index) ? index : undefined);
});

ipcMain.handle("pptx:nativeEnd", () => pptx.nativeEnd());
ipcMain.handle("pptx:nativeState", () => pptx.nativeState());

app.on("will-quit", () => pptx.disposeNative());

/**
 * "Instalar fonte…" do painel do PowerPoint. O arquivo é escolhido no diálogo
 * nativo AQUI — nenhum caminho vem do renderer.
 */
ipcMain.handle("pptx:installFonts", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: "Instalar fonte",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Fontes (.ttf, .otf ou .zip)", extensions: ["ttf", "otf", "zip"] }],
  });
  if (result.canceled || !result.filePaths?.length) return { ok: false, code: "canceled", message: "" };
  return pptx.installFontFiles(result.filePaths);
});

/**
 * Fontes ARRASTADAS para a Biblioteca de Mídia (.ttf, .otf ou o .zip do
 * DaFont). O caminho vem do renderer, então o `installFontFiles` aceita só
 * essas extensões, confere que é arquivo e limita o tamanho.
 */
ipcMain.handle("pptx:installFontPaths", (_event, payload) => {
  const paths = payload && typeof payload === "object" ? payload.paths : undefined;
  if (!Array.isArray(paths)) return { ok: false, code: "no_fonts", message: "Nenhum arquivo." };
  return pptx.installFontFiles(paths);
});

ipcMain.handle("pptx:convert", (event, payload) => {
  const filePath = payload && typeof payload === "object" ? payload.path : undefined;
  if (typeof filePath !== "string") {
    return { ok: false, code: "invalid_file", message: "Arquivo inválido." };
  }
  const sender = event.sender;
  return pptx.convert(filePath, {
    force: payload.force === true,
    engine: _pptxEngine(payload),
    onProgress: (p) => safeSend(sender, "pptx:progress", { path: filePath, ...p }),
  });
});

// ---------------------------------------------------------------------------
// IPC: Storage (S2) — visibilidade e gerenciamento da pasta de mídia + cache
// ---------------------------------------------------------------------------

ipcMain.handle("storage:stats", () => storage.stats());
ipcMain.handle("storage:dataDirIssue", () => paths.dataDirIssue());
ipcMain.handle("storage:clearFiles", () => storage.clearFiles());
ipcMain.handle("storage:removeJsonByPrefix", (_e, prefix) => storage.removeJsonByPrefix(prefix));
ipcMain.handle("storage:checkJson", (_e, keys) => storage.checkJsonExists(keys));
ipcMain.handle("storage:clearUnused", (_e, remoteFiles) => storage.clearUnused(remoteFiles));
ipcMain.handle("storage:verify", (_e, remoteFiles) => storage.verify(remoteFiles));
ipcMain.handle("storage:removeFiles", (_e, remotePaths) => storage.removeFiles(remotePaths));
ipcMain.handle("storage:sizeOfPaths", (_e, remotePaths) => storage.sizeOfPaths(remotePaths));
ipcMain.handle("storage:openDir", async (_e, kind = "media") => {
  if (!["media", "videos", "profile"].includes(kind)) throw new Error("Tipo de pasta inválido.");
  const dir = kind === "profile" ? paths.dataDir() : kind === "videos" ? paths.videosDir() : paths.filesDir();
  const error = await shell.openPath(dir);
  if (error) throw new Error(error);
  return { ok: true, dir };
});

/** Abre um arquivo de mídia no aplicativo padrão do sistema. */
ipcMain.handle("shell:openPath", async (_event, filePath) => {
  if (typeof filePath !== "string" || !filePath.trim()) {
    return { ok: false, error: "caminho vazio" };
  }

  const raw = filePath.trim();
  let resolved = path.isAbsolute(raw) ? path.resolve(raw) : null;
  if (!resolved) {
    // Caminhos relativos do banco apontam para a pasta de mídia escolhida.
    // Nunca permitimos que `..` escape dela. As pastas antigas ficam em
    // Documents: checagem síncrona ali parava o app inteiro enquanto o macOS
    // esperava a resposta ao pedido de acesso.
    const relative = raw.replace(/^[\\/]+/, "");
    for (const root of [paths.filesDir(), ...paths.legacyMediaDirs()].map((dir) => path.resolve(dir))) {
      const candidate = path.resolve(root, relative);
      const inside = candidate === root || candidate.startsWith(root + path.sep);
      if (inside && (await fs.pathExists(candidate))) {
        resolved = candidate;
        break;
      }
    }
  }

  if (!resolved || !(await fs.pathExists(resolved))) {
    console.warn("[shell] arquivo para abrir não encontrado:", raw);
    return { ok: false, error: "arquivo não encontrado" };
  }
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) return { ok: false, error: "o caminho não é um arquivo" };
    const error = await shell.openPath(resolved);
    if (error) {
      console.warn("[shell] falha ao abrir arquivo:", resolved, error);
      return { ok: false, path: resolved, error };
    }
    console.info("[shell] arquivo aberto no programa padrão:", resolved);
    return { ok: true, path: resolved };
  } catch (error) {
    console.error("[shell] exceção ao abrir arquivo:", resolved, error);
    return { ok: false, path: resolved, error: error?.message || String(error) };
  }
});
ipcMain.handle("storage:locations", () => storageLocations.locations());
ipcMain.handle("storage:configureLocations", (_e, input) => storageLocations.configure(input));
ipcMain.handle("storage:completeSetup", () => storageLocations.completeSetup());
ipcMain.handle("storage:privatePathMappings", () => paths.privatePathMappings());
ipcMain.handle("storage:restart", () => {
  app.relaunch();
  app.quit();
});
// Recuperação pedida pelo operador: aplicada no começo da próxima abertura,
// antes de o Chromium abrir o perfil. "repair", "reset" e "wipe" também vêm das
// Opções → Armazenamento, que confirmam antes.
ipcMain.handle("storage:recover", (_e, action, options) => {
  if (action === "reimport" && !paths.olderVersionUsed()) throw new Error("Não há dados de uma versão anterior para trazer.");
  const wipe = options && typeof options === "object" ? { media: options.media === true, videos: options.videos === true } : {};
  storageRecovery.request(paths.bootstrapDir(), action, wipe);
  app.relaunch();
  app.quit();
});
ipcMain.handle("storage:olderVersion", () => paths.olderVersionUsed());
ipcMain.handle("storage:keepCurrentVersion", () => paths.acknowledgeOlderVersion());

// ---------------------------------------------------------------------------
// Arquivos das bibliotecas no acervo (Biblioteca de Mídia, projeção, som e
// arquivos de pacote da liturgia). O banco guarda só metadados + caminho.
// ---------------------------------------------------------------------------

libraryFiles.registerIpc(ipcMain);

// ---------------------------------------------------------------------------
// Documentos do usuário (biblioteca de liturgias, playlists, coletâneas)
// ---------------------------------------------------------------------------

ipcMain.handle("docs:read", (_e, colecao) => docStore.read(colecao));
ipcMain.handle("docs:write", async (_e, colecao, docs) => docStore.write(colecao, docs));
ipcMain.handle("docs:list", () => docStore.list());
ipcMain.handle("storage:enforceQuota", (_e, maxBytes) => storage.enforceQuota(maxBytes));

/** Lista todos os arquivos de um diretório (recursivo, com caminhos relativos). */
ipcMain.handle("storage:readDir", async (_e, dirPath) => {
  const fs = require("fs-extra");
  const path = require("path");
  if (!(await fs.pathExists(dirPath))) return [];
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...await walk(full));
      } else {
        files.push(path.relative(dirPath, full));
      }
    }
    return files;
  }
  return walk(dirPath);
});

/** Um nível de uma pasta, com tamanho e data — navegador de arquivos do Modo apresentação. */
ipcMain.handle("files:listDir", async (_e, dirPath) => {
  if (!(await _fileAllowed(dirPath))) return { ok: false, error: "forbidden" };
  return fileBrowser.listDir(dirPath);
});
// Pastas na nuvem (OneDrive, Google Drive, iCloud...): o que ainda não baixou, e baixar.
ipcMain.handle("files:cloudStates", async (_e, pathsList) => {
  const allowed = await _filesAllowed(pathsList);
  return allowed.length ? cloudFiles.states(allowed) : {};
});
ipcMain.handle("files:cloudDownload", async (event, filePath) => {
  if (!(await _fileAllowed(filePath))) return { ok: false, error: "forbidden" };
  return cloudFiles.download(filePath, (percent) => {
    if (!event.sender.isDestroyed()) event.sender.send("files:cloudProgress", { path: filePath, percent });
  });
});
// Histórico de uma série de vídeos, gravado na própria pasta (nome de arquivo fixo).
ipcMain.handle("files:seriesRead", async (_e, dirPath) => {
  if (!(await _fileAllowed(dirPath))) return { ok: false, error: "forbidden" };
  return seriesFile.read(dirPath);
});
ipcMain.handle("files:seriesApply", async (_e, dirPath, op) => {
  if (!(await _fileAllowed(dirPath))) return { ok: false, error: "forbidden" };
  return seriesFile.apply(dirPath, op);
});
// Cópias em conflito do sincronizador: "merge" ou o nome da versão escolhida.
ipcMain.handle("files:seriesResolve", async (_e, dirPath, choice) => {
  if (!(await _fileAllowed(dirPath))) return { ok: false, error: "forbidden" };
  return seriesFile.resolve(dirPath, choice);
});
// Ações de arquivo da biblioteca do Modo apresentação (só arquivos, nunca pastas).
ipcMain.handle("files:rename", async (_e, filePath, newName) => {
  if (!(await _fileAllowed(filePath))) return { ok: false, error: "forbidden" };
  return fileActions.rename(filePath, newName, {
    renameInSeries: (dir, from, to) => seriesFile.apply(dir, { type: "rename", from, to }),
  });
});
ipcMain.handle("files:setHidden", async (_e, filePath, hidden) => {
  if (!(await _fileAllowed(filePath))) return { ok: false, error: "forbidden" };
  return fileActions.setHidden(filePath, hidden);
});
ipcMain.handle("files:trash", async (_e, filePath) => {
  if (!(await _fileAllowed(filePath))) return { ok: false, error: "forbidden" };
  return fileActions.trash(filePath, shell);
});
ipcMain.handle("files:reveal", async (_e, filePath) => {
  if (!(await _fileAllowed(filePath))) return { ok: false, error: "forbidden" };
  return fileActions.reveal(filePath, shell);
});
// Pasta da igreja: programas e modelos do Modo apresentação numa pasta compartilhada.
const CHURCH_OPS = {
  stat: churchFolder.stat,
  read: churchFolder.read,
  write: churchFolder.write,
  list: churchFolder.list,
  conflicts: churchFolder.conflicts,
  resolve: churchFolder.resolve,
  remove: churchFolder.remove,
};
ipcMain.handle("files:church", async (_e, op, ...args) => {
  if (!Object.prototype.hasOwnProperty.call(CHURCH_OPS, op)) return { ok: false, error: "invalid" };
  // A raiz vem do renderer; só a pasta configurada em Preferências vale.
  const configured = _userDataMain?.modules?.presentation_mode?.church_folder;
  if (!(await fileAccess.isSamePath(args[0], configured))) return { ok: false, error: "forbidden" };
  await _ensureFileRoots();
  return CHURCH_OPS[op](...args);
});
ipcMain.handle("files:computerName", () => churchFolder.computerName());
/*
 * PowerPoint → PDF para o modo apresentação. Passa pelo mesmo caminho da
 * Biblioteca de Mídia (`main/pptx`, docs/pptx.md): instala as fontes que faltam
 * (embutidas, Google Fonts), o próprio PowerPoint desenha cada slide como imagem
 * — o PDF "de texto" do PowerPoint desconfigurava os títulos no pdf.js — e, sem
 * PowerPoint, o LibreOffice. O programa é o escolhido em Opções. A resposta
 * mantém o contrato do módulo: `{ ok, pdf, cached }` ou `{ ok: false, error }`.
 */
ipcMain.handle("files:convertPresentation", async (event, filePath, opts) => {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) return { ok: false, error: "invalid_path" };
  const sender = event.sender;
  const force = !!(opts && typeof opts === "object" && opts.force === true);
  const engine = _pptxEngine({ engine: _userDataMain?.options?.file_projection?.presentation_engine });
  try {
    const r = await pptx.convert(filePath, {
      engine,
      force,
      onProgress: (p) => safeSend(sender, "pptx:progress", { path: filePath, ...p }),
    });
    if (r && r.ok) {
      const faltando = (r.fonts || [])
        .filter((f) => f.status === "missing" || f.status === "unmatched")
        .map((f) => f.name);
      // "Gerar de novo" grava no mesmo arquivo: a tela e a grade guardariam o PDF
      // antigo pelo endereço. Uma cópia com nome novo obriga as duas a recarregar.
      const pdf = force ? await _pptxCopiaNova(r.path) : r.path;
      return {
        ok: true,
        pdf,
        cached: !!r.cached,
        converter: r.converter,
        missingFonts: faltando,
        fonts: r.fonts || [],
        staleFonts: !!r.staleFonts,
        fontsError: r.fontsError || "",
        permissionFallback: !!r.permissionFallback,
        features: r.features || null,
      };
    }
    const code = r?.code;
    const erro =
      code === "no_converter"
        ? "unsupported"
        : code === "not_found"
          ? "not_found"
          : code === "mac_permission"
            ? "mac_permission"
            : "conversion_failed";
    return { ok: false, error: erro, message: r?.message || "" };
  } catch (e) {
    return { ok: false, error: "conversion_failed", message: String(e?.message || e).slice(0, 300) };
  }
});

/**
 * `<base>.pdf` → `<base>.r<tempo>.pdf`. Das cópias anteriores do mesmo arquivo,
 * a mais nova fica: é a que pode estar no ar agora, e a tela lê o PDF aos
 * pedaços — apagá-la no meio do culto deixaria páginas sem desenhar.
 */
async function _pptxCopiaNova(pdf) {
  const dir = path.dirname(pdf);
  const base = path.basename(pdf, ".pdf");
  const esc = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const copia = new RegExp(`^${esc}\\.r([0-9a-z]+)\\.pdf$`);
  try {
    const antigas = (await fs.readdir(dir))
      .map((nome) => ({ nome, m: copia.exec(nome) }))
      .filter((x) => x.m)
      .sort((a, b) => parseInt(b.m[1], 36) - parseInt(a.m[1], 36));
    for (const { nome } of antigas.slice(1)) await fs.unlink(path.join(dir, nome)).catch(() => {});
    const novo = path.join(dir, `${base}.r${Date.now().toString(36)}.pdf`);
    await fs.copyFile(pdf, novo);
    return novo;
  } catch {
    return pdf;
  }
}

ipcMain.handle("storage:chooseDir", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    properties: ["openDirectory", "createDirectory"],
    title: "Escolher pasta para mídia",
  });
  if (result.canceled || !result.filePaths?.length) return null;
  // Escolha do operador: vira raiz permitida para o resto da sessão.
  void fileAccess.allowRoot(result.filePaths[0]);
  return result.filePaths[0];
});

/** Abre diálogo para selecionar um único arquivo (liturgia). */
ipcMain.handle("storage:chooseFile", async (event, kind) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    title: "Selecionar arquivo",
    // A Biblioteca de Mídia só guarda estes tipos; sem o filtro o operador
    // escolhia um áudio e o arquivo era descartado. Áudio passou a ser aceito
    // (espelha IMAGE_EXT/AUDIO_EXT/VIDEO_EXT + pdf de constants/FileTypes.ts).
    ...(kind === "media"
      ? {
          filters: [
            {
              name: "Imagens, áudios, vídeos, PDF e PowerPoint",
              extensions: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "heic", "heif", "mp3", "wav", "ogg", "flac", "aac", "m4a", "wma", "opus", "mp4", "webm", "mkv", "mov", "avi", "m4v", "pdf", ...PRESENTATION_EXT.powerPoint],
            },
            { name: "Todos os arquivos", extensions: ["*"] },
          ],
        }
      : kind === "background"
        ? {
            filters: [
              {
                name: "Imagens, GIFs e vídeos",
                extensions: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "mp4", "webm", "mkv", "mov", "avi", "m4v"],
              },
              { name: "Todos os arquivos", extensions: ["*"] },
            ],
          }
        : {}),
  });
  if (result.canceled || !result.filePaths?.length) return null;
  void fileAccess.allowRoot(path.dirname(result.filePaths[0]));
  return result.filePaths[0];
});

/** Abre diálogo para selecionar uma imagem de fundo com filtro de tipos. */
ipcMain.handle("storage:chooseImage", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [
      { name: "Imagens", extensions: ["jpg", "jpeg", "png", "gif", "bmp", "webp", "svg"] },
      { name: "Todos os arquivos", extensions: ["*"] },
    ],
    title: "Selecionar imagem de fundo",
  });
  if (result.canceled || !result.filePaths?.length) return null;
  void fileAccess.allowRoot(path.dirname(result.filePaths[0]));
  return result.filePaths[0];
});

/**
 * De onde cada arquivo remoto pode ser lido hoje. Alimenta o indicador
 * "✓ baixado / ⬇ online" das listas de música.
 *
 * Devolve a ORIGEM, não um sim/não: um arquivo que só existe no acervo da
 * versão clássica está disponível para tocar, mas não é nosso para apagar — e
 * uma tela que não sabe distinguir oferece um botão de remover que não remove.
 *
 * @param {string[]} remotePaths
 * @returns {Object<string, "own"|"classic"|false>}
 */
ipcMain.handle("storage:checkLocal", async (_e, remotePaths) => {
  const out = {};
  for (const rel of (remotePaths || [])) {
    if (typeof rel !== "string") continue;
    try {
      const achado = await mediaResolver.resolveRead(rel);
      out[rel] = achado ? achado.origin : false;
    } catch {
      out[rel] = false;
    }
  }
  return out;
});

/**
 * Liga o acervo da versão clássica como origem de leitura, se o usuário
 * configurou um.
 *
 * Pasta ausente não apaga a configuração: HD externo desconectado ou pen drive
 * fora não podem custar o ajuste que a pessoa fez.
 */
function aplicarAcervoClassico(storageCfg = {}) {
  if (!storageCfg.classicEnabled || !storageCfg.classicDir) {
    mediaResolver.clearClassicRoot();
    return;
  }
  if (!fs.existsSync(storageCfg.classicDir)) {
    console.warn("[main] Acervo clássico indisponível agora:", storageCfg.classicDir);
    mediaResolver.clearClassicRoot();
    return;
  }
  mediaResolver.setClassicRoot({
    dir: storageCfg.classicDir,
    lang: storageCfg.classicLang || null,
  });
  console.info("[main] Acervo clássico em uso (somente leitura):", storageCfg.classicDir);
}

// ---------------------------------------------------------------------------
// IPC: acervo da versão clássica (somente leitura)
// ---------------------------------------------------------------------------

ipcMain.handle("classic:detect", () => {
  const achados = classicLibrary.detect();
  console.info(
    "[main] Acervo clássico detectado:",
    JSON.stringify(
      achados.map((item) => ({
        dir: item.dir,
        configDir: item.configDir,
        lang: item.lang,
        folders: item.folders,
      }))
    )
  );
  return achados;
});

ipcMain.handle("classic:validate", (_e, dir) => classicLibrary.validate(dir));

/**
 * Grava a escolha do usuário e aplica na hora. `dir` nulo desliga.
 */
ipcMain.handle("classic:setSource", async (_e, input) => {
  const source = classicLibrary.normalizeSource(input);
  if (!source.ok) return source;
  const cfg = { ...(userStore.read("storage") || {}),
    classicDir: source.dir, classicLang: source.lang, classicEnabled: source.enabled };
  await userStore.write("storage", cfg);
  aplicarAcervoClassico(cfg);
  return source;
});

ipcMain.handle("classic:getSource", () => {
  const cfg = userStore.read("storage") || {};
  return {
    dir: cfg.classicDir || null,
    lang: cfg.classicLang || null,
    enabled: !!cfg.classicEnabled,
    available: !!(cfg.classicDir && fs.existsSync(cfg.classicDir)),
  };
});

ipcMain.handle("classic:import", (_e, { dir, lang, move } = {}) =>
  classicLibrary.importFrom(dir, { lang, move })
);

// ---------------------------------------------------------------------------
// IPC: estado da conexão
//
// O main descobre antes do renderer — é ele quem busca catálogo e mídia o tempo
// todo. Cada janela (projeção, operador, OBS) recebe o mesmo aviso, em vez de
// cada uma sondar a rede por conta própria.
// ---------------------------------------------------------------------------

ipcMain.handle("net:getStatus", () => netHealth.status());

netHealth.onChange((estado) => {
  for (const win of BrowserWindow.getAllWindows()) {
    safeSend(win, "net:status", estado);
  }
});

/** Liga/desliga o auto-cache de mídia ao reproduzir (S1). */
ipcMain.handle("storage:setAutoCache", (_e, enabled) => {
  protocolModule.setAutoCacheEnabled(!!enabled);
  return { ok: true };
});
