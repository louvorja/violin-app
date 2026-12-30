<template>
  <div v-if="!lib.supported" class="pm-library__unsupported">
    <LjEmpty :icon="ICONS.UI.FOLDER_OPEN" :title="tm('library.desktop_only')" />
  </div>

  <div
    v-else
    class="pm-library__body"
    :class="{ 'pm-library__body--details': !!details && !paneActive }"
  >
    <aside class="pm-library__side">
      <div v-if="!paneActive" class="pm-library__side-search">
        <LjInput
          v-model="search"
          size="sm"
          :icon="ICONS.ACTIONS.SEARCH"
          :placeholder="t('components.ui.search_placeholder')"
          clearable
          data-testid="pm-files-search"
        />
      </div>
      <nav class="pm-folders" :aria-label="tm('library.folders')">
        <button
          type="button"
          class="pm-folder"
          :class="{ 'pm-folder--active': !paneActive && lib.source.value === ALL }"
          data-testid="pm-library-all"
          @click="openSource(ALL)"
        >
          <LjIcon :icon="ICONS.UI.FOLDER_MULTIPLE" :size="15" />
          <span class="pm-folder__label">{{ tm("library.all") }}</span>
          <span class="pm-folder__count">{{ lib.counts.value[ALL] ?? "" }}</span>
        </button>
        <button
          type="button"
          class="pm-folder"
          :class="{ 'pm-folder--active': !paneActive && lib.source.value === FAVORITES }"
          data-testid="pm-library-favorites"
          @click="openSource(FAVORITES)"
        >
          <LjIcon :icon="ICONS.UI.FOLDER_HEART" :size="15" />
          <span class="pm-folder__label">{{ tm("library.favorites") }}</span>
          <span class="pm-folder__count">{{ lib.counts.value[FAVORITES] ?? "" }}</span>
        </button>
        <!-- Mídia encaixa aqui os grupos Online e Biblioteca de mídia. -->
        <slot name="nav-extra" />
        <button
          v-if="$slots['nav-extra']"
          type="button"
          class="pm-folders__group pm-folders__group--toggle"
          :aria-expanded="foldersOpen"
          @click="foldersOpen = !foldersOpen"
        >
          <LjIcon :icon="foldersOpen ? ICONS.UI.CHEVRON_UP : ICONS.UI.CHEVRON_RIGHT" :size="10" />
          {{ tm("library.folders") }}
        </button>
        <!-- Todos e Favoritos ficam fixos no topo; as pastas do operador se arrastam. -->
        <div
          class="pm-collapse"
          :class="{ 'pm-collapse--open': foldersOpen }"
          :inert="!foldersOpen"
        >
          <div class="pm-collapse__inner">
            <draggable
              :model-value="lib.folders.value"
              item-key="path"
              tag="div"
              class="pm-folders__user"
              :animation="150"
              ghost-class="pm-folder--ghost"
              @update:model-value="lib.reorderFolders"
            >
              <template #item="{ element: folder }">
                <LjContextMenu v-bind="folderMenu(folder)">
                  <div
                    class="pm-folder pm-folder--user"
                    :class="{
                      'pm-folder--active': !paneActive && lib.source.value === folder.path,
                    }"
                    role="button"
                    tabindex="0"
                    :title="folder.path"
                    @click="openSource(folder.path)"
                    @keydown.enter.self="openSource(folder.path)"
                  >
                    <LjIcon :icon="ICONS.UI.FOLDER" :size="15" />
                    <span class="pm-folder__label">{{ folder.label }}</span>
                    <span class="pm-folder__count">{{ lib.counts.value[folder.path] ?? "" }}</span>
                    <button
                      type="button"
                      class="pm-folder__remove"
                      :title="tm('library.remove_folder')"
                      :aria-label="tm('library.remove_folder')"
                      @click.stop="confirmRemove(folder.path)"
                    >
                      <LjIcon :icon="ICONS.ACTIONS.CLOSE" :size="11" />
                    </button>
                  </div>
                </LjContextMenu>
              </template>
            </draggable>
            <button
              type="button"
              class="pm-folder pm-folder--add"
              data-testid="pm-library-add-folder"
              @click="addFolder"
            >
              <LjIcon :icon="ICONS.UI.FOLDER_PLUS" :size="15" />
              <span class="pm-folder__label">{{ tm("library.add_folder") }}</span>
            </button>
          </div>
        </div>
      </nav>
    </aside>

    <slot v-if="paneActive" name="pane" />
    <div v-else class="pm-files">
      <div v-if="mediaTypeTabs" class="pm-files__types">
        <LjTabs
          :model-value="typeFilter"
          :tabs="typeTabs"
          :aria-label="tm('library.media_type_filter')"
          @update:model-value="typeFilter = $event as MediaTypeFilter"
        />
      </div>
      <!-- A pasta veio de um item do programa: o que tocar daqui conta como esse item. -->
      <div v-if="programBand" class="pm-files__program" data-testid="pm-library-program-folder">
        <LjIcon :icon="ICONS.LITURGY.SCRIPT" :size="14" class="pm-files__program-icon" />
        <span class="pm-files__program-text">
          {{ tm("library.opened_by_program") }}
          <b>{{ programBand.title }}</b>
          <template v-if="programBand.detail">· {{ programBand.detail }}</template>
        </span>
        <LjButton
          size="sm"
          variant="ghost"
          icon-only
          :icon="ICONS.ACTIONS.CLOSE"
          :title="tm('library.close_program_folder')"
          data-testid="pm-library-program-folder-close"
          @click="emit('close-program-folder')"
        />
      </div>
      <SeriesBar
        v-if="seriesDir"
        :dir="seriesDir"
        :doc="seriesDoc"
        :progress="seriesProgress"
        @preview="(file: string) => byName(file) && onClick(byName(file)!)"
        @play="(file: string) => byName(file) && emit('play', filePlayable(byName(file)!))"
      />
      <div v-if="emptyMessage" class="pm-files__empty">
        <p>{{ emptyMessage }}</p>
        <LjButton
          v-if="!lib.folders.value.length"
          size="sm"
          :icon="ICONS.UI.FOLDER_PLUS"
          @click="addFolder"
        >
          {{ tm("library.add_folder") }}
        </LjButton>
      </div>
      <FileGrid
        v-else
        data-testid="pm-library-grid"
        :entries="visibleEntries"
        :selected-path="selected?.path ?? null"
        :live-path="livePath"
        :return-path="returnPath"
        :played-at="playedOn"
        :next-name="seriesProgress?.next ?? null"
        :extra-menu="seriesMenuFor"
        @select="onClick"
        @open="onOpen"
        @play="(e: LibraryEntry, o?: PlayOptions) => emit('play', filePlayable(e), o)"
        @stop="emit('stop')"
        @details="openDetails"
        @add="(item: LiturgyItem) => emit('add', item)"
        @show-on-return="(e: LibraryEntry | null) => emit('show-on-return', e)"
      />
      <footer class="pm-files__foot">
        <LjButton
          v-if="lib.canGoUp.value"
          size="sm"
          variant="ghost"
          icon-only
          :icon="ICONS.UI.ARROW_LEFT"
          :title="tm('library.up')"
          @click="lib.goUp()"
        />
        <LjIcon v-else :icon="ICONS.UI.FOLDER" :size="12" />
        <!-- rtl corta o começo do caminho; o bdi mantém a ordem dos caracteres. -->
        <span class="pm-files__path" :title="locationLabel">
          <bdi dir="ltr">{{ locationLabel }}</bdi>
        </span>
        <span class="pm-files__count">{{ countLabel }}</span>
        <!-- "Não mostrar": os ocultos ficam fora; aqui o operador os vê de novo. -->
        <LjButton
          v-if="lib.hiddenCount.value || lib.showHidden.value"
          size="sm"
          variant="ghost"
          :icon="lib.showHidden.value ? ICONS.UI.EYE : ICONS.UI.EYE_OFF"
          :aria-pressed="lib.showHidden.value"
          data-testid="pm-library-hidden"
          @click="lib.toggleShowHidden()"
        >
          {{
            lib.showHidden.value
              ? tm("file_actions.hide_hidden")
              : t(
                  `modules.${ModuleEnum.PRESENTATION_MODE}.file_actions.hidden_count`,
                  lib.hiddenCount.value
                )
          }}
        </LjButton>
        <LjButton
          v-if="cloudFiles.length"
          size="sm"
          variant="ghost"
          :icon="ICONS.ACTIONS.CLOUD_DOWNLOAD"
          data-testid="pm-cloud-download-all"
          :title="tm('cloud.download_all_title')"
          @click="downloadPaths(cloudFiles, locationLabel)"
        >
          {{ tm("cloud.download_all", { n: cloudFiles.length }) }}
        </LjButton>
        <LjButton
          v-if="seriesDir && !seriesDoc"
          size="sm"
          variant="ghost"
          :icon="ICONS.MEDIA.PLAYLIST"
          class="pm-files__make-series"
          data-testid="pm-series-make"
          @click="series.openDialog(seriesDir)"
        >
          {{ tm("series.make") }}
        </LjButton>
        <span class="pm-files__hint">{{ tm("library.hint") }}</span>
      </footer>
    </div>

    <!-- Detalhes só a pedido — (i) ou menu de contexto. Abrir no clique
         deslocava a grade no meio do duplo clique. -->
    <aside v-if="details && !paneActive" class="pm-details" data-testid="pm-library-details">
      <div class="pm-details__head">
        <span class="pm-details__title">{{ details.name }}</span>
        <button
          type="button"
          class="pm-details__star"
          :aria-pressed="lib.isFavorite(details)"
          :title="lib.isFavorite(details) ? tm('library.unfavorite') : tm('library.favorite')"
          @click="lib.toggleFavorite(details)"
        >
          <LjIcon
            :icon="lib.isFavorite(details) ? ICONS.UI.STAR : ICONS.UI.STAR_OUTLINE"
            :size="15"
          />
        </button>
        <button
          type="button"
          class="pm-details__star pm-details__close"
          :title="t('actions.close')"
          :aria-label="t('actions.close')"
          data-testid="pm-library-details-close"
          @click="detailsPath = null"
        >
          <LjIcon :icon="ICONS.ACTIONS.CLOSE" :size="15" />
        </button>
      </div>
      <dl class="pm-details__table">
        <dt>{{ tm("library.extension") }}</dt>
        <dd>{{ details.ext.toUpperCase() }}</dd>
        <dt>{{ tm("library.size") }}</dt>
        <dd>{{ formatSize(details.size) }}</dd>
        <template v-if="detailsMeta?.width">
          <dt>{{ tm("library.resolution") }}</dt>
          <dd>{{ detailsMeta.width }}×{{ detailsMeta.height }}</dd>
        </template>
        <template v-if="detailsMeta?.duration">
          <dt>{{ tm("library.duration") }}</dt>
          <dd>{{ DateTime.shortTime(detailsMeta.duration) }}</dd>
        </template>
        <dt>{{ tm("library.modified") }}</dt>
        <dd>{{ formatDate(details.mtimeMs) }}</dd>
      </dl>
      <div class="pm-details__actions">
        <LjButton
          variant="primary"
          block
          :icon="ICONS.PROJECTION.START"
          data-testid="pm-library-send"
          @click="emit('play', filePlayable(details))"
        >
          {{ tm("library.send") }}
        </LjButton>
        <LjButton
          block
          :icon="ICONS.ACTIONS.ADD"
          data-testid="pm-library-add"
          @click="emit('add', fileItem(details, detailsMeta))"
        >
          {{ tm("library.add_to_program") }}
        </LjButton>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import type { LiturgyItem } from "@/types/Liturgy";
