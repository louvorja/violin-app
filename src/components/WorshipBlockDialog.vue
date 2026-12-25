<template>
  <LjDialog
    :model-value="modelValue"
    :title="isNew ? titleNew : titleEdit"
    :icon="ICONS.UI.DASHBOARD"
    size="sm"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <form class="wbd" data-testid="worship-block-dialog" @submit.prevent="save">
      <LjField :label="nameLabel">
        <LjInput v-model="labelValue" autofocus data-testid="worship-block-label" />
      </LjField>
      <LjField :label="timeLabel">
        <LjInput v-model="timeValue" type="time" data-testid="worship-block-time" />
      </LjField>
      <LjField v-if="showColor" :label="colorLabel">
        <WorshipColorInput
          :model-value="colorValue"
          :colors="colors"
          :label="colorLabel"
          @update:model-value="colorValue = $event"
        />
      </LjField>
    </form>

    <template #footer>
      <LjButton
        v-if="!isNew"
        variant="danger"
        :icon="ICONS.ACTIONS.DELETE"
        data-testid="worship-block-remove"
        @click="emit('remove')"
      >
        {{ deleteText }}
      </LjButton>
      <span class="wbd__spacer" />
      <LjButton @click="emit('update:modelValue', false)">{{ cancelText }}</LjButton>
      <LjButton
        variant="primary"
        :disabled="!labelValue.trim()"
        data-testid="worship-block-save"
        @click="save"
      >
        {{ saveText }}
      </LjButton>
    </template>
  </LjDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { LjButton, LjDialog, LjField, LjInput } from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { DEFAULT_COLOR } from "@/modules/liturgy/item";
import WorshipColorInput from "./WorshipColorInput.vue";

export interface WorshipBlockDraft {
  label: string;
  time: string;
  cor: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    label?: string;
    time?: string;
    cor?: string;
    isNew?: boolean;
    showColor?: boolean;
    colors?: string[];
    titleNew?: string;
    titleEdit?: string;
    nameLabel?: string;
    timeLabel?: string;
    colorLabel?: string;
    saveText?: string;
    cancelText?: string;
    deleteText?: string;
  }>(),
  {
    label: "",
    time: "",
    cor: DEFAULT_COLOR,
    isNew: true,
    showColor: false,
    colors: () => [],
    titleNew: "",
    titleEdit: "",
    nameLabel: "",
    timeLabel: "",
    colorLabel: "",
    saveText: "Salvar",
    cancelText: "Cancelar",
    deleteText: "Excluir",
  }
);

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  save: [draft: WorshipBlockDraft];
  remove: [];
}>();

const labelValue = ref("");
const timeValue = ref("");
const colorValue = ref(props.cor);

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    labelValue.value = props.label;
    timeValue.value = props.time;
    colorValue.value = props.cor;
  },
  { immediate: true }
);

const isNew = computed(() => props.isNew);

function save(): void {
  if (!labelValue.value.trim()) return;
  emit("save", {
    label: labelValue.value.trim(),
    time: timeValue.value,
    cor: colorValue.value,
  });
}
</script>

<style scoped>
.wbd {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-5);
}
.wbd__spacer {
  flex: 1;
}
</style>
