<template>
  <ModuleContainer :manifest="manifest" compact :index="loading" @close="close()">
    <template #header>
      <div class="bible-header">
        <LjSelect
          :size="compact ? 'touch' : 'md'"
          :model-value="bible.id_bible_version"
          :items="versions_list ?? []"
          item-value="value"
          item-label="title"
          :placeholder="tm('version')"
          :aria-label="tm('version')"
          @click="refreshDownloadedVersions"
          @update:model-value="changeVersion(Number($event))"
        />

        <LjCheckbox
          v-if="!compact"
          v-model="historyVisible"
          :label="tm('show_history')"
          class="bible-header__history"
        />
      </div>

      <!-- Os campos abaixo serão exibidos apenas no mobile / reolução pequena -->
      <div v-if="compact" class="bible-compact-fields">
        <LjSelect
          size="touch"
          :model-value="bible.id_bible_book"
          :items="books ?? []"
          item-value="id_bible_book"
          item-label="name"
          :placeholder="tm('book')"
          :aria-label="tm('book')"
          :icon="ICONS.BIBLE.BOOK_OPEN_PAGE"
          @update:model-value="selBook(Number($event))"
        />
        <LjSelect
          size="touch"
          :model-value="bible.chapter"
          :items="chaptersList"
          item-value="id"
          item-label="value"
          :placeholder="tm('chapter')"
          :aria-label="tm('chapter')"
          :icon="ICONS.BIBLE.BOOKMARK"
          @update:model-value="selChapter(Number($event))"
        />
        <LjPopover align="start">
          <template #trigger>
            <button type="button" class="bible-verses-trigger" :aria-label="tm('verses')">
              <LjIcon
                :icon="ICONS.FORMAT.LIST_NUMBERED"
                :size="15"
                class="bible-verses-trigger__ic"
              />
              <span class="bible-verses-trigger__text lj-u-truncate">{{ versesSummary }}</span>
              <LjIcon :icon="ICONS.UI.CHEVRON_DOWN" :size="15" class="bible-verses-trigger__ic" />
            </button>
          </template>
          <div class="bible-verses-options">
            <LjCheckbox
              v-for="v in versesList"
              :key="v.id"
              :model-value="bible.verses.includes(v.id)"
              :label="String(v.value)"
              @update:model-value="toggleVerse(v.id)"
            />
          </div>
        </LjPopover>
      </div>
    </template>

    <div v-if="sync.bundleInstalling.value" class="bible-bundle-status" role="status">
      <div class="bible-bundle-status__head">
        <span>{{ tm("bundle_downloading") }}</span>
        <span v-if="sync.bundlePercent.value > 0">{{ sync.bundlePercent.value }}%</span>
      </div>
      <LjProgress
        :value="sync.bundlePercent.value"
        :indeterminate="sync.bundlePercent.value === 0"
      />
    </div>

    <BibleSpotlight
      v-model="bibleSpotlightOpen"
      :initial-buffer="spotlightInitialBuffer"
      :version-id="bible.id_bible_version"
    />

    <div v-if="!compact" class="bible-layout" :class="{ 'bible-layout--grid': gridLayout }">
      <ModuleFormatDrawer v-model="show_format" :module-id="moduleId" :manifest="manifest" />

      <!--
        Layout em grade (opcional): os 66 livros de uma vez em cima, capítulos e
        versículos em números embaixo. Mesmos cartões e as mesmas ações do layout
        em colunas — só a arrumação muda. O tamanho dos botões vem só do CSS
        (grade fixa 11×6 e container queries), sem medir a tela em JavaScript.
      -->
      <div v-if="gridLayout" class="bible-grade" data-testid="bible-grid">
        <div class="bible-grade__books">
          <section
            v-for="part in testaments"
            :key="part.id"
            class="bible-grade__testament"
            :class="`bible-grade__testament--${part.id}`"
            :data-testid="`bible-grid-${part.id}`"
          >
            <div class="bible-grade__label">{{ tm(part.label) }}</div>
            <div class="bible-grade__testament-books">
              <button
                v-for="b in part.books"
                :id="`listBook_${b.id_bible_book}`"
                :key="b.id_bible_book"
                type="button"
                class="bible-card bible-grade__book"
                :class="b.id_bible_book == bible.id_bible_book ? 'is-filled' : 'is-tonal'"
                :style="cardColors(b.color)"
                :title="b.name"
                @click="selBook(b.id_bible_book)"
              >
                <span class="bible-grade__abbr">{{ b.abbreviation }}</span>
                <span class="bible-grade__name lj-u-truncate">{{ b.name }}</span>
              </button>
            </div>
          </section>
        </div>
        <div class="bible-grade__lower">
          <section class="bible-grade__pane bible-grade__pane--chapters">
            <div class="bible-grade__label">
              {{ tm("chapter") }}
              <strong v-if="bible.chapter">{{ bible.chapter }}</strong>
            </div>
            <div class="bible-grade__nums">
              <button
                v-for="chapter in chapters"
                :id="`listChapter_${chapter}`"
                :key="chapter"
                type="button"
                class="bible-card bible-grade__num"
                :class="chapter == bible.chapter ? 'is-filled' : 'is-tonal'"
                :style="cardColors(book?.color)"
                @click="selChapter(chapter)"
              >
                {{ chapter }}
              </button>
            </div>
          </section>
          <section class="bible-grade__pane bible-grade__pane--verses">
            <div class="bible-grade__label">{{ tm("verses") }}</div>
            <div class="bible-grade__nums">
              <button
                v-for="v in versesList"
                :key="v.id"
                type="button"
                class="bible-card bible-grade__num bible-grade__num--verse"
                :class="verseNumClass(v.id)"
                :style="cardColors(book?.color)"
                :data-testid="`bible-verse-num-${v.id}`"
                @click="onVerseClick($event, v.id)"
                @dblclick="onVerseDblClick($event, v.id)"
              >
                {{ v.value }}
              </button>
            </div>
          </section>
        </div>
      </div>

      <!-- Coluna Livros -->
      <div v-if="!gridLayout" class="bible-col bible-col--books">
        <div class="bible-col__search">
          <LjSelect
            :model-value="bible.id_bible_book"
            :items="books ?? []"
            item-value="id_bible_book"
            item-label="name"
            :placeholder="tm('book')"
            :aria-label="tm('book')"
            :icon="ICONS.BIBLE.BOOK_OPEN_PAGE"
            @update:model-value="selBook(Number($event))"
          />
        </div>
        <div class="bible-col__grid">
          <LjSkeleton
            v-for="n in 10"
            v-show="loading_book"
            :key="n"
            class="bible-skeleton-card"
            width="100px"
            height="80px"
          />
          <button
            v-for="b in books"
            :id="`listBook_${b.id_bible_book}`"
            :key="b.id_bible_book"
            type="button"
            class="bible-card bible-card--book"
            :class="b.id_bible_book == bible.id_bible_book ? 'is-filled' : 'is-tonal'"
            :style="cardColors(b.color)"
            @click="selBook(b.id_bible_book)"
          >
            <span class="bible-card__abbr">{{ b.abbreviation }}</span>
            <span class="bible-card__name lj-u-truncate">{{ b.name }}</span>
          </button>
        </div>
      </div>

      <!-- Coluna Capítulos -->
      <div v-if="!gridLayout" class="bible-col bible-col--chapters">
        <div class="bible-col__search">
          <LjSelect
            :model-value="bible.chapter"
            :items="chaptersList"
            item-value="id"
            item-label="value"
            :placeholder="tm('chapter')"
            :aria-label="tm('chapter')"
            :icon="ICONS.BIBLE.BOOKMARK"
            @update:model-value="selChapter(Number($event))"
          />
        </div>
        <div class="bible-col__grid">
          <LjSkeleton
            v-for="n in 10"
            v-show="loading_book"
            :key="n"
            class="bible-skeleton-card"
            width="40px"
            height="40px"
          />
          <button
            v-for="chapter in chapters"
            :id="`listChapter_${chapter}`"
            :key="chapter"
            type="button"
            class="bible-card bible-card--chapter"
            :class="chapter == bible.chapter ? 'is-filled' : 'is-tonal'"
            :style="cardColors(book?.color)"
            @click="selChapter(chapter)"
          >
            <span class="bible-card__num">{{ chapter }}</span>
          </button>
        </div>
      </div>

      <!-- Coluna Versículos -->
      <div class="bible-col bible-col--verses">
        <div class="bible-col__search">
          <LjInput
            v-model="verse_filter"
            clearable
            :icon="ICONS.ACTIONS.SEARCH"
            :placeholder="tm('locate')"
            :aria-label="tm('locate')"
            :title="tm('locate_hint')"
            @keydown.enter.prevent="onLocateEnter($event)"
          />
          <LjCheckbox
            v-if="verse_filter"
            v-model="filterNavigateOnly"
            :label="tm('filter_navigate_only')"
          />
        </div>
        <div class="bible-col__verses-list">
          <div v-show="loading_book || loading_verses" class="bible-verse-skeleton">
            <LjSkeleton width="35%" height="14px" />
            <LjSkeleton height="14px" />
          </div>
          <div v-show="!loading_book && !loading_verses" class="bible-verses-list">
            <div
              v-for="(verse, num) in filteredVerses"
              :id="`listVerse_${num}`"
              :key="num"
              :class="['bible-verse', verseStateClass(+num)]"
              @click="onVerseClick($event, num)"
              @dblclick="onVerseDblClick($event, num)"
            >
              <span class="bible-verse__num">{{ num }}</span>
              <span class="bible-verse__text" v-html="verse"></span>
            </div>
          </div>
        </div>
        <!--
          Só quando o clique não projeta. Com algo marcado e ainda fora do telão,
          mostra o que vai entrar; sem nada pendente, lembra as teclas.
        -->
        <div
          v-if="!projectOnClick || route.length"
          class="bible-selbar"
          :class="{ 'bible-selbar--pending': hasPendingSelection }"
          data-testid="bible-select-bar"
        >
          <template v-if="hasPendingSelection">
            <span class="bible-selbar__ref" :title="pendingReference">
              <span class="bible-selbar__dot" />
              {{ route.length ? tm("selection.route") : tm("selection.marked") }}:
              <strong class="bible-selbar__ref-text">{{ pendingReference }}</strong>
            </span>
            <span v-if="route.length" class="bible-selbar__keys">
              <ShortcutKeys :parts="['←']" />
              <ShortcutKeys :parts="['→']" />
              {{ tm("selection.route_keys") }}
            </span>
            <span v-else class="bible-selbar__keys">
              <ShortcutKeys :parts="['Enter']" />
              {{ tm("selection.or_dblclick") }}
            </span>
            <LjButton
              v-if="route.length"
              size="sm"
              variant="ghost"
              :icon="ICONS.ACTIONS.CLOSE"
              data-testid="bible-route-clear"
              @click="clearRoute"
            >
              {{ tm("selection.clear") }}
            </LjButton>
          </template>
          <template v-else>
            <span class="bible-selbar__keys">
              <ShortcutKeys :parts="['Shift']" />
              {{ tm("selection.range") }}
            </span>
            <span class="bible-selbar__keys">
              <ShortcutKeys :parts="[addKey]" />
              {{ tm("selection.add") }}
            </span>
            <span class="bible-selbar__keys">
              <ShortcutKeys :parts="['Enter']" />
              {{ tm("selection.project") }}
            </span>
          </template>
        </div>
        <!-- Preview da projeção (estilo área expandida do Delphi) -->
        <div class="bible-col__preview">
          <Screen :height="160" :pending="pendingPreview" />
        </div>
      </div>

      <!-- Coluna Histórico -->
      <div v-if="historyVisible" class="bible-col bible-col--history">
        <div class="bible-history-pane__title">
          {{ tm("history") }}
        </div>
        <div class="bible-history-pane__list">
          <div v-if="!history.length" class="bible-history-pane__empty">
            {{ tm("no_history") }}
          </div>
          <div
            v-for="(entry, idx) in history"
            :key="entry.opened_at"
            :class="[
              'bible-history-item',
              { 'bible-history-item--selected': history_selected === idx },
            ]"
            @click="history_selected = idx"
            @dblclick="loadHistoryEntry(entry)"
          >
            <div class="bible-history-item__ref">{{ entry.scriptural_reference }}</div>
            <div class="bible-history-item__text">{{ truncate(entry.text, 90) }}</div>
          </div>
        </div>
        <div class="bible-history-pane__footer">
          <LjButton
            variant="default"
            size="sm"
            block
            :disabled="history_selected === null"
            @click="removeHistoryEntry()"
          >
            {{ tm("delete_selected") }}
          </LjButton>
        </div>
      </div>
    </div>

    <!-- Modo compacto (mobile): só lista de versículos -->
    <div v-else class="bible-layout bible-layout--compact">
      <div class="bible-col bible-col--verses">
        <div class="bible-col__verses-list">
          <div v-show="loading_book || loading_verses" class="bible-verse-skeleton">
            <LjSkeleton width="35%" height="14px" />
            <LjSkeleton height="14px" />
          </div>
          <div v-show="!loading_book && !loading_verses" class="bible-verses-list">
            <div
              v-for="(verse, num) in filteredVerses"
              :id="`listVerse_${num}`"
              :key="num"
              :class="['bible-verse', verseStateClass(+num)]"
              @click="onVerseClick($event, num)"
              @dblclick="onVerseDblClick($event, num)"
            >
              <span class="bible-verse__num">{{ num }}</span>
              <span class="bible-verse__text" v-html="verse"></span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="lj-u-spacer" />
      <LjDivider vertical />
      <LjButton
        variant="ghost"
        size="sm"
        :disabled="!(select_bible?.verses && select_bible.verses.length > 0)"
        :icon="ICONS.ACTIONS.CLEAN"
        @click="clearText()"
      >
        {{ tm("clear_text") }}
      </LjButton>
      <LjDivider vertical />
      <LjButton
        variant="ghost"
        size="sm"
        :disabled="!(select_bible?.verses && select_bible.verses.length > 0)"
        :icon="ICONS.ACTIONS.PREVIOUS"
        @click="prevVerse()"
      >
        {{ tm("prev_verse") }}
      </LjButton>
      <LjButton
        variant="ghost"
        size="sm"
        :disabled="!(select_bible?.verses && select_bible.verses.length > 0)"
        :icon-end="ICONS.ACTIONS.NEXT"
        @click="nextVerse()"
      >
        {{ tm("next_verse") }}
      </LjButton>
    </template>
  </ModuleContainer>
