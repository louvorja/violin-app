import { ref } from "vue";
import { cleanUtilityConfig, utilitySpec } from "../utility";
import type { ModuleLaunchConfig } from "@/helpers/ModuleLaunch";
import $docs from "@/helpers/DocStore";
import $liturgy, { toLocalDate } from "@/helpers/Liturgy";
import { DB_TABLE } from "@/constants/DbTables";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { BiblePassage } from "@/types/Bible";
import type { LiturgyLibraryItem } from "@/types/LiturgyLibrary";
import { agendaEntriesParaPersistir, lerHorario } from "../agenda";
import { horarioDoTitulo } from "../titleTime";
import { isCultoBloco } from "@/types/Worship";
import { normalizeLiturgyEntries } from "../entries";
import { DEFAULT_COLOR } from "../item";

const TABLE = DB_TABLE.LITURGY_LIBRARY;
const JA_GROUP_KEY = /^\d+$/;
const HEX_COLOR = /^#[\da-f]{6}$/i;

/**
 * Chaves i18n dos dias da semana, na ordem de `Date.getDay()` (0 = domingo).
 *
 * O import de `.ja` usa esta lista para nomear as liturgias pela POSIÇÃO, e as
 * telas que mostram os dias usam a mesma ordem. Manter uma fonte só evita que
 * "o terceiro dia" signifique coisas diferentes em cada lugar.
 */
export const WEEKDAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

/** Limites do contrato de projeção: o JSON externo não decide o tamanho da tela. */
const MAX_BIBLE_TEXT = 100_000;
const MAX_BIBLE_REFERENCE = 4_096;
const MAX_BIBLE_VERSES = 200;

/** Trecho bíblico vindo de arquivo: só entra se der para projetar sem surpresa. */
function _normalizeBiblePassage(raw: unknown): BiblePassage | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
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

/**
 * Normaliza um item de liturgia importado (JSON externo) para um `LiturgyItem`
 * válido. Itens não-objeto são rejeitados (retorna null); itens com campos
 * faltando são preenchidos com valores padrão seguros. O `tipo` inválido cai
 * para ANOTACAO.
 */
function _normalizeLiturgyItem(raw: unknown): LiturgyItem | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;

  const tipoRaw = typeof r.tipo === "string" ? r.tipo : "";
  const declarado = LiturgyItemTypeEnum.fromString(tipoRaw) ?? LiturgyItemTypeEnum.ANOTACAO;

  const id =
    typeof r.id === "string" && r.id !== ""
      ? r.id
      : (crypto.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

  const itemText = typeof r.item === "string" ? r.item : "";
  const blocoId = typeof r.blocoId === "string" ? r.blocoId : undefined;
  const rawTime = typeof r.time === "string" ? lerHorario(r.time) : "";
  const rawTimeMode = r.time_mode === "manual" || r.time_mode === "auto" ? r.time_mode : undefined;
  // Liturgias importadas sem campo `time` (ex.: `.ja`/`.llja` do Classic) costumam
  // trazer o horário no texto do título ("18h55: Cronometro"). Só inferimos quando
  // não há escolha explícita de `time_mode` (um export do Violin com `"auto"` é preservado).
  const inferredTime = !rawTime && !rawTimeMode && !blocoId ? horarioDoTitulo(itemText) : "";
  const time = rawTime || inferredTime;
  const timeMode = rawTimeMode ?? (inferredTime ? "manual" : undefined);

  const passage = _normalizeBiblePassage(r.bible);
  // Um item "biblia" sem trecho projetável não é Bíblia: vira anotação, em vez
  // de falhar na hora de ir ao ar. O contrário também vale: `bible` só fica no
  // tipo Bíblia.
  const tipo =
    declarado === LiturgyItemTypeEnum.BIBLIA && !passage ? LiturgyItemTypeEnum.ANOTACAO : declarado;
  const bible = tipo === LiturgyItemTypeEnum.BIBLIA ? passage : undefined;
  const item = itemText.trim() !== "" || !bible ? itemText : bible.reference;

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
    // Campos opcionais — preservados se presentes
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
    ...(Array.isArray(r.anuncios_ids)
      ? { anuncios_ids: r.anuncios_ids.filter((id): id is string => typeof id === "string") }
      : {}),
    ...(typeof r.overlay_id === "string" ? { overlay_id: r.overlay_id } : {}),
    ...(r.overlay_action === "activate" || r.overlay_action === "deactivate"
      ? { overlay_action: r.overlay_action }
      : {}),
    ...(typeof r.linked_overlay_id === "string" ? { linked_overlay_id: r.linked_overlay_id } : {}),
    ...(bible ? { bible } : {}),
    // Utilitário: só módulo conhecido, e a configuração passa pelo mesmo filtro do formulário.
    ...(typeof r.util_module === "string" && utilitySpec(r.util_module)
      ? {
          util_module: r.util_module,
          util_config: cleanUtilityConfig(
            r.util_module,
            typeof r.util_config === "object" && r.util_config !== null
              ? (r.util_config as ModuleLaunchConfig)
              : {}
          ),
          util_autostart: r.util_autostart === true,
        }
      : {}),
  };
}

