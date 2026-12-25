import { isCultoBloco } from "@/types/Worship";
import type { ProgramEntry, ProgramItem } from "@/types/Presentation";

/**
 * Documentos salvos antes do nome `liturgyItem` guardavam o item da liturgia em
 * `source`. A migração é feita na leitura: o campo novo vence, o antigo sai, e
 * o documento volta a ser gravado com o nome atual no próximo save.
 */
type LegacyProgramItem = ProgramItem & { source?: ProgramItem["liturgyItem"] };

export function normalizeProgramItem(item: ProgramItem): ProgramItem {
  if (!item || typeof item !== "object") return item;
  const legacy = (item as LegacyProgramItem).source;
  const liturgyItem = item.liturgyItem ?? legacy;
  if (!("source" in item) && item.liturgyItem === liturgyItem) return item;
  const rest = { ...item } as LegacyProgramItem;
  delete rest.source;
  return (liturgyItem ? { ...rest, liturgyItem } : rest) as ProgramItem;
}

interface LegacySession {
  id?: string;
  label?: string;
  time?: string;
  time_mode?: "manual" | "auto";
  items?: unknown[];
}

function normalizeItems(raw: unknown): ProgramItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is ProgramItem => !!item && typeof item === "object")
    .map((item) => normalizeProgramItem(item));
}

/**
 * Aceita o array novo (`entries` misturando blocos objetos e itens soltos) ou
 * o legado (`sessions` com itens aninhados) e devolve sempre `entries`.
 */
export function normalizeProgramEntries(raw: unknown): ProgramEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ProgramEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    if (isCultoBloco<ProgramItem>(entry) || (entry as { kind?: unknown }).kind === "block") {
      const block = entry as Partial<ProgramEntry> & { items?: unknown };
      out.push({
        ...(entry as object),
        kind: "block",
        id:
          typeof (entry as { id?: unknown }).id === "string" && (entry as { id: string }).id
            ? (entry as { id: string }).id
            : crypto.randomUUID(),
        label:
          typeof (entry as { label?: unknown }).label === "string"
            ? (entry as { label: string }).label
            : "",
        items: normalizeItems(block.items),
      } as ProgramEntry);
      continue;
    }
    const legacy = entry as LegacySession & Partial<ProgramItem>;
    // Uma sessão antiga tem `items`; um ProgramItem tem `kind`/`title`.
    if (Array.isArray(legacy.items) && !("title" in legacy)) {
      out.push({
        kind: "block",
        id: typeof legacy.id === "string" && legacy.id ? legacy.id : crypto.randomUUID(),
        label: typeof legacy.label === "string" ? legacy.label : "",
        ...(legacy.time !== undefined ? { time: legacy.time } : {}),
        ...(legacy.time_mode ? { time_mode: legacy.time_mode } : {}),
        items: normalizeItems(legacy.items),
      });
      continue;
    }
    out.push(normalizeProgramItem(entry as ProgramItem));
  }
  return out;
}

type LegacyDoc = {
  entries?: unknown;
  sessions?: unknown;
};

export function normalizeProgram<T extends LegacyDoc>(doc: T): T & { entries: ProgramEntry[] } {
  if (!doc || typeof doc !== "object") {
    return { entries: [] } as unknown as T & { entries: ProgramEntry[] };
  }
  const raw = Array.isArray(doc.entries) ? doc.entries : doc.sessions;
  const entries = normalizeProgramEntries(raw);
  const rest = { ...(doc as Record<string, unknown>) };
  delete rest.sessions;
  return { ...rest, entries } as unknown as T & { entries: ProgramEntry[] };
}
