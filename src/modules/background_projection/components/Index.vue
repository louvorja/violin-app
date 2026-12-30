<template>
  <ModuleContainer ref="moduleContainer" class="bg-module-container" :manifest="manifest">
    <div
      class="bg-root"
      :class="{ 'bg-root--drag-over': isDragOver }"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent="onDragOver"
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
    >
      <!-- Toolbar -->
      <div class="bg-toolbar">
        <LjTabs
          :model-value="libraryFilter"
          :tabs="filterTabs"
          :aria-label="tm('library')"
          @update:model-value="libraryFilter = $event as LibraryFilter"
        />
        <span class="lj-u-spacer" />
      </div>

      <div class="bg-workspace" :class="{ 'bg-workspace--sidebar': categoriesSidebarEffective }">
        <!-- Category chips: faixa no topo ou lateral esquerda -->
        <aside
          v-if="categories.length || uncategorizedCount > 0"
          class="bg-category-chips"
          :class="{ 'bg-category-chips--sidebar': categoriesSidebarEffective }"
        >
          <CategoryChipsBar
            :layout="categoriesSidebarEffective ? 'sidebar' : 'bar'"
            :title="tm('categories')"
            :categories="categories"
            :selected-ids="selectedCategoryIds"
            :uncategorized-label="tm('uncategorized')"
            :uncategorized-icon="ICONS.MEDIA.IMAGE_MULTIPLE"
            :uncategorized-color="'var(--lj-gray-500)'"
            :uncategorized-count="uncategorizedCount"
            :count-for="categoryCount"
            :drop-target-id="dropTargetId"
            :add-item-label="t('ribbon.btn.add_item')"
            :edit-label="t('shell.category.edit_category')"
            :sort-mode="sortMode"
            :sort-options="sortOptions"
            :sort-label="t('components.category_bar.sort')"
            :show-all-label="t('components.category_bar.show_all')"
            :hide-all-label="t('components.category_bar.hide_all')"
            @update:selected-ids="selectedCategoryIds = $event"
            @update:sort-mode="sortMode = $event"
            @select="onCategoryChipClick"
            @add="addItemsToCategory"
            @edit="editCategoryFromChip"
            @dragover="onCategoryDragOver"
            @dragleave="onCategoryDragLeave"
            @drop="onCategoryDrop"
          />
        </aside>

        <div class="bg-content">
          <LjDivider v-if="!categoriesSidebarEffective" />

          <!-- Grid -->
          <div v-if="filteredFiles.length" class="bg-grid">
            <LjContextMenu
              v-for="file in filteredFiles"
              :key="file.id"
              :items="fileMenuItems(file)"
            >
              <div
                class="bg-grid-item"
                :class="{ 'lj-u-order-target': orderTargetId === file.id }"
                :style="{ '--card-category-color': getCategoryColor(file.categoryId) }"
                draggable="true"
                @mouseenter="onHoverStart(file)"
                @mouseleave="onHoverEnd"
                @dragstart="onCardDragStart($event, file)"
                @dragend="onCardDragEnd"
                @dragover="onCardOrderDragOver($event, file.id)"
                @dragleave="onCardOrderDragLeave($event, file.id)"
                @drop="onCardOrderDrop($event, file.id)"
                @touchstart.passive="onCardTouchStart($event, file)"
              >
                <button
                  type="button"
                  class="bg-grid-thumb"
                  draggable="true"
                  :class="{
                    'bg-grid-thumb--selected': selectedId === file.id,
                    'bg-grid-thumb--playing': selectedId === file.id && isPlaying,
                  }"
                  :title="file.name"
                  @click="onCardClick(file)"
                  @dragstart.stop="onCardDragStart($event, file)"
                  @dragend="onCardDragEnd"
                >
                  <img
                    v-if="file.thumb"
                    :src="file.thumb"
                    class="bg-grid-img"
                    alt=""
                    draggable="false"
                  />
                  <video
                    v-else-if="hoverFile?.id === file.id && file.type === 'video' && file.path"
                    ref="hoverVideoRef"
                    :src="resolvePath(file.path)"
                    class="bg-grid-img"
                    muted
                    autoplay
                    draggable="false"
                  />
                  <span v-else class="bg-grid-icon">
                    <LjIcon
                      :icon="file.type === 'image' ? ICONS.MEDIA.IMAGE : ICONS.MEDIA.VIDEO_FILE"
                      :size="32"
                    />
                  </span>
                  <CategoryItemIcon
                    v-if="getCategory(file.categoryId)"
                    placement="top-left"
                    translucent
                    :icon="getCategory(file.categoryId)?.icon || ''"
                    :icon-type="getCategory(file.categoryId)?.iconType || 'icon'"
                    :color="getCategory(file.categoryId)?.color || 'var(--lj-gray-500)'"
                    :label="getCategory(file.categoryId)?.name || ''"
                  />
                  <span class="bg-grid-badge">{{ fileBadge(file) }}</span>
                  <span v-if="selectedId === file.id && !isPlaying" class="bg-grid-check">
                    <LjIcon :icon="ICONS.UI.CHECK_CIRCLE" :size="22" class="bg-grid-check__icon" />
                  </span>
                  <span v-if="selectedId === file.id && isPlaying" class="bg-grid-playing">
                    <LjIcon :icon="ICONS.PLAYER.PLAY" :size="20" class="bg-grid-playing__icon" />
                  </span>
                </button>
                <div class="bg-grid-name">{{ file.name }}</div>
                <div class="bg-grid-actions" data-no-category-drag @dragstart.stop.prevent>
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    :icon="ICONS.ACTIONS.EDIT"
                    :aria-label="tm('rename')"
                    :title="tm('rename')"
                    @click.stop="startRename(file)"
                  />
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    class="bg-grid-actions__danger"
                    :icon="ICONS.ACTIONS.DELETE"
                    :aria-label="tm('delete')"
                    :title="tm('delete')"
                    @click.stop="removeFile(file)"
                  />
                </div>
              </div>
            </LjContextMenu>
          </div>
          <div v-else class="bg-empty">
            <LjEmpty :icon="ICONS.MEDIA.IMAGE_MULTIPLE" :title="tm('empty_library')" />
          </div>
        </div>
      </div>

      <!-- Rename dialog -->
      <LjDialog
        v-model="showRenameDialog"
        size="sm"
        :title="tm('rename')"
        :icon="ICONS.ACTIONS.EDIT_OUTLINE"
      >
        <LjField layout="column" :label="tm('name')">
          <LjInput v-model="renameInput" autofocus @keydown.enter="confirmRename" />
        </LjField>

        <LjField layout="column" :label="tm('category')" class="bg-rename-field">
          <LjSelect
            :model-value="renameCategoryId"
            :items="categories"
            item-value="id"
            item-label="name"
            :placeholder="tm('uncategorized')"
            @update:model-value="renameCategoryId = String($event)"
          />
        </LjField>

        <template #footer>
          <LjButton size="sm" @click="showRenameDialog = false">{{ tm("cancel") }}</LjButton>
          <LjButton size="sm" variant="primary" :disabled="!renameInput" @click="confirmRename">
            {{ tm("save") }}
          </LjButton>
        </template>
      </LjDialog>

      <!-- Category Manager -->
      <CategoryManagerDialog
        ref="categoryManagerRef"
        v-model="showManageDialog"
        v-model:categories-sidebar="categoriesSidebar"
        :categories="categories"
        :saving="saving"
        :module-id="'background_projection'"
        @save="handleSaveCategory"
        @delete="handleDeleteCategory"
      />

      <!-- Category Select Dialog -->
      <LjDialog v-model="showCategorySelect" size="sm" :title="tm('select_category')">
        <div class="bg-catlist">
          <button
            type="button"
            class="bg-catlist__item"
            @click="selectCategoryForImport(UNCATEGORIZED_ID)"
          >
            <span class="bg-catlist__icon">
              <LjIcon :icon="ICONS.MEDIA.IMAGE_MULTIPLE_OUTLINE" :size="24" />
            </span>
            <span class="bg-catlist__name">{{ tm("uncategorized") }}</span>
          </button>
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            class="bg-catlist__item"
            @click="selectCategoryForImport(cat.id)"
          >
            <span class="bg-catlist__icon" :style="{ color: cat.color }">
              <LjIcon v-if="cat.iconType === 'icon'" :icon="cat.icon" :size="24" />
              <img v-else :src="cat.icon" class="bg-catlist__img" alt="" />
            </span>
            <span class="bg-catlist__name">{{ cat.name }}</span>
          </button>
        </div>

        <template #footer>
          <LjButton size="sm" @click="showCategorySelect = false">{{ tm("cancel") }}</LjButton>
        </template>
      </LjDialog>

      <!-- Hidden file input -->
      <input
        ref="fileInput"
        type="file"
        multiple
        accept="image/*,video/*"
        class="bg-file-input"
        @change="onFilesSelected"
      />

      <CategoryDragGhost :ghost="touchGhost" :compact="dropTargetId !== null" />
    </div>
  </ModuleContainer>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { module as manifest } from "../manifest";
