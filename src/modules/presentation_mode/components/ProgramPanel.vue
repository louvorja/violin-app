<template>
  <aside class="pm-program" data-testid="pm-program">
    <header class="pm-program__head">
      <LjIcon :icon="ICONS.LITURGY.SCRIPT" :size="14" class="pm-program__accent" />
      <span class="pm-program__title">{{ tm("panels.program") }}</span>
      <LjPopover :title="tm('program.date')" align="end">
        <template #trigger>
          <button
            type="button"
            class="pm-program__date"
            :title="tm('program.change_date')"
            data-testid="pm-program-date"
          >
            {{ dateLabel }}
          </button>
        </template>
        <div class="pm-program__date-form">
          <LjInput
            :key="dateEpoch"
            type="date"
            size="sm"
            :model-value="date"
            :aria-label="tm('program.date')"
            @update:model-value="onDate"
          />
          <LjButton size="sm" :disabled="isToday" @click="onDate(todayIso())">
            {{ tm("program.today") }}
          </LjButton>
        </div>
      </LjPopover>
      <button
        type="button"
        class="pm-program__icon-btn pm-program__ready"
        :class="{ 'pm-program__ready--issues': problems > 0 }"
        :title="tm('readiness.title')"
        :aria-label="tm('readiness.title')"
        data-testid="pm-program-readiness"
        @click="readinessOpen = true"
      >
        <LjIcon :icon="ICONS.PLAYER.PLAYLIST_CHECK" :size="13" />
        <span v-if="problems > 0" class="pm-program__ready-count">{{ problems }}</span>
      </button>
      <button
        type="button"
        class="pm-program__icon-btn"
        :title="tm('program.settings')"
        :aria-label="tm('program.settings')"
        data-testid="pm-program-settings"
        @click="emit('settings')"
      >
        <LjIcon :icon="ICONS.ACTIONS.EDIT_OUTLINE" :size="13" />
      </button>
    </header>

    <!-- Onde o programa está salvo e o que falta escolher nesta semana. -->
    <div v-if="(church.supported && showsSync) || pending.length" class="pm-program__status">
      <ProgramSyncStatus v-if="showsSync" @configure="emit('settings')" />
      <button
        v-if="pending.length"
        type="button"
        class="pm-program__pending"
        data-testid="pm-program-pending"
        :title="tm('models.pending_hint')"
        @click="editNextPending"
      >
        {{ tm("models.pending", { n: pending.length }) }}
      </button>
    </div>

    <section class="pm-clock">
      <div class="pm-clock__row">
        <div class="pm-clock__col">
          <span class="pm-clock__label">{{ tm("program.now") }}</span>
          <span class="pm-clock__now">{{ nowLabel }}</span>
        </div>
        <!-- Sem programa: não há término a prever; vale há quanto o que está no ar entrou. -->
        <div v-if="!items.length" class="pm-clock__col pm-clock__col--end">
          <span class="pm-clock__label">{{ tm("control.on_air_for") }}</span>
          <span class="pm-clock__end" data-testid="pm-clock-on-air">{{ onAirForLabel }}</span>
        </div>
        <div v-else class="pm-clock__col pm-clock__col--end">
          <span class="pm-clock__label">{{ tm("program.forecast_end") }}</span>
          <span class="pm-clock__end">
            <span :class="{ 'pm-clock__end--late': fc.status === 'late' }">
              {{ formatHHMM(fc.forecastEnd) }}
            </span>
            <span class="pm-clock__planned">/ {{ formatHHMM(fc.plannedEnd) }}</span>
          </span>
        </div>
      </div>
      <div v-if="items.length" class="pm-clock__row pm-clock__row--center">
        <span class="pm-delta" :class="`pm-delta--${fc.status}`" data-testid="pm-delta">
          <LjIcon
            v-if="fc.status !== 'on_time'"
            :icon="fc.status === 'late' ? ICONS.UI.TRENDING_DOWN : ICONS.UI.TRENDING_UP"
            :size="12"
          />
          {{ deltaLabel }}
        </span>
        <span v-if="liveStartedLabel" class="pm-clock__hint">
          {{ tm("program.live_started", { time: liveStartedLabel }) }}
        </span>
      </div>
      <div v-if="items.length" class="pm-progress" role="presentation">
        <span class="pm-progress__done" :style="{ width: `${progress.done}%` }" />
        <span class="pm-progress__live" :style="{ width: `${progress.live}%` }" />
      </div>
      <MusicOverrideToggle />
    </section>

    <div class="pm-program__body">
      <div class="pm-program__list" data-testid="pm-program-list">
        <!-- Sem programa: o módulo funciona igual; o que passa nas telas fica anotado. -->
        <AirHistory
          v-if="!items.length"
          :entries="history"
          :live-id="liveHistoryId ?? null"
          :is-today="isToday"
          @build="emit('new-item')"
          @model="openModels('new')"
          @replay="(entry: HistoryEntry) => emit('replay', entry)"
        />

        <draggable
          v-if="program.entries.length"
          :model-value="program.entries"
          item-key="id"
          group="pm-program-items"
          handle="[data-program-root-handle]"
          tag="div"
          class="pm-program__entries"
          :animation="150"
          ghost-class="pm-drag-ghost"
          @update:model-value="onRootEntries"
        >
          <template #item="{ element }">
            <div
              class="pm-entry"
              :class="isWorshipBlock(element) ? 'pm-block' : 'pm-loose-item'"
              :data-pm-block="isWorshipBlock(element) ? 'true' : undefined"
              :data-program-root-handle="isWorshipBlock(element) ? undefined : ''"
              :style="
                isWorshipBlock(element)
                  ? { '--pm-block-color': element.cor || DEFAULT_COLOR }
                  : undefined
              "
            >
              <template v-if="isWorshipBlock(element)">
                <header
                  class="pm-block__head"
                  :class="{ 'pm-block__head--collapsed': collapsedBlocks[element.id] }"
                  data-program-root-handle
                  @dblclick="emit('edit-block', element.id)"
                >
                  <button
                    type="button"
                    class="pm-block__toggle"
                    :aria-expanded="!collapsedBlocks[element.id]"
                    :title="
                      tm(
                        collapsedBlocks[element.id]
                          ? 'program.expand_block'
                          : 'program.collapse_block'
                      )
                    "
                    :data-testid="`pm-block-toggle-${element.id}`"
                    @click="toggleBlock(element.id)"
                    @dblclick.stop
                  >
                    <LjIcon
                      :icon="
                        collapsedBlocks[element.id] ? ICONS.UI.CHEVRON_RIGHT : ICONS.UI.CHEVRON_DOWN
                      "
                      :size="12"
                    />
                    <span class="pm-block__label">{{ element.label }}</span>
                  </button>
                  <button
                    type="button"
                    class="pm-program__icon-btn pm-block__edit"
                    :title="tm('program.edit_block')"
                    :aria-label="tm('program.edit_block')"
                    @click="emit('edit-block', element.id)"
                  >
                    <LjIcon :icon="ICONS.ACTIONS.EDIT_OUTLINE" :size="11" />
                  </button>
                  <span v-if="collapsedBlocks[element.id]" class="pm-block__info">
                    <span
                      v-if="blockItems(element).some((i) => i.id === liveItemId)"
                      class="pm-block__live"
                      data-testid="pm-block-live"
                    >
                      <span class="pm-block__live-dot" />
                      {{ t("shell.live") }}
                    </span>
                    <span class="pm-block__summary" data-testid="pm-block-summary">
                      {{
                        tm("program.block_done", {
                          done: blockItems(element).filter((i) => doneIds.has(i.id)).length,
                          total: blockItems(element).length,
                        })
                      }}
                    </span>
                  </span>
                  <span v-if="!collapsedBlocks[element.id]" class="pm-block__meta">
                    {{ formatHHMM(blockStartMap.get(element.id) ?? 0) }} ·
                    {{ formatDuration(blockMinutes(program, element.id)) }}
                  </span>
                </header>
                <draggable
                  v-show="!collapsedBlocks[element.id]"
                  :model-value="blockItems(element)"
                  item-key="id"
                  :group="blockGroup"
                  tag="div"
                  class="pm-block__items"
                  :animation="150"
                  ghost-class="pm-drag-ghost"
                  @update:model-value="(list: LiturgyItem[]) => onBlockItems(element.id, list)"
                >
                  <template #item="{ element: child }">
                    <ProgramItemRow v-bind="rowProps(child)" />
                  </template>
                </draggable>
              </template>

              <template v-else>
                <ProgramItemRow v-bind="rowProps(element)" />
              </template>
            </div>
          </template>
        </draggable>

        <!-- O resto da lista é "parte vazia": o botão direito ali cria itens. -->
        <LjContextMenu :items="addMenu">
          <div class="pm-program__filler" data-testid="pm-program-filler" />
        </LjContextMenu>
      </div>

      <LjMenu :items="addMenu" side="top" align="end">
        <template #trigger>
          <button
            type="button"
            class="pm-program__fab"
            :aria-label="t('actions.add')"
            :title="t('actions.add')"
            data-testid="pm-program-fab"
          >
            <LjIcon :icon="ICONS.ACTIONS.ADD" :size="20" />
          </button>
        </template>
      </LjMenu>
    </div>

    <ProgramModelDialog v-model="modelsOpen" :mode="modelsMode" />
    <ReadinessDialog v-model="readinessOpen" />

    <!-- Próximo item: enviar, voltar, travar. Sem item nenhum, o total do programa. -->
    <slot v-if="items.length" name="foot" />
    <footer v-else-if="isToday && history.length" class="pm-program__foot pm-program__foot--save">
      <LjButton
        variant="ghost"
        size="sm"
        block
        :icon="ICONS.ACTIONS.SAVE"
        data-testid="pm-history-save"
        @click="emit('save-history')"
      >
        {{ tm("history.save") }}
      </LjButton>
    </footer>
    <footer v-else class="pm-program__foot">
      <span>{{ countsLabel }}</span>
      <span class="pm-program__total">{{ formatDuration(totalMinutes(program)) }}</span>
    </footer>
  </aside>
