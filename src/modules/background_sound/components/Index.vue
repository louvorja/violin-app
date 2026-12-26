<template>
  <ModuleContainer
    ref="moduleContainer"
    :manifest="manifest"
    :style="{ minWidth: isMobileWeb ? '0' : '500px' }"
    @close="stop"
  >
    <div
      class="bgm-root"
      :class="{ 'bgm-root--drag-over': isDragOver }"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent="onDragOver"
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
    >
      <div class="bgs-workspace" :class="{ 'bgs-workspace--sidebar': categoriesSidebarEffective }">
        <!-- Category chips: faixa no topo ou lateral esquerda -->
        <aside
          v-if="categories.length || uncategorizedCount > 0"
          class="bgs-chips"
          :class="{ 'bgs-chips--sidebar': categoriesSidebarEffective }"
        >
          <CategoryChipsBar
            :layout="categoriesSidebarEffective ? 'sidebar' : 'bar'"
            :title="tm('categories')"
            :categories="categories"
            :selected-ids="selectedCategoryIds"
            :uncategorized-label="tm('uncategorized')"
            :uncategorized-icon="ICONS.MUSIC.NOTE_OUTLINE"
            :uncategorized-color="UNCATEGORIZED_COLOR"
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
        <!-- Audio cards grid -->
        <div v-if="visibleFiles.length" class="bgs-audio-grid">
          <LjContextMenu
            v-for="item in visibleFiles"
            :key="item.file.id"
            :items="fileMenuItems(item.file)"
          >
            <div
              class="bgs-audio-card"
              :class="{ 'lj-u-order-target': orderTargetId === item.file.id }"
              :style="{ '--card-color': item.color }"
              draggable="true"
              @click="onCardClick(item)"
              @dragstart="onCardDragStart($event, item.file)"
              @dragend="onCardDragEnd"
              @dragover="onCardOrderDragOver($event, item.file.id)"
              @dragleave="onCardOrderDragLeave($event, item.file.id)"
              @drop="onCardOrderDrop($event, item.file.id)"
              @touchstart.passive="onCardTouchStart($event, item.file)"
            >
              <div class="bgs-audio-card-top">
                <div class="bgs-audio-card-play" data-no-category-drag @dragstart.stop.prevent>
                  <LjButton
                    size="lg"
                    variant="ghost"
                    icon-only
                    :icon="isCurrentPlaying(item.file.id) ? ICONS.PLAYER.PAUSE : ICONS.PLAYER.PLAY"
                    :aria-label="isCurrentPlaying(item.file.id) ? tm('pause') : tm('play')"
                    @click.stop="toggleFile(item.file)"
                  />
                </div>
                <div class="bgs-audio-card-actions" data-no-category-drag @dragstart.stop.prevent>
                  <!-- Estrela = som padrão (o ponteiro único que o Apresentador inicia). -->
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    :icon="isDefault(item.file.id) ? ICONS.UI.STAR : ICONS.UI.STAR_OUTLINE"
                    :aria-label="isDefault(item.file.id) ? tm('unset_default') : tm('set_default')"
                    class="bgs-audio-card-star"
                    :class="{ 'is-default': isDefault(item.file.id) }"
                    @click.stop="toggleDefault(item.file.id)"
                  />
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    :icon="ICONS.ACTIONS.EDIT"
                    :aria-label="tm('edit_audio')"
                    @click.stop="openEditFile(item)"
                  />
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    :icon="ICONS.ACTIONS.CLOSE"
                    :aria-label="tm('remove_title')"
                    @click.stop="removeFile(item.categoryId, item.file)"
                  />
                </div>
              </div>
              <div class="bgs-audio-card-body">
                <span class="bgs-audio-card-name">{{ item.displayName }}</span>
                <div class="bgs-audio-card-footer">
                  <span class="bgs-audio-card-cat">
                    <LjIcon :icon="item.icon" :size="20" />
                    {{ item.categoryName }}
                  </span>
                  <span v-if="item.ext" class="bgs-audio-card-ext">{{ item.ext }}</span>
                </div>
              </div>
            </div>
          </LjContextMenu>
        </div>
        <div v-else class="bgs-empty">
          <LjEmpty
            :icon="ICONS.MUSIC.NO_AUDIO"
            :title="categories.length ? tm('no_files') : tm('no_categories')"
          />
        </div>
      </div>

      <!-- Category Manager -->
      <CategoryManagerDialog
        ref="categoryManagerRef"
        v-model="showManageDialog"
        v-model:categories-sidebar="categoriesSidebar"
        :categories="categories"
        :saving="saving"
        :module-id="'background_sound'"
        @save="handleSaveCategory"
        @delete="handleDeleteCategory"
      />

      <!-- Add audio dialog -->
      <LjDialog
        v-model="showAddAudioDialog"
        size="sm"
        :title="tm('add_audio')"
        :icon="ICONS.MEDIA.ADD"
      >
        <p class="bgs-dialog-hint">{{ tm("select_category") }}</p>
        <div class="bgs-cat-options">
          <button type="button" class="bgs-cat-option" @click="addAudioFiles(UNCATEGORIZED_ID)">
            <span class="bgs-cat-option-icon">
              <LjIcon :icon="ICONS.MUSIC.NOTE_OUTLINE" :size="28" />
            </span>
            <span class="bgs-cat-option-name">{{ tm("uncategorized") }}</span>
          </button>
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            class="bgs-cat-option"
            @click="addAudioFiles(cat.id)"
          >
            <span class="bgs-cat-option-icon">
              <LjIcon v-if="cat.iconType === 'icon'" :icon="cat.icon" :size="28" />
              <img v-else :src="cat.icon" class="bgs-cat-option-img" alt="" />
            </span>
            <span class="bgs-cat-option-name">{{ cat.name }}</span>
          </button>
        </div>

        <template #footer>
          <LjButton size="sm" @click="showAddAudioDialog = false">{{ tm("close") }}</LjButton>
        </template>
      </LjDialog>

      <!-- Edit file dialog -->
      <LjDialog v-model="showEditFileDialog" :title="tm('edit_audio')" :icon="ICONS.ACTIONS.EDIT">
        <LjField layout="column" :label="editingFileItem?.file.fileName">
          <LjInput
            v-model="editFileForm.name"
            :placeholder="editingFileItem?.file.fileName || ''"
          />
        </LjField>

        <LjField layout="column" :label="tm('select_category')">
          <LjSelect
            :model-value="editFileForm.categoryId"
            :items="editCategorySelectItems"
            item-label="title"
            @update:model-value="editFileForm.categoryId = String($event)"
          />
        </LjField>

        <input
          ref="editFileInput"
          type="file"
          accept="audio/*"
          class="bgs-file-input"
          @change="onEditFileSelected"
        />

        <div class="bgs-change-file">
          <LjButton
            variant="subtle"
            block
            :icon="ICONS.MUSIC.AUDIO"
            @click="editFileInput?.click()"
          >
            {{ editFileForm.newFile ? editFileForm.newFile.name : tm("change_file") }}
          </LjButton>
        </div>

        <LjCheckbox v-model="editFileForm.isDefault" :label="tm('default_checkbox')" />

        <template #footer>
          <LjButton size="sm" @click="cancelEditFile">{{ tm("cancel") }}</LjButton>
          <LjButton size="sm" variant="primary" @click="saveFileEdit">{{ tm("save") }}</LjButton>
        </template>
      </LjDialog>

      <!-- Hidden file input -->
      <input
        ref="fileInput"
        type="file"
        multiple
        accept="audio/*"
        class="bgs-file-input"
        @change="onAudioFilesSelected"
      />

      <CategoryDragGhost :ghost="touchGhost" :compact="dropTargetId !== null" />
    </div>
  </ModuleContainer>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { useViewport } from "@/composables/useViewport";