import ModuleContainer from "@/components/ModuleContainer.vue";
import {
  LjButton,
  LjContextMenu,
  LjDialog,
  LjDivider,
  LjEmpty,
  LjField,
  LjIcon,
  LjInput,
  LjSelect,
  LjTabs,
  type LjMenuItem,
} from "@/components/ui";
import type { LjTab } from "@/components/ui";
import $broadcast from "@/helpers/Broadcast";
import Alert from "@/helpers/Alert";
import $snackbar from "@/helpers/Snackbar";
import { reportLocalFileFailure } from "@/helpers/LocalFailureNotice";
import { localPathOf } from "@/helpers/FilePath";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { openBackgroundProjectionWindows } from "@/helpers/ProjectionWindows";
import {
  activateBackgroundProjection,
  clearBackgroundProjection,
  stopBackgroundProjection,
} from "@/helpers/BackgroundProjectionPlayback";
import Platform from "@/helpers/Platform";
import $path from "@/helpers/Path";
import { ICONS } from "@/config/Icons";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import CategoryManagerDialog from "@/components/CategoryManagerDialog.vue";
import { nextCategorySelection } from "@/helpers/CategorySelection";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { IMAGE_EXT, VIDEO_EXT } from "@/constants/FileTypes";
import { ensureRenderableImage, isHeic } from "@/helpers/ImageConvert";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { nextBackgroundEpoch } from "@/presentation/BackgroundPresentationState";
import { hasMediaCategoryDrag } from "@/helpers/MediaCategoryDrag";
import { useCategoryDrag } from "@/composables/useCategoryDrag";
import { useCardReorder } from "@/composables/useCardReorder";
import { useItemSortMode } from "@/composables/useItemSortMode";
import { useCategorySidebar } from "@/composables/useCategorySidebar";
import { useViewport } from "@/composables/useViewport";
import { sortByMode } from "@/helpers/ItemSort";
import CategoryDragGhost from "@/components/CategoryDragGhost.vue";
import CategoryChipsBar from "@/components/CategoryChipsBar.vue";
import CategoryItemIcon from "@/components/CategoryItemIcon.vue";
import {
  storeLibraryPath,
  storeLibraryStream,
  removeLibraryFile,
  isManagedLibraryPath,
  exportLibraryFile,
  canExportLibraryFile,
} from "@/helpers/LibraryFiles";
import { blobOf, byteSize } from "@/helpers/Bytes";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import { mimeForName } from "@/helpers/Mime";

