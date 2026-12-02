<template>
  <ModuleContainer ref="moduleContainer" :manifest="manifest" min-width="380px" @close="close()">
    <template #header>
      <div class="ov-header">
        <div class="ov-search-wrap">
          <LjIcon :icon="ICONS.ACTIONS.SEARCH" size="16" class="ov-search-icon" />
          <input v-model="search" type="text" class="ov-search-input" :placeholder="tm('search')" />
          <button v-if="search" type="button" class="ov-search-clear" @click="search = ''">
            <LjIcon :icon="ICONS.ACTIONS.CLOSE" size="14" />
          </button>
        </div>
      </div>
    </template>
    <div class="ov-root">
      <LjProgress v-if="loading" indeterminate :height="4" />
      <LjAlert v-if="error" variant="danger" :text="error" class="ov-error" />

      <!-- Resultados da busca (global — sobrepõe a navegação) -->
      <template v-if="searching">
        <div class="ov-section-title">{{ tm("search_results") }}</div>
        <div v-if="!searchResults.length" class="ov-empty">{{ tm("empty") }}</div>
        <div :class="viewMode === 'list' ? 'ov-list' : 'ov-grid'">
          <LjContextMenu
            v-for="video in searchResults"
            :key="video.video_id"
            :items="videoMenuItems(video)"
          >
            <OnlineVideoCard
              width="220"
              height="150"
              :entity="video"
              variant="video"
              :layout="viewMode"
              :active="projectingId === video.video_id"
              :subtitle="playlistTitle(video.playlist_id)"
              @select="projectVideo(video)"
            />
          </LjContextMenu>
        </div>
      </template>

      <!-- Botão voltar -->
      <div v-else-if="level > 1" class="ov-back">
        <LjButton
          variant="primary"
          size="md"
          :icon="ICONS.UI.ARROW_LEFT"
          icon-only
          style="margin-right: 10px"
          @click="goBack"
        />
        <span class="ov-back-title">{{ backTitle }}</span>
      </div>

      <!-- Nível 1: Canais -->
      <template v-if="!searching && level === 1">
        <div class="ov-section-title">{{ tm("channels") }}</div>
        <div v-if="!channels.length && !loading" class="ov-empty">{{ tm("empty") }}</div>
        <div :class="viewMode === 'list' ? 'ov-list' : 'ov-grid'">
          <OnlineVideoCard
            v-for="ch in channels"
            :key="ch.channel_id"
            width="300"
            height="200"
            :entity="ch"
            variant="channel"
            :layout="viewMode"
            play-all
            :subtitle="ch.custom_url"
            @select="selectChannel(ch)"
            @play-all="playChannelVideos(ch.channel_id)"
          />
        </div>
      </template>

      <!-- Nível 2: Playlists do canal -->
      <template v-if="!searching && level === 2">
        <div class="ov-section-title">{{ tm("playlists") }}</div>
        <div v-if="!playlists.length" class="ov-empty">{{ tm("empty") }}</div>
        <div :class="viewMode === 'list' ? 'ov-list' : 'ov-grid'">
          <OnlineVideoCard
            v-for="pl in playlists"
            :key="pl.playlist_id"
            width="300"
            height="200"
            :entity="pl"
            variant="playlist"
            :layout="viewMode"
            play-all
            :first-video-id="firstVideoIdOfPlaylist(pl.playlist_id) ?? ''"
            :subtitle="`${videosOf(pl.playlist_id)} ${tm('videos_count')}`"
            @select="selectPlaylist(pl)"
            @play-all="playPlaylistVideos(pl.playlist_id)"
          />
        </div>
      </template>

      <!-- Nível 3: Vídeos da playlist -->
      <template v-if="!searching && level === 3">
        <div class="ov-section-title">{{ tm("videos") }}</div>
        <div v-if="!videos.length" class="ov-empty">{{ tm("empty") }}</div>
        <div :class="viewMode === 'list' ? 'ov-list' : 'ov-grid'">
          <LjContextMenu
            v-for="video in videos"
            :key="video.video_id"
            :items="videoMenuItems(video)"
          >
            <OnlineVideoCard
              width="220"
              height="150"
              :entity="video"
              variant="video"
              :layout="viewMode"
              :active="projectingId === video.video_id"
              @select="projectVideo(video)"
            />
          </LjContextMenu>
        </div>
      </template>
    </div>
  </ModuleContainer>