import { module as manifest } from "../manifest";
import { RIBBON_ACTION, runRibbonAction, type RibbonActionHandlers } from "../ribbonActions";
import ModuleContainer from "@/components/ModuleContainer.vue";
import { useBackgroundSound } from "@/composables/useBackgroundSound";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import Alert from "@/helpers/Alert";
import $snackbar from "@/helpers/Snackbar";
import {
  classifyLocalEnvironmentError,
  type LocalEnvironmentErrorKind,
} from "@/helpers/LocalEnvironmentErrors";
import {
  notifyLocalEnvironmentFailure,
  reportLocalFileFailure,
} from "@/helpers/LocalFailureNotice";
import { localPathOf } from "@/helpers/FilePath";
import { resolveBackgroundSoundPath } from "@/helpers/BackgroundSoundPath";
import { playDefaultBackgroundSound } from "@/helpers/BackgroundSoundPlayback";
import { ICONS } from "@/config/Icons";
import {
  LjButton,
  LjCheckbox,
  LjContextMenu,
  LjDialog,
  LjEmpty,
  LjField,
  LjIcon,
  LjInput,
  LjSelect,
  type LjMenuItem,
} from "@/components/ui";
import { AUDIO_EXT } from "@/constants/FileTypes";
import CategoryManagerDialog, { CategoryFileData } from "@/components/CategoryManagerDialog.vue";
import { nextCategorySelection } from "@/helpers/CategorySelection";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import { getSetting } from "@/helpers/SettingsStorage";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { MediaFile } from "@/types/Media";
import {
  storeLibraryPath,
  storeLibraryStream,
  removeLibraryFile,
  isManagedLibraryPath,
  exportLibraryFile,
  canExportLibraryFile,
} from "@/helpers/LibraryFiles";
import { blobOf, byteSize } from "@/helpers/Bytes";
import { mimeForName } from "@/helpers/Mime";
import { hasMediaCategoryDrag } from "@/helpers/MediaCategoryDrag";
import { useCategoryDrag } from "@/composables/useCategoryDrag";
import { useCardReorder } from "@/composables/useCardReorder";
import { useItemSortMode } from "@/composables/useItemSortMode";
import { useCategorySidebar } from "@/composables/useCategorySidebar";
import { sortByMode } from "@/helpers/ItemSort";
import CategoryDragGhost from "@/components/CategoryDragGhost.vue";
import CategoryChipsBar from "@/components/CategoryChipsBar.vue";

const { width: viewportWidth } = useViewport();
const isMobileWeb = computed(() => viewportWidth.value > 0 && viewportWidth.value <= 700);
const categoriesSidebar = useCategorySidebar(KEYS.MODULES.BACKGROUND_SOUND.CATEGORIES_SIDEBAR);
const categoriesSidebarEffective = computed(
  () => categoriesSidebar.value && !(viewportWidth.value > 0 && viewportWidth.value <= 900)
);

/* ------------------------------------------------------------------ */
/*  IDB Helpers                                                        */
/* ------------------------------------------------------------------ */

const STORE_CATEGORY = DB_TABLE.BACKGROUND_SOUND_CATEGORY;
const STORE_LIBRARY = DB_TABLE.BACKGROUND_SOUND_LIBRARY;

interface BgSoundFile extends MediaFile {
  categoryId: string;
  /** Ordem manual usada pelo seletor "Personalizada". */
  order?: number;
}

