<template>
  <div
    v-if="module_ && module_.show && isActive"
    ref="el"
    class="liturgy-page lj-page-in"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeaveCustom"
    @drop.prevent="onDrop"
  >
    <div v-if="isDraggingOver" class="liturgy-drop-overlay">
      <LjIcon :icon="ICONS.ACTIONS.ADD_CIRCLE" size="48" />
      <span>{{ t("data.drop_hint") }}</span>
    </div>

    <Transition name="liturgy-busy">
      <div
        v-if="importing || exporting"
        class="liturgy-busy-overlay"
        role="status"
        aria-live="polite"
        :data-testid="importing ? 'liturgy-import-loader' : 'liturgy-export-loader'"
      >
        <LjSpinner
          :size="36"
          :label="importing ? t('library.importing') : t('library.exporting')"
        />
        <span>{{ importing ? t("library.importing") : t("library.exporting") }}</span>
      </div>
    </Transition>

    <LiturgyDayTabs
      :active-day="activeDay"
      :day-labels="dayLabels"
      :day-item-counts="dayItemCounts"
      :today-index="todayIndex"
      :set-active-day="setActiveDay"
    />

    <div class="liturgy-mobile-views">
      <LjTabs
        :model-value="activeMobilePane"
        :tabs="mobilePaneTabs"
        :aria-label="t('title')"
        @update:model-value="selectMobilePane($event as 'timeline' | 'notes')"
      />
    </div>

    <div
      class="liturgy-body"
      :class="{ 'liturgy-body--mobile-notes': activeMobilePane === 'notes' }"
      :style="{ '--lj-nav-x': dayDirection, '--lj-nav-y': 0 }"
    >
      <div id="liturgy-mobile-timeline" class="liturgy-body__timeline">
        <LiturgyTimeline
          :key="activeDay"
          :class="{ 'lj-page-in': dayDirection !== 0 }"
          :entries="entries"
          :locked="locked ?? false"
          :default-color="defaultColor"
          :total-duration="totalDuration"
          :is-checked="isChecked"
          :subtitle-for="subtitleFor"
          :overlay-slots="overlaySlots"
          :on-reorder="onReorder"
          :open-item-dialog="openItemDialog"
          :open-block-dialog="openBlockDialog"
          :clone-item="cloneItem"
          :confirm-remove="confirmRemove"
          :execute-item="executeItemMaybeMark"
          :play-music="playMusicMaybeChoose"
          :open-lyric="openLyricMaybeChoose"
          :change-color="changeColor"
          :toggle-checked="toggleChecked"
        />
      </div>

      <LiturgyNotesPanel
        v-if="showNotes"
        id="liturgy-mobile-notes"
        class="liturgy-body__notes"
        :active="activeMobilePane === 'notes'"
        :day-label="dayLabels[activeDay]"
        :note-html="currentNote"
        :total-duration="totalDuration"
        :on-input="onNoteInput"
      />
    </div>

    <WorshipItemDialog
      v-model:model-value="dialog"
      :edit-index="editIndex"
      :form="form"
      :form-errors="formErrors"
      :is-auto-item-title="isAutoItemTitle"
      :file-importing="fileImporting"
      :colors="colors"
      :musics-list="formMusicsList"
      :scheduled-categories="scheduledCategories"
      :bloco-items="blocks"
      :overlay-slots="overlaySlots"
      :set-form-field="setFormField"
      :on-type-change="onTypeChange"
      :on-music-change="onMusicChange"
      :on-scheduled-category-change="onScheduledCategoryChange"
      :set-music-choice="setMusicChoice"
      :save-item="saveItem"
      :confirm-remove="confirmRemove"
      :open-site="openSite"
      :choose-file="chooseFile"
      :open-schedules-dialog="openSchedulesDialog"
      :videos-list="videosCache"
      :reload-videos="loadVideosList"
    />

    <WorshipBlockDialog
      v-model="blockDialog"
      :label="blockForm.label"
      :time="blockForm.time"
      :cor="blockForm.cor"
      :is-new="!editingBlockId"
      show-color
      :colors="colors"
      :title-new="t('types.bloco')"
      :title-edit="t('types.bloco')"
      :name-label="t('inputs.bloco_name')"
      :time-label="t('inputs.time')"
      :color-label="t('inputs.color')"
      :save-text="t('actions.save')"
      :cancel-text="t('actions.cancel')"
      :delete-text="t('actions.delete')"
      @save="onSaveBlock"
      @remove="editingBlockId && confirmRemoveBlock(editingBlockId)"
    />

    <LiturgySchedules
      v-model="schedulesDialog"
      :scheduled-categories="scheduledCategories"
      :active-cat-id="activeCatId"
      :active-category="activeCategory"
      :category-items="categoryItems"
      :set-active-cat-id="setActiveCatId"
      :add-category="addCategory"
      :save-category-name="saveCategoryName"
      :remove-category="removeCategory"
      :add-scheduled-item="addScheduledItem"
      :update-scheduled="updateScheduled"
      :remove-scheduled="removeScheduled"
      :update-category-color="updateCategoryColor"
    />

    <LjDialog v-model="copyDialog" :title="t('copy.title')" size="sm">
      <p class="liturgy-copy-desc">{{ t("copy.description") }}</p>
      <LjField layout="column" :label="t('copy.select_label')">
        <LjSelect v-model="copySourceDay" :items="copyDayOptions" />
      </LjField>

      <template #footer>
        <LjButton size="sm" variant="ghost" :icon="ICONS.ACTIONS.CLOSE" @click="copyDialog = false">
          {{ t("copy.cancel") }}
        </LjButton>
        <LjButton size="sm" variant="primary" :icon="ICONS.ACTIONS.COPY" @click="doCopyLiturgy">
          {{ t("copy.confirm") }}
        </LjButton>
      </template>
    </LjDialog>

    <LiturgySaveDialog v-model="saveDialog" :items="entries" @saved="onLiturgySaved" />
    <LiturgyExportDialog v-model="exportDialog" :counts="exportCounts" @confirm="confirmExport" />
    <LiturgyLoadDialog v-model="loadDialog" @picked="onLiturgyPicked" @deleted="onLiturgyDeleted" />
    <LiturgyManageDialog v-model="manageDialog" @managed="onLiturgyManaged" />

    <LiturgyMusicChooser ref="musicChooser" @chosen="onChooseLaterMusicChosen" />
  </div>
