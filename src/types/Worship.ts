/**
 * Estrutura compartilhada de um culto: o array de entradas mistura blocos
 * (que carregam seus próprios itens, na ordem interna) e itens soltos. A ordem
 * do array é a ordem visual, de execução e da agenda.
 */
export interface CultoBloco<T> {
  /** Discriminante para diferenciar de um item no array misto. */
  kind: "block";
  id: string;
  label: string;
  /** Âncora manual de início (`HH:MM`). */
  time?: string;
  time_mode?: "manual" | "auto";
  /** Usada pela liturgia; disponível no programa como opcional. */
  cor?: string;
  items: T[];
}

export type CultoEntry<T> = CultoBloco<T> | T;

export function isCultoBloco<T>(entry: CultoEntry<T> | unknown): entry is CultoBloco<T> {
  return (
    !!entry &&
    typeof entry === "object" &&
    (entry as { kind?: unknown }).kind === "block" &&
    Array.isArray((entry as { items?: unknown }).items)
  );
}

/** Percorre o array misto devolvendo os itens na ordem, com o bloco de cada um. */
export function flattenCultoEntries<T>(
  entries: readonly CultoEntry<T>[]
): Array<{ item: T; bloco: CultoBloco<T> | null }> {
  const out: Array<{ item: T; bloco: CultoBloco<T> | null }> = [];
  for (const entry of entries) {
    if (isCultoBloco<T>(entry)) {
      for (const item of entry.items) out.push({ item, bloco: entry });
    } else {
      out.push({ item: entry, bloco: null });
    }
  }
  return out;
}
