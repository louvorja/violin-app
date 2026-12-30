import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { modelDocId, type ModelDoc } from "@/types/WorshipDoc";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import { kindOf } from "@/modules/liturgy/item";


/**
 * Modelo de culto: a estrutura de um programa sem data. Um programa vira
 * modelo ("Salvar como modelo") e um modelo vira o programa de uma data
 * ("Novo programa"). Os itens que mudam toda semana (`fill`) vão vazios para o
 * modelo e nascem pendentes no programa; o resto viaja inteiro.
 */

/**
 * Música que a liturgia deixou "para escolher": não há música ainda. É a
 * pendência do programa mesmo antes de alguém gravar `fill` no item.
 */
export function isChooseLaterMusic(item: LiturgyItem): boolean {
  if (item.tipo !== LiturgyItemTypeEnum.MUSICA) return false;
  return !!item.escolha || !item.id_music;
}

/** O item já aponta para o que vai tocar/mostrar? */
export function hasContent(item: LiturgyItem): boolean {
  if (isChooseLaterMusic(item)) return false;
  switch (kindOf(item)) {
    case "moment":
      return !!item.children?.length;
    case "bible":
      return !!item.bible;
    case "announcements":
      return !!item.children?.length;
    case "folder":
    case "file":
    case "image":
    case "video":
    case "audio":
    case "presentation":
      return !!(item.dir || item.ref_id);
    case "site":
    case "online_video":
      return !!(item.url || item.ref_id);
    case "scheduled":
      return !!item.ref_id;
    case "overlay":
      return !!item.overlay_id;
    case "music":
      return !!item.id_music && !item.escolha;
    default:
      return !!item.item || !!item.subitem;
  }
}

/** Muda toda semana (ou é música para escolher) e ainda ninguém escolheu. */
export function isPending(item: LiturgyItem): boolean {
  return !hasContent(item) && (!!item.fill || isChooseLaterMusic(item));
}

export function pendingItems(doc: { entries: LiturgyEntry[] }): LiturgyItem[] {
  const out: LiturgyItem[] = [];
  for (const entry of doc.entries) {
    if (isWorshipBlock<LiturgyItem>(entry)) out.push(...entry.items.filter(isPending));
    else if (isPending(entry)) out.push(entry);
  }
  return out;
}

const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** O que foi escolhido para um item `fill`, para aparecer ao lado do título. */
export function contentLabel(item: LiturgyItem): string {
  if (!item.fill || !hasContent(item)) return "";
  if (item.bible) return item.bible.reference;
  if (item.dir) return baseName(item.dir).replace(/\.[^.]+$/, "");
  return item.item ?? "";
}

/** Tira o conteúdo escolhido da semana, preservando tipo, título, tempo e duração. */
function emptied(item: LiturgyItem): LiturgyItem {
  const rest: LiturgyItem = { ...item };
  delete rest.bible;
  delete rest.children;
  rest.dir = "";
  rest.url = "";
  delete rest.ref_id;
  delete rest.id_music;
  delete rest.overlay_id;
  delete rest.linked_overlay_id;
  delete rest.util_config;
  delete rest.util_module;
  delete rest.util_autostart;
  rest.musica = -1;
  if (rest.tipo === LiturgyItemTypeEnum.MUSICA) rest.escolha = true;
  return rest;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Item como vai para o modelo: os de toda semana saem vazios e continuam pendentes. */
function templateItem(item: LiturgyItem): LiturgyItem {
  if (item.fill) return emptied(item);
  if (isChooseLaterMusic(item)) return { ...emptied(item), fill: true };
  return item;
}

/** `Sábado manhã` → `sabado-manha`: o nome do arquivo do modelo. */
export function slugOf(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "modelo"
  );
}

export function modelFromProgram(
  program: { plannedStart: string; entries: LiturgyEntry[] },
  name: string,
  now = new Date()
): ModelDoc {
  const slug = slugOf(name);
  const timestamp = now.toISOString();
  return {
    id: modelDocId(slug),
    kind: "model",
    slug,
    name: name.trim(),
    plannedStart: program.plannedStart,
    entries: clone(program.entries).map((entry) =>
      isWorshipBlock<LiturgyItem>(entry)
        ? { ...entry, items: entry.items.map(templateItem) }
        : templateItem(entry)
    ),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function itemFromModel(item: LiturgyItem, newId: () => string): LiturgyItem {
  const normalized = normalizeModelItem(item);
  const empty = templateItem(normalized);
  if (empty !== normalized) return { ...empty, id: newId() };
  return {
    ...normalized,
    id: newId(),
    ...(normalized.children
      ? { children: normalized.children.map((c) => ({ ...c, id: newId() })) }
      : {}),
  };
}

function normalizeModelItem(item: LiturgyItem): LiturgyItem {
  return { ...item, id: item.id || crypto.randomUUID?.() || "" };
}

/** As entradas do programa novo, com ids próprios: dois programas do mesmo modelo não se cruzam. */
export function entriesFromModel(model: ModelDoc, newId: () => string): LiturgyEntry[] {
  return clone(model.entries).map((entry) =>
    isWorshipBlock<LiturgyItem>(entry)
      ? {
          ...entry,
          id: newId(),
          items: entry.items.map((item) => itemFromModel(item, newId)),
        }
      : itemFromModel(entry, newId)
  );
}
