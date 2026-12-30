import type { LiturgyDocBase } from "@/types/WorshipDoc";

/**
 * Documento atual do Modo apresentação: liturgia ou programa, com agenda.
 * Itens, blocos e entradas usam diretamente os tipos da liturgia
 * (`LiturgyItem`, `LiturgyItemKind`, `LiturgyBlock`, `LiturgyEntry`).
 */
export type Program = LiturgyDocBase & { date: string; plannedStart: string };
