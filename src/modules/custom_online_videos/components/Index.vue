<template>
  <ModuleContainer ref="moduleContainer" :manifest="manifest" @close="close">
    <template #header>
      <div class="cv-header">
        <div class="cv-search-wrap">
          <LjIcon :icon="ICONS.ACTIONS.SEARCH" size="15" class="cv-search-icon" />
          <input
            v-model="search"
            type="text"
            class="cv-search-input"
            :placeholder="tm('search')"
            :aria-label="tm('search')"
          />
          <button
            v-if="search"
            type="button"
            class="cv-search-clear"
            :aria-label="tm('cancel')"
            @click="search = ''"
          >
            <LjIcon :icon="ICONS.ACTIONS.CLOSE" size="14" />
          </button>
        </div>

        <div class="cv-header-actions">
          <LjButton
            v-if="projectingId"
            size="sm"
            variant="danger"
            class="cv-header-stop"
            :icon="ICONS.PROJECTION.STOP"
            @click="stopProjection()"
          >
            {{ tm("stop") }}
          </LjButton>
          <LjButton
            v-if="filteredVideos.length > 0"
            size="sm"
            variant="primary"
            class="cv-chips-play-all"
            :icon="ICONS.PLAYER.PLAY"
            @click="playAllVideos()"
          >
            {{ tm("play_all") }} ({{ filteredVideos.length }})
          </LjButton>
        </div>
      </div>
    </template>

    <div class="cv-body">
      <OnlineVideoDownloadsBar :items="libraryItems" />

      <div class="cv-workspace" :class="{ 'cv-workspace--sidebar': categoriesSidebarEffective }">
        <!-- Chips de categorias (filtro) + dica durante arrasto -->
        <div
          v-if="categories.length || uncategorizedCount > 0"
          class="cv-chips"
          :class="{
            'cv-chips--dragging': draggingId !== null,
            'cv-chips--sidebar': categoriesSidebarEffective,
          }"
        >
          <CategoryChipsBar
            :layout="categoriesSidebarEffective ? 'sidebar' : 'bar'"
            :dragging="draggingId !== null"
            :title="tm('categories')"
            :categories="categories"
            :selected-ids="selectedCategoryIds"
            :uncategorized-label="tm('uncategorized')"
            :uncategorized-icon="ICONS.MEDIA.YOUTUBE"
            uncategorized-color="var(--lj-text-muted)"
            :uncategorized-count="uncategorizedCount"
            :count-for="categoryCount"
            :drop-target-id="dropTargetId"
            :add-item-label="t('ribbon.btn.add_item')"
            :edit-label="t('shell.category.edit_category')"
            :play-label="tm('play_category')"
            :playable="canPlayCategory"
            :sort-mode="sortMode"
            :sort-options="sortOptions"
            :sort-label="t('components.category_bar.sort')"
            :show-all-label="t('components.category_bar.show_all')"
            :hide-all-label="t('components.category_bar.hide_all')"
            @update:selected-ids="selectedCategoryIds = $event"
            @update:sort-mode="sortMode = $event"
            @select="onCategoryChipClick"
            @add="onAddCategoryClick"
            @edit="editCategoryFromChip"
            @play="playCategoryVideos"
            @dragover="onCategoryDragOver"
            @dragleave="onCategoryDragLeave"
            @drop="onCategoryDrop"
          >
            <template #hint>
              <span v-if="draggingId !== null" class="cv-chips-drag-hint">
                {{ tm("drop_category_hint") }}
              </span>
            </template>
          </CategoryChipsBar>
        </div>

        <div class="cv-scroll">
          <LjEmpty
            v-if="!filteredVideos.length"
            class="cv-empty"
            :icon="ICONS.MEDIA.YOUTUBE"
            :title="
              videos.length
                ? tm('search_empty')
                : categories.length
                  ? tm('empty')
                  : tm('no_categories')
            "
          />

          <!-- List view -->
          <div v-else-if="viewMode === 'list'" class="cv-list">
            <template v-for="v in filteredVideos" :key="v.id">
              <!-- O mesmo menu do botão de opções, também no botão direito do card. -->
              <LjContextMenu :items="videoMenuItems(v)">
                <div
                  class="cv-list-item"
                  :class="{
                    'cv-list-item--active': projectingId === v.id,
                    'cv-list-item--dragging': draggingId === v.id,
                    'lj-u-order-target': orderTargetId === v.id,
                  }"
                  :style="{ '--card-category-color': categoryColor(v.categoryId) }"
                  draggable="true"
                  @dragstart="onCardDragStart($event, v)"
                  @dragend="onCardDragEnd"
                  @dragover="onCardOrderDragOver($event, v.id)"
                  @dragleave="onCardOrderDragLeave($event, v.id)"
                  @drop="onCardOrderDrop($event, v.id)"
                  @touchstart.passive="onCardTouchStart($event, v)"
                >
                  <LjIcon :icon="ICONS.MEDIA.YOUTUBE" :size="20" class="cv-youtube" />
                  <span class="cv-list-name">{{ v.name }}</span>
                  <span v-if="categoryName(v.categoryId)" class="cv-list-category">
                    {{ categoryName(v.categoryId) }}
                  </span>
                  <span class="lj-u-spacer" />
                  <OnlineVideoDownload
                    :video-id="extractYoutubeId(v.url)"
                    :name="v.name"
                    data-no-category-drag
                    @dragstart.stop.prevent
                    @cancelled="stopIfProjecting(v)"
                  />
                  <LjButton
                    size="sm"
                    variant="primary"
                    :disabled="projectingId == v.id"
                    data-no-category-drag
                    @dragstart.stop.prevent
                    @click="projectVideo(v)"
                  >
                    {{ tm("project") }}
                  </LjButton>
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    :icon="ICONS.ACTIONS.EDIT"
                    :title="tm('edit')"
                    :aria-label="tm('edit')"
                    data-no-category-drag
                    @dragstart.stop.prevent
                    @click="openEdit(v)"
                  />
                  <LjMenu :items="videoMenuItems(v)" align="end">
                    <template #trigger>
                      <LjButton
                        size="sm"
                        variant="ghost"
                        icon-only
                        :icon="ICONS.UI.DOTS_VERTICAL"
                        :title="tm('more_actions')"
                        :aria-label="tm('more_actions')"
                        data-no-category-drag
                        @dragstart.stop.prevent
                        @click.stop
                      />
                    </template>
                  </LjMenu>
                </div>
              </LjContextMenu>
            </template>
          </div>

          <!-- Grid / Thumbnail view -->
          <div v-else class="cv-grid">
            <template v-for="v in filteredVideos" :key="v.id">
              <LjContextMenu :items="videoMenuItems(v)">
                <LjCard
                  flush
                  class="cv-grid-card"
                  :class="{
                    'cv-grid-card--active': projectingId === v.id,
                    'cv-grid-card--dragging': draggingId === v.id,
                    'lj-u-order-target': orderTargetId === v.id,
                  }"
                  :style="{ '--card-category-color': categoryColor(v.categoryId) }"
                  draggable="true"
                  @click="onCardClick(v)"
                  @dragstart="onCardDragStart($event, v)"
                  @dragend="onCardDragEnd"
                  @dragover="onCardOrderDragOver($event, v.id)"
                  @dragleave="onCardOrderDragLeave($event, v.id)"
                  @drop="onCardOrderDrop($event, v.id)"
                  @touchstart="onCardTouchStart($event, v)"
                >
                  <div class="cv-grid-thumb">
                    <img
                      v-if="thumbUrls[v.id]"
                      :src="thumbUrls[v.id]"
                      alt=""
                      class="cv-grid-img"
                      draggable="false"
                    />
                    <div v-else class="cv-grid-placeholder">
                      <LjIcon :icon="ICONS.MEDIA.YOUTUBE" :size="40" class="cv-youtube" />
                    </div>
                    <div class="cv-grid-overlay">
                      <LjIcon :icon="ICONS.PLAYER.PLAY" :size="36" class="cv-grid-play" />
                    </div>
                    <CategoryItemIcon
                      v-if="categoryFor(v.categoryId)"
                      placement="top-left"
                      translucent
                      :icon="categoryFor(v.categoryId)?.icon || ''"
                      :icon-type="categoryFor(v.categoryId)?.iconType || 'icon'"
                      :color="categoryFor(v.categoryId)?.color || 'var(--lj-text-muted)'"
                      :label="categoryFor(v.categoryId)?.name || ''"
                    />
                  </div>
                  <div class="cv-grid-name">{{ v.name }}</div>
                  <div v-if="categoryName(v.categoryId)" class="cv-grid-category">
                    {{ categoryName(v.categoryId) }}
                  </div>
                  <div class="cv-grid-actions" data-no-category-drag @dragstart.stop.prevent>
                    <span class="cv-grid-size-badge">
                      <OnlineVideoDownloadBadge :video-id="extractYoutubeId(v.url)" compact />
                    </span>
                    <OnlineVideoDownload
                      :video-id="extractYoutubeId(v.url)"
                      :name="v.name"
                      :show-status="false"
                      @cancelled="stopIfProjecting(v)"
                    />
                    <LjButton
                      size="sm"
                      variant="ghost"
                      icon-only
                      :icon="ICONS.ACTIONS.EDIT"
                      :title="tm('edit')"
                      :aria-label="tm('edit')"
                      @click.stop="openEdit(v)"
                    />
                    <LjMenu :items="videoMenuItems(v)" align="end">
                      <template #trigger>
                        <LjButton
                          size="sm"
                          variant="ghost"
                          icon-only
                          :icon="ICONS.UI.DOTS_VERTICAL"
                          :title="tm('more_actions')"
                          :aria-label="tm('more_actions')"
                          @click.stop
                        />
                      </template>
                    </LjMenu>
                  </div>
                </LjCard>
              </LjContextMenu>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- Add / Edit dialog -->
    <LjDialog
      v-model="dialogOpen"
      :title="editingId ? tm('edit_title') : tm('add_title')"
      :icon="editingId ? ICONS.ACTIONS.EDIT : ICONS.ACTIONS.ADD"
    >
      <LjField v-if="editingId" layout="column" :label="tm('name')">
        <LjInput
          v-model="formName"
          autofocus
          :placeholder="tm('name_placeholder')"
          @keydown.enter="saveVideo"
        />
      </LjField>

      <LjField layout="column" :label="tm('url')">
        <LjInput
          v-model="formUrl"
          :autofocus="!editingId"
          :placeholder="tm('url_placeholder')"
          @keydown.enter="saveVideo"
        />
      </LjField>

      <LjField layout="column" :label="tm('select_category')">
        <LjSelect v-model="formCategoryId" :items="categorySelectItems" item-label="title" />
      </LjField>

      <template #footer>
        <LjButton size="sm" @click="dialogOpen = false">{{ tm("cancel") }}</LjButton>
        <LjButton size="sm" variant="primary" :loading="saving" @click="saveVideo">
          {{ tm("save") }}
        </LjButton>
      </template>
    </LjDialog>

    <!-- Gerenciar Categorias -->
    <CategoryManagerDialog
      ref="categoryManagerRef"
      v-model="showManageDialog"
      v-model:categories-sidebar="categoriesSidebar"
      :categories="categories"
      :saving="saving"
      module-id="custom_online_videos"
      @save="handleSaveCategory"
      @delete="handleDeleteCategory"
    />

    <CategoryDragGhost :ghost="touchGhost" :compact="dropTargetId !== null" />
  </ModuleContainer>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount } from "vue";