import { computed, onMounted, ref, watch } from "vue";
import { kindOf } from "@/modules/liturgy/item";
import FileGrid from "./FileGrid.vue";
import SeriesBar from "./SeriesBar.vue";
import { useFolderSeries } from "../composables/useSeries";
import { useFolderItems } from "../composables/useFolderItems";
import draggable from "vuedraggable";
import {
  LjButton,
  LjContextMenu,
  LjEmpty,
  LjIcon,
  LjInput,
  LjTabs,
  type LjMenuItem,
  type LjTab,
} from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ModuleEnum } from "@/enums/ModuleEnum";
import $alert from "@/helpers/Alert";
import DateTime from "@/helpers/DateTime";
import Strings from "@/helpers/Strings";
import { useModuleI18n } from "@/composables/useModuleI18n";
import {
  ALL,
  FAVORITES,
  fileKind,
  readFolder,
  useFileLibrary,
  type LibraryEntry,
  type LibraryScope,
} from "../composables/useFileLibrary";
import { useMediaMeta } from "../composables/useMediaMeta";
import { useCloudFiles } from "../composables/useCloudFiles";

import { fileItem, folderItem } from "../program/items";
import type { Playable, PlayOptions } from "../program/playable";

/**
 * As pastas do computador que o operador adicionou, com miniaturas e
 * detalhes. Um clique leva o arquivo para a prévia do palco; ▶ ou duplo
 * clique projeta. É a aba Arquivos inteira, e a base das abas Mídia e Áudio,
 * que veem as mesmas pastas com o seu recorte (`scope`).
 */

