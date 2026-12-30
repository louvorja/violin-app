<template>
  <aside
    class="liturgy-panel"
    :class="{
      'liturgy-panel--collapsed': effectiveCollapsed,
      'liturgy-panel--compact-web': isCompact,
    }"
  >
    <div class="liturgy-panel-header">
      <LjButton
        size="sm"
        variant="ghost"
        icon-only
        class="liturgy-icon-btn"
        :icon="effectiveCollapsed ? ICONS.UI.BACK : ICONS.UI.CHEVRON_RIGHT"
        :title="$t('shell.toggle_liturgy')"
        :aria-label="$t('shell.toggle_liturgy')"
        @click="toggleCollapsed"
      />
      <LjIcon
        :icon="ICONS.MODULES.LITURGY"
        :color="getModule(ModuleEnum.LITURGY).color"
        size="18"
      />
      <span class="liturgy-header-title lj-u-truncate">{{ $t("shell.liturgy_title") }}</span>
      <span v-if="!effectiveCollapsed && totals.count > 0" class="liturgy-totals">
        {{ totals.count }} · {{ totals.duration }}
      </span>
      <LjButton
        v-if="!effectiveCollapsed"
        size="sm"
        variant="ghost"
        icon-only
        class="liturgy-icon-btn"
        :icon="ICONS.ACTIONS.EDIT"
        :title="$t('shell.edit_liturgy')"
        :aria-label="$t('shell.edit_liturgy')"
        @click="openLiturgy"
      />
    </div>

    <div v-if="!effectiveCollapsed" class="liturgy-panel-body">
      <LjEmpty
        v-if="rows.length === 0"
        :icon="ICONS.CALENDAR.BLANK"
        :title="$t('shell.liturgy_empty')"
      >
        <LjButton size="sm" variant="primary" :icon="ICONS.ACTIONS.ADD" @click="openLiturgy">
          {{ $t("shell.add_item") }}
        </LjButton>
      </LjEmpty>

      <ul v-else class="liturgy-items">
        <template v-for="row in rows" :key="row.id">
          <!-- Bloco é objeto próprio; seus itens aparecem logo abaixo dele. -->
          <li v-if="row.kind === 'block'" class="liturgy-bloco" :style="corDoItem(row.block)">
            <span class="liturgy-bloco-name lj-u-truncate">{{ row.block.label }}</span>
            <span v-if="row.block.time" class="liturgy-bloco-time">{{ row.block.time }}</span>
          </li>

          <li
            v-else
            class="liturgy-item-wrap"
            :class="{ 'liturgy-item-wrap--nested': row.bloco }"
            :style="corDoBloco(row.bloco)"
          >
            <button
              type="button"
              class="liturgy-item"
              :class="{ 'liturgy-item--checked': isChecked(row.item) }"
              :style="corDoItem(row.item)"
              :title="tooltipDoItem(row.item)"
              @click="executar(row.item)"
            >
              <span class="liturgy-item-badge" aria-hidden="true">
                <LjIcon :icon="$liturgy.iconForItem(row.item)" size="14" />
              </span>
              <span class="liturgy-item-content">
                <span class="liturgy-item-title lj-u-truncate">
                  {{ row.item.item || subitemText(row.item) || "—" }}
                </span>
                <span
                  v-if="subitemText(row.item) && subitemText(row.item) !== row.item.item"
                  class="liturgy-item-sub"
                >
                  <LjIcon
                    v-if="subitemParsed(row.item).icon"
                    :icon="subitemParsed(row.item).icon"
                    size="11"
                    class="liturgy-item-sub-icon"
                  />
                  <span class="lj-u-truncate">{{ subitemText(row.item) }}</span>
                </span>
              </span>
              <span v-if="row.item.time" class="liturgy-item-meta">{{ row.item.time }}</span>
              <span v-else-if="Number(row.item.duration) > 0" class="liturgy-item-meta">
                {{ row.item.duration }}min
              </span>
            </button>
          </li>
        </template>
      </ul>
    </div>

    <LiturgyMusicChooser ref="seletorDeMusica" @chosen="onMusicaEscolhida" />
  </aside>
