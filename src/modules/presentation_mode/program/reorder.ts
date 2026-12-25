import { isCultoBloco } from "@/types/Worship";
import type { ProgramEntry, ProgramItem } from "@/types/Presentation";

/**
 * Reconcilia o topo do programa depois de um arraste na raiz (blocos e itens
 * soltos). O vuedraggable entrega uma cópia da lista com snapshots dos blocos:
 * se o arraste veio de/para dentro de um bloco, o snapshot pode estar velho.
 * Por isso o conteúdo atual dos blocos/loose existentes vence, e só a ordem
 * do topo (mais itens que entraram/saíram de blocos) vem do arraste.
 */
export function applyRootDrag(current: ProgramEntry[], dragged: ProgramEntry[]): ProgramEntry[] {
  const currentById = new Map(current.map((entry) => [entry.id, entry]));
  return dragged.map((entry) => {
    const existing = currentById.get(entry.id);
    if (!existing) return entry;
    if (isCultoBloco<ProgramItem>(entry)) {
      return isCultoBloco<ProgramItem>(existing) ? existing : entry;
    }
    return isCultoBloco<ProgramItem>(existing) ? entry : existing;
  });
}

/** Substitui os itens de um bloco preservando os demais blocos/itens do topo. */
export function applyBlockDrag(
  current: ProgramEntry[],
  blockId: string,
  items: ProgramItem[]
): ProgramEntry[] {
  return current.map((entry) =>
    isCultoBloco<ProgramItem>(entry) && entry.id === blockId ? { ...entry, items } : entry
  );
}
