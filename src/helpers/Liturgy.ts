/** @category deve-virar-composable — Usa UserData + AppData (Pinia); requer renderer. */
import $userdata from "@/helpers/UserData";
import $dev from "@/helpers/Dev";
import { findCatalogMusic } from "@/helpers/CatalogMusic";
import DateTime from "@/helpers/DateTime";
import ScheduledStore from "@/helpers/ScheduledStore";
import { KEYS } from "@/constants/UserDataKeys";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { isCultoBloco } from "@/types/Worship";
import type {
  LiturgyBlock,
  LiturgyEntry,
  LiturgyItem,
  ScheduledCategory,
  ScheduledItem,
} from "@/types/Liturgy";
import { ICONS } from "@/config/Icons";
import { utilitySpec } from "@/modules/liturgy/utility";
import { DEFAULT_COLOR, KIND_ICONS, kindOf } from "@/modules/liturgy/item";
import {
  findLiturgyItem,
  flattenLiturgyItems,
  legacyFlatLiturgyEntries,
  normalizeLiturgyEntries,
} from "@/modules/liturgy/entries";

/** Formata Date → "YYYY-MM-DD" no fuso local (evita o bug do toISOString em UTC). */
export function toLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Minutos que a versão ocupa na agenda; null quando o catálogo não traz a duração. */
export function musicDurationMinutes(
  music: Record<string, unknown>,
  version: string
): number | null {
  const useInstrumental = version === "pb" || version === "audio_pb";
  const time = (
    useInstrumental
      ? music.instrumental_duration || music.duration
      : music.duration || music.instrumental_duration
  ) as string | undefined;
  if (!time) return null;
  return Math.ceil(DateTime.toNumber(time) / 60);
}

function uid(prefix = "item_"): string {
  const d = new Date();
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  const stamp =
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds()) +
    pad(d.getMilliseconds(), 3);
  return prefix + stamp + Math.floor(Math.random() * 1000);
}

function todayStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function todayDayIndex(): number {
  return new Date().getDay();
}

function clampDay(i: number): number {
  const n = Number(i);
  if (!Number.isFinite(n)) return todayDayIndex();
  return Math.max(0, Math.min(6, Math.floor(n)));
}

function _dayKey(day: number): string {
  return `${KEYS.MODULES.LITURGY.DAYS}.${clampDay(day)}`;
}

function iconForItem(item: LiturgyItem): string {
  if (item.tipo === LiturgyItemTypeEnum.UTILITY) {
    return utilitySpec(item.util_module)?.icon || ICONS.MODULES.TIMER;
  }
  if (item.tipo === LiturgyItemTypeEnum.ARQUIVO && item.subtipo === "dir") {
    return KIND_ICONS.folder;
  }
  if (item.tipo === LiturgyItemTypeEnum.BG_PROJECTION) {
    return ICONS.MODULES.BACKGROUND_PROJECTION;
  }
  if (item.tipo === LiturgyItemTypeEnum.MEDIA_LIBRARY) {
    if (item.subtipo === "pdf") return ICONS.UI.FILE_PDF;
    if (item.subtipo === "audio") return ICONS.MEDIA.AUDIO;
    if (item.subtipo !== "image" && item.subtipo !== "video") return ICONS.MEDIA.LIBRARY;
  }
  if (item.tipo === LiturgyItemTypeEnum.BLOCO) return ICONS.UI.DASHBOARD;
  return KIND_ICONS[kindOf(item)] || ICONS.UI.DOT;
}