interface BgFile {
  id: string;
  name: string;
  path: string;
  type: "image" | "video";
  categoryId: string;
  thumb?: string;
  addedAt: number;
  data?: Blob | ArrayBuffer;
  mime?: string;
  size?: number;
  sha256?: string;
  /** Ordem manual usada pelo seletor "Personalizada". */
  order?: number;
}

interface BgCategory {
  id: string;
  name: string;
  icon: string;
  iconType: "icon" | "image";
  iconData?: ArrayBuffer;
  iconMime?: string;
  color: string;
}

const STORE_LIBRARY = DB_TABLE.BACKGROUND_PROJECTION_LIBRARY;
const STORE_CATEGORIES = DB_TABLE.BACKGROUND_PROJECTION_CATEGORIES;

async function loadLibrary(): Promise<BgFile[]> {
  return (await $idb.getAll<BgFile>(STORE_LIBRARY)).sort((a, b) => b.addedAt - a.addedAt);
}

async function saveFile(file: BgFile): Promise<void> {
  const plain = { ...file };
  if (plain.data && byteSize(plain.data) === 0) {
    delete plain.data;
  }
  await $idb.put(STORE_LIBRARY, plain);
}

async function deleteFile(id: string): Promise<void> {
  await $idb.del(STORE_LIBRARY, id);
}

/* ------------------------------------------------------------------ */
/*  Category CRUD                                                      */
/* ------------------------------------------------------------------ */

async function loadCategories(): Promise<BgCategory[]> {
  return (await $idb.getAll<BgCategory>(STORE_CATEGORIES)).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

async function saveCategory(cat: BgCategory): Promise<void> {
  await $idb.put(STORE_CATEGORIES, cat);
}

async function deleteCategoryById(id: string): Promise<void> {
  await $idb.del(STORE_CATEGORIES, id);
}

const moduleContainer = ref<{
  tm(_key: string, _named?: Record<string, unknown>): string;
  t?(_key: string, _named?: Record<string, unknown>): string;
} | null>(null);
const tm = (key: string, named?: Record<string, unknown>): string =>
  moduleContainer.value?.tm(key, named as any) || key;
const t = (key: string, named?: Record<string, unknown>): string =>
  moduleContainer.value?.t?.(key, named as any) || key;

type LibraryFilter = "all" | "image" | "video";

const libraryFilter = ref<LibraryFilter>("all");

// As abas são recalculadas a cada troca de idioma: `t` depende do
// ModuleContainer montado, então a lista precisa ser computada, não estática.
const filterTabs = computed<LjTab[]>(() => [
  { value: "all", label: tm("all") },
  { value: "image", label: tm("images") },
  { value: "video", label: tm("videos") },
]);

const searchQuery = ref("");
const files = ref<BgFile[]>([]);
const selectedId = ref<string | null>(null);

/** Id virtual dos arquivos adicionados sem categoria. */
const UNCATEGORIZED_ID = "";
// Fonte única com o ícone do header e com quem desliga a projeção de fora
// (fechar a janela pelo ESC). Um ref local aqui já deixou os dois discordando.
const isPlaying = computed<boolean, boolean>({
  get: () => $userdata.get<boolean>(KEYS.MODULES.BACKGROUND_PROJECTION.IS_PLAYING, false) === true,
  set: (value: boolean) => $userdata.set(KEYS.MODULES.BACKGROUND_PROJECTION.IS_PLAYING, value),
});
const fileInput = ref<HTMLInputElement | null>(null);
const categories = ref<BgCategory[]>([]);
const selectedCategoryIds = ref(new Set<string>());

function categoryCount(categoryId: string): number {
  return files.value.filter((file) => (file.categoryId || "") === categoryId).length;
}

const uncategorizedCount = computed(() => {
  const ids = new Set(categories.value.map((c) => c.id));
  return files.value.filter((f) => !f.categoryId || !ids.has(f.categoryId)).length;
});
const showManageDialog = ref(false);
const categoryManagerRef = ref<{
  openEditCategory: (_category: BgCategory) => void;
} | null>(null);
const sortMode = useItemSortMode(KEYS.MODULES.BACKGROUND_PROJECTION.SORT_MODE);
const { width: viewportWidth } = useViewport();
const categoriesSidebar = useCategorySidebar(KEYS.MODULES.BACKGROUND_PROJECTION.CATEGORIES_SIDEBAR);
const categoriesSidebarEffective = computed(
  () => categoriesSidebar.value && !(viewportWidth.value > 0 && viewportWidth.value <= 900)
);
const sortOptions = computed(() => [
  { value: "custom" as const, label: t("components.category_bar.custom") },
  { value: "alpha_asc" as const, label: t("components.category_bar.alpha_asc") },
  { value: "alpha_desc" as const, label: t("components.category_bar.alpha_desc") },
]);
const showCategorySelect = ref(false);
const saving = ref(false);
const pendingFiles = ref<File[]>([]);

// Hover preview
const hoverFile = ref<BgFile | null>(null);
let hoverTimer: ReturnType<typeof setTimeout> | null = null;
const hoverVideoRef = ref<HTMLVideoElement | null>(null);

const createdObjectUrls = new Map<string, string>();

const showRenameDialog = ref(false);
const renamingFile = ref<BgFile | null>(null);
const renameInput = ref("");
const renameCategoryId = ref<string>("");

function revokeObjectUrl(id: string): void {
  const url = createdObjectUrls.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    createdObjectUrls.delete(id);
  }
}

