import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock, type WorshipEntry } from "@/types/WorshipBlock";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";


import { DEFAULT_COLOR } from "./item";

/**
 * Normalização e utilidades do array misto de entradas da liturgia
 * (`CultoBloco<LiturgyItem> | LiturgyItem`).
 *
 * O formato antigo era uma lista plana de `LiturgyItem` em que o bloco era um
 * item `tipo: "bloco"` e os filhos apontavam para ele por `blocoId`. Na
 * leitura, blocos e filhos são convertidos para o formato novo sem mudar a
 * ordem relativa entre blocos e itens soltos.
 */

function newId(): string {
  return crypto.randomUUID?.() ?? `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function stripBlockRef(item: LiturgyItem): LiturgyItem {
  if (!("blocoId" in item)) return item;
  const { blocoId: _ignored, ...rest } = item;
  return rest as LiturgyItem;
}

function normalizeBlock(raw: Record<string, unknown>, fallbackId?: string): LiturgyBlock {
  const id = typeof raw.id === "string" && raw.id !== "" ? raw.id : (fallbackId ?? newId());
  const isLegacyItem = raw.tipo === LiturgyItemTypeEnum.BLOCO || raw.tipo === "categoria";
  const rawLabel = isLegacyItem ? raw.item : (raw.label ?? raw.item);
  const label = typeof rawLabel === "string" ? rawLabel : "";
  const time = typeof raw.time === "string" ? raw.time : undefined;
  const timeMode =
    raw.time_mode === "manual" || raw.time_mode === "auto" ? raw.time_mode : undefined;
  const cor = typeof raw.cor === "string" && raw.cor !== "" ? raw.cor : undefined;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  return {
    kind: "block",
    id,
    label,
    ...(time !== undefined ? { time } : {}),
    ...(timeMode ? { time_mode: timeMode } : {}),
    ...(cor ? { cor } : {}),
    items: rawItems
      .filter((entry): entry is LiturgyItem => !!entry && typeof entry === "object")
      .map((entry) => stripBlockRef(entry)),
  };
}

function rawEntryList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    const record = raw as { entries?: unknown; items?: unknown };
    if (Array.isArray(record.entries)) return record.entries;
    if (Array.isArray(record.items)) return record.items;
  }
  return [];
}

export function isLegacyBlocoItem(raw: unknown): raw is LiturgyItem {
  if (!raw || typeof raw !== "object") return false;
  const tipo = (raw as { tipo?: unknown }).tipo;
  return tipo === LiturgyItemTypeEnum.BLOCO || tipo === "categoria";
}

/**
 * Aceita o array novo (blocos objetos + soltos) ou o legado (itens `bloco` +
 * filhos com `blocoId`) e devolve sempre o modelo novo.
 */
export function normalizeLiturgyEntries(raw: unknown): LiturgyEntry[] {
  const list = rawEntryList(raw);
  if (!list.length) return [];

  const blocks = new Map<string, LiturgyBlock>();
  const blockByEntry = new WeakMap<object, LiturgyBlock>();
  const isBlockLike = (entry: unknown): entry is Record<string, unknown> =>
    isWorshipBlock(entry) ||
    (!!entry && typeof entry === "object" && (entry as { kind?: unknown }).kind === "block");
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    if (isBlockLike(entry)) {
      const block = normalizeBlock(entry);
      blocks.set(block.id, block);
      blockByEntry.set(entry, block);
    } else if (isLegacyBlocoItem(entry)) {
      const block = normalizeBlock(
        entry as unknown as Record<string, unknown>,
        entry.id || newId()
      );
      blocks.set(block.id, block);
      blockByEntry.set(entry, block);
    }
  }

  const result: LiturgyEntry[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    if (isBlockLike(entry)) {
      const block = blockByEntry.get(entry);
      if (block) result.push(block);
      continue;
    }
    if (isLegacyBlocoItem(entry)) {
      const block = blockByEntry.get(entry);
      if (block) result.push(block);
      continue;
    }
    const item = entry as LiturgyItem;
    const owner = item.blocoId ? blocks.get(item.blocoId) : undefined;
    if (owner) owner.items.push(stripBlockRef(item));
    else result.push(stripBlockRef(item));
  }
  return result;
}

/** Todos os itens na ordem visual (sem os contêineres de bloco). */
export function flattenLiturgyItems(entries: readonly LiturgyEntry[]): LiturgyItem[] {
  const out: LiturgyItem[] = [];
  for (const entry of entries) {
    if (isWorshipBlock(entry)) out.push(...entry.items);
    else out.push(entry);
  }
  return out;
}

export function findLiturgyItem(entries: readonly LiturgyEntry[], id: string): LiturgyItem | null {
  for (const entry of entries) {
    if (isWorshipBlock(entry)) {
      const found = entry.items.find((item) => item.id === id);
      if (found) return found;
    } else if (entry.id === id) {
      return entry;
    }
  }
  return null;
}

export function mapLiturgyEntries(
  entries: readonly LiturgyEntry[],
  fn: (_item: LiturgyItem) => LiturgyItem
): LiturgyEntry[] {
  return entries.map((entry) =>
    isWorshipBlock(entry) ? { ...entry, items: entry.items.map(fn) } : fn(entry)
  );
}

export function updateLiturgyItem(
  entries: readonly LiturgyEntry[],
  id: string,
  patch: Partial<LiturgyItem>
): LiturgyEntry[] {
  return mapLiturgyEntries(entries, (item) => (item.id === id ? { ...item, ...patch } : item));
}

/** Remove o item de onde estiver (bloco ou solto). */
export function removeLiturgyItem(entries: readonly LiturgyEntry[], id: string): LiturgyEntry[] {
  return entries
    .map((entry) => {
      if (!isWorshipBlock(entry)) return entry;
      if (!entry.items.some((item) => item.id === id)) return entry;
      return { ...entry, items: entry.items.filter((item) => item.id !== id) };
    })
    .filter((entry) => !(!isWorshipBlock(entry) && entry.id === id));
}

export function newLiturgyBlock(
  label: string,
  fields: Partial<Omit<LiturgyBlock, "kind" | "items">> = {}
): LiturgyBlock {
  return {
    kind: "block",
    id: fields.id || newId(),
    label,
    items: [],
    ...fields,
  };
}

/** Converte para o formato plano legado (itens `bloco` + `blocoId`) para exportações antigas. */
export function legacyFlatLiturgyEntries(entries: readonly LiturgyEntry[]): LiturgyItem[] {
  const out: LiturgyItem[] = [];
  for (const entry of entries) {
    if (isWorshipBlock(entry)) {
      const blockItem = {
        id: entry.id,
        tipo: LiturgyItemTypeEnum.BLOCO,
        subtipo: "",
        musica: -1,
        item: entry.label,
        subitem: "",
        cor: entry.cor || DEFAULT_COLOR,
        duration: 0,
        dir: "",
        dir_info: "E",
        url: "",
        escolha: false,
        has_instrumental_music: false,
        ...(entry.time ? { time: entry.time } : {}),
        ...(entry.time_mode ? { time_mode: entry.time_mode } : {}),
      } as LiturgyItem;
      out.push(blockItem);
      for (const item of entry.items) out.push({ ...item, blocoId: entry.id });
    } else {
      out.push(entry);
    }
  }
  return out;
}

export type { WorshipEntry };
