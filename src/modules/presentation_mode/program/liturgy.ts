import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";


import { prepararAgendaEntries } from "@/modules/liturgy/agenda";
import { kindOf } from "@/modules/liturgy/item";
import { cleanItem, manualTime, type AgendaTime } from "@/helpers/ProgramToLiturgy";

export { programToLiturgy } from "@/helpers/ProgramToLiturgy";

/**
 * Ponte entre a liturgia do dia da semana e o programa por data.
 *
 * Os dois lados usam o mesmo item único e o mesmo array misto
 * (`CultoBloco | Item`). Importar/exportar é copiar entradas preservando a
 * ordem e limpar só o que pertence ao dia (agenda/marcação).
 */

export interface ImportOptions {
  newId: () => string;
  /** Rótulo do bloco quando a liturgia não tem nome. */
  defaultBlockLabel: string;
  /** Anúncios em ordem de projeção, para virar sub-itens. */
  announcements?: ReadonlyArray<{ id: string; title: string }>;
}

export interface ImportedProgram {
  /** Hora do primeiro bloco/âncora manual; `null` se a liturgia não tem nenhuma. */
  plannedStart: string | null;
  entries: LiturgyEntry[];
}

function announcementChildren(item: LiturgyItem, opts: ImportOptions): LiturgyItem["children"] {
  const all = opts.announcements ?? [];
  if (!all.length) return item.children;
  const ids = item.children?.map((child) => child.ref).filter((ref): ref is string => !!ref);
  const byId = new Map(all.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const chosen = (ids ? ids.map((id) => byId.get(id)) : all).filter(
    (a): a is { id: string; title: string } => {
      if (!a || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    }
  );
  return chosen.map((a) => {
    const saved = item.children?.find((c) => c.ref === a.id)?.title?.trim();
    return {
      id: opts.newId(),
      title: saved && saved !== a.id ? saved : a.title,
      kind: "announcements",
      ref: a.id,
    };
  });
}

export function importLiturgy(entries: LiturgyEntry[], opts: ImportOptions): ImportedProgram {
  const result: LiturgyEntry[] = [];
  let plannedStart: string | null = null;
  let hasItems = false;
  let firstAnchorSeen = false;

  /**
   * A primeira âncora vira o início do programa se nada vier antes dela — assim
   * mudar o início nas configurações desloca o culto inteiro.
   */
  function absorbAnchor(time: string | null): boolean {
    if (!time) return false;
    if (plannedStart === null) plannedStart = time;
    if (firstAnchorSeen || hasItems) {
      firstAnchorSeen = true;
      return false;
    }
    firstAnchorSeen = true;
    return true;
  }

  function convertItem(raw: LiturgyItem, handleAnchor = true): LiturgyItem {
    const originalAnchor = manualTime(raw);
    const item: LiturgyItem = {
      ...cleanItem(raw),
      id: opts.newId(),
      subtitle: raw.subitem || raw.subtitle || undefined,
    };
    delete item.time;
    delete item.time_mode;
    if (!item.subtitle) delete item.subtitle;
    const kind = kindOf(item);
    if (kind === "bible" && item.bible) {
      item.subitem = item.bible.reference;
    }
    // "Escolher depois" na liturgia é a pendência de toda semana no programa.
    if (kind === "music" && (item.escolha || !item.id_music)) item.fill = true;
    if (kind === "announcements") {
      const children = announcementChildren(item, opts);
      if (children) item.children = children;
    }
    if (handleAnchor && originalAnchor && !absorbAnchor(originalAnchor)) {
      item.time = originalAnchor;
      item.time_mode = "manual";
    }
    return item;
  }

  for (const entry of prepararAgendaEntries(entries)) {
    if (isWorshipBlock<LiturgyItem>(entry)) {
      const block: LiturgyBlock = {
        kind: "block",
        id: opts.newId(),
        label: entry.label || opts.defaultBlockLabel,
        ...(entry.cor ? { cor: entry.cor } : {}),
        items: [],
      };
      const anchor = manualTime(entry);
      if (anchor && !absorbAnchor(anchor)) {
        block.time = anchor;
        block.time_mode = "manual";
      }
      for (const item of entry.items) {
        block.items.push(convertItem(item, false));
        hasItems = true;
      }
      result.push(block);
      continue;
    }

    const programItem = convertItem(entry);
    result.push(programItem);
    hasItems = true;
  }

  return { plannedStart, entries: result };
}