</template>

<script setup lang="ts">
import { useLiturgyI18n } from "../i18n";
import {
  LjButton,
  LjDialog,
  LjField,
  LjIcon,
  LjSelect,
  LjSpinner,
  LjTabs,
  type LjTab,
} from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import Modules from "@/helpers/Modules";
import Broadcast from "@/helpers/Broadcast";
import { useLiturgyPersistence } from "../composables/useLiturgyPersistence";
import { useLiturgyItems, COLORS, DEFAULT_COLOR } from "../composables/useLiturgyItems";
import LiturgyDayTabs from "./LiturgyDayTabs.vue";
import LiturgyTimeline from "./LiturgyTimeline.vue";
import LiturgyNotesPanel from "./LiturgyNotesPanel.vue";
import WorshipItemDialog from "./WorshipItemDialog.vue";
import LiturgySchedules from "./LiturgySchedules.vue";
import $alert, { escapeHtml } from "@/helpers/Alert";
import type { LiturgyLibraryItem, LiturgyPick } from "@/types/LiturgyLibrary";
import $snackbar from "@/helpers/Snackbar";
import $liturgy from "@/helpers/Liturgy";
import $appdata from "@/helpers/AppData";
import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { isCultoBloco } from "@/types/Worship";
import { flattenLiturgyItems, normalizeLiturgyEntries } from "../entries";
import LiturgyMusicChooser from "./LiturgyMusicChooser.vue";
import LiturgySaveDialog from "./LiturgySaveDialog.vue";
import WorshipBlockDialog from "@/components/WorshipBlockDialog.vue";
import LiturgyExportDialog from "./LiturgyExportDialog.vue";
import LiturgyLoadDialog from "./LiturgyLoadDialog.vue";
import LiturgyManageDialog from "./LiturgyManageDialog.vue";
import { useLiturgyLibrary } from "../composables/useLiturgyLibrary";
import { useLiturgyImport, type WeekEntry } from "../composables/useLiturgyImport";
import { countExportFiles, useLiturgyExport } from "../composables/useLiturgyExport";
import { DEFAULT_EXPORT_OPTIONS, type ExportCounts, type ExportOptions } from "../package/collect";
import { pendingLiturgyFiles, returnLiturgyImport, takeLiturgyImport } from "../openRequests";
import { useLiturgyAutoLoad } from "../composables/useLiturgyAutoLoad";
import { calcularHorarioFimEntries } from "../agenda";
import { useNavDirection } from "@/composables/useNavDirection";
import Telemetry from "@/helpers/Telemetry";