/**
 * Parser mínimo do formato INI do Delphi (`TIniFile`): seções `[Nome]` e
 * pares `chave=valor`, uma seção corrente por vez. Split no primeiro `=`
 * apenas — caminhos de arquivo no `.ja` legado não contêm `=`.
 */
function _parseIniSections(text: string): Record<string, Record<string, string>> {
  const sections: Record<string, Record<string, string>> = {};
  let current: Record<string, string> | null = null;
  // Quem decodificar o arquivo sem tirar o BOM não pode perder a primeira seção.
  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[(.+)\]$/);
    if (sectionMatch) {
      current = {};
      sections[sectionMatch[1]] = current;
      continue;
    }
    if (!current) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    current[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return sections;
}

/**
 * Converte uma cor `TColor` do Delphi (`$00BBGGRR`, hex invertido, sem canal
 * alfa real) para `#RRGGBB`. Ex.: `$004F0000` (a cor padrão do LouvorJA
 * clássico) vira `#00004F` — o mesmo `DEFAULT_COLOR` compartilhado.
 */
function _delphiColorToHex(value: string | undefined): string {
  if (!value || !value.startsWith("$")) return DEFAULT_COLOR;
  const hex = value.slice(1).padStart(8, "0");
  const bb = hex.slice(2, 4);
  const gg = hex.slice(4, 6);
  const rr = hex.slice(6, 8);
  return `#${rr}${gg}${bb}`.toUpperCase();
}

/** Mapeia os campos de uma seção `[item_<id>]` do `.ja` para o formato cru que `_normalizeLiturgyItem` espera. */
function _mapJaItemFields(id: string, fields: Record<string, string>): Record<string, unknown> {
  return {
    id,
    tipo: fields.tipo ?? "",
    subtipo: fields.subtipo ?? "",
    item: fields.item ?? "",
    subitem: fields.subitem ?? "",
    cor: _delphiColorToHex(fields.cor),
    duration: fields.duration ?? fields.duracao ?? 0,
    time: fields.time ?? fields.horario ?? undefined,
    dir: fields.dir ?? "",
    dir_info: fields.dir_info || "E",
    url: fields.url ?? "",
    musica: fields.musica !== undefined ? Number(fields.musica) : -1,
    id_music:
      fields.musica !== undefined &&
      Number.isFinite(Number(fields.musica)) &&
      Number(fields.musica) > 0
        ? Number(fields.musica)
        : undefined,
    escolha: fields.escolha === "1",
    has_instrumental_music: fields.has_instrumental_music === "1" || fields.instrumental === "1",
    checked: fields.checked || undefined,
  };
}

/**
 * Nome para um grupo sem item "categoria" — usa o prefixo de horário do
 * primeiro item (ex.: "18h55: Cronometro" → "Liturgia importada — 18h55"),
 * já que "Liturgia importada 1/2/3" não ajuda a diferenciar duas liturgias
 * de dias distintos no mesmo arquivo.
 */