</template>

<script setup>
import { isWorshipBlock } from "@/types/WorshipBlock";
import { LjButton, LjEmpty, LjIcon } from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ref, computed, onMounted, watch } from "vue";
import { useI18n } from "vue-i18n";
import LiturgyMusicChooser from "@/modules/liturgy/components/LiturgyMusicChooser.vue";
import $liturgy from "@/helpers/Liturgy";
import $userdata from "@/helpers/UserData";
import $modules from "@/helpers/Modules";
import { KEYS } from "@/constants/UserDataKeys";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { useLiturgyExecution } from "@/modules/liturgy/composables/useLiturgyExecution";
import { formatarDuracao, parseSubitem, prepararAgendaEntries } from "@/modules/liturgy/agenda";

import { flattenLiturgyItems } from "@/modules/liturgy/entries";
import { useViewport } from "@/composables/useViewport";
import Platform from "@/helpers/Platform";
import { getModule } from "@/config/modules";
import { ModuleEnum } from "@/enums/ModuleEnum";

const { t } = useI18n();

/**
 * A execução vem do módulo Liturgia — a mesma função que a tela cheia usa.
 * O painel antes tinha uma cópia reduzida que só sabia tocar música e abrir
 * site: anúncio, overlay, som de fundo, vídeo, arquivo e item agendado caíam
 * todos em "abre a tela de liturgia", o que no meio de um culto é devolver o
 * trabalho para o operador.
 */
const { executeItem, playMusic } = useLiturgyExecution();

const collapsed = ref(false);
const mobileOpen = ref(false);
const { width } = useViewport();
const coarsePointer =
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
const isCompact = computed(
  () =>
    !Platform.isDesktop &&
    width.value > 0 &&
    (width.value <= 700 || (coarsePointer && width.value <= 1000))
);
const effectiveCollapsed = computed(() => (isCompact.value ? !mobileOpen.value : collapsed.value));
watch(isCompact, () => {
  mobileOpen.value = false;
});
const seletorDeMusica = ref(null);

// Mesma preparação da tela cheia: blocos e soltos na ordem do array, com os
// horários calculados.
const prepared = computed(() => prepararAgendaEntries($liturgy.entries()));
const rows = computed(() => {
  const out = [];
  for (const entry of prepared.value) {
    if (isWorshipBlock(entry)) {
      out.push({ kind: "block", id: entry.id, block: entry });
      for (const item of entry.items) out.push({ kind: "item", id: item.id, item, bloco: entry });
    } else {
      out.push({ kind: "item", id: entry.id, item: entry, bloco: null });
    }
  }
  return out;
});

const totals = computed(() => {
  const arr = flattenLiturgyItems(prepared.value);
  const count = arr.length;
  const totalMin = arr.reduce((s, i) => s + (Number(i.duration) || 0), 0);
  const duration = totalMin > 0 ? formatarDuracao(totalMin) : "—";
  return { count, duration };
});

function toggleCollapsed() {
  if (isCompact.value) {
    mobileOpen.value = !mobileOpen.value;
    return;
  }
  collapsed.value = !collapsed.value;
  $userdata.set(KEYS.SHELL.LITURGY_COLLAPSED, collapsed.value);
}

function isChecked(item) {
  return $liturgy.isCheckedToday(item);
}

/** A cor do item é dado do operador; entra como variável, não como token. */
function corDoItem(item) {
  return item.cor ? { "--item-color": item.cor } : {};
}

/** Cor do bloco a que o item pertence, para a faixa tonal de fundo. */
function corDoBloco(bloco) {
  return bloco?.cor ? { "--bloco-color": bloco.cor } : {};
}

