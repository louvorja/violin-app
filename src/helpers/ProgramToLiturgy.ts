import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";



import { kindOf, newItem } from "@/modules/liturgy/item";
import { blockStarts, formatHHMM, parseHHMM } from "@/modules/presentation_mode/program/time";

/**
 * Conversão entre o documento do programa e a liturgia da biblioteca.
 *
 * Os dois lados usam o mesmo item único e o mesmo array misto
 * (`CultoBloco | Item`). A leitura para programa fica em
 * `presentation_mode/program/liturgy.ts`; esta conversão fica num helper
 * compartilhado para o módulo Liturgia não depender do módulo de apresentação.
 */

export interface AgendaTime {
  time?: string;
  time_mode?: "manual" | "auto";
}

/** Hora manual válida (`HH:MM`); `auto` e vazio não viram âncora. */
export function manualTime(entry: AgendaTime | null | undefined): string | null {
  if (!entry || entry.time_mode === "auto") return null;
  const minutes = parseHHMM(entry.time);
  return minutes === null ? null : formatHHMM(minutes);
}

/** O item do programa não carrega marcação nem a referência a bloco legada. */
export function cleanItem(item: LiturgyItem): LiturgyItem {
  const copy = { ...item };
  delete copy.checked;
  delete copy.blocoId;
  return copy;
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

function anchorFields(item: AgendaTime): Pick<LiturgyItem, "time" | "time_mode"> {
  const time = manualTime(item);
  return time ? { time, time_mode: "manual" } : {};
}

/** Um item do programa como itens de liturgia (momento pode virar vários arquivos). */
function programItemToLiturgy(item: LiturgyItem, newId: () => string): LiturgyItem[] {
  const kind = kindOf(item);

  if (item.tipo === LiturgyItemTypeEnum.MOMENTO && item.children?.length) {
    const result: LiturgyItem[] = item.children.map((child) => {
      const title = child.title || item.item;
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
            children: [{ id: newId(), title, kind: "announcements", ref: child.ref }],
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
    if (!result.some((entry) => entry.duration > 0) && item.duration > 0) {
      result[0].duration = item.duration;
    }
    const anchor = anchorFields(item);
    if (result.length && anchor.time) {
      result[0].time = anchor.time;
      result[0].time_mode = anchor.time_mode;
    }
    return result;
  }

  if (item.tipo === LiturgyItemTypeEnum.MOMENTO) {
    return [
      {
        ...newItem(LiturgyItemTypeEnum.ANOTACAO, {
          id: "",
          item: item.item || "",
          subitem: item.subtitle ?? "",
        }),
        id: newId(),
        duration: item.duration,
        ...anchorFields(item),
        checked: undefined,
      },
    ];
  }

  const base: LiturgyItem = cleanItem(item);
  delete base.fill;
  delete base.checked;
  if (kind === "bible" && base.bible) {
    base.subitem = base.bible.reference;
  } else if (base.subtitle && (kind !== "note" || !base.subitem)) {
    base.subitem = base.subtitle;
  }
  delete base.subtitle;
  if (base.tipo !== LiturgyItemTypeEnum.ANUNCIOS) delete base.children;
  return [
    {
      ...base,
      id: newId(),
      item: item.item || item.bible?.reference || "",
      ...anchorFields(item),
      checked: undefined,
    },
  ];
}

/**
 * O programa como liturgia, para a biblioteca: cada bloco vira um bloco de
 * liturgia com o horário em que começa (ou a âncora manual que guarda) e cada
 * item volta a ser o item único. Itens soltos continuam soltos no array,
 * preservando a ordem.
 */
export function programToLiturgy(program: Program, newId: () => string): LiturgyEntry[] {
  const starts = blockStarts(program);
  const result: LiturgyEntry[] = [];
  let firstEntry = true;

  for (const entry of program.entries) {
    if (isWorshipBlock<LiturgyItem>(entry)) {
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