import { module as manifest } from "../manifest";
import ModuleContainer from "@/components/ModuleContainer.vue";
import CategoryManagerDialog, { CategoryFileData } from "@/components/CategoryManagerDialog.vue";
import { nextCategorySelection } from "@/helpers/CategorySelection";
import OnlineVideoDownload from "@/components/OnlineVideoDownload.vue";
import OnlineVideoDownloadBadge from "@/components/OnlineVideoDownloadBadge.vue";
import OnlineVideoDownloadsBar from "@/components/OnlineVideoDownloadsBar.vue";
import { useOnlineVideoDownloads } from "@/composables/useOnlineVideoDownloads";
import { usePlaylistPlayback } from "@/modules/musics/composables/usePlaylistPlayback";
import { useOnlineVideoStage } from "@/composables/useOnlineVideoStage";
import { createVideoTitleEnrichment } from "../helpers/VideoTitleEnrichment";
import { fetchYoutubeTitle, prepare as prepareOnlineVideo } from "@/helpers/OnlineVideo";
import { exportFile as exportOnlineVideoFile } from "@/helpers/OnlineVideo";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import {
  LjButton,
  LjCard,
  LjContextMenu,
  LjDialog,
  LjEmpty,
  LjField,
  LjIcon,
  LjInput,
  LjMenu,
  LjSelect,
  type LjMenuItem,
} from "@/components/ui";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import $alert from "@/helpers/Alert";
import $snackbar from "@/helpers/Snackbar";
import $idb from "@/helpers/IndexedDB";
import $userdata from "@/helpers/UserData";
import { DB_TABLE } from "@/constants/DbTables";
import { KEYS } from "@/constants/UserDataKeys";
import { ICONS } from "@/config/Icons";
import { RibbonAction } from "@/types/Ribbon";
import Media from "@/composables/useMedia";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { useCategoryDrag } from "@/composables/useCategoryDrag";
import { useCardReorder } from "@/composables/useCardReorder";
import { useItemSortMode } from "@/composables/useItemSortMode";
import { useCategorySidebar } from "@/composables/useCategorySidebar";
import { useViewport } from "@/composables/useViewport";
import { sortByMode } from "@/helpers/ItemSort";
import CategoryDragGhost from "@/components/CategoryDragGhost.vue";
import CategoryChipsBar from "@/components/CategoryChipsBar.vue";
import CategoryItemIcon from "@/components/CategoryItemIcon.vue";

