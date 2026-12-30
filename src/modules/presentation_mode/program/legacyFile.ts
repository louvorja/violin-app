import type { LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import type { ModelDoc } from "@/types/WorshipDoc";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import { kindOf } from "@/modules/liturgy/item";

/**
 * Conversores para o formato de arquivo da pasta da igreja (`version: 1`):
 * `programas/AAAA-MM-DD.json` e `modelos/<slug>.json` guardam o `LiturgyItem`
 * antigo (com `title`, `plannedMinutes` e `liturgyItem` aninhado) para que
 * outros computadores — inclusive versões anteriores do app — sigam lendo.
 * Internamente tudo já é o item único (`LiturgyItem`).
 */

type Loose = Record<string, unknown>;

function toLegacyItem(item: LiturgyItem): Loose {
  const kind = kindOf(item);
  const base: Loose = {
    id: item.id,
    kind,
    title: item.item,
    plannedMinutes: item.duration,
    ...(item.subtitle ? { subtitle: item.subtitle } : {}),
    ...(item.fill ? { fill: true } : {}),
    ...(item.time ? { time: item.time } : {}),
    ...(item.time_mode ? { time_mode: item.time_mode } : {}),
  };

  if (kind === "moment") {
    base.children = item.children ?? [];
    return base;
  }
  if (kind === "folder") {
    base.folder = item.dir ?? "";
    return base;
  }

  const nested: Loose = { ...item };
  delete nested.subtitle;
  delete nested.fill;
  delete nested.children;
  delete nested.time;
  delete nested.time_mode;
  delete nested.checked;
  delete nested.blocoId;

  if (item.tipo === LiturgyItemTypeEnum.ANUNCIOS && item.children !== undefined) {
    const ids = item.children.map((child) => child.ref).filter((ref): ref is string => !!ref);
    nested.anuncios_ids = ids;
    base.children = item.children;
  }
  if (item.tipo === LiturgyItemTypeEnum.BIBLIA && item.bible) base.bible = item.bible;
  if (item.tipo === LiturgyItemTypeEnum.ANOTACAO && item.subitem) base.notes = item.subitem;
  base.liturgyItem = nested;
  return base;
}

function entriesToLegacy(entries: Program["entries"]): Loose[] {
  return entries.map((entry) => {
    if ("kind" in entry && entry.kind === "block" && Array.isArray(entry.items)) {
      return {
        kind: "block",
        id: entry.id,
        label: entry.label,
        ...(entry.time ? { time: entry.time } : {}),
        ...(entry.time_mode ? { time_mode: entry.time_mode } : {}),
        ...(entry.cor ? { cor: entry.cor } : {}),
        items: entry.items.map(toLegacyItem),
      };
    }
    return toLegacyItem(entry as LiturgyItem);
  });
}

export function toLegacyProgram(program: Program): Loose {
  return {
    id: program.date,
    date: program.date,
    plannedStart: program.plannedStart,
    // Metadados do documento unificado: versões antigas ignoram campos extras.
    ...(program.name ? { name: program.name } : {}),
    ...(program.color ? { color: program.color } : {}),
    ...(program.binding !== undefined ? { binding: program.binding } : {}),
    entries: entriesToLegacy(program.entries),
    createdAt: program.createdAt,
    updatedAt: program.updatedAt,
  };
}

export function toLegacyModel(model: ModelDoc): Loose {
  return {
    id: model.slug,
    name: model.name,
    plannedStart: model.plannedStart,
    entries: entriesToLegacy(model.entries),
    updatedAt: model.updatedAt,
  };
}