</template>

<script setup lang="ts">
import type { LiturgyEntry, LiturgyItem, LiturgySubItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import draggable from "vuedraggable";
import {
  LjButton,
  LjContextMenu,
  LjIcon,
  LjInput,
  LjMenu,
  LjPopover,
  type LjMenuItem,
} from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { useModuleI18n } from "@/composables/useModuleI18n";

import { DEFAULT_COLOR } from "@/modules/liturgy/item";
import ProgramItemRow from "./ProgramItemRow.vue";
import MusicOverrideToggle from "./MusicOverrideToggle.vue";
import AirHistory from "./AirHistory.vue";
import { useAirHistory } from "../composables/useAirHistory";
import type { HistoryEntry } from "../program/history";
import ProgramModelDialog from "./ProgramModelDialog.vue";
import ProgramSyncStatus from "./ProgramSyncStatus.vue";
import { useChurchFolder } from "../composables/useChurchFolder";
import ReadinessDialog from "./ReadinessDialog.vue";
import { todayIso, useProgram } from "../composables/useProgram";
import { sync } from "../composables/programStore";
import { useReadiness } from "../composables/useReadiness";
import { isPending, pendingItems } from "../program/models";
import { applyBlockDrag, applyRootDrag } from "../program/reorder";
import {
  forecast,
  formatDuration,
  formatHHMM,
  minutesOfDate,
  plannedStarts,
  blockMinutes,
  blockStarts,
  totalMinutes,
} from "../program/time";

const emit = defineEmits<{
  activate: [itemId: string];
  /** Um clique: o item vai para a prévia do palco. */
  preview: [itemId: string];
  "edit-item": [itemId: string];
  "edit-block": [blockId: string];
  "new-item": [];
  "new-block": [];
  "new-program": [];
  "duplicate-item": [itemId: string];
  "remove-item": [itemId: string];
  import: [];
  save: [];
  manage: [];
  export: [];
  settings: [];
  "child-preview": [itemId: string, childId: string];
  "child-play": [itemId: string, childId: string];
  /** "Já passou hoje": apresentar de novo uma linha. */
  replay: [entry: HistoryEntry];
  /** "Guardar o que passou como programa". */
  "save-history": [];
}>();

/** O filho de momento que está no ar, para destacar na lista. */
const props = defineProps<{
  liveChildId: string | null;
  /** Sem programa: a linha de "Já passou hoje" que está no ar. */
  liveHistoryId?: string | null;
}>();

const history = useAirHistory().entries;
const church = useChurchFolder();

/**
 * Rascunho sem documento não tem estado de pasta para mostrar. Com pasta ainda
 * não configurada, o convite para configurá-la continua aparecendo.
 */
const showsSync = computed(
  () => program.value.kind === "program" && (!!program.value.id || !church.root.value)
);

/** Sem programa: há quanto o que está no ar entrou (a linha dele no histórico). */
const onAirForLabel = computed(() => {
  const entry = history.value.find((e) => e.id === props.liveHistoryId);
  if (!entry) return "—";
  const s = Math.max(0, Math.floor((now.value.getTime() - entry.at) / 1000));
  const m = Math.floor(s / 60);
  return m >= 60 ? formatDuration(m) : `${m}m${String(s % 60).padStart(2, "0")}s`;
});

const { t, tm, locale } = useModuleI18n(ModuleEnum.PRESENTATION_MODE);
const {
  date,
  program,
  items,
  selectedItemId,
  liveItemId,
  liveStartedAt,
  doneIds,
  skippedIds,
  openItems,
  collapsedBlocks,
  toggleBlock,
  nextItemId,
  preparedItemId,
  setDate,
  setDone,
  startHere,
  setEntries,
  select,
  toggleOpen,
  updateItem,
} = useProgram();

const now = ref(new Date());
let clock: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  clock = setInterval(() => (now.value = new Date()), 1000);
});
onBeforeUnmount(() => {
  if (clock) clearInterval(clock);
});