async function loadCategories(): Promise<CategoryFileData[]> {
  return (await $idb.getAll<CategoryFileData>(STORE_CATEGORY)).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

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

async function deleteCategoryRecord(id: string): Promise<void> {
  await $idb.del(STORE_CATEGORY, id);
}

async function loadLibrary(): Promise<BgSoundFile[]> {
  return (await $idb.getAll<BgSoundFile>(STORE_LIBRARY)).sort((a, b) =>
    (a.name || a.fileName).localeCompare(b.name || b.fileName)
  );
}

async function saveLibraryFile(file: BgSoundFile): Promise<void> {
  const plain: any = {
    id: String(file.id),
    categoryId: String(file.categoryId),
    name: String(file.name),
    fileName: String(file.fileName || file.name),
    path: String(file.path),
  };
  if (file.data && byteSize(file.data) > 0) {
    plain.data = file.data;
  }
  if (file.mime) plain.mime = String(file.mime);
  if (file.size) plain.size = file.size;
  if (file.sha256) plain.sha256 = file.sha256;
  if (file.order !== undefined) plain.order = file.order;
  await $idb.put(STORE_LIBRARY, plain);
}

async function deleteLibraryFile(id: string): Promise<void> {
  await $idb.del(STORE_LIBRARY, id);
}

async function getFilesByCategory(categoryId: string): Promise<BgSoundFile[]> {
  const all = await loadLibrary();
  return all.filter((f) => f.categoryId === categoryId);
}

/* ------------------------------------------------------------------ */
/*  Module helpers                                                     */
/* ------------------------------------------------------------------ */

const moduleContainer = ref<{
  tm(_key: string, _named?: Record<string, unknown>): string;
  t?(_key: string, _named?: Record<string, unknown>): string;
} | null>(null);
const tm = (key: string, named?: Record<string, unknown>): string =>
  moduleContainer.value?.tm(key, named as any) || key;
const t = (key: string, named?: Record<string, unknown>): string =>
  moduleContainer.value?.t?.(key, named as any) || key;

/* ------------------------------------------------------------------ */
/*  State                                                              */
/* ------------------------------------------------------------------ */

const categories = ref<CategoryFileData[]>([]);
const libraryFiles = ref<BgSoundFile[]>([]);
const selectedCategoryIds = ref(new Set<string>());

/** Id virtual dos arquivos adicionados sem categoria. */
const UNCATEGORIZED_ID = "";

/**
 * Cor do chip virtual "Sem categoria". É dado, não token de tema: as demais
 * cores de chip vêm do cadastro da categoria, e esta ocupa o mesmo lugar.
 */
const UNCATEGORIZED_COLOR = "#607d8b";

function categoryCount(categoryId: string): number {
  return libraryFiles.value.filter((file) => (file.categoryId || "") === categoryId).length;
}

const uncategorizedCount = computed(() => {
  const ids = new Set(categories.value.map((c) => c.id));
  return libraryFiles.value.filter((f) => !f.categoryId || !ids.has(f.categoryId)).length;
});

function selectAllCategoriesAndUncategorized(): void {
  const next = new Set(categories.value.map((c) => c.id));
  if (uncategorizedCount.value > 0) next.add(UNCATEGORIZED_ID);
  selectedCategoryIds.value = next;
}
const showManageDialog = ref(false);
const categoryManagerRef = ref<{
  openEditCategory: (_category: CategoryFileData) => void;
} | null>(null);
const sortMode = useItemSortMode(KEYS.MODULES.BACKGROUND_SOUND.SORT_MODE);
const sortOptions = computed(() => [
  { value: "custom" as const, label: t("components.category_bar.custom") },
  { value: "alpha_asc" as const, label: t("components.category_bar.alpha_asc") },
  { value: "alpha_desc" as const, label: t("components.category_bar.alpha_desc") },
]);
const showAddAudioDialog = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const saving = ref(false);
const bg = useBackgroundSound();
const pendingAudioFiles = ref<MediaFile[]>([]);
let pendingCategoryId: string | null = null;
const pendingDropFiles = ref<File[]>([]);
const isDragOver = ref(false);
let dragCounter = 0;

const showEditFileDialog = ref(false);
const editingFileItem = ref<{ file: MediaFile; categoryId: string } | null>(null);
const editFileForm = ref<{
  name: string;
  fileName: string;
  newFile: File | null;
  categoryId: string;
  isDefault: boolean;
}>({
  name: "",
  fileName: "",
  newFile: null,
  categoryId: "",
  isDefault: false,
});
const editFileInput = ref<HTMLInputElement | null>(null);

/* ------------------------------------------------------------------ */
/*  Settings via SettingsStorage (IndexedDB)                            */
/* ------------------------------------------------------------------ */

const SETTINGS_ID = "background_sound";

interface BgSettings {
  fadeIn: number;
  fadeOut: number;
  autoPause: boolean;
  repeat: boolean;
}

const BGS_DEFAULTS: BgSettings = {
  fadeIn: 3000,
  fadeOut: 3000,
  autoPause: true,
  repeat: false,
};

let cachedSettings: BgSettings = { ...BGS_DEFAULTS };

async function loadSettings(): Promise<void> {
  const s = await getSetting<BgSettings & { id: string }>(SETTINGS_ID);
  cachedSettings = s ? { ...BGS_DEFAULTS, ...s } : { ...BGS_DEFAULTS };
}

const isMuted = ref(false);
const previousVolume = ref(50);

/* ------------------------------------------------------------------ */
/*  Computed                                                           */
/* ------------------------------------------------------------------ */

const AUDIO_FILE_RE = /\.(mp3|wav|ogg|flac|m4a|aac|wma|opus|webm)$/i;

const visibleFiles = computed(() => {
  const result: {
    file: BgSoundFile;
    categoryId: string;
    categoryName: string;
    color: string;
    icon: string;
    displayName: string;
    ext: string;
  }[] = [];
  const catById = new Map(categories.value.map((c) => [c.id, c]));
  const selected = selectedCategoryIds.value;

  for (const f of sortByMode(libraryFiles.value, sortMode.value, soundDisplayName)) {
    const cat = catById.get(f.categoryId);
    // Sem categoria (ou categoria removida): aparece apenas no chip virtual.
    if (!cat) {
      if (!selected.has(UNCATEGORIZED_ID)) continue;
      result.push({
        file: f,
        categoryId: UNCATEGORIZED_ID,
        categoryName: tm("uncategorized"),
        color: UNCATEGORIZED_COLOR,
        icon: ICONS.MUSIC.NOTE_OUTLINE,
        displayName: soundDisplayName(f),
        ext: f.fileName.match(AUDIO_FILE_RE)?.[1]?.toUpperCase() || "",
      });
      continue;
    }
    if (!selected.has(cat.id)) continue;
    const extMatch = f.fileName.match(AUDIO_FILE_RE);
    result.push({
      file: f,
      categoryId: cat.id,
      categoryName: cat.name,
      color: cat.color,
      icon: categoryIcon(f),
      displayName: soundDisplayName(f),
      ext: extMatch ? extMatch[1].toUpperCase() : "",
    });
  }
  return result;
});

function soundDisplayName(file: BgSoundFile): string {
  const ext = file.fileName.match(AUDIO_FILE_RE);
  return file.name || (ext ? file.fileName.replace(AUDIO_FILE_RE, "") : file.fileName);
}

function categoryIcon(file: BgSoundFile): string {
  const cat = categories.value.find((c) => c.id === file.categoryId);
  if (!cat) return ICONS.MUSIC.NOTE_OUTLINE;
  return cat.iconType === "icon" ? cat.icon : ICONS.MUSIC.MUSIC;
}

async function moveFileToCategory(file: BgSoundFile, categoryId: string): Promise<void> {
  if ((file.categoryId || "") === categoryId) return;
  if (categoryId && !categories.value.some((category) => category.id === categoryId)) return;

  const previous = file.categoryId;
  file.categoryId = categoryId;
  try {
    await saveLibraryFile(file);
  } catch (error) {
    file.categoryId = previous;
    throw error;
  }

  const category = categoryId
    ? categories.value.find((item) => item.id === categoryId)?.name || ""
    : tm("uncategorized");
  $snackbar.show(t("moved_to_category", { category }));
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
} = useCategoryDrag<BgSoundFile>({
  source: "background_sound",
  findItem: (id) => libraryFiles.value.find((file) => file.id === id) || null,
  canDrop: (file, categoryId) =>
    (file.categoryId || "") !== categoryId &&
    (!categoryId || categories.value.some((category) => category.id === categoryId)),
  assign: moveFileToCategory,
  label: soundDisplayName,
  icon: categoryIcon,
});

const { orderTargetId, onCardOrderDragOver, onCardOrderDragLeave, onCardOrderDrop } =
  useCardReorder<BgSoundFile>({
    enabled: () => sortMode.value === "custom",
    draggingId,
    items: libraryFiles,
    save: saveLibraryFile,
  });

function onCardClick(item: { file: BgSoundFile }): void {
  if (shouldSuppressClick(item.file.id)) return;
  toggleFile(item.file);
}

function onCategoryChipClick(categoryId: string): void {
  if (shouldSuppressCategoryClick(categoryId)) return;
  toggleCategoryChip(categoryId);
}

function addItemsToCategory(categoryId: string): void {
  pendingCategoryId = categoryId;
  pendingDropFiles.value = [];
  fileInput.value?.click();
}

function editCategoryFromChip(categoryId: string): void {
  const category = categories.value.find((item) => item.id === categoryId);
  if (!category) return;
  // Abre só o formulário de edição; abrir também o gerenciador deixava dois
  // diálogos sobrepostos e o primeiro clique caía no backdrop do de baixo.
  categoryManagerRef.value?.openEditCategory(category);
}

const editCategorySelectItems = computed(() => [
  { title: tm("uncategorized"), value: UNCATEGORIZED_ID },
  ...categories.value.map((c) => ({ title: c.name, value: c.id })),
]);

const volumeIcon = computed(() => {
  const v = bg.volume.value;
  if (v <= 0 || isMuted.value) return ICONS.PLAYER.VOLUME_MUTE;
  if (v <= 20) return ICONS.PLAYER.VOLUME_LOW;
  if (v <= 50) return ICONS.PLAYER.VOLUME_MEDIUM;
  return ICONS.PLAYER.VOLUME_HIGH;
});

/* ------------------------------------------------------------------ */
/*  Category form                                                      */
/* ------------------------------------------------------------------ */

function openManageCategories(): void {
  showManageDialog.value = true;
  selectAllCategoriesAndUncategorized();
}

function toggleCategoryChip(id: string): void {
  const next = new Set(selectedCategoryIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedCategoryIds.value = next;
}

async function handleSaveCategory(cat: CategoryFileData): Promise<void> {
  saving.value = true;
  try {
    const isNew = !categories.value.some((c) => String(c.id) === String(cat.id));
    await saveCategoryRecord(cat);
    categories.value = await loadCategories();
    selectedCategoryIds.value = nextCategorySelection(
      selectedCategoryIds.value,
      String(cat.id),
      isNew
    );
  } finally {
    saving.value = false;
  }
}

async function handleDeleteCategory(id: string): Promise<void> {
  const cat = categories.value.find((c) => c.id === id);
  if (!cat) return;
  const catFiles = await getFilesByCategory(id);
  if (bg.currentFile.value && catFiles.some((f) => f.id === bg.currentFile.value?.id)) {
    bg.stop();
  }
  // Remove todos os arquivos da categoria (registro e cópia no acervo)
  for (const f of catFiles) {
    if (isManagedLibraryPath(f.path)) await removeLibraryFile(f.path);
    await deleteLibraryFile(f.id);
  }
  await deleteCategoryRecord(id);
  categories.value = await loadCategories();
  selectedCategoryIds.value = new Set([...selectedCategoryIds.value].filter((cid) => cid !== id));
}

/* ------------------------------------------------------------------ */
/*  Drag & drop                                                        */
/* ------------------------------------------------------------------ */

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
    if (AUDIO_EXT.includes(ext)) {
      valid.push(f);
    }
  }

  if (valid.length === 0) {
    Alert.error({
      title: tm("add_audio"),
      text: tm("unsupported_file_type"),
    });
    return;
  }

  if (valid.length < droppedFiles.length) {
    Alert.info({
      title: tm("add_audio"),
      text: tm("partial_files_supported", { valid: valid.length, total: droppedFiles.length }),
    });
  }

  pendingDropFiles.value = valid;
  showAddAudioDialog.value = true;
}