</template>

<script setup lang="ts">
import type {
  BibleBook,
  BibleHistoryEntry,
  BibleSelection,
  BibleSelectionData,
  BibleVersion,
} from "@/types/Bible";
import { BOOKS_NT } from "@/constants/Bible";
import {
  LjButton,
  LjCheckbox,
  LjDivider,
  LjIcon,
  LjInput,
  LjPopover,
  LjProgress,
  LjSelect,
  LjSkeleton,
} from "@/components/ui";
import { ICONS } from "@/config/Icons";
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useViewport } from "@/composables/useViewport";
import { module as manifest } from "../manifest";
import ModuleContainer from "@/components/ModuleContainer.vue";
import Screen from "../components/Screen.vue";
import ModuleFormatDrawer from "@/components/ModuleFormatDrawer.vue";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { KEYS } from "@/constants/UserDataKeys";
import Hotkeys from "@/helpers/Hotkeys";
import PlayerKeyboard from "@/helpers/PlayerKeyboard";
import Modules from "@/helpers/Modules";
import AppData from "@/helpers/AppData";
import UserData from "@/helpers/UserData";
import Database from "@/helpers/Database";
import { resolveDownloadedBibleVersions } from "@/helpers/BibleDownloads";
import Broadcast from "@/helpers/Broadcast";
import ProjectionWindows from "@/helpers/ProjectionWindows";
import { scrollToElement } from "@/helpers/Dom";

import BibleSpotlight from "@/components/BibleSpotlight.vue";
import ShortcutKeys from "@/components/ShortcutKeys.vue";
import Platform from "@/helpers/Platform";
import { ModuleState } from "@/types/Module";
import { useSyncManager } from "@/composables/useSyncManager";

const HISTORY_MAX = 30;

const { t: i18nT, locale } = useI18n();
const { width } = useViewport();
const moduleId = manifest.id;
const sync = useSyncManager();

const module_ = computed(() => Modules.get(moduleId) as ModuleState | undefined);
const show = computed(() => module_.value?.show);

const loading: Ref<boolean> = ref(false);
const loading_book: Ref<boolean> = ref(false);
const loading_verses: Ref<boolean> = ref(false);
const lang: Ref<string | null> = ref(null);
const last_verse: Ref<number> = ref(1);
const last_bible_file: Ref<string | null> = ref(null);
const versions: Ref<BibleVersion[]> = ref([]);
const books: Ref<BibleBook[]> = ref([]);
/** Na grade, Antigo e Novo Testamento ficam lado a lado, cada um no seu bloco. */
const testaments = computed(() => {
  const isNew = (b: BibleBook) => BOOKS_NT.includes(Number(b.id_bible_book));
  return [
    { id: "ot", label: "old_testament", books: books.value.filter((b) => !isNew(b)) },
    { id: "nt", label: "new_testament", books: books.value.filter(isNew) },
  ];
});
const verses: Ref<Record<string, string>> = ref({});
const verse_filter: Ref<string> = ref("");
const filterNavigateOnly: Ref<boolean> = ref(false);
const history_selected: Ref<number | null> = ref(null);