export default {
  getActiveDay(): number {
    const stored = $userdata.get<number>(KEYS.MODULES.LITURGY.ACTIVE_DAY, null);
    if (stored == null) return todayDayIndex();
    return clampDay(stored);
  },

  /** Data (Date) do dia ativo na semana vigente. Ex.: se hoje é dom e o dia
   *  ativo é sáb, retorna a data do sábado desta semana. */
  getActiveDate(): Date {
    const today = new Date();
    const todayDow = today.getDay();
    const activeDow = this.getActiveDay();
    const diff = activeDow - todayDow;
    const target = new Date(today);
    target.setDate(today.getDate() + diff);
    return target;
  },

  setActiveDay(day: number): void {
    $userdata.set(KEYS.MODULES.LITURGY.ACTIVE_DAY, clampDay(day));
  },

  async migrate(): Promise<boolean> {
    let migrated = false;

    const legacyItems = $userdata.get<unknown>(KEYS.MODULES.LITURGY.LEGACY_ITEMS, null);
    if (Array.isArray(legacyItems) && legacyItems.length > 0) {
      await new Promise((r) => setTimeout(r, 0));
      const today = todayDayIndex();
      const existing = $userdata.get<LiturgyItem[] | null>(_dayKey(today), null);
      if (!existing || existing.length === 0) {
        $userdata.set(_dayKey(today), legacyItems as LiturgyItem[]);
        $dev.write("liturgy:migrate legacy items → day", today);
      }
      $userdata.set(KEYS.MODULES.LITURGY.LEGACY_ITEMS, []);
      migrated = true;
    }

    const weeks = $userdata.get<Record<string, LiturgyItem[]> | null>(
      KEYS.MODULES.LITURGY.LEGACY_WEEKS,
      null
    );
    if (weeks && typeof weeks === "object") {
      const keys = Object.keys(weeks);
      if (keys.length > 0) {
        await new Promise((r) => setTimeout(r, 0));
        const activeWeek =
          $userdata.get<string | null>(KEYS.MODULES.LITURGY.LEGACY_ACTIVE_WEEK, null) || keys[0];
        const items = weeks[activeWeek];
        if (Array.isArray(items) && items.length > 0) {
          const today = todayDayIndex();
          const existing = $userdata.get<LiturgyItem[] | null>(_dayKey(today), null);
          if (!existing || existing.length === 0) {
            $userdata.set(_dayKey(today), items);
            $dev.write(
              `liturgy:migrate week ${activeWeek} → day`,
              today,
              `(${items.length} itens)`
            );
          }
        }
        $userdata.set(KEYS.MODULES.LITURGY.LEGACY_WEEKS, {});
        $userdata.set(KEYS.MODULES.LITURGY.LEGACY_ACTIVE_WEEK, null);
        $userdata.set(KEYS.MODULES.LITURGY.LEGACY_WEEKDAY_NOTES, {});
        migrated = true;
      }
    }

    for (let d = 0; d <= 6; d++) {
      const raw = $userdata.get<unknown>(_dayKey(d), null);
      if (!Array.isArray(raw) || raw.length === 0) continue;
      const entries = normalizeLiturgyEntries(raw);
      let dirty = false;
      const repairItems = (items: LiturgyItem[]) =>
        items.map((it) => {
          if (it && (it.id == null || it.id === "")) {
            dirty = true;
            return { ...it, id: uid() };
          }
          return it;
        });
      const repairedEntries: LiturgyEntry[] = entries.map((entry) => {
        if (isCultoBloco<LiturgyItem>(entry)) {
          if (!entry.id) {
            dirty = true;
            return { ...entry, id: uid() };
          }
          return { ...entry, items: repairItems(entry.items) };
        }
        return repairItems([entry])[0];
      });
      if (dirty || JSON.stringify(repairedEntries) !== JSON.stringify(raw)) {
        $userdata.set(_dayKey(d), repairedEntries);
        if (dirty) $dev.write(`liturgy:repair-ids day ${d}`, repairedEntries.length);
        migrated = true;
      }
    }

    return migrated;
  },

  /** Array misto normalizado: blocos (objetos) e itens soltos. */
  entries(day?: number): LiturgyEntry[] {
    const d = day == null ? this.getActiveDay() : clampDay(day);
    return normalizeLiturgyEntries($userdata.get<unknown>(_dayKey(d), []));
  },

  /**
   * Projeção plana legada (`BLOCO` + `blocoId`) para quem ainda lê a lista
   * como antes (testes, integrações). O armazenamento e o módulo usam `entries`.
   */
  list(day?: number): LiturgyItem[] {
    return legacyFlatLiturgyEntries(this.entries(day));
  },

  set(entries: LiturgyEntry[] | LiturgyItem[], day?: number): void {
    const d = day == null ? this.getActiveDay() : clampDay(day);
    $userdata.set(_dayKey(d), normalizeLiturgyEntries(entries));
  },

  setEntries(entries: LiturgyEntry[], day?: number): void {
    this.set(entries, day);
  },

  get(id: string, day?: number): LiturgyItem | null {
    const d = day == null ? this.getActiveDay() : clampDay(day);
    return findLiturgyItem(this.entries(d), id);
  },

  getBlock(id: string, day?: number): LiturgyBlock | null {
    const d = day == null ? this.getActiveDay() : clampDay(day);
    return (
      this.entries(d).find(
        (entry): entry is LiturgyBlock => isCultoBloco(entry) && entry.id === id
      ) ?? null
    );
  },

  /**
   * Item vindo de um **comando remoto** (`POST /api/liturgy-execute`).
   *
   * A rota `GET /api/liturgy` resolve o dia como **hoje** e só cai no dia
   * ativo se hoje estiver vazio — mas o `ACTIVE_DAY` só é sincronizado para
   * hoje quando o módulo de liturgia **abre** (`useLiturgyPersistence`),
   * então antes disso ele aponta para o dia da última sessão e o item não é
   * encontrado. Por isso: primeiro o dia que o cliente exibiu (`day`), depois
   * o mesmo par da rota — hoje, depois o dia ativo.
   */
  getFromCommand(id: string, day?: number): LiturgyItem | null {
    if (day != null && Number.isInteger(day) && day >= 0 && day <= 6) {
      const explicit = this.get(id, day);
      if (explicit) return explicit;
    }
    const hoje = todayDayIndex();
    return this.get(id, hoje) ?? this.get(id);
  },

  add(item: Partial<LiturgyItem>, day?: number): LiturgyItem {
    const entries = [...this.entries(day)];
    const merged: LiturgyItem = {
      id: uid(),
      tipo: LiturgyItemTypeEnum.ANOTACAO,
      subtipo: "",
      item: "",
      subitem: "",
      cor: DEFAULT_COLOR,
      checked: "",
      duration: 0,
      musica: 0,
      dir: "",
      dir_info: "",
      url: "",
      escolha: false,
      has_instrumental_music: false,
      ...item,
    };
    if (!merged.id) merged.id = uid();
    entries.push(merged);
    this.set(entries, day);
    $dev.write("liturgy:add", merged.item || merged.tipo);
    return merged;
  },

  insert(item: Partial<LiturgyItem>, day: number, index: number): LiturgyItem {
    const entries = [...this.entries(day)];

    const merged: LiturgyItem = {
      id: uid(),
      tipo: LiturgyItemTypeEnum.ANOTACAO,
      subtipo: "",
      item: "",
      subitem: "",
      cor: DEFAULT_COLOR,
      checked: "",
      duration: 0,
      musica: 0,
      dir: "",
      dir_info: "",
      url: "",
      escolha: false,
      has_instrumental_music: false,
      ...item,
    };
    if (!merged.id) merged.id = uid();

    const targetIndex = Math.max(0, Math.min(index, entries.length));
    entries.splice(targetIndex, 0, merged);
    this.set(entries, day);

    $dev.write("liturgy:insert", merged.item || merged.tipo, `index=${targetIndex}`);

    return merged;
  },

  update(id: string, patch: Partial<LiturgyItem>, day?: number): void {
    this.set(
      this.entries(day).map((entry) => {
        if (isCultoBloco<LiturgyItem>(entry)) {
          return {
            ...entry,
            items: entry.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
          };
        }
        return entry.id === id ? { ...entry, ...patch } : entry;
      }),
      day
    );
  },

  updateBlock(
    id: string,
    patch: Partial<Omit<LiturgyBlock, "kind" | "id" | "items">>,
    day?: number
  ): void {
    this.set(
      this.entries(day).map((entry) =>
        isCultoBloco<LiturgyBlock>(entry) && entry.id === id ? { ...entry, ...patch } : entry
      ),
      day
    );
  },

  remove(id: string, day?: number): void {
    this.set(
      this.entries(day)
        .filter((entry) => !(isCultoBloco(entry) && entry.id === id))
        .map((entry) => {
          if (!isCultoBloco<LiturgyItem>(entry)) {
            return entry.id === id ? null : entry;
          }
          return {
            ...entry,
            items: entry.items.filter((item) => item.id !== id),
          };
        })
        .filter((entry): entry is LiturgyEntry => entry !== null),
      day
    );
  },

  reorder(entries: LiturgyEntry[], day?: number): void {
    this.set([...entries], day);
  },

  clear(day?: number): void {
    this.set([], day);
  },

  toggleChecked(id: string, day?: number): void {
    const item = this.get(id, day);
    if (!item) return;
    const today = todayStamp();
    this.update(id, { checked: item.checked === today ? "" : today }, day);
  },

  isCheckedToday(item: LiturgyItem): boolean {
    return !!(item?.checked && item.checked === todayStamp());
  },

  getDayNote(day: number): string {
    return $userdata.get<string>(
      `${KEYS.MODULES.LITURGY.DAY_NOTES}.${clampDay(day)}`,
      ""
    ) as string;
  },

  setDayNote(day: number, html: string): void {
    $userdata.set(`${KEYS.MODULES.LITURGY.DAY_NOTES}.${clampDay(day)}`, html ?? "");
  },

  addAnnotation(title: string, text: string, cor = DEFAULT_COLOR, day?: number): LiturgyItem {
    return this.add(
      { tipo: LiturgyItemTypeEnum.ANOTACAO, item: title, subitem: text || "", cor },
      day
    );
  },

  addBloco(name: string, cor = DEFAULT_COLOR, day?: number): LiturgyBlock {
    const entries = [...this.entries(day)];
    const block: LiturgyBlock = {
      kind: "block",
      id: uid("bloco_"),
      label: name,
      cor,
      time_mode: "auto",
      items: [],
    };
    entries.push(block);
    this.set(entries, day);
    $dev.write("liturgy:add-bloco", name);
    return block;
  },

  /** Itens na ordem visual, sem os contêineres de bloco. */
  flatItems(day?: number): LiturgyItem[] {
    return flattenLiturgyItems(this.entries(day));
  },

  addFile(
    title: string,
    dir: string,
    dirInfo = "E",
    cor = DEFAULT_COLOR,
    day?: number
  ): LiturgyItem {
    const isFolder = dir.endsWith("/") || dir.endsWith("\\");
    return this.add(
      {
        tipo: LiturgyItemTypeEnum.ARQUIVO,
        item: title,
        subitem: (isFolder ? "Pasta " : "Arquivo ") + dir,
        subtipo: isFolder ? "dir" : "arq",
        dir,
        dir_info: dirInfo,
        cor,
      },
      day
    );
  },

  addSite(title: string, url: string, cor = DEFAULT_COLOR, day?: number): LiturgyItem {
    const validUrl = this.validateUrl(url);
    return this.add(
      {
        tipo: LiturgyItemTypeEnum.SITE,
        item: title,
        subitem: "Site " + validUrl,
        url: validUrl,
        cor,
      },
      day
    );
  },

  async addMusic(
    id_music: number,
    name: string,
    has_instrumental_music = false,
    cor = DEFAULT_COLOR,
    day?: number,
    musicSubtitle = ""
  ): Promise<LiturgyItem> {
    // A versão é escolhida na hora de tocar; a agenda conta a cantada, como o formulário.
    const music = await findCatalogMusic(id_music);
    const duration = (music && musicDurationMinutes(music, "sung")) || 0;
    return this.add(
      {
        tipo: LiturgyItemTypeEnum.MUSICA,
        item: name || `Música ${id_music}`,
        subitem: musicSubtitle || "Música " + (name || `#${id_music}`),
        musica: id_music,
        escolha: false,
        subtipo: has_instrumental_music ? "ja" : "div",
        has_instrumental_music: !!has_instrumental_music,
        id_music,
        cor,
        duration,
      } as Partial<LiturgyItem>,
      day
    );
  },

  addMusicChoice(cor = DEFAULT_COLOR, day?: number): LiturgyItem {
    return this.add(
      {
        tipo: LiturgyItemTypeEnum.MUSICA,
        item: "Clique para escolher a música",
        subitem: "Clique para escolher a música",
        musica: -1,
        escolha: true,
        subtipo: "escolha",
        cor,
      } as Partial<LiturgyItem>,
      day
    );
  },

  addScheduledItem(
    categoriaId: string,
    categoriaNome: string,
    cor = DEFAULT_COLOR,
    day?: number
  ): LiturgyItem {
    return this.add(
      {
        tipo: LiturgyItemTypeEnum.ITENS_AGENDADOS,
        item: categoriaNome,
        subitem: "",
        ref_id: categoriaId,
        cor,
      } as Partial<LiturgyItem>,
      day
    );
  },

  validateUrl(url: string): string {
    if (!url) return "";
    if (!url.startsWith("http://") && !url.startsWith("https://") && !url.startsWith("ftp://")) {
      return "http://" + url;
    }
    return url;
  },

  // ── Itens agendados: persistidos no IndexedDB via ScheduledStore ──

  scheduledCategories(): ScheduledCategory[] {
    return ScheduledStore.categories();
  },

  setScheduledCategories(list: ScheduledCategory[]): void {
    // Substituição completa (usada pela importação/exportação): remove apenas
    // categorias que saíram e salva as novas, preservando os itens agendados.
    const nextIds = new Set(list.map((c) => String(c.id)));
    const removed = ScheduledStore.categories().filter((c) => !nextIds.has(String(c.id)));
    void Promise.all(removed.map((c) => ScheduledStore.deleteCategory(c.id))).then(async () => {
      for (const c of list) await ScheduledStore.saveCategory(c);
    });
  },

  addScheduledCategory(nome: string): string {
    const id = uid("cat_");
    void ScheduledStore.saveCategory({ id, nome } as ScheduledCategory);
    return id;
  },

  updateScheduledCategory(id: string | number, patch: Partial<ScheduledCategory>): void {
    const cat = this.scheduledCategories().find((c) => String(c.id) === String(id));
    if (cat) void ScheduledStore.saveCategory({ ...cat, ...patch });
  },

  removeScheduledCategory(id: string | number): void {
    void ScheduledStore.deleteCategory(id);
  },

  scheduledItems(): ScheduledItem[] {
    return ScheduledStore.items();
  },

  setScheduledItems(list: ScheduledItem[]): void {
    void Promise.all([
      ...this.scheduledItems().map((i) => ScheduledStore.deleteItem(i.id as string)),
    ]).then(async () => {
      for (const i of list) await ScheduledStore.saveItem(i);
    });
  },

  addScheduledItemEntry(
    categoria: string,
    data: string,
    nome: string,
    arquivo: string,
    arquivoInfo = "E",
    duracao?: number
  ): string {
    const id = uid("sch_");
    const entry: ScheduledItem = {
      id,
      categoria,
      data,
      nome:
        nome ||
        (arquivo
          ? arquivo
              .split(/[\\/]/)
              .pop()
              ?.replace(/\.[^.]+$/, "") || ""
          : ""),
      arquivo: arquivo || "",
      arquivo_info: arquivoInfo,
      ...(duracao != null ? { duracao } : {}),
    };
    void ScheduledStore.saveItem(entry);
    return id;
  },

  updateScheduledItemEntry(id: string | number, patch: Partial<ScheduledItem>): void {
    const cur = this.scheduledItems().find((i) => String(i.id) === String(id));
    if (cur) void ScheduledStore.saveItem({ ...cur, ...patch });
  },

  removeScheduledItemEntry(id: string | number): void {
    void ScheduledStore.deleteItem(id);
  },

  findScheduledForToday(
    categoriaId: string | number,
    date = new Date()
  ): ScheduledItem | undefined {
    const iso = toLocalDate(date);
    const catStr = String(categoriaId);
    const all = this.scheduledItems().filter((i) => String(i.categoria) === catStr);
    return all.find((i) => i.data === iso);
  },

  getCurrentLiturgyId(): string | null {
    return $userdata.get<string>(KEYS.MODULES.LITURGY.CURRENT_LITURGY_ID, null);
  },

  setCurrentLiturgyId(id: string | null): void {
    $userdata.set(KEYS.MODULES.LITURGY.CURRENT_LITURGY_ID, id);
  },

  getDayLiturgyId(day: number): string | null {
    const map = $userdata.get<Record<number, string>>(
      KEYS.MODULES.LITURGY.DAY_LITURGIES,
      {}
    ) as Record<number, string>;
    return map[clampDay(day)] ?? null;
  },

  setDayLiturgyId(day: number, id: string | null): void {
    const map = {
      ...($userdata.get<Record<number, string>>(KEYS.MODULES.LITURGY.DAY_LITURGIES, {}) as Record<
        number,
        string
      >),
    };
    if (id) {
      map[clampDay(day)] = id;
    } else {
      delete map[clampDay(day)];
    }
    $userdata.set(KEYS.MODULES.LITURGY.DAY_LITURGIES, map);
  },

  /** Desvincula um registro da biblioteca, preservando os itens de cada dia. */
  clearLibraryReferences(id: string): void {
    const map = $userdata.get<Record<number, string>>(KEYS.MODULES.LITURGY.DAY_LITURGIES, {}) ?? {};
    const remaining = Object.fromEntries(Object.entries(map).filter(([, value]) => value !== id));
    $userdata.set(KEYS.MODULES.LITURGY.DAY_LITURGIES, remaining);
    if (this.getCurrentLiturgyId() === id) this.setCurrentLiturgyId(null);
  },

  isDecimoTerceiroSabado(date: Date): boolean {
    if (date.getDay() !== 6) return false;

    const year = date.getFullYear();
    const month = date.getMonth();
    const quarterEndMonth = Math.floor(month / 3) * 3 + 2;

    const lastDay = new Date(year, quarterEndMonth + 1, 0);
    while (lastDay.getDay() !== 6) {
      lastDay.setDate(lastDay.getDate() - 1);
    }

    return (
      date.getFullYear() === lastDay.getFullYear() &&
      date.getMonth() === lastDay.getMonth() &&
      date.getDate() === lastDay.getDate()
    );
  },

  iconForItem,
};
