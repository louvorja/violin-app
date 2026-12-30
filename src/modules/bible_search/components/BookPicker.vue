<template>
  <div class="bible-search-filter">
    <div class="bible-search-filter-row bible-search-filter-row--version">
      <label class="book-picker-label" :for="versionSelectId">
        {{ tm("ribbon.filter.version") }}
      </label>
      <LjSelect
        :id="versionSelectId"
        v-model="versionId"
        :items="versions"
        item-value="id_bible_version"
        item-label="name"
        size="sm"
        @update:model-value="onVersionChange"
      >
        <template #item="{ item }">
          <span class="book-picker-version-option">
            <LjIcon
              v-if="!downloadedVersions.has(item.id_bible_version)"
              :icon="ICONS.ACTIONS.DOWNLOAD"
              size="small"
            />
            <span>{{ item.abbreviation }} - {{ item.name }}</span>
          </span>
        </template>
        <template #value="{ item }">
          <span v-if="item" class="book-picker-version-option">
            <LjIcon
              v-if="!downloadedVersions.has(item.id_bible_version)"
              :icon="ICONS.ACTIONS.DOWNLOAD"
              size="x-small"
            />
            <span class="lj-u-truncate">{{ item.abbreviation }} - {{ item.name }}</span>
          </span>
        </template>
      </LjSelect>
    </div>
    <div ref="triggerRef" class="bible-search-filter-row">
      <label class="book-picker-label">{{ tm("ribbon.filter.books") }}</label>
      <button class="book-picker-trigger" @click="toggleOpen">
        <span class="book-picker-summary">{{ bookSummary }}</span>
        <LjIcon :icon="ICONS.UI.CHEVRON_DOWN" size="14" />
      </button>
    </div>
    <Teleport to="body">
      <div v-if="open" ref="popoverRef" class="book-picker-popover" @click.stop>
        <div class="book-picker-filter-wrap">
          <LjInput
            v-model="filter"
            size="sm"
            clearable
            :placeholder="tm('ribbon.filter.book_filter')"
          />
        </div>
        <div class="book-picker-body">
          <div class="book-picker-group book-picker-group-ot">
            <div class="book-picker-group-title">
              {{ tm("ribbon.filter.ot") }}
            </div>
            <div v-for="book in filteredOt" :key="book.id_bible_book" class="book-picker-item">
              <LjCheckbox
                :model-value="selected.has(book.id_bible_book)"
                :label="book.name"
                @update:model-value="toggle(book.id_bible_book)"
              />
            </div>
          </div>
          <div class="book-picker-group">
            <div class="book-picker-group-title">
              {{ tm("ribbon.filter.nt") }}
            </div>
            <div v-for="book in filteredNt" :key="book.id_bible_book" class="book-picker-item">
              <LjCheckbox
                :model-value="selected.has(book.id_bible_book)"
                :label="book.name"
                @update:model-value="toggle(book.id_bible_book)"
              />
            </div>
          </div>
        </div>
        <div class="book-picker-footer">
          <LjButton size="sm" variant="subtle" class="book-picker-action" @click="selectOt">
            {{ tm("ribbon.filter.ot") }}
          </LjButton>
          <LjButton size="sm" variant="subtle" class="book-picker-action" @click="selectNt">
            {{ tm("ribbon.filter.nt") }}
          </LjButton>
          <LjButton size="sm" variant="subtle" class="book-picker-action" @click="selectAll">
            {{ tm("ribbon.filter.select_all") }}
          </LjButton>
          <LjButton size="sm" variant="subtle" class="book-picker-action" @click="clearAll">
            {{ tm("ribbon.filter.clear_all") }}
          </LjButton>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import type { BibleBook, BibleVersion } from "@/types/Bible";
import { LjButton, LjCheckbox, LjIcon, LjInput, LjSelect } from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ref, computed, reactive, onMounted, onUnmounted, useId } from "vue";
import { useI18n } from "vue-i18n";
import $database from "@/helpers/Database";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";

import { BOOKS_OT, BOOKS_NT } from "@/constants/Bible";

const { t: i18nT } = useI18n();
const tm = (key: string, named?: Record<string, unknown>) =>
  named ? i18nT(`modules.bible_search.${key}`, named) : i18nT(`modules.bible_search.${key}`);

const versionSelectId = useId();

const KEY = "modules.bible_search.books";
const VERSION_KEY = "modules.bible_search.version";

const open = ref(false);
const filter = ref("");
const triggerRef = ref<HTMLElement | null>(null);
const popoverRef = ref<HTMLElement | null>(null);
const allBooks = ref<BibleBook[]>([]);
const versions = ref<BibleVersion[]>([]);
const versionId = ref<number | null>(null);

const downloadedVersions = computed(() => {
  const ids: number[] = $userdata.get(KEYS.STORAGE.BIBLE_DOWNLOADED_VERSIONS, []) || [];
  return new Set(ids);
});

const sortedOt = computed(() => allBooks.value.filter((b) => b.id_bible_book <= 39));
const sortedNt = computed(() => allBooks.value.filter((b) => b.id_bible_book > 39));

const filteredOt = computed(() => sortedOt.value.filter((b) => match(b)));
const filteredNt = computed(() => sortedNt.value.filter((b) => match(b)));