const show_history = computed({
  get: () => UserData.get(`modules.${moduleId}.show_history`, true) as boolean,
  set: (v: boolean) => UserData.set(`modules.${moduleId}.show_history`, v),
});

const show_format = ref(false);

// Proxy reativo para campos de customization (lê/escreve em UserData
// e dispara broadcast para a janela de projeção atualizar em tempo real).
const fmt = new Proxy<Record<string, any>>(
  {},
  {
    get(_, key) {
      return UserData.get(`modules.${moduleId}.${String(key)}`, null);
    },
    set(_, key, value) {
      UserData.set(`modules.${moduleId}.${String(key)}`, value);
      Broadcast.send(BROADCAST_TYPE.BIBLE_FORMAT_CHANGED, { key: String(key), value });
      return true;
    },
  }
);

const history = computed<BibleHistoryEntry[]>(
  () => UserData.get(`modules.${moduleId}.history`, []) || []
);

const bible = reactive<BibleSelection>({
  id_bible_version: null,
  id_bible_book: null,
  version: null,
  book: null,
  chapter: null,
  verses: [],
});

const select_bible = reactive<BibleSelectionData>({
  id_bible_version: null,
  id_bible_book: null,
  version: null,
  book: null,
  chapter: null,
  verses: [],
  scriptural_reference: null,
  text: null,
});

const tm = (text: string): string => i18nT(`modules.${moduleId}.${text}`);

const book = computed(() => books.value.find((b) => b.id_bible_book == bible.id_bible_book));
const version = computed(() =>
  versions.value.find((b) => b.id_bible_version == bible.id_bible_version)
);
const chapters = computed(() => book.value?.chapters);

const bibleSpotlightOpen = ref(false);
const spotlightInitialBuffer = ref("");

const downloadedVersions = ref<Set<number>>(new Set());

/** IDB ∪ disco ∪ flag manual — ver helpers/BibleDownloads. */
async function refreshDownloadedVersions(): Promise<void> {
  try {
    downloadedVersions.value = await resolveDownloadedBibleVersions(locale.value);
  } catch (e) {
    console.warn("[bible] refreshDownloadedVersions:", e);
  }
}

// Troca de idioma muda as listas de versões/livros — revalida.
watch(locale, () => {
  void refreshDownloadedVersions();
});

// O que está baixado muda fora desta tela — o bundle termina de instalar em
// segundo plano, ou o operador baixa/remove versões em Sincronizar. O módulo
// fica montado o tempo todo, então sem isto o "↓" ficava com a foto de quando
// a tela abriu.
watch(
  () => sync.bibleRevision.value,
  () => void refreshDownloadedVersions()
);

const versions_list = computed(() =>
  versions.value.map((v) => ({
    title: downloadedVersions.value.has(v.id_bible_version)
      ? v.abbreviation + " - " + v.name
      : "↓ " + v.abbreviation + " - " + v.name,
    value: v.id_bible_version,
  }))
);

watch(bibleSpotlightOpen, (val) => {
  if (!val) spotlightInitialBuffer.value = "";
});

const compact = computed(() => width.value <= 750);

const versesSummary = computed(() =>
  bible.verses.length ? bible.verses.join(", ") : tm("verses")
);

/**
 * Preto ou branco sobre a cor do livro. Cada livro traz do banco uma cor
 * própria, e o cartão selecionado a usa de fundo — sem escolher o texto pela
 * luminância, os tons claros ficam ilegíveis.
 */
function contrastOn(hex?: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!match) return "var(--lj-ui-accent-fg)";
  const rgb = parseInt(match[1], 16);
  const linear = (byte: number): number => {
    const c = byte / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const luminance =
    0.2126 * linear((rgb >> 16) & 255) +
    0.7152 * linear((rgb >> 8) & 255) +
    0.0722 * linear(rgb & 255);
  return luminance > 0.4 ? "var(--lj-gray-900)" : "var(--lj-white)";
}

function cardColors(color?: string): Record<string, string> {
  return {
    "--bible-card-color": color || "var(--lj-ui-accent)",
    "--bible-card-fg": contrastOn(color),
  };
}

const bible_verses = computed({
  get: (): number[] => bible.verses,
  set: (value: number[]) => {
    if (value.length === 0) {
      clean();
      return;
    }
    if (value.length === 1) {
      selVerse(null, value[0]);
    } else {
      const added = value.filter((v) => !bible.verses.includes(v));
      const removed = bible.verses.filter((v) => !value.includes(v));
      const event = { ctrlKey: true } as MouseEvent;
      if (added.length > 0) {
        selVerse(event, added[0]);
      } else if (removed.length > 0) {
        selVerse(event, removed[0]);
      }
    }
  },
});

function toggleVerse(num: number): void {
  bible_verses.value = bible.verses.includes(num)
    ? bible.verses.filter((v) => v !== num)
    : [...bible.verses, num];
}

watch(show, async (val) => {
  if (val && lang.value !== locale.value) {
    versions.value = [];
    books.value = [];
    verses.value = {};
    last_bible_file.value = null;
    Object.assign(bible, {
      id_bible_version: null,
      id_bible_book: null,
      version: null,
      book: null,
      chapter: null,
      verses: [],
    });
    Object.assign(select_bible, {
      id_bible_version: null,
      id_bible_book: null,
      version: null,
      book: null,
      chapter: null,
      verses: [],
      scriptural_reference: null,
      text: null,
    });
    void sync.ensureBibleBundle();
    await loadData();
  }
});

watch(
  () => ({ ...select_bible }),
  () => {
    send("scriptural_reference", select_bible.scriptural_reference);
    send("text", select_bible.text);
    send("book", select_bible.book);
    send("chapter", select_bible.chapter);
    send("verses", select_bible.verses);
    send("version", select_bible.version);
    send("id_bible_version", select_bible.id_bible_version);
    send("id_bible_book", select_bible.id_bible_book);
  }
);

const _hotkeyPrev = () => {
  if (select_bible?.verses?.length > 0) prevVerse();
};
const _hotkeyNext = () => {
  if (select_bible?.verses?.length > 0) nextVerse();
};
const _hotkeyClean = () => {
  if (select_bible?.verses?.length > 0) clean();
};

// Atalhos só ativos quando o módulo Bíblia está visível.
// Antes registravam no onMounted e ficavam ativos mesmo com a Bíblia
// minimizada/escondida — Modules.vue mantém todo módulo aberto no DOM, então
// o componente nunca desmonta. Resultado: ArrowLeft/Right consumidas pelo
// Bible mesmo com a janela do media em foco. Agora seguem o show do módulo.
// A tecla de verdade, além disso, só anda no versículo com a Bíblia à vista e o
// teclado fora do player: aberta numa aba de trás, ela trocava o versículo
// projetado enquanto o operador rolava uma lista em outro módulo. O controle
// remoto (evento sintético) segue com a prioridade de sempre.
const _versesHaveKeys = (e: KeyboardEvent) =>
  !e.isTrusted || (AppData.get("active_module") === moduleId && !PlayerKeyboard.hasKeys(e));
let _hotkeysRegistered = false;
function _registerBibleHotkeys(): void {
  if (_hotkeysRegistered) return;
  Hotkeys.register("ArrowLeft", _hotkeyPrev, {
    context: "bible",
    description: "hotkeys.bible_prev_verse",
    group: "bible",
    when: _versesHaveKeys,
  });
  Hotkeys.register("ArrowRight", _hotkeyNext, {
    context: "bible",
    description: "hotkeys.bible_next_verse",
    group: "bible",
    when: _versesHaveKeys,
  });
  Hotkeys.register("Delete", _hotkeyClean, {
    context: "bible",
    description: "hotkeys.bible_clear",
    group: "bible",
  });
  _hotkeysRegistered = true;
}
function _unregisterBibleHotkeys(): void {
  if (!_hotkeysRegistered) return;
  Hotkeys.unregister("ArrowLeft", _hotkeyPrev);
  Hotkeys.unregister("ArrowRight", _hotkeyNext);
  Hotkeys.unregister("Delete", _hotkeyClean);
  _hotkeysRegistered = false;
}

watch(
  show,
  (visible) => {
    if (visible) _registerBibleHotkeys();
    else _unregisterBibleHotkeys();
  },
  { immediate: true }
);