const props = withDefaults(
  defineProps<{
    /** Caminho do arquivo que está no ar, para a borda de destaque e o ✕. */
    livePath: string | null;
    returnPath: string | null;
    scope?: LibraryScope;
    /** Uma fonte de fora (o Online da Mídia) ocupa a área da grade. */
    paneActive?: boolean;
    /** Item pasta/série do programa que abriu a pasta (faixa "Aberta pelo programa"). */
    programFolder?: LiturgyItem | null;
    /** Abas por tipo de arquivo na área da grade (abas Arquivos e Mídia). */
    mediaTypeTabs?: boolean;
  }>(),
  { scope: "files", paneActive: false, programFolder: null, mediaTypeTabs: false }
);

const emit = defineEmits<{
  preview: [playable: Playable];
  play: [playable: Playable, options?: PlayOptions];
  add: [item: LiturgyItem];
  stop: [];
  /** Imagem ou vídeo só no retorno de palco; `null` tira. */
  "show-on-return": [entry: LibraryEntry | null];
  /** O operador abriu uma fonte daqui (Tudo, Favoritos, uma pasta): a de fora sai. */
  "source-opened": [];
  "close-program-folder": [];
}>();

const filePlayable = (entry: LibraryEntry): Playable => ({ type: "file", entry });

