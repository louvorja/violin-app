/**
 * Platform.js — Adapter web/desktop para o LouvorJA.
 *
 * Detecta se a app está rodando no Electron ou no browser/PWA e expõe
 * uma API uniforme para o resto do código Vue.
 *
 * Como detectar:
 *   - No Electron: o preload.cjs injeta `window.louvorjaApi` via contextBridge
 *   - No browser/PWA: `window.louvorjaApi` é undefined
 *
 * Uso nos componentes Vue:
 *   import Platform from "@/helpers/Platform";
 *
 *   if (Platform.isDesktop) {
 *     // Código exclusivo do Electron
 *   }
 *
 * Fases futuras vão expandir este módulo:
 *   D1: Platform.userStore — storage persistente em arquivos JSON
 *   D4: Platform.windows — abrir janelas em monitores específicos
 *   D5: Platform.httpServer — servidor HTTP embarcado
 *   D6: Platform.shortcuts — atalhos globais OS-level
 * @category helper-puro — Seguro no Electron main process; sem APIs Vue.
 */

import { isWebFileStoreSupported, webDownload, webStorage } from "@/helpers/WebFileStore";

const api = typeof window !== "undefined" ? (window.louvorjaApi ?? null) : null;

/** Resposta das operações de arquivo que só o desktop faz, no navegador. */
const _unsupported = () =>
  Promise.resolve(
    /** @type {{ ok: false, error: string }} */ ({ ok: false, error: "unsupported" })
  );