function onKeydown(e: KeyboardEvent): void {
  if (!show.value) return;
  if (AppData.get("active_module") !== moduleId) return;
  if (bibleSpotlightOpen.value) return;
  // Atalhos encaminhados por window/document não têm closest().
  const alvo = e.target instanceof Element ? e.target : null;
  const tag = alvo?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  // Os primitivos sobre Reka não são <input>: o gatilho do select é um <button>
  // e a lista aberta é um <div> que recebe foco. Sem esta linha, digitar para
  // achar a versão pelo teclado fecha o dropdown e abre a busca rápida por cima
  // — e basta o gatilho estar em foco, porque a Reka devolve o foco a ele
  // depois de escolher um item.
  if (alvo?.closest('[role="combobox"], [role="listbox"], [contenteditable="true"]')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // O Enter projeta o que está marcado (o primeiro do roteiro), com ou sem
  // "Projetar ao clicar". Em cima de um botão o Enter é dele (capítulo,
  // livro...), não da seleção — menos nos números de versículo da grade:
  // depois de marcar por eles o foco fica no último, e o Enter "clicava" nele
  // de novo, trocando a seleção por um versículo só em vez de projetar.
  const botaoDeVersiculo = !!alvo?.closest(".bible-grade__num--verse");
  if (e.key === "Enter" && !e.repeat && (botaoDeVersiculo || !alvo?.closest("button, a"))) {
    if (!bible.verses.length) return;
    e.preventDefault();
    startRoute();
    return;
  }
  if (e.key.length === 1) {
    e.preventDefault();
    spotlightInitialBuffer.value = e.key.toLowerCase();
    bibleSpotlightOpen.value = true;
  }
}

onMounted(async () => {
  window.addEventListener("keydown", onKeydown);
  // Em segundo plano: ler um capítulo não pode esperar 25 MB. Enquanto o ZIP
  // baixa, os capítulos abertos vêm pela rede e são guardados como sempre.
  void sync.ensureBibleBundle();
  await loadData();
  void refreshDownloadedVersions();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  _unregisterBibleHotkeys();
});

function send(param: string, value: unknown): void {
  AppData.set(`modules.${moduleId}.data.${param}`, value);
}

let loadDataGeneration = 0;

async function loadData(): Promise<void> {
  const generation = ++loadDataGeneration;
  loading.value = true;

  if (books.value.length <= 0) {
    loading_book.value = true;
    const loadedBooks = await Database.get(`${locale.value}_bible_book`);
    if (generation !== loadDataGeneration) return;
    books.value = Array.isArray(loadedBooks)
      ? loadedBooks.filter(
          (entry): entry is BibleBook =>
            Number.isSafeInteger(entry?.id_bible_book) &&
            entry.id_bible_book > 0 &&
            typeof entry.name === "string" &&
            Number.isSafeInteger(entry.chapters) &&
            entry.chapters > 0
        )
      : [];
    if (!books.value.length) {
      loading_book.value = false;
      loading.value = false;
      return;
    }
    if (!bible.id_bible_book) {
      await selBook(books.value[0].id_bible_book);
      loading_book.value = false;
      return;
    }
    loading_book.value = false;
  }

  if (versions.value.length <= 0) {
    const loadedVersions = await Database.get(`${locale.value}_bible_version`);
    if (generation !== loadDataGeneration) return;
    versions.value = Array.isArray(loadedVersions)
      ? loadedVersions.filter(
          (entry): entry is BibleVersion =>
            Number.isSafeInteger(entry?.id_bible_version) &&
            entry.id_bible_version > 0 &&
            typeof entry.name === "string" &&
            typeof entry.abbreviation === "string"
        )
      : [];
    if (!versions.value.length) {
      loading.value = false;
      return;
    }
    const currentValid = versions.value.some(
      (version) => version.id_bible_version === bible.id_bible_version
    );
    if (!currentValid) {
      const saved = UserData.get<number | null>(KEYS.MODULES.BIBLE.SELECTED_VERSION, null);
      const savedValid =
        typeof saved === "number" &&
        Number.isSafeInteger(saved) &&
        saved > 0 &&
        versions.value.some((version) => version.id_bible_version === saved);
      await selVersion(savedValid ? saved : versions.value[0].id_bible_version);
      return;
    }
  }

  const bible_file = `bible_${bible.id_bible_version}_${bible.id_bible_book}_${bible.chapter}`;
  if (bible_file !== last_bible_file.value) {
    loading_verses.value = true;
    last_bible_file.value = null;
    verses.value = {};
    const loadedVerses = await Database.get(bible_file);
    if (
      generation !== loadDataGeneration ||
      bible_file !== `bible_${bible.id_bible_version}_${bible.id_bible_book}_${bible.chapter}`
    )
      return;
    verses.value =
      loadedVerses && typeof loadedVerses === "object" && !Array.isArray(loadedVerses)
        ? Object.fromEntries(
            Object.entries(loadedVerses).filter(
              ([key, value]) => /^\d+$/.test(key) && typeof value === "string"
            )
          )
        : {};
    last_bible_file.value = bible_file;
    loading_verses.value = false;
  }

  if (
    select_bible.id_bible_book === bible.id_bible_book &&
    select_bible.chapter === bible.chapter &&
    select_bible.id_bible_version === bible.id_bible_version
  ) {
    bible.verses = [...select_bible.verses];
  }

  lang.value = locale.value;
  loading.value = false;
}

async function selVersion(id_bible_version: number | null): Promise<void> {
  if (id_bible_version) bible.id_bible_version = id_bible_version;
  bible.version = version.value?.abbreviation ?? null;
  AppData.set(KEYS.MODULES.BIBLE.DATA.ID_BIBLE_VERSION, bible.id_bible_version);
  if (bible.id_bible_version) {
    UserData.set(KEYS.MODULES.BIBLE.SELECTED_VERSION, bible.id_bible_version);
  }
  bible.verses = [];
  last_verse.value = 1;
  await loadData();
}

async function changeVersion(id: number): Promise<void> {
  if (!versions.value.some((version) => version.id_bible_version === id)) return;
  if (id === bible.id_bible_version) return;
  const projected = { ...select_bible, verses: [...select_bible.verses] };
  await selVersion(id);
  if (
    bible.id_bible_version !== id ||
    loading_verses.value ||
    projected.id_bible_book !== bible.id_bible_book ||
    projected.chapter !== bible.chapter ||
    projected.id_bible_version !== select_bible.id_bible_version ||
    projected.text !== select_bible.text
  )
    return;
  const available = projected.verses.filter((num) => typeof verses.value[String(num)] === "string");
  if (!available.length) return;
  bible.verses = available;
  last_verse.value = available[available.length - 1];
  publishSelection();
}

async function selBook(id_bible_book: number): Promise<void> {
  if (id_bible_book) bible.id_bible_book = id_bible_book;
  bible.book = book.value?.name ?? null;
  bible.verses = [];
  last_verse.value = 1;
  if (!bible.chapter) {
    await selChapter(1);
  } else if (bible.chapter > (book.value?.chapters ?? 0)) {
    await selChapter(book.value?.chapters ?? 1);
  } else {
    await loadData();
  }

  scrollToElement(document.getElementById(`listBook_${id_bible_book}`));
}

async function selChapter(chapter: number): Promise<void> {
  if (chapter) bible.chapter = chapter;
  bible.verses = [];
  last_verse.value = 1;
  await loadData();

  scrollToElement(document.getElementById(`listChapter_${chapter}`));
}

/** Layout em grade (padrão desligado: as colunas de sempre). */
const gridLayout = computed<boolean>(
  () => UserData.get<boolean>(KEYS.MODULES.BIBLE.GRID_LAYOUT, false) === true
);

/*
 * Na grade o histórico abre por cima do texto, então começa fechado a cada vez
 * e não mexe na preferência da coluna fixa do layout em colunas.
 */
const historyOverlayOpen = ref(false);
const historyVisible = computed<boolean>({
  get: () => (gridLayout.value ? historyOverlayOpen.value : show_history.value),
  set: (v: boolean) => {
    if (gridLayout.value) historyOverlayOpen.value = v;
    else show_history.value = v;
  },
});

/**
 * "Projetar ao clicar" (padrão ligado: clicou, projetou, como sempre foi).
 * Desligado, o clique só marca — Shift e Ctrl/⌘ continuam montando intervalo e
 * soma — e quem projeta é o duplo clique ou o Enter. Assim dá para montar
 * "5-9, 12" sem o telão trocar a cada clique.
 */
const projectOnClick = computed<boolean>(
  () => UserData.get<boolean>(KEYS.MODULES.BIBLE.PROJECT_ON_CLICK, true) !== false
);

/**
 * Parou a projeção (botão da faixa, Esc no telão, fechar a janela): nada está
 * mais no telão, então o versículo deixa de ficar azul. A marcação continua,
 * em laranja, e o Enter projeta de novo.
 */
watch(
  () => UserData.get<boolean>(KEYS.MODULES.BIBLE.IS_PLAYING, false) === true,
  (playing) => {
    if (playing) return;
    select_bible.verses = [];
    select_bible.text = null;
    select_bible.scriptural_reference = null;
  }
);

/** Versículos do capítulo aberto que estão no telão agora. */
const liveVerses = computed<number[]>(() =>
  select_bible.id_bible_book === bible.id_bible_book &&
  select_bible.chapter === bible.chapter &&
  select_bible.id_bible_version === bible.id_bible_version
    ? (select_bible.verses ?? [])
    : []
);

/**
 * Roteiro: dois ou mais versículos marcados (Shift, Ctrl/⌘ ou o Localizar).
 * O telão mostra um de cada vez, e "Próximo/Anterior Verso" anda pelos
 * marcados — marcou 1, 5 e 10: do 1 vai para o 5, não para o 2. Projetar todos
 * juntos estourava a tela com dois ou três versículos.
 */
const route = computed<number[]>(() => (bible.verses.length > 1 ? bible.verses : []));

/** Marcado e ainda fora do telão: o roteiro inteiro, ou o versículo marcado sem projetar. */
const hasPendingSelection = computed<boolean>(
  () =>
    bible.verses.length > 0 &&
    (route.value.length > 0 || !bible.verses.every((v) => liveVerses.value.includes(v)))
);

const pendingReference = computed<string>(() =>
  hasPendingSelection.value ? scripturalReference({ ...bible, verses: [...bible.verses] }) : ""
);

/**
 * Prévia do que está marcado e ainda não foi para o telão: o versículo que o
 * Enter vai projetar. Sem isto, com "Projetar ao clicar" desligado (ou
 * marcando com Shift/Ctrl), a prévia seguia mostrando só o telão e o operador
 * não via o que tinha escolhido. Depois que o roteiro começa, volta a mostrar
 * o telão.
 */
const pendingPreview = computed(() => {
  if (!hasPendingSelection.value) return null;
  if (bible.verses.some((v) => liveVerses.value.includes(v))) return null;
  const first = [...bible.verses].sort((a, b) => a - b)[0];
  const text = verses.value[String(first)];
  if (!text) return null;
  const data = { ...bible, verses: [first] };
  return {
    text,
    scriptural_reference: scripturalReference(data),
    book: bible.book ?? undefined,
    chapter: bible.chapter == null ? undefined : String(bible.chapter),
    verses: [first],
    version: bible.version ?? undefined,
  };
});

/** Projeta um só versículo, sem desfazer o roteiro marcado. */
function publishVerse(num: number): void {
  last_verse.value = num;
  publishSelection([num]);
}

/**
 * Enter: começa o roteiro pelo primeiro marcado (ou projeta o único marcado).
 * Já andando por ele, passa para o próximo marcado, como a seta.
 */
function startRoute(): void {
  if (!bible.verses.length) return;
  if (route.value.length && liveVerses.value.some((v) => route.value.includes(v))) {
    routeStep(1);
    return;
  }
  if (bible.verses.length === 1 && liveVerses.value.includes(bible.verses[0])) return;
  publishVerse(bible.verses[0]);
}

/** Um passo no roteiro; false quando não há roteiro ou ele acabou nessa direção. */
function routeStep(dir: 1 | -1): boolean {
  const live = liveVerses.value;
  if (route.value.length < 2 || live.length !== 1) return false;
  const i = route.value.indexOf(live[0]);
  const next = route.value[i + dir];
  if (i < 0 || next === undefined) return false;
  publishVerse(next);
  return true;
}

/** Limpa o roteiro: fica marcado só o que está no telão. */
function clearRoute(): void {
  bible.verses = liveVerses.value.length === 1 ? [...liveVerses.value] : [];
}

/** No Mac quem soma é o Command; nos outros, o Ctrl. */
const addKey = Platform.isMac ? "⌘" : "Ctrl";

/**
 * Duas cores: azul = no telão; laranja = marcado, esperando o Enter. Com
 * "Projetar ao clicar" ligado as duas coincidem e só o azul aparece.
 */
function verseStateClass(num: number): Record<string, boolean> {
  const marked = bible.verses.includes(num);
  const live = liveVerses.value.includes(num);
  return {
    "bible-verse--active": marked,
    "bible-verse--live": live,
    "bible-verse--marked": marked && !live,
  };
}

function verseNumClass(num: number): string {
  const state = verseStateClass(num);
  if (state["bible-verse--live"]) return "is-filled";
  if (state["bible-verse--marked"]) return "is-tonal is-marked";
  return "is-tonal";
}

/**
 * O que estava marcado antes do primeiro clique. Um duplo clique chega como
 * dois cliques e só depois o dblclick; sem esta foto, o primeiro clique já
 * teria trocado "5-9, 12" pelo versículo clicado.
 */
let markedBeforeClick: number[] = [];

function onVerseClick(event: MouseEvent, num: number | string): void {
  if (event.detail <= 1) markedBeforeClick = [...bible.verses];
  const n = parseInt(String(num), 10);
  const modifier = event.ctrlKey || event.metaKey || event.shiftKey;
  // Clique simples num versículo do roteiro: com "Projetar ao clicar", pula
  // para ele sem desfazer o roteiro.
  if (!modifier && projectOnClick.value && route.value.includes(n)) {
    if (!liveVerses.value.includes(n)) publishVerse(n);
    return;
  }
  // Shift e Ctrl/⌘ só montam o roteiro: quem projeta é o Enter ou o duplo clique.
  void selVerse(event, num, { publish: projectOnClick.value && !modifier });
}

/**
 * Duplo clique projeta o versículo clicado:
 * - num versículo do roteiro: projeta ele e mantém o roteiro;
 * - com Ctrl/⌘ num versículo de fora: soma ele ao roteiro e projeta ele;
 * - sem tecla, num versículo de fora: ele vira a seleção e é projetado.
 */
function onVerseDblClick(event: MouseEvent, num: number | string): void {
  window.getSelection?.()?.removeAllRanges();
  const n = parseInt(String(num), 10);
  if (typeof verses.value[String(n)] !== "string") return;
  const before = markedBeforeClick.filter((v) => typeof verses.value[String(v)] === "string");
  const ctrl = event.ctrlKey || event.metaKey;
  if (before.length > 1 && before.includes(n)) {
    bible.verses = before;
  } else if (ctrl) {
    bible.verses = [...new Set([...before, n])];
  } else {
    // O primeiro clique já projetou com "Projetar ao clicar" ligado.
    if (projectOnClick.value && liveVerses.value.includes(n)) return;
    bible.verses = [n];
  }
  bible.verses.sort((a, b) => a - b);
  publishVerse(n);
}

/**
 * Enter no Localizar: com números ("16", "5-9", "3, 7, 10-12"), seleciona esses
 * versículos do capítulo e projeta. Texto comum continua só filtrando.
 */
function onLocateEnter(event?: KeyboardEvent): void {
  const term = (verse_filter.value || "").trim();
  if (!parseVerseNumbers(term)) return;
  const found = Object.keys(filteredVerses.value)
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isSafeInteger(n))
    .sort((a, b) => a - b);
  if (!found.length) return;
  // Vira roteiro: projeta o primeiro, e as setas seguem pelos encontrados.
  bible.verses = found;
  publishVerse(found[0]);
  // Sai do campo: assim ← → (e o Enter) passam a andar pelo roteiro no
  // telão, em vez de mover o cursor dentro do texto digitado.
  (event?.target as HTMLElement | null)?.blur?.();
}

