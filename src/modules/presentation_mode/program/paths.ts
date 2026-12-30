import type { LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { kindOf } from "@/modules/liturgy/item";



/** Endereço de rede (http, youtube...), não arquivo do disco. */
export function isUrl(path: string): boolean {
  return /^[a-z][\w+.-]*:\/\//i.test(path);
}

/** Os arquivos do disco que o programa usa: itens de arquivo e os de cada momento. */
export function programFilePaths(program: Program): string[] {
  const items: LiturgyItem[] = [];
  for (const entry of program.entries ?? []) {
    if (isWorshipBlock<LiturgyItem>(entry)) items.push(...entry.items);
    else items.push(entry);
  }
  const paths = items.flatMap((i) => [
    i.tipo === LiturgyItemTypeEnum.ARQUIVO && kindOf(i) !== "folder" ? i.dir : undefined,
    ...(i.children ?? []).map((c) => c.path),
  ]);
  return [...new Set(paths.filter((p): p is string => !!p && !isUrl(p)))];
}
