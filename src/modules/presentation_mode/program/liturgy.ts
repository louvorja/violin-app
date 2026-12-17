import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { LiturgyItem } from "@/types/Liturgy";
import type { Program, ProgramItem, ProgramSession, ProgramSubItem } from "@/types/Presentation";
import { prepararAgenda } from "@/modules/liturgy/agenda";
import { kindOf, newItem } from "@/modules/liturgy/item";
import { formatHHMM, parseHHMM, sessionStarts } from "./time";

/**
 * Ponte entre a liturgia do dia da semana e o programa por data.
 *
 * A importação é uma cópia: depois dela os dois seguem caminhos próprios.
 * O item da liturgia viaja inteiro em `liturgyItem`, porque é ele que o motor de
 * execução da liturgia sabe tocar.
 */

export interface ImportOptions {
  newId: () => string;
  /** Rótulo da sessão que recebe os itens anteriores ao primeiro bloco. */
  defaultSessionLabel: string;
  /** Anúncios em ordem de projeção, para virar sub-itens. */
  announcements?: ReadonlyArray<{ id: string; title: string }>;
}

export interface ImportedProgram {
  /** Hora do primeiro bloco com horário; `null` se a liturgia não tem nenhuma. */
  plannedStart: string | null;
  sessions: ProgramSession[];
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

export function importLiturgy(items: LiturgyItem[], opts: ImportOptions): ImportedProgram {
  const sessions: ProgramSession[] = [];
  let plannedStart: string | null = null;
  let current: ProgramSession | null = null;
  let hasItems = false;
  let firstAnchorSeen = false;

  /**
   * A primeira âncora vira o início do programa se nada vier antes dela — assim
   * mudar o início nas configurações desloca o culto inteiro; as seguintes
   * ficam gravadas na sessão/item para segurar o horário daquele trecho.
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

  for (const item of prepararAgenda(items)) {
    const anchor = manualTime(item);
    if (item.tipo === LiturgyItemTypeEnum.BLOCO) {
      current = { id: opts.newId(), label: item.item || opts.defaultSessionLabel, items: [] };
      if (anchor && !absorbAnchor(anchor)) {
        current.time = anchor;
        current.time_mode = "manual";
      }
      sessions.push(current);
      continue;
    }
    if (!current) {
      current = { id: opts.newId(), label: opts.defaultSessionLabel, items: [] };
      sessions.push(current);
    }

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
    if (anchor && !absorbAnchor(anchor)) {
      programItem.time = anchor;
      programItem.time_mode = "manual";
    }
    if (kind === "bible" && item.bible) programItem.bible = item.bible;
    // "Escolher depois" na liturgia é a pendência de toda semana no programa.
    if (kind === "music" && (item.escolha || !item.id_music)) programItem.fill = true;
    if (kind === "announcements") {
      const children = announcementChildren(item, opts);
      if (children.length) {
        programItem.children = children;
        liturgyItem.anuncios_ids = children
          .map((c) => c.ref)
          .filter((ref): ref is string => !!ref);
      }
    }
    current.items.push(programItem);
    hasItems = true;
  }

  return { plannedStart, sessions };
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

function anchorFields(item: AgendaTime): Pick<LiturgyItem, "time" | "time_mode"> {
  const time = manualTime(item);
  return time ? { time, time_mode: "manual" } : { time: undefined, time_mode: undefined };
}

/** Um item do programa como itens de liturgia (momento pode virar vários arquivos). */
function programItemToLiturgy(
  item: ProgramItem,
  blocoId: string,
  newId: () => string
): LiturgyItem[] {
  if (item.liturgyItem) {
    // O `liturgyItem` guarda cor, vínculo de overlay e demais escolhas do operador;
    // a Bíblia sobrescreve só o que ela própria define.
    const base: LiturgyItem = { ...item.liturgyItem };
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
        blocoId,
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
        blocoId,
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
          blocoId,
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
          blocoId,
          duration: child.seconds ? Math.max(1, Math.ceil(child.seconds / 60)) : 0,
          checked: undefined,
        };
      }
      return {
        ...newItem(LiturgyItemTypeEnum.ANOTACAO, { id: "", item: title, subitem: "" }),
        id: newId(),
        blocoId,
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
        blocoId,
        duration: item.plannedMinutes,
        ...anchorFields(item),
        checked: undefined,
      },
    ];
  }

  // Anotação, momento vazio ou pendência ("muda toda semana" ainda sem escolha).
  return [
    {
      ...newItem(LiturgyItemTypeEnum.ANOTACAO, {
        id: "",
        item: item.title || item.bible?.reference || "",
        subitem: item.notes ?? item.subtitle ?? "",
      }),
      id: newId(),
      blocoId,
      duration: item.plannedMinutes,
      ...anchorFields(item),
      checked: undefined,
    },
  ];
}

/**
 * O programa como liturgia, para a biblioteca: cada sessão vira um bloco com
 * o horário em que começa (ou a âncora manual que ela guarda), e cada item
 * volta a ser o item de liturgia que ele carrega. Versículo não tem tipo na
 * liturgia e vira anotação com o texto.
 */
export function programToLiturgy(program: Program, newId: () => string): LiturgyItem[] {
  const starts = sessionStarts(program);
  const result: LiturgyItem[] = [];

  for (const session of program.sessions) {
    const blocoId = newId();
    const anchor = manualTime(session);
    result.push(
      newItem(LiturgyItemTypeEnum.BLOCO, {
        id: blocoId,
        item: session.label,
        time: anchor ?? formatHHMM(starts.get(session.id) ?? 0),
        ...(anchor ? { time_mode: "manual" as const } : {}),
      })
    );
    for (const item of session.items) {
      result.push(...programItemToLiturgy(item, blocoId, newId));
    }
  }
  return result;
}