const { t, tm, locale } = useModuleI18n(ModuleEnum.PRESENTATION_MODE);

const lib = useFileLibrary(props.scope);
const foldersOpen = ref(true);
const search = ref("");
const query = computed(() => Strings.fold(search.value.trim()));

type MediaTypeFilter = "all" | "video" | "image" | "audio" | "document";
const typeFilter = ref<MediaTypeFilter>("all");

const typeTabs = computed<LjTab[]>(() => [
  { value: "all", label: tm("library.all") },
  { value: "video", label: tm("library.videos") },
  { value: "image", label: tm("library.images") },
  { value: "audio", label: tm("library.audio") },
  { value: "document", label: tm("library.documents") },
]);

function matchesType(entry: LibraryEntry, filter: Exclude<MediaTypeFilter, "all">): boolean {
  const kind = fileKind(entry.ext);
  if (filter === "document") return kind === "pdf" || kind === "powerpoint" || kind === "slja";
  return kind === filter;
}

const visibleEntries = computed(() => {
  let list = lib.entries.value;
  if (props.mediaTypeTabs && typeFilter.value !== "all") {
    const filter = typeFilter.value;
    list = list.filter((entry) => !entry.isDir && matchesType(entry, filter));
  }
  if (query.value) {
    list = list.filter((entry) => Strings.fold(entry.name).includes(query.value));
  }
  return list;
});

const visibleFileCount = computed(
  () => visibleEntries.value.filter((entry) => !entry.isDir).length
);

const folderItems = useFolderItems();

/** A faixa só aparece enquanto a pasta aberta é a do item; navegar para outra a esconde. */
const programBand = computed(() => {
  const item = props.programFolder;
  const dir = item && kindOf(item) === "folder" ? item.dir : "";
  if (!dir || lib.location.value !== dir) return null;
  const summary = folderItems.summaryOf(dir);
  const detail = !summary
    ? ""
    : summary.isSeries
      ? summary.next
        ? tm("folder.next", { name: summary.next })
        : tm("folder.series_done")
      : tm("folder.count", { n: summary.count });
  return { title: item!.item, detail };
});

function openSource(source: string): void {
  emit("source-opened");
  void lib.openSource(source);
}

function addFolder(): void {
  emit("source-opened");
  void lib.addFolder();
}
const { meta, request } = useMediaMeta();
const cloud = useCloudFiles();

const selected = computed(() => lib.selected.value);

const detailsPath = ref<string | null>(null);
const details = computed(() => lib.entries.value.find((e) => e.path === detailsPath.value) ?? null);
const detailsMeta = computed(() => (details.value ? (meta.get(details.value.path) ?? null) : null));