/* ------------------------------------------------------------------ */
/*  File management                                                   */
/* ------------------------------------------------------------------ */

function openAddAudioMenu(): void {
  // Sem categoria é sempre uma opção — não bloqueia mais sem categorias.
  showAddAudioDialog.value = true;
}

async function addAudioFiles(categoryId: string): Promise<void> {
  pendingCategoryId = categoryId;
  showAddAudioDialog.value = false;

  await nextTick();

  if (pendingDropFiles.value.length) {
    const files = [...pendingDropFiles.value];
    pendingDropFiles.value = [];
    await addFiles(files, categoryId);
    return;
  }

  fileInput.value?.click();
}

async function addFileRecord(f: File, categoryId: string): Promise<BgSoundFile> {
  const filePath = localPathOf(f);
  const fileId = crypto.randomUUID();
  const stored = filePath
    ? await storeLibraryPath("background-sound", fileId, filePath)
    : await storeLibraryStream({
        kind: "background-sound",
        recordId: fileId,
        name: f.name,
        size: f.size,
        open: async () => f.stream() as ReadableStream<Uint8Array>,
      });
  const bgFile: BgSoundFile = {
    id: fileId,
    name: "",
    fileName: f.name,
    path: stored.mode === "path" ? stored.path : URL.createObjectURL(stored.data),
    categoryId,
    size: stored.size,
    mime: f.type || mimeForName(f.name, "audio/mpeg"),
    ...(stored.mode === "blob" ? { data: stored.data } : {}),
    ...(stored.mode === "path" && stored.sha256 ? { sha256: stored.sha256 } : {}),
  };
  await saveLibraryFile(bgFile);
  return bgFile;
}

