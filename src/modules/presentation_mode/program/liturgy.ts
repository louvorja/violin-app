import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { isCultoBloco } from "@/types/Worship";
import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type {
  Program,
  ProgramBlock,
  ProgramEntry,
  ProgramItem,
  ProgramSubItem,
} from "@/types/Presentation";
import { prepararAgendaEntries } from "@/modules/liturgy/agenda";
import { kindOf, newItem } from "@/modules/liturgy/item";
import { formatHHMM, parseHHMM, blockStarts } from "./time";

/**
 * Ponte entre a liturgia do dia da semana e o programa por data.
 *
 * Ambos usam o mesmo array misto (`CultoBloco | Item`): a importação converte
 * cada bloco e seus itens preservando itens soltos e a ordem; o item da
 * liturgia viaja inteiro em `liturgyItem`.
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
  entries: ProgramEntry[];
}

interface AgendaTime {
  time?: string;
  time_mode?: "manual" | "auto";
}

/** Hora manual válida (`HH:MM`); `auto` e vazio não viram âncora. */
function manualTime(entry: AgendaTime | null | undefined): string | null {
  if (!entry || entry.time_mode === "auto") return null;
  const minutes = parseHHMM(entry.time);
  return minutes === null ? null : formatHHMM(minutes);
}

/** O item guardado no programa não carrega a agenda nem o `checked` da liturgia. */
function stripAgenda(item: LiturgyItem): LiturgyItem {
  const copy = { ...item };
  delete copy.time;
  delete copy.time_mode;
  delete copy.checked;
  delete copy.blocoId;
  return copy;
}

