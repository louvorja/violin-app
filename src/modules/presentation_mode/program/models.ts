import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { isCultoBloco } from "@/types/Worship";
import type { ProgramEntry, ProgramItem, ProgramModel } from "@/types/Presentation";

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
export function isChooseLaterMusic(item: ProgramItem): boolean {
  const src = item.liturgyItem;
  if (src?.tipo !== LiturgyItemTypeEnum.MUSICA) return false;
  return !!src.escolha || !src.id_music;
}

/** O item já aponta para o que vai tocar/mostrar? */
export function hasContent(item: ProgramItem): boolean {
  if (isChooseLaterMusic(item)) return false;
  return !!(item.liturgyItem || item.bible || item.folder || item.children?.length);
}

/** Muda toda semana (ou é música para escolher) e ainda ninguém escolheu. */
export function isPending(item: ProgramItem): boolean {
  return !hasContent(item) && (!!item.fill || isChooseLaterMusic(item));
}

export function pendingItems(doc: { entries: ProgramEntry[] }): ProgramItem[] {
  const out: ProgramItem[] = [];
  for (const entry of doc.entries) {
    if (isCultoBloco<ProgramItem>(entry)) out.push(...entry.items.filter(isPending));
    else if (isPending(entry)) out.push(entry);
  }
  return out;
}

const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** O que foi escolhido para um item `fill`, para aparecer ao lado do título. */
export function contentLabel(item: ProgramItem): string {
  if (!item.fill || !hasContent(item)) return "";
  if (item.bible) return item.bible.reference;
  if (item.folder) return baseName(item.folder);
  const liturgyItem = item.liturgyItem;
  if (!liturgyItem) return "";
  if (liturgyItem.dir) return baseName(liturgyItem.dir).replace(/\.[^.]+$/, "");
  return liturgyItem.item ?? "";
}

/** O item sem o conteúdo da semana: só título, tempo e responsável. */
function emptied(item: ProgramItem): ProgramItem {
  const rest = { ...item };
  delete rest.liturgyItem;
  delete rest.bible;
  delete rest.folder;
  delete rest.children;
  return rest;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Item como vai para o modelo: os de toda semana saem vazios e continuam pendentes. */
function templateItem(item: ProgramItem): ProgramItem {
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
  program: { plannedStart: string; entries: ProgramEntry[] },
  name: string,
  now = new Date()
): ProgramModel {
  return {
    id: slugOf(name),
    name: name.trim(),
    plannedStart: program.plannedStart,
    entries: clone(program.entries).map((entry) =>
      isCultoBloco<ProgramItem>(entry)
        ? { ...entry, items: entry.items.map(templateItem) }
        : templateItem(entry)
    ),
    updatedAt: now.toISOString(),
  };
}

function itemFromModel(item: ProgramItem, newId: () => string): ProgramItem {
  const normalized = normalizeModelItem(item);
  const empty = templateItem(normalized);
  if (empty !== normalized) return { ...empty, id: newId() };
  return {
    ...normalized,
    id: newId(),
    ...(normalized.children
      ? { children: normalized.children.map((c) => ({ ...c, id: newId() })) }
      : {}),
    ...(normalized.liturgyItem ? { liturgyItem: { ...normalized.liturgyItem, id: newId() } } : {}),
  };
}

function normalizeModelItem(item: ProgramItem): ProgramItem {
  return { ...item, id: item.id || crypto.randomUUID?.() || "" };
}

/** As entradas do programa novo, com ids próprios: dois programas do mesmo modelo não se cruzam. */
export function entriesFromModel(model: ProgramModel, newId: () => string): ProgramEntry[] {
  return clone(model.entries).map((entry) =>
    isCultoBloco<ProgramItem>(entry)
      ? {
          ...entry,
          id: newId(),
          items: entry.items.map((item) => itemFromModel(item, newId)),
        }
      : itemFromModel(entry, newId)
  );
}
