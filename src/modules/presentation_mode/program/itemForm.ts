import type { LiturgyItem, LiturgyItemKind, LiturgySubItem } from "@/types/Liturgy";


import { kindOf } from "@/modules/liturgy/item";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import {
  buildWorshipItemFromForm,
  validateWorshipItemForm,
  type FormTranslator,
  type WorshipItemBuildOptions,
} from "@/modules/liturgy/itemForm";

/** Conteúdo próprio do item que aceita "muda toda semana". */
export const canFillItem = (kind: LiturgyItemKind): boolean =>
  kind !== "note" && kind !== "moment" && kind !== "utility";

/* ==========================================================================
 * Construtor a partir do rascunho canônico do WorshipItemDialog
 * ========================================================================== */

export interface ProgramFormExtras {
  subtitle?: string;
  fill?: boolean;
  children?: LiturgySubItem[];
}

export type ProgramFormBuildOptions = Omit<WorshipItemBuildOptions, "tr">;

/** A validação é a mesma da liturgia (`validateWorshipItemForm`). */
export function validateProgramForm(form: LiturgyItem, tr: FormTranslator): Record<string, string> {
  return validateWorshipItemForm(form, tr);
}

/**
 * Monta o item único do culto a partir do rascunho do diálogo. O programa só
 * acrescenta o que é próprio dele (`subtitle`, `fill`, filhos de um momento) no
 * mesmo objeto — não há mais cópia aninhada em `liturgyItem`.
 */
export function buildProgramItemFromForm(
  base: LiturgyItem | null,
  form: LiturgyItem,
  extras: ProgramFormExtras,
  newId: () => string,
  tr: FormTranslator,
  options: ProgramFormBuildOptions = {}
): LiturgyItem {
  const built = buildWorshipItemFromForm({ ...form, id: base?.id || form.id }, { tr, ...options });
  const item: LiturgyItem = {
    ...built,
    id: base?.id ?? (built.id || newId()),
    subtitle: extras.subtitle?.trim() || undefined,
  };

  const kind = kindOf(item);
  if (item.tipo === LiturgyItemTypeEnum.MOMENTO) {
    item.children = extras.children ?? base?.children ?? [];
  } else if (item.tipo !== LiturgyItemTypeEnum.ANUNCIOS) {
    item.children = undefined;
  }
  if (item.tipo !== LiturgyItemTypeEnum.BIBLIA) item.bible = undefined;
  item.fill = extras.fill && canFillItem(kind) ? true : undefined;

  // A âncora manual pertence ao item (o bloco tem a dele).
  if (!form.blocoId && form.time && form.time_mode !== "auto") {
    item.time = form.time;
    item.time_mode = "manual";
  } else {
    delete item.time;
    delete item.time_mode;
  }
  delete item.checked;
  return item;
}