function _jaFallbackName(firstItem: LiturgyItem | undefined, index: number): string {
  const timeMatch = firstItem?.item.match(/^(\d{1,2}h\d{2})/);
  return timeMatch ? `Liturgia importada — ${timeMatch[1]}` : `Liturgia importada ${index + 1}`;
}

/**
 * Faz o parse de um `liturgia.ja` (formato Delphi, INI; o chamador decodifica
 * o arquivo com `decodeJaText`, que trata Windows-1252 e UTF-8 com BOM). Um `.ja` pode conter mais de uma liturgia salva: a seção
 * `[Geral]` lista uma chave numérica por liturgia, cujo valor é a ordem dos
 * itens (`item_id;item_id;...`). O nome de cada uma vem do primeiro item do
 * tipo "categoria" no grupo, quando existir — mas o IMPORT do app não usa esse
 * nome: `useLiturgyImport` renomeia pela posição (1ª = sábado, 2ª = domingo).
 * Este nome aqui serve para inspecionar o formato.
 */
export function parseJaImport(text: string): { name: string; items: LiturgyEntry[] }[] | null {
  const sections = _parseIniSections(text);
  const geral = sections["Geral"];
  if (!geral) return null;

  const groupKeys = Object.keys(geral)
    .filter((k) => JA_GROUP_KEY.test(k))
    .sort((a, b) => Number(a) - Number(b));
  if (groupKeys.length === 0) return null;

  const liturgies: { name: string; items: LiturgyEntry[] }[] = [];
  groupKeys.forEach((key, index) => {
    const ids = geral[key]
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    const rawItems = ids
      .map((id) => (sections[id] ? _mapJaItemFields(id, sections[id]) : null))
      .filter((i): i is Record<string, unknown> => i !== null);
    const flatItems = rawItems
      .map(_normalizeLiturgyItem)
      .filter((i): i is LiturgyItem => i !== null);
    if (flatItems.length === 0) return;
    // No `.ja` a categoria abre uma seção e os itens seguintes (sem `blocoId`
    // no arquivo) pertencem a ela até a próxima categoria.
    const entries: LiturgyEntry[] = [];
    let currentBlock: LiturgyEntry | null = null;
    for (const item of flatItems) {
      if (item.tipo === LiturgyItemTypeEnum.BLOCO) {
        const normalized = normalizeLiturgyEntries([item])[0];
        currentBlock = normalized;
        if (isCultoBloco(normalized)) normalized.items = [];
        entries.push(currentBlock);
      } else if (currentBlock && isCultoBloco<LiturgyItem>(currentBlock)) {
        const { blocoId: _ignored, ...rest } = item;
        currentBlock.items.push(rest as LiturgyItem);
      } else {
        entries.push(item);
      }
    }

    const firstBlock = entries.find((entry) => isCultoBloco(entry));
    const rawFirstBlock = flatItems.find((i) => i.tipo === LiturgyItemTypeEnum.BLOCO);
    const name =
      (isCultoBloco(firstBlock) ? firstBlock.label.trim() : "") ||
      rawFirstBlock?.item.trim() ||
      _jaFallbackName(flatItems[0], index);
    liturgies.push({ name, items: entries });
  });

  return liturgies.length > 0 ? liturgies : null;
}

function normalizeLibraryItem(item: LiturgyLibraryItem): LiturgyLibraryItem {
  return { ...item, items: normalizeLiturgyEntries(item.items) };
}

/** Normaliza um array importado (itens novos/legados) validando cada item. */
function normalizeImportedEntries(raw: unknown[]): LiturgyEntry[] {
  const rawEntries: unknown[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    if (isCultoBloco(entry)) {
      const block = entry as {
        kind: "block";
        id?: unknown;
        label?: unknown;
        time?: unknown;
        time_mode?: unknown;
        cor?: unknown;
        items?: unknown;
      };
      const normalizedItems = (Array.isArray(block.items) ? block.items : [])
        .map(_normalizeLiturgyItem)
        .filter((item): item is LiturgyItem => item !== null);
      rawEntries.push({
        ...(entry as object),
        kind: "block",
        items: normalizedItems,
      });
    } else {
      const item = _normalizeLiturgyItem(entry);
      if (item) rawEntries.push(item);
    }
  }
  return normalizeLiturgyEntries(rawEntries);
}