async function selVerse(
  event: MouseEvent | null,
  num: number | string,
  { publish = true }: { publish?: boolean } = {}
): Promise<void> {
  if (event) {
    try {
      event.preventDefault();
    } catch {
      /* noop */
    }
  }

  num = parseInt(String(num), 10);
  if (!Number.isSafeInteger(num) || num < 1 || typeof verses.value[String(num)] !== "string")
    return;

  // No Mac o Ctrl+clique é o clique direito: lá quem soma versículos é o Command.
  if (event?.ctrlKey || event?.metaKey) {
    const index = bible.verses.indexOf(num);
    if (index === -1) {
      bible.verses.push(num);
    } else {
      bible.verses.splice(index, 1);
    }
  } else if (event?.shiftKey) {
    const start = Math.min(num, last_verse.value);
    const end = Math.max(num, last_verse.value);
    for (let i = start; i <= end; i++) {
      if (!bible.verses.includes(i)) bible.verses.push(i);
    }
  } else {
    if (bible.verses.length === 1 && bible.verses[0] === num) {
      return;
    }
    bible.verses = [num];
  }

  last_verse.value = num;
  bible.verses.sort((a, b) => a - b);
  if (publish) publishSelection();
}

function publishSelection(list: number[] = bible.verses): void {
  Object.assign(select_bible, bible, { verses: [...list] });
  select_bible.scriptural_reference = scripturalReference(select_bible);
  select_bible.text = getSelectedVerses(select_bible.verses);

  let next_text = "";
  let next_reference = "";

  const num = last_verse.value;
  const max_v = Math.max(0, ...Object.keys(verses.value).map(Number));
  // No roteiro, o "próximo" do retorno é o próximo marcado, não o vizinho.
  const routeNext = list.length === 1 ? route.value[route.value.indexOf(list[0]) + 1] : undefined;
  if (route.value.includes(num) && routeNext) {
    next_text = verses.value[String(routeNext)];
    next_reference = `${bible.book} ${bible.chapter}:${routeNext}`;
  } else if (num < max_v) {
    const next_v = num + 1;
    next_text = verses.value[String(next_v)];
    next_reference = `${bible.book} ${bible.chapter}:${next_v}`;
  } else if ((bible.chapter ?? 0) < (book.value?.chapters ?? 0)) {
    // Tenta pegar do cache se já tivermos carregado o próximo capítulo em algum momento,
    // ou apenas indica o próximo capítulo. Como carregar é async,
    // o ideal seria ter um cache ou carregar antecipadamente.
    next_reference = `${bible.book} ${(bible.chapter ?? 0) + 1}:1`;
  }

  Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
    text: select_bible.text,
    reference: select_bible.scriptural_reference,
    book: select_bible.book,
    book_id: select_bible.id_bible_book,
    chapter: select_bible.chapter,
    verses: [...(select_bible.verses || [])],
    version: select_bible.version,
    version_id: select_bible.id_bible_version,
    next_text,
    next_reference,
    active: true,
  });

  UserData.set(KEYS.MODULES.BIBLE.IS_PLAYING, true);
  ProjectionWindows.openBibleWindow();

  pushHistory(select_bible);
  scrollToElement(document.getElementById(`listVerse_${last_verse.value}`));
}