const isToday = computed(() => date.value === todayIso(now.value));

const dateLabel = computed(() => {
  const [y, m, d] = date.value.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  const weekday = day.toLocaleDateString(locale.value, { weekday: "short" }).replace(".", "");
  return `${weekday} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
});

/** Muda para remontar o campo de data quando a troca é recusada (conflito). */
const dateEpoch = ref(0);

function onDate(value: string | number | null): void {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    // A data só muda se o programa não estiver em conflito; senão o campo é
    // remontado, para não continuar mostrando a data que foi recusada.
    void setDate(value).then((ok) => {
      if (!ok) dateEpoch.value++;
    });
  }
}

const nowLabel = computed(() =>
  now.value.toLocaleTimeString(locale.value, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
);

const blockCount = computed(
  () => program.value.entries.filter((entry) => isWorshipBlock(entry)).length
);
const itemStartMap = computed(() => plannedStarts(program.value));
const blockStartMap = computed(() => blockStarts(program.value));

const fc = computed(() =>
  forecast(program.value, {
    // Só o programa de hoje corre contra o relógio.
    now: isToday.value ? minutesOfDate(now.value) : null,
    liveItemId: liveItemId.value,
    liveStartedAt: liveStartedAt.value,
    doneIds: doneIds.value,
  })
);

const deltaLabel = computed(() => {
  const minutes = Math.round(Math.abs(fc.value.deltaMinutes));
  if (fc.value.status === "late") return tm("program.late", { minutes });
  if (fc.value.status === "early") return tm("program.early", { minutes });
  return tm("program.on_time");
});

const liveStartedLabel = computed(() =>
  liveStartedAt.value === null ? "" : formatHHMM(liveStartedAt.value)
);

const progress = computed(() => {
  const total = totalMinutes(program.value);
  if (!total) return { done: 0, live: 0 };
  const done = items.value
    .filter((i) => doneIds.value.has(i.id))
    .reduce((sum, i) => sum + (i.duration || 0), 0);
  const live = items.value.find((i) => i.id === liveItemId.value)?.duration ?? 0;
  return { done: (done / total) * 100, live: (live / total) * 100 };
});

const countsLabel = computed(() => {
  const prefix = `modules.${ModuleEnum.PRESENTATION_MODE}.program`;
  return `${t(`${prefix}.blocks_count`, blockCount.value)} · ${t(
    `${prefix}.items_count`,
    items.value.length
  )}`;
});

/** "+" flutuante e botão direito na parte vazia da lista. */
const addMenu = computed<LjMenuItem[]>(() => [
  {
    label: tm("ribbon.btn.new_program"),
    icon: ICONS.UI.FILE_PLUS,
    action: () => emit("new-program"),
  },
  { label: tm("ribbon.btn.new_item"), icon: ICONS.ACTIONS.ADD, action: () => emit("new-item") },
  {
    label: tm("ribbon.btn.new_block"),
    icon: ICONS.ACTIONS.ADD_BOX,
    action: () => emit("new-block"),
  },
  { separator: true },
  {
    label: tm("ribbon.btn.load_program"),
    icon: ICONS.ACTIONS.FOLDER_OPEN,
    action: () => emit("import"),
  },
  // Em tela cheia o ribbon some: o que ele faz com o programa tem que estar aqui.
  {
    label: tm("ribbon.btn.save_program"),
    icon: ICONS.ACTIONS.SAVE,
    action: () => emit("save"),
  },
  {
    label: tm("ribbon.btn.manage_program"),
    icon: ICONS.ACTIONS.FILE_SETTINGS,
    action: () => emit("manage"),
  },
  {
    label: tm("ribbon.btn.export_program"),
    icon: ICONS.ACTIONS.EXPORT,
    action: () => emit("export"),
  },
  { separator: true },
  {
    label: tm("models.new_title"),
    icon: ICONS.LITURGY.SCRIPT,
    action: () => openModels("new"),
  },
  {
    label: tm("models.save_title"),
    icon: ICONS.ACTIONS.SAVE,
    disabled: !items.value.length,
    action: () => openModels("save"),
  },
]);

/* ─── Modelos, pendências e "pronto para o culto" ─── */

const modelsOpen = ref(false);
const modelsMode = ref<"new" | "save">("new");
function openModels(mode: "new" | "save"): void {
  modelsMode.value = mode;
  modelsOpen.value = true;
}

const pending = computed(() => pendingItems(program.value));

/** Leva de pendência em pendência: abre a edição da primeira. */
function editNextPending(): void {
  const first = pending.value[0];
  if (!first) return;
  select(first.id);
  emit("edit-item", first.id);
}

/**
 * Item que ainda não tem conteúdo não vai ao ar: o duplo clique abre a escolha.
 * O marcador anda do mesmo jeito — é o momento do culto.
 */
function onActivate(item: LiturgyItem): void {
  emit("activate", item.id);
  if (isPending(item)) emit("edit-item", item.id);
}

const readiness = useReadiness();
const problems = readiness.problems;
const readinessOpen = ref(false);
/** Abriu o programa de hoje com algo faltando: mostra uma vez por dia. */
const shownFor = new Set<string>();
let readinessTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  program,
  (p) => {
    if (readinessTimer) clearTimeout(readinessTimer);
    // Montar o programa é editar várias vezes seguidas: confere depois que assenta.
    readinessTimer = setTimeout(async () => {
      await readiness.check(p);
      const today = p.date === todayIso();
      if (today && problems.value > 0 && p.entries.length && !shownFor.has(p.date)) {
        shownFor.add(p.date);
        readinessOpen.value = true;
      }
    }, 1500);
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  if (readinessTimer) clearTimeout(readinessTimer);
});

/** Menu do item: reproduzir e editar em cima (como no FreeShow); o resto embaixo. */
function itemMenu(item: LiturgyItem): { quick: LjMenuItem[]; items: LjMenuItem[] } {
  return {
    quick: [
      {
        label: tm("library.play"),
        icon: ICONS.PLAYER.PLAY,
        action: () => emit("activate", item.id),
      },
      {
        label: t("actions.edit"),
        icon: ICONS.ACTIONS.EDIT_OUTLINE,
        action: () => emit("edit-item", item.id),
      },
    ],
    items: [
      { label: tm("library.preview"), icon: ICONS.UI.EYE, action: () => onSelect(item.id) },
      { separator: true },
      doneIds.value.has(item.id)
        ? {
            label: tm("program.mark_undone"),
            icon: ICONS.ACTIONS.UNDO,
            action: () => setDone(item.id, false),
          }
        : {
            label: tm("program.mark_done"),
            icon: ICONS.UI.CHECK,
            action: () => setDone(item.id, true),
          },
      {
        label: tm("program.start_here"),
        icon: ICONS.PLAYER.FAST_FORWARD,
        action: () => startHere(item.id),
      },
      { separator: true },
      {
        label: t("actions.clone"),
        icon: ICONS.ACTIONS.DUPLICATE,
        action: () => emit("duplicate-item", item.id),
      },
      {
        label: tm("ribbon.btn.delete_item"),
        icon: ICONS.ACTIONS.DELETE,
        action: () => emit("remove-item", item.id),
      },
    ],
  };
}

function onSelect(itemId: string): void {
  select(itemId);
  emit("preview", itemId);
}

/** Blocos e itens dentro de blocos compartilham o grupo; bloco não entra em bloco. */
const blockGroup = {
  name: "pm-program-items",
  put: (_to: unknown, _from: unknown, dragEl: HTMLElement | null) =>
    dragEl?.dataset?.pmBlock !== "true",
};

function blockItems(entry: unknown): LiturgyItem[] {
  return isWorshipBlock<LiturgyItem>(entry) ? entry.items : [];
}

function onRootEntries(list: LiturgyEntry[]): void {
  setEntries(applyRootDrag(program.value.entries, list));
}

function onBlockItems(blockId: string, list: LiturgyItem[]): void {
  setEntries(applyBlockDrag(program.value.entries, blockId, list));
}

function rowProps(element: LiturgyItem) {
  return {
    item: element,
    start: formatHHMM(itemStartMap.value.get(element.id) ?? 0),
    live: element.id === liveItemId.value,
    next: element.id === nextItemId.value,
    done: doneIds.value.has(element.id),
    skipped: skippedIds.value.has(element.id),
    prepared: element.id === preparedItemId.value,
    selected: element.id === selectedItemId.value,
    open: !!openItems.value[element.id],
    menu: itemMenu(element),
    liveChildId: element.id === liveItemId.value ? props.liveChildId : null,
    onSelect: () => onSelect(element.id),
    onActivate: () => onActivate(element),
    onChildPreview: (childId: string) => emit("child-preview", element.id, childId),
    onChildPlay: (childId: string) => emit("child-play", element.id, childId),
    onChildren: (list: LiturgySubItem[]) => updateItem(element.id, { children: list }),
    onToggle: () => toggleOpen(element.id),
    onEdit: () => emit("edit-item", element.id),
    onSetDone: (value: boolean) => setDone(element.id, value),
  };
}
</script>

<style scoped>
.pm-program {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--lj-surface-bg);
  border-right: 1px solid var(--lj-surface-border);
}

.pm-program__head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  flex-shrink: 0;
  background: var(--lj-surface-bg-soft);
  border-bottom: 1px solid var(--lj-surface-border);
}

.pm-program__accent {
  color: var(--lj-orange);
}

.pm-program__title {
  font-weight: var(--lj-weight-semibold);
  white-space: nowrap;
}

.pm-program__date {
  margin-left: auto;
  padding: 1px 4px;
  border: none;
  border-radius: 3px;
  background: transparent;
  font-family: var(--lj-font-mono);
  font-size: 10.5px;
  color: var(--lj-text-subtle);
  white-space: nowrap;
  cursor: pointer;
}

.pm-program__date:hover {
  background: var(--lj-hover-bg);
  color: var(--lj-text);
}

.pm-program__date-form {
  display: flex;
  gap: var(--lj-space-3);
  align-items: center;
}

.pm-program__icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--lj-text-muted);
  cursor: pointer;
}

.pm-program__icon-btn:hover {
  background: var(--lj-hover-bg);
  color: var(--lj-text);
}

.pm-program__ready {
  position: relative;
  width: auto;
  min-width: 20px;
  gap: 2px;
  padding: 0 3px;
}

/* Neutro de propósito: laranja é só o "no ar". */
.pm-program__ready--issues {
  color: var(--lj-text);
  font-weight: 700;
}

.pm-program__ready-count {
  font-family: var(--lj-font-mono);
  font-size: 10px;
}

.pm-program__status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 22px;
  padding: 0 6px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--lj-surface-border);
}

.pm-program__pending {
  margin-left: auto;
  padding: 1px 6px;
  border: 1px dashed var(--lj-text-subtle);
  border-radius: 3px;
  background: transparent;
  color: var(--lj-text);
  font-size: 10.5px;
  white-space: nowrap;
  cursor: pointer;
}

.pm-program__pending:hover {
  background: var(--lj-hover-bg);
}

.pm-clock {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px;
  flex-shrink: 0;
  background: var(--lj-surface-bg-soft);
  border-bottom: 1px solid var(--lj-surface-border);
}

.pm-clock__row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.pm-clock__row--center {
  align-items: center;
  gap: 6px;
}

.pm-clock__col {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.pm-clock__col--end {
  margin-left: auto;
  text-align: right;
}

.pm-clock__label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--lj-text-subtle);
}

.pm-clock__now {
  font-family: var(--lj-font-mono);
  font-size: 22px;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  color: var(--lj-text);
}

.pm-clock__end {
  font-family: var(--lj-font-mono);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: var(--lj-text);
}

.pm-clock__end--late {
  color: var(--lj-live-late-text);
}

.pm-clock__planned {
  color: var(--lj-text-subtle);
}

.pm-clock__hint {
  font-size: 10.5px;
  color: var(--lj-text-subtle);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pm-delta {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  padding: 2px 6px;
  border: 1px solid var(--lj-surface-border);
  border-radius: 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--lj-text-muted);
  transition:
    background 200ms var(--lj-ease),
    color 200ms var(--lj-ease);
}

.pm-delta--late {
  background: var(--lj-danger-soft);
  border-color: var(--lj-danger-border);
  color: var(--lj-live-late-text);
}

.pm-delta--early {
  background: var(--lj-success-soft);
  border-color: var(--lj-live-early-border);
  color: var(--lj-live-early-text);
}

.pm-progress {
  display: flex;
  height: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--lj-surface-border);
}

.pm-progress__done {
  background: var(--lj-live-select);
  transition: width 200ms var(--lj-ease);
}

.pm-progress__live {
  background: var(--lj-orange);
  transition: width 200ms var(--lj-ease);
}

.pm-program__list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.pm-program__entries {
  display: flex;
  flex-direction: column;
}

/* Espaço para o "+" não cobrir o último item. */
.pm-program__filler {
  flex: 1;
  min-height: 64px;
}

.pm-program__fab {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 2px solid var(--lj-orange);
  border-radius: 50%;
  background: var(--lj-surface-bg);
  color: var(--lj-orange);
  box-shadow: 0 2px 8px var(--lj-black-alpha-30);
  cursor: pointer;
  transition:
    background 120ms var(--lj-ease),
    color 120ms var(--lj-ease);
}

.pm-program__fab:hover,
.pm-program__fab[data-state="open"] {
  background: var(--lj-orange);
  color: var(--lj-white);
}

.pm-program__fab:focus-visible {
  outline: none;
  box-shadow: var(--lj-ui-focus);
}

.pm-program__body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.pm-program__empty {
  padding: var(--lj-space-4);
}

/* A coluna é estreita: as ações do vazio ficam uma embaixo da outra. */
.pm-program__empty :deep(.lj-empty__actions) {
  flex-direction: column;
  align-items: stretch;
  width: 100%;
}

.pm-block {
  --pm-block-color: var(--lj-surface-border);
}

/* Bloco na cor escolhida, em tom bem mais claro (como `.tl-bloco` na liturgia). */
.pm-block__head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 4px;
  background: color-mix(in oklab, var(--pm-block-color) 10%, var(--lj-surface-bg-soft));
  border-top: 1px solid color-mix(in oklab, var(--pm-block-color) 22%, transparent);
  border-bottom: 1px solid color-mix(in oklab, var(--pm-block-color) 22%, transparent);
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: var(--lj-text-subtle);
}

.pm-block__label {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: color-mix(in oklab, var(--pm-block-color) 70%, var(--lj-text));
}

.pm-block__edit {
  width: 16px;
  height: 16px;
  opacity: 0;
}

.pm-block__head:hover .pm-block__edit,
.pm-block__edit:focus-visible {
  opacity: 1;
}

.pm-block__toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  margin: -2px 0 -2px -4px;
  padding: 2px 4px;
  border: 0;
  border-radius: var(--lj-radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  cursor: pointer;
}

.pm-block__toggle:hover {
  background: var(--lj-hover-bg);
  color: var(--lj-text);
}

.pm-block__toggle:focus-visible {
  outline: none;
  box-shadow: var(--lj-ui-focus);
}

.pm-block__head--collapsed {
  padding-bottom: 6px;
}

/* Recolhida, o resumo vai para a direita no lugar do horário. */
.pm-block__info {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex-shrink: 0;
}

.pm-block__summary {
  margin-left: auto;
}

.pm-block__head--collapsed .pm-block__live + .pm-block__summary {
  margin-left: 0;
}

.pm-block__summary {
  flex-shrink: 0;
  font-family: var(--lj-font-mono);
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
}

.pm-block__live {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  color: var(--lj-danger);
  letter-spacing: 0.4px;
}

.pm-block__live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.pm-block__meta {
  margin-left: auto;
  flex-shrink: 0;
  font-family: var(--lj-font-mono);
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
}

/* Sessão vazia continua recebendo item arrastado. */
.pm-block__items {
  min-height: 6px;
  background: color-mix(in oklab, var(--pm-block-color) 7%, transparent);
}

.pm-block__items:empty {
  min-height: 24px;
}

.pm-block__items :deep(.pm-drag-ghost) {
  opacity: 0.5;
}

.pm-program__foot--save {
  padding: 6px 8px;
}

.pm-program__foot {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 8px;
  flex-shrink: 0;
  background: var(--lj-surface-bg-soft);
  border-top: 1px solid var(--lj-surface-border);
  font-size: 10.5px;
  color: var(--lj-text-subtle);
}

.pm-program__total {
  margin-left: auto;
  font-family: var(--lj-font-mono);
}
</style>

<style>
html[data-theme="dark"] .pm-block__head {
  background: color-mix(in oklab, var(--pm-block-color) 20%, var(--lj-surface-bg-soft));
  border-color: color-mix(in oklab, var(--pm-block-color) 35%, transparent);
}
html[data-theme="dark"] .pm-block__label {
  color: color-mix(in oklab, var(--pm-block-color) 42%, var(--lj-white));
}
</style>
