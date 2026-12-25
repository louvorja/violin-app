<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child :disabled="disabled">
      <slot />
    </ContextMenuTrigger>

    <ContextMenuPortal>
      <ContextMenuContent class="lj-ui-float lj-menu lj-menu--context">
        <!-- Ações rápidas: as mais usadas, com ícone grande, numa linha no topo. -->
        <div v-if="quick.length" class="lj-menu__quick">
          <ContextMenuItem
            v-for="(item, index) in quick"
            :key="`q${index}`"
            class="lj-menu__quick-item"
            :disabled="item.disabled"
            @select="item.action?.()"
          >
            <LjIcon v-if="item.icon" :icon="item.icon" :size="18" />
            <span>{{ item.label }}</span>
          </ContextMenuItem>
        </div>
        <ContextMenuSeparator v-if="quick.length && items.length" class="lj-menu__separator" />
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
 * `quick` é a faixa de ações mais usadas no topo, com ícone grande; `disabled`
 * desliga o gatilho enquanto o item não aceita menu (ex.: pasta em trânsito).
 *
 * @category ui-kit — Reka UI; o conteúdo vai para um portal.
 */
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "reka-ui";
import LjIcon from "./LjIcon.vue";
import LjMenuItems from "./LjMenuItems.vue";
import type { LjMenuItem } from "./types";

withDefaults(
  defineProps<{
    items?: LjMenuItem[];
    quick?: LjMenuItem[];
    disabled?: boolean;
  }>(),
  { items: () => [], quick: () => [], disabled: false }
);
</script>

<!-- O conteúdo vai para um portal no <body>; sem `scoped` para os estilos
     acompanharem as ações rápidas e o restante da lista. -->
<style>
/* Ações rápidas do menu de contexto: ícone grande e rótulo, lado a lado. */
.lj-menu__quick {
  display: flex;
  gap: var(--lj-space-1);
}

.lj-menu__quick-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--lj-space-1);
  min-width: 72px;
  padding: var(--lj-space-3) var(--lj-space-2);
  border-radius: var(--lj-radius-xs);
  color: var(--lj-text);
  font-size: var(--lj-text-sm);
  cursor: pointer;
  outline: none;
  user-select: none;
}

.lj-menu__quick-item svg {
  color: var(--lj-ui-accent);
}

.lj-menu__quick-item + .lj-menu__quick-item {
  border-left: 1px solid var(--lj-surface-border);
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
}

.lj-menu__quick-item[data-highlighted] {
  background: var(--lj-surface-bg-hover);
}

.lj-menu__quick-item[data-disabled] {
  opacity: var(--lj-ui-disabled-opacity);
  pointer-events: none;
}
</style>
