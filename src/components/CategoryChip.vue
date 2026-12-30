<template>
  <ContextMenuRoot :open="menuOpen" @update:open="onMenuOpenChange">
    <ContextMenuTrigger as-child>
      <div
        v-bind="$attrs"
        class="lj-category-chip"
        :class="{
          'lj-category-chip--active': active,
          'lj-category-chip--drop-target': dropTarget,
          'lj-category-chip--sidebar': layout === 'sidebar',
        }"
        :style="{ '--category-chip-color': color }"
        role="button"
        tabindex="0"
        :aria-pressed="active"
        :data-category-drop-id="categoryId"
        @click="$emit('select')"
        @keydown.enter.prevent="$emit('select')"
        @keydown.space.prevent="$emit('select')"
      >
        <span class="lj-category-chip__icon">
          <LjIcon v-if="iconType === 'icon'" :icon="icon" :size="14" />
          <img v-else-if="icon" :src="icon" class="lj-category-chip__img" alt="" />
        </span>
        <span class="lj-category-chip__name">{{ name }}</span>
        <span class="lj-category-chip__count">{{ count }}</span>
      </div>
    </ContextMenuTrigger>

    <ContextMenuPortal v-if="showMenu">
      <ContextMenuContent class="lj-ui-float lj-menu lj-category-chip__menu">
        <ContextMenuItem
          v-if="addAllLabel && count > 0"
          class="lj-menu__item"
          @select="$emit('add-all')"
        >
          <span class="lj-menu__mark">
            <LjIcon :icon="ICONS.PLAYER.PLAYLIST_PLUS" :size="13" />
          </span>
          <span class="lj-menu__text">{{ addAllLabel }}</span>
        </ContextMenuItem>
        <ContextMenuItem v-if="showPlay" class="lj-menu__item" @select="$emit('play')">
          <span class="lj-menu__mark">
            <LjIcon :icon="ICONS.PLAYER.PLAY" :size="13" />
          </span>
          <span class="lj-menu__text">{{ playLabel }}</span>
        </ContextMenuItem>
        <ContextMenuItem class="lj-menu__item" @select="$emit('add')">
          <span class="lj-menu__mark">
            <LjIcon :icon="ICONS.ACTIONS.ADD" :size="13" />
          </span>
          <span class="lj-menu__text">{{ addItemLabel }}</span>
        </ContextMenuItem>
        <ContextMenuItem v-if="editable" class="lj-menu__item" @select="$emit('edit')">
          <span class="lj-menu__mark">
            <LjIcon :icon="ICONS.ACTIONS.EDIT" :size="13" />
          </span>
          <span class="lj-menu__text">{{ editLabel }}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>

<script setup lang="ts">
import { ref } from "vue";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuTrigger,
} from "reka-ui";
import { LjIcon } from "@/components/ui";
import { ICONS } from "@/config/Icons";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    categoryId?: string;
    name?: string;
    icon?: string;
    iconType?: "icon" | "image";
    color?: string;
    count?: number;
    active?: boolean;
    dropTarget?: boolean;
    addItemLabel?: string;
    addAllLabel?: string;
    playLabel?: string;
    showPlay?: boolean;
    editLabel?: string;
    editable?: boolean;
    /** Em contextos de filtro, o chip não abre o menu de ações. */
    showMenu?: boolean;
    /** `chip` = pílula horizontal; `sidebar` = linha vertical da lateral. */
    layout?: "chip" | "sidebar";
  }>(),
  {
    categoryId: "",
    name: "",
    icon: "",
    iconType: "icon",
    color: "var(--lj-text-subtle)",
    count: 0,
    active: false,
    dropTarget: false,
    addItemLabel: "",
    addAllLabel: "",
    playLabel: "",
    showPlay: false,
    editLabel: "",
    editable: true,
    showMenu: true,
    layout: "chip",
  }
);

const menuOpen = ref(false);

function onMenuOpenChange(open: boolean): void {
  menuOpen.value = props.showMenu ? open : false;
}

defineEmits<{
  select: [];
  add: [];
  "add-all": [];
  play: [];
  edit: [];
}>();
</script>

<style scoped>
.lj-category-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-2);
  padding: 3px 10px;
  border: 1.5px solid var(--category-chip-color);
  border-radius: var(--lj-radius-lg);
  background: transparent;
  color: var(--category-chip-color);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--lj-text-base);
  line-height: 1.4;
  opacity: 0.55;
  outline: none;
  white-space: nowrap;
  /* O toque longo abre o menu do chip: com o nome selecionável, o Android
     selecionava a palavra e cobria esse menu com a barra de copiar. */
  -webkit-user-select: none;
  user-select: none;
  transition:
    background var(--lj-transition-fast),
    opacity var(--lj-transition-fast);
}

.lj-category-chip:hover {
  opacity: 0.85;
}

.lj-category-chip:focus-visible {
  box-shadow: var(--lj-ui-focus);
}

.lj-category-chip--active {
  background: color-mix(in srgb, var(--category-chip-color) 20%, transparent);
  opacity: 1;
}

.lj-category-chip--drop-target {
  outline: 2px dashed var(--lj-ui-accent);
  outline-offset: 2px;
  box-shadow: 0 0 0 4px var(--lj-ui-accent-soft);
  opacity: 1;
}

.lj-category-chip__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

.lj-category-chip__img {
  width: 14px;
  height: 14px;
  object-fit: contain;
}

.lj-category-chip__name {
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 180px;
}

.lj-category-chip__count {
  padding: 0 5px;
  border-radius: var(--lj-radius-pill);
  background: color-mix(in srgb, var(--category-chip-color) 30%, transparent);
  font-size: var(--lj-text-xs);
  line-height: 16px;
}

/* Linha vertical na lateral: mesmo desenho das categorias das abas do Modo
   apresentação (ícone colorido, nome e contador; ativo com faixa laranja). */
.lj-category-chip--sidebar {
  display: flex;
  width: 100%;
  min-width: 0;
  height: 27px;
  flex-shrink: 0;
  padding: 0 8px 0 9px;
  border: none;
  border-left: 3px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--lj-text);
  opacity: 1;
  gap: 6px;
  line-height: normal;
  white-space: nowrap;
  transition:
    background var(--lj-transition-fast),
    border-color var(--lj-transition-fast);
}

.lj-category-chip--sidebar .lj-category-chip__img {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.lj-category-chip--sidebar:hover {
  background: var(--lj-hover-bg);
  opacity: 1;
}

.lj-category-chip--sidebar.lj-category-chip--active {
  background: var(--lj-live-active-bg);
  border-left-color: var(--lj-orange);
}

.lj-category-chip--sidebar.lj-category-chip--drop-target {
  outline: 2px dashed var(--lj-ui-accent);
  outline-offset: -2px;
  box-shadow: inset 0 0 0 2px var(--lj-ui-accent-soft);
  opacity: 1;
}

.lj-category-chip--sidebar .lj-category-chip__icon {
  width: 16px;
  height: 16px;
  color: var(--category-chip-color);
}

.lj-category-chip--sidebar .lj-category-chip__name {
  flex: 1;
  min-width: 0;
  max-width: none;
}

.lj-category-chip--sidebar .lj-category-chip__count {
  flex-shrink: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
  color: var(--lj-text-subtle);
  font-family: var(--lj-font-mono);
  font-size: 10px;
  line-height: 1.4;
}

@media (pointer: coarse) {
  .lj-category-chip {
    min-height: 44px;
  }

  .lj-category-chip--sidebar {
    height: 44px;
  }
}
</style>
