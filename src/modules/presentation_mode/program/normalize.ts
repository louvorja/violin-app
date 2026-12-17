import type { ProgramItem, ProgramSession } from "@/types/Presentation";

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

export function normalizeProgram<T extends { sessions: ProgramSession[] }>(doc: T): T {
  if (!doc || !Array.isArray(doc.sessions)) return doc;
  let changed = false;
  const sessions = doc.sessions.map((session) => {
    if (!session || !Array.isArray(session.items)) return session;
    const items = session.items.map((item) => {
      const normalized = normalizeProgramItem(item);
      if (normalized !== item) changed = true;
      return normalized;
    });
    return items.every((item, index) => item === session.items[index])
      ? session
      : { ...session, items };
  });
  return changed ? { ...doc, sessions } : doc;
}