export function useLiturgyLibrary() {
  const loading = ref(false);

  async function list(filter?: string): Promise<LiturgyLibraryItem[]> {
    loading.value = true;
    try {
      const all = (await $docs.getAll<LiturgyLibraryItem>(TABLE)).map(normalizeLibraryItem);
      if (filter) {
        const q = filter.toLowerCase();
        return all.filter((i) => i.name.toLowerCase().includes(q));
      }
      return all.sort((a, b) => a.name.localeCompare(b.name));
    } finally {
      loading.value = false;
    }
  }

  async function get(id: string): Promise<LiturgyLibraryItem | undefined> {
    const item = await $docs.get<LiturgyLibraryItem>(TABLE, id);
    return item ? normalizeLibraryItem(item) : undefined;
  }

  async function getByName(name: string): Promise<LiturgyLibraryItem | undefined> {
    const all = (await $docs.getAll<LiturgyLibraryItem>(TABLE)).map(normalizeLibraryItem);
    return all.find((i) => i.name.toLowerCase() === name.toLowerCase());
  }

  async function save(
    data: Partial<LiturgyLibraryItem> & { name: string; items: LiturgyLibraryItem["items"] }
  ): Promise<LiturgyLibraryItem> {
    const cleanData = JSON.parse(
      JSON.stringify({
        ...data,
        items: agendaEntriesParaPersistir(normalizeLiturgyEntries(data.items)),
      })
    ) as typeof data;
    const now = new Date().toISOString();

    if (cleanData.id) {
      const existing = await get(cleanData.id);
      if (!existing) throw new Error(`Liturgia #${cleanData.id} não encontrada`);
      const updated: LiturgyLibraryItem = {
        ...existing,
        name: cleanData.name,
        color: cleanData.color ?? existing.color,
        items: cleanData.items,
        binding: cleanData.binding !== undefined ? cleanData.binding : existing.binding,
        updatedAt: now,
      };
      await $docs.put(TABLE, updated);
      return updated;
    }

    const item: LiturgyLibraryItem = {
      id: crypto.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      name: cleanData.name,
      color: cleanData.color ?? "#00004F",
      items: cleanData.items,
      binding: cleanData.binding ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await $docs.put(TABLE, item);
    return item;
  }

  async function remove(id: string): Promise<void> {
    await $docs.del(TABLE, id);
    $liturgy.clearLibraryReferences(id);
  }

  function parseImport(
    json: string
  ): { name: string; color?: string; items: LiturgyEntry[] } | null {
    try {
      const data = JSON.parse(json);
      if (data && typeof data.name === "string" && Array.isArray(data.items)) {
        const rawItems = data.items as unknown[];
        const items = normalizeImportedEntries(rawItems);
        // Se o arquivo tinha itens mas nenhum foi válido, rejeita o import inteiro.
        if (rawItems.length > 0 && items.length === 0) return null;
        const color =
          typeof data.color === "string" && HEX_COLOR.test(data.color) ? data.color : undefined;
        return { name: data.name, ...(color ? { color } : {}), items };
      }
      return null;
    } catch {
      return null;
    }
  }

  async function bindingMatches(item: LiturgyLibraryItem, date: Date): Promise<boolean> {
    if (!item.binding) return false;
    const { type, value } = item.binding;
    if (type === "day_of_week") {
      return String(date.getDay()) === value;
    }
    if (type === "date") {
      return toLocalDate(date) === value;
    }
    if (type === "thirteenth_sabbath") {
      return $liturgy.isDecimoTerceiroSabado(date);
    }
    return false;
  }

  return {
    loading,
    list,
    get,
    getByName,
    save,
    remove,
    parseImport,
    bindingMatches,
  };
}