/** Música ainda sem hino definido — o item existe, o dado não. */
function precisaEscolherMusica(item) {
  return item.tipo === LiturgyItemTypeEnum.MUSICA && (item.escolha || !item.id_music);
}

const SCHEDULED_ICON_MAP = {
  mp4: ICONS.MEDIA.VIDEO,
  webm: ICONS.MEDIA.VIDEO,
  mkv: ICONS.MEDIA.VIDEO,
  mov: ICONS.MEDIA.VIDEO,
  avi: ICONS.MEDIA.VIDEO,
  m4v: ICONS.MEDIA.VIDEO,
  mp3: ICONS.MEDIA.AUDIO,
  wav: ICONS.MEDIA.AUDIO,
  ogg: ICONS.MEDIA.AUDIO,
  flac: ICONS.MEDIA.AUDIO,
  aac: ICONS.MEDIA.AUDIO,
  m4a: ICONS.MEDIA.AUDIO,
  opus: ICONS.MEDIA.AUDIO,
  wma: ICONS.MEDIA.AUDIO,
  jpg: ICONS.MEDIA.IMAGE,
  jpeg: ICONS.MEDIA.IMAGE,
  png: ICONS.MEDIA.IMAGE,
  webp: ICONS.MEDIA.IMAGE,
  gif: ICONS.MEDIA.IMAGE,
  bmp: ICONS.MEDIA.IMAGE,
  heic: ICONS.MEDIA.IMAGE,
  heif: ICONS.MEDIA.IMAGE,
  pdf: ICONS.UI.FILE,
};

function subitemParsed(item) {
  if (item.tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS) {
    const sched = $liturgy.findScheduledForToday(item.ref_id || item.id, $liturgy.getActiveDate());
    const arquivo = sched ? String(sched.arquivo || "") : "";
    if (!arquivo) return { icon: "", text: "" };
    const ext = arquivo.split(".").pop()?.toLowerCase() || "";
    const icon = SCHEDULED_ICON_MAP[ext] || ICONS.UI.FILE;
    const text = arquivo.split(/[\\/]/).pop() || arquivo;
    return { icon, text };
  }
  return parseSubitem(item.subitem);
}

function subitemText(item) {
  return subitemParsed(item).text;
}

function tooltipDoItem(item) {
  const nome = item.item || subitemText(item) || "";
  return precisaEscolherMusica(item) ? `${nome} — ${t("shell.liturgy_pick_music")}` : nome;
}

function openLiturgy() {
  $modules.open("liturgy");
}

function marcar(item) {
  if ($userdata.get(KEYS.MODULES.LITURGY.MARK_ON_ACCESS, false) !== true) return;
  const current = $liturgy.get(item.id, item.day); // item.day passado pela aba/painel
  if (current && !$liturgy.isCheckedToday(current)) $liturgy.toggleChecked(item.id, item.day);
}

function executar(item) {
  if (precisaEscolherMusica(item)) {
    seletorDeMusica.value?.choose(item);
    return;
  }
  executeItem(item);
  marcar(item);
}

/**
 * Hino escolhido na hora: toca sem gravar no item. A liturgia guarda a
 * intenção ("um hino aqui"), e qual hino foi cantado neste domingo é decisão do
 * culto — quem quiser fixar edita o item na tela do módulo.
 */
function onMusicaEscolhida(executavel, versao, item) {
  playMusic(executavel, versao);
  marcar(item);
}

onMounted(() => {
  collapsed.value = $userdata.get(KEYS.SHELL.LITURGY_COLLAPSED, false);
});
</script>

<style scoped>
.liturgy-panel {
  width: var(--lj-sidebar-width);
  flex-shrink: 0;
  background: var(--lj-surface-bg-soft);
  border-left: 1px solid var(--lj-surface-border);
  display: flex;
  flex-direction: column;
  color: var(--lj-text);
  min-height: 0;
  overflow: hidden;
  transition: width var(--lj-reflow-enter);
  font-family: var(--lj-font-shell);
}

