<template>
  <LjDialog v-model="internalShow" :title="title || t('library.load_title')" size="md">
    <div class="llo-search">
      <LjInput
        v-model="search"
        autofocus
        :icon="ICONS.ACTIONS.SEARCH"
        :placeholder="t('library.load_search')"
        :aria-label="t('library.load_search')"
      />
    </div>

    <div v-if="hasAnything" class="llo-list">
      <!-- A liturgia do dia da semana, mesmo sem estar salva na biblioteca. -->
      <div
        v-if="filteredOption"
        class="llo-item"
        data-kind="liturgy"
        data-testid="llo-option-extra"
      >
        <button type="button" class="llo-item__main" @click="pickOption(filteredOption)">
          <LjIcon
            :icon="ICONS.MODULES.LITURGY"
            :size="18"
            :color="DEFAULT_COLOR"
            class="llo-item__icon"
          />
          <span class="llo-item__text">
            <span class="llo-item__name">{{ filteredOption.name }}</span>
            <span v-if="filteredOption.subtitle" class="llo-item__date">
              {{ filteredOption.subtitle }}
            </span>
          </span>
        </button>
      </div>

      <div
        v-for="item in filtered"
        :key="item.id"
        class="llo-item"
        :data-kind="item.kind"
        :data-testid="`llo-item-${item.kind}`"
      >
        <button type="button" class="llo-item__main" @click="pickLibrary(item)">
          <LjIcon
            :icon="iconFor(item)"
            :size="18"
            :color="item.color || DEFAULT_COLOR"
            class="llo-item__icon"
            :title="kindLabel(item)"
          />
          <span class="llo-item__text">
            <span class="llo-item__name">{{ item.name }}</span>
            <span v-if="metaLine(item)" class="llo-item__date">
              <span class="llo-item__kind">{{ kindLabel(item) }}</span>
              <span v-for="part in metaLine(item)" :key="part">{{ part }}</span>
            </span>
          </span>
        </button>

        <LjButton
          size="sm"
          variant="ghost"
          icon-only
          :icon="ICONS.ACTIONS.COPY"
          :title="t('actions.clone')"
          :aria-label="t('actions.clone')"
          @click.stop="duplicateItem(item)"
        />
        <LjButton
          size="sm"
          variant="ghost"
          icon-only
          class="llo-btn-danger"
          :icon="ICONS.ACTIONS.DELETE"
          :title="t('actions.delete')"
          :aria-label="t('actions.delete')"
          @click.stop="deleteItem(item)"
        />
      </div>
    </div>

    <LjEmpty
      v-else-if="!library.loading.value"
      class="llo-feedback"
      :icon="ICONS.LITURGY.SCRIPT"
      :title="t('library.load_empty')"
    />

    <LjProgress v-if="library.loading.value" class="llo-feedback" indeterminate />
  </LjDialog>
</template>

<script setup lang="ts">
import { newWorshipDocId } from "@/types/WorshipDoc";
import { useLiturgyI18n } from "@modules/liturgy/i18n";
import { ref, computed, watch } from "vue";
import { LjButton, LjDialog, LjEmpty, LjIcon, LjInput, LjProgress } from "@components/ui";
import $alert, { escapeHtml } from "@helpers/Alert";
import { useLiturgyLibrary, WEEKDAY_KEYS } from "@modules/liturgy/composables/useLiturgyLibrary";
import { DEFAULT_COLOR } from "@modules/liturgy/composables/useLiturgyItems";
import { ICONS } from "@/config/Icons";
import { localeTag } from "@helpers/DateTime";
import { programToLiturgy } from "@helpers/ProgramToLiturgy";

import type { LiturgyOptionExtra, WorshipLibraryItem, WorshipPick } from "@/types/LiturgyLibrary";

const props = defineProps<{
  modelValue: boolean;
  /** Título alternativo (o Modo apresentação usa “Carregar programa”). */
  title?: string;
  /** A liturgia do dia da semana, mostrada acima da biblioteca. */
  optionExtra?: LiturgyOptionExtra | null;
  /** Avisa o módulo hospedeiro antes de remover (ex.: cancelar flush pendente). */
  beforeDelete?: (item: WorshipLibraryItem) => void | Promise<void>;
}>();
const emit = defineEmits<{
  "update:modelValue": [v: boolean];
  picked: [item: WorshipPick];
  deleted: [id: string];
}>();