/**
 * Adiciona os arquivos um a um. Um arquivo ilegível (aberto em outro programa,
 * movido depois de escolhido, só-online no OneDrive) não derruba o lote: os
 * demais entram e o operador recebe a lista do que ficou de fora.
 */
async function addFiles(files: File[], categoryId: string): Promise<void> {
  const localFailures = new Map<LocalEnvironmentErrorKind, string[]>();
  const unexpectedFailures: string[] = [];

  for (const f of files) {
    try {
      await addFileRecord(f, categoryId);
    } catch (error) {
      const kind = classifyLocalEnvironmentError(error);
      if (kind) {
        console.warn("[background_sound] arquivo não adicionado:", f.name, error);
        localFailures.set(kind, [...(localFailures.get(kind) ?? []), f.name]);
      } else {
        console.error("[background_sound] falha ao adicionar arquivo:", error);
        unexpectedFailures.push(f.name);
      }
    }
  }

  // Sempre recarrega: os arquivos que entraram antes de uma falha precisam aparecer.
  libraryFiles.value = await loadLibrary();
  rebuildAllBlobUrls(libraryFiles.value);
  // Garante que o chip "Sem categoria" fique ativo quando o arquivo for
  // adicionado sem categoria — senão ele não aparece na lista.
  selectAllCategoriesAndUncategorized();

  for (const [kind, names] of localFailures) notifyLocalEnvironmentFailure(kind, names);
  if (unexpectedFailures.length) {
    Alert.error({
      title: tm("add_audio"),
      text: tm("add_failed_unexpected", { names: unexpectedFailures.join(", ") }),
    });
  }
}

async function onAudioFilesSelected(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  if (!input.files?.length) return;
  const files = Array.from(input.files);
  input.value = "";
  await addFiles(files, pendingCategoryId!);
}

async function removeFile(categoryId: string, file: MediaFile): Promise<void> {
  Alert.yesno(
    { title: tm("remove_title"), text: tm("remove_confirm", { name: file.name || file.fileName }) },
    () => doRemove(file.id)
  );
}

async function doRemove(fileId: string): Promise<void> {
  if (bg.currentFile.value?.id === fileId) bg.stop();
  const record = libraryFiles.value.find((f) => f.id === fileId);
  if (record && isManagedLibraryPath(record.path)) await removeLibraryFile(record.path);
  await deleteLibraryFile(fileId);
  const defaultKey = KEYS.MODULES.BACKGROUND_SOUND.DEFAULT_ID;
  if (String($userdata.get(defaultKey, "")) === fileId) $userdata.set(defaultKey, "");
  libraryFiles.value = await loadLibrary();
  rebuildAllBlobUrls(libraryFiles.value);
}

/**
 * Menu do botão direito no card: exportar o áudio do acervo para onde o
 * operador escolher. Sem cópia gerenciada o item fica desabilitado.
 */