function pushHistory(data: BibleSelectionData): void {
  if (!data?.scriptural_reference || !data?.text) return;
  const entry: BibleHistoryEntry = {
    id_bible_version: data.id_bible_version,
    id_bible_book: data.id_bible_book,
    version: data.version,
    book: data.book,
    chapter: data.chapter,
    verses: [...(data.verses || [])],
    scriptural_reference: data.scriptural_reference,
    text: data.text,
    opened_at: Date.now(),
  };
  const list = (
    (UserData.get(`modules.${moduleId}.history`, []) || []) as BibleHistoryEntry[]
  ).filter((h) => h.scriptural_reference !== entry.scriptural_reference);
  list.unshift(entry);
  UserData.set(`modules.${moduleId}.history`, list.slice(0, HISTORY_MAX));
}

async function loadHistoryEntry(entry: BibleHistoryEntry): Promise<void> {
  if (!entry) return;
  if (entry.id_bible_version && entry.id_bible_version !== bible.id_bible_version) {
    await selVersion(entry.id_bible_version);
  }
  if (entry.id_bible_book && entry.id_bible_book !== bible.id_bible_book) {
    await selBook(entry.id_bible_book);
  }
  if (entry.chapter && entry.chapter !== bible.chapter) {
    await selChapter(entry.chapter);
  }
  if (entry.verses?.length) {
    bible.verses = [];
    for (const v of entry.verses) {
      selVerse({ ctrlKey: true } as MouseEvent, v);
    }
  }
}

function removeHistoryEntry(): void {
  const idx = history_selected.value;
  if (idx === null || idx === undefined) return;
  const list = [
    ...((UserData.get(`modules.${moduleId}.history`, []) || []) as BibleHistoryEntry[]),
  ];
  list.splice(idx, 1);
  UserData.set(`modules.${moduleId}.history`, list);
  history_selected.value = null;
}

function truncate(text: string | null | undefined, n: number): string {
  if (!text) return "";
  const clean = String(text).replace(/<[^>]+>/g, "");
  return clean.length > n ? clean.slice(0, n).trim() + "…" : clean;
}

async function prevVerse(): Promise<void> {
  if (routeStep(-1)) return;
  if (select_bible?.id_bible_book) await selBook(select_bible.id_bible_book);
  if (select_bible?.chapter) await selChapter(select_bible.chapter);
  if (select_bible?.verses && select_bible.verses.length > 0) {
    const current = Math.min(...select_bible.verses.filter((n) => n > 0));
    const useFiltered =
      filterNavigateOnly.value &&
      verse_filter.value.trim() &&
      filteredVerseNumbers.value.length > 0;

    if (useFiltered) {
      const idx = filteredVerseNumbers.value.indexOf(current);
      if (idx > 0) {
        selVerse(null, filteredVerseNumbers.value[idx - 1]);
      }
      return;
    }

    if (current > 1) {
      selVerse(null, current - 1);
    } else if ((select_bible.chapter ?? 0) > 1) {
      await selChapter((select_bible.chapter ?? 0) - 1);
      const verse = Math.max(0, ...Object.keys(verses.value).map(Number));
      selVerse(null, verse);
    } else {
      const bookIndex = books.value.findIndex((b) => b.id_bible_book == bible.id_bible_book);
      const bk = bookIndex > 0 ? books.value[bookIndex - 1] : books.value[books.value.length - 1];
      await selBook(bk.id_bible_book);
      await selChapter(bk.chapters);
      const verse = Math.max(0, ...Object.keys(verses.value).map(Number));
      selVerse(null, verse);
    }
  }
}

async function nextVerse(): Promise<void> {
  if (routeStep(1)) return;
  if (select_bible?.id_bible_book) await selBook(select_bible.id_bible_book);
  if (select_bible?.chapter) await selChapter(select_bible.chapter);
  if (select_bible?.verses && select_bible.verses.length > 0) {
    const current = Math.max(...select_bible.verses);
    const useFiltered =
      filterNavigateOnly.value &&
      verse_filter.value.trim() &&
      filteredVerseNumbers.value.length > 0;

    if (useFiltered) {
      const idx = filteredVerseNumbers.value.indexOf(current);
      if (idx >= 0 && idx < filteredVerseNumbers.value.length - 1) {
        selVerse(null, filteredVerseNumbers.value[idx + 1]);
      }
      return;
    }

    const max_verse = Math.max(0, ...Object.keys(verses.value).map(Number));
    const max_chapter = book.value?.chapters ?? 0;
    if (current < max_verse) {
      selVerse(null, current + 1);
    } else if ((select_bible.chapter ?? 0) < max_chapter) {
      await selChapter((select_bible.chapter ?? 0) + 1);
      selVerse(null, 1);
    } else {
      const bookIndex = books.value.findIndex((b) => b.id_bible_book == bible.id_bible_book);
      const bk = bookIndex < books.value.length - 1 ? books.value[bookIndex + 1] : books.value[0];
      await selBook(bk.id_bible_book);
      await selChapter(1);
      selVerse(null, 1);
    }
  }
}

const chaptersList = computed(() => {
  if (!chapters.value) return [];
  return Array.from({ length: chapters.value }, (_, i) => ({ id: i + 1, value: i + 1 }));
});

const versesList = computed(() => {
  if (!verses.value) return [];
  return Object.keys(verses.value).map((v) => ({ id: +v, value: +v }));
});

function parseVerseNumbers(term: string): Set<number> | null {
  if (!/^[\d,\-\s]+$/.test(term)) return null;
  const nums = new Set<number>();
  for (const part of term.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = parseInt(rangeMatch[1], 10);
      const b = parseInt(rangeMatch[2], 10);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) nums.add(i);
    } else {
      const n = parseInt(trimmed, 10);
      if (!isNaN(n)) nums.add(n);
    }
  }
  return nums.size > 0 ? nums : null;
}

const filteredVerses = computed(() => {
  if (!verses.value) return {} as Record<string, string>;
  const term = (verse_filter.value || "").trim().toLowerCase();
  if (!term) return verses.value;

  const verseNums = parseVerseNumbers(term);
  if (verseNums) {
    const out: Record<string, string> = {};
    for (const [num, text] of Object.entries(verses.value)) {
      if (verseNums.has(parseInt(num, 10))) out[num] = text;
    }
    return out;
  }

  const match = (text: string): boolean =>
    String(text || "")
      .replace(/<[^>]+>/g, "")
      .toLowerCase()
      .includes(term);
  const out: Record<string, string> = {};
  for (const [num, text] of Object.entries(verses.value)) {
    if (term === String(num) || match(text)) out[num] = text;
  }
  return out;
});