function createObjectUrl(id: string, data: Blob | ArrayBuffer, mime: string): string {
  revokeObjectUrl(id);
  const blob = blobOf(data, mime);
  if (!blob) return "";
  const url = URL.createObjectURL(blob);
  createdObjectUrls.set(id, url);
  return url;
}

function buildThumbPath(filePath: string): string | undefined {
  if (Platform.isDesktop) {
    return $path.media(filePath);
  }
  return undefined;
}

function generateVideoThumbnail(videoUrl: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.preload = "metadata";
    video.muted = true;

    let cleanup: (() => void) | null = null;

    const done = (thumb?: string) => {
      if (cleanup) cleanup();
      video.remove();
      resolve(thumb);
    };

    cleanup = () => {
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
    };

    video.onloadeddata = () => {
      video.currentTime = Math.max(0, Math.min(1, (video.duration || 1) - 0.25));
    };

    video.onseeked = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        done();
        return;
      }
      ctx.drawImage(video, 0, 0, 320, 180);
      done(canvas.toDataURL("image/jpeg", 0.6));
    };

    video.onerror = () => done();
    video.src = videoUrl;
    video.load();
  });
}

function resolvePath(raw: string): string {
  return $path.media(raw);
}

function startRename(file: BgFile): void {
  renamingFile.value = file;
  renameInput.value = file.name;
  renameCategoryId.value = file.categoryId;
  showRenameDialog.value = true;
}

async function confirmRename(): Promise<void> {
  const file = renamingFile.value;
  if (!file || !renameInput.value.trim()) return;
  file.name = renameInput.value.trim();
  file.categoryId = renameCategoryId.value;
  await saveFile(file);
  showRenameDialog.value = false;
  renamingFile.value = null;
}

async function removeFile(file: BgFile): Promise<void> {
  if (!(await Alert.confirm(tm("delete_confirm", { name: file.name }), { destructive: true }))) {
    return;
  }
  revokeObjectUrl(file.id);
  if (isPlaying.value && selectedId.value === file.id) {
    await stop();
  }
  await deleteFile(file.id);
  if (isManagedLibraryPath(file.path)) await removeLibraryFile(file.path);
  files.value = files.value.filter((f) => f.id !== file.id);
}

/**
 * Menu do botão direito no card: exportar o arquivo do acervo para onde o
 * operador escolher. Sem cópia gerenciada o item fica desabilitado.
 */
function fileMenuItems(file: BgFile): LjMenuItem[] {
  const managed = canExportLibraryFile(file.path, file.data);
  return [
    {
      label: t("actions.export"),
      icon: ICONS.ACTIONS.EXPORT,
      disabled: !managed,
      hint: managed ? undefined : tm("export_unavailable"),
      action: () => {
        void exportFile(file);
      },
    },
  ];
}

/** "Salvar como" (desktop) ou download do navegador (web). */
async function exportFile(file: BgFile): Promise<void> {
  const result = await exportLibraryFile(file.path, file.name, file.data);
  if (result.ok) {
    $snackbar.success(tm("export_saved"));
  } else if (result.error !== "cancelled") {
    $snackbar.error(tm("export_failed"));
  }
}

const filteredFiles = computed(() => {
  const catIds = new Set(categories.value.map((c) => c.id));
  let list = files.value.filter((f) => {
    // Chip virtual "Sem categoria": arquivos sem categoria ou órfãos.
    const categoryId = f.categoryId && catIds.has(f.categoryId) ? f.categoryId : UNCATEGORIZED_ID;
    return selectedCategoryIds.value.has(categoryId);
  });
  if (libraryFilter.value !== "all") {
    list = list.filter((f) => f.type === libraryFilter.value);
  }
  if (searchQuery.value) {
    const q = searchQuery.value.toLowerCase();
    list = list.filter((f) => f.name.toLowerCase().includes(q));
  }
  return sortByMode(list, sortMode.value, (file) => file.name);
});

function selectFile(file: BgFile): void {
  if (selectedId.value === file.id) return;
  selectedId.value = file.id;
}

