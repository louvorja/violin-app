<template>
  <DropdownMenuRoot v-model:open="open">
    <DropdownMenuTrigger as-child>
      <slot name="trigger" />
    </DropdownMenuTrigger>

    <DropdownMenuPortal>
      <DropdownMenuContent
        v-if="!lazyContent || open"
        class="lj-ui-float lj-menu"
        :side="side"
        :align="align"
        :side-offset="4"
      >
        <LjMenuItems :items="items" />
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>

<script lang="ts">
/** O tipo mora em `types.ts` (o mesmo é usado pelo menu de contexto). */
export type { LjMenuItem } from "./types";
</script>

<script setup lang="ts">
/**
 * Menu ancorado num gatilho (botão). Para o menu do botão direito no mesmo
 * elemento, use `LjContextMenu` — os itens são idênticos.
 *
 * @category ui-kit — Reka UI; o conteúdo vai para um portal.
 */
import { ref } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from "reka-ui";
import LjMenuItems from "./LjMenuItems.vue";
import type { LjMenuItem } from "./types";

withDefaults(
  defineProps<{
    items?: LjMenuItem[];
    side?: "top" | "right" | "bottom" | "left";
    align?: "start" | "center" | "end";
    /** Evita criar slots pesados até o operador abrir o menu. */
    lazyContent?: boolean;
  }>(),
  { items: () => [], side: "bottom", align: "start", lazyContent: false }
);

const open = ref(false);
</script>