const { t } = useLiturgyI18n();

const el = ref<HTMLElement | null>(null);
const module_ = computed(() => Modules.get("liturgy") as { show: boolean } | null);
const isActive = computed(() => $appdata.get("active_module") === "liturgy");

const persist = useLiturgyPersistence();
const litItems = useLiturgyItems(persist.activeDay, persist.scheduledCategories);
const musicChooser = ref<InstanceType<typeof LiturgyMusicChooser> | null>(null);
const mobilePane = ref<"timeline" | "notes">("timeline");

const {
  activeDay,
  setActiveDay,
  locked,
  showNotes,
  markOnAccess,
  schedulesDialog,
  activeCatId,
  scheduledCategories,
  activeCategory,
  categoryItems,
  currentNote,
  setActiveCatId,
  toggleNotes,
  toggleLock,
  onNoteInput,
  openSchedulesDialog,
  addCategory,
  saveCategoryName,
  updateCategoryColor,
  removeCategory,
  addScheduledItem,
  updateScheduled,
  removeScheduled,
} = persist;

const activeMobilePane = computed(() =>
  showNotes.value && mobilePane.value === "notes" ? "notes" : "timeline"
);

const mobilePaneTabs = computed<LjTab[]>(() => [
  { value: "timeline", label: t("title"), icon: ICONS.LITURGY.SCRIPT },
  { value: "notes", label: t("notes.title"), icon: ICONS.UI.NOTE_EDIT },
]);

function selectMobilePane(pane: "timeline" | "notes") {
  if (pane === "notes" && !showNotes.value) toggleNotes();
  mobilePane.value = pane;
}

const {
  dialog,
  editIndex,
  form,
  formErrors,
  isAutoItemTitle,
  fileImporting,
  isDraggingOver,
  entries,
  items,
  blocks,
  blockDialog,
  blockForm,
  editingBlockId,
  openBlockDialog,
  saveBlock,
  confirmRemoveBlock,
  totalDuration,
  musicsList,
  isChecked,
  toggleChecked,
  onReorder,
  subtitleFor,
  changeColor,
  markAll,
  invertSelection,
  removeDone,
  openItemDialog,
  onTypeChange,
  setMusicChoice,
  onMusicChange,
  onScheduledCategoryChange,
  saveItem,
  confirmRemove,
  cloneItem,
  executeItem,
  playMusic,
  openLyric,
  openSite,
  chooseFile,
  onDragOver,
  onDrop,
  loadMusicsList,
  setFormField,
  videosCache,
  loadVideosList,
  overlaySlots,
} = litItems;

// Preparar o catálogo custava centenas de milissegundos ao abrir a Liturgia num
// computador fraco, só porque a lista ia como propriedade do formulário fechado.
// Ela passa a ir na primeira abertura e fica, para o fechamento não esvaziar o
// campo durante a animação.
const formMusicsReady = ref(false);
watch(dialog, (open) => open && (formMusicsReady.value = true), { immediate: true });
const formMusicsList = computed(() => (formMusicsReady.value ? musicsList.value : []));

function onSaveBlock(draft: { label: string; time: string; cor: string }): void {
  blockForm.value = draft;
  saveBlock();
}

const openItemDialogRoot = () => openItemDialog();
const isChooseLaterMusic = (item: LiturgyItem) =>
  item.tipo === "musica" && (item.escolha || !item.id_music);