function toggleCategoryChip(id: string): void {
  const next = new Set(selectedCategoryIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedCategoryIds.value = next;
}

function getCategoryName(id: string): string {
  return categories.value.find((c) => c.id === id)?.name || "";
}

function getCategory(id: string) {
  return categories.value.find((c) => c.id === id) || null;
}

function getCategoryColor(id: string): string {
  return categories.value.find((c) => c.id === id)?.color || "transparent";
}

async function moveFileToCategory(file: BgFile, categoryId: string): Promise<void> {
  if (file.categoryId === categoryId) return;
  if (categoryId && !categories.value.some((category) => category.id === categoryId)) return;

  const previous = file.categoryId;
  file.categoryId = categoryId;
  try {
    await saveFile(file);
  } catch (error) {
    file.categoryId = previous;
    throw error;
  }

  const categoryName = categoryId ? getCategoryName(categoryId) : tm("uncategorized");
  $snackbar.show(t("moved_to_category", { category: categoryName }));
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
} = useCategoryDrag<BgFile>({
  source: "background_projection",
  findItem: (id) => files.value.find((file) => file.id === id) || null,
  canDrop: (file, categoryId) =>
    file.categoryId !== categoryId &&
    (!categoryId || categories.value.some((category) => category.id === categoryId)),
  assign: moveFileToCategory,
});

const { orderTargetId, onCardOrderDragOver, onCardOrderDragLeave, onCardOrderDrop } =
  useCardReorder<BgFile>({
    enabled: () => sortMode.value === "custom",
    draggingId,
    items: files,
    save: saveFile,
  });

function onCardClick(file: BgFile): void {
  if (shouldSuppressClick(file.id)) return;
  void playFile(file);
}

function onCategoryChipClick(categoryId: string): void {
  if (shouldSuppressCategoryClick(categoryId)) return;
  toggleCategoryChip(categoryId);
}

function addItemsToCategory(categoryId: string): void {
  pendingDropFiles.value = [];
  selectCategoryForImport(categoryId);
}

function editCategoryFromChip(categoryId: string): void {
  const category = categories.value.find((item) => item.id === categoryId);
  if (!category) return;
  // Abre só o formulário de edição; abrir também o gerenciador deixava dois
  // diálogos sobrepostos e o primeiro clique caía no backdrop do de baixo.
  categoryManagerRef.value?.openEditCategory(category);
}

async function handleSaveCategory(cat: BgCategory): Promise<void> {
  saving.value = true;
  try {
    const isNew = !categories.value.some((c) => c.id === cat.id);
    await saveCategory(cat);
    categories.value = await loadCategories();
    // Criar só acrescenta a nova ao filtro; editar preserva o filtro atual.
    selectedCategoryIds.value = nextCategorySelection(selectedCategoryIds.value, cat.id, isNew);
  } finally {
    saving.value = false;
  }
}

async function handleDeleteCategory(id: string): Promise<void> {
  await deleteCategoryById(id);
  categories.value = await loadCategories();
  selectedCategoryIds.value = new Set([...selectedCategoryIds.value].filter((cid) => cid !== id));
}

function getFileType(ext: string): "image" | "video" | null {
  if (IMAGE_EXT.includes(ext)) return "image";
  if (VIDEO_EXT.includes(ext)) return "video";
  return null;
}

function fileBadge(file: BgFile): string {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (ext === "gif") return "GIF";
  if (file.type === "video") return "VIDEO";
  return "IMG";
}

// Hover preview
function onHoverStart(file: BgFile): void {
  if (file.type !== "video") return;
  onHoverEnd();
  hoverTimer = setTimeout(() => {
    hoverFile.value = file;
  }, 1000);
}

function onHoverEnd(): void {
  if (hoverTimer) {
    clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverFile.value = null;
}

// File add
let pendingCategoryId = ref<string | null>(null);
const pendingDropFiles = ref<File[]>([]);

async function addFiles(): Promise<void> {
  // Sem categoria é sempre uma opção — não bloqueia mais sem categorias.
  showCategorySelect.value = true;
}

function triggerFilePick(): void {
  const api = Platform.api as LouvorjaApi | null;
  if (Platform.isDesktop && api?.storage?.chooseFile) {
    api.storage.chooseFile().then((result) => {
      if (!result) return;
      const paths = Array.isArray(result) ? result : [result];
      for (const rawPath of paths) {
        importFilePath(rawPath).catch((error) => {
          if (!reportLocalFileFailure(error, [rawPath])) {
            console.error("[background_projection] import falhou:", error);
          }
        });
      }
    });
  } else {
    fileInput.value?.click();
  }
}

function selectCategoryForImport(catId: string): void {
  pendingCategoryId.value = catId;
  showCategorySelect.value = false;

  if (pendingDropFiles.value.length) {
    const files = [...pendingDropFiles.value];
    pendingDropFiles.value = [];
    for (const f of files) {
      const filePath = isHeic(f.name, f.type) ? "" : localPathOf(f);
      const pending = filePath ? importFilePath(filePath) : importFileBlob(f);
      pending.catch((error) => {
        if (!reportLocalFileFailure(error, [f.name])) console.error(error);
      });
    }
    return;
  }
  triggerFilePick();
}

async function importFilePath(rawPath: string): Promise<void> {
  const name = rawPath.split("/").pop() || rawPath.split("\\").pop() || rawPath;
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const fileType = getFileType(ext);
  if (!fileType || pendingCategoryId.value == null) return;
  // HEIC escolhido pelo diálogo do desktop: converte antes de copiar.
  if (isHeic(name)) {
    const response = await fetchWithTimeout($path.media(rawPath), {
      timeout: NET_TIMEOUT.MEDIA,
      source: "file",
    });
    const raw = await response.blob();
    return importFileBlob(new File([raw], name, { type: raw.type || "image/heic" }));
  }
  const id = crypto.randomUUID();
  const stored = await storeLibraryPath("background-projection", id, rawPath);
  const file: BgFile = {
    id,
    name,
    path: stored.path,
    type: fileType,
    categoryId: pendingCategoryId.value,
    addedAt: Date.now(),
    size: stored.size,
    mime: mimeForName(name),
    ...(stored.sha256 ? { sha256: stored.sha256 } : {}),
  };
  if (fileType === "image") file.thumb = buildThumbPath(stored.path);
  await saveFile(file);
  files.value.unshift(file);
  // Garante que o chip "Sem categoria" fique ativo ao adicionar sem categoria.
  if (pendingCategoryId.value === UNCATEGORIZED_ID) {
    selectedCategoryIds.value.add(UNCATEGORIZED_ID);
  }
  if (fileType === "video" && Platform.isDesktop) {
    const url = resolvePath(stored.path);
    generateVideoThumbnail(url).then((thumb) => {
      if (thumb) {
        file.thumb = thumb;
        saveFile(file);
      }
    });
  }
}

async function importFileBlob(f: File): Promise<void> {
  if (pendingCategoryId.value == null) return;
  // HEIC/HEIF não decodifica no Chromium — converte para JPEG antes.
  let workFile = f;
  if (isHeic(f.name, f.type)) {
    try {
      const converted = await ensureRenderableImage(f.name, f);
      workFile = new File([converted.blob], converted.name, {
        type: converted.blob.type || "image/jpeg",
      });
    } catch (e) {
      console.warn("[background_projection] falha ao converter HEIC:", e);
    }
  }
  const fileType = workFile.type.startsWith("image/")
    ? "image"
    : workFile.type.startsWith("video/")
      ? "video"
      : null;
  if (!fileType) return;
  const id = crypto.randomUUID();
  // Persiste os bytes do arquivo CONVERTIDO — gravar o HEIC cru quebraria
  // thumb e projeção após reiniciar (Chromium não decodifica HEIC).
  const stored = await storeLibraryStream({
    kind: "background-projection",
    recordId: id,
    name: workFile.name,
    size: workFile.size,
    open: async () => workFile.stream() as ReadableStream<Uint8Array>,
  });
  const path = stored.mode === "path" ? stored.path : URL.createObjectURL(stored.data);
  const file: BgFile = {
    id,
    name: workFile.name,
    path,
    type: fileType,
    categoryId: pendingCategoryId.value,
    addedAt: Date.now(),
    size: stored.size,
    mime: workFile.type || mimeForName(workFile.name),
    ...(stored.mode === "blob" ? { data: stored.data } : {}),
    ...(stored.mode === "path" && stored.sha256 ? { sha256: stored.sha256 } : {}),
  };
  if (fileType === "image") file.thumb = stored.mode === "path" ? buildThumbPath(path) : path;
  if (stored.mode === "blob") createdObjectUrls.set(id, path);
  await saveFile(file);
  files.value.unshift(file);
  // Garante que o chip "Sem categoria" fique ativo ao adicionar sem categoria.
  if (pendingCategoryId.value === UNCATEGORIZED_ID) {
    selectedCategoryIds.value.add(UNCATEGORIZED_ID);
  }
  if (fileType === "video") {
    generateVideoThumbnail(path).then((thumb) => {
      if (thumb) {
        file.thumb = thumb;
        saveFile(file);
      }
    });
  }
}

async function onFilesSelected(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  if (!input.files?.length) return;
  const selected = Array.from(input.files);
  input.value = "";
  for (const f of selected) {
    try {
      const filePath = isHeic(f.name, f.type) ? "" : localPathOf(f);
      if (filePath) {
        await importFilePath(filePath);
      } else {
        await importFileBlob(f);
      }
    } catch (error) {
      if (!reportLocalFileFailure(error, [f.name])) throw error;
    }
  }
}

// Drag & drop
const isDragOver = ref(false);
let dragCounter = 0;

function onDragEnter(e: DragEvent): void {
  if (hasMediaCategoryDrag(e.dataTransfer) || draggingId.value !== null) return;
  isDragOver.value = true;
  dragCounter++;
}

function onDragOver(e: DragEvent): void {
  if (hasMediaCategoryDrag(e.dataTransfer) || draggingId.value !== null) return;
  isDragOver.value = true;
}

function onDragLeave(e: DragEvent): void {
  if (hasMediaCategoryDrag(e.dataTransfer) || draggingId.value !== null) return;
  dragCounter--;
  if (dragCounter <= 0) {
    isDragOver.value = false;
    dragCounter = 0;
  }
}

async function onDrop(e: DragEvent): Promise<void> {
  if (hasMediaCategoryDrag(e.dataTransfer) || draggingId.value !== null) return;
  isDragOver.value = false;
  dragCounter = 0;
  const droppedFiles = e.dataTransfer?.files;
  if (!droppedFiles?.length) return;

  const valid: File[] = [];
  for (const f of Array.from(droppedFiles)) {
    const ext = f.name.split(".").pop()?.toLowerCase() || "";
    if (IMAGE_EXT.includes(ext) || VIDEO_EXT.includes(ext)) {
      valid.push(f);
    }
  }

  if (valid.length === 0) {
    Alert.error({ text: tm("alert_type_not_supported") });
    return;
  }

  if (valid.length < droppedFiles.length) {
    Alert.info({
      text: tm("alert_some_ignored", { count: valid.length, total: droppedFiles.length }),
    });
  }

  pendingDropFiles.value = valid;
  showCategorySelect.value = true;
}

// Projection
function getSelectedFile(): BgFile | null {
  return files.value.find((f) => f.id === selectedId.value) || null;
}

async function playFile(file: BgFile): Promise<void> {
  selectedId.value = file.id;
  await activateBackgroundProjection(file);
}

async function togglePlay(): Promise<void> {
  if (isPlaying.value) {
    await stop();
    return;
  }
  isPlaying.value = true;
  await openBackgroundProjectionWindows();
  $broadcast.send(BROADCAST_TYPE.BACKGROUND_PROJECTION, {
    active: false,
    epoch: nextBackgroundEpoch(),
  });
}

async function clearProjection(): Promise<void> {
  if (!isPlaying.value) return;
  selectedId.value = null;
  clearBackgroundProjection();
}

async function stop(): Promise<void> {
  selectedId.value = null;
  await stopBackgroundProjection();
}

// Ribbon actions
useBroadcastListener(BROADCAST_TYPE.MODULE_RIBBON_ACTION, (payload) => {
  const data = payload as { module?: string; action?: string; payload?: unknown } | null;
  if (data?.module !== ModuleEnum.BACKGROUND_PROJECTION) return;
  switch (data.action) {
    case "play":
      togglePlay();
      break;
    case "stop":
      stop();
      break;
    case "add_file":
      addFiles();
      break;
    case "manage_categories":
      showManageDialog.value = true;
      break;
    case "clear":
      clearProjection();
      break;
  }
});

// Cleanup blob URLs on unmount
onBeforeUnmount(() => {
  for (const [id, url] of createdObjectUrls) {
    URL.revokeObjectURL(url);
  }
  createdObjectUrls.clear();
});

onMounted(async () => {
  categories.value = await loadCategories();
  selectedCategoryIds.value = new Set(categories.value.map((c) => c.id));
  files.value = await loadLibrary();
  if (uncategorizedCount.value > 0) selectedCategoryIds.value.add(UNCATEGORIZED_ID);
  for (const f of files.value) {
    if (f.path.startsWith("blob:")) {
      if (f.data && f.mime) {
        // Auto-cura: registros antigos podem ter HEIC cru persistido —
        // converte para JPEG, atualiza o registro e regrava.
        if (f.type === "image" && isHeic(f.name, f.mime)) {
          try {
            const converted = await ensureRenderableImage(
              f.name,
              new Blob([f.data], { type: f.mime })
            );
            f.data = converted.blob;
            f.mime = converted.blob.type || "image/jpeg";
            f.name = converted.name;
            await saveFile(f);
          } catch (e) {
            console.warn("[background_projection] auto-cura HEIC falhou:", e);
          }
        }
        const url = createObjectUrl(f.id, f.data, f.mime);
        f.path = url;
        if (f.type === "image") f.thumb = url;
      }
    }
    if (Platform.isDesktop && f.type === "image" && !f.thumb && isManagedLibraryPath(f.path)) {
      f.thumb = buildThumbPath(f.path);
    }
  }
});
</script>

<style scoped>
.bg-module-container {
  min-width: 700px;
  min-height: 400px;
}

.bg-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}
.bg-root--drag-over {
  outline: 2px dashed var(--lj-ui-accent);
  outline-offset: -2px;
}

/* ── Barra de filtros ── */
.bg-toolbar {
  display: flex;
  align-items: center;
  gap: var(--lj-space-5);
  padding: var(--lj-space-4) var(--lj-space-6);
  flex-shrink: 0;
}

/* ── Chips de categoria ──
   O desenho é o CategoryChip compartilhado; aqui fica só o espaçamento da
   faixa que agrupa os chips. */
.bg-workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.bg-workspace--sidebar {
  flex-direction: row;
}
.bg-content {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.bg-category-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--lj-space-3);
  padding: var(--lj-space-4) var(--lj-space-6);
  flex-shrink: 0;
}
.bg-category-chips--sidebar {
  flex-direction: column;
  flex-wrap: nowrap;
  width: 224px;
  min-width: 200px;
  height: 100%;
  min-height: 0;
  padding: var(--lj-space-4) var(--lj-space-2) var(--lj-space-4) var(--lj-space-3);
  border-right: 1px solid var(--lj-surface-border);
  overflow: hidden;
}

