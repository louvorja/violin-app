import type { LiturgyItem } from "@/types/Liturgy";
import $liturgy from "@/helpers/Liturgy";
import $media from "@/composables/useMedia";
import { heicToJpeg } from "@/helpers/ImageConvert";
import { KEYS } from "@/constants/UserDataKeys";
import $alert, { escapeHtml } from "@/helpers/Alert";
import $path from "@/helpers/Path";
import $broadcast from "@/helpers/Broadcast";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { useFileProjection } from "@/composables/useFileProjection";
import { openAnnouncementsWindow, openSiteWindow } from "@/helpers/ProjectionWindows";
import {
  activateBackgroundProjection,
  type BackgroundProjectionRecord,
} from "@/helpers/BackgroundProjectionPlayback";
import { beginAnnouncementIntent } from "@/presentation/AnnouncementsPresentationState";
import { loadAnnouncements } from "@/modules/announcements/storage";
import $appdata from "@/helpers/AppData";
import $userdata from "@/helpers/UserData";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import Platform from "@/helpers/Platform";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import { useBackgroundSound } from "@/composables/useBackgroundSound";
import {
  readAllSlots as readAllOverlaySlots,
  writeSlot as writeOverlaySlot,
} from "@/helpers/Overlay";

import { getSong as getCustomSong } from "@/helpers/CustomSongs";
import { playCustomSong } from "@/helpers/CustomMusicCatalog";
import { LITURGY_VERSION_ACTION } from "@/config/MusicAction";
import { openSlja, SLJA_EXT } from "@/helpers/SljaPlayer";
import { AUDIO_EXT, IMAGE_EXT, VIDEO_EXT } from "@constants/FileTypes";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import { localFileStatus, type LocalFileStatus } from "@/helpers/LocalFileStatus";
import { isManagedLibraryPath, libraryFileInfo } from "@/helpers/LibraryFiles";
import { mediaSourceDetails } from "@/helpers/MediaDiagnostics";
import Telemetry from "@/helpers/Telemetry";
import { chaveLiturgia } from "../i18n";
import {
  resolveLiturgyFile,
  releaseLiturgyFileUrl,
  retainLiturgyFileUrl,
} from "@/helpers/LiturgyFiles";
import { canLinkOverlay, youtubeVideoId } from "../overlayLink";
import { ativarOverlayVinculado, prepararExecucao } from "../linkedOverlay";
import { isYoutube } from "../item";
import { projectBiblePassage } from "@/helpers/BibleProjection";
import { requestModuleLaunch } from "@/helpers/ModuleLaunch";
import $modules from "@/helpers/Modules";
import { utilitySpec } from "../utility";
import { afterLiturgicalAudio } from "@/helpers/LiturgicalAudios";
import {
  executeWithAdapter,
  type ItemExecutionAdapter,
  type ItemExecutionRequest,
  type ItemExecutionResult,
} from "../itemExecution";

interface MediaLibraryRecord {
  path?: string;
  type?: string;
  data?: ArrayBuffer | ArrayBufferView | Blob;
  mime?: string;
}

/**
 * URL viva para os bytes de um registro da Biblioteca de Mídia, uma por
 * registro durante a sessão (sem criar outra a cada clique no item).
 */
const liveMediaUrls = new Map<string, string>();
function liveUrlFor(id: string, rec: MediaLibraryRecord): string {
  const cached = liveMediaUrls.get(id);
  if (cached) return cached;
  const data = rec.data;
  if (!data) return "";
  const size =
    typeof Blob !== "undefined" && data instanceof Blob
      ? data.size
      : (data as ArrayBuffer | ArrayBufferView).byteLength;
  if (!size) return "";
  const blob =
    typeof Blob !== "undefined" && data instanceof Blob
      ? data
      : new Blob([data as BlobPart], { type: rec.mime || "" });
  const url = URL.createObjectURL(blob);
  liveMediaUrls.set(id, url);
  return url;
}

// A shell e o módulo podem pedir arquivos ao mesmo tempo. Uma leitura/abertura
// antiga que termina depois não assume a URL da solicitação mais recente.
let fileOpenIntent = 0;

/**
 * Executar um item da liturgia — tocar a música, projetar o arquivo, abrir o
 * site, ligar o overlay.
 *
 * Mora aqui, e não dentro de `useLiturgyItems`, porque tem mais de um
 * consumidor: a tela do módulo e o painel de liturgia da shell. Enquanto essa
 * lógica era privada do módulo, o painel sabia executar só música e site — todo
 * o resto abria a tela de liturgia e devolvia o problema para o operador, no
 * meio do culto. Duplicar não era opção: são dez tipos de item, cada um com sua
 * janela de projeção, seu cache no IDB e seu jeito de morrer.
 */