function openChooseLaterSearch(item: LiturgyItem, mode = "sung") {
  musicChooser.value?.choose(item, mode);
}

function markItemOnAccess(item: LiturgyItem): void {
  if (!markOnAccess.value) return;
  const current = $liturgy.get(item.id, activeDay.value);
  if (current && !isChecked(current)) toggleChecked(current);
}

function onChooseLaterMusicChosen(executable: LiturgyItem, mode: string, item: LiturgyItem) {
  playMusic(executable, mode);
  markItemOnAccess(item);
}

const executeItemMaybeMark = (item: LiturgyItem) => {
  if (isChooseLaterMusic(item)) {
    openChooseLaterSearch(item);
    return;
  }

  executeItem(item);
  markItemOnAccess(item);
};

const playMusicMaybeChoose = (item: LiturgyItem, mode: string) => {
  if (isChooseLaterMusic(item)) {
    openChooseLaterSearch(item, mode);
    return;
  }
  playMusic(item, mode);
  markItemOnAccess(item);
};

const openLyricMaybeChoose = (target: LiturgyItem | number) => {
  const item =
    typeof target === "object"
      ? target
      : safeItems.value.find((current) => current.id_music === target || current.musica === target);
  if (item && isChooseLaterMusic(item)) {
    openChooseLaterSearch(item, "no_audio");
    return;
  }
  openLyric(typeof target === "object" ? Number(target.id_music || target.musica) : target);
};

const colors = COLORS;
const defaultColor = DEFAULT_COLOR;
const safeItems = computed((): LiturgyItem[] => items.value ?? []);

const DIAS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const dayLabels = computed(() => DIAS.map((dia) => t(`library.weekday_${dia}`)));

const copyDialog = ref(false);
const copySourceDay = ref(0);
const copyDayOptions = computed(() => dayLabels.value.map((label, i) => ({ label, value: i })));

const todayIndex = ref(new Date().getDay());
let _midnightTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleMidnightRefresh(): void {
  if (_midnightTimer) clearTimeout(_midnightTimer);
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  _midnightTimer = setTimeout(
    () => {
      todayIndex.value = new Date().getDay();
      scheduleMidnightRefresh();
    },
    Math.max(1000, nextMidnight.getTime() - now.getTime())
  );
}

const DAY_ORDER = [0, 1, 2, 3, 4, 5, 6] as const;
const dayDirection = useNavDirection(
  () => activeDay.value,
  () => DAY_ORDER
);
// Ao sair/reabrir a aba Liturgia, quem anima a entrada é `.liturgy-page.lj-page-in`.
// Zerar `dayDirection` evita que a timeline anime em sentido contrário ao da aba.
watch(
  isActive,
  (active) => {
    if (!active) dayDirection.value = 0;
  },
  { flush: "sync" }
);

const dayItemCounts = computed(() =>
  DIAS.map((_, day) => flattenLiturgyItems($liturgy.entries(day)).length)
);

const saveDialog = ref(false);
const loadDialog = ref(false);
const manageDialog = ref(false);
const liturgyLibrary = useLiturgyLibrary();
const liturgyAutoLoad = useLiturgyAutoLoad();

function reportLiturgyError(
  error: unknown,
  operation: string,
  properties: Record<string, unknown> = {}
): void {
  Telemetry.captureException(error, { source: `liturgy.${operation}`, ...properties });
  Telemetry.track("liturgy_operation_failed", { operation, ...properties });
}

const {
  busy: importing,
  importing: importLock,
  doImport,
  importFile,
} = useLiturgyImport(liturgyLibrary, reportLiturgyError, {
  onImported: offerOpenImported,
  onImportedWeek: offerPlaceWeek,
});

/**
 * O `.ja` (e o `.json` da semana do Classic) traz uma liturgia por dia: oferece
 * pôr cada uma no seu dia, de uma vez, em vez de deixar tudo só na biblioteca.
 */
