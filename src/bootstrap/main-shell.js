import { createApp, watchEffect } from "vue";
import { createPinia } from "pinia";
import { useConnectivity } from "@/composables/useConnectivity";
import { watchStaleVersion } from "@/helpers/StaleVersion";
import requiresNetwork from "@/directives/requiresNetwork";
import App from "@/App.vue";
import router from "@/router";
import { createI18nInstance, i18nAtual } from "@/i18n";
import $snackbar from "@/helpers/Snackbar";
import { useBackgroundTasks } from "@/composables/useBackgroundTasks";
import VueFullscreen from "vue-fullscreen";
import "@/assets/styles/tokens.css";
import "@/assets/styles/ui.css";
import "@/assets/styles/markdown.css";
import "@/assets/styles/utilities.css";
import "@/assets/styles/main.css";
import "@/assets/styles/fonts.css";
import "@/assets/styles/appmenu-options.css";
//Modules
import ModuleManager from "@/helpers/ModuleManager";
import { renderCategoryTile } from "@/helpers/CategoryTile";
import $storage from "@/helpers/Storage";
import Platform from "@/helpers/Platform";
import $alert from "@/helpers/Alert";
import WakeLock from "@/helpers/WakeLock";
import { installFileDrop } from "@/helpers/FileDrop";
import { LLJA_RE, openLiturgyPackage, openLiturgyPackagePath } from "@/helpers/LiturgyFileOpen";
import {
  auditWebStorage,
  migrateLegacyMediaKeys,
  requestPersistence,
} from "@/helpers/WebFileStore";
import { initAppInstall } from "@/composables/useAppInstall";
import {
  API_URL,
  API_URL_DB,
  API_URL_FILES,
  API_TOKEN,
  API_URL_FALLBACK,
  API_URL_FALLBACK_TOKEN,
} from "@/config/Api";

//Helpers
import Modules from "@/helpers/Modules";
import Dev from "@/helpers/Dev";
import UserData from "@/helpers/UserData";
import AppData from "@/helpers/AppData";
import { anyOpenModuleWants } from "@/config/modules";
import { useFileProjection } from "@/composables/useFileProjection";
import { useBackgroundSound } from "@/composables/useBackgroundSound";
import { refreshLiturgicalAudioPaths } from "@/helpers/LiturgicalAudios";
import { syncFromIdb as syncDevicesFromIdb } from "@/composables/useDevices";
import Path from "@/helpers/Path";
import {
  playBackgroundSoundRecord,
  playDefaultBackgroundSound,
} from "@/helpers/BackgroundSoundPlayback";
import { activateBackgroundProjection } from "@/helpers/BackgroundProjectionPlayback";
import { projectBiblePassage } from "@/helpers/BibleProjection";
import Media from "@/composables/useMedia";
import { useSlides } from "@/composables/useSlides";
import { musicCommandSessionRejectionReason } from "@/presentation/MusicPresentationPacket";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import Broadcast from "@/helpers/Broadcast";
import Database from "@/helpers/Database";
import { readRemoteMusicAlbum } from "@/helpers/RemoteMusicAlbum";
import Liturgy from "@/helpers/Liturgy";
import { initWorshipDocs } from "@/helpers/WorshipDocs";
import { AUDIO_EXT } from "@/constants/FileTypes";
import { openSlja, SLJA_EXT } from "@/helpers/SljaPlayer";
import { heicToJpeg, isHeic } from "@/helpers/ImageConvert";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import { loadCustomMusicCatalog, openCustomMusic } from "@/helpers/CustomMusicCatalog";
import { executeMusic } from "@/helpers/MusicExecution";
import { LITURGY_VERSION_ACTION, MUSIC_EXECUTIONS } from "@/config/MusicAction";
import { DB_TABLE } from "@/constants/DbTables";
import $idb from "@/helpers/IndexedDB";
import { loadAnnouncements } from "@/modules/announcements/storage";
import $docs from "@/helpers/DocStore";
import ScheduledStore from "@/helpers/ScheduledStore";
import ProjectionWindows from "@/helpers/ProjectionWindows";
import Projection from "@/helpers/Projection";
import {
  getImage as getOverlayImage,
  readAllSlots as readAllOverlaySlots,
  writeSlot as writeOverlaySlot,
} from "@/helpers/Overlay";
import Shortcuts from "@/helpers/Shortcuts";
import PlayerMediaSession from "@/helpers/PlayerMediaSession";
import Telemetry from "@/helpers/Telemetry";
import { withTelemetryActionSource } from "@/helpers/TelemetryAction";
import { installRouteTelemetry } from "@/helpers/RouteTelemetry";
import Hotkeys from "@/helpers/Hotkeys";
import PlayerKeyboard from "@/helpers/PlayerKeyboard";
import { HOTKEY } from "@/constants/HotkeyCombos";
import { clearDatabaseCache } from "@/helpers/DatabaseCache";
import { useShell } from "@/composables/useShell";
import { BROADCAST_TYPE } from "@helpers/BroadcastTypes";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { KEYS } from "@/constants/UserDataKeys";
import { FONT, resolveDefaultFont } from "@/config/Fonts";
import { startThemeSync } from "@/composables/useAppTheme";
import { BootOrchestrator } from "@/bootstrap/BootOrchestrator";
import { useLibrasState } from "@/modules/libras/composables/useLibrasState";
import drawModule from "@/modules/draw/state";
import stopwatchModule from "@/modules/stopwatch/state";
import { createDrawProjection } from "@/modules/draw/projection";
import { handleProjectionStateRequest } from "@/helpers/ProjectionStateRequests";
import { listenForVideoStateRequests } from "@/helpers/VideoStateRequest";
import { BiblePresentationAuthority } from "@/presentation/BiblePresentationState";
import { ModulePresentationAuthority } from "@/presentation/ModulePresentationState";
import { nextOverlayEpoch, serializeOverlayState } from "@/presentation/OverlayVisibilityState";
import { canLinkOverlay, projectedFileKind, youtubeVideoId } from "@/modules/liturgy/overlayLink";
import {
  ativarOverlayVinculado,
  desativarOverlayVinculado,
  prepararExecucao,
} from "@/modules/liturgy/linkedOverlay";
import {
  AnnouncementsPresentationAuthority,
  announcementPosition,
  beginAnnouncementIntent,
} from "@/presentation/AnnouncementsPresentationState";

const app = createApp(App);
Telemetry.installVueErrorHandler(app);

/**
 * Renderers auxiliares exibem estado recebido por BroadcastChannel/IPC. Eles
 * não precisam instalar a Ribbon, migrar documentos do operador ou registrar
 * atalhos/HTTP globais — tudo isso pertence à janela principal.
 */
const AUXILIARY_ROUTE_PREFIXES = [
  "/projection",
  "/projecao",
  "/obs",
  "/operator",
  "/clock",
  "/relogio",
  "/popup",
  "/remote",
];

function initialRoutePath() {
  if (typeof window === "undefined") return "/";
  return window.location.hash.replace(/^#/, "").split("?")[0] || window.location.pathname || "/";
}

const isAuxiliaryRenderer = AUXILIARY_ROUTE_PREFIXES.some((prefix) => {
  const route = initialRoutePath();
  return route === prefix || route.startsWith(`${prefix}/`);
});

/**
 * Encerra a projeção bíblica a partir da janela principal.
 *
 * A ação da ribbon só tem quem a escute quando o módulo Bíblia está aberto.
 * Uma projeção iniciada pela Liturgia ou pelo Spotlight precisa fechar do
 * mesmo jeito, então o estado e as janelas são resolvidos aqui.
 */
async function stopBibleProjection() {
  try {
    UserData.set(KEYS.MODULES.BIBLE.IS_PLAYING, false);
    Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
      text: "",
      reference: "",
      active: false,
    });
    await ProjectionWindows.closeBibleWindows();
  } catch (error) {
    console.warn("[bible] falha ao encerrar a projeção:", error?.message || error);
  }
}

/**
 * Controlador de projeção do Sorteio. Só a janela principal abre/fecha a
 * janela (ou a camada da Projeção de Fundo); nas auxiliares ele fica nulo.
 */
const drawProjection = !isAuxiliaryRenderer ? createDrawProjection() : null;

/**
 * Acrescenta ao estado do Sorteio se a projeção está no ar. O estado do
 * módulo é síncrono; a janela/camada é consultada aqui antes de responder ao
 * controle remoto.
 */
async function withDrawProjection(state) {
  if (!drawProjection) return { ...state, projecting: false };
  await drawProjection.refresh();
  return { ...state, projecting: drawProjection.aberto.value === true };
}

let overlayPublishGeneration = 0;

/**
 * Publica o snapshot canônico das sobreposições (chave geral + slots
 * normalizados) para janelas locais e clientes SSE remotos (OBS/retorno).
 */
async function publishOverlayState() {
  const generation = ++overlayPublishGeneration;
  let slots;
  try {
    slots = await readAllOverlaySlots();
  } catch (error) {
    console.warn("[overlay] falha ao ler sobreposições:", error?.message || error);
    if (generation !== overlayPublishGeneration) return;
    Broadcast.send(BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED, {
      enabled: UserData.get(KEYS.MODULES.OVERLAY.ENABLED, false) === true,
      overlay_epoch: nextOverlayEpoch(),
    });
    return;
  }
  if (generation !== overlayPublishGeneration) return;
  Broadcast.send(
    BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED,
    serializeOverlayState(
      UserData.get(KEYS.MODULES.OVERLAY.ENABLED, false) === true,
      nextOverlayEpoch(),
      slots
    )
  );
}

// The primary shell owns Bible ordering for both Web/PWA and Electron. A
// projection opened later asks this authority for the current snapshot.
const announcementsAuthority = new AnnouncementsPresentationAuthority();
if (!isAuxiliaryRenderer) {
  const bibleAuthority = new BiblePresentationAuthority();
  const moduleAuthority = new ModulePresentationAuthority();
  Broadcast.listen(
    (message) => {
      if (message.type === BROADCAST_TYPE.BIBLE_VERSE_INTENT) {
        const packet = bibleAuthority.publish(message.payload);
        if (packet) Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE, packet);
      } else if (message.type === BROADCAST_TYPE.REQUEST_BIBLE_STATE) {
        const current = Broadcast.getLastPayload(BROADCAST_TYPE.BIBLE_VERSE);
        if (current) Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE, current);
      } else if (message.type === BROADCAST_TYPE.MODULE_PROJECTION_INTENT) {
        const packet = moduleAuthority.publish(message.payload);
        if (packet) Broadcast.send(BROADCAST_TYPE.MODULE_PROJECTION_VALUE, packet);
      } else if (message.type === BROADCAST_TYPE.REQUEST_MODULE_STATE) {
        const moduleId = message.payload?.module;
        if (typeof moduleId !== "string") return;
        const current = Broadcast.getLastPayload(BROADCAST_TYPE.MODULE_PROJECTION_VALUE, moduleId);
        if (current) Broadcast.send(BROADCAST_TYPE.MODULE_PROJECTION_VALUE, current);
      } else if (message.type === BROADCAST_TYPE.ANNOUNCEMENTS_INTENT) {
        const packet = announcementsAuthority.publish(message.payload);
        if (packet) Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_STATE, packet);
      } else if (message.type === BROADCAST_TYPE.ANNOUNCEMENTS_CONTROL) {
        const packet = announcementsAuthority.control(message.payload);
        if (packet) {
          const fp = useFileProjection();
          if (fp.currentType.value === "announcements") {
            if (packet.active) fp.currentIndex.value = packet.index;
            else fp.stop();
          }
          Broadcast.send(
            packet.active
              ? BROADCAST_TYPE.ANNOUNCEMENTS_POSITION
              : BROADCAST_TYPE.ANNOUNCEMENTS_STATE,
            packet.active ? announcementPosition(packet) : packet
          );
        }
      } else if (message.type === BROADCAST_TYPE.REQUEST_ANNOUNCEMENTS_STATE) {
        const packet = announcementsAuthority.current();
        if (packet) Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_STATE, packet);
      } else if (
        message.type === BROADCAST_TYPE.MODULE_RIBBON_ACTION &&
        message.payload?.module === "overlay" &&
        message.payload?.action === "toggle"
      ) {
        UserData.set(
          KEYS.MODULES.OVERLAY.ENABLED,
          UserData.get(KEYS.MODULES.OVERLAY.ENABLED, false) !== true
        );
        void publishOverlayState();
      } else if (
        message.type === BROADCAST_TYPE.REQUEST_OVERLAY_STATE ||
        (message.type === BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED &&
          !Number.isSafeInteger(message.payload?.overlay_epoch))
      ) {
        void publishOverlayState();
      } else if (message.type === BROADCAST_TYPE.MEDIA_CLOSE) {
        const current = announcementsAuthority.current();
        if (current?.active) {
          const closed = announcementsAuthority.control({
            action: "stop",
            announcement_session: current.announcement_session,
          });
          if (closed) Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_STATE, closed);
        }
      }
    },
    { replay: false }
  );
}

/** Teto dos arrays de vídeo devolvidos ao controle remoto (validação no main). */
const ONLINE_VIDEOS_MAX_RESULTS = 10_000;

/** Prefixos dos ids de álbum — `online:<playlist_id>` / `custom:<category_id>`. */
const ONLINE_ALBUM_PREFIX = "online:";
const CUSTOM_ALBUM_PREFIX = "custom:";

/**
 * URL pública da miniatura de um item do catálogo remoto.
 *
 * Prefere o `default_image` da API quando já é http(s); senão deriva a thumb do
 * YouTube a partir do `video_id` (ou do `/vi/<id>/` embutido no `default_image`
 * das playlists). Data URI não é enviado: o cliente não decodifica — o
 * `default_image_base64` fica como reserva só no desktop.
 */
