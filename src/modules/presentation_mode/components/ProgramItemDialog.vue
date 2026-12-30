<template>
  <WorshipItemDialog
    v-model="open"
    :edit-index="isEditing ? 0 : -1"
    :form="form"
    :form-errors="formErrors"
    :is-auto-item-title="isAutoItemTitle"
    :file-importing="false"
    :colors="COLORS"
    :musics-list="musicsList"
    :scheduled-categories="scheduledCategories"
    :bloco-items="blocks"
    :overlay-slots="overlaySlots"
    :videos-list="videosList"
    :extra-type-options="extraTypeOptions"
    :set-form-field="setFormField"
    :on-type-change="onFormTypeChange"
    :on-music-change="onMusicChange"
    :on-scheduled-category-change="onScheduledCategoryChange"
    :set-music-choice="setMusicChoice"
    :save-item="saveItem"
    :confirm-remove="confirmRemove"
    :open-site="openSite"
    :choose-file="chooseFile"
    :open-schedules-dialog="openSchedulesDialog"
    :reload-videos="reloadVideos"
  >
    <template #program-fields>
      <div class="pm-item-form__row">
        <LjField class="pm-item-form__field" :label="tm('item_dialog.subtitle')">
          <LjInput v-model="subtitle" data-testid="pm-item-subtitle" />
        </LjField>
      </div>

      <template v-if="formTipo === 'folder'">
        <LjField
          :label="tm('item_dialog.folder')"
          :hint="folderItems.length ? tm('item_dialog.folder_hint') : tm('item_dialog.folder_none')"
        >
          <LjSelect
            :model-value="form.dir"
            :items="folderItems"
            item-value="path"
            item-label="label"
            data-testid="pm-item-folder"
            @update:model-value="setFormField('dir', $event)"
          />
        </LjField>
      </template>

      <p v-if="formTipo === 'moment'" class="pm-item-form__hint">
        {{ tm("item_dialog.moment_hint") }}
      </p>

      <LjCheckbox
        v-if="canFill"
        v-model="fill"
        :label="tm('item_dialog.fill')"
        data-testid="pm-item-fill"
      />
    </template>
  </WorshipItemDialog>
</template>

<script setup lang="ts">
import type {
  LiturgyItem,
  LiturgyMusicItem,
  LiturgySubItem,
  ScheduledCategory,
} from "@/types/Liturgy";
import { computed, ref, watch } from "vue";
import { LjCheckbox, LjField, LjInput, LjSelect } from "@/components/ui";
import WorshipItemDialog from "@/modules/liturgy/components/WorshipItemDialog.vue";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { useModuleI18n } from "@/composables/useModuleI18n";
import { useLiturgyI18n } from "@/modules/liturgy/i18n";
import { useWorshipItemForm } from "@/modules/liturgy/composables/useWorshipItemForm";
import { loadWorshipMusics } from "@/modules/liturgy/musics";
import { COLORS, DEFAULT_COLOR } from "@/modules/liturgy/itemForm";

import { useFileLibrary } from "../composables/useFileLibrary";
import { useOverlayLibrary } from "../composables/useOverlayLibrary";
import { useCustomOnlineVideos } from "../composables/useCustomOnlineVideos";
import { useOnlineCatalog } from "../composables/useOnlineCatalog";
import type { VideoSearchItem } from "@/modules/liturgy/components/LiturgyVideoSearch.vue";
import { newId } from "../composables/useProgram";
import { kindOf } from "@/modules/liturgy/item";
import { buildProgramItemFromForm, canFillItem } from "../program/itemForm";
import Platform from "@/helpers/Platform";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import $liturgy from "@/helpers/Liturgy";

const props = defineProps<{
  modelValue: boolean;
  item: LiturgyItem | null;
  blockId: string | null;
  blocks: Array<{ id: string; label: string; time?: string }>;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  save: [payload: { item: LiturgyItem; blockId: string | null }];
  remove: [];
}>();

const { tm } = useModuleI18n(ModuleEnum.PRESENTATION_MODE);
const { t: lt, locale } = useLiturgyI18n();
const library = useFileLibrary();
const overlayLibrary = useOverlayLibrary();
const overlaySlots = overlayLibrary.slots;
const customVideos = useCustomOnlineVideos();
const onlineCatalog = useOnlineCatalog();
const videosList = ref<VideoSearchItem[]>([]);