function offerPlaceWeek(entries: WeekEntry[]) {
  const days = entries.map((e) => dayLabels.value[e.day]).join(", ");
  const replacing = entries.some((e) => $liturgy.entries(e.day).length > 0);
  const text = t(replacing ? "library.import_week_replace" : "library.import_week", {
    count: entries.length,
    days,
  });
  $alert.yesno(
    { title: escapeHtml(t("library.import_title")), text: escapeHtml(text), translate: false },
    (btn?: string) => {
      if (btn !== "yes") return;
      for (const { item, day } of entries) {
        $liturgy.set(item.items, day);
        $liturgy.setDayLiturgyId(day, item.id);
      }
      const today = entries.find((e) => e.day === activeDay.value);
      if (today) $liturgy.setCurrentLiturgyId(today.item.id);
      void onLiturgyLoaded();
    }
  );
}

/**
 * Depois de importar, oferece abrir a liturgia no dia que está na tela — sem
 * isso ela ia só para a biblioteca, e parecia que o import não tinha feito nada.
 */
function offerOpenImported(item: LiturgyLibraryItem) {
  const day = activeDay.value;
  const replacing = $liturgy.entries(day).length > 0;
  const text = t(replacing ? "library.import_open_replace" : "library.import_open", {
    name: item.name,
    day: dayLabels.value[day],
  });
  $alert.yesno(
    { title: escapeHtml(t("library.import_title")), text: escapeHtml(text), translate: false },
    (btn?: string) => {
      if (btn !== "yes" || activeDay.value !== day) return;
      $liturgy.set(item.items, day);
      $liturgy.setCurrentLiturgyId(item.id);
      void onLiturgyLoaded();
    }
  );
}

const { busy: exporting, exportLiturgy } = useLiturgyExport(reportLiturgyError);

// Duplo clique num .llja (ou arrastar para a janela): a shell enfileira, a tela importa.
// Um de cada vez. Se a importação não puder rodar agora, o arquivo volta para a
// frente da fila em vez de ser perdido.
let drainingImports = false;

async function drainPendingImports(): Promise<void> {
  if (drainingImports || importing.value || exporting.value || importLock.value) return;
  drainingImports = true;
  let queueFailed = false;
  try {
    while (true) {
      if (importing.value || exporting.value || importLock.value) break;
      const file = takeLiturgyImport();
      if (!file) break;
      let consumed = false;
      try {
        consumed = await importFile(file);
      } catch (error) {
        queueFailed = true;
        reportLiturgyError(error, "import_queue");
      }
      if (!consumed) {
        returnLiturgyImport(file);
        break;
      }
    }
  } finally {
    drainingImports = false;
  }
  if (
    !queueFailed &&
    !importing.value &&
    !exporting.value &&
    !importLock.value &&
    pendingLiturgyFiles.value.length
  ) {
    void drainPendingImports();
  }
}

watch(pendingLiturgyFiles, () => void drainPendingImports(), { immediate: true });
watch([importing, exporting, importLock], () => {
  if (!importing.value && !exporting.value && !importLock.value) void drainPendingImports();
});

watch(
  [entries, activeDay, () => $liturgy.getCurrentLiturgyId()],
  ([_entries, _day, id]) => {
    updateAppDataLiturgyInfo(_entries, id);
  },
  { immediate: true }
);

watch(activeDay, () => {
  syncLiturgyForDay(activeDay.value);
});

function syncLiturgyForDay(day: number) {
  const liturgyId = $liturgy.getDayLiturgyId(day);
  if (liturgyId) {
    $liturgy.setCurrentLiturgyId(liturgyId);
  } else {
    $liturgy.setCurrentLiturgyId(null);
  }
}

async function updateAppDataLiturgyInfo(_entries: LiturgyEntry[], liturgyId: string | null) {
  let name = "";
  let color = DEFAULT_COLOR;

  if (liturgyId) {
    const libItem = await liturgyLibrary.get(liturgyId);
    if (libItem) {
      name = libItem.name;
      color = libItem.color || DEFAULT_COLOR;
    }
  }

  const flat = flattenLiturgyItems(_entries);
  const itemCount = flat.length;
  const doneCount = flat.filter((i) => isChecked(i)).length;
  const times = [
    ..._entries.flatMap((entry) =>
      isCultoBloco(entry) ? [entry.time, ...entry.items.map((i) => i.time)] : [entry.time]
    ),
  ].filter(Boolean) as string[];
  const startTime = times[0] || "";
  const endTime = calcularHorarioFimEntries(_entries);
  const duration = flat.reduce((sum, i) => sum + (Number(i.duration) || 0), 0);

  $appdata.set("liturgy_info", {
    name,
    dayLabel: dayLabels.value[activeDay.value] || "",
    color,
    itemCount,
    doneCount,
    startTime,
    endTime,
    duration,
  });
}