function fileMenuItems(file: MediaFile): LjMenuItem[] {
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
async function exportFile(file: MediaFile): Promise<void> {
  const result = await exportLibraryFile(file.path, file.name, file.data);
  if (result.ok) {
    $snackbar.success(tm("export_saved"));
  } else if (result.error !== "cancelled") {
    $snackbar.error(tm("export_failed"));
  }
}

/** Som marcado como padrão (user_data) — mesma chave do edit e da ribbon. */
const defaultSoundId = computed(() =>
  String($userdata.get(KEYS.MODULES.BACKGROUND_SOUND.DEFAULT_ID, "") ?? "")
);

function isDefault(fileId: string): boolean {
  return !!fileId && defaultSoundId.value === fileId;
}

/** Estrela alterna: marcar este (substitui o anterior) ou desmarcar (se é o atual). */
function toggleDefault(fileId: string): void {
  $userdata.set(KEYS.MODULES.BACKGROUND_SOUND.DEFAULT_ID, isDefault(fileId) ? "" : fileId);
}

function openEditFile(item: { file: MediaFile; categoryId: string }): void {
  editingFileItem.value = item;
  editFileForm.value = {
    name: item.file.name,
    fileName: item.file.fileName,
    newFile: null,
    categoryId: item.categoryId,
    isDefault: String($userdata.get(KEYS.MODULES.BACKGROUND_SOUND.DEFAULT_ID, "")) === item.file.id,
  };
  showEditFileDialog.value = true;
}

function onEditFileSelected(e: Event): void {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) {
    editFileForm.value.newFile = file;
    editFileForm.value.fileName = file.name;
  }
  input.value = "";
}

async function saveFileEdit(): Promise<void> {
  if (!editingFileItem.value) return;
  const { file: originalFile } = editingFileItem.value;
  const storedFile = libraryFiles.value.find((f) => f.id === originalFile.id);
  if (!storedFile) return;

  // Lê o arquivo novo antes de tocar no registro: se falhar, a edição inteira
  // fica como estava e o diálogo continua aberto para escolher outro arquivo.
  const newFile = editFileForm.value.newFile;
  const newFilePath = newFile ? localPathOf(newFile) : "";
  let newStored: Awaited<ReturnType<typeof storeLibraryStream>> | null = null;
  if (newFile) {
    try {
      newStored = newFilePath
        ? await storeLibraryPath("background-sound", storedFile.id, newFilePath)
        : await storeLibraryStream({
            kind: "background-sound",
            recordId: storedFile.id,
            name: newFile.name,
            size: newFile.size,
            open: async () => newFile.stream() as ReadableStream<Uint8Array>,
          });
    } catch (error) {
      if (!reportLocalFileFailure(error, [newFile.name])) throw error;
      return;
    }
  }

  storedFile.name = editFileForm.value.name.trim();
  storedFile.categoryId = editFileForm.value.categoryId;

  if (newFile && newStored) {
    const oldPath = storedFile.path;
    storedFile.fileName = newFile.name;
    storedFile.path =
      newStored.mode === "path" ? newStored.path : URL.createObjectURL(newStored.data);
    storedFile.size = newStored.size;
    if (newStored.mode === "blob") {
      storedFile.data = newStored.data;
      storedFile.mime = newFile.type || mimeForName(newFile.name, "audio/mpeg");
    } else {
      delete storedFile.data;
      storedFile.mime = newFile.type || mimeForName(newFile.name, "audio/mpeg");
      if (newStored.sha256) storedFile.sha256 = newStored.sha256;
    }
    if (isManagedLibraryPath(oldPath) && oldPath !== storedFile.path) {
      await removeLibraryFile(oldPath);
    }
  }

  // Revoke old blob URL if any
  const urlKey = "file_" + storedFile.id;
  const oldUrl = createdObjectUrls.get(urlKey);
  if (oldUrl) URL.revokeObjectURL(oldUrl);
  createdObjectUrls.delete(urlKey);

  await saveLibraryFile(storedFile);

  // Som padrão = ponteiro único em user_data (marcar este substitui o anterior;
  // desmarcar só limpa se o ponteiro apontava para este arquivo).
  const defaultKey = KEYS.MODULES.BACKGROUND_SOUND.DEFAULT_ID;
  const atual = String($userdata.get(defaultKey, ""));
  if (editFileForm.value.isDefault) {
    $userdata.set(defaultKey, storedFile.id);
  } else if (atual === storedFile.id) {
    $userdata.set(defaultKey, "");
  }

  libraryFiles.value = await loadLibrary();
  rebuildAllBlobUrls(libraryFiles.value);
  showEditFileDialog.value = false;
  editingFileItem.value = null;
}

function cancelEditFile(): void {
  showEditFileDialog.value = false;
  editingFileItem.value = null;
}

const createdObjectUrls = new Map<string, string>();

/* ------------------------------------------------------------------ */
/*  Playback                                                           */
/* ------------------------------------------------------------------ */

/** A faixa é a que está no ar e tocando — decide o ícone do botão do card. */
function isCurrentPlaying(fileId: string): boolean {
  return bg.currentFile.value?.id === fileId && bg.isPlaying.value;
}

function toggleFile(file: MediaFile): void {
  if (bg.currentFile.value?.id === file.id && bg.isPlaying.value) {
    bg.toggleWithFade();
  } else {
    playFile(file);
  }
}

function playFile(file: MediaFile): void {
  const path = resolveFilePath(file);
  bg.playFile({ ...file, path }, bg.fadeInMs.value);
}

function resolveFilePath(file: MediaFile): string {
  if (file.path && !file.path.startsWith("blob:")) {
    return resolveBackgroundSoundPath({ path: file.path });
  }
  if (file.data && file.mime) {
    const existing = createdObjectUrls.get(file.id);
    if (existing) URL.revokeObjectURL(existing);
    const blob = new Blob([file.data], { type: file.mime });
    const url = URL.createObjectURL(blob);
    createdObjectUrls.set(file.id, url);
    return url;
  }
  return file.path;
}

function playRandom(cat: CategoryFileData): void {
  const catFiles = libraryFiles.value.filter((f) => f.categoryId === cat.id);
  if (!catFiles.length) return;
  const idx = Math.floor(Math.random() * catFiles.length);
  playFile(catFiles[idx]);
}

function playRandomFromVisible(): void {
  const files = visibleFiles.value;
  if (!files.length) return;
  const idx = Math.floor(Math.random() * files.length);
  playFile(files[idx].file);
}