interface VideoItem {
  id: string;
  name: string;
  url: string;
  createdAt: string;
  categoryId?: string;
  /** Ordem manual usada pelo seletor "Personalizada". */
  order?: number;
}

interface ThumbnailCache {
  video_id: string;
  blob: ArrayBuffer;
  mime: string;
}

const VIDEOS_TABLE = DB_TABLE.CUSTOM_ONLINE_VIDEOS;
const THUMBS_TABLE = DB_TABLE.CUSTOM_ONLINE_VIDEOS_THUMBNAILS;
const STORE_CATEGORY = DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES;

/** Id virtual dos vídeos adicionados sem categoria. */
const UNCATEGORIZED_ID = "";

const moduleContainer = ref<{
  tm(_key: string, _named?: Record<string, unknown>): string;
  t?(_key: string, _named?: Record<string, unknown>): string;
} | null>(null);
const tm = (key: string, named?: Record<string, unknown>): string =>
  moduleContainer.value?.tm(key, named) || key;
const t = (key: string, named?: Record<string, unknown>): string =>
  moduleContainer.value?.t?.(key, named) || key;
const downloads = useOnlineVideoDownloads();
const playlistPlayback = usePlaylistPlayback();
const stage = useOnlineVideoStage(() => playlistPlayback.currentSong.value);
const projectingId = stage.projectingId;

const videos = ref<VideoItem[]>([]);
const videoTitles = createVideoTitleEnrichment<VideoItem>({
  find: (id) => videos.value.find((v) => v.id === id),
  fetchTitle: fetchYoutubeTitle,
  persist: (v) => $idb.put(VIDEOS_TABLE, v),
});
const viewMode = computed<"grid" | "list">(() =>
  $userdata.get<string>(KEYS.OPTIONS.ONLINE_VIDEO_VIEW_MODE, "grid") === "list" ? "list" : "grid"
);
const search = ref<string>("");
const thumbUrls = reactive<Record<string, string>>({});
const dialogOpen = ref<boolean>(false);
const editingId = ref<string | null>(null);
const formName = ref<string>("");
const formUrl = ref<string>("");
const formCategoryId = ref<string>(UNCATEGORIZED_ID);
const saving = ref<boolean>(false);
let objectUrlIndex: Record<string, string> = {};

// ─── Categorias ──────────────────────────────────────────────────────