function catalogImageUrl(item, videoId) {
  const direct = typeof item?.default_image === "string" ? item.default_image : "";
  if (/^https?:\/\//.test(direct)) return direct;
  const embedded = direct.match(/\/vi\/([\w-]{11})\//);
  const id = videoId || (embedded && embedded[1]) || null;
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

/**
 * Caminho relativo da miniatura que **o próprio desktop serve** (blob no
 * IndexedDB). O cliente torna absoluto com host/token — o renderer não conhece
 * o endereço público do servidor.
 */
function remoteImagePath(kind, id) {
  const value = typeof id === "string" ? id.trim() : "";
  if (!value) return null;
  return `/api/online-videos/image?kind=${kind}&id=${encodeURIComponent(value)}`;
}

/**
 * Resolve o canal dono de um vídeo do catálogo: vídeo → playlist → canal.
 *
 * Devolve uma função com Mapas montados uma vez — o catálogo tem milhares de
 * itens e um `find` por vídeo ficaria quadrático na busca.
 */
function channelTitleResolver(catalog) {
  const playlists = new Map(catalog.playlists.map((playlist) => [playlist.playlist_id, playlist]));
  const channels = new Map(catalog.channels.map((channel) => [channel.channel_id, channel]));
  return (video) => {
    const playlist = playlists.get(video.playlist_id);
    const channel = playlist && channels.get(playlist.channel_id);
    const title = channel && channel.title;
    return typeof title === "string" && title ? title : null;
  };
}

/** Lê uma tabela do IndexedDB sem derrubar o comando se a tabela não existir. */
async function safeIdbAll(table) {
  try {
    const rows = await $idb.getAll(table);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/** Catálogo remoto de vídeos online (já cacheado pelo desktop em camadas). */
async function loadOnlineVideoCatalog(lang) {
  const data = await Database.get(`${lang}_collections_online`, { silent: true });
  return {
    channels: Array.isArray(data?.channels) ? data.channels : [],
    playlists: Array.isArray(data?.playlists) ? data.playlists : [],
    videos: Array.isArray(data?.videos) ? data.videos : [],
  };
}

/** Meus Vídeos Online (IndexedDB local) + as categorias que fazem os álbuns. */
async function loadMyOnlineVideos() {
  const [videos, categories] = await Promise.all([
    $idb.getAll(DB_TABLE.CUSTOM_ONLINE_VIDEOS),
    $idb.getAll(DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES),
  ]);
  return {
    videos: Array.isArray(videos) ? videos : [],
    categories: Array.isArray(categories) ? categories : [],
  };
}

/**
 * Álbuns dos dois acervos: uma playlist do catálogo e uma categoria (ou "sem
 * categoria") dos Meus Vídeos. Catálogo primeiro, sem título por último.
 */
function buildOnlineVideoAlbums(catalog, mine) {
  const clip = (value, max) => String(value ?? "").slice(0, max);
  const channelTitles = new Map(
    catalog.channels.map((channel) => [channel.channel_id, channel.title])
  );

  const perPlaylist = new Map();
  for (const video of catalog.videos) {
    const key = video.playlist_id;
    perPlaylist.set(key, (perPlaylist.get(key) || 0) + 1);
  }

  const albums = [];
  for (const playlist of catalog.playlists) {
    albums.push({
      id: ONLINE_ALBUM_PREFIX + clip(playlist.playlist_id, 256),
      title: clip(playlist.title || playlist.playlist_id, 1_000),
      subtitle: channelTitles.has(playlist.channel_id)
        ? clip(channelTitles.get(playlist.channel_id), 1_000)
        : null,
      count: perPlaylist.get(playlist.playlist_id) || 0,
      source: "online",
      image: catalogImageUrl(playlist),
    });
  }

  const perCategory = new Map();
  for (const video of mine.videos) {
    const key = video.categoryId || "";
    perCategory.set(key, (perCategory.get(key) || 0) + 1);
  }
  const categoriesById = new Map(mine.categories.map((category) => [category.id, category]));
  for (const [categoryId, count] of perCategory) {
    const category = categoriesById.get(categoryId);
    albums.push({
      id: CUSTOM_ALBUM_PREFIX + clip(categoryId, 256),
      // Sem categoria → null: cada cliente rotula com o seu idioma.
      title: categoryId ? clip(category?.name, 1_000) : null,
      subtitle: null,
      count,
      source: "custom",
      // Toda categoria registrada tem tile (ícone tabler rasterizado ou a
      // imagem enviada pelo usuário) — o renderer monta em `?action=image`.
      image: categoryId && category ? remoteImagePath("category", category.id) : null,
    });
  }

  const sourceOrder = { online: 0, custom: 1 };
  albums.sort(
    (a, b) =>
      sourceOrder[a.source] - sourceOrder[b.source] ||
      (a.title ? 0 : 1) - (b.title ? 0 : 1) ||
      String(a.title || "").localeCompare(String(b.title || ""))
  );
  return albums;
}

/** Vídeos de um álbum (`online:<playlist>` ou `custom:<categoria>`). */
function videosOfAlbum(catalog, mine, albumId, clip) {
  if (albumId.startsWith(ONLINE_ALBUM_PREFIX)) {
    const playlistId = albumId.slice(ONLINE_ALBUM_PREFIX.length);
    const channelOf = channelTitleResolver(catalog);
    return catalog.videos
      .filter((video) => video.playlist_id === playlistId)
      .sort((a, b) => (a.sequence || 0) - (b.sequence || 0))
      .map((video) => ({
        id: clip(video.video_id, 256),
        title: clip(video.title || video.video_id, 1_000),
        url: `https://www.youtube.com/watch?v=${video.video_id}`,
        source: "online",
        image: catalogImageUrl(video, video.video_id),
        channel: channelOf(video),
      }));
  }

  if (albumId.startsWith(CUSTOM_ALBUM_PREFIX)) {
    const categoryId = albumId.slice(CUSTOM_ALBUM_PREFIX.length);
    return mine.videos
      .filter((video) => (video.categoryId || "") === categoryId)
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
      .map((video) => ({
        id: clip(video.id, 256),
        title: clip(video.name || video.url, 1_000),
        url: clip(video.url, 2_048),
        source: "custom",
        image: remoteImagePath("video", video.id),
        // Meus Vídeos não têm canal — a linha Some no card.
        channel: null,
      }));
  }

  return [];
}

/** Busca nos DOIS acervos, deduplicando por URL (o do usuário vence). */
function searchOnlineVideos(catalog, mine, q, clip) {
  const needle = q.toLocaleLowerCase();
  const matches = (value) =>
    String(value ?? "")
      .toLocaleLowerCase()
      .includes(needle);

  const merged = [];
  const seen = new Set();
  for (const video of mine.videos) {
    const url = clip(video.url, 2_048);
    if (!url || seen.has(url) || !matches(video.name || video.url)) continue;
    seen.add(url);
    merged.push({
      id: clip(video.id, 256),
      title: clip(video.name || url, 1_000),
      url,
      source: "custom",
      image: remoteImagePath("video", video.id),
      // Meus Vídeos não têm canal — a linha Some no card.
      channel: null,
    });
  }
  const channelOf = channelTitleResolver(catalog);
  for (const video of catalog.videos) {
    const url = `https://www.youtube.com/watch?v=${video.video_id}`;
    if (seen.has(url) || !matches(video.title)) continue;
    seen.add(url);
    merged.push({
      id: clip(video.video_id, 256),
      title: clip(video.title || video.video_id, 1_000),
      url,
      source: "online",
      image: catalogImageUrl(video, video.video_id),
      channel: channelOf(video),
    });
  }

  merged.sort((a, b) => a.title.localeCompare(b.title));
  return merged;
}

app.use(createPinia());
app.use(router);
app.use(VueFullscreen);
app.directive("requires-network", requiresNetwork);
installRouteTelemetry(router);

// Em modo desktop (Electron), desregistra qualquer Service Worker que
// tenha sido registrado em sessões anteriores (ex.: usuário rodou em
// modo PWA e depois trocou para Electron) e limpa caches do workbox. A
// origem/storage partition é compartilhada entre BrowserWindows: o renderer
// principal já faz essa limpeza para todas as janelas. Repetir o scan em cada
// Projection/Operator só disputa I/O e pode atrasar a abertura dessas telas.
if (Platform.isDesktop && !isAuxiliaryRenderer && typeof navigator !== "undefined") {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const r of regs) {
          r.unregister().catch(() => {
            /* ignore */
          });
        }
      })
      .catch(() => {
        /* ignore */
      });
  }
  if (typeof caches !== "undefined" && caches.keys) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .catch(() => {
        /* ignore */
      });
  }
}

// Sincronização cross-window de UserData — sem isso, mexer em "Opções"
// (fundo personalizado, tamanho de fontes, alinhamento, etc.) na janela
// principal não chegava à janela de projeção, porque cada BrowserWindow
// tem seu próprio Pinia store. Cada janela escuta patches das outras.
UserData.initCrossWindow();

// Aplica os padrões globais em todos os renderers, inclusive projeções que
// não montam Shell.vue. Também reage aos patches recebidos de outras janelas.
watchEffect(() => {
  const uiFont = resolveDefaultFont(UserData.get(KEYS.OPTIONS.FONT), FONT.UI.FALLBACK);
  const projectionFont = resolveDefaultFont(
    UserData.get(KEYS.OPTIONS.PROJECTION_FONT),
    FONT.PROJECTION.FALLBACK
  );
  document.documentElement.style.setProperty(FONT.UI.CSS_VAR, uiFont);
  document.documentElement.style.setProperty(FONT.PROJECTION.CSS_VAR, projectionFont);
});

// O tema pelo mesmo caminho: quem troca é a janela principal, mas os tokens
// vivem em [data-theme] no <html> de cada janela. Sem carimbar aqui, a
// projeção recebe o patch do UserData e continua pintando a paleta antiga —
// no telão, no meio do culto. Também acompanha o sistema no modo Automático.
startThemeSync();

function seedDefaultFonts() {
  const seeds = [
    [KEYS.OPTIONS.FONT, FONT.UI.FALLBACK],
    [KEYS.OPTIONS.PROJECTION_FONT, FONT.PROJECTION.FALLBACK],
    [KEYS.OPTIONS.UTILITIES_FONT, FONT.PROJECTION.INHERIT],
    [KEYS.MODULES.BIBLE.FONT, FONT.PROJECTION.INHERIT],
    [KEYS.OPTIONS.SLIDE.FONT, FONT.PROJECTION.INHERIT],
  ];

  let changed = false;
  for (const [key, value] of seeds) {
    const current = UserData.get(key, null);
    if (typeof current !== "string" || !current.trim()) {
      UserData.set(key, value);
      changed = true;
    }
  }

  if (changed) {
    console.info("[main] Default fonts seeded for empty preferences");
  }
}

/**
 * As verificações de atualização são preferências independentes e precisam
 * existir no disco desde a primeira execução. Antes dependíamos apenas do
 * fallback `get(..., true)`: a UI aparecia marcada, mas uma instalação com um
 * snapshot antigo/ausente podia iniciar sem disparar a verificação até o
 * usuário abrir Opções e tocar no checkbox.
 */
function seedDefaultUpdatePreferences() {
  const seeds = [
    [KEYS.OPTIONS.CHECK_UPDATES_ON_START, true],
    [KEYS.OPTIONS.SKIP_STARTUP_CHECK, false],
  ];

  let changed = false;
  for (const [key, value] of seeds) {
    if (UserData.get(key, null) == null) {
      UserData.set(key, value);
      changed = true;
    }
  }

  if (changed) {
    console.info("[main] Startup update checks enabled by default (first run)");
  }
}