const filteredVerseNumbers = computed(() => {
  return Object.keys(filteredVerses.value)
    .map(Number)
    .sort((a, b) => a - b);
});

function numbersInterval(numbers: number[]): string {
  if (!numbers || numbers.length === 0) return "";
  numbers.sort((a, b) => a - b);
  const result: string[] = [];
  let start = numbers[0];
  let end = numbers[0];
  for (let i = 1; i < numbers.length; i++) {
    if (numbers[i] === end + 1) {
      end = numbers[i];
    } else {
      result.push(start === end ? `${start}` : `${start}-${end}`);
      start = numbers[i];
      end = numbers[i];
    }
  }
  result.push(start === end ? `${start}` : `${start}-${end}`);
  return result.join(", ");
}

function scripturalReference(data: BibleSelection): string {
  const verses_interval = numbersInterval(data.verses);
  if (!data.book || !data.version) return "";
  return (
    data.book +
    " " +
    data.chapter +
    (verses_interval ? `:${verses_interval}` : "") +
    (data.version ? ` (${data.version})` : "")
  ).trim();
}

function getSelectedVerses(keys: number[]): string {
  keys.sort((a, b) => a - b);
  let result = "";
  let previousKey: number | null = null;
  keys.forEach((key) => {
    if (previousKey !== null && key - previousKey > 1) {
      result += " [...] ";
    } else if (result) {
      result += " ";
    }
    result += verses.value[String(key)];
    previousKey = key;
  });
  return result;
}

function clearText(): void {
  UserData.set(KEYS.MODULES.BIBLE.IS_PLAYING, false);
  bible.verses = [];
  Object.assign(select_bible, {
    id_bible_version: null,
    id_bible_book: null,
    version: null,
    book: null,
    chapter: null,
    verses: [],
    scriptural_reference: null,
    text: null,
  });
  Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
    text: "",
    reference: "",
    active: true,
  });
}

function clean(): void {
  clearText();
  ProjectionWindows.closeProjectionWindows();
}

function close(): void {
  clean();
}

async function toggleProjection(): Promise<void> {
  const isActive = UserData.get<boolean>(KEYS.MODULES.BIBLE.IS_PLAYING, false);
  if (isActive) {
    await stopProjection();
  } else {
    await startProjection();
  }
}

async function startProjection(): Promise<void> {
  UserData.set(KEYS.MODULES.BIBLE.IS_PLAYING, true);
  await ProjectionWindows.openBibleWindow();
}

async function stopProjection(): Promise<void> {
  UserData.set(KEYS.MODULES.BIBLE.IS_PLAYING, false);
  Broadcast.send(BROADCAST_TYPE.BIBLE_VERSE_INTENT, {
    text: "",
    reference: "",
    active: true,
  });
  await ProjectionWindows.closeBibleWindows();
}

// Ações da ribbon contextual "Configurar Bíblia" → executa localmente.
useBroadcastListener(BROADCAST_TYPE.BIBLE_RIBBON_ACTION, (payload: any) => {
  switch (payload?.action) {
    case "clear":
      clearText();
      break;
    case "prev_verse":
      prevVerse();
      break;
    case "next_verse":
      nextVerse();
      break;
    case "toggle_format":
      show_format.value = !show_format.value;
      break;
    case "project":
      toggleProjection();
      break;
    case "stop":
      stopProjection();
      break;
    case "settings":
      window.dispatchEvent(new CustomEvent("louvorja:open-options", { detail: { tab: "bible" } }));
      break;
  }
});

// Sincroniza o estado interno se um versículo for emitido por outro componente (ex: Spotlight, Bible Search).
let bibleSelectionGeneration = 0;
useBroadcastListener(BROADCAST_TYPE.BIBLE_VERSE, async (payload: any) => {
  const generation = ++bibleSelectionGeneration;
  if (!payload || !payload.text) return;

  // Navegar até o livro/capítulo/versículo quando vindo de fora (bible_search, spotlight)
  if (payload.book_id && payload.chapter) {
    const changedVersion = payload.version_id && payload.version_id !== bible.id_bible_version;
    const changedBook = payload.book_id !== bible.id_bible_book;
    const changedChap = payload.chapter !== bible.chapter;

    if (changedVersion) await selVersion(payload.version_id);
    if (generation !== bibleSelectionGeneration) return;
    if (changedBook) await selBook(payload.book_id);
    if (generation !== bibleSelectionGeneration) return;
    if (changedChap || changedBook) await selChapter(payload.chapter);
    if (generation !== bibleSelectionGeneration) return;

    if (payload.verses?.length) {
      // A volta do próprio roteiro (um marcado no telão) não desfaz a marcação.
      const insideRoute =
        !changedVersion &&
        !changedBook &&
        !changedChap &&
        route.value.length > 1 &&
        payload.verses.every((v: number) => route.value.includes(v));
      if (!insideRoute) bible.verses = [...payload.verses];
      last_verse.value = payload.verses[payload.verses.length - 1];
      bible.verses.sort((a, b) => a - b);
      Object.assign(select_bible, bible, { verses: [...payload.verses].sort((a, b) => a - b) });
      select_bible.scriptural_reference = scripturalReference(select_bible);
      select_bible.text = getSelectedVerses(select_bible.verses);
      nextTick(() => scrollToElement(document.getElementById(`listVerse_${last_verse.value}`)));
    }
    return;
  }

  // Sync projeção (quando o versículo já está na mesma navegação, ex: selVerse local)
  if (
    payload.text !== select_bible.text ||
    payload.reference !== select_bible.scriptural_reference
  ) {
    Object.assign(select_bible, {
      text: payload.text,
      scriptural_reference: payload.reference,
      verses: payload.verses || [],
      chapter: payload.chapter || select_bible.chapter,
      id_bible_book: payload.book_id || select_bible.id_bible_book,
    });
  }
});
</script>

<style scoped>
.bible-header {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}

.bible-bundle-status {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px 12px 0;
  padding: 8px 10px;
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-sm);
  color: var(--lj-text-muted);
  font-size: 12px;
}

.bible-bundle-status__head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.bible-header__history {
  flex-shrink: 0;
}

.bible-compact-fields {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-4);
}

.bible-verses-trigger {
  display: flex;
  align-items: center;
  gap: var(--lj-ui-gap-md);
  width: 100%;
  height: var(--lj-ui-h-md);
  padding-inline: var(--lj-ui-px-md);
  background: var(--lj-surface-bg);
  border: var(--lj-ui-border);
  border-radius: var(--lj-ui-radius);
  color: var(--lj-text);
  font: inherit;
  font-size: var(--lj-ui-font-md);
  cursor: pointer;
  outline: none;
}

.bible-verses-trigger:hover,
.bible-verses-trigger[data-state="open"] {
  border-color: var(--lj-ui-accent);
}

.bible-verses-trigger:focus-visible {
  border-color: var(--lj-ui-accent);
  box-shadow: var(--lj-ui-focus);
}

.bible-verses-trigger__ic {
  color: var(--lj-text-subtle);
}

.bible-verses-trigger__text {
  flex: 1;
  min-width: 0;
  text-align: left;
}

@media (max-width: 750px) {
  .bible-verses-trigger {
    height: var(--lj-ui-h-touch);
  }
}

.bible-verses-options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--lj-space-3) var(--lj-space-5);
  max-height: 260px;
  overflow-y: auto;
}

/* Cartão de livro/capítulo. A cor vem do banco, por variável no style inline:
   `is-tonal` a usa esmaecida no fundo e cheia no texto; `is-filled` inverte. */
.bible-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin: var(--lj-space-2);
  border: 1px solid transparent;
  border-radius: var(--lj-radius-sm);
  font-family: inherit;
  cursor: pointer;
  overflow: hidden;
  transition: box-shadow var(--lj-transition-fast);
}

.bible-card:hover {
  box-shadow: var(--lj-shadow-1);
}

.bible-card.is-tonal {
  background: color-mix(in srgb, var(--bible-card-color) 12%, transparent);
  color: var(--bible-card-color);
}

.bible-card.is-filled {
  background: var(--bible-card-color);
  color: var(--bible-card-fg);
}

.bible-card--book {
  width: 100px;
  height: 80px;
  padding: 0;
}

.bible-card__abbr {
  flex: 1;
  display: flex;
  align-items: center;
  font-size: 2.125rem;
  font-weight: 400;
  line-height: 2.5rem;
}

.bible-card__name {
  flex-grow: 0;
  width: 100%;
  padding-inline: 4px;
  font-size: var(--lj-text-sm);
  line-height: 1.4;
  text-align: center;
}

.bible-card--chapter {
  width: 40px;
  height: 40px;
  padding: 0;
}

