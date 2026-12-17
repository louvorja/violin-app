import type { LiturgyItem, LiturgyItemKind } from "@/types/Liturgy";
import type { BiblePassage } from "@/types/Bible";

/**
 * O que um item projeta. Decide o ícone e o palco. Os tipos da liturgia mais
 * os que só o programa tem.
 */
export type ProgramItemKind =
  | LiturgyItemKind
  /** Momento do culto com uma lista de fotos, vídeos e PDFs (anúncios, missionário…). */
  | "moment"
  /** Pasta da biblioteca (comum ou série): o conteúdo é o que estiver nela na hora. */
  | "folder";

/** Versículo escolhido pelo BibleSpotlight. */
export type ProgramBibleRef = BiblePassage;

export interface ProgramSubItem {
  id: string;
  title: string;
  kind: ProgramItemKind;
  seconds?: number;
  /** Id do anúncio (announcements.library) que este sub-item projeta. */
  ref?: string;
  /** Arquivo da biblioteca (foto, vídeo, PDF) que este sub-item projeta. */
  path?: string;
}

export interface ProgramItem {
  id: string;
  kind: ProgramItemKind;
  title: string;
  subtitle?: string;
  /** Duração prevista, em minutos. */
  plannedMinutes: number;
  /**
   * Âncora manual de início (`HH:MM`), equivalente ao horário de um item da
   * liturgia fora de bloco. Sem ela o início vem do encadeamento da agenda.
   */
  time?: string;
  time_mode?: "manual" | "auto";
  /**
   * Item da liturgia que sabe se executar. Guardar o item inteiro, e não só
   * a referência, mantém o que a liturgia sabe fazer (versão da música,
   * overlay vinculado, arquivo agendado) sem o programa reimplementar.
   */
  liturgyItem?: LiturgyItem;
  bible?: ProgramBibleRef;
  children?: ProgramSubItem[];
  /** Caminho da pasta de um item `folder`. */
  folder?: string;
  notes?: string;
  /**
   * Muda toda semana (os hinos, a música especial): no modelo fica sem
   * conteúdo, e no programa aparece como pendente até alguém escolher.
   */
  fill?: boolean;
}

export interface ProgramSession {
  id: string;
  label: string;
  items: ProgramItem[];
  /**
   * Âncora manual de início da sessão (`HH:MM`), equivalente ao horário do
   * bloco da liturgia. Sem ela a sessão começa onde a anterior terminou.
   */
  time?: string;
  time_mode?: "manual" | "auto";
}

/** Um documento por data, na coleção `presentation_mode.programs`. */
export interface Program {
  /** O próprio dia (`YYYY-MM-DD`): um programa por data. */
  id: string;
  date: string;
  /** Início planejado, `HH:MM`. */
  plannedStart: string;
  sessions: ProgramSession[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Modelo de culto (Sábado…): a estrutura de um programa, sem data. Os itens
 * `fill` vêm vazios; o resto já vem configurado (pastas, séries, arquivos).
 */
export interface ProgramModel {
  /** Nome em minúsculas e hífens (`sabado`): também o nome do arquivo. */
  id: string;
  name: string;
  plannedStart: string;
  sessions: ProgramSession[];
  updatedAt: string;
}