.liturgy-panel--collapsed {
  width: var(--lj-sidebar-collapsed);
}

.liturgy-panel--compact-web {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  width: min(var(--lj-sidebar-width), calc(100vw - 48px));
  box-shadow: -8px 0 20px rgba(0, 0, 0, 0.12);
}

.liturgy-panel--compact-web.liturgy-panel--collapsed {
  width: var(--lj-sidebar-collapsed);
  box-shadow: none;
}

.liturgy-panel--collapsed .liturgy-panel-header {
  padding: 0;
}

.liturgy-panel--collapsed .liturgy-icon-btn {
  width: var(--lj-sidebar-collapsed);
  flex-shrink: 0;
}

.liturgy-panel--collapsed .liturgy-header-icon,
.liturgy-panel--collapsed .liturgy-header-title {
  display: none;
}

/* Header */
.liturgy-panel-header {
  display: flex;
  align-items: center;
  gap: var(--lj-space-3);
  height: var(--lj-tab-height);
  padding: 0 var(--lj-space-3);
  background: var(--lj-surface-bg);
  border-bottom: 1px solid var(--lj-surface-border);
  font-size: var(--lj-text-base);
  font-weight: var(--lj-weight-semibold);
  flex-shrink: 0;
  user-select: none;
}

.liturgy-icon-btn {
  width: var(--lj-ui-h-sm);
  height: var(--lj-ui-h-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: var(--lj-radius-xs);
  cursor: pointer;
  color: inherit;
  opacity: 0.65;
  transition:
    background var(--lj-transition-fast),
    opacity var(--lj-transition-fast);
  font-family: inherit;
}

.liturgy-icon-btn:hover {
  background: var(--lj-hover-bg);
  opacity: 1;
}

.liturgy-icon-btn:focus-visible {
  outline: none;
  box-shadow: var(--lj-ui-focus);
  opacity: 1;
}

.liturgy-header-icon {
  opacity: 0.7;
}

.liturgy-header-title {
  flex: 1;
}

.liturgy-totals {
  font-size: var(--lj-text-sm);
  font-weight: var(--lj-weight-medium);
  opacity: 0.75;
  font-variant-numeric: tabular-nums;
}

/* Body */
/* `min-height: 0` é o que faz o `overflow-y` valer: sem ele o padrão
   `min-height: auto` deixa a lista crescer até o tamanho do conteúdo, o painel
   estica para além da janela e a barra de rolagem nunca aparece — uma liturgia
   de vinte itens simplesmente ficava com o fim cortado no rodapé. */
.liturgy-panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--lj-space-2) var(--lj-space-3) var(--lj-space-5);
}

.liturgy-panel-body::-webkit-scrollbar {
  width: 6px;
}
.liturgy-panel-body::-webkit-scrollbar-thumb {
  background: var(--lj-scrollbar-thumb-bg);
  border-radius: var(--lj-radius-xs);
}

/* Itens */
.liturgy-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-1);
}

/* Bloco: rótulo do trecho, sem afordância de clique. */
.liturgy-bloco {
  display: flex;
  align-items: baseline;
  gap: var(--lj-space-3);
  margin-top: var(--lj-space-4);
  padding: var(--lj-space-2) var(--lj-space-2) var(--lj-space-1);
  border-bottom: 1px solid var(--item-color, var(--lj-surface-border-strong));
  color: var(--item-color, var(--lj-text-muted));
  font-size: var(--lj-text-xs);
  font-weight: var(--lj-weight-bold);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  user-select: none;
}

.liturgy-bloco:first-child {
  margin-top: 0;
}

.liturgy-bloco-name {
  flex: 1;
  min-width: 0;
}

.liturgy-bloco-time {
  font-variant-numeric: tabular-nums;
  opacity: 0.8;
}

