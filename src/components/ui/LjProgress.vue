<template>
  <div class="lj-progress">
    <div v-if="label || showValue" class="lj-progress__header">
      <span v-if="label" class="lj-progress__label">{{ label }}</span>
      <span v-if="showValue && !indeterminate" class="lj-progress__value">{{ percentNow() }}%</span>
    </div>
    <div
      class="lj-progress__track"
      role="progressbar"
      :aria-valuenow="indeterminate ? undefined : percentNow()"
      aria-valuemin="0"
      aria-valuemax="100"
      :style="{ height: `${height}px` }"
    >
      <div
        v-playback-progress="playback"
        class="lj-progress__bar"
        :class="{
          'lj-progress__bar--indeterminate': indeterminate,
          'lj-progress__bar--clock': !!playback,
        }"
        :style="indeterminate || playback ? undefined : { width: `${rounded}%` }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { clockPosition, clockProgress, type PlaybackClock } from "@/helpers/PlaybackClock";
import { vPlaybackProgress } from "@/directives/playbackProgress";

const props = withDefaults(
  defineProps<{
    value?: number;
    label?: string;
    showValue?: boolean;
    indeterminate?: boolean;
    height?: number;
    /**
     * Reprodução: a barra percorre `start..end` (segundos) seguindo o relógio,
     * sozinha, a cada quadro, e `value` fica só como reserva para quando o
     * relógio faltar. Quem não passa `value` também não re-renderiza a cada
     * leitura do tempo.
     */
    clock?: PlaybackClock | null;
    start?: number;
    end?: number;
  }>(),
  { value: 0, height: 6, clock: null, start: 0, end: 0 }
);

const rounded = computed(() => Math.max(0, Math.min(100, Math.round(props.value))));
const playback = computed(() =>
  props.indeterminate ? null : clockProgress(props.clock, props.start, props.end)
);

// Função, não computed: a posição do relógio depende da hora, que não é reativa.
function percentNow(): number {
  const p = playback.value;
  if (!p) return rounded.value;
  const fraction = (clockPosition(p.clock) - p.start) / (p.end - p.start);
  return Math.max(0, Math.min(100, Math.round(fraction * 100)));
}
</script>

<style scoped>
.lj-progress {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-2);
  width: 100%;
}

.lj-progress__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--lj-text-sm);
  color: var(--lj-text-muted);
}

.lj-progress__value {
  font-variant-numeric: tabular-nums;
}

.lj-progress__track {
  width: 100%;
  overflow: hidden;
  background: var(--lj-surface-bg-active);
  border-radius: var(--lj-radius-pill);
}

.lj-progress__bar {
  height: 100%;
  background: var(--lj-ui-accent);
  border-radius: inherit;
  transition: width var(--lj-transition-normal);
}

.lj-progress__bar--clock {
  width: 100%;
  transition: none;
}

.lj-progress__bar--indeterminate {
  width: 35%;
  animation: lj-progress-slide 1.1s var(--lj-ease) infinite;
}

@keyframes lj-progress-slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(340%);
  }
}
</style>
