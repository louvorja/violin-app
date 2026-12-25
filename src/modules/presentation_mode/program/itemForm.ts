import type { LiturgyItem } from "@/types/Liturgy";
import type { ProgramItem, ProgramItemKind, ProgramSubItem } from "@/types/Presentation";
import { kindOf } from "@/modules/liturgy/item";
import {
  buildWorshipItemFromForm,
  validateWorshipItemForm,
  type FormTranslator,
  type WorshipItemBuildOptions,
} from "@/modules/liturgy/itemForm";

/** Conteúdo próprio do item que aceita "muda toda semana". */
export const canFillItem = (kind: ProgramItemKind): boolean => kind !== "note" && kind !== "moment";

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/* ==========================================================================
 * Construtor a partir do rascunho canônico do WorshipItemDialog
 * ========================================================================== */

export interface ProgramFormExtras {
  subtitle?: string;
  fill?: boolean;
  children?: ProgramSubItem[];
  notes?: string;
}

export type ProgramFormBuildOptions = Omit<WorshipItemBuildOptions, "tr">;

/** A validação é a mesma da liturgia (`validateWorshipItemForm`). */
export function validateProgramForm(form: LiturgyItem, tr: FormTranslator): Record<string, string> {
  return validateWorshipItemForm(form, tr);
}

const stripAgenda = (item: LiturgyItem): LiturgyItem => {
  const copy = { ...item };
  delete copy.time;
  delete copy.time_mode;
  delete copy.blocoId;
  delete copy.checked;
  return copy;
};

export function buildProgramItemFromForm(
  base: ProgramItem | null,
  form: LiturgyItem,
  extras: ProgramFormExtras,
  newId: () => string,
  tr: FormTranslator,
  options: ProgramFormBuildOptions = {}
): ProgramItem {
  const tipo = String(form.tipo || "");
  const duration = Math.max(0, Math.round(Number(form.duration) || 0));
  const title = String(form.item || "").trim();
  let liturgyItem: LiturgyItem | undefined;

  if (tipo !== "moment" && tipo !== "folder") {
    const liturgyId = base?.liturgyItem?.id ?? newId();
    // O construtor compartilhado usa a liturgia como base; o programa só
    // descarta agenda/checked e guarda o item em `liturgyItem`.
    liturgyItem = stripAgenda(
      buildWorshipItemFromForm({ ...form, id: liturgyId }, { tr, ...options })
    );
  }

  const kind = tipo === "moment" ? "moment" : tipo === "folder" ? "folder" : kindOf(liturgyItem!);

  const item: ProgramItem = {
    ...(base ?? {}),
    id: base?.id ?? newId(),
    kind,
    title:
      title ||
      (kind === "bible" ? (form.bible?.reference ?? "") : "") ||
      (kind === "folder" ? baseName(form.dir || "") : "") ||
      (kind === "moment" ? tr("kinds.moment") : tr(`kinds.${kind}`)),
    subtitle: extras.subtitle?.trim() || undefined,
    plannedMinutes: duration,
  };

  if (kind === "moment") {
    item.children = extras.children ?? base?.children ?? [];
    item.folder = undefined;
    item.liturgyItem = undefined;
    item.bible = undefined;
    item.notes = undefined;
  } else if (kind === "folder") {
    item.folder = form.dir || base?.folder || "";
    item.children = undefined;
    item.liturgyItem = undefined;
    item.bible = undefined;
    item.notes = undefined;
  } else {
    item.liturgyItem = liturgyItem;
    item.folder = undefined;
    item.bible = kind === "bible" ? (form.bible ?? base?.bible) : undefined;
    item.notes = kind === "note" ? form.subitem || undefined : undefined;
    item.children =
      kind === "announcements" ? (extras.children ?? base?.children ?? []) : undefined;
    if (kind === "announcements" && item.children?.some((c) => c.ref)) {
      const seen = new Set<string>();
      item.liturgyItem = {
        ...item.liturgyItem!,
        anuncios_ids: item.children
          .map((c) => c.ref)
          .filter((ref): ref is string => !!ref && !seen.has(ref) && (seen.add(ref), true)),
      };
    }
  }

  item.fill = extras.fill && canFillItem(kind) ? true : undefined;

  // A âncora manual pertence ao item do programa (o bloco tem a dele).
  if (!form.blocoId && form.time && form.time_mode !== "auto") {
    item.time = form.time;
    item.time_mode = "manual";
  } else {
    item.time = undefined;
    item.time_mode = undefined;
  }

  return item;
}
