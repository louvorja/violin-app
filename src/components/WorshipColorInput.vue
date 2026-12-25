<template>
  <LjPopover :title="label">
    <template #trigger>
      <LjButton
        size="md"
        class="worship-color-input__trigger"
        :icon-end="ICONS.UI.MENU_DOWN"
        :aria-label="label"
      >
        <span class="worship-color-input__dot" :style="{ background: modelValue }" />
      </LjButton>
    </template>
    <LjColorPicker
      :model-value="modelValue"
      :presets="[...colors]"
      :label="label"
      @update:model-value="emit('update:modelValue', $event)"
    />
  </LjPopover>
</template>

<script setup lang="ts">
import { LjButton, LjColorPicker, LjPopover } from "@/components/ui";
import { ICONS } from "@/config/Icons";

withDefaults(
  defineProps<{
    modelValue?: string;
    colors?: readonly string[];
    label?: string;
  }>(),
  {
    modelValue: "#00004F",
    colors: () => [],
    label: "",
  }
);

const emit = defineEmits<{ "update:modelValue": [value: string] }>();
</script>

<style scoped>
.worship-color-input__trigger {
  padding-inline: var(--lj-space-3);
}

.worship-color-input__dot {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(var(--lj-on-surface-ch), 0.2);
  flex-shrink: 0;
  forced-color-adjust: none;
}
</style>