function openDetails(entry: LibraryEntry): void {
  detailsPath.value = entry.path;
  request(entry, { priority: true });
}

function onClick(entry: LibraryEntry): void {
  lib.select(entry);
  if (!entry.isDir) emit("preview", filePlayable(entry));
}

onMounted(() => {
  if (lib.supported) void lib.load();
});

/* ─── Nuvem ─── */

const cloudFiles = computed(() =>
  lib.entries.value.filter((e) => !e.isDir && cloud.stateOf(e.path) === "cloud").map((e) => e.path)
);

function downloadPaths(paths: string[], where: string): void {
  void cloud.downloadAll(paths, tm("cloud.task", { where }));
}

watch(details, (entry) => {
  if (entry) request(entry, { priority: true });
});

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(locale.value, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function onOpen(entry: LibraryEntry): void {
  if (entry.isDir) void lib.enter(entry);
  else emit("play", filePlayable(entry));
}

/** Menu da pasta na barra lateral: abrir, levar ao programa, baixar da nuvem, tirar da lista. */
/** Menu da pasta na barra lateral: abrir e levar ao programa em cima; baixar e tirar da lista embaixo. */
function folderMenu(folder: { path: string; label: string }): {
  quick: LjMenuItem[];
  items: LjMenuItem[];
} {
  return {
    quick: [
      {
        label: t("actions.open"),
        icon: ICONS.UI.FOLDER_OPEN,
        action: () => openSource(folder.path),
      },
      {
        label: tm("menu.to_program"),
        icon: ICONS.ACTIONS.ADD,
        action: () => emit("add", folderItem(folder.path, folder.label)),
      },
    ],
    items: [
      {
        label: tm("cloud.download_folder"),
        icon: ICONS.ACTIONS.CLOUD_DOWNLOAD,
        action: () => void downloadFolder(folder.path, folder.label),
      },
      { separator: true },
      {
        label: tm("library.remove_folder"),
        icon: ICONS.ACTIONS.CLOSE,
        action: () => confirmRemove(folder.path),
      },
    ],
  };
}

async function downloadFolder(path: string, label: string): Promise<void> {
  const files = await readFolder(path);
  void cloud.downloadAll(
    (files ?? []).filter((e) => !e.isDir).map((e) => e.path),
    tm("cloud.task", { where: label })
  );
}

function confirmRemove(path: string): void {
  $alert.yesno(
    {
      title: `modules.${ModuleEnum.PRESENTATION_MODE}.library.remove_folder`,
      text: `modules.${ModuleEnum.PRESENTATION_MODE}.library.remove_folder_text`,
    },
    (resp?: string) => {
      if (resp === "yes") void lib.removeFolder(path);
    }
  );
}

/* ─── Série: a pasta aberta pode guardar o histórico do que já passou ─── */

const {
  series,
  dir: seriesDir,
  doc: seriesDoc,
  progress: seriesProgress,
  playedOn,
  menuFor: seriesMenuFor,
} = useFolderSeries({ location: lib.location, entries: lib.entries }, { locale, tm });
const byName = (name: string) =>
  lib.entries.value.find(
    (e) => e.name === name && !e.isDir && e.path.startsWith(seriesDir.value ?? "")
  ) ?? null;

const locationLabel = computed(() => {
  if (lib.source.value === ALL) return tm("library.all");
  if (lib.source.value === FAVORITES) return tm("library.favorites");
  return lib.location.value ?? "";
});

const countLabel = computed(() =>
  t(`modules.${ModuleEnum.PRESENTATION_MODE}.library.items_count`, visibleFileCount.value)
);

const emptyMessage = computed(() => {
  if (lib.loading.value && !lib.entries.value.length) return tm("library.loading");
  if (!lib.folders.value.length && lib.source.value !== FAVORITES) return tm("library.no_folders");
  if (lib.missing.value) return tm("library.missing");
  if (!lib.entries.value.length) {
    return lib.source.value === FAVORITES ? tm("library.no_favorites") : tm("library.empty");
  }
  if (query.value && !visibleEntries.value.length) {
    return tm("library.no_search_results");
  }
  if (props.mediaTypeTabs && typeFilter.value !== "all" && !visibleEntries.value.length) {
    return tm("library.no_results");
  }
  return "";
});
</script>

<style scoped>
.pm-library__unsupported {
  padding: var(--lj-space-4);
}

.pm-library__body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 168px minmax(0, 1fr);
}