export function useLiturgyExecution() {
  function reportExecutionError(
    error: unknown,
    operation: string,
    properties: Record<string, unknown> = {}
  ): void {
    Telemetry.captureException(error, { source: `liturgy.execution.${operation}`, ...properties });
    Telemetry.track("liturgy_execution_failed", { operation, ...properties });
  }

  function reportMissingResource(operation: string, resource: string): void {
    Telemetry.track("liturgy_resource_missing", { operation, resource });
  }

  /** Instância compartilhada com o módulo Som de Fundo (mesmo player). */
  const $bgSound = useBackgroundSound();

  /* ============== Item execution ============== */

  /**
   * Despacho por tipo, sem o ciclo de vida do overlay (preparar/ativar) — este
   * fica na ordem única de `executeWithAdapter`.
   */
  async function dispatchItem(
    item: LiturgyItem,
    request: ItemExecutionRequest
  ): Promise<ItemExecutionResult> {
    switch (item.tipo) {
      case LiturgyItemTypeEnum.MUSICA:
        return playMusicContent(item, request.musicMode ?? item.subtipo ?? "sung");
      case LiturgyItemTypeEnum.SITE:
        await executeSite(item);
        return "projected";
      case LiturgyItemTypeEnum.ARQUIVO:
        return (await openFile(item)) ? "projected" : "skipped";
      case LiturgyItemTypeEnum.ITENS_AGENDADOS: {
        const activeDate = $liturgy.getActiveDate();
        const sched = $liturgy.findScheduledForToday(item.ref_id || item.id, activeDate);
        const arquivo = sched ? String((sched as Record<string, unknown>).arquivo || "") : "";
        if (!arquivo) {
          reportMissingResource("execute_scheduled_item", "scheduled_file");
          $alert.error({ text: chaveLiturgia("dialog.scheduled_not_found") });
          return "failed";
        }
        const projected = await openFile({
          ...item,
          tipo: LiturgyItemTypeEnum.ARQUIVO,
          dir: arquivo,
          /* `ref_id` aqui é a CATEGORIA da agenda. Sem limpar, `openFile`
           * o trataria como arquivo da biblioteca da liturgia e diria
           * "arquivo não encontrado" antes de tocar o vídeo. */
          ref_id: "",
        });
        return projected ? "projected" : "skipped";
      }
      case LiturgyItemTypeEnum.VIDEO_ONLINE:
        return (await executeOnlineVideo(item)) ? "projected" : "failed";
      case LiturgyItemTypeEnum.MEDIA_LIBRARY:
        return (await executeMediaLibraryItem(item)) ? "projected" : "skipped";
      case LiturgyItemTypeEnum.BG_PROJECTION:
        return (await executeBackgroundProjectionItem(item)) ? "projected" : "failed";
      case LiturgyItemTypeEnum.BG_SOUND:
        await executeBgSoundItem(item);
        return "skipped";
      case LiturgyItemTypeEnum.ANUNCIOS:
        return (await executeAnnouncements(item, request.startAt ?? 0)) ? "projected" : "failed";
      case LiturgyItemTypeEnum.ANOTACAO:
        $alert.show({
          title: escapeHtml(item.item || ""),
          text: escapeHtml(item.subitem || "").replace(/\r?\n/g, "<br>"),
          translate: false,
        });
        return "skipped";
      case LiturgyItemTypeEnum.OVERLAY:
        await toggleOverlay(item);
        return "skipped";
      case LiturgyItemTypeEnum.BIBLIA:
        if (item.bible) {
          await projectBiblePassage(item.bible);
          return "projected";
        }
        reportMissingResource("execute_bible", "bible_passage");
        $alert.error({ text: chaveLiturgia("dialog.choose_verse") });
        return "failed";
      case LiturgyItemTypeEnum.UTILITY:
        executeUtility(item);
        return "skipped";
      default:
        return "skipped";
    }
  }

  function executeItem(
    item: LiturgyItem,
    options: ItemExecutionRequest & { adapter?: ItemExecutionAdapter } = {}
  ): Promise<ItemExecutionResult> {
    const { adapter, ...request } = options;
    return executeWithAdapter(
      item,
      request,
      {
        dispatch: dispatchItem,
        onError: (error, failed) =>
          reportExecutionError(error, "execute_item", { type: failed.tipo }),
      },
      adapter
    );
  }

  /**
   * Utilitário: pede ao módulo que se configure (e inicie, se marcado) e o
   * abre. O pedido vai antes do `open` porque o módulo consome a fila ao montar.
   */
  function executeUtility(item: LiturgyItem): void {
    const spec = utilitySpec(item.util_module);
    if (!spec) {
      reportMissingResource("execute_utility", "utility_module");
      $alert.error({ text: chaveLiturgia("utility.module_missing") });
      return;
    }
    requestModuleLaunch({
      module: spec.id,
      config: item.util_config || {},
      autoStart: !!item.util_autostart && spec.canAutoStart,
    });
    $modules.open(spec.id);
  }

  /**
   * Toca a música no formato pedido, sem mexer no overlay nem na preparação
   * do palco (isso pertence à ordem única de execução).
   */
  async function playMusicContent(item: LiturgyItem, mode = "sung"): Promise<ItemExecutionResult> {
    if (item.escolha || !item.id_music) {
      reportMissingResource("play_music", "music_selection");
      $alert.info({ text: chaveLiturgia("dialog.music_choose_first") });
      return "failed";
    }

    // Música personalizada (custom_collections): cantado, playback, sem áudio ou só o arquivo
    if (item.ref_id && item.id_music < 0) {
      try {
        const song = await getCustomSong(item.ref_id);
        if (song) {
          const projected = await playCustomSong(
            song,
            LITURGY_VERSION_ACTION[mode] ?? MusicActionEnum.AUDIO
          );
          return projected ? "projected" : "skipped";
        }
      } catch (error) {
        reportExecutionError(error, "play_custom_music", { ref_id: item.ref_id });
      }
      $alert.info({ text: chaveLiturgia("dialog.music_choose_first") });
      return "failed";
    }

    if (mode === "audio" || mode === "audio_pb") {
      try {
        $media.stop();
        await $media.openAudio({
          id_music: item.id_music,
          mode: (mode === "audio_pb" ? "instrumental" : "audio") as MusicActionEnum,
        });
        return "skipped";
      } catch (error) {
        reportExecutionError(error, "play_music_audio", { mode });
        return "failed";
      }
    }

    const map: Record<string, { id_music: number; mode: MusicActionEnum }> = {
      sung: { id_music: item.id_music, mode: MusicActionEnum.AUDIO },
      pb: { id_music: item.id_music, mode: MusicActionEnum.INSTRUMENTAL },
      lyric: { id_music: item.id_music, mode: MusicActionEnum.NO_AUDIO },
      no_audio: { id_music: item.id_music, mode: MusicActionEnum.NO_AUDIO },
    };
    try {
      const projected = await $media.open(map[mode] || map.sung);
      return projected ? "projected" : "skipped";
    } catch (error) {
      reportExecutionError(error, "play_music", { mode });
      return "failed";
    }
  }

  async function playMusic(item: LiturgyItem, mode = "sung"): Promise<boolean> {
    if (item.escolha || !item.id_music) {
      reportMissingResource("play_music", "music_selection");
      $alert.info({ text: chaveLiturgia("dialog.music_choose_first") });
      return false;
    }

    /*
     * Prepara com o modo EFETIVO: o card deixa o operador escolher a versão
     * sem gravar no item, e uma faixa só de áudio não assume o telão.
     */
    await prepararExecucao(item, mode);
    const result = await playMusicContent(item, mode);
    if (result === "projected" && canLinkOverlay({ ...item, subtipo: mode })) {
      await ativarOverlayVinculado(item);
    }
    return result === "projected";
  }

  function openLyric(musica: number): void {
    if (!musica || Number.isNaN(musica) || musica === -1) {
      reportMissingResource("open_lyric", "music_selection");
      $alert.info({ text: chaveLiturgia("dialog.music_choose_first") });
      return;
    }

    $media.openLyric({ id_music: musica }).catch((err: unknown) => {
      reportExecutionError(err, "open_lyric", { has_music_id: true });
      console.warn("[useLiturgyItems] openLyric falhou:", err);
    });
  }

  /**
   * Projeta a URL em janela de projeção do app.
   *
   * Não é `window.open`: o site saía da tela do operador para o navegador do
   * sistema e o telão ficava sem nada. Aqui a URL ocupa a janela de projeção,
   * com o monitor preferido e as mesmas preferências de arquivo.
   */
  async function openUrl(url: string): Promise<void> {
    if (!url) return;
    const valid = $liturgy.validateUrl(url);
    /*
     * A opção "Link no navegador" (YOUTUBE_ACTION) promete o navegador: sem
     * este desvio o operador escolheria "link" e levaria janela de projeção.
     */
    if (
      isYoutube(valid) &&
      $userdata.get<string>(KEYS.OPTIONS.YOUTUBE_ACTION, "video") === "link"
    ) {
      window.open(valid, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      /*
       * Exclusão mútua: só um item no telão.
       *
       * `close(true)` faz o trabalho síncrono — para o áudio e zera o estado —
       * mas só ENFILEIRA o fechamento das janelas, na fila interna de
       * `_stageWindowTransition`. A espera tem que ser da MESMA fila: chamar
       * `closeProjectionWindows` diretamente cria uma espera paralela, e a ação
       * enfileirada sobrevive para rodar depois da URL já ter aberto — aí ela
       * fecha a janela que acabou de entrar e as teclas voltam a não sair.
       */
      await $media.close(true);
      await $media.closeProjectionStage();
      await openSiteWindow(valid, "liturgy");
    } catch (error) {
      reportExecutionError(error, "open_site", { has_url: true });
      console.warn("[useLiturgyItems] openSiteWindow falhou:", error);
    }
  }

  /**
   * Abre o arquivo no reprodutor associado do sistema quando o operador
   * ativou essa preferência. O caminho original é necessário no Windows;
   * URLs `louvorja://` e `blob:` só existem dentro do app e seguem no player
   * embutido como fallback.
   */
  async function openWithSystemPlayer(dir: string, kind: string): Promise<boolean> {
    if (!Platform.isDesktop || !dir || /^(blob|data):/i.test(dir)) return false;
    // Caminho relativo do acervo: o SO não sabe resolvê-lo; o player interno sabe.
    if (!/^([A-Za-z]:[\\/]|\\\\|\/)/.test(dir) && !/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(dir))
      return false;
    const api = Platform.api as LouvorjaApi | null;
    if (!api?.shell?.openPath) return false;
    try {
      Telemetry.track("liturgy_media_external_open_requested", {
        kind,
        extension: dir.split(".").pop()?.toLowerCase() || "",
      });
      const result = await api.shell.openPath(dir);
      if (result?.ok) {
        Telemetry.track("liturgy_media_external_opened", {
          kind,
          path: result.path || "",
        });
        return true;
      }
      Telemetry.track("liturgy_media_external_open_failed", {
        kind,
        reason: result?.error || "unknown",
      });
      console.warn("[Liturgy] programa externo não abriu o arquivo:", result?.error || dir);
    } catch (error) {
      reportExecutionError(error, "open_external_media", { kind });
    }
    return false;
  }

  function extractYoutubeId(url: string): string | null {
    return youtubeVideoId(url);
  }

  function buildEmbedUrl(url: string): string | null {
    const id = extractYoutubeId(url);
    if (!id) return null;
    return `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&controls=0`;
  }

  async function executeSite(item: LiturgyItem): Promise<void> {
    const url = item.url || "";
    if (!url) return;

    if (isYoutube(url) && $userdata.get(KEYS.OPTIONS.YOUTUBE_ACTION, "video") === "video") {
      const embedUrl = buildEmbedUrl(url);
      if (embedUrl) {
        await $media.openYouTube(embedUrl, item.item || "");
        return;
      }
    }

    await openUrl(url);
  }

  async function executeOnlineVideo(item: LiturgyItem): Promise<boolean> {
    const url = item.url || "";
    if (!url) return false;

    const embedUrl = buildEmbedUrl(url);
    if (!embedUrl) {
      $alert.error({ text: "modules.custom_online_videos.invalid_url" });
      return false;
    }
    // O subitem guarda o título do vídeo (YouTube); o item é o nome do item
    // litúrgico. A tarefa de download em segundo plano precisa do primeiro.
    const videoName = String(item.subitem || "")
      .replace(/^URL:\s*/i, "")
      .trim();
    return $media.openYouTube(embedUrl, videoName || item.item || url);
  }

  /**
   * Item da Biblioteca de Mídia: re-resolve o registro por ref_id (o path
   * pode ser blob e morrer entre sessões) e reaproveita a execução de
   * ARQUIVO (imagem/vídeo/pdf → projeção; pdf paginado).
   */
  async function executeMediaLibraryItem(item: LiturgyItem): Promise<boolean> {
    try {
      let target = item.dir;
      let typeHint = item.subtipo || undefined;
      if (item.ref_id) {
        const rec = await $idb.get<MediaLibraryRecord>(DB_TABLE.MEDIA_LIBRARY, item.ref_id);
        if (rec?.path) target = rec.path;
        if (rec?.type) typeHint = rec.type;
        // Registro com os bytes guardados (web, HEIC, importado de um pacote): o
        // `blob:` salvo morreu com a sessão em que foi criado. O telão relê pela
        // `libRef`, mas o player daqui (áudio e o som do vídeo) usa esta URL — sem
        // recriar, dava "Não foi possível tocar este áudio".
        if (target.startsWith("blob:") && rec) target = liveUrlFor(item.ref_id, rec) || target;
      }
      if (!target) {
        reportMissingResource("execute_media_library", "media_library_item");
        $alert.error({ text: chaveLiturgia("alerts.media_not_found") });
        return false;
      }
      // Blob URLs só valem no documento de origem — a projeção re-resolve
      // via IDB usando a referência da biblioteca.
      const extraPayload =
        target.startsWith("blob:") && item.ref_id
          ? { libRef: { table: DB_TABLE.MEDIA_LIBRARY, id: item.ref_id } }
          : undefined;
      const opened = await openFile({ ...item, dir: target }, typeHint, extraPayload);
      if (typeHint === "audio") afterLiturgicalAudio(item.ref_id);
      return opened;
    } catch (error) {
      reportExecutionError(error, "execute_media_library", { has_ref_id: !!item.ref_id });
      return false;
    }
  }

  /**
   * Anúncios: envia os slides selecionados (na ordem) para a projeção.
   * `startIndex`: começa por um deles (o modo apresentação manda o anúncio clicado).
   */
  async function executeAnnouncements(item: LiturgyItem, startIndex = 0): Promise<boolean> {
    const announcementToken = beginAnnouncementIntent();
    try {
      const all = await loadAnnouncements<{
        id: string;
        nome: string;
        ordem: number;
        texto?: string;
        imageData?: Blob;
        imageMime?: string;
        videoData?: Blob;
        videoMime?: string;
        style?: Record<string, unknown>;
      }>();

      const ids = item.children?.map((child) => child.ref).filter((ref): ref is string => !!ref);
      let selected = all;
      if (Array.isArray(ids)) {
        // A ordem da seleção é a ordem de projeção; ids repetidos/inexistentes não duplicam slide.
        const byId = new Map(all.map((a) => [String(a.id), a]));
        const seen = new Set<string>();
        selected = [];
        for (const raw of ids) {
          const id = String(raw);
          if (seen.has(id)) continue;
          seen.add(id);
          const found = byId.get(id);
          if (found) selected.push(found);
        }
      }
      if (!selected.length) {
        reportMissingResource("execute_announcements", "announcement");
        $alert.error({ text: chaveLiturgia("alerts.media_not_found") });
        return false;
      }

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
        index: Math.min(Math.max(0, startIndex), selected.length - 1),
      };
      $broadcast.send(BROADCAST_TYPE.ANNOUNCEMENTS_INTENT, payload);
      if (
        $broadcast.getLastPayload(BROADCAST_TYPE.ANNOUNCEMENTS_STATE)?.announcement_session !==
        announcementToken.announcement_session
      )
        return false;
      $appdata.set(KEYS.MODULES.MEDIA.IS_PLAYING, true);
      // Ativa a barra de controles global.
      const fp = useFileProjection();
      fp.start(
        "announcements",
        selected[payload.index]?.nome || "",
        selected.length,
        payload.index
      );
      const opened = await openAnnouncementsWindow();
      return (
        opened &&
        $broadcast.getLastPayload(BROADCAST_TYPE.ANNOUNCEMENTS_STATE)?.announcement_session ===
          announcementToken.announcement_session
      );
    } catch (error) {
      reportExecutionError(error, "execute_announcements");
      return false;
    }
  }

  /* ============== Overlay ============== */
  async function toggleOverlay(item: LiturgyItem): Promise<void> {
    if (!item.overlay_id) return;
    try {
      const slots = await readAllOverlaySlots();
      const slot = slots.find((s) => s.id === item.overlay_id);
      if (!slot) {
        reportMissingResource("toggle_overlay", "overlay_slot");
        return;
      }

      slot.enabled = item.overlay_action === "activate";
      await writeOverlaySlot(slot);

      if (slot.enabled) $userdata.set(KEYS.MODULES.OVERLAY.ENABLED, true);

      $broadcast.send(BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED, {
        slot,
      });
    } catch (error) {
      reportExecutionError(error, "toggle_overlay");
    }
  }

  let lastLiturgicalSoundUrl: string | null = null;

  /** Converte o registro em uma URL tocável na janela atual. */
  function resolvePlayableSoundUrl(rec: {
    path: string;
    data?: Blob | ArrayBuffer;
    mime?: string;
  }): string {
    const p = rec.path || "";
    // Blob morto de sessão anterior + bytes no IDB → recria localmente.
    if (rec.data && rec.mime && (!p || p.startsWith("blob:") || !/^(https?|louvorja):/i.test(p))) {
      if (lastLiturgicalSoundUrl) URL.revokeObjectURL(lastLiturgicalSoundUrl);
      lastLiturgicalSoundUrl = URL.createObjectURL(new Blob([rec.data], { type: rec.mime }));
      return lastLiturgicalSoundUrl;
    }
    // URLs completas passam direto.
    if (/^(https?|blob|data|louvorja):/i.test(p)) return p;
    // Caminho do acervo (relativo) ou absoluto → protocolo do Path.
    return $path.media(p);
  }

  /**
   * Projeção de Fundo: troca a mídia na janela do módulo, abrindo-a se ainda
   * não estiver ativa. Ao contrário de som de fundo, é uma projeção visual —
   * por isso confirma sucesso para permitir o overlay vinculado.
   */
  async function executeBackgroundProjectionItem(item: LiturgyItem): Promise<boolean> {
    if (!item.ref_id) {
      reportMissingResource("execute_background_projection", "background_projection");
      $alert.error({ text: chaveLiturgia("alerts.media_not_found") });
      return false;
    }
    try {
      const rec = await $idb.get<BackgroundProjectionRecord>(
        DB_TABLE.BACKGROUND_PROJECTION_LIBRARY,
        item.ref_id
      );
      if (!rec) {
        reportMissingResource("execute_background_projection", "background_projection");
        $alert.error({ text: chaveLiturgia("alerts.media_not_found") });
        return false;
      }
      return await activateBackgroundProjection(rec);
    } catch (error) {
      reportExecutionError(error, "execute_background_projection", { has_ref_id: true });
      return false;
    }
  }

  /** Som de fundo: reproduz no PLAYER do módulo Som de Fundo (fade/volume). */
  async function executeBgSoundItem(item: LiturgyItem): Promise<void> {
    if (!item.ref_id) {
      reportMissingResource("execute_background_sound", "background_sound");
      $alert.error({ text: chaveLiturgia("alerts.media_not_found") });
      return;
    }
    // Mesmo arquivo tocando? Alterna stop/play.
    if ($bgSound.currentFile.value?.id === item.ref_id) {
      $bgSound.togglePlay();
      return;
    }
    try {
      const rec = await $idb.get<{
        id: string;
        name: string;
        fileName?: string;
        path: string;
        data?: ArrayBuffer;
        mime?: string;
      }>(DB_TABLE.BACKGROUND_SOUND_LIBRARY, item.ref_id);
      if (!rec) {
        reportMissingResource("execute_background_sound", "background_sound");
        $alert.error({ text: chaveLiturgia("alerts.media_not_found") });
        return;
      }
      const displayName = rec.fileName || rec.name;
      $bgSound.playFile({
        id: rec.id,
        name: displayName,
        fileName: displayName,
        path: resolvePlayableSoundUrl(rec),
        data: rec.data,
        mime: rec.mime,
      });
    } catch (error) {
      reportExecutionError(error, "execute_background_sound", { has_ref_id: true });
    }
  }

  function _resolveFileUrl(dir: string): string {
    if (!dir) return "";
    // blob:/data: usam UM único barra após o esquema — passam direto.
    if (/^(blob|data):/i.test(dir)) return dir;
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(dir)) return dir;
    return $path.media(dir);
  }

  /**
   * O arquivo ainda pode ser lido no caminho salvo? Pedir 1 byte evita abrir a
   * projeção e deixar a tela preta/erro de áudio quando o arquivo foi movido,
   * apagado ou ficou inacessível. Só vale para caminhos locais absolutos;
   * URLs remotas/blob seguem o fluxo normal (a falha ali é de rede/formato).
   */
  async function _localFileStatus(dir: string): Promise<LocalFileStatus> {
    if (!dir) return "ok";
    if (/^(blob|data):/i.test(dir)) return "ok";
    if (isManagedLibraryPath(dir)) {
      const info = await libraryFileInfo(dir).catch(() => null);
      return info && !info.exists ? "not_found" : "ok";
    }
    if (!Platform.isDesktop) return "ok";
    const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(dir);
    if (hasProtocol && !/^louvorja:\/\/local\//i.test(dir)) return "ok";
    const isLocalPath =
      /^louvorja:\/\/local\//i.test(dir) ||
      dir.startsWith("/") ||
      /^[A-Za-z]:[\\/]/.test(dir) ||
      dir.startsWith("\\\\");
    if (!isLocalPath) return "ok";
    return localFileStatus(/^louvorja:\/\//i.test(dir) ? dir : _resolveFileUrl(dir));
  }

  /**
   * "Arquivo não encontrado" só quando ele não existe: é engano do operador e
   * fica como evento. Sem permissão ou disco que não responde é defeito do
   * ambiente — vai para o error tracking, com o motivo na tela.
   */
  function _alertUnopenableFile(status: Exclude<LocalFileStatus, "ok">, dir: string): void {
    if (status === "not_found") {
      reportMissingResource("open_file", "file");
      $alert.error({ text: dir, title: "modules.media.alerts.file_not_found" });
      return;
    }
    reportExecutionError(new Error(`Liturgy file ${status}`), "open_file_access", {
      file_status: status,
      ...mediaSourceDetails(dir),
    });
    $alert.error({ text: dir, title: `modules.media.alerts.file_${status}` });
  }

  /** Cache de objectURLs para HEIC→JPEG (evita reconverter a cada projeção). */
  const _heicProjectionCache = new Map<string, string>();

  /** Se o arquivo for HEIC/HEIF, converte para JPEG e devolve um objectURL. */
  async function _resolveRenderableUrl(dir: string): Promise<string> {
    const ext = dir.split(/[?#]/)[0].split(".").pop()?.toLowerCase() || "";
    if (ext !== "heic" && ext !== "heif") return _resolveFileUrl(dir);
    const raw = _resolveFileUrl(dir);
    const cached = _heicProjectionCache.get(dir);
    if (cached) return cached;
    try {
      const blob = await fetchWithTimeout(raw, {
        timeout: NET_TIMEOUT.MEDIA,
        source: "file",
      }).then((r) => r.blob());
      const jpeg = await heicToJpeg(blob);
      const url = URL.createObjectURL(jpeg);
      _heicProjectionCache.set(dir, url);
      return url;
    } catch (error) {
      reportExecutionError(error, "resolve_renderable_file", { extension: ext });
      return raw;
    }
  }

  async function openFile(
    item: LiturgyItem,
    typeHint?: string,
    extraPayload?: Record<string, unknown>
  ): Promise<boolean> {
    const intent = ++fileOpenIntent;
    const stageIsCurrent = $media.captureStageGuard();
    const isCurrent = () => intent === fileOpenIntent && stageIsCurrent();
    let dir = item.dir || "";
    const storedFile =
      item.tipo === LiturgyItemTypeEnum.ARQUIVO && item.ref_id
        ? await resolveLiturgyFile(item.ref_id)
        : null;
    if (!isCurrent()) {
      if (storedFile) releaseLiturgyFileUrl(storedFile.url);
      return false;
    }
    if (item.tipo === LiturgyItemTypeEnum.ARQUIVO && item.ref_id && !storedFile) {
      reportMissingResource("open_file", "file");
      $alert.error({ text: dir, title: "modules.media.alerts.file_not_found" });
      return false;
    }
    if (storedFile) {
      dir = storedFile.name;
      typeHint = storedFile.kind;
      extraPayload = {
        ...extraPayload,
        libRef: { table: DB_TABLE.LITURGY_FILES, id: item.ref_id },
      };
    } else {
      // Uma liturgia importada pode guardar o caminho do computador de origem.
      // O navegador precisa que o operador escolha os bytes pelo seletor: não
      // pode abrir esse caminho nem tratá-lo como um endereço do acervo.
      if (
        !Platform.isDesktop &&
        (/^[A-Za-z]:[\\/]/.test(dir) ||
          dir.startsWith("\\\\") ||
          /^(?:file:|louvorja:\/\/local\/)/i.test(dir))
      ) {
        reportMissingResource("open_file", "local_file_selection");
        $alert.error({ text: chaveLiturgia("alerts.file_choose_again_web") });
        return false;
      }
      const status = await _localFileStatus(dir);
      // Outro item pode ter sido pedido enquanto o disco era consultado.
      if (intent !== fileOpenIntent) return false;
      if (status !== "ok") {
        _alertUnopenableFile(status, dir);
        return false;
      }
    }
    if (intent !== fileOpenIntent) return false;
    const ext = dir.split(/[?#]/)[0].split(".").pop()?.toLowerCase() || "";
    // Tipo efetivo: extensão do caminho; sem extensão (ex.: blob URLs),
    // usa o hint informado pelo chamador (subtipo do item).
    let kind = "";
    if (IMAGE_EXT.includes(ext)) kind = "image";
    else if (VIDEO_EXT.includes(ext)) kind = "video";
    else if (AUDIO_EXT.includes(ext)) kind = "audio";
    else if (ext === "pdf") kind = "pdf";
    else if (ext === SLJA_EXT) kind = SLJA_EXT;
    else if (typeHint) kind = typeHint;

    if (
      !storedFile &&
      (kind === "audio" || kind === "video") &&
      Boolean($userdata.get(KEYS.OPTIONS.USE_SYSTEM_MEDIA_PLAYER, false))
    ) {
      const opened = await openWithSystemPlayer(dir, kind);
      // O SO pode responder minutos depois. Nem o sucesso deve fechar uma
      // apresentação nova, nem a falha deve iniciar o arquivo antigo no app.
      if (!isCurrent()) return false;
      if (opened) {
        $media.close(true);
        return false;
      }
    }

    // HEIC/HEIF: converte para JPEG antes de enviar à projeção.
    const url = storedFile?.url || (await _resolveRenderableUrl(dir));
    if (!isCurrent()) {
      if (storedFile) releaseLiturgyFileUrl(url);
      return false;
    }

    if (
      !url ||
      (!storedFile &&
        !dir.includes("/") &&
        !dir.includes("\\") &&
        !/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(dir) &&
        !dir.startsWith("/"))
    ) {
      reportMissingResource("open_file", "file");
      $alert.error({ text: url, title: "modules.media.alerts.file_not_found" });
      return false;
    }

    if (kind === "image" || kind === "pdf") {
      const fadeDur =
        ($userdata.get(KEYS.OPTIONS.FILE_PROJECTION.FADE, true) as boolean) !== false
          ? ($userdata.get(KEYS.OPTIONS.FILE_PROJECTION.FADE_DURATION, 500) as number) || 500
          : 0;
      const payload = {
        url,
        type: kind as "image" | "pdf",
        title: item.item || "",
        fadeDuration: fadeDur,
        ...extraPayload,
      };
      const projected = await $media.projectFile(payload).catch((e: unknown) => {
        reportExecutionError(e, "open_file_projection", { kind });
        $alert.error(e as string);
        console.error(e);
        return false;
      });
      if (storedFile) {
        if (projected && intent === fileOpenIntent) retainLiturgyFileUrl(url, "projection");
        else releaseLiturgyFileUrl(url);
      }
      return projected;
    } else if (kind === "video") {
      const fadeDur =
        ($userdata.get(KEYS.OPTIONS.FILE_PROJECTION.FADE, true) as boolean) !== false
          ? ($userdata.get(KEYS.OPTIONS.FILE_PROJECTION.FADE_DURATION, 500) as number) || 500
          : 0;
      const payload = {
        url,
        type: "video" as const,
        title: item.item || "",
        fadeDuration: fadeDur,
        ...extraPayload,
      };
      const projected = await $media.projectFile(payload, url).catch((e: unknown) => {
        reportExecutionError(e, "open_file_projection", { kind });
        $alert.error(e as string);
        console.error(e);
        return false;
      });
      if (storedFile) {
        if (projected && intent === fileOpenIntent) {
          retainLiturgyFileUrl(url, "projection");
          retainLiturgyFileUrl(url, "audio");
        } else releaseLiturgyFileUrl(url);
      }
      return projected;
    } else if (kind === "audio") {
      try {
        await $media.openAudio({ url, title: item.item || "", mediaType: "audio" });
        if (storedFile) {
          if (intent === fileOpenIntent) retainLiturgyFileUrl(url, "audio");
          else releaseLiturgyFileUrl(url);
        }
      } catch (error) {
        if (storedFile) releaseLiturgyFileUrl(url);
        reportExecutionError(error, "open_audio_file", { kind });
      }
      return false;
    } else if (kind === SLJA_EXT) {
      // Apresentação .slja toca aqui dentro: entregar ao SO abriria o programa
      // associado (no Windows, o LouvorJA antigo) e tiraria o operador do app.
      try {
        return await openSlja(url, { title: item.item, origin: "liturgy" });
      } finally {
        if (storedFile) releaseLiturgyFileUrl(url);
      }
    } else if (!kind && !typeHint) {
      // Tipo desconhecido sem hint: comportamento legado (abrir com SO).
      if (!(await openWithSystemPlayer(dir, "unknown")) && isCurrent()) openUrl(dir);
      return false;
    } else {
      // O arquivo existe; é o tipo dele que o app não sabe abrir.
      Telemetry.track("liturgy_file_unsupported", { operation: "open_file", extension: ext, kind });
      $alert.error({ text: dir, title: "modules.media.alerts.file_unsupported" });
      return false;
    }
  }

  return {
    executeItem,
    playMusic,
    openLyric,
    openUrl,
    openFile,
    isYoutube,
    executeAnnouncements,
  };
}
