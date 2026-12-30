import type { BiblePassage } from "@/types/Bible";
import type { LiturgyEntry, LiturgyItem, LiturgySubItem } from "@/types/Liturgy";
import { isWorshipBlock, type WorshipEntry } from "@/types/WorshipBlock";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";


import type { ModuleLaunchConfig } from "@/helpers/ModuleLaunch";
import { cleanUtilityConfig, utilitySpec } from "./utility";
import { DEFAULT_COLOR } from "./item";
import { lerHorario } from "./agenda";
import { horarioDoTitulo } from "./titleTime";
import { normalizeLiturgyEntries } from "./entries";

/** Limites do contrato de projeção: o JSON externo não decide o tamanho da tela. */
const MAX_BIBLE_TEXT = 100_000;
const MAX_BIBLE_REFERENCE = 4_096;
const MAX_BIBLE_VERSES = 200;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const newId = () =>
  crypto.randomUUID?.() ?? `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function normalizeBiblePassage(raw: unknown): BiblePassage | undefined {
  if (!isRecord(raw)) return undefined;
  const r = raw;
  if (Array.isArray(r.verses) && r.verses.length > MAX_BIBLE_VERSES) return undefined;
  const bookId = Number(r.book_id);
  const chapter = Number(r.chapter);
  const versionId = Number(r.version_id);
  const verses = Array.isArray(r.verses)
    ? [...new Set(r.verses.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].sort(
        (a, b) => a - b
      )
    : [];
  if (
    !Number.isSafeInteger(bookId) ||
    bookId <= 0 ||
    !Number.isSafeInteger(chapter) ||
    chapter <= 0 ||
    !verses.length ||
    typeof r.reference !== "string" ||
    r.reference.length > MAX_BIBLE_REFERENCE ||
    !r.reference.trim() ||
    typeof r.text !== "string" ||
    r.text.length > MAX_BIBLE_TEXT ||
    !r.text.trim() ||
    verses.length > MAX_BIBLE_VERSES
  ) {
    return undefined;
  }
  return {
    reference: r.reference,
    text: r.text,
    book_id: bookId,
    chapter,
    verses,
    ...(Number.isSafeInteger(versionId) && versionId > 0 ? { version_id: versionId } : {}),
  };
}

/** Sub-itens de momento/anúncios, saneados na fronteira. */
export function normalizeChildren(raw: unknown): LiturgySubItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: LiturgySubItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const kind = typeof entry.kind === "string" ? entry.kind : "file";
    out.push({
      id: typeof entry.id === "string" && entry.id ? entry.id : newId(),
      title: typeof entry.title === "string" ? entry.title : "",
      kind: kind as LiturgySubItem["kind"],
      ...(typeof entry.seconds === "number" && Number.isFinite(entry.seconds)
        ? { seconds: entry.seconds }
        : {}),
      ...(typeof entry.ref === "string" && entry.ref ? { ref: entry.ref } : {}),
      ...(typeof entry.path === "string" && entry.path ? { path: entry.path } : {}),
    });
  }
  return out;
}

/**
 * Anúncios legados (`anuncios_ids`) viram sub-itens com `ref` na mesma ordem.
 * Ausência do campo (undefined) significa "todos" e continua ausente; uma
 * lista explícita, inclusive vazia, virá filhos explícitos.
 */
function childrenFromAnnouncementIds(raw: unknown): LiturgySubItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: LiturgySubItem[] = [];
  for (const value of raw) {
    const id = typeof value === "string" ? value : String(value ?? "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id: newId(), title: id, kind: "announcements", ref: id });
  }
  return out;
}

const KIND_TO_TIPO: Partial<Record<string, LiturgyItemTypeEnum>> = {
  music: LiturgyItemTypeEnum.MUSICA,
  bible: LiturgyItemTypeEnum.BIBLIA,
  file: LiturgyItemTypeEnum.ARQUIVO,
  image: LiturgyItemTypeEnum.ARQUIVO,
  video: LiturgyItemTypeEnum.ARQUIVO,
  audio: LiturgyItemTypeEnum.ARQUIVO,
  presentation: LiturgyItemTypeEnum.ARQUIVO,
  online_video: LiturgyItemTypeEnum.VIDEO_ONLINE,
  announcements: LiturgyItemTypeEnum.ANUNCIOS,
  note: LiturgyItemTypeEnum.ANOTACAO,
  site: LiturgyItemTypeEnum.SITE,
  overlay: LiturgyItemTypeEnum.OVERLAY,
  scheduled: LiturgyItemTypeEnum.ITENS_AGENDADOS,
  utility: LiturgyItemTypeEnum.UTILITY,
};

/** Normaliza um item já no formato unificado (campos em português). */
function normalizePlainItem(
  r: Record<string, unknown>,
  opts: NormalizeItemOptions = {}
): LiturgyItem {
  const tipoRaw = typeof r.tipo === "string" ? r.tipo : "";
  const declarado = LiturgyItemTypeEnum.fromString(tipoRaw) ?? LiturgyItemTypeEnum.ANOTACAO;

  const id = typeof r.id === "string" && r.id !== "" ? r.id : newId();
  const itemText = typeof r.item === "string" ? r.item : "";
  const blocoId = typeof r.blocoId === "string" ? r.blocoId : undefined;
  const rawTime = typeof r.time === "string" ? lerHorario(r.time) : "";
  const rawTimeMode = r.time_mode === "manual" || r.time_mode === "auto" ? r.time_mode : undefined;
  // Liturgias importadas sem campo `time` (ex.: `.ja`/`.llja` do Classic) costumam
  // trazer o horário no texto do título ("18h55: Cronometro"). Só inferimos quando
  // não há escolha explícita de `time_mode` (um export do Violin com `"auto"` é preservado).
  const inferredTime =
    opts.inferTimeFromTitle && !rawTime && !rawTimeMode && !blocoId
      ? horarioDoTitulo(itemText)
      : "";
  const time = rawTime || inferredTime;
  const timeMode = rawTimeMode ?? (inferredTime ? "manual" : undefined);

  const passage = normalizeBiblePassage(r.bible);
  // Um item "biblia" sem trecho projetável não é Bíblia: vira anotação, em vez
  // de falhar na hora de ir ao ar. O contrário também vale: `bible` só fica no
  // tipo Bíblia.
  const tipo =
    declarado === LiturgyItemTypeEnum.BIBLIA && !passage ? LiturgyItemTypeEnum.ANOTACAO : declarado;
  const bible = tipo === LiturgyItemTypeEnum.BIBLIA ? passage : undefined;
  const item = itemText.trim() !== "" || !bible ? itemText : bible.reference;

  const children =
    normalizeChildren(r.children) ??
    (tipo === LiturgyItemTypeEnum.ANUNCIOS
      ? childrenFromAnnouncementIds((r as { anuncios_ids?: unknown }).anuncios_ids)
      : undefined);

  return {
    id,
    tipo,
    subtipo: typeof r.subtipo === "string" ? r.subtipo : "",
    item,
    subitem: typeof r.subitem === "string" ? r.subitem : "",
    cor: typeof r.cor === "string" && r.cor !== "" ? r.cor : DEFAULT_COLOR,
    duration: Number(r.duration) || 0,
    musica: Number(r.musica) || -1,
    dir: typeof r.dir === "string" ? r.dir : "",
    dir_info: typeof r.dir_info === "string" ? r.dir_info : "E",
    url: typeof r.url === "string" ? r.url : "",
    escolha: r.escolha === true,
    has_instrumental_music: r.has_instrumental_music === true,
    ...(typeof r.id_music === "number" && Number.isFinite(r.id_music)
      ? { id_music: r.id_music }
      : typeof r.id_music === "string" &&
          r.id_music.trim() !== "" &&
          Number.isFinite(Number(r.id_music))
        ? { id_music: Number(r.id_music) }
        : {}),
    ...(typeof r.time === "string" || inferredTime ? { time } : {}),
    ...(timeMode ? { time_mode: timeMode } : {}),
    ...(typeof r.checked === "string" ? { checked: r.checked } : {}),
    ...(blocoId !== undefined ? { blocoId } : {}),
    ...(typeof r.ref_id === "string" ? { ref_id: r.ref_id } : {}),
    ...(typeof r.overlay_id === "string" ? { overlay_id: r.overlay_id } : {}),
    ...(r.overlay_action === "activate" || r.overlay_action === "deactivate"
      ? { overlay_action: r.overlay_action }
      : {}),
    ...(typeof r.linked_overlay_id === "string" ? { linked_overlay_id: r.linked_overlay_id } : {}),
    ...(bible ? { bible } : {}),
    ...(typeof r.subtitle === "string" && r.subtitle.trim() !== "" ? { subtitle: r.subtitle } : {}),
    ...(r.fill === true ? { fill: true } : {}),
    ...(children !== undefined ? { children } : {}),
    // Utilitário: só módulo conhecido, e a configuração passa pelo mesmo filtro do formulário.
    ...(typeof r.util_module === "string" && utilitySpec(r.util_module)
      ? {
          util_module: r.util_module,
          util_config: cleanUtilityConfig(
            r.util_module,
            isRecord(r.util_config) ? (r.util_config as ModuleLaunchConfig) : {}
          ),
          util_autostart: r.util_autostart === true,
        }
      : {}),
  };
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const isFolderPath = (path: string) => /[\\/]$/.test(path);

/**
 * Achata o item legado do programa (`LiturgyItem`, com `liturgyItem` aninhado e
 * os campos duplicados `title`/`plannedMinutes`/`bible`/`folder`/`notes`) no
 * item único. Também aceita o ancestral `source` no lugar de `liturgyItem`.
 */
function flattenProgramItem(r: Record<string, unknown>): LiturgyItem {
  const nestedRaw = isRecord(r.liturgyItem) ? r.liturgyItem : isRecord(r.source) ? r.source : null;
  const kind = typeof r.kind === "string" ? r.kind : "";
  const nested = nestedRaw ? normalizePlainItem(nestedRaw) : null;

  const title =
    typeof r.title === "string"
      ? r.title
      : typeof r.item === "string"
        ? r.item
        : nested?.item || "";

  let tipo: LiturgyItemTypeEnum;
  if (kind === "moment") tipo = LiturgyItemTypeEnum.MOMENTO;
  else if (kind === "folder") tipo = LiturgyItemTypeEnum.ARQUIVO;
  // O `bible` do topo pode sobreviver mesmo que o item aninhado tenha sido
  // invalidado; o `kind` do programa mantém o tipo.
  else if (kind === "bible") tipo = LiturgyItemTypeEnum.BIBLIA;
  else if (nested) tipo = nested.tipo;
  else tipo = KIND_TO_TIPO[kind] ?? LiturgyItemTypeEnum.ANOTACAO;

  const folder = typeof r.folder === "string" ? r.folder : "";
  const dir = kind === "folder" ? folder || nested?.dir || "" : (nested?.dir ?? "");
  const subtipo =
    kind === "folder"
      ? "dir"
      : nested?.subtipo || (tipo === LiturgyItemTypeEnum.ARQUIVO && isFolderPath(dir) ? "dir" : "");
  const duration =
    typeof r.plannedMinutes === "number" && Number.isFinite(r.plannedMinutes)
      ? Math.max(0, Math.round(r.plannedMinutes))
      : (nested?.duration ?? 0);
  const bible = normalizeBiblePassage(r.bible) ?? nested?.bible;
  const finalTipo =
    tipo === LiturgyItemTypeEnum.BIBLIA && !bible ? LiturgyItemTypeEnum.ANOTACAO : tipo;
  const finalBible = finalTipo === LiturgyItemTypeEnum.BIBLIA ? bible : undefined;

  let subitem = nested?.subitem ?? "";
  if (kind === "note") subitem = typeof r.notes === "string" ? r.notes : subitem;
  if (finalBible && !subitem) subitem = finalBible.reference;

  const childrenFromNested =
    nested?.children ??
    (nestedRaw
      ? childrenFromAnnouncementIds((nestedRaw as { anuncios_ids?: unknown }).anuncios_ids)
      : undefined);
  const children =
    normalizeChildren(r.children) ??
    childrenFromNested ??
    (finalTipo === LiturgyItemTypeEnum.ANUNCIOS
      ? childrenFromAnnouncementIds((r as { anuncios_ids?: unknown }).anuncios_ids)
      : undefined);

  const itemTitle =
    title ||
    (finalTipo === LiturgyItemTypeEnum.MOMENTO ? "" : (nested?.item ?? "")) ||
    (kind === "folder" ? baseName(dir) : "") ||
    (finalBible ? finalBible.reference : "");

  const result: LiturgyItem = {
    ...(nested ?? {
      id: "",
      tipo: finalTipo,
      subtipo,
      item: "",
      subitem: "",
      cor: DEFAULT_COLOR,
      duration: 0,
      musica: -1,
      dir: "",
      dir_info: "E",
      url: "",
      escolha: false,
      has_instrumental_music: false,
    }),
    id: typeof r.id === "string" && r.id ? r.id : (nested?.id ?? newId()),
    tipo: finalTipo,
    subtipo,
    item: itemTitle,
    subitem,
    dir,
    duration,
    ...(finalBible ? { bible: finalBible } : {}),
    ...(typeof r.subtitle === "string" && r.subtitle.trim() !== "" ? { subtitle: r.subtitle } : {}),
    ...(r.fill === true ? { fill: true } : {}),
    ...(children !== undefined ? { children } : {}),
  };
  if (!finalBible) delete result.bible;
  // Agenda, marcação e legado pertencem ao dia/programa, não ao item.
  delete result.checked;
  delete result.blocoId;
  if (typeof r.time === "string" && lerHorario(r.time)) {
    result.time = lerHorario(r.time);
    result.time_mode = r.time_mode === "auto" ? "auto" : "manual";
  } else {
    delete result.time;
    delete result.time_mode;
  }
  return result;
}

export interface NormalizeItemOptions {
  /** Infere `time` do título ("18h55: ...") — só para itens crus vindos de importação. */
  inferTimeFromTitle?: boolean;
}

/**
 * Normaliza qualquer forma conhecida de item do culto para o item único:
 * o formato atual, o antigo do programa (`liturgyItem`/`source` aninhado) ou
 * um item cru de importação. `null` quando não é um objeto.
 */
export function normalizeWorshipItem(
  raw: unknown,
  opts: NormalizeItemOptions = {}
): LiturgyItem | null {
  if (!isRecord(raw)) return null;
  const legacyProgram =
    (isRecord(raw.liturgyItem) || isRecord(raw.source)) &&
    typeof raw.kind === "string" &&
    typeof raw.title === "string";
  const needsFlatten =
    legacyProgram ||
    (typeof raw.kind === "string" && typeof raw.title === "string" && !("tipo" in raw)) ||
    (typeof raw.kind === "string" &&
      typeof raw.title === "string" &&
      ("plannedMinutes" in raw || "folder" in raw || "liturgyItem" in raw));
  if (needsFlatten) return flattenProgramItem(raw);
  return normalizePlainItem(raw, opts);
}

/** Converte o array misto de entradas (formato atual ou legado do programa) no modelo unificado. */
export function normalizeWorshipEntries(
  raw: unknown,
  opts: NormalizeItemOptions = {}
): WorshipEntry<LiturgyItem>[] {
  let list = raw;
  if (!Array.isArray(list) && isRecord(list)) {
    const record = list as { entries?: unknown; sessions?: unknown; items?: unknown };
    if (Array.isArray(record.entries)) list = record.entries;
    else if (Array.isArray(record.sessions)) list = record.sessions;
    else if (Array.isArray(record.items)) list = record.items;
  }
  if (!Array.isArray(list)) return [];

  const out: WorshipEntry<LiturgyItem>[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const blockLike =
      isWorshipBlock(entry) ||
      (entry as { kind?: unknown }).kind === "block" ||
      (Array.isArray((entry as { items?: unknown }).items) &&
        !("title" in entry) &&
        !("tipo" in entry));
    if (blockLike) {
      const block = entry as Record<string, unknown> & { items?: unknown[] };
      const items = (Array.isArray(block.items) ? block.items : [])
        .map((item) => normalizeWorshipItem(item, opts))
        .filter((item): item is LiturgyItem => item !== null);
      out.push({
        kind: "block",
        id:
          typeof block.id === "string" && block.id ? block.id : (crypto.randomUUID?.() ?? newId()),
        label: typeof block.label === "string" ? block.label : "",
        ...(typeof block.time === "string" ? { time: block.time } : {}),
        ...(block.time_mode === "manual" || block.time_mode === "auto"
          ? { time_mode: block.time_mode }
          : {}),
        ...(typeof block.cor === "string" ? { cor: block.cor } : {}),
        items,
      });
      continue;
    }
    const item = normalizeWorshipItem(entry, opts);
    if (item) out.push(item);
  }
  return normalizeLiturgyEntries(out);
}

function stripRuntimeItem(item: LiturgyItem): LiturgyItem {
  if (item.checked === undefined && item.blocoId === undefined) return item;
  const copy = { ...item };
  delete copy.checked;
  delete copy.blocoId;
  return copy;
}

/** `checked` e `blocoId` são estado do dia: não vão para biblioteca, programa nem modelo. */
export function stripRuntimeFromEntries(entries: LiturgyEntry[]): LiturgyEntry[] {
  return entries.map((entry) =>
    isWorshipBlock<LiturgyItem>(entry)
      ? { ...entry, items: entry.items.map(stripRuntimeItem) }
      : stripRuntimeItem(entry)
  );
}
