import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";



/**
 * Reconcilia o topo do programa depois de um arraste na raiz (blocos e itens
 * soltos). O vuedraggable entrega uma cópia da lista com snapshots dos blocos:
 * se o arraste veio de/para dentro de um bloco, o snapshot pode estar velho.
 * Por isso o conteúdo atual dos blocos/loose existentes vence, e só a ordem
 * do topo (mais itens que entraram/saíram de blocos) vem do arraste.
 */
export function applyRootDrag(current: LiturgyEntry[], dragged: LiturgyEntry[]): LiturgyEntry[] {
  const currentById = new Map(current.map((entry) => [entry.id, entry]));
  return dragged.map((entry) => {
    const existing = currentById.get(entry.id);
    if (!existing) return entry;
    if (isWorshipBlock<LiturgyItem>(entry)) {
      return isWorshipBlock<LiturgyItem>(existing) ? existing : entry;
    }
    return isWorshipBlock<LiturgyItem>(existing) ? entry : existing;
  });
}

/** Substitui os itens de um bloco preservando os demais blocos/itens do topo. */
export function applyBlockDrag(
  current: LiturgyEntry[],
  blockId: string,
  items: LiturgyItem[]
): LiturgyEntry[] {
  return current.map((entry) =>
    isWorshipBlock<LiturgyItem>(entry) && entry.id === blockId ? { ...entry, items } : entry
  );
}
