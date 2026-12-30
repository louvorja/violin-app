import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";


import { normalizeWorshipEntries, normalizeWorshipItem } from "@/modules/liturgy/itemNormalize";

/**
 * Leitura tolerante do documento do programa: aceita o item antigo (com
 * `liturgyItem`/`source` aninhado e campos duplicados), `sessions` no lugar de
 * `entries` e blocos-sessão. Devolve sempre o item único e `entries`.
 *
 * A implementação vive em `liturgy/itemNormalize` para liturgia, programa,
 * migração e pasta da igreja terem uma única regra de leitura legada.
 */
export function normalizeProgramItem(item: LiturgyItem): LiturgyItem {
  if (!item || typeof item !== "object") return item;
  return normalizeWorshipItem(item) ?? item;
}

export function normalizeProgramEntries(raw: unknown): LiturgyEntry[] {
  return normalizeWorshipEntries(raw) as LiturgyEntry[];
}

type LegacyDoc = {
  entries?: unknown;
  sessions?: unknown;
};

export function normalizeProgram<T extends LegacyDoc>(doc: T): T & { entries: LiturgyEntry[] } {
  if (!doc || typeof doc !== "object") {
    return { entries: [] } as unknown as T & { entries: LiturgyEntry[] };
  }
  const raw = Array.isArray(doc.entries) ? doc.entries : doc.sessions;
  const entries = normalizeProgramEntries(raw);
  const rest = { ...(doc as Record<string, unknown>) };
  delete rest.sessions;
  return { ...rest, entries } as unknown as T & { entries: LiturgyEntry[] };
}