.bible-card__num {
  font-size: 16px;
  font-weight: 400;
}

.bible-skeleton-card {
  margin: var(--lj-space-2);
}

.bible-verse-skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-3);
  padding: var(--lj-space-5) var(--lj-space-4);
}

.bible-layout {
  position: relative;
  display: flex;
  flex-direction: row;
  height: 100%;
  width: 100%;
  min-height: 0;
  gap: 1px;
  background: var(--lj-surface-border);
}

.bible-layout--compact {
  flex-direction: column;
}

.bible-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--lj-surface-bg);
  overflow: hidden;
}

.bible-col--books {
  flex: 1.4 1 0;
}

.bible-col--chapters {
  flex: 0.6 1 0;
}

.bible-col--verses {
  flex: 1.5 1 0;
}

.bible-col--history {
  flex: 0 0 260px;
  width: 260px;
}

.bible-col__search {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-2);
  padding: 8px 8px 6px;
  border-bottom: 1px solid var(--lj-surface-border);
}

/* O LjInput é inline-flex e encolhe para o conteúdo: aqui ele ocupa a coluna. */
.bible-col__search :deep(.lj-input) {
  width: 100%;
}

.bible-col__grid {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-content: flex-start;
  justify-content: center;
  padding: 4px;
  min-height: 0;
}

.bible-col__verses-list {
  flex: 1;
  overflow: auto;
  padding: 0 8px;
  min-height: 0;
}

/* Versículo no telão: azul. Marcado esperando o Enter: laranja. */
.bible-verse.bible-verse--live {
  background: #1d4f91;
  box-shadow: inset 4px 0 0 #6fb1ff;
}

.bible-verse.bible-verse--live:hover {
  background: #22599f;
}

.bible-verse.bible-verse--marked {
  background: #6b3d0c;
  box-shadow: inset 4px 0 0 #f39c12;
}

.bible-verse.bible-verse--marked:hover {
  background: #7d470e;
}

/* Na grade, o número que está no telão usa o mesmo azul da lista. */
.bible-card.bible-grade__num--verse.is-filled {
  background: #1d4f91;
  color: #fff;
}

.bible-grade__num.is-marked {
  outline: 2px solid #f39c12;
  outline-offset: -2px;
}

.bible-selbar {
  flex-shrink: 0;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: center;
  gap: var(--lj-space-2) var(--lj-space-4);
  min-height: 36px;
  padding: var(--lj-space-2) var(--lj-space-4);
  border-top: 1px solid var(--lj-surface-border);
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-xs);
  overflow: hidden;
}

.bible-selbar--pending {
  justify-content: space-between;
  color: var(--lj-text);
  background: rgba(230, 126, 34, 0.14);
}

.bible-selbar__ref {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-2);
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
}

.bible-selbar__ref-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.bible-selbar__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f39c12;
  flex-shrink: 0;
}

.bible-selbar__keys {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-2);
  white-space: nowrap;
}

.bible-col__preview {
  flex-shrink: 0;
  border-top: 1px solid var(--lj-surface-border);
  padding: 4px;
  background: rgba(0, 0, 0, 0.05);
}

.bible-verses-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 2px 12px;
}

.bible-verse {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--lj-radius-md);
  background: rgba(0, 0, 0, 0.78);
  color: #f1f1f1;
  cursor: pointer;
  transition: background var(--lj-transition-normal);
  user-select: none;
}

.bible-verse:hover {
  background: rgba(0, 0, 0, 0.92);
}

.bible-verse__num {
  font-size: 28px;
  font-weight: 700;
  line-height: 1;
  min-width: 28px;
  text-align: right;
  flex-shrink: 0;
  font-family: Georgia, "Times New Roman", serif;
  margin-top: 2px;
}

.bible-verse__text {
  flex: 1;
  font-size: 13px;
  line-height: 1.45;
  word-break: break-word;
}

.bible-history-pane__title {
  padding: 10px 14px;
  font-weight: 600;
  font-size: 13px;
  border-bottom: 1px solid var(--lj-surface-border);
  flex-shrink: 0;
}

.bible-history-pane__list {
  flex: 1;
  overflow: auto;
  background: rgba(0, 0, 0, 0.85);
  padding: 4px;
  min-height: 0;
}

.bible-history-pane__empty {
  padding: 16px;
  text-align: center;
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
}

.bible-history-item {
  padding: 8px 10px;
  margin: 2px 0;
  border-radius: var(--lj-radius-sm);
  cursor: pointer;
  color: rgba(255, 255, 255, 0.85);
  transition: background var(--lj-transition-normal);
}

.bible-history-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.bible-history-item__ref {
  font-weight: 600;
  font-size: 12px;
  margin-bottom: 2px;
}

.bible-history-item__text {
  font-size: 11px;
  line-height: 1.3;
  opacity: 0.78;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.bible-history-pane__footer {
  padding: 8px;
  border-top: 1px solid var(--lj-surface-border);
  flex-shrink: 0;
}

/* ------------------------------------------------------------------ */
/* Layout em grade                                                     */
/* ------------------------------------------------------------------ */
.bible-grade {
  flex: 1 1 0;
  container: grade / inline-size;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  gap: 1px;
  background: var(--lj-surface-border);
}

/*
 * Antigo Testamento (39) e Novo (27) lado a lado, na mesma altura de 7 linhas:
 * 6 colunas para o AT e 4 para o NT. Cada botão é um container, e as letras
 * crescem com ele (cqh/cqw); em botão baixo, só a abreviação aparece. Em coluna
 * estreita, um testamento vai embaixo do outro.
 */
.bible-grade__books {
  flex: 0 0 55%;
  display: flex;
  gap: 1px;
  min-height: 0;
  background: var(--lj-surface-border);
}
.bible-grade__testament {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--lj-surface-bg);
}
.bible-grade__testament--ot {
  flex: 6 1 0;
}
.bible-grade__testament--nt {
  flex: 4 1 0;
}
.bible-grade__testament-books {
  flex: 1;
  display: grid;
  grid-template-rows: repeat(7, minmax(0, 1fr));
  gap: 4px;
  padding: 6px;
  min-height: 0;
}
.bible-grade__testament--ot .bible-grade__testament-books {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
.bible-grade__testament--nt .bible-grade__testament-books {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
@container grade (max-width: 560px) {
  .bible-grade__books {
    flex-direction: column;
  }
  .bible-grade__testament--ot {
    flex: 7 1 0;
  }
  .bible-grade__testament--nt {
    flex: 5 1 0;
  }
  .bible-grade__testament-books {
    grid-template-columns: repeat(6, minmax(0, 1fr)) !important;
  }
  .bible-grade__testament--nt .bible-grade__testament-books {
    grid-template-rows: repeat(5, minmax(0, 1fr));
  }
}
.bible-grade__book {
  container-type: size;
  margin: 0;
  padding: 0 2px;
  min-width: 0;
  min-height: 0;
}
.bible-grade__abbr {
  font-size: clamp(12px, min(42cqh, 34cqw), 34px);
  line-height: 1.1;
}
.bible-grade__name {
  width: 100%;
  font-size: clamp(10px, min(18cqh, 13cqw), 14px);
  line-height: 1.2;
  text-align: center;
}
@container (max-height: 40px) {
  .bible-grade__name {
    display: none;
  }
}

.bible-grade__lower {
  flex: 1 1 0;
  display: flex;
  min-height: 0;
  gap: 1px;
}
.bible-grade__pane {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--lj-surface-bg);
}
/* Fundo levemente diferente: capítulos e versículos não se confundem. */
.bible-grade__pane--chapters {
  background: color-mix(in srgb, var(--lj-text) 4%, var(--lj-surface-bg));
}
.bible-grade__label {
  flex-shrink: 0;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--lj-text-subtle);
  border-bottom: 1px solid var(--lj-surface-border);
}
.bible-grade__nums {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
  grid-auto-rows: 36px;
  gap: 3px;
  align-content: start;
  overflow-y: auto;
  padding: 4px;
  min-height: 0;
}
.bible-grade__num {
  margin: 0;
  padding: 0;
  font-size: 15px;
}
/* Versículo em tom neutro; o marcado segue na cor cheia do livro. */
.bible-grade__num--verse.is-tonal {
  background: color-mix(in srgb, var(--lj-text) 7%, transparent);
  color: var(--lj-text);
}

/* Texto e prévia numa coluna à direita, de largura limitada. */
.bible-layout--grid .bible-col--verses {
  flex: 0 0 clamp(300px, 30%, 560px);
}
/* O histórico vira painel por cima do texto, para não apertar a grade. */
.bible-layout--grid .bible-col--history {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 5;
  box-shadow: var(--lj-shadow-2);
}
</style>