function match(b: BibleBook): boolean {
  if (!filter.value) return true;
  const q = filter.value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const name = (b.name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return name.includes(q);
}

function getSet(): Set<number> {
  const arr: number[] = $userdata.get(KEY, []) || [];
  return new Set(arr);
}
function persist(arr: number[]) {
  $userdata.set(KEY, arr);
}

const selected = reactive<Set<number>>(new Set());
function syncSelected() {
  const s = getSet();
  selected.clear();
  for (const v of s) selected.add(v);
}
syncSelected();

function onVersionChange() {
  $userdata.set(VERSION_KEY, versionId.value);
}

function syncVersion() {
  if (!versions.value.length) return;
  const saved = $userdata.get<number | null>(VERSION_KEY, null);
  versionId.value =
    saved && versions.value.some((v) => v.id_bible_version === saved)
      ? saved
      : versions.value[0].id_bible_version;
}

function toggle(id: number) {
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  persist([...selected]);
}
function selectAll() {
  selected.clear();
  for (const b of allBooks.value) selected.add(b.id_bible_book);
  persist([...selected]);
}
function clearAll() {
  selected.clear();
  persist([]);
  filter.value = "";
}
function selectOt() {
  clearAll();
  for (const b of sortedOt.value) selected.add(b.id_bible_book);
  persist([...selected]);
}
function selectNt() {
  clearAll();
  for (const b of sortedNt.value) selected.add(b.id_bible_book);
  persist([...selected]);
}

const bookSummary = computed(() => {
  const count = selected.size;
  if (!count) return tm("ribbon.filter.books");
  if (count === allBooks.value.length) return tm("ribbon.filter.select_all");
  if (count === 1) return tm("ribbon.filter.book_selected", { n: count });

  const allOt = BOOKS_OT.every((id) => selected.has(id));
  const allNt = BOOKS_NT.every((id) => selected.has(id));

  if (count === BOOKS_OT.length && allOt) return tm("ribbon.filter.ot");
  if (count === BOOKS_NT.length && allNt) return tm("ribbon.filter.nt");

  return tm("ribbon.filter.books_selected", { n: count });
});

function toggleOpen() {
  open.value = !open.value;
  if (open.value) {
    filter.value = "";
    syncSelected();
    position();
  }
}
function position() {
  requestAnimationFrame(() => {
    const pop = popoverRef.value;
    const trig = triggerRef.value;
    if (!pop || !trig) return;
    const r = trig.getBoundingClientRect();
    pop.style.top = r.bottom + 4 + "px";
    pop.style.left = Math.min(r.left, window.innerWidth - 430) + "px";
  });
}
function onDocClick(e: MouseEvent) {
  if (!open.value) return;
  const trig = triggerRef.value;
  const pop = popoverRef.value;
  if (trig && !trig.contains(e.target as Node) && pop && !pop.contains(e.target as Node)) {
    open.value = false;
  }
}
onMounted(async () => {
  const [bookData, versionData] = await Promise.all([
    $database.get<BibleBook[]>("pt_bible_book", { silent: true }),
    $database.get<BibleVersion[]>("pt_bible_version", { silent: true }),
  ]);
  allBooks.value = bookData || [];
  versions.value = versionData || [];
  syncSelected();
  syncVersion();
  document.addEventListener("click", onDocClick, true);
});
onUnmounted(() => document.removeEventListener("click", onDocClick, true));
</script>

<style scoped>
.bible-search-filter {
  display: flex;
  flex-direction: row;
  gap: 8px;
  padding: 4px 6px;
}
.bible-search-filter-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
.book-picker-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: rgba(var(--lj-on-surface-ch), 0.55);
}
/* O gatilho do LjSelect é o elemento do primitivo: só chega aqui por :deep. */
.bible-search-filter-row--version :deep(.lj-select) {
  height: 24px;
  border-radius: var(--lj-radius-xs);
}
.book-picker-version-option {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow: hidden;
}
.book-picker-trigger {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: var(--lj-ui-border);
  border-radius: var(--lj-radius-xs);
  background: var(--lj-surface-bg);
  color: var(--lj-text);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  outline: none;
  white-space: nowrap;
}
.book-picker-trigger:hover {
  border-color: var(--lj-ui-accent);
}
.book-picker-summary {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}
.book-picker-popover {
  /* Camada teleportada para o <body>: um diálogo modal da Reka carimba
     `pointer-events: none` lá para tornar inerte tudo que está fora dele, e
     isso alcança este painel. Sem retomar o ponteiro, ele aparece e não
     responde a clique. */
  pointer-events: auto;
  position: fixed;
  z-index: var(--lj-z-popup);
  background: var(--lj-surface-bg);
  border: var(--lj-ui-float-border);
  border-radius: var(--lj-radius-md);
  box-shadow: var(--lj-ui-float-shadow);
  width: 420px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.book-picker-filter-wrap {
  padding: var(--lj-space-2) var(--lj-space-3);
  border-bottom: 1px solid var(--lj-surface-border);
}
.book-picker-body {
  flex: 1;
  display: flex;
  max-height: 350px;
  overflow-y: auto;
  min-height: 0;
}
.book-picker-group {
  flex: 1;
  padding: 8px;
  min-width: 0;
}
.book-picker-group-ot {
  border-right: 1px solid var(--lj-surface-divider);
  height: 100%;
}
.book-picker-group-title {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--lj-ui-accent-text);
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--lj-surface-divider);
}
.book-picker-item {
  display: flex;
  align-items: center;
  padding: 2px 4px;
  border-radius: var(--lj-radius-xs);
}
.book-picker-item:hover {
  background: var(--lj-hover-bg);
}
.book-picker-footer {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-top: 1px solid var(--lj-surface-divider);
  flex-wrap: wrap;
}
.book-picker-action {
  flex: 1;
}
</style>