async function onLiturgySaved() {
  const id = $liturgy.getCurrentLiturgyId();
  if (id) $liturgy.setDayLiturgyId(activeDay.value, id);
  await updateAppDataLiturgyInfo(entries.value, $liturgy.getCurrentLiturgyId());
  $snackbar.success(t("library.save_success"));
}

/**
 * Salva a liturgia atual diretamente (sem modal de nome), usando os dados do
 * registro já salvo na biblioteca. Se ainda não há liturgia salva para o dia
 * (sem currentLiturgyId), abre o modal de nome para a primeira criação.
 */
async function saveLiturgyDirect() {
  const id = $liturgy.getCurrentLiturgyId();
  if (!id) {
    saveDialog.value = true;
    return;
  }
  const currentEntries = entries.value;
  try {
    const existing = await liturgyLibrary.get(id);
    if (!existing) {
      $liturgy.clearLibraryReferences(id);
      saveDialog.value = true;
      return;
    }
    await liturgyLibrary.save({
      id,
      name: existing.name,
      color: existing.color,
      items: currentEntries,
    });
    $liturgy.setDayLiturgyId(activeDay.value, id);
    await updateAppDataLiturgyInfo(currentEntries, id);
    $snackbar.success(t("library.save_success"));
  } catch (e) {
    reportLiturgyError(e, "save_direct", { has_liturgy_id: true });
    console.error("[Liturgia] saveLiturgyDirect falhou:", e);
    $snackbar.error(t("library.save_error"));
  }
}

async function onLiturgyLoaded() {
  entries.value = normalizeLiturgyEntries($liturgy.entries(activeDay.value));
  const id = $liturgy.getCurrentLiturgyId();
  if (id) $liturgy.setDayLiturgyId(activeDay.value, id);
  await updateAppDataLiturgyInfo(entries.value, $liturgy.getCurrentLiturgyId());
}

/** O seletor devolveu a liturgia escolhida: ela entra no dia ativo do módulo. */
function onLiturgyPicked(pick: LiturgyPick): void {
  $liturgy.set(pick.items, $liturgy.getActiveDay());
  if (pick.id) $liturgy.setCurrentLiturgyId(pick.id);
  void onLiturgyLoaded();
}

async function onLiturgyManaged() {
  const id = $liturgy.getCurrentLiturgyId();
  if (id) $liturgy.setDayLiturgyId(activeDay.value, id);
  await updateAppDataLiturgyInfo(entries.value, $liturgy.getCurrentLiturgyId());
  $snackbar.success(t("library.manage_success"));
}

async function onLiturgyDeleted() {
  await updateAppDataLiturgyInfo(entries.value, $liturgy.getCurrentLiturgyId());
}

let _broadcastUnlisten: (() => void) | null = null;

function handleRibbonAction(action: string) {
  switch (action) {
    case "add":
      openItemDialogRoot();
      break;
    case "add_block":
      openBlockDialog();
      break;
    case "check_all":
      markAll(true);
      break;
    case "uncheck_all":
      markAll(false);
      break;
    case "invert":
      invertSelection();
      break;
    case "delete_selected":
      removeDone();
      break;
    case "copy":
      copySourceDay.value = activeDay.value;
      copyDialog.value = true;
      break;
    case "clear_day":
      clearDayDialog();
      break;
    case "toggle_show_notes":
      toggleNotes();
      break;
    case "toggle_lock":
      toggleLock();
      break;
    case "save":
      saveLiturgyDirect();
      break;
    case "load":
      loadDialog.value = true;
      break;
    case "export":
      void doExport();
      break;
    case "import":
      if (exporting.value || importLock.value) break;
      doImport();
      break;
    case "manage":
      manageDialog.value = true;
      break;
  }
}