/** "Tocar" da guia: alterna a faixa carregada; sem nenhuma, começa pelo som padrão. */
function toggleCurrent(): void {
  if (bg.currentFile.value) {
    bg.toggleWithFade();
    return;
  }
  void playDefault();
}

async function playDefault(): Promise<void> {
  const outcome = await playDefaultBackgroundSound();
  if (outcome === "missing") $snackbar.info(tm("no_default_sound"));
}

function stop(): void {
  bg.stopWithFade();
}

function stopImmediately(): void {
  bg.stop(0);
}

watch(
  () => bg.unplayableFile.value,
  (file) => {
    if (!file) return;
    bg.unplayableFile.value = null;
    Alert.info({
      title: tm("add_audio"),
      text: tm("file_not_playable", { name: file.name || file.fileName }),
    });
  }
);

function seekProgress(pct: number): void {
  bg.seek(pct);
}

function formatTime(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function toggleMute(): void {
  if (isMuted.value) {
    bg.setVolume(previousVolume.value);
    isMuted.value = false;
  } else {
    previousVolume.value = bg.volume.value;
    bg.setVolume(0);
    isMuted.value = true;
  }
}

/* ------------------------------------------------------------------ */
/*  Ribbon actions                                                     */
/* ------------------------------------------------------------------ */

const ribbonHandlers: RibbonActionHandlers = {
  [RIBBON_ACTION.PLAY]: toggleCurrent,
  [RIBBON_ACTION.STOP]: stop,
  [RIBBON_ACTION.STOP_IMMEDIATELY]: stopImmediately,
  [RIBBON_ACTION.PLAY_RANDOM]: playRandomFromVisible,
  [RIBBON_ACTION.ADD_AUDIO]: openAddAudioMenu,
  [RIBBON_ACTION.MANAGE_CATEGORIES]: () => {
    showManageDialog.value = true;
  },
};

useBroadcastListener(BROADCAST_TYPE.MODULE_RIBBON_ACTION, (payload) => {
  const data = payload as { module?: string; action?: string } | null;
  if (data?.module !== ModuleEnum.BACKGROUND_SOUND) return;
  runRibbonAction(data.action, ribbonHandlers);
});

/* ------------------------------------------------------------------ */
/*  Lifecycle                                                          */
/* ------------------------------------------------------------------ */

function rebuildIconUrls(list: CategoryFileData[]): void {
  for (const cat of list) {
    if (cat.iconType === "image" && cat.iconData && cat.iconData.byteLength > 0) {
      const key = "__icon_" + cat.id;
      const old = createdObjectUrls.get(key);
      if (old) URL.revokeObjectURL(old);
      const blob = new Blob([cat.iconData], { type: cat.iconMime || "image/png" });
      const url = URL.createObjectURL(blob);
      createdObjectUrls.set(key, url);
      cat.icon = url;
    }
  }
}

function rebuildAllBlobUrls(list: BgSoundFile[]): void {
  for (const f of list) {
    if (f.data && f.mime && f.path.startsWith("blob:")) {
      const key = "file_" + f.id;
      const old = createdObjectUrls.get(key);
      if (old) URL.revokeObjectURL(old);
      const blob = blobOf(f.data, f.mime);
      if (!blob) continue;
      const url = URL.createObjectURL(blob);
      createdObjectUrls.set(key, url);
      f.path = url;
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Migration                                                          */
/* ------------------------------------------------------------------ */

async function migrateFromOldStructure(): Promise<void> {
  let oldCat: any[] = [];
  try {
    oldCat = await $idb.getAll<any>("background_sound.categories");
  } catch {
    /* table may not exist */
  }
  if (!oldCat.length) return;
  for (const cat of oldCat) {
    const newCat: CategoryFileData = {
      id: cat.id,
      name: cat.name,
      icon: cat.icon || ICONS.MUSIC.MUSIC,
      iconType: cat.iconType || "icon",
      iconData: cat.iconData,
      iconMime: cat.iconMime,
      color: cat.color || "#1b4f8a",
    };
    await saveCategoryRecord(newCat);
    for (const f of cat.files || []) {
      const bgFile: BgSoundFile = {
        id: String(f.id),
        name: String(f.name || ""),
        fileName: String(f.fileName || f.name),
        path: String(f.path),
        categoryId: String(cat.id),
      };
      if (f.data && byteSize(f.data) > 0) {
        bgFile.data = f.data;
        bgFile.mime = String(f.mime || "audio/mpeg");
      }
      if (f.size) bgFile.size = f.size;
      if (f.sha256) bgFile.sha256 = f.sha256;
      await $idb.put(STORE_LIBRARY, bgFile as any);
    }
  }
}

onMounted(async () => {
  await migrateFromOldStructure();
  await loadSettings();
  bg.repeat.value = cachedSettings.repeat;
  bg.fadeInMs.value = cachedSettings.fadeIn;
  bg.fadeOutMs.value = cachedSettings.fadeOut;
  /*
   * Os gatilhos do "pausar automaticamente" vivem no composable (e não aqui):
   * esta aba vai para a faixa KeepAlive de consultas e some do DOM depois de
   * outras quatro. Aqui só sincroniza o valor lido.
   */
  bg.autoPause.value = cachedSettings.autoPause;
  categories.value = await loadCategories();
  libraryFiles.value = await loadLibrary();
  rebuildIconUrls(categories.value);
  rebuildAllBlobUrls(libraryFiles.value);
  selectAllCategoriesAndUncategorized();
});

onBeforeUnmount(() => {
  for (const url of createdObjectUrls.values()) {
    URL.revokeObjectURL(url);
  }
  createdObjectUrls.clear();
  bg.cleanup();
});
</script>

<style scoped>
.bgs-header-actions {
  display: flex;
  gap: var(--lj-space-2);
}
.bgm-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  font-family: var(--lj-font-shell);
}
.bgm-root--drag-over {
  outline: 2px dashed var(--lj-ui-accent);
  outline-offset: -2px;
}

/* ── Empty ── */
.bgs-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 0;
  padding: var(--lj-space-6);
}

/* ── Category chips ── */
.bgs-workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.bgs-workspace--sidebar {
  flex-direction: row;
}
.bgs-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--lj-space-3);
  padding: var(--lj-space-3) var(--lj-space-5);
  flex-shrink: 0;
}
.bgs-chips--sidebar {
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  width: 224px;
  min-width: 200px;
  height: 100%;
  min-height: 0;
  padding: var(--lj-space-3) var(--lj-space-2) var(--lj-space-3) var(--lj-space-3);
  border-right: 1px solid var(--lj-surface-border);
  overflow: hidden;
}
.bgm-header-title {
  font-size: var(--lj-text-xs);
  font-weight: var(--lj-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--lj-group-label-color, var(--lj-text-subtle));
}

