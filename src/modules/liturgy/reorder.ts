import { isCultoBloco } from "@/types/Worship";
import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";

/**
 * Reconcilia o topo da liturgia depois de um arraste na raiz (blocos e itens
 * soltos). O vuedraggable entrega uma cópia da lista com snapshots dos blocos:
 * o conteúdo atual dos blocos/itens existentes vence, e só a ordem do topo
 * (mais itens que entraram/saíram de blocos) vem do arraste.
 */
export function applyLiturgyRootDrag(
  current: LiturgyEntry[],
  dragged: LiturgyEntry[]
): LiturgyEntry[] {
  const currentById = new Map(current.map((entry) => [entry.id, entry]));
  return dragged.map((entry) => {
    const existing = currentById.get(entry.id);
    if (!existing) return entry;
    if (isCultoBloco<LiturgyItem>(entry)) {
      return isCultoBloco<LiturgyItem>(existing) ? existing : entry;
    }
    return isCultoBloco<LiturgyItem>(existing) ? entry : existing;
  });
}

/** Substitui os itens de um bloco preservando os demais blocos/itens do topo. */
export function applyLiturgyBlockDrag(
  current: LiturgyEntry[],
  blockId: string,
  items: LiturgyItem[]
): LiturgyEntry[] {
  return current.map((entry) =>
    isCultoBloco<LiturgyItem>(entry) && entry.id === blockId ? { ...entry, items } : entry
  );
}