/** Os mesmos vídeos da liturgia (Meus Vídeos + coletânea) para o seletor do tipo online. */
async function loadVideosList(force = false): Promise<void> {
  const idioma = typeof locale.value === "string" ? locale.value : "pt";
  await Promise.all([
    customVideos.load().catch(() => {}),
    onlineCatalog.load(idioma, force).catch(() => {}),
  ]);
  const customItems: VideoSearchItem[] = customVideos.videos.value
    .filter((video) => !!video.url)
    .map((video) => {
      const category = customVideos.categoryOf(video);
      const categoryImage = category ? customVideos.categoryImageOf(category) : "";
      const categoryIcon = categoryImage || category?.icon || "";
      const categoryIconType: "image" | "icon" | undefined = categoryImage
        ? "image"
        : category?.icon
          ? "icon"
          : undefined;
      return {
        id: video.id,
        name: customVideos.displayName(video),
        url: video.url,
        source: "custom" as const,
        ...(category
          ? {
              categoryId: category.id,
              categoryName: category.name,
              categoryIcon,
              categoryIconType,
              categoryColor: category.color,
            }
          : {}),
      };
    });
  const onlineItems: VideoSearchItem[] = onlineCatalog.allVideos.value.map((video) => {
    const playlist = onlineCatalog.playlistById.value.get(video.playlist_id);
    const channel = playlist ? onlineCatalog.channelById.value.get(playlist.channel_id) : undefined;
    return {
      id: video.video_id,
      name: video.title,
      url: `https://www.youtube.com/watch?v=${video.video_id}`,
      source: "online" as const,
      origin: playlist?.title || "",
      originIcon: channel?.default_image || "",
      ...(channel ? { channelId: channel.channel_id, channelName: channel.title } : {}),
      ...(playlist ? { playlistId: playlist.playlist_id, playlistName: playlist.title } : {}),
    };
  });
  const seen = new Set<string>();
  videosList.value = [...customItems, ...onlineItems]
    .filter((video) => {
      if (!video.url || seen.has(video.url)) return false;
      seen.add(video.url);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/** Diz ao diálogo compartilhado qual tradutor usar: chaves da liturgia e do programa. */
function formTranslator(key: string, params?: Record<string, unknown>): string {
  const root = key.split(".")[0];
  if (root === "item_dialog" || root === "kinds") {
    return params ? tm(key, params) : tm(key);
  }
  return params ? lt(key, params) : lt(key);
}

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const isEditing = computed(() => props.item !== null);

const subtitle = ref("");
const fill = ref(false);
const children = ref<LiturgySubItem[]>([]);
const musicsList = ref<LiturgyMusicItem[]>([]);
const scheduledCategories = ref<ScheduledCategory[]>([]);
const announcements = ref<Array<{ id: string | number; nome: string; ordem: number }>>([]);
let musicsLoaded = false;
let announcementsLoaded = false;

function typeLabelOf(tipo: string): string {
  if (tipo === "moment") return tm("kinds.moment");
  if (tipo === "folder") return tm("kinds.folder");
  return lt(`types.${tipo}`);
}

function folderLabelOf(path: string): string {
  return (
    library.folders.value.find((folder) => folder.path === path)?.label ||
    path.split(/[\\/]/).filter(Boolean).pop() ||
    path
  );
}

function scheduledCategoryName(id: string): string | undefined {
  return scheduledCategories.value.find((category) => String(category.id) === String(id))?.nome;
}

function scheduledForToday(catId: string): Record<string, unknown> | undefined {
  const find = $liturgy.findScheduledForToday;
  if (typeof find !== "function") return undefined;
  return find(catId, $liturgy.getActiveDate?.()) as Record<string, unknown> | undefined;
}

const {
  form,
  formErrors,
  isAutoItemTitle,
  resetForm: resetSharedForm,
  setFormField,
  onTypeChange,
  setMusicChoice,
  onMusicChange,
  onScheduledCategoryChange,
  validate,
} = useWorshipItemForm({
  t: formTranslator,
  scheduledCategories,
  getMusicById: (id) => musicsList.value.find((music) => Number(music.id_music) === id),
  overlaySlots,
  typeLabel: typeLabelOf,
  folderLabelOf,
  folderTitleFollowsDir: true,
  inferTimeFromTitle: true,
  isEditing: () => !!props.item,
  normalizeUrl: (url) => $liturgy.validateUrl?.(url) ?? url,
  scheduledCategoryName,
  scheduledForToday,
  newId,
});

/** Ao trocar o tipo, os filhos do tipo anterior (anúncios ↔ momento) não valem mais. */
function onFormTypeChange(): void {
  children.value = [];
  onTypeChange();
}

const formTipo = computed(() => String(form.value.tipo || ""));

const extraTypeOptions = computed(() => [
  { value: "moment", label: tm("kinds.moment") },
  { value: "folder", label: tm("kinds.folder") },
]);

const folderItems = computed(() => {
  const list = library.folders.value;
  const current = form.value.dir;
  return current && !list.some((f) => f.path === current)
    ? [...list, { path: current, label: current.split(/[\\/]/).filter(Boolean).pop() || current }]
    : list;
});

const canFill = computed(() => {
  const tipo = formTipo.value;
  if (tipo === "moment") return false;
  if (tipo === "folder") return true;
  return canFillItem(kindOf(form.value));
});

function resetForm(): void {
  const item = props.item;
  const kind = item ? kindOf(item) : null;
  const tipo =
    kind === "moment"
      ? "moment"
      : kind === "folder"
        ? "folder"
        : (item?.tipo ?? LiturgyItemTypeEnum.ANOTACAO);
  const initial: Partial<LiturgyItem> = {
    ...(item ?? {}),
    id: item?.id ?? "",
    tipo: tipo as LiturgyItem["tipo"],
    item: item?.item ?? "",
    subitem: item?.subitem ?? "",
    cor: item?.cor ?? DEFAULT_COLOR,
    duration: item?.duration ?? 0,
    time: item?.time ?? "",
    time_mode: item?.time_mode ?? (item?.time ? "manual" : "auto"),
    dir: item?.dir ?? "",
    bible: item?.bible ?? undefined,
  };
  resetSharedForm(initial, {
    blockId: props.blockId ?? "",
    isNew: !item,
    original: item ? { time_mode: initial.time_mode } : null,
  });
  subtitle.value = item?.subtitle ?? "";
  fill.value = !!item?.fill;
  children.value = item?.children ?? [];
}

async function loadMusics(): Promise<void> {
  if (musicsLoaded) return;
  musicsLoaded = true;
  const idioma = typeof locale.value === "string" ? locale.value : "pt";
  musicsList.value = await loadWorshipMusics(idioma);
}

async function loadAnnouncements(): Promise<void> {
  if (announcementsLoaded) return;
  announcementsLoaded = true;
  try {
    const all = await $idb.getAll<{ id: string | number; nome: string; ordem: number }>(
      DB_TABLE.ANNOUNCEMENTS
    );
    announcements.value = [...all].sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  } catch {
    announcements.value = [];
  }
}

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    resetForm();
    scheduledCategories.value = $liturgy.scheduledCategories();
    void overlayLibrary.refresh();
    void loadMusics();
    void loadAnnouncements();
    void loadVideosList();
  },
  { immediate: true }
);
watch(
  () => props.item,
  () => {
    if (props.modelValue) resetForm();
  }
);

async function chooseFile(): Promise<void> {
  const chosen = (await Platform.api?.storage?.chooseFile?.()) as string | null | undefined;
  if (!chosen) return;
  setFormField("dir", chosen);
  if (!form.value.item.trim()) {
    form.value.item =
      chosen
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.[^.]+$/, "") ?? chosen;
  }
}