.pm-library__body--details {
  grid-template-columns: 168px minmax(0, 1fr) 222px;
}

.pm-library__side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--lj-surface-border);
}

.pm-library__side-search {
  flex-shrink: 0;
  padding: var(--lj-space-2) var(--lj-space-3) 0;
}

.pm-library__side-search :deep(.lj-input) {
  width: 100%;
  min-width: 0;
}

.pm-folders {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
}

.pm-folder {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 27px;
  flex-shrink: 0;
  padding: 0 8px 0 9px;
  border: none;
  border-left: 3px solid transparent;
  background: transparent;
  color: var(--lj-text);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: background 120ms var(--lj-ease);
}

.pm-folder:hover {
  background: var(--lj-hover-bg);
}

.pm-folder :deep(svg) {
  flex-shrink: 0;
  color: var(--lj-orange);
}

.pm-folder--active {
  background: var(--lj-live-active-bg);
  border-left-color: var(--lj-orange);
}

.pm-folder__label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pm-folder__count {
  flex-shrink: 0;
  font-family: var(--lj-font-mono);
  font-size: 10px;
  color: var(--lj-text-subtle);
}

.pm-folder__remove {
  display: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--lj-text-muted);
  cursor: pointer;
}

.pm-folder--user:hover .pm-folder__remove,
.pm-folder__remove:focus-visible {
  display: flex;
}

.pm-folder--user:hover .pm-folder__count {
  display: none;
}

.pm-folders__user {
  display: flex;
  flex-direction: column;
}

.pm-folder--user {
  cursor: grab;
}

.pm-folder--ghost {
  opacity: 0.5;
}

.pm-folders__group {
  padding: 8px 9px 3px 12px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--lj-text-subtle);
}

.pm-folders__group--toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.pm-collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 180ms var(--lj-ease);
}

.pm-collapse--open {
  grid-template-rows: 1fr;
}

.pm-collapse__inner {
  min-height: 0;
  overflow: hidden;
}

.pm-files__types {
  flex-shrink: 0;
  padding: var(--lj-space-2) var(--lj-space-3) 0;
  border-bottom: 1px solid var(--lj-surface-border);
}

.pm-folder--add {
  color: var(--lj-orange);
}

.pm-files {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.pm-files__program {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 4px 3px 8px;
  flex-shrink: 0;
  background: var(--lj-ui-accent-soft);
  border-bottom: 1px solid var(--lj-surface-border);
  font-size: 11px;
}

.pm-files__program-icon {
  color: var(--lj-orange);
}

.pm-files__program-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pm-files__empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--lj-space-3);
  padding: var(--lj-space-4);
  color: var(--lj-text-subtle);
  text-align: center;
}

.pm-files__empty p {
  margin: 0;
}

.pm-files__make-series {
  flex-shrink: 0;
  color: var(--lj-orange);
}

.pm-files__foot {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 8px;
  flex-shrink: 0;
  border-top: 1px solid var(--lj-surface-border);
  font-size: 10.5px;
  color: var(--lj-text-subtle);
}

.pm-files__path {
  min-width: 0;
  font-family: var(--lj-font-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  direction: rtl;
  text-align: left;
}

.pm-files__count {
  flex-shrink: 0;
}

.pm-files__hint {
  margin-left: auto;
  flex-shrink: 0;
  white-space: nowrap;
}

.pm-details {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  border-left: 1px solid var(--lj-surface-border);
}

.pm-details--empty {
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--lj-text-subtle);
  text-align: center;
  font-size: 11px;
}

.pm-details--empty p {
  margin: 0;
}

.pm-details__head {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.pm-details__title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--lj-orange);
  overflow-wrap: anywhere;
}

.pm-details__star {
  display: flex;
  padding: 2px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--lj-orange);
  cursor: pointer;
}

.pm-details__star:hover {
  background: var(--lj-hover-bg);
}

.pm-details__table {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 3px 8px;
  margin: 0;
  font-size: 11px;
}

.pm-details__table dt {
  color: var(--lj-text-subtle);
}

.pm-details__table dd {
  margin: 0;
  font-family: var(--lj-font-mono);
  text-align: right;
}

.pm-details__actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: auto;
}
</style>
