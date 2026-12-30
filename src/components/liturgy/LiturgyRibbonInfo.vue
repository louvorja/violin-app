<template>
  <div class="liturgy-ribbon-info" :style="{ '--info-color': color }">
    <div class="liturgy-ribbon-info__header">
      <span class="liturgy-ribbon-info__icon" aria-hidden="true">
        <LjIcon :icon="icon" size="16" />
      </span>
      <span class="liturgy-ribbon-info__name" :title="name">{{ name }}</span>
    </div>
    <div class="liturgy-ribbon-info__stats">
      <span class="liturgy-ribbon-info__stat">
        <LjIcon :icon="ICONS.UI.CHECK_CIRCLE" size="13" />
        {{ itemsLabel }}
      </span>
      <span v-if="timeRange" class="liturgy-ribbon-info__stat">
        <LjIcon :icon="ICONS.TIMER.CLOCK_START" size="13" />
        {{ timeRange }}
      </span>
      <span v-if="durationLabel" class="liturgy-ribbon-info__stat">
        <LjIcon :icon="ICONS.TIMER.TIMER_OUTLINE" size="13" />
        {{ durationLabel }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { LjIcon } from "@components/ui";
import { ICONS } from "@/config/Icons";

/** Bloco de informações do documento na ribbon (liturgia e programa). */
defineProps<{
  name: string;
  color: string;
  icon: string;
  itemsLabel: string;
  timeRange?: string;
  durationLabel?: string;
}>();
</script>

<style scoped>
.liturgy-ribbon-info {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--lj-space-2);
  padding: var(--lj-space-2) var(--lj-space-4);
  font-size: var(--lj-text-sm);
  min-width: 150px;
  max-width: 260px;
  height: 100%;
}

.liturgy-ribbon-info__header {
  display: flex;
  align-items: center;
  gap: var(--lj-space-2);
  font-weight: var(--lj-weight-semibold);
  font-size: var(--lj-text-base);
  color: var(--lj-text);
  min-width: 0;
}

.liturgy-ribbon-info__icon {
  display: inline-flex;
  align-items: center;
  color: var(--info-color, var(--lj-ui-accent));
  flex-shrink: 0;
}

.liturgy-ribbon-info__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.liturgy-ribbon-info__stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--lj-space-2) var(--lj-space-4);
  color: var(--lj-text-muted);
  font-variant-numeric: tabular-nums;
}

.liturgy-ribbon-info__stat {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-1);
  white-space: nowrap;
}
</style>

<style>
html[data-theme="dark"] .liturgy-ribbon-info__icon {
  color: color-mix(in oklab, var(--info-color, var(--lj-ui-accent)) 42%, var(--lj-white));
}
</style>
