<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child>
      <slot />
    </ContextMenuTrigger>

    <ContextMenuPortal>
      <ContextMenuContent class="lj-ui-float lj-menu lj-menu--context">
        <LjMenuItems :items="items" variant="context" />
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>

<script setup lang="ts">
/**
 * Menu de contexto (botão direito) no elemento do slot padrão.
 *
 * Existe para o mesmo menu do botão de opções abrir também com o botão direito
 * no card — a lista de itens é a mesma, inclusive submenus. O slot padrão
 * precisa ser um único elemento: a Reka funde o gatilho nele (`as-child`), e é
 * isso que faz o clique direito em qualquer ponto do card abrir o menu ali.
 *
 * @category ui-kit — Reka UI; o conteúdo vai para um portal.
 */
import {
  ContextMenuContent,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuTrigger,
} from "reka-ui";
import LjMenuItems from "./LjMenuItems.vue";
import type { LjMenuItem } from "./types";

withDefaults(defineProps<{ items?: LjMenuItem[] }>(), { items: () => [] });
</script>
