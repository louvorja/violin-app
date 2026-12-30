import type { LiturgyItemKind } from "@/types/Liturgy";


import { KIND_ICONS as WORSHIP_KIND_ICONS } from "@/modules/liturgy/item";

/** A tabela de ícones é a mesma da liturgia (`modules/liturgy/item.ts`). */
export const KIND_ICONS: Readonly<Record<LiturgyItemKind, string>> = WORSHIP_KIND_ICONS;

/** Os tipos que vêm de um arquivo escolhido no disco (o `file` é o genérico). */
export const FILE_KINDS = ["file", "image", "video", "audio", "presentation"] as const;

/** O item pertence à família Arquivo, mesmo quando a extensão já deu um tipo mais específico. */
export function isFileKind(kind: LiturgyItemKind): boolean {
  return (FILE_KINDS as readonly string[]).includes(kind);
}