/* ── Grade da biblioteca ── */
.bg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: var(--lj-space-4);
  padding: var(--lj-space-5);
  overflow-y: auto;
  flex: 1;
  /* Sem `min-height: 0` a grade não encolhe abaixo do conteúdo e não rola;
     `max-content` impede as linhas de serem espremidas para caber na tela. */
  min-height: 0;
  grid-auto-rows: max-content;
  align-content: start;
}
.bg-grid-item {
  position: relative;
  cursor: grab;
  overflow: hidden;
  background: color-mix(
    in srgb,
    var(--card-category-color, transparent) 14%,
    var(--lj-surface-bg-soft)
  );
  border-radius: var(--lj-radius-lg);
  transition:
    opacity var(--lj-transition-fast),
    transform var(--lj-transition-fast);
  -webkit-touch-callout: none;
  user-select: none;
}

.bg-grid-item:hover .bg-grid-thumb {
  border-color: var(--lj-ui-accent);
}
.bg-grid-thumb {
  display: block;
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  padding: 0;
  overflow: hidden;
  background: var(--lj-color-projection-bg);
  border: 2px solid transparent;
  border-radius: var(--lj-radius-md);
  cursor: pointer;
  outline: none;
  transition:
    border-color var(--lj-transition-normal),
    box-shadow var(--lj-transition-normal);
}
.bg-grid-thumb:focus-visible {
  box-shadow: var(--lj-ui-focus);
}
.bg-grid-thumb--selected {
  border-color: var(--lj-ui-accent);
  box-shadow: 0 0 0 2px var(--lj-ui-accent-soft);
}
/* Véu claro sobre a miniatura marcada — o "check" precisa de contraste sobre
   qualquer imagem. */