function doCopyLiturgy() {
  const source = copySourceDay.value;
  const target = activeDay.value;
  if (source === target) {
    $snackbar.warning(t("copy.same_day"));
    return;
  }
  const sourceLabel = escapeHtml(dayLabels.value[source]);
  const targetLabel = escapeHtml(dayLabels.value[target]);
  const confirmText = t("copy.confirm_text")
    .replace("{source}", sourceLabel)
    .replace("{target}", targetLabel);
  $alert.yesno(
    {
      title: escapeHtml(t("copy.confirm_title")),
      text: confirmText,
      translate: false,
      destructive: true,
    },
    (btn?: string) => {
      if (btn !== "yes") return;
      const newId = () =>
        crypto.randomUUID?.() ?? `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const sourceEntries = normalizeLiturgyEntries($liturgy.entries(source));
      const cloned: LiturgyEntry[] = sourceEntries.map((entry) => {
        if (isCultoBloco<LiturgyItem>(entry)) {
          return {
            ...entry,
            id: newId(),
            items: entry.items.map((item) => ({ ...item, id: newId(), checked: "" })),
          };
        }
        return { ...entry, id: newId(), checked: "" };
      });
      $liturgy.set(cloned, target);
      $liturgy.setDayLiturgyId(target, null);
      $liturgy.setCurrentLiturgyId(null);
      copyDialog.value = false;
    }
  );
}

function clearDayDialog() {
  const dayLabel = escapeHtml(dayLabels.value[activeDay.value]);
  const confirmText = t("clear.confirm_text").replace("{day}", dayLabel);
  $alert.yesno(
    {
      title: escapeHtml(t("clear.confirm_title")),
      text: confirmText,
      translate: false,
      destructive: true,
    },
    (btn?: string) => {
      if (btn !== "yes") return;
      $liturgy.clear(activeDay.value);
      $liturgy.setDayLiturgyId(activeDay.value, null);
      $liturgy.setCurrentLiturgyId(null);
    }
  );
}

const exportDialog = ref(false);
const exportCounts = ref<ExportCounts>({
  liturgy: 0,
  media: 0,
  backgroundSound: 0,
  backgroundProjection: 0,
});
let pendingExport: { name: string; color?: string; items: LiturgyEntry[] } | null = null;

/**
 * Exporta o que está NA TELA — não a versão salva na biblioteca, que pode estar
 * atrás das últimas mudanças. O nome e a cor vêm da liturgia salva deste dia,
 * quando houver; sem ela, o nome é o do dia ("Sábado"). Antes, a janela pergunta
 * o que das bibliotecas vai junto.
 */
async function doExport() {
  if (exporting.value || importing.value || importLock.value) return;
  const currentEntries = entries.value;
  if (!flattenLiturgyItems(currentEntries).length) {
    await exportLiturgy({ name: "", items: currentEntries }, DEFAULT_EXPORT_OPTIONS);
    return;
  }
  const id = $liturgy.getCurrentLiturgyId();
  let name = dayLabels.value[activeDay.value];
  let color: string | undefined;
  if (id) {
    try {
      const saved = await liturgyLibrary.get(id);
      if (saved) {
        name = saved.name;
        color = saved.color;
      }
    } catch (error) {
      reportLiturgyError(error, "export_lookup", { has_liturgy_id: true });
    }
  }
  pendingExport = { name, color, items: currentEntries };
  try {
    exportCounts.value = await countExportFiles(currentEntries);
  } catch (error) {
    reportLiturgyError(error, "export_count");
  }
  exportDialog.value = true;
}

async function confirmExport(options: ExportOptions) {
  const input = pendingExport;
  pendingExport = null;
  if (input) await exportLiturgy(input, options);
}

/*
 * Escuta as ações da ribbon e o pedido de nova anotação.
 *
 * O registro mora no setup — e não dentro do `onMounted`, que espera músicas,
 * vídeos e a liturgia do dia — porque a ribbon fala por broadcast, sem
 * callback e sem fila: o módulo precisa estar ouvindo desde que existe, senão
 * a ação enviada antes do registro simplesmente não chega.
 */
_broadcastUnlisten = Broadcast.listen((data) => {
  if (data?.type === BROADCAST_TYPE.LITURGY_NEW_ANNOTATION) {
    Modules.open("liturgy");
    nextTick(() => {
      openItemDialog();
      form.value.tipo = LiturgyItemTypeEnum.ANOTACAO;
    });
  } else if (data?.type === BROADCAST_TYPE.LITURGY_RIBBON_ACTION) {
    const action = (data?.payload as { action?: string } | undefined)?.action;
    if (action) handleRibbonAction(action);
  }
});

let _warmTimer: ReturnType<typeof setTimeout> | null = null;
const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

onMounted(async () => {
  scheduleMidnightRefresh();
  // Exibe a liturgia do dia antes de carregar catálogos grandes para não
  // travar a thread principal durante module.open:liturgy.
  await syncLiturgyForDay(activeDay.value);
  liturgyAutoLoad.checkAutoLoad();
  _warmTimer = setTimeout(async () => {
    await loadMusicsList();
    await yieldFrame();
    await loadVideosList();
  }, 0);
});

onBeforeUnmount(() => {
  if (_midnightTimer) clearTimeout(_midnightTimer);
  if (_warmTimer) clearTimeout(_warmTimer);
  if (_broadcastUnlisten) _broadcastUnlisten();
});

function onDragLeaveCustom(e: DragEvent) {
  if (!el.value?.contains(e.relatedTarget as Node)) isDraggingOver.value = false;
}
</script>

<style scoped>
.liturgy-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: var(--lj-surface-bg);
  color: var(--lj-text);
  position: absolute;
  inset: 0;
  overflow: hidden;
  font-size: var(--lj-text-md);
}

.liturgy-body {
  flex: 1;
  display: flex;
  overflow: hidden;
  min-height: 0;
}

.liturgy-body__timeline {
  flex: 1;
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.liturgy-mobile-views {
  display: none;
}

@media (max-width: 600px) {
  .liturgy-mobile-views {
    display: block;
    flex-shrink: 0;
    background: var(--lj-surface-bg);
  }

  .liturgy-mobile-views :deep(.lj-tabs__trigger) {
    flex: 1;
    justify-content: center;
    height: 44px;
  }

  .liturgy-body__timeline,
  .liturgy-body__notes {
    width: 100%;
    min-width: 0;
  }

  .liturgy-body--mobile-notes .liturgy-body__timeline,
  .liturgy-body:not(.liturgy-body--mobile-notes) .liturgy-body__notes {
    display: none;
  }

  .liturgy-body__timeline :deep(.liturgy-tl-empty .lj-btn) {
    min-height: 44px;
  }
}

/* O corpo do diálogo já tem folga própria; ao parágrafo cabe só a distância
   até o campo que vem embaixo. */
.liturgy-copy-desc {
  margin: 0 0 var(--lj-space-5);
}

.liturgy-drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 100;
  background: var(--lj-ui-accent-soft);
  border: 3px dashed var(--lj-ui-accent);
  border-radius: var(--lj-radius-md);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--lj-space-5);
  color: var(--lj-ui-accent-text);
  font-size: var(--lj-text-xl);
  font-weight: var(--lj-weight-semibold);
  pointer-events: none;
}

/* Cobre o módulo inteiro enquanto a liturgia é importada: o clique não passa para a lista. */
.liturgy-busy-overlay {
  position: absolute;
  inset: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--lj-space-5);
  background: color-mix(in srgb, var(--lj-surface-bg) 88%, transparent);
  color: var(--lj-text);
  font-size: var(--lj-text-lg);
  font-weight: var(--lj-weight-medium);
}

.liturgy-busy-enter-active,
.liturgy-busy-leave-active {
  transition: opacity var(--lj-transition-fast);
}

.liturgy-busy-enter-from,
.liturgy-busy-leave-to {
  opacity: 0;
}
</style>
