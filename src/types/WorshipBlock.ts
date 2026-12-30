/**
 * Estrutura compartilhada de um culto: o array de entradas mistura blocos
 * (que carregam seus próprios itens, na ordem interna) e itens soltos. A ordem
 * do array é a ordem visual, de execução e da agenda.
 */
export interface WorshipBlock<T> {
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

export type WorshipEntry<T> = WorshipBlock<T> | T;

export function isWorshipBlock<T>(entry: WorshipEntry<T> | unknown): entry is WorshipBlock<T> {
  return (
    !!entry &&
    typeof entry === "object" &&
    (entry as { kind?: unknown }).kind === "block" &&
    Array.isArray((entry as { items?: unknown }).items)
  );
}
