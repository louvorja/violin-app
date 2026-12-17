<template>
  <div v-if="showCanvas" class="overlay-canvas" :class="{ 'overlay-canvas--embedded': embedded }">
    <TransitionGroup @leave="onLeave" @after-leave="onAfterLeave">
      <div
        v-for="slot in activeSlots"
        :key="slot.id"
        :data-slot-id="slot.id"
        class="overlay-slot"
        :class="animationClass(slot)"
        :style="slotStyle(slot)"
      >
        <div v-if="slot.type === 'text'" class="overlay-slot__text" :style="textStyleFor(slot)">
          {{ slot.content }}
        </div>

        <img
          v-else-if="slot.type === 'image'"
          :src="imageUrls[slot.id] || slot.content"
          class="overlay-slot__img"
          :style="imageStyleFor(slot)"
          alt=""
        />

        <div
          v-else-if="slot.type === 'module_mirror'"
          class="overlay-slot__text"
          :style="textStyleFor(slot)"
        >
          {{ mirrorText(slot.source_module) }}
        </div>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useOverlayState } from "@/composables/useOverlayState";
import { overlaySurfaceOfFeature } from "@/helpers/OverlaySurface";
import {
  VIEWPORT_UNITS,
  overlayImageStyle,
  overlayTextStyle,
  type OverlayUnits,
} from "@/helpers/OverlayStyle";
import type { OverlaySlot, OverlaySurface } from "@/types/Overlay";

const props = withDefaults(
  defineProps<{
    /** A tela que esta janela é: só aparecem os slots marcados para ela. */
    surface?: OverlaySurface;
    /**
     * Feature de uma janela cujo monitor o operador escolhe (utilitários). Com
     * ela, a tela é decidida pelo monitor em que a feature abre: retorno se for o
     * monitor de retorno, projeção nos outros casos. Até a resposta chegar nada
     * aparece, para não piscar na tela errada.
     */
    feature?: string;
    /** Dentro de um palco (prévia), em vez de cobrir a janela inteira. */
    embedded?: boolean;
    /** Unidades do palco: viewport na projeção, container na prévia. */
    units?: OverlayUnits;
  }>(),
  { surface: "projection", embedded: false, units: () => VIEWPORT_UNITS }
);

const resolvedSurface = ref<OverlaySurface | null>(props.feature ? null : props.surface);
let disposedRenderer = false;

onMounted(async () => {
  if (!props.feature) return;
  const surface = await overlaySurfaceOfFeature(props.feature);
  if (!disposedRenderer) resolvedSurface.value = surface;
});

const {
  enabled,
  activeSlots,
  mirrorText,
  mirrorColor,
  slotImage,
  slotStyle,
  imageStyle,
  textStyle,
  animationClass,
} = useOverlayState(resolvedSurface);

// Na prévia o palco é o recorte 16:9; as medidas precisam ser do container.
const imageStyleFor = (slot: OverlaySlot) =>
  props.embedded ? overlayImageStyle(slot, props.units) : imageStyle(slot);
const textStyleFor = (slot: OverlaySlot) =>
  props.embedded ? overlayTextStyle(slot, props.units, mirrorColor) : textStyle(slot);

const imageUrls = ref<Record<string, string>>({});
const showCanvas: Ref<boolean> = ref(false);
const slotDataById: Record<string, OverlaySlot> = {};
let imageLoadGeneration = 0;

onBeforeUnmount(() => {
  disposedRenderer = true;
  ++imageLoadGeneration;
});

async function loadImages(list: OverlaySlot[]): Promise<void> {
  const generation = ++imageLoadGeneration;
  const map: Record<string, string> = {};
  for (const slot of list) {
    if (slot.type === "image") {
      map[slot.id] = await slotImage(slot);
    }
  }
  if (generation === imageLoadGeneration) imageUrls.value = map;
}

watch(
  [activeSlots, enabled],
  ([current, ge]: [OverlaySlot[], boolean]) => {
    if (ge) {
      showCanvas.value = true;
    } else if (current.length === 0) {
      showCanvas.value = false;
    }
    for (const s of current) {
      slotDataById[s.id] = s;
    }
    loadImages(current);
  },
  { deep: true, immediate: true }
);