const { t, locale } = useLiturgyI18n();

const library = useLiturgyLibrary();
const internalShow = ref(props.modelValue);
watch(
  () => props.modelValue,
  (v) => {
    internalShow.value = v;
  }
);
watch(internalShow, (v) => emit("update:modelValue", v));

const search = ref("");
const allItems = ref<WorshipLibraryItem[]>([]);

const filteredOption = computed(() => {
  const option = props.optionExtra;
  if (!option?.entries.length) return null;
  const q = search.value.trim().toLowerCase();
  if (!q) return option;
  return `${option.name} ${option.subtitle ?? ""}`.toLowerCase().includes(q) ? option : null;
});

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return allItems.value;
  return allItems.value.filter((i) => {
    const date = i.kind === "program" ? i.date : "";
    return `${i.name} ${date}`.toLowerCase().includes(q);
  });
});

const hasAnything = computed(() => !!filteredOption.value || !!filtered.value?.length);

watch(internalShow, async (v) => {
  if (v) {
    search.value = "";
    allItems.value = await library.listAll();
  }
});

function iconFor(item: WorshipLibraryItem): string {
  return item.kind === "program" ? ICONS.MODULES.PRESENTATION_MODE : ICONS.MODULES.LITURGY;
}

function kindLabel(item: WorshipLibraryItem): string {
  return t(item.kind === "program" ? "library.kind_program" : "library.kind_liturgy");
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(localeTag(locale.value));
}

function formatProgramDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString(localeTag(locale.value));
}