.bg-grid-thumb--selected::after {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--lj-white-alpha-50);
  pointer-events: none;
}
.bg-grid-thumb--selected .bg-grid-check {
  display: flex;
}
.bg-grid-thumb--playing {
  border-color: var(--lj-success);
}
.bg-grid-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.bg-grid-icon {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--lj-white-alpha-25);
}
.bg-grid-badge {
  position: absolute;
  top: var(--lj-space-2);
  right: var(--lj-space-2);
  font-size: var(--lj-text-xs);
  font-weight: var(--lj-weight-bold);
  background: var(--lj-black-alpha-75);
  color: var(--lj-white);
  padding: var(--lj-space-1) var(--lj-space-3);
  border-radius: var(--lj-radius-sm);
  letter-spacing: 0.5px;
  line-height: 1.4;
}
.bg-grid-playing {
  position: absolute;
  bottom: var(--lj-space-2);
  right: var(--lj-space-2);
  display: flex;
}
.bg-grid-playing__icon {
  color: var(--lj-white);
}
.bg-grid-check {
  position: absolute;
  bottom: var(--lj-space-2);
  left: var(--lj-space-2);
  display: none;
  filter: drop-shadow(0 1px 3px var(--lj-black-alpha-40));
}
.bg-grid-check__icon {
  color: var(--lj-success);
}
.bg-grid-name {
  padding: var(--lj-space-2) var(--lj-space-3);
  font-size: var(--lj-text-sm);
  color: var(--lj-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bg-grid-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0;
  padding: 0 var(--lj-space-1) var(--lj-space-2);
  opacity: 0;
  transition: opacity var(--lj-transition-normal);
}
.bg-grid-item:hover .bg-grid-actions,
.bg-grid-item:focus-within .bg-grid-actions {
  opacity: 1;
}
/* O seletor é composto de propósito: `.lj-btn--ghost:hover` do primitivo tem a
   mesma especificidade de uma classe isolada com escopo, e o desempate por
   ordem de injeção não é garantido. */
.bg-grid-actions .bg-grid-actions__danger:hover {
  color: var(--lj-danger);
}

/* ── Biblioteca vazia ── */
.bg-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  padding: var(--lj-space-7);
}

