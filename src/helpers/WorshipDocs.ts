import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { WorshipEntry } from "@/types/WorshipBlock";
import { META_DOC_ID, SCHEMA_VERSION, dayDocId, isUuid, modelDocId, newWorshipDocId, type DayDoc, type LiturgyDoc, type LiturgyDocBase, type MetaDoc, type ModelDoc, type ProgramDoc, type WorshipDoc } from "@/types/WorshipDoc";
/**
 * Store único dos documentos do culto.
 *
 * A biblioteca de liturgias, os dias da semana, os programas do Modo
 * apresentação e os modelos de culto moram todos na coleção
 * `DB_TABLE.LITURGY_LIBRARY`, discriminados por `kind`. A coleção antiga de
 * cada um é lida uma vez na inicialização e migrada para cá; as origens ficam
 * intactas como rede de rollback.
 *
 * Leitura síncrona a partir do cache em memória (o `$liturgy` precisa disso);
 * escrita em fila serializada com debounce, com `flushWorshipDocs()` para
 * fechar o ciclo. O que vai para o DocStore é sempre um objeto plano (nunca o
 * Proxy reativo do Vue), porque IndexedDB e IPC usam clone estruturado.
 */
import { reactive } from "vue";
import $docs from "@/helpers/DocStore";
import $userdata from "@/helpers/UserData";
import $broadcast from "@/helpers/Broadcast";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { DB_TABLE } from "@/constants/DbTables";
import { KEYS } from "@/constants/UserDataKeys";



import { normalizeWorshipEntries, stripRuntimeFromEntries } from "@/modules/liturgy/itemNormalize";
import { DEFAULT_COLOR } from "@/modules/liturgy/item";

export { normalizeWorshipEntries };

const TABLE = DB_TABLE.LITURGY_LIBRARY;
// TODO(remoção futura): ver docs/pending-removals.md#liturgy_library_v1.
// O backup da biblioteca legada deixa de ser necessário quando a migração de
// versões antigas sair do app.
const BACKUP_TABLE = DB_TABLE.LITURGY_LIBRARY_V1;
const SAVE_DELAY_MS = 250;

const state = reactive<{ docs: Record<string, WorshipDoc> }>({ docs: {} });
let initialized = false;
let initPromise: Promise<void> | null = null;
const pendingIds = new Set<string>();
/** Lote sendo enviado agora: `refreshFromStorage` não pode descartá-lo. */
const inFlightDocs = new Map<string, WorshipDoc>();
let timer: ReturnType<typeof setTimeout> | null = null;
let writeChain: Promise<void> = Promise.resolve();
let refreshing: Promise<void> | null = null;
let offDocsBroadcast: (() => void) | null = null;
const SRC = `worship-${Math.random().toString(36).slice(2, 10)}`;

const nowIso = () => new Date().toISOString();
const newId = () => newWorshipDocId();

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function docTime(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function normalizeBinding(raw: unknown): LiturgyDocBase["binding"] {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  const value = raw.value;
  if (
    (type === "day_of_week" || type === "date" || type === "thirteenth_sabbath") &&
    typeof value === "string"
  ) {
    return { type, value };
  }
  return null;
}

function normalizeCultoBase(
  raw: Record<string, unknown>,
  opts: { kind: "liturgy" | "program"; fallbackName: string; preferredId?: string }
): LiturgyDocBase {
  const now = nowIso();
  const updatedAt = docTime(raw.updatedAt) ?? now;
  const entries = stripRuntimeFromEntries(
    normalizeWorshipEntries(raw.entries ?? raw.items ?? raw.sessions) as WorshipEntry<LiturgyItem>[]
  );
  // Liturgias legadas podem ter id fora do formato UUID (vínculos de dia e
  // `current_liturgy_id` apontam para ele); programas antigos por data ganham
  // UUID novo, reutilizando o id local quando a pasta da igreja o trouxe.
  const id =
    opts.kind === "liturgy"
      ? typeof raw.id === "string" && raw.id
        ? raw.id
        : newWorshipDocId()
      : isUuid(raw.id)
        ? raw.id
        : isUuid(opts.preferredId)
          ? opts.preferredId
          : newWorshipDocId();
  return {
    id,
    kind: opts.kind,
    name: typeof raw.name === "string" && raw.name.trim() !== "" ? raw.name : opts.fallbackName,
    color: typeof raw.color === "string" && raw.color ? raw.color : DEFAULT_COLOR,
    binding: normalizeBinding(raw.binding),
    entries,
    ...(typeof raw.date === "string" && raw.date ? { date: raw.date } : {}),
    ...(typeof raw.plannedStart === "string" ? { plannedStart: raw.plannedStart } : {}),
    createdAt: docTime(raw.createdAt) ?? updatedAt,
    updatedAt,
  };
}

function normalizeLiturgyDoc(raw: unknown, index = 0): LiturgyDoc | null {
  if (!isRecord(raw)) return null;
  if ("kind" in raw && raw.kind !== "liturgy") return null;
  return normalizeCultoBase(raw, {
    kind: "liturgy",
    fallbackName: `Liturgia ${index + 1}`,
  }) as LiturgyDoc;
}

function normalizeDayDoc(raw: unknown, fallbackWeekday?: number): DayDoc | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" && raw.id ? raw.id : "";
  const weekdayFromId = id.startsWith("day:") ? Number(id.slice(4)) : undefined;
  const weekday = Math.max(
    0,
    Math.min(6, Math.floor(Number(raw.weekday ?? weekdayFromId ?? fallbackWeekday ?? 0) || 0))
  );
  const now = nowIso();
  return {
    id: dayDocId(weekday),
    kind: "day",
    weekday,
    entries: normalizeWorshipEntries(raw.entries) as LiturgyEntry[],
    linkedLiturgyId:
      typeof raw.linkedLiturgyId === "string" && raw.linkedLiturgyId ? raw.linkedLiturgyId : null,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    createdAt: docTime(raw.createdAt) ?? now,
    updatedAt: docTime(raw.updatedAt) ?? now,
  };
}