const categories = ref<CategoryFileData[]>([]);
const selectedCategoryIds = ref(new Set<string>());
const showManageDialog = ref<boolean>(false);
const categoryManagerRef = ref<{
  openEditCategory: (_category: CategoryFileData) => void;
} | null>(null);
const sortMode = useItemSortMode(KEYS.MODULES.CUSTOM_ONLINE_VIDEOS.SORT_MODE);
const { width: viewportWidth } = useViewport();
const categoriesSidebar = useCategorySidebar(KEYS.MODULES.CUSTOM_ONLINE_VIDEOS.CATEGORIES_SIDEBAR);
const categoriesSidebarEffective = computed(
  () => categoriesSidebar.value && !(viewportWidth.value > 0 && viewportWidth.value <= 900)
);
const sortOptions = computed(() => [
  { value: "custom" as const, label: t("components.category_bar.custom") },
  { value: "alpha_asc" as const, label: t("components.category_bar.alpha_asc") },
  { value: "alpha_desc" as const, label: t("components.category_bar.alpha_desc") },
]);

async function loadCategories(): Promise<void> {
  categories.value = (await $idb.getAll<CategoryFileData>(STORE_CATEGORY)).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

function categoryCount(categoryId: string): number {
  return videos.value.filter((video) => (video.categoryId || "") === categoryId).length;
}

/** Só mostra "Reproduzir categoria" quando há vídeo naquele filtro. */
function canPlayCategory(categoryId: string): boolean {
  if (categoryId === UNCATEGORIZED_ID) return uncategorizedCount.value > 0;
  return videos.value.some((video) => video.categoryId === categoryId);
}

function categoryName(categoryId?: string): string {
  if (!categoryId) return "";
  return categories.value.find((c) => c.id === categoryId)?.name || "";
}

function categoryColor(categoryId?: string): string {
  if (!categoryId) return "transparent";
  return categories.value.find((c) => c.id === categoryId)?.color || "transparent";
}

function categoryFor(categoryId?: string) {
  if (!categoryId) return null;
  return categories.value.find((c) => c.id === categoryId) || null;
}

const uncategorizedCount = computed(() => {
  const ids = new Set(categories.value.map((c) => c.id));
  return videos.value.filter((v) => !v.categoryId || !ids.has(v.categoryId)).length;
});

const filteredVideos = computed(() => {
  const q = search.value.trim().toLowerCase();
  const list = videos.value.filter((v) => {
    const catMatch =
      selectedCategoryIds.value.has(v.categoryId || UNCATEGORIZED_ID) ||
      (uncategorizedCount.value > 0 &&
        !v.categoryId &&
        selectedCategoryIds.value.has(UNCATEGORIZED_ID));
    if (!catMatch) return false;
    if (!q) return true;
    const catName = categoryName(v.categoryId).toLowerCase();
    return v.name.toLowerCase().includes(q) || catName.includes(q);
  });
  return sortByMode(list, sortMode.value, (video) => video.name);
});

const categorySelectItems = computed(() => [
  { title: tm("uncategorized"), value: UNCATEGORIZED_ID },
  ...categories.value.map((c) => ({ title: c.name, value: c.id })),
]);

function toggleCategoryChip(id: string): void {
  const next = new Set(selectedCategoryIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedCategoryIds.value = next;
}

async function moveVideoToCategory(video: VideoItem, categoryId: string): Promise<void> {
  if ((video.categoryId || "") === categoryId) return;
  if (categoryId && !categories.value.some((category) => category.id === categoryId)) return;

  const previous = video.categoryId;
  video.categoryId = categoryId || undefined;
  try {
    await saveVideoInternal({ ...video });
  } catch (error) {
    video.categoryId = previous;
    throw error;
  }

  const category = categoryId ? categoryName(categoryId) : tm("uncategorized");
  $snackbar.show(t("moved_to_category", { category }));
}

/**
 * Menu do card: o mesmo no botão de opções e no botão direito.
 *
 * "Exportar vídeo" só vale com o arquivo no disco — desabilitado, a dica diz o
 * porquê. "Mover para categoria" é submenu: as categorias do usuário não cabem
 * num menu que já tem excluir e gerenciar.
 */
function videoMenuItems(video: VideoItem): LjMenuItem[] {
  const ytId = extractYoutubeId(video.url);
  const downloaded = !!ytId && downloads.stateOf(ytId) === "downloaded";
  const currentCategoryId = video.categoryId || "";
  const categoryItems: LjMenuItem[] = [
    {
      label: tm("uncategorized"),
      icon: ICONS.MEDIA.YOUTUBE,
      checked: currentCategoryId === UNCATEGORIZED_ID,
      action: () => {
        void moveVideoToCategory(video, UNCATEGORIZED_ID);
      },
    },
    ...categories.value.map((cat) => ({
      label: cat.name,
      icon: cat.iconType === "icon" ? cat.icon : undefined,
      checked: currentCategoryId === cat.id,
      action: () => {
        void moveVideoToCategory(video, cat.id);
      },
    })),
  ];

  return [
    {
      label: t("actions.export"),
      icon: ICONS.ACTIONS.EXPORT,
      disabled: !downloaded,
      hint: downloaded ? undefined : tm("export_needs_download"),
      action: () => {
        void exportVideoFile(video);
      },
    },
    {
      label: tm("delete"),
      icon: ICONS.ACTIONS.DELETE,
      action: () => {
        void confirmDelete(video);
      },
    },
    { separator: true },
    {
      label: tm("move_to_category"),
      icon: ICONS.UI.FOLDER,
      children: categoryItems,
    },
    { separator: true },
    {
      label: tm("manage_categories"),
      icon: ICONS.UI.TUNE,
      action: () => {
        showManageDialog.value = true;
      },
    },
  ];
}

/** Copia o vídeo já baixado para onde o operador escolher no "Salvar como". */
async function exportVideoFile(video: VideoItem): Promise<void> {
  const ytId = extractYoutubeId(video.url);
  if (!ytId) return;
  const result = await exportOnlineVideoFile(ytId, video.name);
  if (result.ok) {
    $snackbar.success(tm("export_saved"));
  } else if (result.error !== "cancelled") {
    $snackbar.error(tm("export_failed"));
  }
}

const {
  draggingId,
  dropTargetId,
  touchGhost,
  shouldSuppressClick,
  shouldSuppressCategoryClick,
  onCardDragStart,
  onCardDragEnd,
  onCategoryDragOver,
  onCategoryDragLeave,
  onCategoryDrop,
  onCardTouchStart,
} = useCategoryDrag<VideoItem>({
  source: "custom_online_videos",
  findItem: (id) => videos.value.find((video) => video.id === id) || null,
  canDrop: (video, categoryId) =>
    (video.categoryId || "") !== categoryId &&
    (!categoryId || categories.value.some((category) => category.id === categoryId)),
  assign: moveVideoToCategory,
  label: (video) => video.name,
  icon: () => ICONS.MEDIA.YOUTUBE,
  thumb: (video) => thumbUrls[video.id],
});

const { orderTargetId, onCardOrderDragOver, onCardOrderDragLeave, onCardOrderDrop } =
  useCardReorder<VideoItem>({
    enabled: () => sortMode.value === "custom",
    draggingId,
    items: videos,
    save: (video) => saveVideoInternal({ ...video }),
  });

function onCardClick(video: VideoItem): void {
  if (shouldSuppressClick(video.id)) return;
  void projectVideo(video);
}

function onCategoryChipClick(categoryId: string): void {
  if (shouldSuppressCategoryClick(categoryId)) return;
  toggleCategoryChip(categoryId);
}

function onAddCategoryClick(categoryId?: string): void {
  const target = categoryId ?? UNCATEGORIZED_ID;
  if (shouldSuppressCategoryClick(target)) return;
  openAdd(categoryId);
}

function editCategoryFromChip(categoryId: string): void {
  const category = categories.value.find((item) => item.id === categoryId);
  if (!category) return;
  // Abre só o formulário de edição; abrir também o gerenciador deixava dois
  // diálogos sobrepostos e o primeiro clique caía no backdrop do de baixo.
  categoryManagerRef.value?.openEditCategory(category);
}

/** Após carregar/salvar, garante que tudo fique visível. */
function selectAllCategoriesAndUncategorized(): void {
  const next = new Set(categories.value.map((c) => c.id));
  if (uncategorizedCount.value > 0) next.add(UNCATEGORIZED_ID);
  selectedCategoryIds.value = next;
}

/** Salva cópia plana — Proxy reativo não é clonável pelo IndexedDB. */
async function saveCategoryRecord(cat: CategoryFileData): Promise<void> {
  const plain = {
    id: String(cat.id),
    name: String(cat.name),
    icon: String(cat.icon),
    iconType: String(cat.iconType) as "icon" | "image",
    ...(cat.iconData && cat.iconData.byteLength > 0
      ? { iconData: cat.iconData, iconMime: String(cat.iconMime || "image/png") }
      : {}),
    color: String(cat.color),
  };
  await $idb.put(STORE_CATEGORY, plain);
}

async function handleSaveCategory(cat: CategoryFileData): Promise<void> {
  saving.value = true;
  try {
    const isNew = !categories.value.some((c) => String(c.id) === String(cat.id));
    await saveCategoryRecord(cat);
    await loadCategories();
    selectedCategoryIds.value = nextCategorySelection(
      selectedCategoryIds.value,
      String(cat.id),
      isNew
    );
  } finally {
    saving.value = false;
  }
}

/** Excluir categoria apaga TAMBÉM os vídeos dela (padrão som de fundo). */
async function handleDeleteCategory(id: string): Promise<void> {
  const affected = videos.value.filter((v) => v.categoryId === id);
  for (const v of affected) {
    if (projectingId.value === v.id) await stopProjection();
    await deleteVideoInternal(v.id);
  }
  videos.value = videos.value.filter((v) => v.categoryId !== id);
  for (const v of affected) await dropDownloadIfUnused(extractYoutubeId(v.url));
  await $idb.del(STORE_CATEGORY, id);
  categories.value = categories.value.filter((c) => c.id !== id);
  const next = new Set(selectedCategoryIds.value);
  next.delete(id);
  selectedCategoryIds.value = next;
}

function extractYoutubeId(url: string): string | null {
  const m = url.match(
    /(?:youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/|youtube\.com\/(?:embed|v|shorts)\/)([a-zA-Z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

/** Os vídeos da lista, na forma que a barra de downloads espera. */
const libraryItems = computed(() =>
  videos.value.map((v) => ({ id: extractYoutubeId(v.url), name: v.name }))
);

/**
 * Um arquivo baixado sem nenhum vídeo da lista que o use não teria como ser
 * removido pela tela — e o que foi mantido nunca sai sozinho. Ao apagar ou trocar
 * o link de um vídeo, o download vai junto, salvo se outro item usa o mesmo vídeo.
 */
async function dropDownloadIfUnused(ytId: string | null): Promise<void> {
  if (!ytId || !downloads.available) return;
  if (videos.value.some((x) => extractYoutubeId(x.url) === ytId)) return;
  await downloads.remove(ytId);
}

function buildEmbedUrl(url: string): string | null {
  const id = extractYoutubeId(url);
  if (!id) return null;
  return `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&controls=0`;
}

async function loadVideos(): Promise<void> {
  const all: VideoItem[] = await $idb.getAll(VIDEOS_TABLE);
  all.sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1));
  videos.value = all;
  await loadThumbnails(all);
}

async function saveVideoInternal(v: VideoItem): Promise<void> {
  await videoTitles.write(v.id, () => $idb.put(VIDEOS_TABLE, v));
}

async function deleteVideoInternal(id: string): Promise<void> {
  videoTitles.invalidate(id);
  await videoTitles.write(id, () => $idb.del(VIDEOS_TABLE, id));
  await $idb.del(THUMBS_TABLE, id);
  if (thumbUrls[id]) {
    URL.revokeObjectURL(thumbUrls[id]);
    delete thumbUrls[id];
  }
}

async function loadThumbnails(list: VideoItem[]): Promise<void> {
  for (const v of list) {
    const id = v.id;
    const ytId = extractYoutubeId(v.url);
    if (!ytId) continue;

    const cached: ThumbnailCache | undefined = await $idb.get(THUMBS_TABLE, id);
    if (cached?.blob) {
      const blob = new Blob([cached.blob], { type: cached.mime || "image/jpeg" });
      thumbUrls[id] = URL.createObjectURL(blob);
      objectUrlIndex[id] = thumbUrls[id];
      continue;
    }

    fetchAndCacheThumbnail(v, ytId);
  }
}

async function fetchAndCacheThumbnail(v: VideoItem, ytId: string): Promise<void> {
  const urls = [
    `https://img.youtube.com/vi/${ytId}/maxresdefault.jpg`,
    `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
  ];
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, {
        timeout: NET_TIMEOUT.QUICK,
        source: "youtube-thumb",
        thirdParty: true,
      });
      if (!res.ok) continue;
      const blob = await res.blob();
      const buf = await blob.arrayBuffer();
      await $idb.put(THUMBS_TABLE, {
        id: v.id,
        video_id: v.id,
        blob: buf,
        mime: blob.type,
      });
      const u = URL.createObjectURL(blob);
      thumbUrls[v.id] = u;
      objectUrlIndex[v.id] = u;
      return;
    } catch {
      // ignore
    }
  }
}

function openAdd(presetCategoryId?: string): void {
  editingId.value = null;
  formName.value = "";
  formUrl.value = "";
  formCategoryId.value = presetCategoryId ?? UNCATEGORIZED_ID;
  dialogOpen.value = true;
}

function openEdit(v: VideoItem): void {
  editingId.value = v.id;
  formName.value = v.name;
  formUrl.value = v.url;
  formCategoryId.value = v.categoryId || UNCATEGORIZED_ID;
  dialogOpen.value = true;
}

async function saveVideo(): Promise<void> {
  if (saving.value) return;
  const name = formName.value.trim();
  const url = formUrl.value.trim();
  const ytId = extractYoutubeId(url);
  if (!ytId) {
    $alert.error({ text: "modules.custom_online_videos.invalid_url" });
    return;
  }
  const duplicate = videos.value.find(
    (x) => x.id !== editingId.value && extractYoutubeId(x.url) === ytId
  );
  if (duplicate) {
    $alert.error({ text: "modules.custom_online_videos.duplicate_video" });
    return;
  }
  saving.value = true;
  try {
    if (editingId.value) {
      if (!name) {
        $alert.error({ text: "modules.custom_online_videos.name_required" });
        return;
      }
      const v = videos.value.find((x) => x.id === editingId.value);
      if (v) {
        videoTitles.invalidate(v.id);
        const previousYtId = extractYoutubeId(v.url);
        v.name = name;
        v.url = url;
        v.categoryId = formCategoryId.value || undefined;
        await saveVideoInternal({ ...v });
        if (thumbUrls[v.id]) {
          URL.revokeObjectURL(thumbUrls[v.id]);
          delete thumbUrls[v.id];
          delete objectUrlIndex[v.id];
        }
        fetchAndCacheThumbnail(v, ytId);
        if (previousYtId !== ytId) {
          await dropDownloadIfUnused(previousYtId);
          void downloads.startForNewLink(ytId, name);
        }
      }
    } else {
      // O título remoto é cosmético: salvar e iniciar o download não esperam o YouTube.
      const title = name || ytId;
      const v: VideoItem = {
        id: crypto.randomUUID(),
        name: title,
        url,
        createdAt: new Date().toISOString(),
        categoryId: formCategoryId.value || undefined,
      };
      await saveVideoInternal(v);
      videos.value.unshift(v);
      fetchAndCacheThumbnail(v, ytId);
      void downloads.startForNewLink(ytId, title);
      if (!name) videoTitles.enrich({ id: v.id, videoId: ytId, url, temporaryName: title });
    }
    selectAllCategoriesAndUncategorized();
    dialogOpen.value = false;
  } finally {
    saving.value = false;
  }
}

async function confirmDelete(v: VideoItem): Promise<void> {
  const ytId = extractYoutubeId(v.url);
  const shared = videos.value.some((x) => x.id !== v.id && extractYoutubeId(x.url) === ytId);
  const takesFile = !!ytId && !shared && downloads.stateOf(ytId) === "downloaded";
  if (!(await $alert.confirm(tm(takesFile ? "confirm_delete_downloaded" : "confirm_delete"))))
    return;
  await deleteVideoInternal(v.id);
  videos.value = videos.value.filter((x) => x.id !== v.id);
  await dropDownloadIfUnused(ytId);
}

async function projectVideo(v: VideoItem): Promise<void> {
  const embedUrl = buildEmbedUrl(v.url);
  if (!embedUrl) {
    $alert.error({ text: "modules.custom_online_videos.invalid_url" });
    return;
  }
  const category = categoryName(v.categoryId);
  const opened = await stage.project(v.id, () =>
    Media.openYouTube(embedUrl, v.name, category ? { subtitle: category } : undefined)
  );
  const ytId = extractYoutubeId(v.url);
  if (opened && ytId) void downloads.adopt([ytId]);
}

/** Cancelar o download do vídeo que está no telão o leva junto: as trilhas de onde ele toca somem. */
function stopIfProjecting(v: VideoItem): void {
  if (projectingId.value === v.id) void stopProjection();
}

async function stopProjection(): Promise<void> {
  stage.stop();
}

function startVideoSequence(label: string, list: VideoItem[]): void {
  const queue = list
    .map((v) => {
      const embedUrl = buildEmbedUrl(v.url);
      if (!embedUrl) return null;
      return {
        url: embedUrl,
        title: v.name,
        subtitle: categoryName(v.categoryId),
        videoId: extractYoutubeId(v.url) || undefined,
        itemKey: v.id,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  if (!queue.length) {
    $alert.error({ text: "modules.custom_online_videos.invalid_url" });
    return;
  }
  playlistPlayback.playOnlineVideoSequence(label, queue);
}

function playAllVideos(): void {
  const selectedIds = [...selectedCategoryIds.value];
  let label = tm("title");
  if (selectedIds.length === 1) {
    const id = selectedIds[0];
    label = id ? categoryName(id) || tm("title") : tm("uncategorized");
  }
  startVideoSequence(label, filteredVideos.value);
}

function playCategoryVideos(categoryId: string): void {
  const list = videos.value.filter((v) => (v.categoryId || UNCATEGORIZED_ID) === categoryId);
  if (!list.length) return;
  const label = categoryId ? categoryName(categoryId) || tm("title") : tm("uncategorized");
  startVideoSequence(label, list);
}

async function projectUrl(rawUrl: string): Promise<void> {
  const embedUrl = buildEmbedUrl(rawUrl);
  if (!embedUrl) {
    $alert.error({ text: "modules.custom_online_videos.invalid_url" });
    return;
  }
  await stage.project("__url__", () => Media.openYouTube(embedUrl, rawUrl));
}

useBroadcastListener(BROADCAST_TYPE.MODULE_RIBBON_ACTION, (payload: unknown) => {
  const data = payload as RibbonAction | null;
  if (data?.module !== "custom_online_videos") return;
  if (data.action === "add") {
    openAdd();
  } else if (data.action === "play_all") {
    playAllVideos();
  } else if (data.action === "personal_url") {
    const url = data.payload?.url;
    if (url) projectUrl(url);
  } else if (data.action === "stop") {
    if (projectingId.value) stopProjection();
  } else if (data.action === "manage_categories") {
    showManageDialog.value = true;
  } else if (data.action === "settings") {
    window.dispatchEvent(new CustomEvent("louvorja:open-options", { detail: { tab: "videos" } }));
  }
});

function close(): void {
  if (projectingId.value) stopProjection();
}

onMounted(async () => {
  prepareOnlineVideo();
  await loadVideos();
  await loadCategories();
  selectAllCategoriesAndUncategorized();
  if (downloads.available) {
    const ids = videos.value.map((v) => extractYoutubeId(v.url));
    await downloads.adopt(ids.filter((id): id is string => !!id));
  }
});

onBeforeUnmount(() => {
  for (const key of Object.keys(objectUrlIndex)) {
    URL.revokeObjectURL(objectUrlIndex[key]);
  }
  objectUrlIndex = {};
});
</script>

<style scoped>
.cv-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  width: 100%;
  gap: var(--lj-space-3);
}

.cv-search-wrap {
  position: relative;
  flex: 1;
  min-width: 180px;
  max-width: 360px;
  display: flex;
  align-items: center;
}

.cv-search-icon {
  position: absolute;
  left: 8px;
  color: var(--lj-text-muted);
  pointer-events: none;
}

.cv-search-input {
  width: 100%;
  padding: 6px 28px 6px 30px;
  border: 1px solid rgba(var(--lj-on-surface-ch), 0.15);
  border-radius: var(--lj-radius-md);
  background: rgba(var(--lj-on-surface-ch), 0.04);
  color: var(--lj-text);
  font-family: inherit;
  font-size: 12px;
  outline: none;
  transition: border-color var(--lj-transition-fast);
}

.cv-search-input:focus {
  border-color: var(--lj-primary);
}

.cv-search-clear {
  position: absolute;
  right: 6px;
  background: none;
  border: none;
  color: var(--lj-text-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  padding: 2px;
}

.cv-search-clear:hover {
  color: var(--lj-text);
}

.cv-header-actions {
  display: flex;
  align-items: center;
  gap: var(--lj-space-2);
  margin-left: auto;
  flex-shrink: 0;
}

.cv-body {
  display: flex;
  flex-direction: column;
  padding: var(--lj-space-4) var(--lj-space-5);
  gap: var(--lj-space-3);
  overflow: hidden;
  flex: 1;
  min-height: 0;
}

.cv-workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  gap: var(--lj-space-3);
}

.cv-workspace--sidebar {
  flex-direction: row;
}

.cv-scroll {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  padding-bottom: var(--lj-space-3);
}

.cv-empty {
  margin-top: var(--lj-space-6);
}

/* ── Chips de categorias (filtro) ── */
.cv-chips {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--lj-space-3);
  flex-shrink: 0;
  padding: var(--lj-space-2) 0;
  background: var(--lj-surface-bg);
  border-bottom: 1px solid transparent;
  transition:
    border-color var(--lj-transition-fast),
    box-shadow var(--lj-transition-fast),
    background var(--lj-transition-fast);
}

.cv-chips--sidebar {
  position: static;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  width: 224px;
  min-width: 200px;
  height: 100%;
  min-height: 0;
  padding: var(--lj-space-2) var(--lj-space-2) var(--lj-space-2) var(--lj-space-3);
  border-bottom: none;
  border-right: 1px solid var(--lj-surface-border);
  overflow: hidden;
}

.cv-chips--sidebar.cv-chips--dragging {
  padding-inline: var(--lj-space-2) var(--lj-space-3);
  border-bottom-color: transparent;
  border-right-color: var(--lj-ui-accent);
  border-radius: 0;
  box-shadow: var(--lj-shadow-2);
}

.cv-chips--dragging {
  border-bottom-color: var(--lj-ui-accent);
  box-shadow: var(--lj-shadow-2);
  padding-inline: var(--lj-space-2);
  border-radius: var(--lj-radius-md);
}

.cv-chips-drag-hint {
  font-size: var(--lj-text-xs);
  color: var(--lj-ui-accent);
  font-weight: var(--lj-weight-medium);
}

.cv-chips-play-all {
  flex-shrink: 0;
}

.cv-chips-title {
  font-size: var(--lj-text-sm);
  font-weight: var(--lj-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--lj-text-muted);
  margin-right: var(--lj-space-1);
}

/* Etiqueta de categoria no item/card */
.cv-list-category,
.cv-grid-category {
  font-size: var(--lj-text-xs);
  padding: 1px var(--lj-space-3);
  border-radius: var(--lj-radius-md);
  background: var(--lj-surface-bg-active);
  color: var(--lj-text-muted);
  white-space: nowrap;
}

.cv-grid-category {
  margin: 0 var(--lj-space-4) var(--lj-space-1);
  display: inline-block;
  width: fit-content;
}

/* O vermelho aqui é a marca do YouTube, não estado de controle. */
.cv-youtube {
  color: var(--lj-danger);
}

/* Especificidade acima do primitivo: a raiz do LjButton carrega tanto o escopo
   dele quanto o desta tela, e os dois seletores empatariam em 0-2-0. */
.cv-list-item .cv-btn-danger,
.cv-grid-actions .cv-btn-danger {
  color: var(--lj-danger);
}

.cv-list-item .cv-btn-danger:hover,
.cv-grid-actions .cv-btn-danger:hover {
  background: var(--lj-danger-soft);
  color: var(--lj-danger);
}

/* ── Lista ── */
.cv-list {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-1);
}

.cv-list-item {
  display: flex;
  align-items: center;
  gap: var(--lj-space-4);
  padding: var(--lj-space-3) var(--lj-space-4);
  border-radius: var(--lj-radius-md);
  background: color-mix(in srgb, var(--card-category-color, transparent) 10%, transparent);
  transition:
    background var(--lj-transition-normal),
    opacity var(--lj-transition-fast),
    transform var(--lj-transition-fast);
  cursor: grab;
  -webkit-touch-callout: none;
  user-select: none;
}

.cv-list-item:hover {
  background: color-mix(
    in srgb,
    var(--card-category-color, transparent) 16%,
    var(--lj-surface-bg-hover)
  );
}

.cv-list-item--active {
  background: var(--lj-ui-accent-soft);
}

.cv-list-item--dragging {
  opacity: 0.45;
}

.cv-list-name {
  font-size: var(--lj-text-md);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}

/* ── Grade de miniaturas ── */
.cv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: var(--lj-space-5);
}

.cv-grid .cv-grid-card {
  position: relative;
  border: 2px solid transparent;
  border-radius: var(--lj-radius-lg);
  overflow: hidden;
  cursor: grab;
  background: color-mix(
    in srgb,
    var(--card-category-color, transparent) 14%,
    var(--lj-surface-bg-soft)
  );
  transition:
    transform var(--lj-transition-normal),
    box-shadow var(--lj-transition-normal),
    opacity var(--lj-transition-fast);
  -webkit-touch-callout: none;
  user-select: none;
}
.cv-grid .cv-grid-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--lj-shadow-3);
}

.cv-grid .cv-grid-card--active {
  border-color: var(--lj-ui-accent);
}

.cv-grid .cv-grid-card--dragging {
  opacity: 0.45;
}

.cv-grid-thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  background: var(--lj-gray-900);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.cv-grid-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cv-grid-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.cv-grid-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--lj-black-alpha-30);
  opacity: 0;
  transition: opacity var(--lj-transition-slow);
}

.cv-grid-card:hover .cv-grid-overlay {
  opacity: 1;
}

.cv-grid-play {
  color: var(--lj-white);
}

.cv-grid-name {
  padding: var(--lj-space-3) var(--lj-space-4) var(--lj-space-1);
  font-size: var(--lj-text-base);
  font-weight: var(--lj-weight-medium);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cv-grid-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--lj-space-1);
  padding: 0 var(--lj-space-2) var(--lj-space-2);
}

.cv-grid-size-badge {
  display: flex;
  align-items: center;
  margin-right: auto;
}

.cv-grid-size-badge:empty {
  display: none;
}
</style>