/* ── Audio cards grid ── */
.bgs-audio-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--lj-space-4);
  padding: var(--lj-space-3) var(--lj-space-5);
  overflow-y: auto;
  flex: 1;
  min-height: 0;
  grid-auto-rows: max-content;
  align-content: start;
}
.bgs-audio-card {
  display: flex;
  flex-direction: column;
  padding: 8px;
  border-radius: var(--lj-radius-md);
  background: color-mix(in srgb, var(--card-color) 85%, var(--lj-white));
  position: relative;
  min-height: 80px;
  cursor: grab;
  transition:
    transform var(--lj-transition-normal),
    box-shadow var(--lj-transition-normal),
    opacity var(--lj-transition-fast);
  -webkit-touch-callout: none;
  user-select: none;
}
.bgs-audio-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--lj-shadow-3);
}
.bgs-audio-card-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}
.bgs-audio-card-play {
  flex-shrink: 0;
}
.bgs-audio-card-actions {
  display: flex;
  gap: 0;
}

/* O card é uma superfície colorida e saturada: os botões precisam do contraste
   do branco, não do texto da superfície do tema. O primitivo é envolvido para
   que o :deep() saia do consumidor, sem tocar no catálogo. */
.bgs-audio-card-play :deep(.lj-btn),
.bgs-audio-card-actions :deep(.lj-btn) {
  border-color: transparent;
  background: transparent;
}
.bgs-audio-card-play :deep(.lj-btn) {
  color: var(--lj-white);
}
.bgs-audio-card-actions :deep(.lj-btn) {
  color: var(--lj-text-on-navy-muted);
  opacity: 0.5;
  transition: opacity var(--lj-transition-fast);
}
.bgs-audio-card-play :deep(.lj-btn:hover),
.bgs-audio-card-actions :deep(.lj-btn:hover) {
  background: var(--lj-white-alpha-20);
  color: var(--lj-white);
  opacity: 1;
}
.bgs-audio-card-play :deep(.lj-btn:focus-visible),
.bgs-audio-card-actions :deep(.lj-btn:focus-visible) {
  opacity: 1;
  box-shadow: 0 0 0 2px var(--lj-white-alpha-50);
  border-color: transparent;
}
.bgs-audio-card-star.is-default {
  color: var(--lj-warning);
}

.bgs-audio-card-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--lj-space-1);
  margin-top: var(--lj-space-3);
  min-height: 0;
}
.bgs-audio-card-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--lj-space-2);
}
.bgs-audio-card-name {
  font-size: var(--lj-text-lg);
  font-weight: var(--lj-weight-semibold);
  color: var(--lj-white);
  overflow: hidden;
  text-overflow: ellipsis;
  text-wrap: wrap;
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.bgs-audio-card-cat {
  font-size: var(--lj-text-sm);
  color: var(--lj-text-on-navy-muted);
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.bgs-audio-card-ext {
  font-size: 9px;
  font-weight: var(--lj-weight-semibold);
  background: var(--lj-white-alpha-20);
  padding: 1px var(--lj-space-2);
  border-radius: var(--lj-radius-sm);
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

/* ── Diálogos ── */
.bgs-file-input {
  display: none;
}
.bgs-dialog-hint {
  margin: 0 0 var(--lj-space-4);
  font-size: var(--lj-text-sm);
  font-weight: var(--lj-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--lj-text-subtle);
}
.bgs-cat-options {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-2);
}
.bgs-cat-option {
  display: flex;
  align-items: center;
  gap: var(--lj-space-5);
  width: 100%;
  padding: var(--lj-space-3) var(--lj-space-4);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--lj-ui-radius);
  color: var(--lj-text);
  font-family: inherit;
  font-size: var(--lj-text-base);
  text-align: left;
  cursor: pointer;
  transition:
    background var(--lj-transition-fast),
    border-color var(--lj-transition-fast);
}
.bgs-cat-option:hover {
  background: var(--lj-surface-bg-hover);
}
.bgs-cat-option:focus-visible {
  outline: none;
  border-color: var(--lj-ui-accent);
  box-shadow: var(--lj-ui-focus);
}
.bgs-cat-option-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  color: var(--lj-text-muted);
}
.bgs-cat-option-img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.bgs-cat-option-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bgs-change-file {
  margin-top: var(--lj-space-5);
}

@media (max-width: 700px) {
  .bgs-header-actions :deep(.lj-btn) {
    min-height: 44px;
  }

  .bgs-chips {
    max-height: 35%;
    overflow-y: auto;
    padding-inline: var(--lj-space-3);
  }

  .bgs-audio-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
    padding-inline: var(--lj-space-3);
  }

  .bgs-audio-card-actions :deep(.lj-btn) {
    min-width: 40px;
    min-height: 40px;
    opacity: 1;
  }
}
</style>
