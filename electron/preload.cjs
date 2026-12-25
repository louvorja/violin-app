"use strict";

/**
 * Preload script do LouvorJA Electron.
 *
 * Este script roda em contexto isolado (contextIsolation: true) e é responsável
 * por expor uma API segura ao renderer via contextBridge.
 *
 * API exposta: window.louvorjaApi
 *
 * Fases posteriores vão adicionar mais métodos aqui conforme os IPC handlers
 * forem implementados no main process:
 *   - D1: userStore (read/write/atomicSwap)
 *   - D2: jsonCache, protocol
 *   - D3: download de mídia, downloadProgress
 *   - D4: windows (open, close, identify)
 *   - D5: httpServer (start/stop, getUrl)
 *   - D6: shortcuts (register/unregister)
 */

const { contextBridge, ipcRenderer } = require("electron");
const { webUtils } = require("electron");

const HTTP_RENDERER_RESPONSE_CHANNEL = "http:renderer-response";
/**
 * Prefixos de `requestId` que o renderer pode devolver.
 *
 * São **dois** pontos para cada prefixo novo (ex.: `online-videos`,
 * `custom-music`): a lista de eventos em `onHttpEvent` e este regex. Um sem o
 * outro faz a resposta ser descartada em silêncio e o main responder com
 * timeout — foi o bug da aba Vídeos Online e depois o da busca de músicas
 * pessoais. O `preloadIpcContract.spec` cobre a lista de prefixos justamente
 * para o próximo esquecimento falhar no teste e não em produção.
 */