/** O vínculo da liturgia, do jeito que ele decide a data do programa. */
function bindingLabel(item: WorshipLibraryItem): string {
  const binding = item.binding;
  if (!binding) return "";
  if (binding.type === "day_of_week") {
    const key = WEEKDAY_KEYS[Number(binding.value)];
    return key ? t(`library.weekday_${key}`) : "";
  }
  if (binding.type === "date") {
    const date = new Date(`${binding.value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(localeTag(locale.value));
  }
  if (binding.type === "thirteenth_sabbath") return t("library.manage_binding_13th");
  return "";
}

function metaLine(item: WorshipLibraryItem): string[] {
  if (item.kind === "program") {
    return [formatProgramDate(item.date), item.plannedStart].filter(Boolean);
  }
  return [item.updatedAt ? formatDate(item.updatedAt) : "", bindingLabel(item)].filter(Boolean);
}

function pickOption(option: LiturgyOptionExtra): void {
  confirmPick({
    kind: "liturgy",
    id: null,
    name: option.name,
    color: DEFAULT_COLOR,
    entries: option.entries,
    binding: null,
  });
}

async function pickLibrary(item: WorshipLibraryItem): Promise<void> {
  const full = await library.get(item.id);
  if (!full) return;
  confirmPick({
    kind: full.kind,
    id: full.id,
    name: full.name,
    color: full.color,
    entries: full.entries,
    binding: full.binding ?? null,
    ...(full.kind === "program" ? { date: full.date, plannedStart: full.plannedStart } : {}),
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
  });
}

function confirmPick(pick: WorshipPick): void {
  $alert.yesno(
    {
      title: props.title || t("library.load_title"),
      text: t("library.load_confirm"),
    },
    (btn?: string) => {
      if (btn !== "yes") return;
      internalShow.value = false;
      emit("picked", pick);
    }
  );
}

async function duplicateItem(item: WorshipLibraryItem) {
  const full = await library.get(item.id);
  if (!full) return;
  let name = `${t("library.duplicate_prefix")} ${full.name}`;
  let n = 1;
  while (await library.getByNameAny(name)) {
    n++;
    name = `${t("library.duplicate_prefix_n", { n })} ${full.name}`;
  }
  let entries = full.entries;
  let successText = t("library.duplicate_success", { name: escapeHtml(name) });
  if (full.kind === "program") {
    // Programa é único por data: a cópia vai para a biblioteca como liturgia
    // reutilizável, com o mesmo conteúdo convertido.
    entries = programToLiturgy(full, () => newWorshipDocId());
  }
  const saved = await library.save({
    name,
    entries,
    color: full.color,
    binding: null,
  });
  if (full.kind === "program") {
    successText = t("library.duplicate_program_success", { name: escapeHtml(saved.name) });
  }
  $alert.info({ text: successText, translate: false });
  allItems.value = await library.listAll();
}

async function deleteItem(item: WorshipLibraryItem) {
  const confirmKey =
    item.kind === "program" ? "library.delete_confirm_program" : "library.delete_confirm";
  $alert.yesno(
    {
      title: t("actions.delete"),
      text: t(confirmKey, { name: escapeHtml(item.name) }),
      translate: false,
      destructive: true,
    },
    async (btn?: string) => {
      if (btn !== "yes") return;
      await props.beforeDelete?.(item);
      await library.remove(item.id);
      allItems.value = await library.listAll();
      emit("deleted", item.id);
    }
  );
}
</script>

<!-- O corpo do diálogo viaja num portal, mas é compilado AQUI (slot do
     consumidor), então o Vue carimba o atributo de escopo nele — inclusive na
     raiz dos primitivos filhos — e `scoped` funciona normalmente. -->
<style scoped>
/* O LjInput encaminha `class` ao <input> interno (inheritAttrs: false), então
   o alvo precisa ser a raiz do componente. Ele é inline-flex e encolhe para o
   conteúdo; sem isto o campo não ocupa a linha inteira do diálogo. */
.llo-search {
  margin-bottom: var(--lj-space-5);
}

.llo-search :deep(.lj-input) {
  display: flex;
  width: 100%;
}

/* Lista sem primitivo equivalente no catálogo: moldura única com divisores,
   como a v-list que estava aqui. `overflow: hidden auto` mantém o recorte dos
   cantos arredondados enquanto a rolagem vertical continua. */
.llo-list {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow: hidden auto;
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-md);
}

.llo-item {
  display: flex;
  align-items: center;
  gap: var(--lj-space-2);
  padding-right: var(--lj-space-3);
}

.llo-item + .llo-item {
  border-top: 1px solid var(--lj-surface-divider);
}

.llo-item:hover {
  background: var(--lj-surface-bg-hover);
}

/* A linha inteira carrega a ação de carregar; os botões de duplicar e excluir
   ficam de fora dela porque botão dentro de botão é markup inválido. */
.llo-item__main {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: var(--lj-space-5);
  padding: var(--lj-space-4) var(--lj-space-5);
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.llo-item__main:focus-visible {
  outline: none;
  box-shadow: var(--lj-ui-focus);
}

.llo-item__icon {
  flex-shrink: 0;
}

.llo-item__text {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-1);
  min-width: 0;
}

.llo-item__name {
  overflow: hidden;
  color: var(--lj-text);
  font-size: var(--lj-text-base);
  font-weight: var(--lj-weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.llo-item__date {
  display: flex;
  align-items: center;
  gap: var(--lj-space-2);
  color: var(--lj-text-muted);
  font-size: var(--lj-text-sm);
}

/* Tipo do documento (liturgia/programa): o ícone já muda; o selo reforça. */
.llo-item__kind {
  padding: 0 var(--lj-space-2);
  border-radius: var(--lj-radius-sm);
  background: var(--lj-surface-bg-soft);
  color: var(--lj-text-muted);
  font-size: var(--lj-text-xs);
}

/* Exclusão discreta: mantém o fantasma do LjButton e só troca a cor. O seletor
   descendente supera a regra `.lj-btn--ghost` do próprio primitivo. */
.llo-item .llo-btn-danger {
  color: var(--lj-danger);
}

.llo-item .llo-btn-danger:hover {
  background: var(--lj-danger-soft);
  color: var(--lj-danger);
}

.llo-feedback {
  margin-top: var(--lj-space-4);
}
</style>
