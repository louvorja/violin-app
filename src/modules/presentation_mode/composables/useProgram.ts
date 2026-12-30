import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { isWorshipBlock } from "@/types/WorshipBlock";
import type { ModelDoc } from "@/types/WorshipDoc";
import { computed, ref, watch } from "vue";
import $userdata from "@/helpers/UserData";
import $alert from "@/helpers/Alert";
import { KEYS } from "@/constants/UserDataKeys";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import Telemetry from "@/helpers/Telemetry";


import { DEFAULT_COLOR } from "@/modules/liturgy/item";
import { flattenItems, minutesOfDate } from "../program/time";
import { entriesFromModel } from "../program/models";
import {
  checkRemote,
  flushProgram,
  hasPendingConflict,
  loadProgram,
  saveProgram,
  setActiveDate,
} from "./programStore";
import { useChurchFolder } from "./useChurchFolder";

/** O `$alert` traduz na hora de pintar: recebe a chave, não o texto. */
const alertKey = (key: string) => `modules.${ModuleEnum.PRESENTATION_MODE}.${key}`;

/**
 * Há edição deste computador esperando e outro computador salvou por cima.
 * Trocar de data (ou de pasta) recarregaria o documento e a edição morreria
 * só no DocStore: o operador resolve o conflito primeiro.
 */
function _blockedByConflict(): boolean {
  if (!hasPendingConflict()) return false;
  $alert.info({ text: alertKey("program.conflict_date") });
  return true;
}

/**
 * Programa do culto: um documento por data, e o estado da execução ao vivo ao
 * lado dele. Onde o documento mora (DocStore ou pasta da igreja) é o
 * `programStore`.
 *
 * `entries` mistura blocos (objetos com seus itens) e itens soltos, na ordem
 * visual. O estado ao vivo (item no ar, concluídos, seleção) é da sessão.
 * Um `ProgramDoc` salvo grava a cada mudança; rascunho sem id e liturgia
 * carregada no Modo apresentação só são gravados pelo "Salvar programa".
 */

export function newId(): string {
  return crypto.randomUUID();
}