</template>

<script setup lang="ts">
import { LjAlert, LjButton, LjContextMenu, LjIcon, LjPopover, LjProgress } from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ref, computed, watch, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { module as manifest } from "../manifest";
import ModuleContainer from "@/components/ModuleContainer.vue";
import OnlineVideoCard, {
  type Channel,
  type Playlist,
  type OnlineVideo,
} from "./OnlineVideoCard.vue";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import Media from "@/composables/useMedia";
import {
  prepare as prepareOnlineVideo,
  exportFile as exportOnlineVideoFile,
} from "@/helpers/OnlineVideo";
import $snackbar from "@/helpers/Snackbar";
import type { LjMenuItem } from "@/components/ui";
import { useOnlineVideoDownloads } from "@/composables/useOnlineVideoDownloads";
import { usePlaylistPlayback } from "@/modules/musics/composables/usePlaylistPlayback";
import { useOnlineVideoStage } from "@/composables/useOnlineVideoStage";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import $database from "@/helpers/Database";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import type { RibbonAction } from "@/types/Ribbon";
import { LjTooltip } from "@components/ui";

const { t: i18nT, locale } = useI18n();
const tm = (key: string): string => i18nT(`modules.online_videos.${key}`);
const downloads = useOnlineVideoDownloads();
const playlistPlayback = usePlaylistPlayback();
const stage = useOnlineVideoStage(() => playlistPlayback.currentSong.value);
const projectingId = stage.projectingId;
// Síncrono: o botão da ribbon lê esta chave, inclusive no fechamento do módulo.
watch(projectingId, (id) => $userdata.set(KEYS.MODULES.ONLINE_VIDEOS.IS_PROJECTING, !!id), {
  flush: "sync",
});

const loading = ref(false);
const error = ref<string | null>(null);
const level = ref(1);
const search = ref("");
const viewMode = computed<"grid" | "list">(() =>
  $userdata.get<string>(KEYS.OPTIONS.ONLINE_VIDEO_VIEW_MODE, "grid") === "list" ? "list" : "grid"
);
const selectedChannel = ref<Channel | null>(null);
const selectedPlaylist = ref<Playlist | null>(null);

const searching = computed(() => search.value.trim().length > 0);

const searchResults = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return [];

  let pool = apiData.value?.videos ?? [];

  // Escopo pelo nível de navegação:
  //   Nível 3 → apenas vídeos da playlist aberta
  //   Nível 2 → vídeos de todas as playlists do canal aberto
  //   Nível 1 → todos os vídeos
  if (level.value === 3 && selectedPlaylist.value) {
    pool = pool.filter((v) => v.playlist_id === selectedPlaylist.value!.playlist_id);
  } else if (level.value === 2 && selectedChannel.value) {
    const chId = selectedChannel.value.channel_id;
    const plIds = new Set(
      (apiData.value?.playlists ?? [])
        .filter((p) => p.channel_id === chId)
        .map((p) => p.playlist_id)
    );
    pool = pool.filter((v) => plIds.has(v.playlist_id));
  }

  return dedupeByVideoId([...pool].filter((v) => v.title.toLowerCase().includes(q)).sort(byTitle));
});

/** A API retorna uma entrada por (playlist, vídeo) — o mesmo vídeo pode repetir. */
function dedupeByVideoId(list: OnlineVideo[]): OnlineVideo[] {
  const seen = new Set<string>();
  return list.filter((v) => !seen.has(v.video_id) && seen.add(v.video_id));
}

function playlistTitle(playlistId: string): string {
  return (apiData.value?.playlists ?? []).find((p) => p.playlist_id === playlistId)?.title || "";
}

function byTitle(a: { title: string }, b: { title: string }): number {
  return a.title.localeCompare(b.title, "pt-BR");
}

const apiData = ref<{ channels: Channel[]; playlists: Playlist[]; videos: OnlineVideo[] } | null>(
  null
);

