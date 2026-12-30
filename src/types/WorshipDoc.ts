import type { WorshipEntry } from "./WorshipBlock";
import type { LiturgyEntry, LiturgyItem } from "./Liturgy";

/**
 * Documentos unificados do culto, guardados todos na mesma coleção
 * (`DB_TABLE.LITURGY_LIBRARY`, a mesma que a biblioteca sempre usou).
 *
 * A biblioteca de liturgias, os dias da semana, os programas do Modo
 * apresentação e os modelos de culto compartilham o mesmo envelope e o mesmo
 * item (`LiturgyItem`, chamado de item do culto). A forma antiga de cada um
 * (itens em `items`, programas em `presentation_mode.programs`, dias no
 * UserData) só é aceita na leitura e migrada uma vez.
 */

export interface LiturgyBinding {
  type: "day_of_week" | "date" | "thirteenth_sabbath";
  value: string;
}

/**
 * Envelope comum dos documentos de biblioteca do culto (liturgia e programa).
 * `name`, `color`, `binding`, `entries` e timestamps são iguais nos dois; o
 * programa só acrescenta `date` e `plannedStart`.
 */
export interface LiturgyDocBase {
  id: string;
  kind: "liturgy" | "program";
  name: string;
  color: string;
  binding: LiturgyBinding | null;
  entries: WorshipEntry<LiturgyItem>[];
  /** Campos extras usados pela agenda do programa (opcionais em liturgia). */
  date?: string;
  plannedStart?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LiturgyDoc extends LiturgyDocBase {
  kind: "liturgy";
  entries: LiturgyEntry[];
}

export interface DayDoc {
  /** `day:0`…`day:6` — o dia da semana (`Date.getDay()`). */
  id: string;
  kind: "day";
  weekday: number;
  entries: LiturgyEntry[];
  /** Liturgia da biblioteca vinculada a este dia, se houver. */
  linkedLiturgyId: string | null;
  /** Notas do dia (HTML já sanitizado pelo editor). */
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProgramDoc extends LiturgyDocBase {
  /** UUID do documento (gerado com `newWorshipDocId`, como o da liturgia). */
  id: string;
  kind: "program";
  /** O próprio dia (`YYYY-MM-DD`): um programa por data. */
  date: string;
  /** Início planejado, `HH:MM`. */
  plannedStart: string;
}

export interface ModelDoc {
  /** `model:<slug>`. */
  id: string;
  kind: "model";
  /** Nome do arquivo na pasta da igreja (`sabado`, `domingo-manha`…). */
  slug: string;
  name: string;
  plannedStart: string;
  entries: WorshipEntry<LiturgyItem>[];
  createdAt: string;
  updatedAt: string;
}

/** Documento técnico da coleção: marca que a migração para o formato unificado já rodou. */
export interface MetaDoc {
  id: "__meta__";
  kind: "meta";
  schema: 4;
  migratedAt: string;
}

export type WorshipDoc = LiturgyDoc | DayDoc | ProgramDoc | ModelDoc | MetaDoc;

export const META_DOC_ID = "__meta__";
export const SCHEMA_VERSION = 4 as const;

export const dayDocId = (weekday: number): string => `day:${weekday}`;
export const modelDocId = (slug: string): string => `model:${slug}`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_RE.test(value);

/** Gera UUID novo do mesmo jeito para todos os documentos do culto. */
export function newWorshipDocId(): string {
  return crypto.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}