export function todayIso(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Rascunho sem documento salvo: `id` vazio até o primeiro "Salvar programa". */
function emptyProgram(date: string): Program {
  const now = new Date().toISOString();
  return {
    id: "",
    kind: "program",
    name: "",
    color: DEFAULT_COLOR,
    binding: null,
    date,
    plannedStart: "09:00",
    entries: [],
    createdAt: now,
    updatedAt: now,
  };
}

const _date = ref(todayIso());
const _program = ref<Program>(emptyProgram(_date.value));
const _loaded = ref(false);
/** Alterações de rascunho ou de liturgia carregada ainda não gravadas por "Salvar". */
const _dirty = ref(false);

const _selectedItemId = ref<string | null>(null);
const _liveItemId = ref<string | null>(null);
const _liveStartedAt = ref<number | null>(null);
const _doneIds = ref<ReadonlySet<string>>(new Set());
const _openItems = ref<Record<string, boolean>>({});
/** Blocos recolhidos na lista (estado da sessão do app). */
const _collapsedBlocks = ref<Record<string, boolean>>({});
const _preparedItemId = ref<string | null>(null);

const _outputLocked = computed(
  () => $userdata.get<boolean>(KEYS.MODULES.PRESENTATION_MODE.OUTPUT_LOCKED, false) === true
);

let _loadSeq = 0;

/** Pedir confirmação antes de descartar alterações ainda não salvas. */
function _confirmDiscardChanges(): Promise<boolean> {
  if (!_dirty.value) return Promise.resolve(true);
  return new Promise((resolve) => {
    $alert.yesno(
      {
        title: alertKey("alerts.discard_title"),
        text: alertKey("alerts.discard_text"),
        destructive: true,
      },
      (resp?: string) => resolve(resp === "yes")
    );
  });
}

/** O item que entra no ar não fica escondido: o bloco dele reabre. */
function _expandBlockOf(itemId: string): void {
  const block = _program.value.entries.find(
    (entry): entry is LiturgyBlock =>
      isWorshipBlock<LiturgyItem>(entry) && entry.items.some((i) => i.id === itemId)
  );
  if (block && _collapsedBlocks.value[block.id]) {
    _collapsedBlocks.value = { ..._collapsedBlocks.value, [block.id]: false };
  }
}

function _resetRuntime(): void {
  _selectedItemId.value = null;
  _liveItemId.value = null;
  _liveStartedAt.value = null;
  _doneIds.value = new Set();
  _openItems.value = {};
  _collapsedBlocks.value = {};
  _preparedItemId.value = null;
}

async function _load(date: string): Promise<void> {
  const seq = ++_loadSeq;
  try {
    const stored = await loadProgram(date);
    if (seq !== _loadSeq) return;
    _program.value = stored ?? emptyProgram(date);
  } catch (e) {
    if (seq !== _loadSeq) return;
    Telemetry.captureException(e, { source: "presentation_program_load" });
    _program.value = emptyProgram(date);
  }
  _dirty.value = false;
  _loaded.value = true;
}

/**
 * Toda mudança no documento passa por aqui: carimba e grava.
 * Rascunho (sem id) e liturgia carregada no Modo apresentação não são
 * gravados automaticamente: o programa salvo grava a cada edição; a liturgia
 * só é sobrescrita no "Salvar programa".
 */
function _commit(next: Omit<Program, "updatedAt">): void {
  const program: Program = { ...next, updatedAt: new Date().toISOString() };
  _program.value = program;
  if (program.id && program.kind === "program") {
    _dirty.value = false;
    saveProgram(program);
  } else {
    _dirty.value = true;
  }
}

/** Outro computador salvou: o documento muda, a execução ao vivo continua. */
function _replace(program: Program): void {
  _dirty.value = false;
  _program.value = program;
  const ids = new Set(flattenItems(program).map((i) => i.id));
  if (_selectedItemId.value && !ids.has(_selectedItemId.value)) _selectedItemId.value = null;
  if (_preparedItemId.value && !ids.has(_preparedItemId.value)) _preparedItemId.value = null;
}

let _watchingFolder = false;
function _watchFolder(): void {
  if (_watchingFolder) return;
  _watchingFolder = true;
  watch(
    () => useChurchFolder().root.value,
    () => {
      if (!_loaded.value) return;
      if (_program.value.kind === "liturgy") return;
      // Rascunho com itens ainda não salvos não pode ser trocado pelo programa
      // que porventura exista na pasta recém-configurada.
      if (!_program.value.id && _program.value.entries.length) return;
      if (_blockedByConflict()) return;
      void _load(_date.value);
    }
  );
}

function _mapEntries(fn: (_entries: LiturgyEntry[]) => LiturgyEntry[]): void {
  _commit({ ..._program.value, entries: fn(_program.value.entries) });
}

interface ItemLocation {
  entryIndex: number;
  blockId: string | null;
  itemIndex: number;
  blockIndex: number;
}

function _locate(itemId: string): ItemLocation | null {
  const entries = _program.value.entries;
  for (let e = 0; e < entries.length; e++) {
    const entry = entries[e];
    if (isWorshipBlock<LiturgyItem>(entry)) {
      const i = entry.items.findIndex((item) => item.id === itemId);
      if (i >= 0) return { entryIndex: e, blockId: entry.id, itemIndex: i, blockIndex: e };
    } else if (entry.id === itemId) {
      return { entryIndex: e, blockId: null, itemIndex: -1, blockIndex: -1 };
    }
  }
  return null;
}

const items = computed(() => flattenItems(_program.value));

const selectedItem = computed(
  () => items.value.find((i) => i.id === _selectedItemId.value) ?? null
);

const nextItemId = computed(() => {
  if (!_liveItemId.value) return null;
  const list = items.value;
  const i = list.findIndex((item) => item.id === _liveItemId.value);
  return i >= 0 ? (list[i + 1]?.id ?? null) : null;
});

const upNextItem = computed<LiturgyItem | null>(() => {
  const list = items.value;
  if (_preparedItemId.value) return list.find((i) => i.id === _preparedItemId.value) ?? null;
  if (_liveItemId.value) {
    const i = list.findIndex((item) => item.id === _liveItemId.value);
    if (i >= 0) return list[i + 1] ?? null;
  }
  return list.find((item) => !_doneIds.value.has(item.id)) ?? null;
});

const previousItem = computed<LiturgyItem | null>(() => {
  const list = items.value;
  const anchor = _liveItemId.value ?? upNextItem.value?.id ?? null;
  const i = anchor ? list.findIndex((item) => item.id === anchor) : -1;
  return i > 0 ? list[i - 1] : null;
});

const skippedIds = computed<ReadonlySet<string>>(() => {
  const list = items.value;
  const at = _liveItemId.value ? list.findIndex((i) => i.id === _liveItemId.value) : -1;
  const skipped = new Set<string>();
  for (let i = 0; i < at; i++) if (!_doneIds.value.has(list[i].id)) skipped.add(list[i].id);
  return skipped;
});

function _replaceItem(
  entries: LiturgyEntry[],
  loc: ItemLocation,
  updated: LiturgyItem
): LiturgyEntry[] {
  return entries.map((entry, index) => {
    if (index !== loc.entryIndex) return entry;
    if (loc.blockId && isWorshipBlock<LiturgyItem>(entry)) {
      return {
        ...entry,
        items: entry.items.map((item, i) => (i === loc.itemIndex ? updated : item)),
      };
    }
    return updated;
  });
}

function _removeItemFromEntries(entries: LiturgyEntry[], itemId: string): LiturgyEntry[] {
  return entries
    .filter((entry) => !(!isWorshipBlock(entry) && entry.id === itemId))
    .map((entry) =>
      isWorshipBlock<LiturgyItem>(entry) && entry.items.some((i) => i.id === itemId)
        ? { ...entry, items: entry.items.filter((i) => i.id !== itemId) }
        : entry
    );
}

function _appendToBlock(
  entries: LiturgyEntry[],
  blockId: string,
  item: LiturgyItem
): LiturgyEntry[] {
  return entries.map((entry) =>
    isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId
      ? { ...entry, items: [...entry.items, item] }
      : entry
  );
}

export function useProgram() {
  _watchFolder();
  return {
    date: _date,
    program: _program,
    loaded: _loaded,
    dirty: _dirty,
    items,
    selectedItemId: _selectedItemId,
    selectedItem,
    liveItemId: _liveItemId,
    liveStartedAt: _liveStartedAt,
    doneIds: _doneIds,
    skippedIds,
    openItems: _openItems,
    collapsedBlocks: _collapsedBlocks,
    nextItemId,
    preparedItemId: _preparedItemId,
    upNextItem,
    previousItem,
    outputLocked: _outputLocked,

    setOutputLocked(locked: boolean): void {
      $userdata.set(KEYS.MODULES.PRESENTATION_MODE.OUTPUT_LOCKED, locked);
    },

    prepare(itemId: string | null): void {
      _preparedItemId.value = itemId;
      if (itemId) _selectedItemId.value = itemId;
    },

    async ensureLoaded(): Promise<void> {
      if (!_loaded.value) await _load(_date.value);
    },

    async syncFromChurch(): Promise<boolean> {
      if (_program.value.kind !== "program" || !_program.value.id) return false;
      const remote = await checkRemote();
      if (!remote || remote.date !== _date.value) return false;
      _replace(remote);
      return true;
    },

    replaceProgram(program: Program): void {
      if (program.date === _date.value) _replace(program);
    },

    /** Sobe um documento escolhido no seletor (liturgia ou programa) como atual. */
    adoptDocument(program: Program, opts: { resetRuntime?: boolean; dirty?: boolean } = {}): void {
      if (opts.resetRuntime !== false) _resetRuntime();
      setActiveDate(program.date);
      _date.value = program.date;
      _program.value = program;
      _dirty.value = opts.dirty ?? false;
      _loaded.value = true;
    },

    confirmDiscardChanges(): Promise<boolean> {
      return _confirmDiscardChanges();
    },

    markClean(): void {
      _dirty.value = false;
    },

    applyModel(model: ModelDoc): void {
      _resetRuntime();
      _commit({
        ..._program.value,
        plannedStart: model.plannedStart,
        entries: entriesFromModel(model, newId),
      });
    },

    async setDate(date: string, force = false, skipDirtyCheck = false): Promise<boolean> {
      if (date === _date.value && _loaded.value && !force) return true;
      if (_blockedByConflict()) return false;
      if (!skipDirtyCheck && !(await _confirmDiscardChanges())) return false;
      _date.value = date;
      _resetRuntime();
      await _load(date);
      return true;
    },

    /** Limpa o programa atual e começa um rascunho em branco na mesma data. */
    async newProgram(): Promise<boolean> {
      if (_blockedByConflict()) return false;
      if (!(await _confirmDiscardChanges())) return false;
      await flushProgram();
      _resetRuntime();
      _program.value = emptyProgram(_date.value);
      _dirty.value = false;
      _loaded.value = true;
      return true;
    },

    setPlannedStart(plannedStart: string): void {
      _commit({ ..._program.value, plannedStart });
    },

    /** Troca todas as entradas (blocos e itens soltos) — importação e arrastar. */
    setEntries(entries: LiturgyEntry[]): void {
      _mapEntries(() => entries);
    },

    addBlock(
      label: string,
      fields: Partial<Omit<LiturgyBlock, "kind" | "id" | "items" | "label">> = {}
    ): LiturgyBlock {
      const block: LiturgyBlock = {
        kind: "block",
        id: newId(),
        label,
        items: [],
        ...fields,
      };
      const selected = _selectedItemId.value ? _locate(_selectedItemId.value) : null;
      _mapEntries((entries) => {
        const next = [...entries];
        const at = selected?.entryIndex ?? -1;
        next.splice(at >= 0 ? at + 1 : next.length, 0, block);
        return next;
      });
      return block;
    },

    updateBlock(
      blockId: string,
      patch: Partial<Omit<LiturgyBlock, "kind" | "id" | "items">>
    ): void {
      _mapEntries((entries) =>
        entries.map((entry) =>
          isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId
            ? { ...entry, ...patch }
            : entry
        )
      );
    },

    /** Remove o bloco; os itens dele voltam a ser itens soltos no mesmo ponto. */
    removeBlock(blockId: string): void {
      const block = _program.value.entries.find(
        (entry): entry is LiturgyBlock => isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId
      );
      _mapEntries((entries) => {
        const next: LiturgyEntry[] = [];
        for (const entry of entries) {
          if (isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId) next.push(...entry.items);
          else next.push(entry);
        }
        return next;
      });
    },

    /** Novo item; `blockId` vazio/null coloca o item solto no array. */
    addItem(item: LiturgyItem, blockId?: string | null): void {
      const at = _selectedItemId.value ? _locate(_selectedItemId.value) : null;
      _mapEntries((entries) => {
        if (!blockId) {
          const next = [...entries];
          if (at && at.blockId === null) next.splice(at.entryIndex + 1, 0, item);
          else next.push(item);
          return next;
        }
        const blockIndex = entries.findIndex(
          (entry) => isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId
        );
        if (blockIndex < 0) return [...entries, item];
        return entries.map((entry, index) => {
          if (index !== blockIndex || !isWorshipBlock<LiturgyItem>(entry)) return entry;
          const nextItems = [...entry.items];
          const pos =
            at && at.blockId === blockId && at.blockIndex === index
              ? at.itemIndex + 1
              : nextItems.length;
          nextItems.splice(pos, 0, item);
          return { ...entry, items: nextItems };
        });
      });
      _selectedItemId.value = item.id;
    },

    /** Atualiza o item; `blockId` (string, `null`, ou omitido = não mover). */
    updateItem(
      itemId: string,
      patch: Partial<Omit<LiturgyItem, "id">>,
      blockId?: string | null
    ): void {
      const at = _locate(itemId);
      if (!at) return;
      const currentList = items.value;
      const original = currentList.find((i) => i.id === itemId);
      if (!original) return;
      const updated: LiturgyItem = { ...original, ...patch };
      if (blockId === undefined || (blockId ?? null) === at.blockId) {
        _mapEntries((entries) => _replaceItem(entries, at, updated));
        return;
      }
      _mapEntries((entries) => {
        const removed = _removeItemFromEntries(entries, itemId);
        const hasBlock =
          !!blockId &&
          removed.some((entry) => isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId);
        return hasBlock
          ? _appendToBlock(removed, blockId as string, updated)
          : [...removed, updated];
      });
    },

    duplicateItem(itemId: string): LiturgyItem | null {
      const at = _locate(itemId);
      if (!at) return null;
      const original = items.value.find((item) => item.id === itemId);
      if (!original) return null;
      const copy: LiturgyItem = {
        ...(JSON.parse(JSON.stringify(original)) as LiturgyItem),
        id: newId(),
      };
      copy.children = copy.children?.map((c) => ({ ...c, id: newId() }));
      _mapEntries((entries) => {
        if (at.blockId) {
          return entries.map((entry, index) => {
            if (index !== at.entryIndex || !isWorshipBlock<LiturgyItem>(entry)) return entry;
            const next = [...entry.items];
            next.splice(at.itemIndex + 1, 0, copy);
            return { ...entry, items: next };
          });
        }
        const next = [...entries];
        next.splice(at.entryIndex + 1, 0, copy);
        return next;
      });
      _selectedItemId.value = copy.id;
      return copy;
    },

    removeItem(itemId: string): void {
      if (_selectedItemId.value === itemId) _selectedItemId.value = null;
      if (_preparedItemId.value === itemId) _preparedItemId.value = null;
      if (_liveItemId.value === itemId) {
        _liveItemId.value = null;
        _liveStartedAt.value = null;
      }
      _mapEntries((entries) => _removeItemFromEntries(entries, itemId));
    },

    blockOf(itemId: string): LiturgyBlock | null {
      const at = _locate(itemId);
      if (!at?.blockId) return null;
      const entry = _program.value.entries[at.entryIndex];
      return entry && isWorshipBlock<LiturgyItem>(entry) ? entry : null;
    },

    select(itemId: string | null): void {
      _selectedItemId.value = itemId;
    },

    toggleBlock(blockId: string, collapsed?: boolean): void {
      _collapsedBlocks.value = {
        ..._collapsedBlocks.value,
        [blockId]: collapsed ?? !_collapsedBlocks.value[blockId],
      };
    },

    toggleOpen(itemId: string, open?: boolean): void {
      _openItems.value = { ..._openItems.value, [itemId]: open ?? !_openItems.value[itemId] };
    },

    goLive(itemId: string, now = new Date()): void {
      if (_liveItemId.value === itemId) return;
      const done = new Set(_doneIds.value);
      if (_liveItemId.value) done.add(_liveItemId.value);
      done.delete(itemId);
      _doneIds.value = done;
      _liveItemId.value = itemId;
      _liveStartedAt.value = minutesOfDate(now);
      _selectedItemId.value = itemId;
      _expandBlockOf(itemId);
    },

    setDone(itemId: string, done: boolean): void {
      const next = new Set(_doneIds.value);
      if (done) {
        next.add(itemId);
        if (_liveItemId.value === itemId) {
          _liveItemId.value = null;
          _liveStartedAt.value = null;
        }
      } else next.delete(itemId);
      _doneIds.value = next;
    },

    startHere(itemId: string, now = new Date()): void {
      const list = items.value;
      const at = list.findIndex((i) => i.id === itemId);
      if (at < 0) return;
      const done = new Set(_doneIds.value);
      for (let i = 0; i < at; i++) done.add(list[i].id);
      done.delete(itemId);
      _doneIds.value = done;
      if (_liveItemId.value !== itemId) {
        _liveItemId.value = itemId;
        _liveStartedAt.value = minutesOfDate(now);
      }
      _selectedItemId.value = itemId;
      _expandBlockOf(itemId);
    },
  };
}