export function normalizeProgramDoc(raw: unknown, preferredId?: string): ProgramDoc | null {
  if (!isRecord(raw)) return null;
  if ("kind" in raw && raw.kind !== "program") return null;
  const rawDate =
    typeof raw.date === "string" && raw.date
      ? raw.date
      : typeof raw.id === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.id)
        ? raw.id
        : typeof raw.id === "string" && raw.id.startsWith("program:")
          ? raw.id.slice(8)
          : "";
  if (!rawDate) return null;
  const base = normalizeCultoBase(raw, {
    kind: "program",
    fallbackName: `Programa ${rawDate}`,
    preferredId,
  });
  return {
    ...base,
    kind: "program",
    date: rawDate,
    plannedStart: typeof raw.plannedStart === "string" ? raw.plannedStart : "",
  };
}

export function normalizeModelDoc(raw: unknown): ModelDoc | null {
  if (!isRecord(raw)) return null;
  if ("kind" in raw && raw.kind !== "model") return null;
  const slug =
    typeof raw.slug === "string" && raw.slug
      ? raw.slug
      : typeof raw.id === "string" && raw.id.startsWith("model:")
        ? raw.id.slice(6)
        : typeof raw.id === "string"
          ? raw.id
          : "";
  if (!slug) return null;
  const now = nowIso();
  const updatedAt = docTime(raw.updatedAt) ?? now;
  return {
    id: modelDocId(slug),
    kind: "model",
    slug,
    name: typeof raw.name === "string" && raw.name ? raw.name : slug,
    plannedStart: typeof raw.plannedStart === "string" ? raw.plannedStart : "",
    entries: stripRuntimeFromEntries(
      normalizeWorshipEntries(raw.entries ?? raw.sessions) as WorshipEntry<LiturgyItem>[]
    ),
    createdAt: docTime(raw.createdAt) ?? updatedAt,
    updatedAt,
  };
}

/** Normaliza qualquer documento da coleção unificada (ou de uma origem legada). */
export function normalizeWorshipDoc(raw: unknown): WorshipDoc | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === "meta") return raw as unknown as MetaDoc;
  if (raw.kind === "day") return normalizeDayDoc(raw);
  if (raw.kind === "program") return normalizeProgramDoc(raw);
  if (raw.kind === "model") return normalizeModelDoc(raw);
  if (raw.kind === "liturgy") return normalizeLiturgyDoc(raw);
  // Sem `kind`: programa antigo (tem `date`), modelo antigo (tem
  // `plannedStart` e `name`) ou biblioteca antiga (tem `name`/`items`).
  if (typeof raw.date === "string") return normalizeProgramDoc(raw);
  if (typeof raw.name === "string" && raw.plannedStart !== undefined) return normalizeModelDoc(raw);
  return normalizeLiturgyDoc(raw);
}