const channels = computed(() => [...(apiData.value?.channels ?? [])].sort(byTitle));

const playlists = computed(() => {
  if (!selectedChannel.value) return [];
  return (apiData.value?.playlists ?? [])
    .filter((p) => p.channel_id === selectedChannel.value!.channel_id)
    .sort(byTitle);
});

const videos = computed(() => {
  if (!selectedPlaylist.value) return [];
  const q = search.value.trim().toLowerCase();
  return dedupeByVideoId(
    (apiData.value?.videos ?? [])
      .filter((v) => v.playlist_id === selectedPlaylist.value!.playlist_id)
      .sort(byTitle)
      .filter((v) => !q || v.title.toLowerCase().includes(q))
  );
});

/** Primeiro vídeo da playlist pela ordem original (capa do card). */
function firstVideoIdOfPlaylist(playlistId: string): string | null {
  const list = (apiData.value?.videos ?? [])
    .filter((v) => v.playlist_id === playlistId)
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  return list[0]?.video_id || null;
}

function startVideoSequence(name: string, list: OnlineVideo[]): void {
  const unique = dedupeByVideoId(list);
  if (!unique.length) return;
  playlistPlayback.playOnlineVideoSequence(
    name,
    unique.map((video) => ({
      url: buildEmbedUrl(video.video_id),
      title: video.title,
      subtitle: channelTitleForVideo(video),
      videoId: video.video_id,
      itemKey: video.video_id,
    }))
  );
}

function playChannelVideos(channelId: string): void {
  const ch = (apiData.value?.channels ?? []).find((c) => c.channel_id === channelId);
  const pls = (apiData.value?.playlists ?? [])
    .filter((p) => p.channel_id === channelId)
    .sort(byTitle);
  const list: OnlineVideo[] = [];
  for (const pl of pls) {
    const plVideos = (apiData.value?.videos ?? [])
      .filter((v) => v.playlist_id === pl.playlist_id)
      .sort(byTitle);
    list.push(...plVideos);
  }
  startVideoSequence(ch?.title || tm("channels"), list);
}

function playPlaylistVideos(playlistId: string): void {
  const list = (apiData.value?.videos ?? [])
    .filter((v) => v.playlist_id === playlistId)
    .sort(byTitle);
  startVideoSequence(playlistTitle(playlistId) || tm("playlists"), list);
}

function videosOf(playlistId: string) {
  return (apiData.value?.videos ?? []).filter((v) => v.playlist_id === playlistId).length;
}

const backTitle = computed(() => {
  if (level.value === 2) return selectedChannel.value?.title || "";
  if (level.value === 3) return selectedPlaylist.value?.title || "";
  return "";
});

function goBack(): void {
  if (level.value === 3) {
    level.value = 2;
  } else if (level.value === 2) {
    level.value = 1;
  }
}

function selectChannel(ch: Channel): void {
  selectedChannel.value = ch;
  level.value = 2;
}

function selectPlaylist(pl: Playlist): void {
  selectedPlaylist.value = pl;
  level.value = 3;
}

async function loadData(): Promise<void> {
  loading.value = true;
  error.value = null;

  // Cache em camadas (memória → tabelas online_* no IDB → rede) via Database.
  const data = await $database.get<typeof apiData.value>(`${locale.value}_collections_online`, {
    silent: true,
  });
  if (data) {
    apiData.value = data;
  } else {
    console.warn("[online_videos] falha ao carregar catálogo");
    error.value = tm("load_error");
  }
  loading.value = false;
}

onMounted(() => {
  prepareOnlineVideo();
  void loadData();
  // O selo do cartão reflete o disco; sem isso um vídeo já baixado apareceria
  // como "baixar" até alguém abrir o módulo Meus Vídeos Online.
  if (downloads.available) void downloads.refresh().catch(() => {});
});

watch(locale, () => {
  loadData();
});

