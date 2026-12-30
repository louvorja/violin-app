<template>
  <LjDialog v-model="internalShow" :title="dialogTitle" size="md">
    <LjField layout="column" :label="nameLabel" :error="nameError">
      <LjInput v-model="form.name" autofocus @keyup.enter="doSave" />
    </LjField>

    <LjField layout="column" :label="t('inputs.color')">
      <LjPopover :title="t('inputs.color')">
        <template #trigger>
          <LjButton
            size="md"
            class="lmd-color-trigger"
            :icon-end="ICONS.UI.MENU_DOWN"
            :aria-label="t('inputs.color')"
          >
            <span class="lmd-color-trigger__inner">
              <span class="lmd-color-trigger__dot" :style="{ background: form.color }" />
              <span class="lmd-color-trigger__hex">{{ form.color.toUpperCase() }}</span>
            </span>
          </LjButton>
        </template>
        <LjColorPicker v-model="form.color" :presets="COLORS" :label="t('inputs.color')" />
      </LjPopover>
    </LjField>

    <LjDivider class="lmd-divider" />

    <LjField
      layout="column"
      :label="t('library.manage_binding')"
      :error="bindingError"
      class="lmd-binding-field"
    >
      <LjSelect
        :model-value="bindingType"
        :items="bindingOptions"
        @update:model-value="onBindingTypeChange(String($event))"
      />
    </LjField>

    <LjSelect
      v-if="bindingType === 'day_of_week'"
      :model-value="bindingValue"
      :items="dayOptions"
      item-label="title"
      :placeholder="t('library.manage_binding_day_placeholder')"
      @update:model-value="bindingValue = String($event)"
    />

    <LjInput v-if="bindingType === 'date'" v-model="bindingValue" type="date" />

    <template #footer>
      <LjButton size="sm" variant="ghost" @click="internalShow = false">
        {{ t("actions.cancel") }}
      </LjButton>
      <LjButton
        size="sm"
        variant="primary"
        :icon="ICONS.UI.CHECK"
        :disabled="!form.name.trim()"
        @click="doSave"
      >
        {{ t("actions.save") }}
      </LjButton>
    </template>
  </LjDialog>
</template>

<script setup lang="ts">
import type { LiturgyBinding } from "@/types/WorshipDoc";
import { useLiturgyI18n } from "@modules/liturgy/i18n";
import { computed, reactive, ref, watch } from "vue";
import {
  LjButton,
  LjColorPicker,
  LjDialog,
  LjDivider,
  LjField,
  LjInput,
  LjPopover,
  LjSelect,
} from "@components/ui";
import { ICONS } from "@/config/Icons";
import { DEFAULT_COLOR } from "@modules/liturgy/item";
import { COLORS } from "@modules/liturgy/composables/useLiturgyItems";
import { useLiturgyLibrary, WEEKDAY_KEYS } from "@modules/liturgy/composables/useLiturgyLibrary";

export interface WorshipMeta {
  name: string;
  color: string;
  binding: LiturgyBinding | null;
}

const { t } = useLiturgyI18n();

const emit = defineEmits<{
  (e: "update:modelValue", v: boolean): void;
  (e: "submit", meta: WorshipMeta): void;
}>();
const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    title?: string;
    nameLabel?: string;
    /** Id do documento editado (para permitir manter o próprio nome). */
    docId?: string | null;
    initial?: Partial<WorshipMeta> | null;
  }>(),
  { title: "", nameLabel: "", docId: null, initial: null }
);

const library = useLiturgyLibrary();
const internalShow = ref(props.modelValue);
watch(
  () => props.modelValue,
  (v) => {
    internalShow.value = v;
  }
);
watch(internalShow, (v) => emit("update:modelValue", v));

const dialogTitle = computed(() => props.title || t("library.manage_title"));
const nameLabel = computed(() => props.nameLabel || t("library.manage_name"));
const form = reactive({ name: "", color: DEFAULT_COLOR });
const bindingType = ref("");
const bindingValue = ref("");
const nameError = ref("");
const bindingError = ref("");

const bindingOptions = computed(() => [
  { value: "", label: t("library.manage_binding_none") },
  { value: "day_of_week", label: t("library.manage_binding_day") },
  { value: "date", label: t("library.manage_binding_date") },
  { value: "thirteenth_sabbath", label: t("library.manage_binding_13th") },
]);

const dayOptions = computed(() =>
  WEEKDAY_KEYS.map((key, index) => ({
    title: t(`library.weekday_${key}`),
    value: String(index),
  }))
);

watch(
  internalShow,
  (v) => {
    if (!v) return;
    nameError.value = "";
    bindingError.value = "";
    form.name = props.initial?.name ?? "";
    form.color = props.initial?.color || DEFAULT_COLOR;
    const binding = props.initial?.binding ?? null;
    bindingType.value = binding?.type ?? "";
    bindingValue.value = binding?.value ?? "";
  },
  { immediate: true }
);

function onBindingTypeChange(value: string): void {
  if (value === bindingType.value) return;
  bindingType.value = value;
  // Dia da semana, data e 13º sábado têm formatos diferentes: não reaproveita
  // o valor do tipo anterior.
  bindingValue.value = "";
  bindingError.value = "";
}

function validBindingValue(type: string, value: string): boolean {
  const trimmed = value.trim();
  if (type === "day_of_week") return /^[0-6]$/.test(trimmed);
  if (type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  if (type === "thirteenth_sabbath") return true;
  return false;
}

function binding(): LiturgyBinding | null {
  if (!bindingType.value) return null;
  if (!validBindingValue(bindingType.value, bindingValue.value)) return null;
  return {
    type: bindingType.value as LiturgyBinding["type"],
    value: bindingValue.value.trim(),
  };
}

async function doSave() {
  const n = form.name.trim();
  if (!n) return;
  nameError.value = "";
  bindingError.value = "";
  if (bindingType.value && !binding()) {
    bindingError.value = t(
      bindingType.value === "date"
        ? "library.manage_binding_date_required"
        : "library.manage_binding_day_required"
    );
    return;
  }
  const existing = await library.getByNameAny(n);
  if (existing && existing.id !== props.docId) {
    nameError.value = t("library.name_exists");
    return;
  }
  emit("submit", { name: n, color: form.color, binding: binding() });
}
</script>

<style scoped>
/* ====================== Seletor de cor ====================== */
.lmd-color-trigger__inner {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-3);
}

.lmd-color-trigger__dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(var(--lj-on-surface-ch), 0.2);
  flex-shrink: 0;
  forced-color-adjust: none;
}

.lmd-color-trigger__hex {
  font-family: var(--lj-font-mono);
  font-size: var(--lj-text-sm);
  color: var(--lj-text-muted);
}

/* ====================== Seção de vínculo ====================== */
.lmd-divider {
  margin: var(--lj-space-5) 0;
}

.lmd-binding-field {
  margin-bottom: var(--lj-space-4);
}
</style>