const HTTP_RENDERER_REQUEST_ID_RE = /^(slides|announcements|libras|overlay-image|online-videos|custom-music|music-album|background-sound|volume|media-library|draw|presenter|media|stopwatch):[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

contextBridge.exposeInMainWorld("louvorjaApi", {
  /** Resolve o caminho real de um File arrastado/selecionado (Electron 32+). */
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },

  /** Versão do Electron em execução */
  version: process.versions.electron,

  /** Plataforma do sistema operacional: "win32" | "darwin" | "linux" */
  platform: process.platform,

  /** Memória física em KB, lida na hora e sem IPC. `free` só é "disponível" no Windows; o macOS a deixa baixa de propósito. */
  systemMemory: () => process.getSystemMemoryInfo(),

  /** true quando rodando em desenvolvimento (ELECTRON_DEV=1 ou executável não empacotado). */
  isDev: process.env.ELECTRON_DEV === "1" || process.defaultApp,

  /** Versões nativas para diagnosticar diferenças entre instalações. */
  runtime: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },

  /**
   * Sentinela para o Platform.js adapter detectar se está rodando no Electron.
   * No browser/PWA, window.louvorjaApi não existe (undefined), então isDesktop = false.
   */
  isDesktop: true,

  /** Informações do executável usadas pela tela de diagnóstico. */
  app: {
    info: () => ipcRenderer.invoke("app:info"),
  },

  /** Operações deliberadamente limitadas à tela de desenvolvimento. */
  dev: {
    setLogForwarding: (enabled) => ipcRenderer.invoke("dev:setLogForwarding", enabled),
    reloadAll: () => ipcRenderer.invoke("dev:reloadAll"),
    openDevTools: () => ipcRenderer.invoke("dev:openDevTools"),
  },

  /** Diagnóstico do renderer no terminal que iniciou o Electron. */
  telemetry: {
    log: (payload) => ipcRenderer.send("telemetry:renderer-log", payload),
    heartbeat: (payload) => ipcRenderer.send("telemetry:heartbeat", payload),
    getPendingMainErrors: () => ipcRenderer.invoke("telemetry:pending-main-errors"),
    graphics: () => ipcRenderer.invoke("telemetry:graphics"),
    systemInfo: () => ipcRenderer.invoke("telemetry:system-info"),
    bootTimeline: () => ipcRenderer.invoke("telemetry:boot-timeline"),
    ackMainError: (id) => ipcRenderer.invoke("telemetry:ack-main-error", id),
    onMainError: (cb) => {
      const handler = (_event, payload) => cb(payload);
      ipcRenderer.on("telemetry:main-error", handler);
      return () => ipcRenderer.off("telemetry:main-error", handler);
    },
    onRuntimeIncident: (cb) => {
      const handler = (_event, payload) => cb(payload);
      ipcRenderer.on("telemetry:runtime-incident", handler);
      return () => ipcRenderer.off("telemetry:runtime-incident", handler);
    },
  },

  /** Sinal booleano sem dados de mídia para diagnóstico de concorrência. */
  presentation: {
    setMediaActive: (active) => {
      if (typeof active === "boolean") ipcRenderer.send("presentation:media-active", active);
    },
  },

  // -------------------------------------------------------------------------
  // D1 — Storage persistente em arquivos JSON (userData/storage/)
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Documentos do usuário — liturgias salvas, playlists, coletâneas
  // -------------------------------------------------------------------------

  docs: {
    /** Lê uma coleção inteira. */
    read: (colecao) => ipcRenderer.invoke("docs:read", colecao),
    /** Substitui a coleção inteira. */
    write: (colecao, docs) => ipcRenderer.invoke("docs:write", colecao, docs),
    /** Nomes das coleções já gravadas. */
    list: () => ipcRenderer.invoke("docs:list"),
  },

  userStore: {
    /** Lê o valor de uma chave (retorna null se não existir) */
    read: (key) => ipcRenderer.invoke("userStore:read", key),
    /** Escreve o valor de uma chave de forma atômica */
    write: (key, value) => ipcRenderer.invoke("userStore:write", key, value),
    /** Remove o arquivo de uma chave */
    remove: (key) => ipcRenderer.invoke("userStore:remove", key),
    /** Lista todas as chaves disponíveis */
    keys: () => ipcRenderer.invoke("userStore:keys"),
    /** Retorna o caminho absoluto do diretório de storage (debug) */
    dir: () => ipcRenderer.invoke("userStore:dir"),
  },

  /**
   * Sync de UserData entre janelas via IPC (fallback determinístico ao
   * BroadcastChannel cross-process). O renderer chama `patch()` quando o
   * usuário muda uma opção, o main reemite via webContents.send para todas
   * as outras BrowserWindows, e elas processam em `onPatch()`.
   */
  userdata: {
    /** Snapshot mais recente mantido pelo main process. */
    fetch: () => ipcRenderer.invoke("userdata:fetch"),

    /**
     * Notifica o main que o renderer aplicou um patch — main fan-out para
     * as outras janelas.
     * @param {{ path: string, value: unknown, _src?: string }} payload
     */
    patch: (payload) => ipcRenderer.invoke("userdata:patch", payload),

    /**
     * Registra listener para patches vindos de outras janelas.
     * @param {(payload: { path: string, value: unknown, _src?: string }) => void} cb
     * @returns {() => void} cleanup
     */
    onPatch: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("userdata:patch", handler);
      return () => ipcRenderer.off("userdata:patch", handler);
    },
  },

  // -------------------------------------------------------------------------
  // D2 — Protocolo customizado louvorja:// e cache JSON
  // -------------------------------------------------------------------------

  protocol: {
    /**
     * Atualiza as URLs remotas no main process para o protocolo louvorja://.
     * Deve ser chamado logo após montar o app, passando as variáveis VITE_URL_DATABASE,
     * VITE_URL_FILES e VITE_API_TOKEN.
     *
     * @param {{ databaseUrl: string, filesUrl: string, apiToken: string }} cfg
     */
    setRemoteConfig: (cfg) => ipcRenderer.invoke("protocol:setRemoteConfig", cfg),
  },

  jsonCache: {
    /** Expira os JSONs do banco (todos, ou as chaves pedidas) sem apagar a reserva offline. */
    expire: (files) => ipcRenderer.invoke("jsonCache:expire", files),
    /** Retorna o caminho do diretório de cache (debug / módulo update) */
    dir: () => ipcRenderer.invoke("jsonCache:dir"),
  },

  // -------------------------------------------------------------------------
  // D3 — Download HTTPS de mídia
  // -------------------------------------------------------------------------

  download: {
    /** Atualiza configuração da API de download */
    setApiConfig: (cfg) => ipcRenderer.invoke("download:setApiConfig", cfg),
    /** Busca params da API (com cache TTL diário). force=true força refetch. */
    getParams: (force) => ipcRenderer.invoke("download:getParams", force),
    /** Verifica se o servidor de arquivos está acessível */
    checkConnection: () => ipcRenderer.invoke("download:checkConnection"),
    /** Inicia download de uma lista de arquivos */
    start: (files) => ipcRenderer.invoke("download:start", files),
    /** Cancela o download em andamento */
    cancel: () => ipcRenderer.invoke("download:cancel"),
    /** Pausa o download (mantém a fila). */
    pause: () => ipcRenderer.invoke("download:pause"),
    /** Retoma um download pausado. */
    resume: () => ipcRenderer.invoke("download:resume"),
    /** True se houver download em andamento. */
    isDownloading: () => ipcRenderer.invoke("download:isDownloading"),
    /** Verifica integridade local de uma lista de arquivos */
    checkFiles: (files) => ipcRenderer.invoke("download:checkFiles", files),

    // Eventos de progresso — retornam função de cleanup (off listener)
    onProgress: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("download:progress", handler);
      return () => ipcRenderer.off("download:progress", handler);
    },
    onFileDone: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("download:file-done", handler);
      return () => ipcRenderer.off("download:file-done", handler);
    },
    onFileError: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("download:file-error", handler);
      return () => ipcRenderer.off("download:file-error", handler);
    },
    onQueueDone: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("download:queue-done", handler);
      return () => ipcRenderer.off("download:queue-done", handler);
    },
    onQueueCancelled: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("download:queue-cancelled", handler);
      return () => ipcRenderer.off("download:queue-cancelled", handler);
    },
  },

  // -------------------------------------------------------------------------
  // Vídeos online baixados (projeção sem anúncios)
  // -------------------------------------------------------------------------

  onlineVideo: {
    /** Estado das ferramentas e do cache: { supported, ready, count, size, ... } */
    status: () => ipcRenderer.invoke("onlineVideo:status"),
    /**
     * Garante o vídeo em disco. Resolve `{ ok, url, ... }` ou `{ ok: false, error: { kind } }`.
     * `opts`: `{ maxHeight, priority: "foreground" | "background", keep }`.
     */
    ensure: (id, opts) => ipcRenderer.invoke("onlineVideo:ensure", id, opts),
    /**
     * Toca já, sem esperar o download: baixa uma vez, aos pedaços, e devolve endereços
     * `louvorja://onlinestream/…` de onde as janelas leem. Resolve
     * `{ ok, video: { url, height }, audio: { url }, muxed, duration, cached }` ou
     * `{ ok: false, error: { kind } }`. `opts`: `{ maxHeight, keep }`.
     */
    stream: (id, opts) => ipcRenderer.invoke("onlineVideo:stream", id, opts),
    /** Cancela o download (ou a busca de URL) do vídeo, se houver. */
    cancel: (id) => ipcRenderer.invoke("onlineVideo:cancel", id),
    /** Consulta direta de um único vídeo no cache. */
    has: (id) => ipcRenderer.invoke("onlineVideo:has", id),
    /** Vídeos em disco: [{ id, size, usedAt, kept }] */
    list: () => ipcRenderer.invoke("onlineVideo:list"),
    /**
     * Resolve os links do vídeo antes do play, sem baixar: o próximo `stream` dele
     * começa sem consultar o YouTube. `opts`: `{ maxHeight }`. Resolve `{ ok }`.
     */
    prefetch: (id, opts) => ipcRenderer.invoke("onlineVideo:prefetch", id, opts),
    /** Conta do YouTube para o yt-dlp: `{ loggedIn }`. Os cookies nunca chegam ao renderer. */
    accountStatus: () => ipcRenderer.invoke("onlineVideo:accountStatus"),
    /** Abre a janela de login do Google; resolve quando ela fecha, com o novo estado. */
    accountLogin: () => ipcRenderer.invoke("onlineVideo:accountLogin"),
    accountLogout: () => ipcRenderer.invoke("onlineVideo:accountLogout"),
    /**
     * Vídeos de um canal (do mais recente ao mais antigo) ou de uma playlist, sem baixar.
     * `source`: `{ kind: "channel" | "playlist", id }` — id do canal (UC…), @ dele ou id
     * da playlist. `range`: `{ start, count }` (1-based, até 50). Resolve
     * `{ ok, title, channel, thumbnail, entries: [{ id, title, duration }], hasMore }`.
     */
    collection: (source, range) => ipcRenderer.invoke("onlineVideo:collection", source, range),
    /** Manda manter um vídeo já baixado: o despejo por espaço não o leva. */
    keep: (id) => ipcRenderer.invoke("onlineVideo:keep", id),
    /** Instala yt-dlp e ffmpeg de antemão, em silêncio. Resolve `{ ok, ready }`. */
    prepare: () => ipcRenderer.invoke("onlineVideo:prepare"),
    remove: (id) => ipcRenderer.invoke("onlineVideo:remove", id),
    clear: () => ipcRenderer.invoke("onlineVideo:clear"),
    /** Copia o vídeo baixado para o destino escolhido no diálogo do sistema. */
    exportVideo: (id, name) => ipcRenderer.invoke("onlineVideo:exportVideo", id, name),
    /** Progresso do download iniciado por esta janela — retorna cleanup. */
    onProgress: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("onlineVideo:progress", handler);
      return () => ipcRenderer.off("onlineVideo:progress", handler);
    },
  },

  // -------------------------------------------------------------------------
  // Quadros de áudio que o Chromium recusa, trocados por silêncio na entrega
  // -------------------------------------------------------------------------

  audioRepair: {
    /** Começa a conferência de um `louvorja://local/…` e diz se cabe a esta janela varrer. */
    begin: (url) => ipcRenderer.invoke("audioRepair:begin", url),
    /** Bytes dos quadros `[from, from + count)` da varredura `token`. */
    read: (token, from, count) => ipcRenderer.invoke("audioRepair:read", token, from, count),
    /** `{ upto, bad, done }` ou `{ abort: true }`. */
    report: (token, result) => ipcRenderer.invoke("audioRepair:report", token, result),
  },

  // -------------------------------------------------------------------------
  // Vídeo local que segue depois de um trecho danificado
  // -------------------------------------------------------------------------

  videoResilience: {
    /** Veredito e revisões do reparo do arquivo como está (o renderer decide; aqui só se guarda). */
    state: (url) => ipcRenderer.invoke("videoResilience:state", url),
    /** A varredura não achou nada: não precisa varrer de novo. */
    markClean: (url, fileSize) => ipcRenderer.invoke("videoResilience:markClean", url, fileSize),
    /** Acrescenta ao anexo uma revisão montada pelo renderer (`?lj_fix=<revisão>` passa a valer). */
    saveRevision: (url, revision) => ipcRenderer.invoke("videoResilience:saveRevision", url, revision),
    /** A varredura cobriu o arquivo inteiro: a revisão gravada é a final. */
    completeRepair: (url, revision) => ipcRenderer.invoke("videoResilience:completeRepair", url, revision),
  },

  // -------------------------------------------------------------------------
  // D4 — Gerenciamento de monitores e janelas de projeção
  // -------------------------------------------------------------------------

  displays: {
    /** Lista todos os displays conectados com metadata (id, label, bounds, primary, ...) */
    list: () => ipcRenderer.invoke("displays:list"),
    /** Retorna o display preferido de uma feature {id, bounds} */
    getPreferred: (feature) => ipcRenderer.invoke("displays:getPreferred", feature),
    /** Salva preferência de display para uma feature */
    setPreferred: (feature, displayId) => ipcRenderer.invoke("displays:setPreferred", feature, displayId),
    /** Retorna todas as preferências salvas de monitor por feature */
    getPrefs: () => ipcRenderer.invoke("displays:getPrefs"),
    /** Estado de cada papel (Projeção / Retorno / Operador) */
    getRoles: () => ipcRenderer.invoke("displays:getRoles"),
    /** Atribui um monitor a um papel */
    setRole: (role, displayId) => ipcRenderer.invoke("displays:setRole", role, displayId),
    /** Papel efetivo de uma feature */
    getFeatureRole: (feature) => ipcRenderer.invoke("displays:getFeatureRole", feature),
    /** Define qual papel uma feature usa (null = mesma janela) */
    setFeatureRole: (feature, role) =>
      ipcRenderer.invoke("displays:setFeatureRole", feature, role),
    /** Mostra overlays de identificação em todos os monitores por durationMs */
    identify: (durationMs) => ipcRenderer.invoke("displays:identify", durationMs),
    /**
     * Assina mudanças de monitor (conectar, desconectar, mudar resolução).
     * Devolve a função de cleanup.
     */
    onChanged: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on("displays:changed", handler);
      return () => ipcRenderer.off("displays:changed", handler);
    },
  },

  windows: {
    /** Abre janela de projeção em monitor específico. Retorna { id } da BrowserWindow. */
    open: (options) => ipcRenderer.invoke("windows:open", options),
    /** Fecha a janela de uma feature, se estiver aberta */
    close: (feature) => ipcRenderer.invoke("windows:close", feature),
    /** Lista features com janelas abertas */
    listOpen: () => ipcRenderer.invoke("windows:listOpen"),
    /** Liga/desliga always-on-top de uma janela aberta */
    setAlwaysOnTop: (feature, on) =>
      ipcRenderer.invoke("windows:setAlwaysOnTop", feature, on),
    /**
     * Encaminha uma tecla para uma janela de projeção (ex.: a do Site).
     * Devolve `{ ok, reason? }` — quem chama usa o `ok` para corrigir a
     * própria noção de "projeção aberta" quando a janela já morreu.
     */
    sendKey: (feature, key) => ipcRenderer.invoke("windows:sendKey", { feature, key }),
    /** Mostra/oculta janelas de projeção fullscreen na barra de tarefas */
    setTaskbarVisibility: (show) =>
      ipcRenderer.invoke("windows:setTaskbarVisibility", show),
  },

  /*
   * PowerPoint fiel: o main instala as fontes que faltam e o PowerPoint (ou o
   * LibreOffice) salva o .pptx como PDF. Ver `electron/main/pptx/`.
   */
  pptx: {
    status: (engine) => ipcRenderer.invoke("pptx:status", { engine }),
    /** Abre Ajustes → Privacidade e Segurança → Arquivos e Pastas (macOS 27+). */
    openPermissionSettings: () => ipcRenderer.invoke("pptx:openPermissionSettings"),
    /** Pendente durante a conversão; devolve `{ ok, path }` ou `{ ok: false, code, message }`. */
    /** `force`: ignora o PDF guardado ("Gerar de novo"). */
    convert: (path, force, engine) => ipcRenderer.invoke("pptx:convert", { path, force: force === true, engine }),
    /** Abre o diálogo nativo de fontes e instala as escolhidas. */
    installFonts: () => ipcRenderer.invoke("pptx:installFonts"),
    /** Modo nativo: o PowerPoint apresenta no PA (animações e mídias). */
    features: (path) => ipcRenderer.invoke("pptx:features", { path }),
    nativeStart: (path, startIndex, engine) => ipcRenderer.invoke("pptx:nativeStart", { path, startIndex, engine }),
    nativeNav: (action, index) => ipcRenderer.invoke("pptx:nativeNav", { action, index }),
    nativeEnd: () => ipcRenderer.invoke("pptx:nativeEnd"),
    nativeState: () => ipcRenderer.invoke("pptx:nativeState"),
    onNativeState: (cb) => {
      const handler = (_e, data) => cb?.(data);
      ipcRenderer.on("pptx:native-state", handler);
      return () => ipcRenderer.off("pptx:native-state", handler);
    },
    /** Instala fontes arrastadas (.ttf, .otf ou .zip). */
    installFontPaths: (paths) => ipcRenderer.invoke("pptx:installFontPaths", { paths }),
    /** Andamento (fontes, conversão). Devolve a função de cleanup. */
    onProgress: (cb) => {
      const handler = (_e, data) => cb?.(data);
      ipcRenderer.on("pptx:progress", handler);
      return () => ipcRenderer.off("pptx:progress", handler);
    },
  },

  /*
   * Integração Canva. Segredos (Client Secret, access/refresh token) não
   * passam por aqui: só resultado já validado no main. Ver
   * `electron/main/canva/` — o cofre é `storage/canva_secrets.json`.
   */
  canva: {
    status: () => ipcRenderer.invoke("canva:status"),
    /** Grava Client ID/Secret no cofre; nunca os devolve. */
    setCredentials: (clientId, clientSecret) =>
      ipcRenderer.invoke("canva:setCredentials", { clientId, clientSecret }),
    /** Pendente até o usuário autorizar no navegador (ou o tempo acabar). */
    connect: () => ipcRenderer.invoke("canva:connect"),
    disconnect: () => ipcRenderer.invoke("canva:disconnect"),
    /**
     * Login no site do Canva numa janela normal, na mesma sessão da projeção.
     * Pendente até o operador concluir ou fechar a janela.
     */
    webLogin: () => ipcRenderer.invoke("canva:webLogin"),
    /** Apaga os cookies do Canva na partição da projeção. Não mexe na API. */
    webLogout: () => ipcRenderer.invoke("canva:webLogout"),
    /** `view: "designs"` lista designs; sem ele, itens da pasta (raiz = `root`). */
    items: (payload) => ipcRenderer.invoke("canva:items", payload),
    /** `view_url` novo a cada clique — o do Canva expira. */
    designUrl: (designId) => ipcRenderer.invoke("canva:designUrl", { designId }),
    /**
     * Exporta o design como PDF para o disco e devolve o caminho local.
     * "Projetar como: PDF" — pendente durante o job do Canva (até ~1 min).
     */
    exportPdf: (designId) => ipcRenderer.invoke("canva:exportPdf", { designId }),
    /**
     * Exporta o design como JPG (imagem inteira) e devolve o caminho local.
     * A API do Canva só dá thumbnail (~595 px) ou export — a imagem toda sai
     * daqui. Pendente durante o job (até ~1 min na primeira vez).
     */
    exportImg: (designId) => ipcRenderer.invoke("canva:exportImg", { designId }),
    /** PDFs já guardados (designId → updated_at) — acende o selo no card. */
    cachedPdfs: () => ipcRenderer.invoke("canva:cachedPdfs"),
    /** Apaga o PDF e o meta de um design, a pedido do operador. */
    clearCachedPdf: (designId) => ipcRenderer.invoke("canva:clearCachedPdf", { designId }),
    /**
     * Apaga o cache inteiro. É o efeito aceito ao trocar a qualidade do
     * export: PDF de `pro` e de `regular` são arquivos diferentes.
     * @returns {Promise<{ok: boolean, removidos?: number}>}
     */
    clearCachedPdfs: () => ipcRenderer.invoke("canva:clearCachedPdfs"),
    /**
     * A janela de projeção parou numa tela de login do Canva — a sessão do
     * site não vale mais. Limpa o selo e devolve função de cleanup.
     * @param {(data: {url: string}) => void} cb
     * @returns {() => void}
     */
    onLoginWall: (cb) => {
      const handler = (_e, data) => cb?.(data);
      ipcRenderer.on("site:login-wall", handler);
      return () => ipcRenderer.off("site:login-wall", handler);
    },
  },

  /**
   * Ciclo da tela de loading da projeção de Site.
   *
   * O renderer abre os loaders, abre as janelas de Site e só ENTÃO chama
   * `aguardar()` — é isso que diz ao main quais janelas ele deve esperar, sem
   * adivinhar (a de retorno pode nem existir: opção desligada ou sem monitor).
   * Quando todas estiverem prontas, o main manda `pronto: true` para as duas
   * telas de loading ao mesmo tempo; elas dão fade e o main as fecha.
   */
  siteLoader: {
    onPronto: (cb) => {
      const handler = (_e, data) => cb?.(data);
      ipcRenderer.on("site-loader:pronto", handler);
      return () => ipcRenderer.off("site-loader:pronto", handler);
    },
    aguardar: () => ipcRenderer.invoke("site-loader:aguardar"),
  },

  // F5.1 — Iniciar com o sistema operacional
  appLogin: {
    set: (enabled) => ipcRenderer.invoke("app:setLoginItem", enabled),
    get: () => ipcRenderer.invoke("app:getLoginItem"),
  },

  // Acervo da versão clássica, usado só para leitura.
  classic: {
    detect: () => ipcRenderer.invoke("classic:detect"),
    validate: (dir) => ipcRenderer.invoke("classic:validate", dir),
    getSource: () => ipcRenderer.invoke("classic:getSource"),
    setSource: (opts) => ipcRenderer.invoke("classic:setSource", opts),
    import: (opts) => ipcRenderer.invoke("classic:import", opts),
  },

  // Estado da conexão, apurado pelo processo principal.
  net: {
    getStatus: () => ipcRenderer.invoke("net:getStatus"),
    onStatus: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("net:status", handler);
      return () => ipcRenderer.off("net:status", handler);
    },
  },

  // S2 — Armazenamento (visibilidade + gerenciamento)
  storage: {
    /** Estatísticas: tamanho ocupado por categoria + caminhos. */
    stats: () => ipcRenderer.invoke("storage:stats"),
    /** Pasta de dados pedida e motivo, quando o app teve de abrir em outra. */
    dataDirIssue: () => ipcRenderer.invoke("storage:dataDirIssue"),
    /** Limpa cache de JSON (banco). */
    /** Limpa toda a mídia local (mp3, imagens). */
    clearFiles: () => ipcRenderer.invoke("storage:clearFiles"),
    /** Remove arquivos JSON do cache por prefixo. */
    checkJson: (keys) => ipcRenderer.invoke("storage:checkJson", keys),
    removeJsonByPrefix: (prefix) => ipcRenderer.invoke("storage:removeJsonByPrefix", prefix),
    /** Remove arquivos locais que não estão na lista do servidor. */
    clearUnused: (remoteFiles) => ipcRenderer.invoke("storage:clearUnused", remoteFiles),
    /** Compara servidor vs local — retorna { missing, damaged, extra }. */
    verify: (remoteFiles) => ipcRenderer.invoke("storage:verify", remoteFiles),
    /** Abre a pasta de mídia no explorer do SO. */
    openDir: (kind) => ipcRenderer.invoke("storage:openDir", kind),
    /** Mostra dialog de seleção de pasta. */
    chooseDir: () => ipcRenderer.invoke("storage:chooseDir"),
    /** Mostra dialog de seleção de arquivo único. Retorna o caminho completo ou null. */
    chooseFile: (kind) => ipcRenderer.invoke("storage:chooseFile", kind),
    /** Mostra dialog de seleção de imagem com filtro de tipos. Retorna o caminho completo ou null. */
    chooseImage: () => ipcRenderer.invoke("storage:chooseImage"),
    /** Perfil privado e pastas independentes do acervo e dos vídeos. */
    locations: () => ipcRenderer.invoke("storage:locations"),
    configureLocations: (locations) => ipcRenderer.invoke("storage:configureLocations", locations),
    completeSetup: () => ipcRenderer.invoke("storage:completeSetup"),
    privatePathMappings: () => ipcRenderer.invoke("storage:privatePathMappings"),
    restart: () => ipcRenderer.invoke("storage:restart"),
    /** "reset" (começar do zero) ou "reimport" (trazer de volta a versão anterior); reinicia o app. */
    recover: (action, options) => ipcRenderer.invoke("storage:recover", action, options),
    olderVersion: () => ipcRenderer.invoke("storage:olderVersion"),
    keepCurrentVersion: () => ipcRenderer.invoke("storage:keepCurrentVersion"),
    /** Auto-limpeza FIFO ao ultrapassar maxBytes. */
    enforceQuota: (maxBytes) => ipcRenderer.invoke("storage:enforceQuota", maxBytes),
    /** Lista arquivos de um diretório local (para auto-populate). */
    readDir: (dirPath) => ipcRenderer.invoke("storage:readDir", dirPath),
    /** Um nível de uma pasta, com tamanho e data (navegador de arquivos). */
    listDir: (dirPath) => ipcRenderer.invoke("files:listDir", dirPath),
    /** Quais destes arquivos estão só na nuvem: `{ caminho: "local" | "cloud" }`. */
    cloudStates: (paths) => ipcRenderer.invoke("files:cloudStates", paths),
    /** Traz o arquivo da nuvem para o computador; o andamento chega por `onCloudProgress`. */
    cloudDownload: (filePath) => ipcRenderer.invoke("files:cloudDownload", filePath),
    onCloudProgress: (cb) => {
      const listener = (_e, data) => cb(data);
      ipcRenderer.on("files:cloudProgress", listener);
      return () => ipcRenderer.removeListener("files:cloudProgress", listener);
    },
    /** Histórico da série de vídeos da pasta (`.louvorja-serie.json`); `series: null` se não é série. */
    seriesRead: (dirPath) => ipcRenderer.invoke("files:seriesRead", dirPath),
    /** Aplica uma operação (`play`, `undo`, `restart`, `create`, `settings`) ao histórico do disco. */
    seriesApply: (dirPath, op) => ipcRenderer.invoke("files:seriesApply", dirPath, op),
    /** Resolve cópias em conflito do histórico: `"merge"` ou o nome da versão a manter. */
    seriesResolve: (dirPath, choice) => ipcRenderer.invoke("files:seriesResolve", dirPath, choice),
    /** Renomeia um arquivo (mesma extensão, sem sobrescrever); a série e a marca de oculto seguem o nome. */
    renameFile: (filePath, newName) => ipcRenderer.invoke("files:rename", filePath, newName),
    /** Marca ou desmarca "não mostrar" — gravado na própria pasta (`.louvorja-ocultos.json`). */
    setFileHidden: (filePath, hidden) => ipcRenderer.invoke("files:setHidden", filePath, hidden),
    /** Move o arquivo para a Lixeira do sistema. */
    trashFile: (filePath) => ipcRenderer.invoke("files:trash", filePath),
    /** Mostra o arquivo no Finder/Explorer. */
    revealFile: (filePath) => ipcRenderer.invoke("files:reveal", filePath),
    /**
     * Pasta da igreja (programas e modelos do Modo apresentação):
     * `stat`, `read`, `write`, `list`, `conflicts`, `resolve`.
     */
    church: (op, ...args) => ipcRenderer.invoke("files:church", op, ...args),
    /** Nome deste computador, para "salvo no computador X". */
    computerName: () => ipcRenderer.invoke("files:computerName"),
    /** PowerPoint → PDF pelo PowerPoint instalado (com cache). */
    /** `opts.force`: "Gerar de novo" (ignora o PDF guardado). */
    convertPresentation: (filePath, opts) =>
      ipcRenderer.invoke("files:convertPresentation", filePath, opts && opts.force === true ? { force: true } : undefined),
    /** Verifica quais arquivos remotos já estão no disco. */
    checkLocal: (remotePaths) => ipcRenderer.invoke("storage:checkLocal", remotePaths),
    /** Remove arquivos de mídia do cache local (paths remotos relativos). */
    removeFiles: (remotePaths) => ipcRenderer.invoke("storage:removeFiles", remotePaths),
    /** Soma bytes no disco para uma lista de paths remotos. */
    sizeOfPaths: (remotePaths) => ipcRenderer.invoke("storage:sizeOfPaths", remotePaths),
    /** Liga/desliga auto-cache ao reproduzir mídia. */
    setAutoCache: (enabled) => ipcRenderer.invoke("storage:setAutoCache", enabled),
  },

  /**
   * Arquivos das bibliotecas no acervo. Só o main decide onde gravar; o
   * renderer manda o tipo, o id do registro e os bytes/path de origem.
   */
  libraryFiles: {
    storePath: (input) => ipcRenderer.invoke("libraryFiles:storePath", input),
    begin: (input) => ipcRenderer.invoke("libraryFiles:begin", input),
    write: (token, chunk) => ipcRenderer.invoke("libraryFiles:write", token, chunk),
    end: (token) => ipcRenderer.invoke("libraryFiles:end", token),
    abort: (token) => ipcRenderer.invoke("libraryFiles:abort", token),
    openRead: (rel) => ipcRenderer.invoke("libraryFiles:openRead", rel),
    readChunk: (token, length) => ipcRenderer.invoke("libraryFiles:readChunk", token, length),
    closeRead: (token) => ipcRenderer.invoke("libraryFiles:closeRead", token),
    stageBegin: (input) => ipcRenderer.invoke("libraryFiles:stageBegin", input),
    commitRestore: (restoreToken, rels) =>
      ipcRenderer.invoke("libraryFiles:commitRestore", restoreToken, rels),
    rollbackRestore: (restoreToken, committed) =>
      ipcRenderer.invoke("libraryFiles:rollbackRestore", restoreToken, committed),
    markRestoreCommitted: (restoreToken) =>
      ipcRenderer.invoke("libraryFiles:markRestoreCommitted", restoreToken),
    listPendingRestores: () => ipcRenderer.invoke("libraryFiles:listPendingRestores"),
    cleanupRestore: (restoreToken) =>
      ipcRenderer.invoke("libraryFiles:cleanupRestore", restoreToken),
    remove: (rel) => ipcRenderer.invoke("libraryFiles:remove", rel),
    info: (rel) => ipcRenderer.invoke("libraryFiles:info", rel),
    /** Copia o arquivo da biblioteca para o destino escolhido no sistema. */
    export: (rel, name) => ipcRenderer.invoke("libraryFiles:export", rel, name),
    freeSpace: () => ipcRenderer.invoke("libraryFiles:freeSpace"),
    prune: (knownPaths, options) => ipcRenderer.invoke("libraryFiles:prune", knownPaths, options),
  },

  /** Sink de exportação do pacote da liturgia, gravado direto no destino. */
  libraryExport: {
    choose: (input) => ipcRenderer.invoke("libraryExport:choose", input),
    write: (token, chunk) => ipcRenderer.invoke("libraryExport:write", token, chunk),
    end: (token) => ipcRenderer.invoke("libraryExport:end", token),
    abort: (token) => ipcRenderer.invoke("libraryExport:abort", token),
  },

  /** Abre um arquivo no programa padrão do sistema operacional. */
  shell: {
    openPath: (filePath) => ipcRenderer.invoke("shell:openPath", filePath),
  },

  // -------------------------------------------------------------------------
  // D5 — Servidor HTTP embarcado
  // -------------------------------------------------------------------------

  httpServer: {
    /** Inicia o servidor HTTP. Retorna { port, token }. */
    start: (opts) => ipcRenderer.invoke("httpServer:start", opts),
    /** Para o servidor HTTP. */
    stop: () => ipcRenderer.invoke("httpServer:stop"),
    /** Retorna { running, port, token, sse, externalRoutesEnabled }. */
    status: () => ipcRenderer.invoke("httpServer:status"),
    /** Ativa/desativa rotas externas (SSE, API, aliases Delphi). */
    setExternalRoutes: (enabled) => ipcRenderer.invoke("httpServer:setExternalRoutes", enabled),
    /** Retorna lista de IPs IPv4 locais (não-loopback). */
    localIps: () => ipcRenderer.invoke("httpServer:localIps"),
    /** Retorna o nome da máquina na rede local (ex: "MacBook-Pro.local"). */
    hostname: () => ipcRenderer.invoke("httpServer:hostname"),
    /** Regenera token (revoga acessos antigos). Retorna novo token. */
    resetToken: () => ipcRenderer.invoke("httpServer:resetToken"),
    setToken: (token) => ipcRenderer.invoke("httpServer:setToken", token),
    /** Retorna configurações de dispositivos (only_authorized_devices etc.). */
    getDeviceSettings: () => ipcRenderer.invoke("httpServer:getDeviceSettings"),
    /** Atualiza configurações de dispositivos. */
    setDeviceSettings: (settings) => ipcRenderer.invoke("httpServer:setDeviceSettings", settings),
    /**
     * Responde a uma consulta HTTP iniciada pelo main. O renderer nunca escolhe
     * o canal IPC: somente devolve o request id emitido pelo registro limitado.
     */
    respond: (requestId, payload) => {
      if (typeof requestId !== "string" || !HTTP_RENDERER_REQUEST_ID_RE.test(requestId)) {
        return false;
      }
      ipcRenderer.send(HTTP_RENDERER_RESPONSE_CHANNEL, { requestId, payload });
      return true;
    },
  },

  /**
   * Encaminha mensagens do BroadcastChannel local para os clients SSE
   * conectados ao servidor HTTP (OBS, celular, navegador remoto).
   * Chamado apenas pela janela principal — `Broadcast.ts` faz isso
   * automaticamente. Em janelas auxiliares vira no-op no main process.
   *
   * Usa `send` (one-way) em vez de `invoke` para não bloquear o emissor
   * em cada slide_change — a entrega via SSE é fire-and-forget.
   */
  transmission: {
    broadcast: (msg) => ipcRenderer.send("transmission:broadcast", msg),

    /**
     * Escuta broadcasts relayados pelo main process — necessário quando
     * janelas de projeção carregam via HTTP (origem diferente) e o
     * BroadcastChannel cross-origin não funciona.
     */
    onBroadcastRelay(cb) {
      const handler = (_e, msg) => cb(msg);
      ipcRenderer.on("broadcast:relay", handler);
      return () => ipcRenderer.off("broadcast:relay", handler);
    },

    /**
     * Disparado pelo main process quando o servidor sobe — pede ao
     * renderer que reemita REQUEST_*_STATE para que slide/versículo/valor
     * de módulo atual seja capturado e enviado aos clients SSE recém-
     * conectados. Sem isso, ligar o servidor com música já tocando
     * deixava o cliente em branco até a próxima troca.
     */
    onRequestState(cb) {
      const handler = () => cb();
      ipcRenderer.on("transmission:request-state", handler);
      return () => ipcRenderer.off("transmission:request-state", handler);
    },

    /**
     * Mensagem de chat recebida de device remoto via HTTP/IPC.
     * O main process envia quando POST /api/chat é chamado.
     */
    onChatMessage(cb) {
      const handler = (_e, msg) => cb(msg);
      ipcRenderer.on("transmission:chat-message", handler);
      return () => ipcRenderer.off("transmission:chat-message", handler);
    },
  },

  // -------------------------------------------------------------------------
  // D6 — Atalhos globais OS-level (globalShortcut)
  // -------------------------------------------------------------------------

  shortcuts: {
    /** Registra os Media keys globais. Retorna { ok, registered, failed }. */
    enable: () => ipcRenderer.invoke("shortcuts:enable"),
    /** Desregistra todos os atalhos globais. Retorna { ok }. */
    disable: () => ipcRenderer.invoke("shortcuts:disable"),
    /** Retorna { enabled, registered }. */
    status: () => ipcRenderer.invoke("shortcuts:status"),
    /** Persiste a preferência no userStore (auto-enable no próximo boot). */
    savePreference: (enabled) => ipcRenderer.invoke("shortcuts:savePreference", enabled),

    /**
     * Escuta ações de atalho despachadas pelo main process.
     * Chamado pelo Shortcuts.js no renderer.
     *
     * @param {(data: { action: string, payload: object }) => void} cb
     * @returns {() => void} cleanup
     */
    onShortcut(cb) {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("shortcut", handler);
      return () => ipcRenderer.off("shortcut", handler);
    },
  },

  // -------------------------------------------------------------------------
  // Dispositivos autorizados
  // -------------------------------------------------------------------------

  devices: {
    /** Retorna a lista de dispositivos autorizados. */
    list: () => ipcRenderer.invoke("devices:list"),
    /** Salva a lista completa de dispositivos e notifica outras janelas. */
    save: (deviceList) => ipcRenderer.invoke("devices:save", deviceList),
    /** Escuta mudanças na lista de dispositivos (fan-out do main). */
    onChanged(cb) {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("devices:changed", handler);
      return () => ipcRenderer.off("devices:changed", handler);
    },
    /** Escuta device pendente (recém-registrado, aguardando permissões). */
    onPending(cb) {
      const handler = (_e, data) => {
        console.log("[preload] devices:pending recebido:", data?.name, data?.platform, data?.model);
        cb(data);
      };
      ipcRenderer.on("devices:pending", handler);
      return () => ipcRenderer.off("devices:pending", handler);
    },
  },

  // -------------------------------------------------------------------------
  // Janela — os botões de minimizar/maximizar/fechar são do sistema
  // (semáforos no macOS, titleBarOverlay no Windows/Linux); aqui ficam só os
  // ajustes que o app faz em volta deles.
  // -------------------------------------------------------------------------

  window: {
    /**
     * Avisa o main que a UI montou e já pintou. É este sinal que revela a
     * janela principal, que nasce oculta para o operador não ver a tela vazia
     * enquanto o app sobe. Dispare uma vez, depois do primeiro frame.
     */
    signalAppReady: () => ipcRenderer.send("app:ready"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggleMaximize"),
    close: () => ipcRenderer.invoke("window:close"),
    /**
     * macOS: alinha os semáforos ao centro de uma barra de `barHeight` pontos.
     * Para camadas que cobrem a systembar com um cabeçalho de outra altura.
     * Sem argumento, devolve os botões à posição de repouso.
     */
    alignTrafficLights: (barHeight = null) =>
      ipcRenderer.invoke("window:alignTrafficLights", barHeight),
    /**
     * Windows/Linux: leva a faixa dos botões nativos, animando, até uma barra
     * de `barHeight` px. Equivalente de `alignTrafficLights`. Sem argumento,
     * volta à altura de repouso.
     */
    alignTitleBarOverlay: (barHeight = null) =>
      ipcRenderer.invoke("window:alignTitleBarOverlay", barHeight),
  },

  // -------------------------------------------------------------------------
  // D9.4 — Power Save Blocker (impede tela dormir durante modo culto)
  // -------------------------------------------------------------------------

  powerBlocker: {
    /** Inicia o bloqueio de power save. Retorna { ok, id, alreadyStarted? }. */
    start: () => ipcRenderer.invoke("powerBlocker:start"),
    /** Para o bloqueio de power save. Retorna { ok }. */
    stop: () => ipcRenderer.invoke("powerBlocker:stop"),
    /** Retorna { active, id }. */
    status: () => ipcRenderer.invoke("powerBlocker:status"),
  },

  // -------------------------------------------------------------------------
  // D8 — Auto-update do app via GitHub Releases
  // -------------------------------------------------------------------------

  updater: {
    /** Verifica manualmente se há nova versão. Retorna { ok, state, error? }. */
    check: () => ipcRenderer.invoke("updater:check"),
    /** Inicia o download da atualização disponível. Retorna { ok, error? }. */
    download: () => ipcRenderer.invoke("updater:download"),
    /** Cancela o download em andamento. */
    cancel: () => ipcRenderer.invoke("updater:cancel"),
    /** Fecha o app e instala a atualização baixada. */
    install: () => ipcRenderer.invoke("updater:install"),
    /** Retorna o estado atual do updater (snapshot). */
    status: () => ipcRenderer.invoke("updater:status"),
    /** Aplica opções da tela Atualizações: { useBeta, autoCheck, autoDownload }. */
    setOptions: (opts) => ipcRenderer.invoke("updater:setOptions", opts),

    // Linux deb/rpm — download manual do asset
    downloadPackage: () => ipcRenderer.invoke("updater:downloadPackage"),
    openPackage: () => ipcRenderer.invoke("updater:openPackage"),
    openReleasePage: () => ipcRenderer.invoke("updater:openReleasePage"),
    getReleaseNotes: (version) => ipcRenderer.invoke("updater:getReleaseNotes", version),
    getInstallType: () => ipcRenderer.invoke("updater:getInstallType"),
    onPackageProgress: (cb) => {
      const handler = (_e, data) => cb(data);
      ipcRenderer.on("updater:package-progress", handler);
      return () => ipcRenderer.off("updater:package-progress", handler);
    },

    /**
     * Escuta mudanças de estado do updater enviadas pelo main process.
     * O main faz webContents.send("updater:state", state) sempre que o estado muda.
     *
     * @param {(state: object) => void} cb
     * @returns {() => void} cleanup
     */
    onStateChange(cb) {
      const handler = (_e, state) => cb(state);
      ipcRenderer.on("updater:state", handler);
      return () => ipcRenderer.off("updater:state", handler);
    },
  },

  /**
   * Arquivos que o sistema mandou abrir neste app (duplo clique num .slja,
   * "Abrir com"). `subscribe` escuta os que chegam; `ready` avisa o main que o
   * listener existe e devolve os que chegaram antes dele.
   */
  openFiles: {
    subscribe(cb) {
      const handler = (_e, paths) => cb(paths);
      ipcRenderer.on("app:open-files", handler);
      return () => ipcRenderer.off("app:open-files", handler);
    },
    ready: () => ipcRenderer.invoke("app:open-files-ready"),
  },

  /**
   * Registra um callback para eventos emitidos pelo servidor HTTP ao renderer.
   * Eventos: "http:song-slides", "http:open-song", "http:drawing-number",
   * "http:drawing-name", "http:libras-bundle", "http:overlay-image", "http:projections-close",
   * "http:online-videos", "http:custom-music", "http:music-album", "http:background-sound",
   * "http:volume", "http:media-library", "http:draw", "http:presenter"
   * Retorna função de cleanup que remove todos os listeners.
   *
   * @param {(eventType: string, data: object) => void} cb
   * @returns {() => void} cleanup
   */
  onHttpEvent(cb) {
    const events = [
      "http:song-slides",
      "http:open-song",
      "http:drawing-number",
      "http:drawing-name",
      "http:libras-bundle",
      "http:overlay-image",
      "http:projections-close",
      "http:online-videos",
      "http:custom-music",
      "http:music-album",
      "http:background-sound",
      "http:volume",
      "http:media-library",
      "http:draw",
      "http:presenter",
      "http:media",
      "http:stopwatch",
    ];
    const handlers = events.map((evt) => {
      const handler = (_e, data) => cb(evt, data);
      ipcRenderer.on(evt, handler);
      return [evt, handler];
    });
    return () => handlers.forEach(([evt, h]) => ipcRenderer.off(evt, h));
  },
});
