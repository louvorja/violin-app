import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { newWorshipDocId, type LiturgyBinding } from "@/types/WorshipDoc";
import { ref } from "vue";
import $liturgy, { toLocalDate } from "@/helpers/Liturgy";
import { removeChurchProgramFile } from "@/helpers/ChurchPrograms";
import {
  getLiturgyDoc,
  getWorshipDoc,
  libraryDocs,
  liturgies,
  removeWorshipDoc,
  saveWorshipDocNow,
} from "@/helpers/WorshipDocs";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import type { LiturgyLibraryItem, WorshipLibraryItem } from "@/types/LiturgyLibrary";

import { normalizeWorshipEntries, normalizeWorshipItem } from "../itemNormalize";
import { agendaEntriesParaPersistir } from "../agenda";

import { normalizeLiturgyEntries } from "../entries";
import { DEFAULT_COLOR } from "../item";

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

/** Mapeia os campos de uma seção `[item_<id>]` do `.ja` para o formato cru que `normalizeWorshipItem` espera. */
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
      .map((item) => normalizeWorshipItem(item, { inferTimeFromTitle: true }))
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
        if (isWorshipBlock(normalized)) normalized.items = [];
        entries.push(currentBlock);
      } else if (currentBlock && isWorshipBlock<LiturgyItem>(currentBlock)) {
        const { blocoId: _ignored, ...rest } = item;
        currentBlock.items.push(rest as LiturgyItem);
      } else {
        entries.push(item);
      }
    }

    const firstBlock = entries.find((entry) => isWorshipBlock(entry));
    const rawFirstBlock = flatItems.find((i) => i.tipo === LiturgyItemTypeEnum.BLOCO);
    const name =
      (isWorshipBlock(firstBlock) ? firstBlock.label.trim() : "") ||
      rawFirstBlock?.item.trim() ||
      _jaFallbackName(flatItems[0], index);
    liturgies.push({ name, items: entries });
  });

  return liturgies.length > 0 ? liturgies : null;
}

function normalizeImportedEntries(raw: unknown[]): LiturgyEntry[] {
  return normalizeWorshipEntries(raw, { inferTimeFromTitle: true }) as LiturgyEntry[];
}

export function useLiturgyLibrary() {
  const loading = ref(false);

  async function list(filter?: string): Promise<LiturgyLibraryItem[]> {
    loading.value = true;
    try {
      const all = liturgies();
      if (filter) {
        const q = filter.toLowerCase();
        return all.filter((i) => i.name.toLowerCase().includes(q));
      }
      return [...all].sort((a, b) => a.name.localeCompare(b.name));
    } finally {
      loading.value = false;
    }
  }

  /** Liturgias e programas de biblioteca, para o seletor misto. */
  async function listAll(filter?: string): Promise<WorshipLibraryItem[]> {
    loading.value = true;
    try {
      const all = libraryDocs();
      if (filter) {
        const q = filter.trim().toLowerCase();
        return all.filter((i) => {
          const date = i.kind === "program" ? i.date : "";
          return `${i.name} ${date}`.toLowerCase().includes(q);
        });
      }
      return [...all].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "liturgy" ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    } finally {
      loading.value = false;
    }
  }

  async function get(id: string): Promise<WorshipLibraryItem | undefined> {
    return getWorshipDoc(id);
  }

  async function getByName(name: string): Promise<LiturgyLibraryItem | undefined> {
    const lowered = name.toLowerCase();
    return liturgies().find((i) => i.name.toLowerCase() === lowered);
  }

  /** Nome já usado por qualquer documento da biblioteca (liturgia ou programa). */
  async function getByNameAny(name: string): Promise<WorshipLibraryItem | undefined> {
    const lowered = name.toLowerCase();
    const all = libraryDocs();
    return (
      all.find((i) => i.kind === "liturgy" && i.name.toLowerCase() === lowered) ??
      all.find((i) => i.kind === "program" && i.name.toLowerCase() === lowered)
    );
  }

  /** Atualiza nome/cor/vínculo de uma liturgia ou programa, preservando o resto. */
  async function updateMeta(
    id: string,
    meta: { name: string; color: string; binding: LiturgyBinding | null }
  ): Promise<WorshipLibraryItem> {
    const existing = getWorshipDoc(id);
    if (!existing) throw new Error(`Documento #${id} não encontrado`);
    const updated: WorshipLibraryItem = {
      ...existing,
      name: meta.name,
      color: meta.color,
      binding: meta.binding,
      updatedAt: new Date().toISOString(),
    };
    return (await saveWorshipDocNow(updated)) as WorshipLibraryItem;
  }

  async function save(
    data: Partial<LiturgyLibraryItem> & { name: string; entries: LiturgyLibraryItem["entries"] }
  ): Promise<LiturgyLibraryItem> {
    const cleanData = JSON.parse(
      JSON.stringify({
        ...data,
        entries: agendaEntriesParaPersistir(normalizeLiturgyEntries(data.entries)),
      })
    ) as typeof data;
    const now = new Date().toISOString();

    if (cleanData.id) {
      const existing = getLiturgyDoc(cleanData.id);
      if (!existing) throw new Error(`Liturgia #${cleanData.id} não encontrada`);
      const updated: LiturgyLibraryItem = {
        ...existing,
        name: cleanData.name,
        color: cleanData.color ?? existing.color,
        entries: cleanData.entries,
        binding: cleanData.binding !== undefined ? cleanData.binding : existing.binding,
        updatedAt: now,
      };
      return await saveWorshipDocNow(updated);
    }

    const item: LiturgyLibraryItem = {
      id: newWorshipDocId(),
      kind: "liturgy",
      name: cleanData.name,
      color: cleanData.color ?? "#00004F",
      entries: cleanData.entries,
      binding: cleanData.binding ?? null,
      createdAt: now,
      updatedAt: now,
    };
    return await saveWorshipDocNow(item);
  }

  async function remove(id: string): Promise<void> {
    const doc = getWorshipDoc(id);
    await removeWorshipDoc(id);
    if (doc?.kind === "program") {
      await removeChurchProgramFile(doc.date);
      return;
    }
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
    listAll,
    get,
    getByName,
    getByNameAny,
    updateMeta,
    save,
    remove,
    parseImport,
    bindingMatches,
  };
}