/* ── Diálogo de renomear ── */
.bg-rename-field {
  margin-top: var(--lj-space-5);
}

/* ── Diálogo de escolha de categoria ──
   Lista de opções: sem primitivo de lista no catálogo, é markup próprio com
   os mesmos tokens de superfície e foco dos demais controles. */
.bg-catlist {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-1);
}
.bg-catlist__item {
  display: flex;
  align-items: center;
  gap: var(--lj-space-5);
  width: 100%;
  padding: var(--lj-space-4) var(--lj-space-5);
  border: none;
  border-radius: var(--lj-radius-sm);
  background: transparent;
  color: var(--lj-text);
  font-family: inherit;
  font-size: var(--lj-text-base);
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: background var(--lj-transition-fast);
}
.bg-catlist__item:hover {
  background: var(--lj-surface-bg-hover);
}
.bg-catlist__item:focus-visible {
  box-shadow: var(--lj-ui-focus);
}
.bg-catlist__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
}
.bg-catlist__img {
  width: 24px;
  height: 24px;
  object-fit: contain;
}
.bg-catlist__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bg-file-input {
  display: none;
}

@media (max-width: 600px) {
  .bg-module-container {
    min-width: 0;
    min-height: 0;
    max-width: 100%;
  }

  .bg-root {
    min-width: 0;
  }

  .bg-toolbar {
    min-width: 0;
    padding-inline: var(--lj-space-4);
  }

  .bg-toolbar :deep(.lj-tabs__trigger) {
    min-height: 44px;
  }

  .bg-category-chips {
    flex-wrap: nowrap;
    min-width: 0;
    padding-inline: var(--lj-space-4);
    overflow-x: auto;
    scrollbar-width: thin;
  }

  .bg-grid {
    min-height: 0;
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    grid-auto-rows: max-content;
    align-content: start;
  }

  .bg-grid-actions {
    opacity: 1;
  }

  .bg-grid-actions :deep(.lj-btn) {
    min-width: 44px;
    min-height: 44px;
    background: var(--lj-surface-bg-hover);
  }

  .bg-catlist__item {
    min-height: 44px;
  }
}
</style>
