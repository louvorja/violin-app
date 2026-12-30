import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { WorshipEntry } from "@/types/WorshipBlock";
import type { LiturgyBinding, LiturgyDoc, ProgramDoc } from "@/types/WorshipDoc";




export type { LiturgyBinding };

/** A liturgia salva é um documento unificado (`kind: "liturgy"`). */
export type LiturgyLibraryItem = LiturgyDoc;

/** Documento de biblioteca: liturgia ou programa, com o mesmo envelope. */
export type WorshipLibraryItem = LiturgyDoc | ProgramDoc;

/** O que o seletor devolve: liturgia ou programa, da biblioteca ou do dia (não salvo). */
export interface WorshipPick {
  kind: "liturgy" | "program";
  /** `null`: a liturgia do dia da semana, que não está na biblioteca. */
  id: string | null;
  name: string;
  color: string;
  entries: WorshipEntry<LiturgyItem>[];
  binding: LiturgyBinding | null;
  /** Só para programas (`kind: "program"`). */
  date?: string;
  plannedStart?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Opção extra mostrada acima da biblioteca (a liturgia do dia ainda não salva). */
export interface LiturgyOptionExtra {
  name: string;
  subtitle?: string;
  entries: LiturgyEntry[];
}