// Exposição em dev para debug rápido no DevTools de qualquer janela.
// Permite inspecionar `__userdata.get("options.custom_background")` ou
// `__userdata.get()` (state inteiro) direto no console — útil para
// diagnosticar falhas de sync entre janela principal e /projection.
if (import.meta.env.DEV) {
  try {
    window.__userdata = UserData;
    window.__appdata = AppData;
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Helpers para obter o módulo ativo e a referência ao shell
// ---------------------------------------------------------------------------

function _mediaIsActive() {
  return AppData.get("modules.media.show", false) || AppData.get("modules.media.minimized", false);
}

/**
 * Há um ARQUIVO no telão (imagem, PDF, vídeo local)?
 *
 * `projectFile` grava o payload em `LJ_FILE_PROJECTION` e o remove no
 * fechamento — é a mesma fonte que a janela de projeção usa para retomar a
 * página. Sem isto, projetar um PDF pela aba Canva deixava as setas mudas:
 * `modules.media.show` só liga quando a música abre, e um PDF projetado sozinho
 * não entra nesse estado.
 */
function _fileProjectionIsActive() {
  try {
    return Boolean(localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION));
  } catch {
    return false;
  }
}

/** Retorna o composable singleton do shell (com openCommandPalette / openHotkeysCheatsheet). */
function _shell() {
  return useShell();
}

// ---------------------------------------------------------------------------
// Aguardar hidratação do storage antes de montar o app.
// No web/PWA é no-op síncrono (resolve imediatamente).
// No Electron carrega os dados de userData/storage/ para o cache em memória.
// ---------------------------------------------------------------------------
const _bootStartedAt = typeof performance !== "undefined" ? performance.now() : Date.now();

function _bootStage(stage, properties = {}) {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const durationMs = Math.max(0, Math.round(now - _bootStartedAt));
  Telemetry.track("app_boot_stage", {
    stage,
    duration_ms: durationMs,
    ...properties,
  });
  Telemetry.histogram("louvorja.boot.stage.duration", durationMs, { stage });
}

// Sem escrita na pasta de dados (macOS negou Documentos, antivírus bloqueou), o
// main abre na pasta do programa. Calado, o app parecia ter perdido tudo.
$storage.hydrate().then(async () => {
  _bootStage("storage_hydrated");
  // As três etapas abaixo não dependem uma da outra (cada uma é uma
  // configuração isolada por IPC) — rodá-las em série só soma round-trips
  // ao caminho crítico do boot sem nenhum ganho de corretude.

  // Hidrata o Pinia userDataStore a partir do Storage em TODAS as janelas
  // (principal, projeção, operador, OBS). Antes só Shell.vue chamava load(),
  // mas as janelas auxiliares de projeção não montam Shell — viviam com o
  // state default e ignoravam Opções salvas (fundo personalizado, tamanho
  // de fonte, alinhamento, etc.).
  const userDataReady = (async () => {
    try {
      await UserData.load();
      seedDefaultFonts();
      seedDefaultUpdatePreferences();
    } catch (e) {
      console.warn("[main] UserData.load falhou:", e);
    }
  })();

  // D2 — Configurar URLs remotas no main process para o protocolo louvorja://.
  // O renderer lê as variáveis Vite e envia ao main antes de montar a UI.
  const protocolReady =
    Platform.isDesktop && Platform.protocol
      ? Platform.protocol
          .setRemoteConfig({
            apiUrl: API_URL,
            databaseUrl: API_URL_DB,
            filesUrl: API_URL_FILES,
            apiToken: API_TOKEN,
            apiUrlFallback: API_URL_FALLBACK,
            apiUrlFallbackToken: API_URL_FALLBACK_TOKEN,
          })
          .catch((e) => console.warn("[main] Falha ao configurar protocolo louvorja://:", e))
      : Promise.resolve();

  // D3 — Configurar API de download HTTPS no main process.
  // O token é opcional (mídia em /file/ é pública); filesUrl é o que importa.
  const downloadReady =
    !isAuxiliaryRenderer && Platform.isDesktop && Platform.download
      ? Platform.download
          .setApiConfig({
            paramsUrl: `${API_URL}/params?type=env`,
            apiToken: API_TOKEN,
            apiUrl: API_URL,
            filesUrl: API_URL_FILES,
          })
          .catch((e) => console.warn("[main] Falha ao configurar downloader:", e))
      : Promise.resolve();

  await Promise.all([userDataReady, protocolReady, downloadReady]);

  // Estado de sessão do Sorteio não sobrevive ao fechamento do app: reabrir
  // sempre começa com o sorteio parado. Só a janela principal grava, para não
  // sobrescrever o estado a partir de uma projeção auxiliar.
  if (!isAuxiliaryRenderer) {
    UserData.set(KEYS.MODULES.DRAW.NAMES_RUNNING, false);
  }

  // A liturgia, os avisos do temporizador e o controle remoto tocam os áudios
  // litúrgicos sem abrir a biblioteca: o endereço do asset precisa estar em dia.
  if (!isAuxiliaryRenderer) void refreshLiturgicalAudioPaths();

  _bootStage("remote_config_ready");

  // Atalhos globais e controles nativos de mídia pertencem à janela principal,
  // que controla a reprodução e aplica o fade também às teclas multimídia.
  if (!isAuxiliaryRenderer) {
    Shortcuts.init();
    PlayerMediaSession.init();
    app.onUnmount(() => {
      Shortcuts.destroy();
      PlayerMediaSession.destroy();
    });
  }

  // D5 — Conectar eventos do servidor HTTP às ações do app.
  if (Platform.isDesktop && !isAuxiliaryRenderer) {
    const reportedRemoteCommandRejections = new Set();
    let bibleIntentRevision = 0;
    // A local verse choice supersedes a remote request still resolving data.
    Broadcast.listen(
      (message) => {
        if (message.type === BROADCAST_TYPE.BIBLE_VERSE_INTENT) bibleIntentRevision++;
      },
      { replay: false }
    );
    function acceptsRemoteMusicCommand(action, data) {
      const session = data?.presentation_session;
      const current = useSlides().presentationSnapshot();
      const reason = musicCommandSessionRejectionReason(current, session);
      if (!reason) return true;
      // One metadata-only incident per current session/action/reason. A delayed
      // phone request must be diagnosable without logging every button press.
      const key = `${current?.sessionId || "none"}:${action}:${reason}`;
      if (!reportedRemoteCommandRejections.has(key)) {
        reportedRemoteCommandRejections.add(key);
        if (reportedRemoteCommandRejections.size > 32) {
          reportedRemoteCommandRejections.delete(
            reportedRemoteCommandRejections.values().next().value
          );
        }
        Telemetry.track("presentation_remote_command_rejected", { action, reason });
        // No terminal da máquina do operador. Sem isto, "o comando chega no
        // servidor e não acontece" é indistinguível de "chega e é aplicado":
        // o POST já respondeu 200 antes do renderer decidir, e a telemetria
        // só existe para quem tem acesso a ela.
        console.warn("[projection] comando remoto descartado", {
          action,
          reason,
          sessionEnviada: session ?? "(nenhuma)",
          sessaoAtual: current?.sessionId ?? "(nenhuma)",
          musicaAtiva: !!current?.active,
        });
      }
      return false;
    }
    /**
     * Vídeos Online do controle remoto: lê os DOIS acervos e projeta URLs.
     *
     * Consulta (`albums`/`videos`/`search`) compõe o catálogo remoto cacheado
     * (`{lang}_collections_online` → canais/playlists/vídeos) com os Meus
     * Vídeos do IndexedDB — mesma composição que a liturgia usa em
     * `useLiturgyItems.loadVideosList`. Comando (`play`/close) projeta/encerra.
     *
     * Só responde quando veio `requestId` (GET); `play`/`close` chegam por
     * `safeSend` e o POST já respondeu `200`.
     */
    async function handleOnlineVideosRequest(data, action) {
      const respond = (payload) => {
        if (data?.requestId && Platform.httpServer?.respond) {
          Platform.httpServer.respond(data.requestId, payload);
        }
      };
      const clip = (value, max) => String(value ?? "").slice(0, max);

      try {
        if (action === "play") {
          const videoId = typeof data.videoId === "string" ? data.videoId : "";
          if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
          const embedUrl = `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&controls=0`;
          const ok = await Media.openYouTube(embedUrl, clip(data.title, 500) || embedUrl);
          UserData.set(KEYS.MODULES.ONLINE_VIDEOS.IS_PROJECTING, ok !== false);
          return;
        }

        if (action === "close") {
          await Media.close(true);
          UserData.set(KEYS.MODULES.ONLINE_VIDEOS.IS_PROJECTING, false);
          return;
        }

        // Miniatura em binário: blob do IDB (Meus Vídeos) ou ícone de imagem
        // da categoria. `data: null` faz a rota responder 404 e o card fica
        // sem thumb — nada de base64 dentro das listas.
        if (action === "image") {
          const kind = data.kind === "category" ? "category" : "video";
          const id = String(data.id || "").slice(0, 256);
          if (!id) {
            respond({ status: "ok", mime: "", data: null });
            return;
          }

          if (kind === "video") {
            const thumb = await $idb.get(DB_TABLE.CUSTOM_ONLINE_VIDEOS_THUMBNAILS, id);
            const blob = thumb && thumb.blob;
            const isBytes = blob instanceof ArrayBuffer || ArrayBuffer.isView(blob);
            respond({
              status: "ok",
              mime: (thumb && thumb.mime) || "image/jpeg",
              data: isBytes ? blob : null,
            });
            return;
          }

          const category = await $idb.get(DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES, id);
          if (!category) {
            respond({ status: "ok", mime: "", data: null });
            return;
          }
          // Tile pronto (cor da categoria + ícone/imagem centralizado): os
          // clientes não têm o módulo de ícones tabler do desktop.
          const tile = await renderCategoryTile({
            icon: category.icon,
            color: category.color,
            iconType: category.iconType,
            iconMime: category.iconMime,
            iconData: category.iconData,
          });
          respond(
            tile
              ? { status: "ok", mime: "image/png", data: tile }
              : { status: "ok", mime: "", data: null }
          );
          return;
        }

        if (action !== "albums" && action !== "videos" && action !== "search") return;

        const lang = data.lang === "es" ? "es" : "pt";
        const catalog = await loadOnlineVideoCatalog(lang);
        const mine = await loadMyOnlineVideos();

        if (action === "albums") {
          respond({
            status: "ok",
            albums: buildOnlineVideoAlbums(catalog, mine).slice(0, ONLINE_VIDEOS_MAX_RESULTS),
          });
          return;
        }

        const q = typeof data.q === "string" ? data.q.trim() : "";
        if (action === "search") {
          const videos = q.length >= 2 ? searchOnlineVideos(catalog, mine, q, clip) : [];
          respond({ status: "ok", videos: videos.slice(0, ONLINE_VIDEOS_MAX_RESULTS) });
          return;
        }

        const album = typeof data.album === "string" ? data.album : "";
        respond({
          status: "ok",
          videos: videosOfAlbum(catalog, mine, album, clip).slice(0, ONLINE_VIDEOS_MAX_RESULTS),
        });
      } catch (error) {
        console.warn("[http:online-videos] falha:", error?.message || error);
        if (data?.requestId) respond(null);
      }
    }

    /** Ponteiro da playlist que o REMOTO está tocando (o módulo tem o seu). */
    let remoteMediaPlaylistIndex = -1;

    /** Chave da playlist do módulo — literal, espelhada de media_library/Index.vue. */
    const MEDIA_LIBRARY_PLAYLIST_KEY = "modules.media_library.playlist";

    /**
     * Resolve um registro da biblioteca para URL reproduzível — mesma regra
     * do executor de liturgia (`biblioteca-midia`): HEIC/web guarda os bytes
     * no IDB e o `blob:` é reconstruído na hora; path absoluto vira
     * `louvorja://local`.
     */
    function mediaLibraryItemUrl(rec) {
      const raw = typeof rec?.path === "string" ? rec.path : "";
      if (!raw) return "";
      if (raw.startsWith("blob:")) {
        if (rec.data && rec.mime)
          return URL.createObjectURL(new Blob([rec.data], { type: rec.mime }));
        console.warn("[http:media-library] blob URL sem dados IDB", rec.path);
        return "";
      }
      if (/^(http|https|data):/i.test(raw)) return raw;
      return Path.media(raw);
    }

    /**
     * Áudio pedido pelo celular: toca no PLAYER DE MÍDIA do desktop, minimizado.
     *
     * O mesmo caminho da Biblioteca (e da liturgia): a janela não abre, e o que
     * estiver no telão continua lá. Não há aviso para o módulo da Biblioteca —
     * ele não mantém mais estado de áudio.
     */
    async function tocarAudioDoRemoto(url, item) {
      await Media.openAudio({
        url,
        title: String(item?.name || ""),
        mediaType: "audio",
        minimized: true,
        preserveFileProjection: true,
      });
    }

    /** Miniatura que o cliente remoto consegue carregar (caminho, não bytes). */
    function mediaLibraryRemoteThumb(item) {
      const thumb = typeof item?.thumb === "string" ? item.thumb : "";
      if (/^https?:\/\//i.test(thumb) || thumb.startsWith("louvorja://"))
        return thumb.slice(0, 4096);
      const path = typeof item?.path === "string" ? item.path : "";
      if (item?.type === "image" && path && !/^(blob|data):/i.test(path) && Platform.isDesktop) {
        return Path.media(path).slice(0, 4096);
      }
      // Thumb em dataURL/blob fica de fora: estouraria o orçamento do payload —
      // o card remoto mostra o ícone do tipo.
      return null;
    }

    /**
     * Biblioteca de Mídia pelo controle remoto (HTTP).
     *
     * A biblioteca vive no IndexedDB do renderer e a projeção é renderer-local
     * (`Media.projectFile`), então tudo passa por aqui. Canva usa a mesma API
     * da aba do módulo (`window.louvorjaApi.canva`), no modo que o operador
     * escolheu em Opções → Integrações.
     */
    async function handleMediaLibraryHttp(data) {
      const requestId = data?.requestId;
      const respond = (payload) => {
        if (requestId && Platform.httpServer?.respond) {
          const sent = Platform.httpServer.respond(requestId, payload);
          if (!sent) {
            console.warn("[http:media-library] resposta descartada pelo preload", requestId);
          }
        }
      };
      const fail = (message) => {
        console.warn("[http:media-library]", message);
        respond({
          status: "error",
          error: String(message || "Falha na biblioteca de mídia").slice(0, 300),
        });
      };
      const clip = (value, max) => String(value ?? "").slice(0, max);
      const canvaApi = () =>
        typeof window !== "undefined" ? window.louvorjaApi?.canva : undefined;

      try {
        switch (data?.action) {
          case "library": {
            const [items, categories] = await Promise.all([
              safeIdbAll(DB_TABLE.MEDIA_LIBRARY),
              safeIdbAll(DB_TABLE.MEDIA_LIBRARY_CATEGORY),
            ]);
            respond({
              status: "ok",
              items: items
                .map((item) => ({
                  id: clip(item.id, 256),
                  name: clip(item.name || item.path, 500),
                  type: clip(item.type, 32) || "image",
                  thumb: mediaLibraryRemoteThumb(item),
                  categoryId:
                    typeof item.categoryId === "string" ? item.categoryId.slice(0, 256) : null,
                  addedAt: Number.isFinite(item.addedAt) ? item.addedAt : null,
                }))
                .slice(0, 5000),
              categories: categories
                .map((category) => ({
                  id: clip(category.id, 256),
                  name: clip(category.name, 200),
                  color: typeof category.color === "string" ? category.color : null,
                }))
                .slice(0, 2000),
            });
            break;
          }

          case "canva": {
            const api = canvaApi();
            if (!api) {
              respond({
                status: "ok",
                items: [],
                continuation: null,
                cached: {},
                available: false,
              });
              break;
            }
            // Mesma regra do CanvaTab: sem pedido explícito de "designs", a
            // vista é a PASTA (raiz). Já queimamos com isso — o remoto pedia
            // `view: "designs"` (/designs) e a conta sem aquele escopo devolvia
            // vazio, enquanto o desktop listaria os itens por /folders.
            const folderId = clip(data.folderId, 256);
            const payload =
              clip(data.view, 32) === "designs"
                ? {
                    view: "designs",
                    ownership: clip(data.ownership, 16) || "any",
                    continuation: clip(data.continuation, 512) || null,
                  }
                : {
                    folderId: folderId || "root",
                    continuation: clip(data.continuation, 512) || null,
                  };
            const [resultado, cached] = await Promise.all([
              api.items(payload),
              Promise.resolve(api.cachedPdfs()).catch(() => ({})),
            ]);
            if (!resultado?.ok) {
              const code = resultado?.code || "";
              // Sem Client ID/Secret ou sem conta conectada não é um "502
              // genérico": a aba do app precisa dizer o que falta configurar.
              // `available:false` + `reason` mantém o HTTP 200 (sem toast de
              // erro) e a mensagem certa no lugar do gateway.
              if (code === "no_credentials" || code === "not_connected") {
                let hasCredentials = false;
                try {
                  const estado = await api.status();
                  hasCredentials = estado?.hasCredentials === true;
                } catch {
                  /* status é só informativo */
                }
                respond({
                  status: "ok",
                  available: false,
                  reason: hasCredentials ? "not_connected" : "no_credentials",
                  items: [],
                  continuation: null,
                  cached: {},
                });
                break;
              }
              respond({
                status: "error",
                error: clip(resultado?.message, 300) || "Falha ao listar o Canva",
              });
              break;
            }
            respond({
              status: "ok",
              available: true,
              items: (resultado.items || [])
                .map((item) => ({
                  type: item.type === "folder" || item.type === "image" ? item.type : "design",
                  id: clip(item.id, 256),
                  name: clip(item.name, 1000),
                  thumb: typeof item.thumb === "string" ? item.thumb.slice(0, 4096) : null,
                  url: typeof item.url === "string" ? item.url.slice(0, 4096) : null,
                  pageCount: Number.isInteger(item.pageCount) ? item.pageCount : null,
                  updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : null,
                }))
                .slice(0, 2000),
              continuation:
                typeof resultado.continuation === "string"
                  ? resultado.continuation.slice(0, 512)
                  : null,
              cached: cached && typeof cached === "object" ? cached : {},
            });
            break;
          }

          case "image": {
            // Bytes da miniatura: o renderer busca pela URL `louvorja://local`
            // (protocolo do próprio app) — o main não serve path arbitrário.
            // Qualquer falha (arquivo sumiu, protocolo) vira `data: null`:
            // responder `{status:"error"}` aqui faria o validador da rota
            // recusar o payload e o card morrer com 502 em vez de 404.
            const url = clip(data.url, 4096);
            if (!url) {
              respond({ status: "ok", mime: "", data: null });
              break;
            }
            try {
              const response = await fetchWithTimeout(url, {
                timeout: NET_TIMEOUT.MEDIA,
                source: "media-library-thumb",
              });
              if (!response.ok) {
                respond({ status: "ok", mime: "", data: null });
                break;
              }
              const blob = await response.blob();
              respond({
                status: "ok",
                mime: blob.type || "image/jpeg",
                data: await blob.arrayBuffer(),
              });
            } catch (error) {
              console.warn("[http:media-library] thumb falhou:", error?.message || error);
              respond({ status: "ok", mime: "", data: null });
            }
            break;
          }

          case "project": {
            const id = clip(data.id, 256);
            if (!id) {
              fail("id é obrigatório");
              break;
            }
            const rec = await $idb.get(DB_TABLE.MEDIA_LIBRARY, id);
            if (!rec) {
              fail("Item não encontrado na biblioteca");
              break;
            }
            const url = mediaLibraryItemUrl(rec);
            if (!url) {
              fail("Arquivo indisponível para projeção");
              break;
            }
            /* Áudio não tem o que projetar: toca no player e o telão fica
             * como está (o mesmo caminho do clique no desktop). */
            if (rec.type === "audio") {
              await tocarAudioDoRemoto(url, rec);
              respond({ status: "ok" });
              break;
            }
            await Media.projectFile(
              {
                url,
                type: rec.type || "image",
                title: clip(rec.name, 500),
                libRef: { table: DB_TABLE.MEDIA_LIBRARY, id: String(rec.id) },
              },
              rec.type === "video" ? url : undefined
            );
            respond({ status: "ok" });
            break;
          }

          case "canva-project": {
            const designId = clip(data.designId, 256);
            const url = clip(data.url, 4096);
            if (url) {
              // Imagem do Canva (ou link colado): mesma exclusão mútua do modo
              // site do módulo — fecha o palço e abre a janela de URL.
              await Media.close(true);
              await Media.closeProjectionStage();
              await ProjectionWindows.openSiteWindow(url, "canva");
              break;
            }
            const api = canvaApi();
            if (!designId || !api) break;
            // Modo lido NO COMANDO (igual ao clique na aba): trocar em
            // Integrações vale para o próximo, sem estado pendurado aqui.
            const mode =
              UserData.get(KEYS.OPTIONS.INTEGRATIONS.CANVA.PROJECT_AS, "pdf") === "site"
                ? "site"
                : "pdf";
            if (mode === "site") {
              const r = await api.designUrl(designId);
              if (r?.ok && r.url) {
                await Media.close(true);
                await Media.closeProjectionStage();
                await ProjectionWindows.openSiteWindow(r.url, "canva");
              }
              break;
            }
            /*
             * Modo PDF: imagem do Canva entra como JPG — a API não serve o
             * binário do design (só thumbnail ~595 px e export), então a
             * imagem INTEIRA só chega exportando. Design segue em PDF.
             */
            const image = clip(data.kind, 16) === "image";
            const r = image ? await api.exportImg(designId) : await api.exportPdf(designId);
            if (r?.ok && r.path) {
              await Media.projectFile({
                url: Path.local(r.path),
                type: image ? "image" : "pdf",
                title: clip(r.title, 500),
                ...(Number.isInteger(r.pageCount) ? { pageCount: r.pageCount } : {}),
              });
            }
            break;
          }

          case "canva-export": {
            // Exporta sem projetar — o pedido do botão do card. O formato vem
            // do cliente: JPG para imagem do Canva, PDF para design.
            const designId = clip(data.designId, 256);
            const api = canvaApi();
            if (!designId || !api) {
              respond({ status: "error", error: "Canva indisponível" });
              break;
            }
            const image = clip(data.format, 16) === "jpg";
            const r = image ? await api.exportImg(designId) : await api.exportPdf(designId);
            if (!r?.ok) {
              respond({ status: "error", error: clip(r?.message, 300) || "Falha ao exportar" });
              break;
            }
            respond({
              status: "ok",
              cached: r.cached === true,
              title: clip(r.title, 500),
              ...(Number.isInteger(r.pageCount) ? { pageCount: r.pageCount } : {}),
            });
            break;
          }

          case "canva-clear-cache": {
            // Elimina o PDF/JPG guardado daquele design (confirmação no cliente).
            const designId = clip(data.designId, 256);
            const api = canvaApi();
            if (!designId || !api) {
              respond({ status: "error", error: "Canva indisponível" });
              break;
            }
            const r = await api.clearCachedPdf(designId);
            if (!r?.ok) {
              respond({
                status: "error",
                error: clip(r?.message, 300) || "Falha ao limpar o cache",
              });
              break;
            }
            respond({ status: "ok" });
            break;
          }

          case "playlist": {
            const command = data.command;
            const lerPlaylist = () => {
              const list = UserData.get(MEDIA_LIBRARY_PLAYLIST_KEY, []);
              return Array.isArray(list) ? list : [];
            };
            // Grava e avisa o módulo (quando aberto) para recarregar: a lista
            // dele é estado em memória — o userData é só a persistência.
            const gravarPlaylist = (itens) => {
              UserData.set(MEDIA_LIBRARY_PLAYLIST_KEY, itens);
              Broadcast.send(BROADCAST_TYPE.MODULE_RIBBON_ACTION, {
                module: "media_library",
                action: "playlist-changed",
              });
            };

            if (command === "add") {
              const id = clip(data.id, 256);
              if (!id) break;
              const itens = lerPlaylist();
              if (itens.some((item) => String(item?.id) === id)) break;
              // IDB é a fonte da verdade (path/name/type atuais).
              const rec = await $idb.get(DB_TABLE.MEDIA_LIBRARY, id);
              if (!rec?.path) break;
              itens.push({
                id: String(rec.id),
                name: String(rec.name || "").slice(0, 500),
                path: rec.path,
                type: rec.type || "image",
              });
              gravarPlaylist(itens);
              break;
            }

            if (command === "remove") {
              const index = Number.isInteger(data.index) ? data.index : -1;
              const itens = lerPlaylist();
              if (index < 0 || index >= itens.length) break;
              itens.splice(index, 1);
              // Mantém o ponteiro coerente com a lista nova.
              if (index === remoteMediaPlaylistIndex) {
                remoteMediaPlaylistIndex = itens.length ? Math.min(index, itens.length - 1) : -1;
              } else if (index < remoteMediaPlaylistIndex) {
                remoteMediaPlaylistIndex--;
              }
              gravarPlaylist(itens);
              break;
            }

            if (command === "clear") {
              remoteMediaPlaylistIndex = -1;
              gravarPlaylist([]);
              break;
            }

            if (command === "add-canva") {
              /*
               * Canva → playlist. A API do Canva não dá arquivo: só thumbnail
               * (~595 px) e export. No modo PDF exportamos o arquivo de verdade
               * (JPG para imagem, PDF para design); no modo site guardamos a
               * URL de visualização — que expira, e aí o item falha com o
               * motivo no log.
               */
              const designId = clip(data.designId, 256);
              const api = canvaApi();
              if (!designId || !api) {
                respond({ status: "error", error: "Canva indisponível" });
                break;
              }
              const image = clip(data.kind, 16) === "image";
              const mode =
                UserData.get(KEYS.OPTIONS.INTEGRATIONS.CANVA.PROJECT_AS, "pdf") === "site"
                  ? "site"
                  : "pdf";
              let item;
              if (mode === "site") {
                const r = await api.designUrl(designId);
                if (!r?.ok || !r.url) {
                  respond({
                    status: "error",
                    error: clip(r?.message, 300) || "Falha ao buscar o link do Canva",
                  });
                  break;
                }
                item = {
                  id: `canva:${designId}`,
                  name: clip(data.name || designId, 500),
                  path: r.url,
                  type: "site",
                  canva: true,
                };
              } else {
                const r = image ? await api.exportImg(designId) : await api.exportPdf(designId);
                if (!r?.ok || !r.path) {
                  respond({
                    status: "error",
                    error: clip(r?.message, 300) || "Falha ao exportar o design",
                  });
                  break;
                }
                item = {
                  id: `canva:${designId}`,
                  name: clip(r.title || data.name || designId, 500),
                  path: r.path,
                  type: image ? "image" : "pdf",
                  canva: true,
                };
              }
              const itens = lerPlaylist();
              if (!itens.some((existente) => String(existente?.id) === item.id)) {
                itens.push(item);
                gravarPlaylist(itens);
              }
              respond({ status: "ok", item });
              break;
            }

            const playlist = lerPlaylist();

            if (command === "next" || command === "prev") {
              /*
               * PDF no telão manda: próximo/anterior é PÁGINA, não item da
               * playlist. `Media.nextSlide/prevSlide` é o mesmo caminho do
               * teclado — com o módulo da Biblioteca aberto ele delega para a
               * lista do próprio módulo (que trata a última página), e com ele
               * fechado vira a página do documento.
               */
              const noPalco = localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
              let palco = null;
              try {
                palco = noPalco ? JSON.parse(noPalco) : null;
              } catch {
                palco = null;
              }
              if (palco?.type === "pdf") {
                await (command === "next" ? Media.nextSlide() : Media.prevSlide());
                break;
              }
            }

            if (command === "stop") {
              remoteMediaPlaylistIndex = -1;
              localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
              Broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE, {});
              AppData.set("modules.media.config.video_file", false);
              await Media.close(true);
              break;
            }
            if (!playlist.length) {
              // Playlist vazia: o remoto recebe 200 mesmo assim (comando é
              // fire-and-forget) — o log é o que sobra para diagnosticar.
              console.warn("[http:media-library] playlist vazia, comando ignorado:", command);
              break;
            }
            let target = remoteMediaPlaylistIndex;
            if (command === "goto") {
              // "Tocar a partir dali": entra no índice escolhido e segue
              // next/prev daí.
              target = Number.isInteger(data.index) ? data.index : 0;
              target = Math.max(0, Math.min(target, playlist.length - 1));
            } else if (command === "play") {
              target = remoteMediaPlaylistIndex >= 0 ? remoteMediaPlaylistIndex : 0;
            } else if (command === "next") {
              target = Math.min(remoteMediaPlaylistIndex + 1, playlist.length - 1);
            } else if (command === "prev") {
              target = Math.max(remoteMediaPlaylistIndex - 1, 0);
            } else {
              break;
            }
            const item = playlist[target];
            const url = mediaLibraryItemUrl(item);
            if (url) {
              if (item.type === "site") {
                // Item de URL (Canva em modo site): mesma exclusão mútua do
                // `canva-project` — fecha o palco e abre a janela de site.
                await Media.close(true);
                await Media.closeProjectionStage();
                await ProjectionWindows.openSiteWindow(url, "canva");
                remoteMediaPlaylistIndex = target;
                break;
              }
              if (item.type === "audio") {
                await tocarAudioDoRemoto(url, item);
                remoteMediaPlaylistIndex = target;
                break;
              }
              await Media.projectFile(
                {
                  url,
                  type: item.type || "image",
                  title: clip(item.name, 500),
                  // Canva não tem registro no IndexedDB — libRef só para os
                  // itens que vieram da biblioteca.
                  libRef:
                    item.id && !item.canva
                      ? { table: DB_TABLE.MEDIA_LIBRARY, id: String(item.id) }
                      : undefined,
                },
                item.type === "video" ? url : undefined
              );
              remoteMediaPlaylistIndex = target;
            }
            break;
          }

          case "phone-pptx": {
            // PowerPoint enviado pelo celular: o main converte e avisa aqui o andamento.
            const t = i18nAtual()?.global?.t;
            const msg = (key, params) =>
              t ? String(t(`remote_control.media_library.${key}`, params)) : key;
            // Na lista de tarefas em segundo plano, com "slide 3 de 12".
            const tasks = useBackgroundTasks();
            const taskId = `phone-pptx-${clip(data.id, 64)}`;
            const name = clip(data.name, 200);
            if (data.status === "converting") {
              tasks.registerTask(taskId, msg("phone_pptx_task", { name }));
              tasks.updateTask(taskId, { progress: 5, detail: msg("phone_pptx_fonts") });
              $snackbar.info(msg("phone_pptx_converting", { name }), { timeout: 8000 });
            } else if (data.status === "progress") {
              const total = Number(data.total) || 0;
              const done = Math.min(Number(data.done) || 0, total);
              tasks.updateTask(
                taskId,
                total
                  ? {
                      progress: 10 + Math.round((85 * done) / total),
                      detail: msg("phone_pptx_slides", { done, total }),
                    }
                  : {
                      progress: 10,
                      detail: msg(
                        data.phase === "converting"
                          ? "phone_pptx_converting_short"
                          : "phone_pptx_fonts"
                      ),
                    }
              );
            } else if (data.status === "done") {
              tasks.completeTask(taskId);
            } else if (data.status === "error") {
              tasks.updateTask(taskId, { status: "error", error: clip(data.message, 300) });
              $snackbar.error(
                msg("phone_pptx_failed", { name, message: clip(data.message, 300) }),
                {
                  timeout: 12000,
                }
              );
            }
            break;
          }

          case "saved": {
            // Upload do remoto: o main gravou os bytes em disco e delegou o
            // registro (metadado + thumb) para o renderer. A confirmação volta
            // pela porta do requestId — a rota só responde 201 depois daqui.
            const record = data.record;
            if (!record?.path) {
              respond({ status: "error", error: "Registro inválido" });
              break;
            }
            try {
              await $idb.put(DB_TABLE.MEDIA_LIBRARY, {
                ...record,
                ...(record.type === "image" && Platform.isDesktop
                  ? { thumb: Path.local(record.path) }
                  : {}),
              });
              console.log("[http:media-library] upload registrado:", record.id);
              // A Biblioteca aberta lê a lista só ao montar: avisa que chegou arquivo.
              window.dispatchEvent(new CustomEvent("lj:media-library-changed"));
              respond({ status: "ok" });
            } catch (error) {
              console.warn("[http:media-library] upload não registrou:", error?.message || error);
              respond({ status: "error", error: "Falha ao registrar na biblioteca" });
            }
            break;
          }

          default:
            fail("ação inválida");
        }
      } catch (error) {
        fail(error?.message || error);
      }
    }

    Platform.onHttpEvent(async (eventType, data) => {
      const action = data?.action;
      // Keep only command intent, never arbitrary HTTP payloads or user content.
      if (
        (["http:song-slides", "http:media-library"].includes(eventType) &&
          [
            "next",
            "previous",
            "close",
            "go-to-slide",
            "play",
            "pause",
            "seek",
            "stop",
            "liturgy-execute",
            "bible-verse",
            "bible-next",
            "bible-prev",
            "bible-close",
          ].includes(action)) ||
        eventType === "http:volume"
      ) {
        Telemetry.breadcrumb("remote_command_received", {
          action_source: "remote",
          channel: eventType,
          action: typeof action === "string" && /^[a-z-]{1,40}$/.test(action) ? action : "unknown",
          ...(Number.isFinite(data?.index) ? { requested_index: data.index } : {}),
        });
      }
      const bibleRequest =
        eventType === "http:song-slides" &&
        ["bible-verse", "bible-next", "bible-prev", "bible-close"].includes(action);
      const requestedBibleRevision = bibleRequest ? ++bibleIntentRevision : 0;
      switch (eventType) {
        case "http:song-slides":
          switch (action) {
            case "next":
              if (!acceptsRemoteMusicCommand(action, data)) break;
              withTelemetryActionSource("remote", () => Media.nextSlide());
              break;
            case "previous":
              if (!acceptsRemoteMusicCommand(action, data)) break;
              withTelemetryActionSource("remote", () => Media.prevSlide());
              break;
            case "close":
              if (!acceptsRemoteMusicCommand(action, data)) break;
              Media.close(true);
              break;
            case "go-to-slide":
              // Música só aceita comandos originados da seleção que a interface
              // remota observou. Isso impede um POST atrasado de selecionar slide
              // em uma música que começou depois. Editor continua sem sessão.
              if (
                !acceptsRemoteMusicCommand(action, data) ||
                !Number.isSafeInteger(data?.index) ||
                data.index < 0
              )
                break;
              withTelemetryActionSource("remote", () => Media.goToSlide(data.index));
              break;
            case "playing-check": {
              // Consulta de estado (aba Slides do app remoto e pull-to-refresh).
              //
              // `Media.slides()` devolve objetos reativos do Vue (Proxy) e o IPC do
              // Electron serializa com o structured clone do V8, que não aceita
              // Proxy ("An object could not be cloned"). O round-trip por JSON
              // planifica tudo — é também o formato que o cliente recebe no `res.json`.
              const slides = JSON.parse(JSON.stringify(Media.slides() || []));
              const current = useSlides().presentationSnapshot();
              const reply = {
                status: "ok",
                supported: true,
                playing: Boolean(current?.active && slides.length > 0),
                slides,
                currentSlideIndex: current?.active ? current.slideIndex : 0,
                title: current?.active ? current.title : "",
                presentation_session: current?.active ? current.sessionId : null,
              };
              if (data?.requestId && Platform.httpServer?.respond) {
                Platform.httpServer.respond(data.requestId, reply);
              }
              break;
            }
            case "liturgy-execute": {
              // Dia que o cliente exibiu → hoje → dia ativo (ver getFromCommand).
              const litItem = Liturgy.getFromCommand(data.id, data.day);
              if (!litItem) {
                console.warn("[http] liturgy-execute: item não encontrado", data.id);
                break;
              }
              if (
                litItem.tipo !== "bloco" &&
                UserData.get(KEYS.MODULES.LITURGY.MARK_ON_ACCESS, false) === true &&
                !Liturgy.isCheckedToday(litItem)
              ) {
                // Grava no dia RESOLVIDO pelo `data.day` do pedido remoto. Antes
                // ia sem dia e caía em `getActiveDay()`, que só é sincronizado
                // para "hoje" quando o módulo da Liturgia é aberto no desktop; se
                // o módulo não tivesse sido aberto a gravação ia parar no dia da
                // última sessão (ou virar no-op).
                Liturgy.toggleChecked(litItem.id, data.day);
              }

              /** Resolve um path de arquivo para URL reproduzível. */
              function resolveFileUrl(p) {
                if (typeof p !== "string" || !p) return "";
                if (/^(blob|data):/i.test(p)) return p;
                if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(p)) return p;
                return Path.media(p);
              }

              async function openWithSystemPlayer(filePath, kind) {
                if (
                  !Platform.isDesktop ||
                  !filePath ||
                  /^(blob|data):/i.test(filePath) ||
                  UserData.get(KEYS.OPTIONS.USE_SYSTEM_MEDIA_PLAYER, false) !== true
                ) {
                  return false;
                }
                const result = await Platform.api?.shell?.openPath?.(filePath);
                if (result?.ok) {
                  Telemetry.track("liturgy_media_external_opened", {
                    kind,
                    path: result.path || "",
                    source: "http",
                  });
                  return true;
                }
                Telemetry.track("liturgy_media_external_open_failed", {
                  kind,
                  reason: result?.error || "unknown",
                  source: "http",
                });
                console.warn(
                  "[http] programa externo não abriu o arquivo:",
                  result?.error || filePath
                );
                return false;
              }

              /** Executa um arquivo e informa se assumiu uma projeção visual no app. */
              async function projectByExt(
                url,
                fileName,
                title,
                libRef,
                sourcePath = fileName,
                hint = "",
                mime = ""
              ) {
                if (!url) return false;
                const ext = (fileName || "").split(/[?#]/)[0].split(".").pop()?.toLowerCase();
                const kind =
                  projectedFileKind(fileName, hint) || projectedFileKind(sourcePath, hint);
                if (kind === SLJA_EXT) return openSlja(url, { title, origin: "remote" });
                if (
                  (kind === "video" || AUDIO_EXT.includes(ext) || hint === "audio") &&
                  (await openWithSystemPlayer(sourcePath, kind === "video" ? "video" : "audio"))
                ) {
                  Media.close(true);
                  return false;
                }
                if (kind === "image" || kind === "video") {
                  const p = { url, type: kind, title };
                  if (libRef) p.libRef = libRef;
                  if (kind === "image" && isHeic(fileName.split(/[?#]/)[0], mime)) {
                    const response = await fetchWithTimeout(url, {
                      timeout: NET_TIMEOUT.MEDIA,
                      source: "file",
                    });
                    if (!response.ok) return false;
                    // A janela alvo converte seus próprios bytes. Esta checagem
                    // impede ativar o overlay se o HEIC não puder ser decodificado.
                    await heicToJpeg(await response.blob());
                    p.heic = true;
                  }
                  return Media.projectFile(p, kind === "video" ? url : undefined);
                }
                if (kind === "pdf") {
                  const p = { url, type: "pdf", title };
                  if (libRef) p.libRef = libRef;
                  return Media.projectFile(p);
                }
                if (AUDIO_EXT.includes(ext) || hint === "audio") {
                  await Media.openAudio({ url, title, mediaType: "audio" });
                }
                return false;
              }

              try {
                let projected = false;
                let overlayItem = litItem;
                const overlayContext = {};
                /*
                 * Mesmo ciclo do módulo: o item que assume o telão recolhe o
                 * overlay vinculado do anterior antes de projetar. Anotação,
                 * botão de overlay e som de fundo não assumem.
                 */
                await prepararExecucao(
                  litItem,
                  litItem.tipo === "musica" ? litItem.subtipo || "sung" : undefined
                );
                switch (litItem.tipo) {
                  case "musica": {
                    if (litItem.escolha || !litItem.id_music) break;
                    // O controle remoto envia sempre `tag: audio`; a versão salva no
                    // item é que decide se há slides ou somente áudio.
                    const mode = litItem.subtipo || "sung";
                    overlayItem = { ...litItem, subtipo: mode };
                    if (litItem.ref_id && litItem.id_music < 0) {
                      projected = await openCustomMusic(
                        litItem.ref_id,
                        LITURGY_VERSION_ACTION[mode] ?? MusicActionEnum.AUDIO
                      );
                    } else if (mode === "audio" || mode === "audio_pb") {
                      Media.stop();
                      await Media.openAudio({
                        id_music: litItem.id_music,
                        mode:
                          mode === "audio_pb"
                            ? MusicActionEnum.INSTRUMENTAL
                            : MusicActionEnum.AUDIO,
                      });
                    } else {
                      const playbackMode =
                        mode === "pb"
                          ? MusicActionEnum.INSTRUMENTAL
                          : mode === "lyric" || mode === "no_audio"
                            ? MusicActionEnum.NO_AUDIO
                            : MusicActionEnum.AUDIO;
                      projected = await Media.open({
                        id_music: litItem.id_music,
                        mode: playbackMode,
                      });
                    }
                    break;
                  }
                  case "site": {
                    const url = Liturgy.validateUrl(litItem.url);
                    /*
                     * Mesmo caminho do módulo: janela de projeção do app, não
                     * o navegador do sistema — o site aparece no telão com o
                     * monitor preferido e sem herdar o preload do app.
                     * "Link no navegador" (opção de vídeo) continua prometendo
                     * o navegador, para os dois caminhos valerem a mesma coisa.
                     */
                    if (
                      youtubeVideoId(url) &&
                      UserData.get(KEYS.OPTIONS.YOUTUBE_ACTION, "video") === "link"
                    ) {
                      window.open(url, "_blank", "noopener,noreferrer");
                      break;
                    }
                    /*
                     * Exclusão mútua: só um item no telão.
                     *
                     * `close(true)` faz o trabalho síncrono — para o áudio e zera
                     * o estado — mas só ENFILEIRA o fechamento das janelas, na
                     * fila interna de `_stageWindowTransition`. A espera tem que
                     * ser da MESMA fila: chamar `closeProjectionWindows`
                     * diretamente cria uma espera paralela, e a ação enfileirada
                     * sobrevive para rodar depois da URL já ter aberto — aí fecha
                     * a janela que acabou de entrar e as teclas voltam a não sair.
                     */
                    await Media.close(true);
                    await Media.closeProjectionStage();
                    await ProjectionWindows.openSiteWindow(url);
                    break;
                  }
                  case "itens-agendados": {
                    const activeDate = Liturgy.getActiveDate();
                    const sched = Liturgy.findScheduledForToday(
                      litItem.ref_id || litItem.id,
                      activeDate
                    );
                    const arquivo = sched ? String((sched && sched.arquivo) || "") : "";
                    if (arquivo) {
                      overlayContext.scheduledPath = arquivo;
                      const url = resolveFileUrl(arquivo);
                      if (url) {
                        projected = await projectByExt(
                          url,
                          arquivo,
                          litItem.item || "",
                          undefined,
                          arquivo
                        );
                      }
                    }
                    break;
                  }
                  case "arquivo": {
                    const dir = litItem.dir || "";
                    const url = resolveFileUrl(dir);
                    if (url) {
                      projected = await projectByExt(url, dir, litItem.item || "", undefined, dir);
                    }
                    break;
                  }
                  case "video-online": {
                    const videoUrl = litItem.url || "";
                    const videoId = youtubeVideoId(videoUrl);
                    if (videoId) {
                      const embedUrl = `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&controls=0`;
                      projected = await Media.openYouTube(
                        embedUrl,
                        litItem.item || litItem.subitem || videoUrl
                      );
                    } else {
                      window.open(videoUrl, "_blank", "noopener,noreferrer");
                    }
                    break;
                  }
                  case "biblioteca-midia": {
                    const refId = litItem.ref_id || "";
                    if (!refId) break;
                    const rec = await $idb.get(DB_TABLE.MEDIA_LIBRARY, refId);
                    if (!rec?.path) break;
                    let recUrl = rec.path;
                    if (recUrl.startsWith("blob:")) {
                      if (rec.data && rec.mime) {
                        recUrl = URL.createObjectURL(new Blob([rec.data], { type: rec.mime }));
                      } else {
                        console.warn("[http] biblioteca-midia: blob URL sem dados IDB", rec.path);
                        break;
                      }
                    } else {
                      recUrl = resolveFileUrl(recUrl);
                    }
                    const libRef = { table: DB_TABLE.MEDIA_LIBRARY, id: refId };
                    const fileName = rec.name || rec.path;
                    overlayItem = {
                      ...litItem,
                      dir: fileName,
                      subtipo: rec.type || litItem.subtipo,
                    };
                    projected = await projectByExt(
                      recUrl,
                      fileName,
                      litItem.item || "",
                      libRef,
                      rec.path,
                      rec.type || litItem.subtipo,
                      rec.mime || ""
                    );
                    break;
                  }
                  case "projecao-de-fundo": {
                    const projectionRefId = litItem.ref_id || "";
                    if (projectionRefId) {
                      const projectionRec = await $idb.get(
                        DB_TABLE.BACKGROUND_PROJECTION_LIBRARY,
                        projectionRefId
                      );
                      if (projectionRec) {
                        projected = await activateBackgroundProjection(projectionRec);
                      }
                    }
                    break;
                  }
                  case "som-de-fundo": {
                    const bgRefId = litItem.ref_id || "";
                    if (bgRefId) {
                      const bgRec = await $idb.get(DB_TABLE.BACKGROUND_SOUND_LIBRARY, bgRefId);
                      if (bgRec && bgRec.path) {
                        // Resolve URL reproduzível (replicado de useLiturgyItems).
                        let bgUrl = bgRec.path;
                        if (
                          bgRec.data &&
                          bgRec.mime &&
                          (!bgUrl ||
                            bgUrl.startsWith("blob:") ||
                            !/^(https?|louvorja):/i.test(bgUrl))
                        ) {
                          bgUrl = URL.createObjectURL(new Blob([bgRec.data], { type: bgRec.mime }));
                        } else if (/^(https?|blob|data|louvorja):/i.test(bgUrl)) {
                          // passa direto
                        } else {
                          bgUrl = Path.media(bgUrl);
                        }
                        const bg = useBackgroundSound();
                        bg.playFile({
                          id: bgRec.id,
                          name: bgRec.fileName || bgRec.name,
                          fileName: bgRec.fileName || bgRec.name,
                          path: bgUrl,
                          data: bgRec.data,
                          mime: bgRec.mime,
                        });
                      }
                    }
                    break;
                  }
                  case "anuncios": {
                    const announcementToken = beginAnnouncementIntent();
                    const sorted = await loadAnnouncements();
                    overlayContext.availableAnnouncementIds = sorted.map((a) => String(a.id));
                    const selected = Array.isArray(litItem.anuncios_ids)
                      ? sorted.filter((a) => litItem.anuncios_ids.includes(String(a.id)))
                      : sorted;
                    if (selected.length) {
                      const payload = {
                        ...announcementToken,
                        slides: selected.map((a) => ({
                          id: String(a.id),
                          nome: a.nome,
                          ordem: a.ordem,
                          texto: a.texto,
                          imageData: a.imageData,
                          imageMime: a.imageMime,
                          videoData: a.videoData,
                          videoMime: a.videoMime,
                          style: a.style,
                        })),
                        index: 0,
                      };
                      Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_INTENT, payload);
                      if (
                        announcementsAuthority.current()?.announcement_session !==
                        announcementToken.announcement_session
                      )
                        break;
                      AppData.set("modules.media.is_playing", true);
                      const fp = useFileProjection();
                      fp.start("announcements", selected[0]?.nome || "", selected.length, 0);
                      const opened = await ProjectionWindows.openAnnouncementsWindow();
                      projected =
                        opened &&
                        announcementsAuthority.current()?.announcement_session ===
                          announcementToken.announcement_session;
                    }
                    break;
                  }
                  case "overlay": {
                    const ovSlots = await readAllOverlaySlots();
                    const ovSlot = ovSlots.find((s) => s.id === litItem.overlay_id);
                    if (ovSlot) {
                      ovSlot.enabled = litItem.overlay_action === "activate";
                      await writeOverlaySlot(ovSlot);
                      if (ovSlot.enabled) UserData.set(KEYS.MODULES.OVERLAY.ENABLED, true);
                      Broadcast.send(BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED, {
                        slot: ovSlot,
                      });
                    }
                    break;
                  }
                  case "biblia": {
                    if (!litItem.bible) break;
                    await projectBiblePassage(litItem.bible);
                    projected = true;
                    break;
                  }
                  default:
                    console.warn("[http] liturgy-execute: tipo desconhecido", litItem.tipo);
                }

                // O vínculo só aparece na projeção que este comando abriu de fato.
                if (projected && canLinkOverlay(overlayItem, overlayContext)) {
                  await ativarOverlayVinculado(overlayItem);
                }
              } catch (e) {
                console.error("[http] liturgy-execute falhou:", litItem.tipo, e);
              }
              break;
            }

            case "bible-verse": {
              // Se versionId não veio do server, resolve do banco (primeira versão disponível)
              let resolvedVersionId = data.versionId;
              if (resolvedVersionId == null) {
                try {
                  const versions = await Database.get("pt_bible_version");
                  if (Array.isArray(versions) && versions.length > 0) {
                    resolvedVersionId = versions[0].id_bible_version;
                  }
                } catch {
                  /* ignore */
                }
              }
              if (requestedBibleRevision !== bibleIntentRevision) break;

              Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
                text: data.text,
                reference: data.reference,
                book_id: data.bookId,
                chapter: data.chapter,
                verses: data.verses,
                version_id: resolvedVersionId,
                active: true,
              });
              ProjectionWindows.openBibleWindow();

              // Grava estado no AppData para que bible-next/bible.prev
              // funcionem mesmo sem o módulo Bíblia aberto.
              const BIBLE_DATA = KEYS.MODULES.BIBLE.DATA;
              const bookName = data.reference
                ? data.reference.replace(/\s+\d+:\d+.*$/, "").trim()
                : "";
              if (resolvedVersionId != null)
                AppData.set(BIBLE_DATA.ID_BIBLE_VERSION, resolvedVersionId);
              if (data.bookId != null) AppData.set(BIBLE_DATA.ID_BIBLE_BOOK, data.bookId);
              if (data.chapter != null) AppData.set(BIBLE_DATA.CHAPTER, data.chapter);
              if (data.verses != null) AppData.set(BIBLE_DATA.VERSES, data.verses);
              if (bookName) AppData.set(BIBLE_DATA.BOOK, bookName);
              if (data.text != null) AppData.set(BIBLE_DATA.TEXT, data.text);
              if (data.reference != null)
                AppData.set(BIBLE_DATA.SCRIPTURAL_REFERENCE, data.reference);
              break;
            }
            case "bible-next":
            case "bible-prev": {
              const isNext = data.action === "bible-next";
              const BIBLE_DATA = KEYS.MODULES.BIBLE.DATA;
              const id_bible_version = AppData.get(BIBLE_DATA.ID_BIBLE_VERSION);
              const id_bible_book = AppData.get(BIBLE_DATA.ID_BIBLE_BOOK);
              const chapter = AppData.get(BIBLE_DATA.CHAPTER);
              const book = AppData.get(BIBLE_DATA.BOOK);
              const verses = AppData.get(BIBLE_DATA.VERSES);
              if (id_bible_version == null || id_bible_book == null || chapter == null) break;

              const dbKey = `bible_${id_bible_version}_${id_bible_book}_${chapter}`;
              const versesData = await Database.get(dbKey);
              if (requestedBibleRevision !== bibleIntentRevision) break;
              if (!versesData || typeof versesData !== "object") break;

              const verseNums = Object.keys(versesData)
                .map(Number)
                .filter((n) => n > 0)
                .sort((a, b) => a - b);
              if (verseNums.length === 0) break;

              const currentVerses = Array.isArray(verses) ? verses : [];
              const current = isNext
                ? Math.max(0, ...currentVerses)
                : Math.min(...currentVerses.filter((n) => n > 0), verseNums[verseNums.length - 1]);
              const idx = verseNums.indexOf(current);
              const nextIdx = isNext ? idx + 1 : idx - 1;

              if (nextIdx >= 0 && nextIdx < verseNums.length) {
                const nextVerse = verseNums[nextIdx];
                Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
                  text: versesData[String(nextVerse)] || "",
                  reference: `${book || ""} ${chapter}:${nextVerse}`,
                  book_id: id_bible_book,
                  chapter: chapter,
                  verses: [nextVerse],
                  version_id: id_bible_version,
                  active: true,
                });
                AppData.set(BIBLE_DATA.VERSES, [nextVerse]);
              }
              break;
            }
            case "bible-close":
              Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
                text: "",
                reference: "",
                active: true,
              });
              break;
            case "announcements-list": {
              const sorted = await loadAnnouncements();
              const simplified = sorted.map((a) => ({
                id: String(a.id),
                nome: a.nome,
                ordem: a.ordem,
                hasImage: !!a.imageData,
                hasVideo: !!a.videoData,
              }));
              const requestId = data?.requestId;
              if (requestId && Platform.httpServer?.respond) {
                Platform.httpServer.respond(requestId, { status: "ok", announcements: simplified });
              }
              break;
            }
            case "announcements-project": {
              const announcementToken = beginAnnouncementIntent();
              const ids = data.ids || [];
              const sorted = await loadAnnouncements();
              const clickedId = ids.length ? ids[0] : null;
              const startIdx = clickedId
                ? Math.max(
                    0,
                    sorted.findIndex((a) => String(a.id) === clickedId)
                  )
                : 0;
              if (sorted.length) {
                const payload = {
                  ...announcementToken,
                  slides: sorted.map((a) => ({
                    id: String(a.id),
                    nome: a.nome,
                    ordem: a.ordem,
                    texto: a.texto,
                    imageData: a.imageData,
                    imageMime: a.imageMime,
                    videoData: a.videoData,
                    videoMime: a.videoMime,
                    style: a.style,
                  })),
                  index: startIdx,
                };
                Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_INTENT, payload);
                if (
                  announcementsAuthority.current()?.announcement_session !==
                  announcementToken.announcement_session
                )
                  break;
                AppData.set("modules.media.is_playing", true);
                const fp = useFileProjection();
                fp.start("announcements", sorted[startIdx]?.nome || "", sorted.length, startIdx);
                ProjectionWindows.openAnnouncementsWindow().catch(() => {});
              }
              break;
            }
            case "announcements-next":
              Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_CONTROL, {
                action: "next",
                announcement_session: announcementsAuthority.current()?.announcement_session,
              });
              break;
            case "announcements-prev":
              Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_CONTROL, {
                action: "prev",
                announcement_session: announcementsAuthority.current()?.announcement_session,
              });
              break;
            case "announcements-stop":
              Broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_CONTROL, {
                action: "stop",
                announcement_session: announcementsAuthority.current()?.announcement_session,
              });
              ProjectionWindows.closeAnnouncementsWindow().catch(() => {});
              AppData.set("modules.media.is_playing", false);
              break;
            default:
              console.warn("Ação desconhecida:", action);
              break;
          }
          break;
        case "http:music-album": {
          let reply = { album: null };
          try {
            reply = await readRemoteMusicAlbum(data);
          } catch (error) {
            console.warn("[http:music-album] falha ao ler álbum local:", error?.message || error);
          }
          if (data?.requestId) Platform.httpServer?.respond?.(data.requestId, reply);
          break;
        }
        case "http:custom-music": {
          // Acervo pessoal mora no IndexedDB — só o renderer lê. A parte
          // pessoal é **adição**: qualquer falha aqui responde lista vazia e a
          // busca oficial do main continua de pé (nada de TIMEOUT mudo).
          try {
            const songs = await loadCustomMusicCatalog();
            const requestId = data?.requestId;
            if (requestId && Platform.httpServer?.respond) {
              const sent = Platform.httpServer.respond(requestId, {
                status: "ok",
                songs: songs.map((song) => ({
                  id_music: song.id_music,
                  name: song.name,
                  albums_names: (song.custom_collection_names || []).join(", "),
                  custom_song_id: song.custom_song_id || null,
                  has_instrumental_music: song.has_instrumental_music ? 1 : 0,
                  has_audio: song.has_audio ? 1 : 0,
                })),
              });
              if (!sent) {
                // O preload recusou o requestId (prefixo fora do regex) — sem
                // isto o sintoma é só um TIMEOUT na rota, sem pista de onde.
                console.warn("[http:custom-music] resposta descartada pelo preload", requestId);
              }
            }
          } catch (error) {
            console.warn("[http:custom-music] falha ao montar a lista:", error?.message || error);
            if (data?.requestId && Platform.httpServer?.respond) {
              Platform.httpServer.respond(data.requestId, { status: "ok", songs: [] });
            }
          }
          break;
        }
        case "http:open-song": {
          console.log("[http:open-song] Abrindo música:", data);
          // Personalizada vai pelo UUID (o `id` do corpo é negativo, só para listas).
          // Modo fora das execuções (cliente antigo, campo ausente) fica com o padrão da música.
          await executeMusic(
            { id_music: data.id_music, custom_song_id: data.custom_song_id },
            MUSIC_EXECUTIONS.some((item) => item.action === data.mode) ? data.mode : undefined
          );

          // Música escolhida na hora: só marca o item depois da escolha.
          const litItem = data.id ? Liturgy.getFromCommand(data.id, data.day) : null;
          if (
            litItem &&
            litItem.tipo !== "bloco" &&
            UserData.get(KEYS.MODULES.LITURGY.MARK_ON_ACCESS, false) === true &&
            !Liturgy.isCheckedToday(litItem)
          ) {
            Liturgy.toggleChecked(litItem.id, data.day);
          }
          break;
        }
        case "http:online-videos":
          await handleOnlineVideosRequest(data, action);
          break;
        case "http:media-library":
          await handleMediaLibraryHttp(data);
          break;
        case "http:presenter": {
          // Aba Apresentação do controle remoto: carregado só quando alguém usa.
          const { handlePresenterHttp } =
            await import("@/modules/presentation_mode/remotePresenter");
          await handlePresenterHttp(data);
          break;
        }
        case "http:background-sound": {
          // Som de fundo: o player é single (useBackgroundSound), então o
          // controle remoto funciona sem o módulo aberto.
          const bg = useBackgroundSound();
          if (data.action === "state") {
            const requestId = data?.requestId;
            if (requestId && Platform.httpServer?.respond) {
              const [files, categories] = await Promise.all([
                safeIdbAll(DB_TABLE.BACKGROUND_SOUND_LIBRARY),
                safeIdbAll(DB_TABLE.BACKGROUND_SOUND_CATEGORY),
              ]);
              const current = bg.currentFile.value;
              const sent = Platform.httpServer.respond(requestId, {
                status: "ok",
                playing: bg.isPlaying.value,
                volume: Math.round(bg.volume.value),
                currentId: current && current.id != null ? String(current.id) : null,
                // Clip no mesmo teto do validador (isBackgroundSoundStateResponse):
                // sem isto, um nome/id longo demais virava 502 Invalid Payload.
                files: files.map((file) => ({
                  id: String(file.id).slice(0, 256),
                  name: String(file.name || file.fileName || "").slice(0, 500),
                  fileName: typeof file.fileName === "string" ? file.fileName : null,
                  categoryId: typeof file.categoryId === "string" ? file.categoryId : null,
                })),
                categories: categories.map((category) => ({
                  id: String(category.id).slice(0, 256),
                  name: String(category.name || "").slice(0, 200),
                  color: typeof category.color === "string" ? category.color : null,
                })),
              });
              if (!sent) {
                console.warn("[http:background-sound] resposta descartada pelo preload", requestId);
              }
            }
            break;
          }
          // play-default é o único com resposta (idempotente / sem padrão);
          // nos demais `requestId` é indefinido e o respond vira no-op.
          const requestId = data?.requestId;
          const respond = (payload) => {
            if (requestId && Platform.httpServer?.respond) {
              const sent = Platform.httpServer.respond(requestId, payload);
              if (!sent) {
                console.warn("[http:background-sound] resposta descartada pelo preload", requestId);
              }
            }
          };
          try {
            if (data.action === "play") {
              const files = await safeIdbAll(DB_TABLE.BACKGROUND_SOUND_LIBRARY);
              const file = files.find((candidate) => String(candidate.id) === String(data.id));
              if (file) playBackgroundSoundRecord(file);
              else console.warn("[http:background-sound] som não encontrado:", data.id);
            } else if (data.action === "pause") {
              bg.pause();
            } else if (data.action === "resume") {
              bg.resume();
            } else if (data.action === "stop") {
              bg.stop(0);
            } else if (data.action === "play-default") {
              // Mesma função do botão "Tocar" da guia do módulo.
              const outcome = await playDefaultBackgroundSound();
              if (outcome === "missing") {
                respond({ status: "error", error: "Nenhum som padrão configurado" });
              } else {
                respond({ status: "ok" });
              }
            }
          } catch (error) {
            console.warn("[http:background-sound] comando falhou:", error?.message || error);
            respond({ status: "error", error: "Falha ao iniciar o som de fundo" });
          }
          break;
        }
        case "http:volume": {
          // Volume "geral": os dois players (projeção + som de fundo).
          try {
            const atual = Number(AppData.get(KEYS.MODULES.MEDIA.CONFIG.VOLUME, 50));
            const base = Number.isFinite(atual) ? atual : 50;
            const step = Number.isFinite(Number(data.step)) ? Number(data.step) : 1;
            let next;
            if (data.action === "up") next = Math.min(100, base + step);
            else if (data.action === "down") next = Math.max(0, base - step);
            else next = Math.max(0, Math.min(100, Number(data.value)));
            // Sem o round, um base fracionário (slider sem step, valor vindo do
            // YouTube) devolveria 51.5 — o validador exige inteiro e a rota
            // responderia 502 mesmo com o volume já aplicado.
            next = Math.round(next);
            withTelemetryActionSource("remote", () => Media.setVolume(next));
            useBackgroundSound().setVolume(next);
            const requestId = data?.requestId;
            if (requestId && Platform.httpServer?.respond) {
              const sent = Platform.httpServer.respond(requestId, { status: "ok", value: next });
              if (!sent) console.warn("[http:volume] resposta descartada pelo preload", requestId);
            }
          } catch (error) {
            console.warn("[http:volume] falha:", error?.message || error);
            if (data?.requestId && Platform.httpServer?.respond) {
              Platform.httpServer.respond(data.requestId, null);
            }
          }
          break;
        }
        case "http:drawing-number":
          Broadcast.send(BROADCAST_TYPE.DRAWING_TEXT, { text: String(data.number) });
          break;
        case "http:libras-bundle": {
          // Handler para bundles de animação VLibras.
          // O renderer busca o bundle no IndexedDB e responde pela porta fixa.
          const { token, requestId } = data;
          if (token && requestId && Platform.httpServer?.respond) {
            // Buscar no IndexedDB (tabela libras_bundles)
            const bundleKey = `bundle_${token}`;
            $idb
              .get("libras_bundles", bundleKey)
              .then((entry) => {
                const raw = entry?.data;
                const bytes = Array.isArray(raw)
                  ? Uint8Array.from(raw)
                  : raw instanceof ArrayBuffer
                    ? new Uint8Array(raw)
                    : ArrayBuffer.isView(raw)
                      ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
                      : null;
                Platform.httpServer.respond(requestId, bytes ? { data: bytes } : null);
              })
              .catch(() => {
                Platform.httpServer.respond(requestId, null);
              });
          }
          break;
        }
        case "http:overlay-image": {
          const requestId = data?.requestId;
          if (!requestId || !Platform.httpServer?.respond) break;
          const respond = (payload) => Platform.httpServer.respond(requestId, payload);
          const id = typeof data?.id === "string" ? data.id.trim().slice(0, 256) : "";
          if (!id) {
            respond({ status: "ok", mime: "", data: null });
            break;
          }
          try {
            const record = await getOverlayImage(id);
            if (!record) {
              respond({ status: "ok", mime: "", data: null });
              break;
            }
            const validMime = (value, fallback = "image/png") =>
              typeof value === "string" && /^image\/[a-z0-9.+-]+$/i.test(value) ? value : fallback;
            if (record.data instanceof ArrayBuffer || ArrayBuffer.isView(record.data)) {
              respond({
                status: "ok",
                mime: validMime(record.mime),
                data: record.data,
              });
              break;
            }
            if (typeof record.path === "string" && record.path) {
              const response = await fetchWithTimeout(Path.local(record.path), {
                timeout: NET_TIMEOUT.MEDIA,
                source: "overlay-image",
              });
              if (!response.ok) {
                respond({ status: "ok", mime: "", data: null });
                break;
              }
              const blob = await response.blob();
              respond({
                status: "ok",
                mime: validMime(blob.type || record.mime),
                data: await blob.arrayBuffer(),
              });
              break;
            }
            respond({ status: "ok", mime: "", data: null });
          } catch (error) {
            console.warn("[http:overlay-image] falha:", error?.message || error);
            respond({ status: "ok", mime: "", data: null });
          }
          break;
        }
        case "http:drawing-name":
          Broadcast.send(BROADCAST_TYPE.DRAWING_TEXT, { text: String(data.name) });
          break;
        case "http:media": {
          const requestId = data?.requestId;
          if (!requestId || !Platform.httpServer?.respond) break;
          try {
            const action = data?.action;
            if (action === "status") {
              Platform.httpServer.respond(requestId, { status: "ok", state: Media.snapshot() });
              break;
            }
            if (action !== "close" && !Media.snapshot().active) {
              Platform.httpServer.respond(requestId, {
                status: "error",
                code: "NO_MEDIA",
                error: "Nada em reprodução",
              });
              break;
            }
            if (action === "play") {
              Media.play();
            } else if (action === "pause") {
              Media.pause(true);
            } else if (action === "seek") {
              const position = Number(data?.position);
              if (!Number.isFinite(position) || position < 0 || !Media.seekTo(position)) {
                Platform.httpServer.respond(requestId, {
                  status: "error",
                  code: "INVALID_POSITION",
                  error: "Posição inválida",
                });
                break;
              }
            } else if (action === "seek-relative") {
              const seconds = Number(data?.seconds);
              if (!Number.isFinite(seconds) || seconds === 0) {
                Platform.httpServer.respond(requestId, {
                  status: "error",
                  code: "INVALID_SEEK",
                  error: "Passo inválido",
                });
                break;
              }
              Media.advanceTime(seconds);
            } else if (action === "next") {
              // Fila ativa → próxima música; sem fila → próximo slide, como o
              // botão do player do desktop.
              Media.nextItem();
            } else if (action === "previous") {
              Media.previousItem();
            } else if (action === "close") {
              Media.close(true);
            } else {
              Platform.httpServer.respond(requestId, {
                status: "error",
                code: "INVALID_ACTION",
                error: "action inválida",
              });
              break;
            }
            Platform.httpServer.respond(requestId, { status: "ok", state: Media.snapshot() });
          } catch (error) {
            Platform.httpServer.respond(requestId, {
              status: "error",
              code: error?.code || "COMMAND_FAILED",
              error: error?.message || "falha no player",
            });
          }
          break;
        }
        case "http:stopwatch": {
          const requestId = data?.requestId;
          if (!requestId || !Platform.httpServer?.respond) break;
          try {
            stopwatchModule.ensureStopwatchLoaded();
            const action = data?.action;
            if (action === "start") {
              stopwatchModule.start();
            } else if (action === "pause") {
              stopwatchModule.pause();
            } else if (action === "reset") {
              stopwatchModule.resetAll();
            } else if (action === "clear-laps") {
              stopwatchModule.clearLaps();
            } else if (action === "lap") {
              stopwatchModule.lap();
            } else if (action === "set-mode") {
              const mode = data?.mode;
              if (mode !== "countup" && mode !== "countdown") {
                throw Object.assign(new Error("mode inválido"), { code: "INVALID_MODE" });
              }
              if (mode === "countdown") {
                const target = Number(data?.target);
                if (!Number.isFinite(target) || target <= 0) {
                  throw Object.assign(new Error("target inválido"), { code: "INVALID_TARGET" });
                }
                stopwatchModule.setMode("down");
                stopwatchModule.setTarget(target);
              } else {
                stopwatchModule.setMode("up");
              }
            } else if (action === "set-target") {
              const target = Number(data?.target);
              if (!Number.isFinite(target) || target < 0) {
                throw Object.assign(new Error("target inválido"), { code: "INVALID_TARGET" });
              }
              stopwatchModule.setTarget(target);
            } else if (action === "extend-target") {
              const seconds = Number(data?.seconds);
              if (!Number.isFinite(seconds) || seconds === 0) {
                throw Object.assign(new Error("seconds inválido"), { code: "INVALID_TARGET" });
              }
              stopwatchModule.extendTarget(seconds);
            } else if (action === "project") {
              await stopwatchModule.project();
            } else if (action === "unproject") {
              await stopwatchModule.unproject();
            } else if (action !== "status") {
              throw Object.assign(new Error("action inválida"), { code: "INVALID_ACTION" });
            }
            Platform.httpServer.respond(requestId, {
              status: "ok",
              state: stopwatchModule.snapshot(),
            });
          } catch (error) {
            Platform.httpServer.respond(requestId, {
              status: "error",
              code: error?.code || "COMMAND_FAILED",
              error: error?.message || "falha no cronômetro",
            });
          }
          break;
        }
        case "http:draw": {
          const requestId = data?.requestId;
          if (!requestId || !Platform.httpServer?.respond) break;
          try {
            drawModule.ensureDrawLoaded();
            const action = data?.action;
            let state;
            if (action === "draw") {
              void drawModule.draw();
              state = drawModule.snapshot();
            } else if (action === "reset") {
              drawModule.reset();
              state = drawModule.snapshot();
            } else if (action === "set-mode") {
              if (data.mode !== "number" && data.mode !== "names") throw new Error("mode inválido");
              if (!drawModule.setMode(data.mode)) throw new Error("sorteio em andamento");
              state = drawModule.snapshot();
            } else if (action === "set-range") {
              if (!Number.isInteger(data.min) || !Number.isInteger(data.max)) {
                throw new Error("intervalo inválido");
              }
              if (!drawModule.setRange(data.min, data.max))
                throw new Error("intervalo inválido ou sorteio em andamento");
              state = drawModule.snapshot();
            } else if (action === "add-name") {
              if (typeof data.name !== "string") throw new Error("nome inválido");
              if (!drawModule.addName(data.name))
                throw new Error("nome inválido ou sorteio em andamento");
              state = drawModule.snapshot();
            } else if (action === "remove-name") {
              const removed = Number.isInteger(data.index)
                ? drawModule.removeNameAt(data.index)
                : drawModule.removeName(data.name);
              if (!removed) throw new Error("nome não encontrado ou sorteio em andamento");
              state = drawModule.snapshot();
            } else if (action === "rename-name") {
              if (!Number.isInteger(data.index) || typeof data.name !== "string") {
                throw new Error("nome inválido");
              }
              if (!drawModule.renameNameAt(data.index, data.name)) throw new Error("nome inválido");
              state = drawModule.snapshot();
            } else if (action === "replace-names") {
              if (!Array.isArray(data.names)) throw new Error("nomes inválidos");
              if (!drawModule.replaceNames(data.names)) throw new Error("sorteio em andamento");
              state = drawModule.snapshot();
            } else if (action === "set-running") {
              if (typeof data.running !== "boolean") throw new Error("running inválido");
              drawModule.setRunning(data.running);
              state = drawModule.snapshot();
            } else if (action === "set-projection") {
              if (!drawProjection) throw new Error("projeção indisponível");
              if (typeof data.active !== "boolean") throw new Error("active inválido");
              // `useScreenProjection` decide entre janela e camada da Projeção
              // de Fundo; sem refresh antes, o flag da camada pode estar velho.
              await drawProjection.refresh();
              if (data.active) await drawProjection.abrir();
              else await drawProjection.fechar();
              state = drawModule.snapshot();
            } else if (action === "state") {
              state = drawModule.snapshot();
            } else {
              throw new Error("action inválida");
            }
            state = await withDrawProjection(state);
            const sent = Platform.httpServer.respond(requestId, { status: "ok", state });
            if (!sent) console.warn("[http:draw] resposta descartada pelo preload", requestId);
          } catch (error) {
            console.warn("[http:draw] falha:", error?.message || error);
            Platform.httpServer.respond(requestId, {
              status: "error",
              error: error?.message || "falha no sorteio",
            });
          }
          break;
        }
        case "http:projections-close": {
          Media.close(true);
          Broadcast.send(BROADCAST_TYPE.BIBLE_RIBBON_ACTION, { action: "stop" });
          void stopBibleProjection();
          const fp = useFileProjection();
          if (fp.isProjecting.value) {
            fp.stopProjection();
            Projection.close("announcements");
          }
          const moduleIds = [
            ModuleEnum.COUNTER,
            ModuleEnum.DRAW,
            ModuleEnum.MESSAGE_BOARD,
            ModuleEnum.STOPWATCH,
            ModuleEnum.TIMER,
            ModuleEnum.CLOCK,
          ];
          for (const id of moduleIds) {
            Broadcast.send(BROADCAST_TYPE.MODULE_PROJECTION_INTENT, { module: id, active: false });
            Projection.close(id);
            Broadcast.send(BROADCAST_TYPE.MODULE_PROJECTION_CLOSE, { module: id });
          }
          break;
        }
        default:
          console.warn("Evento desconhecido:", eventType);
          break;
      }
    });

    // Pedidos genéricos de slide/Libras continuam usando o último estado.
    // Bíblia e módulos respondem por suas autoridades acima, inclusive no Web/PWA.
    Broadcast.listen((msg) => {
      handleProjectionStateRequest(msg, Broadcast);
    });

    // Quando o servidor HTTP sobe, pede snapshots atuais à aplicação para
    // que clients SSE recém-conectados não esperem a próxima alteração.
    Platform.transmission?.onRequestState?.(() => {
      Broadcast.send(BROADCAST_TYPE.REQUEST_SLIDE_STATE);
      Broadcast.send(BROADCAST_TYPE.REQUEST_BIBLE_STATE);
      Broadcast.send(BROADCAST_TYPE.REQUEST_OVERLAY_STATE);
      // Para módulos com LScreenBtn, REQUEST_MODULE_STATE espera um
      // module id; sem janela de projeção pedindo, reemitimos para os
      // ids conhecidos que têm captura.
      const moduleIds = ["counter", "draw", "message_board", "stopwatch", "timer", "timer_worship"];
      for (const id of moduleIds) {
        Broadcast.send(BROADCAST_TYPE.REQUEST_MODULE_STATE, { module: id });
      }
    });
  }

  // Fora do bloco do desktop: no navegador a janela de projeção também abre no meio do vídeo
  // e pede a posição atual; sem resposta ela recomeçava do zero.
  if (!isAuxiliaryRenderer) listenForVideoStateRequests(Broadcast, Media);

  createI18nInstance(UserData.get(KEYS.OPTIONS.LANGUAGE)).then(async (i18n) => {
    app.use(i18n);
    // Sem dependência mútua: um registra módulos no Pinia/i18n, o outro só
    // abre o IndexedDB. Rodar em série custava um round-trip de I/O à toa.
    if (isAuxiliaryRenderer) ModuleManager.bindI18n(i18n);
    const moduleManagerReady = isAuxiliaryRenderer ? Promise.resolve() : ModuleManager.init(i18n);
    // Sem o banco local o app ainda abre: o catálogo vem da rede. Deixar a
    // rejeição subir parava o boot antes do mount e da telemetria — janela
    // vazia em toda abertura, sem nenhum registro do motivo.
    const idbReady = $idb.init().then(
      () => true,
      (error) => {
        console.error("[main] IndexedDB indisponível; abrindo sem o banco local:", error);
        Telemetry.captureException(error, { source: "boot_indexeddb" });
        return false;
      }
    );

    if (import.meta.env.DEV) {
      try {
        const { default: VueAxe } = await import("vue-axe");
        app.use(VueAxe, { clearConsoleOnUpdate: false });
      } catch (e) {
        console.warn("[main] vue-axe não inicializado:", e.message);
      }
    }

    const [, indexeddbReady] = await Promise.all([moduleManagerReady, idbReady]);
    _bootStage("dependencies_ready", { indexeddb_ready: indexeddbReady });

    // Os documentos do culto (liturgias, dias, programas, modelos) são lidos
    // de forma síncrona pelo módulo de liturgia já no primeiro render; o cache
    // precisa estar hidratado — e a migração única, concluída — antes do mount.
    if (!isAuxiliaryRenderer) {
      await $docs
        .migrarDoIndexedDB([
          DB_TABLE.LITURGY_LIBRARY,
          DB_TABLE.PRESENTATION_PROGRAMS,
          DB_TABLE.PRESENTATION_MODELS,
        ])
        .catch(() => 0);
      await initWorshipDocs().catch((e) =>
        console.warn("[main] falha ao carregar documentos do culto:", e)
      );
    }

    // Publica as sobreposições salvas assim que o banco abre, para que o OBS
    // conectado antes de qualquer edição já receba o estado no replay SSE.
    if (!isAuxiliaryRenderer && indexeddbReady) {
      void publishOverlayState();
    }

    // Sincroniza devices do IndexedDB para o main process (cache em memória).
    // Deve rodar após $idb.init() e antes do app.mount() para garantir que
    // o auth middleware tenha a lista disponível quando clients externos conectarem.
    syncDevicesFromIdb().catch((e) => console.warn("[main] syncDevicesFromIdb falhou:", e));

    // Liga o diagnóstico de conexão antes de montar: as telas de projeção são
    // rotas deste mesmo app e precisam do estado desde o primeiro quadro.
    if (!isAuxiliaryRenderer) useConnectivity();
    watchStaleVersion();

    app.mount("#app");
    window.__ljPwaRecovery?.markMounted();
    _bootStage("mounted");
    if (!isAuxiliaryRenderer) {
      const t = (key, values) => i18n.global.t(key, values ?? {});
      void import("@/helpers/StorageRecovery").then(
        async ({ warnDataDirFallback, offerOlderVersionData }) => {
          await warnDataDirFallback(t);
          await offerOlderVersionData(t, i18n.global.locale.value === "es" ? "es" : "pt-BR");
        }
      );
    }

    // Estado atual, não a ação de alternar: sem isto, saber "quantos usuários
    // usam Libras" dependia de esperar alguém tocar no interruptor depois do
    // deploy desta telemetria. `$set` grava a propriedade na pessoa, então uma
    // consulta por `person.properties.libras_enabled` responde a qualquer
    // momento, mesmo para quem já tinha ativado em sessões anteriores.
    if (!isAuxiliaryRenderer) {
      const libras = useLibrasState();
      Telemetry.track("libras_state_at_boot", {
        $set: {
          libras_enabled: libras.enabled.value,
          libras_musics_enabled: libras.musicsEnabled.value,
          libras_bible_enabled: libras.bibleEnabled.value,
          libras_show_on_obs: libras.showOnObs.value,
        },
      });
    }

    // O primeiro frame não espera manutenção de dados. O orquestrador conserva
    // a ordem entre migrações que dependem entre si, isola uma falha por tarefa
    // e só começa a fila depois de dois frames já renderizados.
    const bootOrchestrator = new BootOrchestrator({
      onStage: (stage) => {
        if (stage === "after_first_paint") {
          _bootStage("first_paint");
          Platform.window?.signalAppReady?.();
          return;
        }
        _bootStage(stage);
      },
      onTaskError: (task, error) => {
        console.warn(`[main] tarefa de boot "${task.id}" falhou:`, error);
        Telemetry.captureException(error, {
          source: "boot_maintenance",
          task_id: task.id,
        });
      },
    });

    if (!isAuxiliaryRenderer) {
      void bootOrchestrator
        .afterFirstPaint([
          {
            id: "document_migration",
            run: () =>
              $docs.migrarDoIndexedDB([
                DB_TABLE.LITURGY_LIBRARY,
                DB_TABLE.SCHEDULED_CATEGORIES,
                DB_TABLE.SCHEDULED_ITEMS,
                DB_TABLE.MUSICS_PLAYLISTS,
                DB_TABLE.CUSTOM_COLLECTIONS,
                DB_TABLE.CUSTOM_SONGS,
              ]),
          },
          {
            id: "scheduled_store_hydrate",
            run: () => ScheduledStore.hydrate(),
          },
        ])
        .then(() => _bootStage("post_paint_maintenance_ready"));

      bootOrchestrator.idleMaintenance(
        // Pela capacidade, não pelo sistema: o navegador com WebCodecs repara igual ao desktop.
        typeof VideoDecoder !== "undefined" && typeof VideoEncoder !== "undefined"
          ? [
              {
                // Varre os vídeos locais da liturgia e repara o trecho que o decodificador recusa.
                id: "video_repair_watch",
                run: () =>
                  import("@/helpers/VideoRepairQueue").then(({ startVideoRepairWatcher }) =>
                    startVideoRepairWatcher()
                  ),
              },
            ]
          : []
      );
    } else {
      void bootOrchestrator.afterFirstPaint();
    }

    // ---------------------------------------------------------------------------
    // M2 — Registrar atalhos de teclado in-window após o app montar.
    // ---------------------------------------------------------------------------
    if (!isAuxiliaryRenderer) {
      /*
       * Encaminha as teclas de rolagem para a janela de URL enquanto ela estiver
       * no ar.
       *
       * É um listener próprio e não um atalho do `Hotkeys` por dois motivos:
       * o dispatcher só despacha UM handler por combo ("último registrado vence"
       * e faz `break`), então não daria para registrar as setas para o site sem
       * roubar as da mídia; e o `capture` precisa decidir ANTES, porque um IPC
       * assíncrono responderia depois de o Hotkeys já ter consumido a tecla.
       * Por isso a ordem aqui importa: este listener vai antes do `init`.
       */
      window.addEventListener(
        "keydown",
        (e) => {
          const key = ProjectionWindows.takeSiteKey(e);
          /*
           * `null` é "não é minha": o evento segue intacto para mídia, bíblia
           * ou navegador, que é o comportamento de sempre.
           */
          if (!key) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          void ProjectionWindows.forwardSiteKey(key);
        },
        { capture: true }
      );
      Hotkeys.init();
      PlayerKeyboard.init();
    }

    // No navegador/PWA a tela do tablet apagaria no meio de um slide parado; o
    // Electron resolve isso no main (`powerBlocker`). Aqui, a janela principal:
    // mídia em cena ou tela cheia. As janelas de projeção estão em
    // main-auxiliary.js.
    if (!Platform.isDesktop) {
      watchEffect(() => {
        const live =
          !!AppData.get(KEYS.MODULES.MEDIA.SHOW) || !!AppData.get(KEYS.MODULES.MEDIA.IS_PLAYING);
        if (live) WakeLock.hold("presentation");
        else WakeLock.release("presentation");
      });
      document.addEventListener("fullscreenchange", () => {
        if (document.fullscreenElement) WakeLock.hold("fullscreen");
        else WakeLock.release("fullscreen");
      });

      // Liturgias, playlists e preferências também ficam só neste navegador.
      // Só o app instalado pede: o Chrome costuma conceder a ele, e o Firefox
      // abriria um aviso de permissão no meio do boot.
      if (window.matchMedia?.("(display-mode: standalone)").matches) void requestPersistence();
      initAppInstall();
      setTimeout(() => {
        void auditWebStorage("boot");
      }, 10_000);

      // Mídia baixada com o endereço antigo da API passa para a chave nova, uma
      // vez, fora do caminho crítico do boot.
      const MIGRATION_FLAG = "lj:media-keys:v1";
      let migrated = false;
      try {
        migrated = window.localStorage.getItem(MIGRATION_FLAG) === "1";
      } catch {
        migrated = false;
      }
      if (!migrated) {
        setTimeout(() => {
          migrateLegacyMediaKeys()
            .then(() => {
              try {
                window.localStorage.setItem(MIGRATION_FLAG, "1");
              } catch {
                /* sem armazenamento: roda de novo no próximo boot */
              }
            })
            .catch((e) => console.warn("[WebFileStore] migração de chaves falhou:", e));
        }, 8000);
      }
    }

    // Observabilidade de uso e diagnóstico. Não bloqueia o boot e é no-op em
    // dev ou quando o usuário desliga a opção nas Opções.
    void Telemetry.init().then(() => _bootStage("telemetry_ready"));

    // O restante deste callback registra atalhos e ações da janela principal.
    // Projeções/OBS/operador já possuem seus próprios handlers de teclado e
    // recebem comandos pelo BroadcastChannel.
    if (isAuxiliaryRenderer) return;

    // Arquivos que o sistema mandou abrir aqui (duplo clique, "Abrir com").
    // .llja (liturgia) vai para a Liturgia importar, um por um. .slja assume a
    // projeção no lugar do anterior, então só o último de um lote importa.
    Platform.onOpenFiles((files) => {
      for (const file of files.filter((f) => LLJA_RE.test(f))) {
        openLiturgyPackagePath(file).catch((e) =>
          console.warn("[openFiles] não foi possível abrir a liturgia:", e)
        );
      }
      const slja = files.filter((f) => !LLJA_RE.test(f));
      const file = slja[slja.length - 1];
      if (file) void openSlja(Path.local(file), { origin: "system" });
    });

    // Arrastar um .slja para a janela principal o projeta (navegador e Electron).
    installFileDrop();

    // PWA instalado no Chrome/ChromeOS: "Abrir com" um .slja entrega o arquivo
    // pela launchQueue (manifest.file_handlers). No Android o Chrome não oferece
    // isso; lá o caminho é o botão de Importar/Exportar.
    if (!Platform.isDesktop && "launchQueue" in window) {
      window.launchQueue.setConsumer(async (params) => {
        const handles = params.files ?? [];
        let lastSlja = null;
        for (const handle of handles) {
          try {
            const file = await handle.getFile();
            if (LLJA_RE.test(file.name)) openLiturgyPackage(file);
            else lastSlja = file;
          } catch (e) {
            console.warn("[launchQueue] não foi possível ler o arquivo:", e);
          }
        }
        if (lastSlja) void openSlja(lastSlja, { origin: "system" });
      });
    }

    // --- Geral ---

    // F1: abre cheatsheet de atalhos
    Hotkeys.register(
      HOTKEY.HOTKEYS,
      () => {
        _shell().openHotkeysCheatsheet();
      },
      {
        context: "global",
        description: "hotkeys.f1",
        group: "general",
      }
    );

    // ⌘K / Ctrl+K: Command Palette
    Hotkeys.register(
      HOTKEY.COMMAND_PALETTE,
      () => {
        _shell().openCommandPalette();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_k",
        group: "general",
      }
    );

    // Ctrl+Space: Quick Search
    Hotkeys.register(
      HOTKEY.QUICK_SEARCH,
      () => {
        _shell().openCommandPalette();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_space",
        group: "general",
      }
    );

    // ⌘B / Ctrl+B: Bible Spotlight
    Hotkeys.register(
      HOTKEY.BIBLE_SEARCH,
      () => {
        _shell().openBibleSearch();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_b",
        group: "bible",
      }
    );

    // Ctrl+M: Music Spotlight
    Hotkeys.register(
      HOTKEY.MUSIC_SEARCH,
      () => {
        _shell().openMusicSearch();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_m",
        group: "media",
      }
    );

    // ⌘I / Ctrl+I: Chat toggle
    Hotkeys.register(
      HOTKEY.CHAT,
      () => {
        window.dispatchEvent(new CustomEvent("louvorja:toggle-chat"));
      },
      {
        context: "global",
        description: "hotkeys.ctrl_i",
        group: "general",
      }
    );

    // Esc: encerra qualquer projeção ativa
    Hotkeys.register(
      "Escape",
      () => {
        // Função para encerrar tudo exceto música (que pode ter confirmação)
        const closeEverythingElse = () => {
          // Bíblia: se "Tecla ESC encerra a projeção" estiver ativada, ou se
          // nenhum versículo está sendo projetado, encerra a projeção (fecha
          // as janelas). Caso contrário apenas limpa o versículo, mantendo a
          // projeção ativa.
          const escClosesProjection = UserData.get(KEYS.MODULES.BIBLE.ESC_CLOSES_PROJECTION, false);
          const lastVerse = Broadcast.getLastPayload(BROADCAST_TYPE.BIBLE_VERSE);
          const hasVerse = !!(lastVerse && lastVerse.text);
          const closeBible = escClosesProjection || !hasVerse;
          Broadcast.send(BROADCAST_TYPE.BIBLE_RIBBON_ACTION, {
            action: closeBible ? "stop" : "clear",
          });
          /*
           * O módulo Bíblia só responde à ribbon enquanto está aberto. Fechar
           * ou limpar o versículo também aqui cobre a projeção aberta pela
           * Liturgia/Spotlight, que não passa por ele.
           */
          if (UserData.get(KEYS.MODULES.BIBLE.IS_PLAYING, false) === true) {
            if (closeBible) void stopBibleProjection();
            else
              Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
                text: "",
                reference: "",
                active: true,
              });
          }

          // Módulos genéricos (counter, timer, etc.)
          const moduleIds = [
            ModuleEnum.COUNTER,
            ModuleEnum.DRAW,
            ModuleEnum.MESSAGE_BOARD,
            ModuleEnum.STOPWATCH,
            ModuleEnum.TIMER,
            ModuleEnum.CLOCK,
          ];
          for (const id of moduleIds) {
            Broadcast.send(BROADCAST_TYPE.MODULE_PROJECTION_INTENT, { module: id, active: false });
            // Fecha a janela de projeção do módulo (counter, timer, clock, etc.).
            //  - Desktop: Projection.close → IPC windows:close → windowFactory.
            //  - Web/PWA: broadcast que a própria janela escuta e se fecha
            //    (window.open com noopener não devolve referência para fechar).
            Projection.close(id);
            Broadcast.send(BROADCAST_TYPE.MODULE_PROJECTION_CLOSE, { module: id });
          }
          /* Nada de projeção no telão: o overlay vinculado não tem a quem pertencer. */
          void desativarOverlayVinculado();
        };

        // Com um módulo de operação ao vivo aberto (manifesto: `shell.immediateEscape`)
        // o Esc é a saída de emergência: tira da
        // tela na hora, sem diálogo — um erro no telão não pode esperar o
        // operador achar o "Sim". E as janelas ficam: fechá-las é o "Parar
        // apresentação". Fora dele, vale a confirmação de sempre.
        const immediate = anyOpenModuleWants("immediateEscape");
        const stop = (confirmKey, action) => {
          if (immediate) action();
          // Encerrar o telão é a resposta esperada: o Sim já vem marcado.
          else
            $alert.yesno(
              { text: confirmKey, default_button: "yes" },
              (btn) => btn === "yes" && action()
            );
        };
        Broadcast.send(BROADCAST_TYPE.RETURN_OVERRIDE, { active: false });

        /*
         * URL projetada: só um item no telão, então é ela que o ESC encerra,
         * e com a mesma confirmação que a projeção de slides tem.
         */
        if (ProjectionWindows.isSiteProjectionActive()) {
          stop(
            "modules.media.alerts.close_projection",
            () => void ProjectionWindows.closeSiteWindow()
          );
          return;
        }

        // Projeção de anúncios
        const fp = useFileProjection();
        const lastFile = Broadcast.getLastPayload(BROADCAST_TYPE.FILE_PROJECTION);
        if (fp.isProjecting.value && fp.currentType.value === "announcements") {
          fp.stopProjection();
          Projection.close("announcements");
          /*
           * Anúncios não passam pelo `Media.close`, então não emitem
           * `MEDIA_CLOSE` — o overlay vinculado precisa ser recolhido aqui.
           */
          void desativarOverlayVinculado();
        }
        // Projeção de arquivos de imagem e vídeo. O "clear" também fica no
        // cache — não é arquivo no ar.
        else if (lastFile && lastFile.action !== "clear") {
          stop("modules.media.alerts.close_projection", () => {
            Broadcast.send(BROADCAST_TYPE.FILE_PROJECTION, { action: "clear" });
            Media.close(true, false, immediate);
            closeEverythingElse();
          });
        } else if (_mediaIsActive()) {
          stop("modules.media.alerts.close", () => {
            Media.close(true, false, immediate);
            closeEverythingElse();
          });
        } else {
          closeEverythingElse();
        }
      },
      {
        context: "global",
        // Escape é uma saída global: precisa valer também com o foco num
        // campo de busca (ex.: módulo Músicas), onde o Hotkeys ignora os
        // demais atalhos. Com texto no campo, o primeiro Esc só limpa o campo:
        // quem limpa a busca não pode apagar o telão junto.
        allowInForm: () => !document.activeElement?.value,
        description: "hotkeys.esc",
        group: "general",
      }
    );

    // Ctrl+W: fecha módulo ativo (o browser pode fechar a aba — preventDefault tenta evitar)
    Hotkeys.register(
      HOTKEY.CLOSE_MODULE,
      (e) => {
        // Segurar a tecla não pode ir fechando abas até derrubar a janela.
        if (e?.repeat) return;
        // Sem aba e nada no ar, a janela: o mesmo que o botão de fechar (com
        // projeção aberta, ela só sai da frente).
        void (async () => {
          if (!(await Modules.requestCloseActiveTab())) void Platform.api?.window?.close?.();
        })();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_w",
        group: "general",
        // O cursor quase sempre está na busca: fora dela a tecla seguiria para o
        // menu nativo, que fecha a janela de uma vez.
        allowInForm: true,
      }
    );

    // ⇧⌘F2 / Ctrl+Shift+F2: limpa o cache do banco (o mesmo botão de Atualizações)
    Hotkeys.register(
      HOTKEY.CLEAR_CACHE,
      () => {
        void clearDatabaseCache();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_shift_f2",
        group: "system",
      }
    );

    // Ctrl+Alt+D: alterna o modo desenvolvedor
    Hotkeys.register(
      HOTKEY.DEV_MODE,
      () => {
        Dev.toggle();
      },
      {
        context: "global",
        description: "hotkeys.ctrl_alt_d",
        group: "system",
      }
    );

    // ⌘O / Ctrl+O: ativar/desativar overlay
    Hotkeys.register(
      HOTKEY.OVERLAY,
      () => {
        Broadcast.send(BROADCAST_TYPE.MODULE_RIBBON_ACTION, {
          module: ModuleEnum.OVERLAY,
          action: "toggle",
        });
      },
      {
        context: "global",
        description: "hotkeys.ctrl_o",
        group: "general",
      }
    );

    // ⌘P / Ctrl+P: iniciar/parar projeção de fundo
    Hotkeys.register(
      HOTKEY.BACKGROUND_PROJECTION,
      () => {
        Broadcast.send(BROADCAST_TYPE.MODULE_RIBBON_ACTION, {
          module: ModuleEnum.BACKGROUND_PROJECTION,
          action: "play",
        });
      },
      {
        context: "global",
        description: "hotkeys.ctrl_p",
        group: "general",
      }
    );

    // Ctrl+Tab / Ctrl+Shift+Tab: próxima / anterior aba, na ordem da barra. Vale no
    // campo de texto: a aba que chega põe o cursor na busca, e o Ctrl+Tab seguinte
    // não pode parar ali.
    Hotkeys.register(HOTKEY.NEXT_MODULE, () => Modules.cycleTab(1), {
      context: "global",
      description: "hotkeys.ctrl_tab",
      group: "general",
      allowInForm: true,
    });
    Hotkeys.register(HOTKEY.PREV_MODULE, () => Modules.cycleTab(-1), {
      context: "global",
      description: "hotkeys.shift_ctrl_tab",
      group: "general",
      allowInForm: true,
    });

    // --- Navegação de slides (contexto: media ativa) ---

    const _ifMedia =
      (fn, opts = {}) =>
      (e) => {
        /*
         * `arquivo: true` estende o gate às teclas de PÁGINA: o telão pode estar
         * mostrando um PDF projetado fora da playlist (aba Canva), e esse caso
         * não liga `modules.media.show` — sem a extensão as setas morriam em
         * silêncio enquanto a música não estivesse aberta.
         *
         * Tecla de verdade fora do player é da tela: rola a lista, anda na
         * Bíblia. Ver PlayerKeyboard. `qualquerFoco` é para a tecla Pause, que
         * ninguém aperta por engano.
         */
        if (!opts.qualquerFoco && !PlayerKeyboard.hasKeys(e)) return;
        if (_mediaIsActive() || (opts.arquivo === true && _fileProjectionIsActive())) {
          // preventDefault bloqueia ação default do browser (back/forward, scroll).
          // stopImmediatePropagation impede que a trava de foco do diálogo veja
          // o evento e mova o foco em vez de navegar slides: com a janela do
          // media aberta, as setas mexiam o foco da lista em vez de trocar de
          // slide.
          if (e && typeof e.preventDefault === "function") e.preventDefault();
          if (e && typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
          fn();
        }
      };

    Hotkeys.register(
      HOTKEY.PREV_SLIDE,
      _ifMedia(() => Media.prevSlide(), { arquivo: true }),
      {
        context: "media",
        description: "hotkeys.ctrl_up",
        group: "navigation",
        preventDefault: false,
      }
    );
    Hotkeys.register(
      HOTKEY.NEXT_SLIDE,
      _ifMedia(() => Media.nextSlide(), { arquivo: true }),
      {
        context: "media",
        description: "hotkeys.ctrl_down",
        group: "navigation",
        preventDefault: false,
      }
    );
    Hotkeys.register(
      HOTKEY.PREV_SLIDE_PAGE,
      _ifMedia(() => Media.prevSlide(), { arquivo: true }),
      {
        context: "media",
        description: "hotkeys.ctrl_pageup",
        group: "navigation",
        preventDefault: false,
      }
    );
    Hotkeys.register(
      HOTKEY.NEXT_SLIDE_PAGE,
      _ifMedia(() => Media.nextSlide(), { arquivo: true }),
      {
        context: "media",
        description: "hotkeys.ctrl_pagedown",
        group: "navigation",
        preventDefault: false,
      }
    );
    Hotkeys.register(
      "Home",
      _ifMedia(() => Media.firstSlide()),
      {
        context: "media",
        description: "hotkeys.home",
        group: "navigation",
        preventDefault: false,
      }
    );
    Hotkeys.register(
      "End",
      _ifMedia(() => Media.lastSlide()),
      {
        context: "media",
        description: "hotkeys.end",
        group: "navigation",
        preventDefault: false,
      }
    );

    // Setas puras ← / → / ↑ / ↓ navegam slides quando o player tem o teclado.
    // PageUp/PageDown também navegam slides puros.
    /* Arrows + PageUp/PageDown: valem também com um arquivo no telão. */
    const _prevSlide = _ifMedia(() => Media.prevSlide(), { arquivo: true });
    const _nextSlide = _ifMedia(() => Media.nextSlide(), { arquivo: true });
    // preventDefault: false em toda tecla que passa por _ifMedia — Hotkeys.js só
    // executa o handler (não chama preventDefault automático). _ifMedia decide:
    // se media está ativa, chama preventDefault + stopImmediatePropagation;
    // senão, libera o evento para o browser/inputs (PageUp rola a lista,
    // Ctrl+← pula palavra no campo).
    // No campo de texto as setas são do cursor; só o controle remoto, que manda
    // evento sintético, passa o slide com o cursor num campo do desktop.
    const _remoteInForm = (e) => !e.isTrusted;
    Hotkeys.register("ArrowLeft", _prevSlide, {
      context: "media",
      description: "hotkeys.prev_slide",
      group: "navigation",
      preventDefault: false,
      allowInForm: _remoteInForm,
    });
    Hotkeys.register("ArrowRight", _nextSlide, {
      context: "media",
      description: "hotkeys.next_slide",
      group: "navigation",
      preventDefault: false,
      allowInForm: _remoteInForm,
    });
    Hotkeys.register("ArrowUp", _prevSlide, {
      context: "media",
      description: "hotkeys.prev_slide",
      group: "navigation",
      preventDefault: false,
      allowInForm: _remoteInForm,
    });
    Hotkeys.register("ArrowDown", _nextSlide, {
      context: "media",
      description: "hotkeys.next_slide",
      group: "navigation",
      preventDefault: false,
      allowInForm: _remoteInForm,
    });
    Hotkeys.register("PageUp", _prevSlide, {
      context: "media",
      description: "hotkeys.prev_slide",
      group: "navigation",
      preventDefault: false,
    });
    Hotkeys.register("PageDown", _nextSlide, {
      context: "media",
      description: "hotkeys.next_slide",
      group: "navigation",
      preventDefault: false,
    });

    // ⌘← / ⌘→ (Ctrl fora do Mac): música anterior / próxima
    // Media.js não tem next()/prev() para álbum — emite broadcast para o módulo ouvir.
    // No campo de texto são do cursor (início/fim da linha no Mac, palavra fora dele);
    // só o controle remoto troca a música dali.
    Hotkeys.register(
      HOTKEY.PREV_MUSIC,
      _ifMedia(() => {
        Broadcast.send(BROADCAST_TYPE.MEDIA_PREV_MUSIC, {});
      }),
      {
        context: "media",
        description: "hotkeys.ctrl_left",
        group: "navigation",
        preventDefault: false,
        allowInForm: _remoteInForm,
      }
    );
    Hotkeys.register(
      HOTKEY.NEXT_MUSIC,
      _ifMedia(() => {
        Broadcast.send(BROADCAST_TYPE.MEDIA_NEXT_MUSIC, {});
      }),
      {
        context: "media",
        description: "hotkeys.ctrl_right",
        group: "navigation",
        preventDefault: false,
        allowInForm: _remoteInForm,
      }
    );

    // Space / Pause: toggle play/pause (só quando media ativa)
    const _playPause = () => {
      const isPaused = AppData.get("modules.media.config.is_paused", true);
      // Apenas faz sentido quando há áudio carregado
      const hasAudio = AppData.get("modules.media.config.audio", "") !== "";
      if (!hasAudio) return;
      if (isPaused) Media.play();
      else Media.pause();
    };
    Hotkeys.register("Space", _ifMedia(_playPause), {
      context: "media",
      description: "hotkeys.space",
      group: "media",
      preventDefault: false,
    });
    Hotkeys.register("Pause", _ifMedia(_playPause, { qualquerFoco: true }), {
      context: "media",
      preventDefault: false,
      allowInForm: true,
      description: "hotkeys.pause",
      group: "media",
    });
    // As mesmas teclas com o foco na projeção ou no retorno. Sem áudio ("Sem
    // áudio"), o espaço lá continua passando o slide, como sempre passou.
    Broadcast.listen((msg) => {
      if (msg?.type !== BROADCAST_TYPE.MEDIA_PLAY_PAUSE || !_mediaIsActive()) return;
      if (AppData.get("modules.media.config.audio", "") !== "") _playPause();
      else if (msg.payload?.key === "space") Media.nextSlide();
    });

    // --- Liturgia ---

    // ⌘N / Ctrl+N: novo item (liturgia ativa) — o mesmo pedido do "Adicionar Item" da ribbon
    Hotkeys.register(
      HOTKEY.LITURGY_NEW_ITEM,
      () => {
        if (AppData.get("active_module") !== ModuleEnum.LITURGY) return;
        Broadcast.send(BROADCAST_TYPE.LITURGY_RIBBON_ACTION, { action: "add" });
      },
      {
        context: "global",
        description: "hotkeys.ctrl_n",
        group: "liturgy",
      }
    );

    // ⇧⌘N / Ctrl+Shift+N: nova anotação na liturgia
    Hotkeys.register(
      HOTKEY.LITURGY_NEW_ANNOTATION,
      () => {
        Modules.open("liturgy");
        Broadcast.send(BROADCAST_TYPE.LITURGY_NEW_ANNOTATION, {});
      },
      {
        context: "global",
        description: "hotkeys.ctrl_shift_n",
        group: "liturgy",
      }
    );
  });
});

// test husky hook