function announcementChildren(item: LiturgyItem, opts: ImportOptions): ProgramSubItem[] {
  const all = opts.announcements ?? [];
  if (!all.length) return [];
  const ids = Array.isArray(item.anuncios_ids) ? item.anuncios_ids.map(String) : null;
  const byId = new Map(all.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const chosen = (ids ? ids.map((id) => byId.get(id)) : all).filter(
    (a): a is { id: string; title: string } => {
      if (!a || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    }
  );
  return chosen.map((a) => ({ id: opts.newId(), title: a.title, kind: "image", ref: a.id }));
}

export function importLiturgy(entries: LiturgyEntry[], opts: ImportOptions): ImportedProgram {
  const result: ProgramEntry[] = [];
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

  function convertItem(item: LiturgyItem): ProgramItem {
    const kind = kindOf(item);
    const liturgyItem = stripAgenda(item);
    const programItem: ProgramItem = {
      id: opts.newId(),
      kind,
      title: item.item || (kind === "bible" ? (item.bible?.reference ?? "") : ""),
      subtitle: item.subitem || undefined,
      plannedMinutes: Math.max(0, Number(item.duration) || 0),
      liturgyItem,
    };
    if (kind === "bible" && item.bible) programItem.bible = item.bible;
    // "Escolher depois" na liturgia é a pendência de toda semana no programa.
    if (kind === "music" && (item.escolha || !item.id_music)) programItem.fill = true;
    if (kind === "announcements") {
      const children = announcementChildren(item, opts);
      if (children.length) {
        programItem.children = children;
        liturgyItem.anuncios_ids = children.map((c) => c.ref).filter((ref): ref is string => !!ref);
      }
    }
    return programItem;
  }

  for (const entry of prepararAgendaEntries(entries)) {
    if (isCultoBloco<LiturgyItem>(entry)) {
      const block: ProgramBlock = {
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
        block.items.push(convertItem(item));
        hasItems = true;
      }
      result.push(block);
      continue;
    }

    const programItem = convertItem(entry);
    const anchor = manualTime(entry);
    if (anchor && !absorbAnchor(anchor)) {
      programItem.time = anchor;
      programItem.time_mode = "manual";
    }
    result.push(programItem);
    hasItems = true;
  }

  return { plannedStart, entries: result };
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

function anchorFields(item: AgendaTime): Pick<LiturgyItem, "time" | "time_mode"> {
  const time = manualTime(item);
  return time ? { time, time_mode: "manual" } : {};
}

/** Um item do programa como itens de liturgia (momento pode virar vários arquivos). */
function programItemToLiturgy(item: ProgramItem, newId: () => string): LiturgyItem[] {
  if (item.liturgyItem) {
    const base: LiturgyItem = { ...item.liturgyItem };
    // Agenda e marcação pertencem ao programa, nunca ao item de liturgia.
    delete base.time;
    delete base.time_mode;
    delete base.blocoId;
    delete base.checked;
    if (item.kind === "bible" && item.bible) {
      base.tipo = LiturgyItemTypeEnum.BIBLIA;
      base.bible = item.bible;
      base.subitem = item.bible.reference;
    }
    if (base.tipo === LiturgyItemTypeEnum.ANUNCIOS && item.children?.some((c) => c.ref)) {
      const seen = new Set<string>();
      base.anuncios_ids = item.children
        .map((c) => c.ref)
        .filter((ref): ref is string => !!ref && !seen.has(ref) && (seen.add(ref), true));
    }
    return [
      {
        ...base,
        id: newId(),
        item: item.title || item.bible?.reference || "",
        subitem: item.bible ? item.bible.reference : (item.subtitle ?? base.subitem),
        duration: item.plannedMinutes,
        ...anchorFields(item),
        checked: undefined,
      },
    ];
  }

  if (item.kind === "bible" && item.bible) {
    return [
      {
        ...newItem(LiturgyItemTypeEnum.BIBLIA, {
          id: "",
          item: item.title || item.bible.reference,
          subitem: item.bible.reference,
          bible: item.bible,
        }),
        id: newId(),
        duration: item.plannedMinutes,
        ...anchorFields(item),
        checked: undefined,
      },
    ];
  }

  if (item.kind === "moment" && item.children?.length) {
    const result: LiturgyItem[] = item.children.map((child) => {
      const title = child.title || item.title;
      if (child.path) {
        return {
          ...newItem(LiturgyItemTypeEnum.ARQUIVO, {
            id: "",
            dir: child.path,
            subtipo: "arq",
            item: child.title || baseName(child.path),
          }),
          id: newId(),
          duration: child.seconds ? Math.max(1, Math.ceil(child.seconds / 60)) : 0,
          checked: undefined,
        };
      }
      if (child.ref) {
        return {
          ...newItem(LiturgyItemTypeEnum.ANUNCIOS, {
            id: "",
            item: title,
            anuncios_ids: [child.ref],
          }),
          id: newId(),
          duration: child.seconds ? Math.max(1, Math.ceil(child.seconds / 60)) : 0,
          checked: undefined,
        };
      }
      return {
        ...newItem(LiturgyItemTypeEnum.ANOTACAO, { id: "", item: title, subitem: "" }),
        id: newId(),
        duration: child.seconds ? Math.max(1, Math.ceil(child.seconds / 60)) : 0,
        checked: undefined,
      };
    });
    if (!result.some((entry) => entry.duration > 0) && item.plannedMinutes > 0) {
      result[0].duration = item.plannedMinutes;
    }
    const anchor = anchorFields(item);
    if (result.length && anchor.time) {
      result[0].time = anchor.time;
      result[0].time_mode = anchor.time_mode;
    }
    return result;
  }

  if (item.kind === "folder" && item.folder) {
    return [
      {
        ...newItem(LiturgyItemTypeEnum.ARQUIVO, {
          id: "",
          dir: item.folder,
          subtipo: "dir",
          item: item.title || baseName(item.folder),
          subitem: item.subtitle ?? "",
        }),
        id: newId(),
        duration: item.plannedMinutes,
        ...anchorFields(item),
        checked: undefined,
      },
    ];
  }

  return [
    {
      ...newItem(LiturgyItemTypeEnum.ANOTACAO, {
        id: "",
        item: item.title || item.bible?.reference || "",
        subitem: item.notes ?? item.subtitle ?? "",
      }),
      id: newId(),
      duration: item.plannedMinutes,
      ...anchorFields(item),
      checked: undefined,
    },
  ];
}

/**
 * O programa como liturgia, para a biblioteca: cada bloco vira um bloco de
 * liturgia com o horário em que começa (ou a âncora manual que guarda) e cada
 * item volta a ser o item de liturgia que ele carrega. Itens soltos continuam
 * soltos no array, preservando a ordem.
 */
export function programToLiturgy(program: Program, newId: () => string): LiturgyEntry[] {
  const starts = blockStarts(program);
  const result: LiturgyEntry[] = [];
  let firstEntry = true;

  for (const entry of program.entries) {
    if (isCultoBloco<ProgramItem>(entry)) {
      const anchor = manualTime(entry);
      const block: LiturgyBlock = {
        kind: "block",
        id: newId(),
        label: entry.label,
        time: anchor ?? formatHHMM(starts.get(entry.id) ?? 0),
        time_mode: "manual",
        ...(entry.cor ? { cor: entry.cor } : {}),
        items: [],
      };
      for (const item of entry.items) {
        block.items.push(...programItemToLiturgy(item, newId));
      }
      result.push(block);
      firstEntry = false;
      continue;
    }

    const items = programItemToLiturgy(entry, newId);
    if (firstEntry && items.length) {
      // O primeiro item solto carrega o início planejado do programa.
      const anchor = manualTime(entry);
      if (!anchor) {
        const start = starts.get(entry.id);
        if (start !== undefined) {
          items[0].time = formatHHMM(start);
          items[0].time_mode = "manual";
        }
      }
    }
    result.push(...items);
    firstEntry = false;
  }
  return result;
}