/* Pertencer ao bloco é dito pela faixa tonal na cor dele — a mesma leitura da
   tela cheia. Um recuo aqui tiraria o item de bloco da coluna do item solto. */
.liturgy-item-wrap--nested {
  padding: 1px var(--lj-space-2);
  margin: 0 calc(var(--lj-space-2) * -1);
  background: color-mix(in srgb, var(--bloco-color, var(--lj-surface-border)) 8%, transparent);
}

.liturgy-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--lj-space-3);
  width: 100%;
  padding: var(--lj-space-2) var(--lj-space-4);
  background: var(--lj-surface-bg);
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-md);
  color: inherit;
  font-family: inherit;
  font-size: var(--lj-text-base);
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--lj-transition-fast),
    border-color var(--lj-transition-fast),
    transform var(--lj-motion-bounce);
  user-select: none;
}

.liturgy-item:hover {
  background: var(--lj-surface-bg-hover);
  border-color: var(--lj-surface-border-strong);
}

.liturgy-item:focus-visible {
  outline: none;
  box-shadow: var(--lj-ui-focus);
  border-color: var(--lj-ui-accent);
}

.liturgy-item:active {
  transform: translateY(var(--lj-press-shift));
  transition:
    background-color var(--lj-transition-fast),
    border-color var(--lj-transition-fast),
    transform var(--lj-exit-fast);
}

/* Guarda da área de clique durante o aperto (ver design-system.md). */
.liturgy-item:active::after {
  content: "";
  position: absolute;
  inset: -4px;
}

.liturgy-item-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--lj-radius-sm);
  background: color-mix(in oklab, var(--item-color, var(--lj-ui-accent)) 12%, transparent);
  color: var(--item-color, var(--lj-text-muted));
  flex-shrink: 0;
}

.liturgy-item-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.liturgy-item-title {
  font-weight: var(--lj-weight-medium);
  line-height: 1.25;
}

.liturgy-item-sub {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-1);
  min-width: 0;
  font-size: var(--lj-text-xs);
  opacity: 0.7;
  line-height: 1.2;
}

.liturgy-item-sub-icon {
  flex-shrink: 0;
}

.liturgy-item-meta {
  font-size: var(--lj-text-xs);
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
  flex-shrink: 0;
}

.liturgy-item--checked {
  opacity: 0.55;
}
.liturgy-item--checked .liturgy-item-title {
  text-decoration: line-through;
}

.liturgy-panel--compact-web .liturgy-panel-header {
  min-height: 44px;
  height: 44px;
}

.liturgy-panel--compact-web .liturgy-icon-btn {
  min-width: 44px;
  width: 44px;
  height: 44px;
}

.liturgy-panel--compact-web.liturgy-panel--collapsed .liturgy-icon-btn {
  min-width: calc(var(--lj-sidebar-collapsed) - 1px);
  width: calc(var(--lj-sidebar-collapsed) - 1px);
}

.liturgy-panel--compact-web.liturgy-panel--collapsed .liturgy-panel-header {
  border-bottom: 0;
}

.liturgy-panel--compact-web .liturgy-item,
.liturgy-panel--compact-web :deep(.lj-btn) {
  min-height: 44px;
}
</style>

<style>
html[data-theme="dark"] .liturgy-bloco {
  color: color-mix(in oklab, var(--item-color, var(--lj-text-muted)) 42%, var(--lj-white));
  border-bottom-color: color-mix(
    in oklab,
    var(--item-color, var(--lj-surface-border-strong)) 50%,
    var(--lj-white)
  );
}

html[data-theme="dark"] .liturgy-item-badge {
  background: color-mix(
    in oklab,
    var(--item-color, var(--lj-ui-accent)) 24%,
    var(--lj-surface-bg-active)
  );
  color: color-mix(in oklab, var(--item-color, var(--lj-text)) 42%, var(--lj-white));
}
</style>
