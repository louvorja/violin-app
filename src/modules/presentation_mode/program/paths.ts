import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { isCultoBloco } from "@/types/Worship";
import type { Program, ProgramItem } from "@/types/Presentation";

/** Endereço de rede (http, youtube...), não arquivo do disco. */
export function isUrl(path: string): boolean {
  return /^[a-z][\w+.-]*:\/\//i.test(path);
}

/** Os arquivos do disco que o programa usa: itens de arquivo e os de cada momento. */
export function programFilePaths(program: Program): string[] {
  const items: ProgramItem[] = [];
  for (const entry of program.entries ?? []) {
    if (isCultoBloco<ProgramItem>(entry)) items.push(...entry.items);
    else items.push(entry);
  }
  const paths = items.flatMap((i) => [
    i.liturgyItem?.tipo === LiturgyItemTypeEnum.ARQUIVO ? i.liturgyItem.dir : undefined,
    ...(i.children ?? []).map((c) => c.path),
  ]);
  return [...new Set(paths.filter((p): p is string => !!p && !isUrl(p)))];
}
