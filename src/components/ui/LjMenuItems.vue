<template>
  <template v-for="(item, index) in items" :key="index">
    <component :is="parts.separator" v-if="item.separator" class="lj-menu__separator" />

    <component
      :is="parts.label"
      v-else-if="item.label && !item.action && item.checked === undefined && !hasChildren(item)"
      class="lj-menu__label"
    >
      {{ item.label }}
    </component>

    <!-- Submenu: abre com o ponteiro em cima (ou seta para a direita, no teclado).
         As categorias de "Mover para…" vivem aqui para o menu não crescer com a
         lista inteira. -->
    <component :is="parts.sub" v-else-if="hasChildren(item)">
      <component :is="parts.subTrigger" class="lj-menu__item" :disabled="item.disabled">
        <span class="lj-menu__mark">
          <LjIcon v-if="item.icon" :icon="item.icon" :size="13" />
        </span>
        <span class="lj-menu__text">{{ item.label }}</span>
        <LjIcon :icon="ICONS.UI.CHEVRON_RIGHT" :size="12" class="lj-menu__arrow" />
      </component>
      <component :is="parts.portal">
        <component :is="parts.subContent" class="lj-ui-float lj-menu">
          <LjMenuItems :items="item.children || []" :variant="variant" />
        </component>
      </component>
    </component>

    <!-- Item marcável usa CheckboxItem: só ele expõe role="menuitemcheckbox"
         e aria-checked, sem os quais a seleção não existe para leitor de tela. -->
    <component
      :is="parts.checkboxItem"
      v-else-if="item.checked !== undefined"
      class="lj-menu__item"
      :model-value="item.checked"
      :disabled="item.disabled"
      @select="item.action?.()"
    >
      <span class="lj-menu__mark">
        <LjIcon v-if="item.checked" :icon="ICONS.UI.CHECK" :size="12" />
        <LjIcon v-else-if="item.icon" :icon="item.icon" :size="13" />
      </span>
      <span class="lj-menu__text">
        {{ item.label }}
        <small v-if="item.hint" class="lj-menu__hint">{{ item.hint }}</small>
      </span>
      <kbd v-if="item.shortcut" class="lj-menu__kbd">{{ item.shortcut }}</kbd>
    </component>

    <component
      :is="parts.item"
      v-else
      class="lj-menu__item"
      :disabled="item.disabled"
      @select="item.action?.()"
    >
      <span class="lj-menu__mark">
        <LjIcon v-if="item.icon" :icon="item.icon" :size="13" />
      </span>
      <span class="lj-menu__text">
        {{ item.label }}
        <small v-if="item.hint" class="lj-menu__hint">{{ item.hint }}</small>
      </span>
      <kbd v-if="item.shortcut" class="lj-menu__kbd">{{ item.shortcut }}</kbd>
    </component>
  </template>
</template>

<script setup lang="ts">
/**
 * Lista de itens compartilhada por `LjMenu` (dropdown) e `LjContextMenu`.
 *
 * A Reka tem primitivas separadas para cada tipo de menu — o item marcável, o
 * separador e o submenu não são os mesmos componentes nos dois. Em vez de
 * duplicar o markup, o `variant` escolhe o conjunto e o resto do template é um
 * só. As classes e o visual também são os mesmos: um menu aberto com o botão
 * direito deve parecer o menu do botão de opções.
 *
 * @category ui-kit — sem estado próprio; tudo vem dos `items`.
 */
import { computed } from "vue";
import {
  ContextMenuCheckboxItem,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "reka-ui";
// Import direto: `@/components/ui` reexporta o LjMenu, e um item de menu que
// depende do índice fecharia o ciclo menu → itens → índice → menu.
import LjIcon from "./LjIcon.vue";
import { ICONS } from "@/config/Icons";
import type { LjMenuItem } from "./types";

const props = withDefaults(
  defineProps<{
    items?: LjMenuItem[];
    /** `context` usa as primitivas de menu de contexto (mesmo visual). */
    variant?: "dropdown" | "context";
  }>(),
  { items: () => [], variant: "dropdown" }
);

function hasChildren(item: LjMenuItem): boolean {
  return Array.isArray(item.children) && item.children.length > 0;
}

const parts = computed(() =>
  props.variant === "context"
    ? {
        separator: ContextMenuSeparator,
        label: ContextMenuLabel,
        item: ContextMenuItem,
        checkboxItem: ContextMenuCheckboxItem,
        sub: ContextMenuSub,
        subTrigger: ContextMenuSubTrigger,
        portal: ContextMenuPortal,
        subContent: ContextMenuSubContent,
      }
    : {
        separator: DropdownMenuSeparator,
        label: DropdownMenuLabel,
        item: DropdownMenuItem,
        checkboxItem: DropdownMenuCheckboxItem,
        sub: DropdownMenuSub,
        subTrigger: DropdownMenuSubTrigger,
        portal: DropdownMenuPortal,
        subContent: DropdownMenuSubContent,
      }
);
</script>

<!-- Sem `scoped`: o conteúdo vai para um portal no <body> e o Vue não propaga
     o atributo de escopo para lá, então regras scoped simplesmente não casariam.
     O isolamento vem do prefixo `lj-` nas classes. -->
<style>
.lj-menu__item {
  display: flex;
  align-items: center;
  gap: var(--lj-space-3);
  min-height: var(--lj-ui-h-md);
  padding: var(--lj-space-1) var(--lj-space-4) var(--lj-space-1) var(--lj-space-2);
  border-radius: var(--lj-radius-xs);
  cursor: pointer;
  outline: none;
  user-select: none;
}

.lj-menu__item[data-highlighted],
.lj-menu__item[data-state="open"] {
  background: var(--lj-surface-bg-hover);
}

.lj-menu__item[data-disabled] {
  opacity: var(--lj-ui-disabled-opacity);
  pointer-events: none;
}

/* Calha fixa para ícone ou marca de seleção — mantém os rótulos alinhados
   mesmo quando só alguns itens têm ícone. */
.lj-menu__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  flex-shrink: 0;
  color: var(--lj-text-muted);
}

.lj-menu__text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.lj-menu__hint {
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-xs);
}

.lj-menu__kbd {
  flex-shrink: 0;
  padding: 0 var(--lj-space-2);
  background: var(--lj-kbd-bg, var(--lj-surface-bg-active));
  border: 1px solid var(--lj-kbd-border, var(--lj-surface-border));
  border-radius: var(--lj-radius-xs);
  color: var(--lj-text-subtle);
  font-family: var(--lj-font-mono);
  font-size: var(--lj-text-xs);
}

.lj-menu__label {
  padding: var(--lj-space-2) var(--lj-space-4);
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-xs);
  font-weight: var(--lj-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.lj-menu__separator {
  height: 1px;
  margin: var(--lj-space-1) 0;
  background: var(--lj-surface-divider);
}

/* Seta do submenu, encostada à direita como no padrão de menus do sistema. */
.lj-menu__arrow {
  flex-shrink: 0;
  color: var(--lj-text-muted);
}
</style>