/** Estado de execução (`checked`, `blocoId`) só existe em `DayDoc`. */
function sanitizeDoc<T extends WorshipDoc>(doc: T): T {
  if (doc.kind === "day" || doc.kind === "meta") return doc;
  return {
    ...doc,
    entries: stripRuntimeFromEntries((doc as LiturgyDoc | ProgramDoc | ModelDoc).entries),
  } as T;
}

function plainDoc<T extends WorshipDoc>(doc: T): T {
  // JSON também descarta funções/proxies reativos e garante o clone estruturado.
  return JSON.parse(JSON.stringify(sanitizeDoc(doc))) as T;
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task);
  writeChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function populate(docs: readonly WorshipDoc[], replace = false): void {
  if (replace) state.docs = {};
  for (const doc of docs) state.docs[doc.id] = doc;
}

function setDoc(doc: WorshipDoc, schedule = true): void {
  const next = sanitizeDoc(doc);
  state.docs = { ...state.docs, [next.id]: next };
  if (schedule) {
    pendingIds.add(next.id);
    armTimer();
  }
}

function armTimer(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void flushWorshipDocs().catch((error) => {
      console.warn("[WorshipDocs] falha ao gravar documentos do culto:", error);
    });
  }, SAVE_DELAY_MS);
}

function broadcastChange(): void {
  try {
    $broadcast.send(BROADCAST_TYPE.WORSHIP_DOCS_CHANGED, { from: SRC });
  } catch {
    /* sincronia entre janelas é best-effort */
  }
}

async function flushPendingDocs(): Promise<void> {
  if (!pendingIds.size) return;
  const batch: WorshipDoc[] = [];
  for (const id of pendingIds) {
    const doc = state.docs[id];
    if (doc) {
      batch.push(doc);
      inFlightDocs.set(id, doc);
    }
  }
  pendingIds.clear();
  let wrote = false;
  let firstError: unknown = null;
  try {
    for (const doc of batch) {
      try {
        await $docs.put(TABLE, plainDoc(doc));
        wrote = true;
      } catch (error) {
        pendingIds.add(doc.id);
        if (!firstError) firstError = error;
      }
    }
  } finally {
    for (const doc of batch) inFlightDocs.delete(doc.id);
  }
  if (wrote) broadcastChange();
  if (firstError) throw firstError;
}

/** Escreve já tudo o que está pendente; uma falha mantém os ids para a próxima tentativa. */
export async function flushWorshipDocs(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  await enqueueWrite(async () => {
    while (pendingIds.size) await flushPendingDocs();
  });
}