function openSite(): void {
  if (!form.value.url) return;
  const url = /^https?:\/\//i.test(form.value.url) ? form.value.url : `http://${form.value.url}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

function openSchedulesDialog(): void {
  // As categorias agendadas são administradas no módulo Liturgia.
  void import("@/helpers/Modules").then(({ default: Modules }) => Modules.open("liturgy"));
}

async function reloadVideos(): Promise<void> {
  await loadVideosList(true);
}

function saveItem(): void {
  const errors = validate();
  if (Object.keys(errors).length) {
    formErrors.value = errors;
    return;
  }
  const item = buildProgramItemFromForm(
    props.item,
    form.value,
    { subtitle: subtitle.value, fill: fill.value, children: children.value },
    newId,
    formTranslator,
    {
      musicById: (id) => musicsList.value.find((music) => Number(music.id_music) === id),
      scheduledCategoryName,
      scheduledForToday,
      overlaySlotName: (id) => overlaySlots.value.find((slot) => slot.id === id)?.name,
      normalizeUrl: (url) => $liturgy.validateUrl?.(url) ?? url,
    }
  );
  emit("save", { item, blockId: form.value.blocoId || null });
  open.value = false;
}

function confirmRemove(): void {
  emit("remove");
}
</script>

<style scoped>
/* Mesmo ritmo do título no WorshipItemDialog: rótulo à esquerda e controle
   ocupando toda a largura restante da linha. */
.pm-item-form__row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--lj-space-6);
  margin-bottom: var(--lj-space-6);
}

.pm-item-form__field {
  flex: 1;
  min-width: 200px;
}

.pm-item-form__field :deep(.lj-field__label) {
  min-width: 0;
  white-space: nowrap;
  color: var(--lj-text);
}

.pm-item-form__field :deep(.lj-field__control) {
  flex: 1;
  min-width: 0;
}

.pm-item-form__field :deep(.lj-input) {
  width: 100%;
}

.pm-item-form__hint {
  margin: 0;
  font-size: 12px;
  color: var(--lj-text-muted);
}
</style>