function extractYoutubeId(url: string): string | null {
  const m = url.match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/)([a-zA-Z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

/** Nome do canal dono do vídeo (playlist → canal). */
function channelTitleForVideo(video: OnlineVideo): string {
  const playlist = (apiData.value?.playlists ?? []).find(
    (p) => p.playlist_id === video.playlist_id
  );
  if (!playlist) return "";
  return (
    (apiData.value?.channels ?? []).find((c) => c.channel_id === playlist.channel_id)?.title || ""
  );
}

function buildEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&controls=0`;
}

async function projectVideo(video: OnlineVideo): Promise<void> {
  const channel = channelTitleForVideo(video);
  await stage.project(video.video_id, () =>
    Media.openYouTube(
      buildEmbedUrl(video.video_id),
      video.title,
      channel ? { subtitle: channel } : undefined
    )
  );
}

/** Menu do botão direito no card: exportar o arquivo que já está no disco. */
function videoMenuItems(video: OnlineVideo): LjMenuItem[] {
  const downloaded = downloads.stateOf(video.video_id) === "downloaded";
  return [
    {
      label: i18nT("actions.export"),
      icon: ICONS.ACTIONS.EXPORT,
      disabled: !downloaded,
      hint: downloaded ? undefined : tm("export_needs_download"),
      action: () => {
        void exportVideoFile(video);
      },
    },
  ];
}

/** Copia o vídeo baixado para onde o operador escolher no "Salvar como". */
async function exportVideoFile(video: OnlineVideo): Promise<void> {
  const result = await exportOnlineVideoFile(video.video_id, video.title);
  if (result.ok) {
    $snackbar.success(tm("export_saved"));
  } else if (result.error !== "cancelled") {
    $snackbar.error(tm("export_failed"));
  }
}

useBroadcastListener(BROADCAST_TYPE.MODULE_RIBBON_ACTION, (payload: unknown) => {
  const data = payload as RibbonAction | null;
  if (data?.module !== "online_videos") return;
  if (data.action === "personal_url") {
    const url = data.payload?.url;
    if (!url) return;
    const id = extractYoutubeId(url);
    if (!id) return;
    void stage.project(id, () => Media.openYouTube(buildEmbedUrl(id), url));
  } else if (data.action === "toggle") {
    if (projectingId.value) {
      stage.stop();
    } else {
      // Sem vídeo selecionado — não faz nada
    }
  } else if (data.action === "settings") {
    window.dispatchEvent(new CustomEvent("louvorja:open-options", { detail: { tab: "videos" } }));
  }
});

function close(): void {
  if (projectingId.value) stage.stop();
}
</script>

<style scoped>
.ov-root {
  display: flex;
  flex-direction: column;
  padding: 12px;
  gap: 8px;
  height: 100%;
  overflow-y: auto;
}
.ov-error {
  margin: var(--lj-space-4);
  max-height: 70px;
}
.ov-header {
  width: 100%;
  padding: 0 4px;
}
.ov-search-wrap {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
}
.ov-search-icon {
  position: absolute;
  left: 8px;
  color: rgba(var(--lj-on-surface-ch), 0.4);
  pointer-events: none;
}
.ov-search-input {
  width: 100%;
  padding: 6px 28px 6px 30px;
  border: 1px solid rgba(var(--lj-on-surface-ch), 0.15);
  border-radius: var(--lj-radius-md);
  background: rgba(var(--lj-on-surface-ch), 0.04);
  color: var(--lj-text);
  font-family: inherit;
  font-size: 12px;
  outline: none;
}
.ov-search-input:focus {
  border-color: rgba(var(--lj-on-surface-ch), 0.35);
}
.ov-search-input::placeholder {
  color: rgba(var(--lj-on-surface-ch), 0.4);
}
.ov-search-clear {
  position: absolute;
  right: 6px;
  background: none;
  border: none;
  cursor: pointer;
  color: rgba(var(--lj-on-surface-ch), 0.4);
  display: flex;
  align-items: center;
  padding: 2px;
}
.ov-back {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ov-back-title {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ov-section-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(var(--lj-on-surface-ch), 0.6);
}
.ov-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 10px;
}
.ov-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ov-empty {
  font-size: 12px;
  color: rgba(var(--lj-on-surface-ch), 0.5);
  padding: 12px 0;
}
</style>