const EXIT_STYLES: Record<string, Record<string, string>> = {
  fade: { opacity: "0" },
  "slide-up": { opacity: "0", transform: "translateY(-20px)" },
  "slide-down": { opacity: "0", transform: "translateY(20px)" },
  "slide-left": { opacity: "0", transform: "translateX(-20px)" },
  "slide-right": { opacity: "0", transform: "translateX(20px)" },
  "zoom-in": { opacity: "0", transform: "scale(0.5)" },
  "zoom-out": { opacity: "0", transform: "scale(1.5)" },
  bounce: { opacity: "0", transform: "scale(0.3)" },
  flip: { opacity: "0", transform: "perspective(400px) rotateX(90deg)" },
  none: {},
};

function onLeave(el: Element, done: () => void): void {
  const htmlEl = el as HTMLElement;
  const slotId = htmlEl.dataset.slotId;
  if (!slotId) {
    done();
    return;
  }
  const slot = slotDataById[slotId];
  const dur = slot?.style?.animation_duration || 300;
  const anim = slot?.style?.animation_exit || "fade";
  const exitStyle = EXIT_STYLES[anim] || EXIT_STYLES.fade;

  htmlEl.style.animation = "none";
  htmlEl.style.transition = `opacity ${dur / 1000}s ease, transform ${dur / 1000}s ease`;

  const currentTransform = window.getComputedStyle(htmlEl).transform;
  htmlEl.style.opacity = String((slot?.style?.opacity ?? 100) / 100);

  void htmlEl.offsetWidth;

  if (exitStyle.transform) {
    htmlEl.style.transform =
      currentTransform !== "none"
        ? `${currentTransform} ${exitStyle.transform}`
        : exitStyle.transform;
  }
  htmlEl.style.opacity = "0";

  htmlEl.addEventListener("transitionend", () => done(), { once: true });
  setTimeout(() => done(), dur + 50);
}

function onAfterLeave(): void {
  if (!enabled.value && activeSlots.value.length === 0) {
    showCanvas.value = false;
  }
}
</script>

<style scoped>
.overlay-canvas {
  position: fixed;
  inset: 0;
  z-index: 9999;
  pointer-events: none;
  overflow: hidden;
}

/* Prévia: o palco já é o recorte 16:9; cobrir a janela sairia do quadro. */
.overlay-canvas--embedded {
  position: absolute;
}

.overlay-slot {
  position: absolute;
  pointer-events: none;
  word-wrap: break-word;
  overflow-wrap: break-word;
  box-sizing: border-box;
}

.overlay-slot__text {
  white-space: pre-wrap;
  user-select: none;
}

.overlay-slot__img {
  display: block;
}

/* ── Entrance animations ── */

.overlay-anim--fade {
  animation: overlay-fade 0.3s ease;
}
.overlay-anim--slide-up {
  animation: overlay-slide-up 0.3s ease;
}
.overlay-anim--slide-down {
  animation: overlay-slide-down 0.3s ease;
}
.overlay-anim--slide-left {
  animation: overlay-slide-left 0.3s ease;
}
.overlay-anim--slide-right {
  animation: overlay-slide-right 0.3s ease;
}
.overlay-anim--zoom-in {
  animation: overlay-zoom-in 0.3s ease;
}
.overlay-anim--zoom-out {
  animation: overlay-zoom-out 0.3s ease;
}
.overlay-anim--bounce {
  animation: overlay-bounce 0.4s ease;
}
.overlay-anim--flip {
  animation: overlay-flip 0.4s ease;
}

/* ── Keyframes: entrance ── */

@keyframes overlay-fade {
  from {
    opacity: 0;
  }
}

@keyframes overlay-slide-up {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
}

@keyframes overlay-slide-down {
  from {
    opacity: 0;
    transform: translateY(-20px);
  }
}

@keyframes overlay-slide-left {
  from {
    opacity: 0;
    transform: translateX(20px);
  }
}

@keyframes overlay-slide-right {
  from {
    opacity: 0;
    transform: translateX(-20px);
  }
}

@keyframes overlay-zoom-in {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
}

@keyframes overlay-zoom-out {
  from {
    opacity: 0;
    transform: scale(1.5);
  }
}

@keyframes overlay-bounce {
  0% {
    opacity: 0;
    transform: scale(0.3);
  }
  50% {
    transform: scale(1.08);
  }
  70% {
    transform: scale(0.95);
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes overlay-flip {
  from {
    opacity: 0;
    transform: perspective(400px) rotateX(90deg);
  }
  to {
    opacity: 1;
    transform: perspective(400px) rotateX(0deg);
  }
}
</style>
