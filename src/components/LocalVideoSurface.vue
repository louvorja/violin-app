<template>
  <canvas
    class="lj-video-surface"
    data-lj-mpv-surface=""
    :data-lj-mpv-fit="props.fit"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
/**
 * LocalVideoSurface — a tela do player de vídeo local (libmpv).
 *
 * Não desenha nada aqui: o preload recebe as texturas compartilhadas do mpv e
 * pinta nesta `canvas` (procura por `canvas[data-lj-mpv-surface]` no DOM).
 * O componente só registra/desregistra a janela como destino dos frames e
 * declara o enquadramento (`contain`/`cover`).
 */
import { onBeforeUnmount, onMounted } from "vue";
import Platform from "@/helpers/Platform";

const props = withDefaults(defineProps<{ fit?: "contain" | "cover" }>(), {
  fit: "contain",
});

let attached = false;

onMounted(() => {
  const engine = Platform.videoEngine;
  if (!engine) return;
  engine.attach();
  attached = true;
});

onBeforeUnmount(() => {
  if (!attached) return;
  attached = false;
  Platform.videoEngine?.detach();
});
</script>

<style scoped>
.lj-video-surface {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  /* O que não é vídeo (letterbox) fica transparente para o fundo da projeção
     aparecer, como no `<video>` com `object-fit: contain`. */
  background: transparent;
}
</style>