async function refreshFromStorage(): Promise<void> {
  if (!initialized) return;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    // Preserva edições locais ainda na fila de escrita ou sendo gravadas.
    // A fila (`pendingIds`) é mais nova que o lote em voo e vence se repetir o id.
    const pending = new Map<string, WorshipDoc>(inFlightDocs);
    for (const id of pendingIds) {
      const doc = state.docs[id];
      if (doc) pending.set(id, doc);
    }
    const raw = await $docs.reload<Record<string, unknown>>(TABLE);
    const next: Record<string, WorshipDoc> = {};
    for (const item of raw) {
      if (isRecord(item) && item.kind === "meta") continue;
      const doc = normalizeWorshipDoc(item);
      if (doc) next[doc.id] = doc;
    }
    const meta = state.docs[META_DOC_ID];
    if (meta) next[META_DOC_ID] = meta;
    for (const [id, doc] of pending) next[id] = doc;
    state.docs = next;
  })()
    .catch((error) => {
      console.warn("[WorshipDocs] falha ao recarregar documentos do culto:", error);
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function listenForRemoteChanges(): void {
  if (offDocsBroadcast) return;
  offDocsBroadcast = $broadcast.listen(
    (message) => {
      if (message.type !== BROADCAST_TYPE.WORSHIP_DOCS_CHANGED) return;
      const from = (message.payload as { from?: string } | undefined)?.from;
      if (from === SRC) return;
      void refreshFromStorage();
    },
    { replay: false }
  );
}

function seedLegacyDays(): DayDoc[] {
  const days: DayDoc[] = [];
  const now = nowIso();
  const today = new Date().getDay();

  // Formato muito antigo (`items`/`weeks` no UserData): vira o dia de hoje,
  // como o `migrate()` antigo fazia.
  const dayRaw: Record<number, unknown[]> = {};
  const legacyItems = $userdata.get<unknown>(KEYS.MODULES.LITURGY.LEGACY_ITEMS, null);
  if (Array.isArray(legacyItems) && legacyItems.length > 0) dayRaw[today] = legacyItems;
  const weeks = $userdata.get<Record<string, unknown[]> | null>(
    KEYS.MODULES.LITURGY.LEGACY_WEEKS,
    null
  );
  if (weeks && typeof weeks === "object") {
    const keys = Object.keys(weeks);
    if (keys.length > 0) {
      const activeWeek =
        $userdata.get<string | null>(KEYS.MODULES.LITURGY.LEGACY_ACTIVE_WEEK, null) || keys[0];
      const items = weeks[activeWeek];
      if (Array.isArray(items) && items.length > 0 && !dayRaw[today]?.length) dayRaw[today] = items;
    }
  }
  for (let d = 0; d <= 6; d++) {
    if (!dayRaw[d]) {
      const raw = $userdata.get<unknown>(`${KEYS.MODULES.LITURGY.DAYS}.${d}`, null);
      if (Array.isArray(raw)) dayRaw[d] = raw;
    }
  }
  const links = ($userdata.get<Record<string, string>>(KEYS.MODULES.LITURGY.DAY_LITURGIES, {}) ??
    {}) as Record<string, string>;
  const notes: Record<number, string> = {};
  for (let d = 0; d <= 6; d++) {
    const raw = $userdata.get<unknown>(`${KEYS.MODULES.LITURGY.DAY_NOTES}.${d}`, "");
    if (typeof raw === "string" && raw) notes[d] = raw;
  }
  for (let d = 0; d <= 6; d++) {
    const entries = normalizeWorshipEntries(dayRaw[d] ?? []) as LiturgyEntry[];
    const linkedLiturgyId = links[d] ?? links[String(d)] ?? null;
    const note = notes[d] ?? "";
    if (!entries.length && !linkedLiturgyId && !note) continue;
    days.push({
      id: dayDocId(d),
      kind: "day",
      weekday: d,
      entries,
      linkedLiturgyId: linkedLiturgyId || null,
      notes: note,
      createdAt: now,
      updatedAt: now,
    });
  }
  return days;
}

/**
 * Lê a coleção unificada e migra, uma única vez, as origens antigas:
 * - `liturgy.library` com `items` → `LiturgyDoc` (guarda cópia em `liturgy.library.v1`);
 * - dias da semana no UserData → `DayDoc`;
 * - `presentation_mode.programs` / `presentation_mode.models` → `ProgramDoc` / `ModelDoc`.
 *
 * A migração é atômica: o lote de documentos e o marcador vão no mesmo
 * `putMany`; qualquer falha de leitura/escrita aborta sem gravar o marcador,
 * sem limpar o UserData e sem marcar o cache como pronto.
 */
export async function initWorshipDocs(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const raw = await $docs.getAll<Record<string, unknown>>(TABLE);
    const existingMeta = raw.find((doc) => isRecord(doc) && doc.kind === "meta") as unknown as
      | MetaDoc
      | undefined;
    const metaSchema = Number(existingMeta?.schema) || 0;
    const metaPresent = metaSchema >= SCHEMA_VERSION;
    const upgradingUnified = metaSchema >= 2 && metaSchema < SCHEMA_VERSION;

    if (metaSchema >= 2) {
      const unifiedDocs: WorshipDoc[] = [];
      const otherById = new Map<string, WorshipDoc>();
      const programsByDate = new Map<
        string,
        { rawId: string; rawIsUuid: boolean; doc: ProgramDoc }
      >();
      const staleIds = new Set<string>();
      const legacyLibrary: Record<string, unknown>[] = [];

      for (const item of raw) {
        if (!isRecord(item) || item.kind === "meta") continue;
        const rawId = typeof item.id === "string" ? item.id : "";
        if (item.kind === "program") {
          const doc = normalizeProgramDoc(item);
          if (!doc) {
            if (rawId) staleIds.add(rawId);
            continue;
          }
          const candidate = { rawId, rawIsUuid: isUuid(rawId), doc };
          const prev = programsByDate.get(doc.date);
          if (!prev) {
            programsByDate.set(doc.date, candidate);
          } else {
            const prevWins =
              prev.rawIsUuid !== candidate.rawIsUuid
                ? prev.rawIsUuid
                : prev.doc.updatedAt >= candidate.doc.updatedAt;
            if (prevWins) {
              if (rawId) staleIds.add(rawId);
            } else {
              if (prev.rawId) staleIds.add(prev.rawId);
              programsByDate.set(doc.date, candidate);
            }
          }
          continue;
        }
        const legacy = typeof item.kind !== "string";
        const doc = normalizeWorshipDoc(item);
        if (!doc) continue;
        if (rawId && rawId !== doc.id) staleIds.add(rawId);
        if (legacy) legacyLibrary.push(item);
        const prev = otherById.get(doc.id);
        if (!prev) otherById.set(doc.id, doc);
        else if (doc.kind !== "meta" && prev.kind !== "meta" && doc.updatedAt > prev.updatedAt)
          otherById.set(doc.id, doc);
      }

      for (const [date, entry] of programsByDate) {
        const doc = upgradingUnified ? { ...entry.doc, id: newWorshipDocId() } : entry.doc;
        if (entry.rawId && entry.rawId !== doc.id) staleIds.add(entry.rawId);
        otherById.set(doc.id, doc);
        void date;
      }
      for (const doc of otherById.values()) unifiedDocs.push(doc);
      const finalIds = new Set(unifiedDocs.map((doc) => doc.id));
      for (const id of [...staleIds]) if (finalIds.has(id)) staleIds.delete(id);

      const meta: MetaDoc = upgradingUnified
        ? { id: META_DOC_ID, kind: "meta", schema: SCHEMA_VERSION, migratedAt: nowIso() }
        : (existingMeta as MetaDoc);

      if (!metaPresent || legacyLibrary.length || staleIds.size) {
        const written = [...unifiedDocs, meta];
        await $docs.replace(TABLE, written, [...staleIds]);
        broadcastChange();
        populate(written, true);
      } else {
        populate(unifiedDocs, true);
        state.docs[META_DOC_ID] = meta;
      }
      listenForRemoteChanges();
      initialized = true;
      return;
    }

    const docsById = new Map<string, WorshipDoc>();
    const legacyLibrary: Record<string, unknown>[] = [];
    for (const item of raw) {
      if (isRecord(item) && item.kind === "meta") continue;
      const legacy = isRecord(item) && typeof item.kind !== "string";
      const doc = normalizeWorshipDoc(item);
      if (!doc) continue;
      const prev = docsById.get(doc.id);
      if (!prev) docsById.set(doc.id, doc);
      else if (doc.kind !== "meta" && prev.kind !== "meta" && doc.updatedAt > prev.updatedAt)
        docsById.set(doc.id, doc);
      if (legacy) legacyLibrary.push(item);
    }
    const docs = [...docsById.values()];

    if (legacyLibrary.length) {
      await $docs.putMany(BACKUP_TABLE, legacyLibrary as never);
    }
    const existingIds = new Set(docs.map((doc) => doc.id));
    for (const day of seedLegacyDays()) {
      if (!existingIds.has(day.id)) {
        docs.push(day);
        existingIds.add(day.id);
      }
    }
    const oldPrograms = await $docs.getAll<Record<string, unknown>>(DB_TABLE.PRESENTATION_PROGRAMS);
    for (const item of oldPrograms) {
      const doc = normalizeProgramDoc(item);
      if (doc && !existingIds.has(doc.id)) {
        docs.push(doc);
        existingIds.add(doc.id);
      }
    }
    const oldModels = await $docs.getAll<Record<string, unknown>>(DB_TABLE.PRESENTATION_MODELS);
    for (const item of oldModels) {
      const doc = normalizeModelDoc(item);
      if (doc && !existingIds.has(doc.id)) {
        docs.push(doc);
        existingIds.add(doc.id);
      }
    }
    const meta: MetaDoc = {
      id: META_DOC_ID,
      kind: "meta",
      schema: SCHEMA_VERSION,
      migratedAt: nowIso(),
    };
    // Documentos migrados + marcador no mesmo snapshot: ou entra tudo, ou nada.
    const written = [...docs, meta];
    await $docs.putMany(TABLE, written);
    broadcastChange();
    // Só depois de gravar: os restos do formato muito antigo saem do
    // UserData. Dias e biblioteca antigos ficam intactos como rollback.
    $userdata.set(KEYS.MODULES.LITURGY.LEGACY_ITEMS, []);
    $userdata.set(KEYS.MODULES.LITURGY.LEGACY_WEEKS, []);
    $userdata.set(KEYS.MODULES.LITURGY.LEGACY_ACTIVE_WEEK, null);
    $userdata.set(KEYS.MODULES.LITURGY.LEGACY_WEEKDAY_NOTES, {});
    populate(written, true);
    listenForRemoteChanges();
    initialized = true;
  })();
  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

export function isWorshipDocsReady(): boolean {
  return initialized;
}

/** Só para testes: esquece o cache e o marcador de inicialização. */
export function resetWorshipDocsForTests(): void {
  initialized = false;
  initPromise = null;
  state.docs = {};
  pendingIds.clear();
  inFlightDocs.clear();
  if (timer) clearTimeout(timer);
  timer = null;
  writeChain = Promise.resolve();
  refreshing = null;
  offDocsBroadcast?.();
  offDocsBroadcast = null;
}

export function allWorshipDocs(): WorshipDoc[] {
  return Object.values(state.docs).filter((doc) => doc.kind !== "meta");
}

export function liturgies(): LiturgyDoc[] {
  return Object.values(state.docs).filter((doc): doc is LiturgyDoc => doc.kind === "liturgy");
}

export function getLiturgyDoc(id: string): LiturgyDoc | undefined {
  const doc = state.docs[id];
  return doc?.kind === "liturgy" ? doc : undefined;
}

/** Documento de biblioteca (liturgia ou programa) pelo id. */
export function getWorshipDoc(id: string): LiturgyDoc | ProgramDoc | undefined {
  const doc = state.docs[id];
  return doc?.kind === "liturgy" || doc?.kind === "program" ? doc : undefined;
}

/** Liturgias e programas de biblioteca (documentos com envelope comum). */
export function libraryDocs(): Array<LiturgyDoc | ProgramDoc> {
  return Object.values(state.docs).filter(
    (doc): doc is LiturgyDoc | ProgramDoc => doc.kind === "liturgy" || doc.kind === "program"
  );
}

export function getDayDoc(weekday: number): DayDoc | undefined {
  const doc = state.docs[dayDocId(weekday)];
  return doc?.kind === "day" ? doc : undefined;
}

export function getProgramDoc(date: string): ProgramDoc | undefined {
  return Object.values(state.docs).find(
    (doc): doc is ProgramDoc => doc.kind === "program" && doc.date === date
  );
}

export function programDocs(): ProgramDoc[] {
  return Object.values(state.docs).filter((doc): doc is ProgramDoc => doc.kind === "program");
}

export function modelDocs(): ModelDoc[] {
  return Object.values(state.docs).filter((doc): doc is ModelDoc => doc.kind === "model");
}

export function getModelDoc(slugOrId: string): ModelDoc | undefined {
  const doc = state.docs[modelDocId(slugOrId)] ?? state.docs[slugOrId];
  if (doc?.kind === "model") return doc;
  return modelDocs().find((model) => model.slug === slugOrId || model.id === slugOrId);
}

/** Grava um documento e mantém o cache reativo. */
export function saveWorshipDoc<T extends WorshipDoc>(doc: T): T {
  const next = sanitizeDoc(doc);
  setDoc(next);
  return next;
}

/** Grava agora (aguarda a escrita) — usado por operações que o chamador espera concluir. */
export async function saveWorshipDocNow<T extends WorshipDoc>(doc: T): Promise<T> {
  const stored = plainDoc(sanitizeDoc(doc));
  await enqueueWrite(async () => {
    await $docs.put(TABLE, stored);
    state.docs = { ...state.docs, [stored.id]: stored };
    pendingIds.delete(stored.id);
    broadcastChange();
  });
  return stored as unknown as T;
}

/** Remove um documento; se a escrita falhar, o cache é mantido. */
export async function removeWorshipDoc(id: string): Promise<void> {
  await enqueueWrite(async () => {
    await $docs.del(TABLE, id);
    const next = { ...state.docs };
    delete next[id];
    state.docs = next;
    pendingIds.delete(id);
    broadcastChange();
  });
}

export function ensureDayDoc(weekday: number): DayDoc {
  const existing = getDayDoc(weekday);
  if (existing) return existing;
  const now = nowIso();
  const doc: DayDoc = {
    id: dayDocId(weekday),
    kind: "day",
    weekday,
    entries: [],
    linkedLiturgyId: null,
    notes: "",
    createdAt: now,
    updatedAt: now,
  };
  setDoc(doc, false);
  return doc;
}

export function updateDayDoc(weekday: number, patch: Partial<Omit<DayDoc, "id" | "kind">>): DayDoc {
  const current = ensureDayDoc(weekday);
  const next: DayDoc = { ...current, ...patch, updatedAt: nowIso() };
  setDoc(next);
  return next;
}

export { TABLE as WORSHIP_DOCS_TABLE, BACKUP_TABLE as WORSHIP_DOCS_BACKUP_TABLE };