export default {
  /**
   * true quando rodando dentro do Electron, false no browser/PWA.
   * Use isto como guard antes de chamar qualquer método da API.
   */
  isDesktop: !!api,

  /**
   * Referência direta à API injetada pelo preload.
   * null quando rodando no browser/PWA.
   * @type {LouvorjaApi | null}
   */
  api,

  /**
   * Plataforma do sistema operacional.
   * No browser, retorna null.
   *
   * @returns {"win32" | "darwin" | "linux" | null}
   */
  get platform() {
    return api ? api.platform : null;
  },

  /**
   * Versão do Electron em execução.
   * null quando rodando no browser/PWA.
   *
   * @returns {string | null}
   */
  get electronVersion() {
    return api ? api.version : null;
  },

  /** true no macOS, inclusive no browser/PWA, para atalhos e rótulos. */
  get isMac() {
    if (this.platform) return this.platform === "darwin";
    if (typeof navigator === "undefined") return false;
    return /mac/i.test(navigator.platform || navigator.userAgent || "");
  },

  /** Informações do executável expostas por um canal IPC específico. */
  get app() {
    return api?.app ?? null;
  },

  /** Ações restritas à tela de desenvolvimento. */
  get dev() {
    return api?.dev ?? null;
  },

  /**
   * true quando a app roda em modo desenvolvimento.
   *
   * No Electron, usa o valor real do main process (`ELECTRON_DEV=1` ou
   * executável não empacotado — exposto no preload). No browser/PWA usa o
   * VITE_APP_MODE. Controla recursos exclusivos de dev (ex: tela de
   * "Opções do Desenvolvedor").
   *
   * @returns {boolean}
   */
  get isDev() {
    if (this.isDesktop) return !!(api && api.isDev);
    return typeof import.meta !== "undefined" && import.meta.env?.VITE_APP_MODE === "development";
  },

  /**
   * API de storage persistente em arquivos JSON (<dados>/storage/).
   * Disponível apenas no Electron (D1).
   * null quando rodando no browser/PWA — Storage.js usa localStorage como fallback.
   *
   * @returns {{ read, write, remove, keys, dir } | null}
   */
  get userStore() {
    return api?.userStore ?? null;
  },

  /**
   * Documentos do usuário em arquivos, dentro da pasta de dados (biblioteca de
   * liturgias, playlists, coletâneas). null no browser/PWA — lá o DocStore
   * continua no IndexedDB.
   *
   * @returns {{ read, write, list } | null}
   */
  get docs() {
    return api?.docs ?? null;
  },

  /**
   * Controle do protocolo customizado louvorja:// (D2).
   * Permite ao renderer configurar as URLs remotas no main process.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ setRemoteConfig } | null}
   */
  get protocol() {
    return api?.protocol ?? null;
  },

  /**
   * Controle do cache JSON local em userData/json_db/ (D2).
   * null quando rodando no browser/PWA.
   *
   * @returns {{ expire, dir } | null}
   */
  get jsonCache() {
    return api?.jsonCache ?? null;
  },

  /**
   * Resolve o caminho real de um File (Electron 32+ removeu File.path).
   * null quando rodando no browser/PWA.
   *
   * @returns {{ getPathForFile } | null}
   */
  get webUtils() {
    return api?.getPathForFile ? { getPathForFile: api.getPathForFile } : null;
  },

  /**
   * Acervo da versão clássica em Delphi, usado só para LEITURA. Quem já tem o
   * acervo baixado por lá não precisa baixar de novo.
   *
   * @returns {{ detect, validate, getSource, setSource, import } | null}
   */
  get classic() {
    return api?.classic ?? null;
  },

  /**
   * Estado da conexão apurado pelo processo principal (protocolo, cache de
   * catálogo e downloads). No navegador não existe: lá o renderer é a única
   * fonte que há.
   *
   * @returns {{ getStatus, onStatus } | null}
   */
  get net() {
    return api?.net ?? null;
  },

  /**
   * Cliente de download (D3). No desktop é o downloader do main process; no
   * browser/PWA é o adaptador de Cache Storage de `WebFileStore.ts`, com o
   * mesmo contrato — por isso `useSyncManager` não distingue as plataformas.
   * null só em navegador sem Cache Storage.
   *
   * @returns {{ setApiConfig, getParams, checkConnection, start, cancel, checkFiles,
   *             onProgress, onFileDone, onFileError, onQueueDone, onQueueCancelled } | null}
   */
  get download() {
    return /** @type {any} */ (api?.download ?? (isWebFileStoreSupported() ? webDownload : null));
  },

  /** Sinal de mídia ativa para diagnóstico desktop sem metadados pessoais. */
  get presentation() {
    return api?.presentation ?? null;
  },

  /** Conferência do áudio de vídeos locais (ver AudioPacketScan). */
  get audioRepair() {
    return api?.audioRepair ?? null;
  },

  /** Quadros-chave e visão só de áudio de vídeos locais (ver VideoResilience). */
  get videoResilience() {
    return api?.videoResilience ?? null;
  },

  /**
   * Vídeos do YouTube baixados para projeção sem anúncios, ou deixados prontos de antemão.
   * null quando rodando no browser/PWA — lá só existe o player embutido.
   *
   * @returns {{ status, ensure, stream, cancel, has, list, prefetch, collection, accountStatus, accountLogin, accountLogout, keep, prepare, remove, clear,
   *            exportVideo, onProgress } | null}
   */
  get onlineVideo() {
    return api?.onlineVideo ?? null;
  },

  /**
   * Gerenciamento de displays/monitores (D4).
   * Permite listar displays, identificá-los visualmente e salvar preferências por feature.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ list, getPreferred, setPreferred, getPrefs, identify, onChanged,
   *            getRoles, setRole, getFeatureRole, setFeatureRole } | null}
   */
  get displays() {
    return api?.displays ?? null;
  },

  /**
   * Gerenciamento de janelas de projeção em monitores específicos (D4).
   * Abre BrowserWindows no monitor certo com persistência de preferência.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ open, close, listOpen, setTaskbarVisibility?, sendKey? } | null}
   */
  get windows() {
    return api?.windows ?? null;
  },

  /**
   * Controle do servidor HTTP embarcado (D5).
   * Permite iniciar/parar o servidor e consultar status + token de auth.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ start, stop, status } | null}
   */
  get httpServer() {
    return api?.httpServer ?? null;
  },

  /**
   * Gerenciamento de dispositivos autorizados.
   * Permite listar, salvar e escutar mudanças na lista de devices.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ list, save, onChanged } | null}
   */
  /**
   * API de dispositivos autorizados (D-extension).
   * Permite cadastrar devices remotos com permissões granulares.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ list, save, onChanged, onPending } | null}
   */
  get devices() {
    return api?.devices ?? null;
  },

  /**
   * Atalhos globais OS-level via globalShortcut do Electron (D6).
   * Funcionam mesmo com app minimizado ou outra janela em foco.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ enable, disable, status, savePreference, onShortcut } | null}
   */
  get shortcuts() {
    return api?.shortcuts ?? null;
  },

  /**
   * Auto-update do app via GitHub Releases.
   * Permite verificar, baixar e instalar atualizações do app desktop.
   * null quando rodando no browser/PWA.
   *
   * @returns {{ check, download, cancel, install, status, setOptions,
   *             downloadPackage, openPackage, openReleasePage, getReleaseNotes,
   *             getInstallType, onPackageProgress, onStateChange } | null}
   */
  get updater() {
    return api?.updater ?? null;
  },

  /**
   * Controle do powerSaveBlocker do Electron (D9.4).
   * Impede a tela de dormir/screensaver durante o modo culto.
   * null quando rodando no browser/PWA (sem efeito).
   *
   * @returns {{ start, stop, status } | null}
   */
  get powerBlocker() {
    return api?.powerBlocker ?? null;
  },

  /**
   * Ajustes da janela nativa em volta dos botões do sistema — usado pela
   * SystemBar e pelo AppMenu. null no browser/PWA.
   *
   * @returns {{ signalAppReady, toggleMaximize, close, alignTrafficLights, alignTitleBarOverlay } | null}
   */
  get window() {
    return api?.window ?? null;
  },

  /**
   * Registra um listener para eventos emitidos pelo servidor HTTP (D5).
   * Eventos: "http:song-slides", "http:open-song", "http:drawing-number", "http:drawing-name", "http:draw"
   * Retorna função de cleanup. No-op no browser/PWA.
   *
   * @param {(eventType: string, data: object) => void} cb
   * @returns {() => void}
   */
  onHttpEvent(cb) {
    return api?.onHttpEvent ? api.onHttpEvent(cb) : () => {};
  },

  /**
   * Arquivos que o sistema mandou abrir neste app (duplo clique num .slja,
   * "Abrir com", arrastar sobre o ícone). Entrega os que chegaram antes do
   * listener existir e, depois, os seguintes. No-op no browser/PWA.
   *
   * @param {(paths: string[]) => void} cb  Caminhos absolutos.
   * @returns {() => void} cleanup
   */
  onOpenFiles(cb) {
    const openFiles = api?.openFiles;
    if (!openFiles) return () => {};
    const off = openFiles.subscribe(cb);
    openFiles
      .ready()
      .then((paths) => {
        if (paths?.length) cb(paths);
      })
      .catch((e) => console.warn("[Platform] open-files ready falhou:", e));
    return off;
  },

  /**
   * Gerenciamento de armazenamento local (S2): stats, clear, verify,
   * setFilesDir, openDir, checkLocal, checkJson, removeFiles, sizeOfPaths, setAutoCache.
   * No browser/PWA só existem `checkLocal`, `removeFiles` e `sizeOfPaths`
   * (Cache Storage); pasta de dados, stats e afins são exclusivos do desktop.
   */
  get storage() {
    return /** @type {any} */ (api?.storage ?? (isWebFileStoreSupported() ? webStorage : null));
  },

  /** Lista arquivos de um diretório local (auto-populate). */
  readDir(dirPath) {
    return api?.storage?.readDir?.(dirPath) ?? Promise.resolve([]);
  },

  /** Um nível de uma pasta, com tamanho e data. No navegador: `{ ok: false }`. */
  listDir(dirPath) {
    return api?.storage?.listDir?.(dirPath) ?? _unsupported();
  },

  /** Quais arquivos estão só na nuvem. No navegador: nenhum (`{}`). */
  cloudStates(paths) {
    return api?.storage?.cloudStates?.(paths) ?? Promise.resolve({});
  },

  /** Baixa o arquivo da nuvem para o computador. No navegador: `{ ok: false }`. */
  cloudDownload(filePath) {
    return api?.storage?.cloudDownload?.(filePath) ?? _unsupported();
  },

  /** Andamento dos downloads da nuvem; devolve a função que para de ouvir. */
  onCloudProgress(cb) {
    return api?.storage?.onCloudProgress?.(cb) ?? (() => {});
  },

  /** Histórico da série de vídeos da pasta. No navegador: `{ ok: false }`. */
  seriesRead(dirPath) {
    return api?.storage?.seriesRead?.(dirPath) ?? _unsupported();
  },

  /** Resolve as cópias em conflito do histórico: `"merge"` ou o nome da versão a manter. */
  seriesResolve(dirPath, choice) {
    return api?.storage?.seriesResolve?.(dirPath, choice) ?? _unsupported();
  },

  /** Renomeia um arquivo da biblioteca. No navegador: `{ ok: false }`. */
  renameFile(filePath, newName) {
    return api?.storage?.renameFile?.(filePath, newName) ?? _unsupported();
  },

  /** "Não mostrar" na biblioteca, gravado na pasta. No navegador: `{ ok: false }`. */
  setFileHidden(filePath, hidden) {
    return api?.storage?.setFileHidden?.(filePath, hidden) ?? _unsupported();
  },

  /** Move o arquivo para a Lixeira. No navegador: `{ ok: false }`. */
  trashFile(filePath) {
    return api?.storage?.trashFile?.(filePath) ?? _unsupported();
  },

  /** Mostra o arquivo no Finder/Explorer. No navegador: `{ ok: false }`. */
  revealFile(filePath) {
    return api?.storage?.revealFile?.(filePath) ?? _unsupported();
  },

  /** PowerPoint → PDF pelo PowerPoint do computador. No navegador: `{ ok: false }`. */
  convertPresentation(filePath, opts) {
    return api?.storage?.convertPresentation?.(filePath, opts) ?? _unsupported();
  },

  /** Aplica uma operação ao histórico da série, sobre o que está no disco agora. */
  seriesApply(dirPath, op) {
    return api?.storage?.seriesApply?.(dirPath, op) ?? _unsupported();
  },

  /** Pasta da igreja do Modo apresentação (`stat`, `read`, `write`…). No navegador: `{ ok: false }`. */
  church(op, ...args) {
    return api?.storage?.church?.(op, ...args) ?? _unsupported();
  },

  /** Nome deste computador. No navegador: "". */
  computerName() {
    return api?.storage?.computerName?.() ?? Promise.resolve("");
  },

  /**
   * Detecção da versão clássica Delphi (Windows).
   * { detect() } — retorna { detected, installDir, configDir, lang, folders }.
   * null no browser/PWA.
   */

  /**
   * Iniciar com sistema operacional (F5.1).
   * { set(enabled), get() } via app.setLoginItemSettings.
   * null no browser/PWA.
   */
  get appLogin() {
    return api?.appLogin ?? null;
  },

  /**
   * Sync de UserData cross-window via IPC (fallback ao BroadcastChannel).
   * No desktop, garante que mudanças nas Opções da janela principal cheguem
   * a todas as janelas auxiliares (Projeção, Operador, ObsBible).
   * null no browser/PWA — lá o BroadcastChannel cross-tab é confiável.
   *
   * @returns {{ fetch, patch, onPatch } | null}
   */
  get userdata() {
    return api?.userdata ?? null;
  },

  /**
   * Bridge entre o BroadcastChannel local e os clients SSE remotos do
   * servidor HTTP embarcado (D5). `Broadcast.ts` chama `broadcast(msg)`
   * sempre que envia um evento relayável; o main process filtra (só aceita
   * da janela principal) e empurra para todas as conexões SSE abertas.
   *
   * null no browser/PWA — sem main process, sem encaminhamento.
   *
   * @returns {{ broadcast, onRequestState, onChatMessage, onBroadcastRelay } | null}
   */
  get transmission() {
    return api?.transmission ?? null;
  },

  /**
   * Identifica se a visão atual é de controle remoto/mobile (web).
   * No renderer do Electron, é sempre false.
   */
  get isRemote() {
    if (this.isDesktop) return false;
    return typeof window !== "undefined" && window.location.hash.includes("/remote");
  },
};
