import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { ProgramBibleRef, ProgramItem, ProgramItemKind } from "@/types/Presentation";
import { kindOfPath, newItem } from "@/modules/liturgy/item";
import { CREATABLE_KINDS, isFileKind } from "./kinds";
import type { MusicMode } from "./musicModes";

/**
 * Montagem do item do programa a partir do formulário do diálogo. Fica fora
 * do componente para ser testável sem montar a tela, e concentra uma regra:
 * editar título, tempo ou conteúdo preserva o `liturgyItem` de origem (cor,
 * overlay vinculado, seleção de anúncios, `ref_id`…).
 */

export interface MusicDraft {
  id_music: number;
  name: string;
  has_instrumental_music: boolean;
}

export interface ItemDraft {
  /** Tipo escolhido no formulário; arquivos chegam como `file` mesmo quando a extensão é imagem/vídeo. */
  kind: ProgramItemKind;
  title: string;
  subtitle: string;
  plannedMinutes: string | number;
  fill: boolean;
  music: MusicDraft | null;
  /** `"ask"` deixa a versão para a hora. */
  musicMode: MusicMode | "ask";
  bible: ProgramBibleRef | null;
  filePath: string;
  url: string;
  folderPath: string | null;
  folderLabel: string;
  noteText: string;
}

const ASK = "ask" as const;

const baseName = (path: string) => path.split(/[\\/]/).pop() || path;

/** Conteúdo próprio do item que aceita "muda toda semana". */
export const canFillItem = (kind: ProgramItemKind): boolean =>
  kind !== "note" && kind !== "moment";

function minutesOf(value: string | number): number {
  return Math.max(0, Math.round(Number(value) || 0));
}

/** Monta o item; devolve a chave do erro quando falta o conteúdo. */
export function buildProgramItem(
  base: ProgramItem | null,
  draft: ItemDraft,
  newId: () => string
): ProgramItem | string {
  const plannedMinutes = minutesOf(draft.plannedMinutes);
  const title = draft.title.trim();
  const subtitle = draft.subtitle.trim() || undefined;
  const common = {
    id: base?.id ?? newId(),
    title,
    subtitle,
    plannedMinutes,
  };

  // Item vindo da liturgia com tipo que o diálogo não cria: só o texto e o tempo mudam.
  if (
    base &&
    !(CREATABLE_KINDS as readonly string[]).includes(draft.kind) &&
    !isFileKind(draft.kind)
  ) {
    return {
      ...base,
      ...common,
      liturgyItem: base.liturgyItem && {
        ...base.liturgyItem,
        item: common.title,
        subitem: common.subtitle ?? "",
      },
    };
  }

  const liturgyItemId = base?.liturgyItem?.id ?? newId();

  if (isFileKind(draft.kind)) {
    if (!draft.filePath) return "item_dialog.missing_file";
    const prev = base?.liturgyItem;
    // Trocar o arquivo invalida o vínculo com um arquivo da biblioteca de liturgia.
    const sameFile = prev?.tipo === LiturgyItemTypeEnum.ARQUIVO && prev.dir === draft.filePath;
    const displayTitle = common.title || baseName(draft.filePath);
    return {
      ...(base ?? {}),
      ...common,
      kind: kindOfPath(draft.filePath),
      title: displayTitle,
      liturgyItem: newItem(LiturgyItemTypeEnum.ARQUIVO, {
        ...(prev ?? {}),
        id: liturgyItemId,
        dir: draft.filePath,
        item: displayTitle,
        ref_id: sameFile ? prev?.ref_id : undefined,
      }),
    };
  }

  switch (draft.kind) {
    case "music": {
      if (!draft.music) return "item_dialog.missing_music";
      const prev = base?.liturgyItem;
      const sameMusic = prev?.id_music === draft.music.id_music;
      return {
        ...(base ?? {}),
        ...common,
        kind: "music",
        title: common.title || draft.music.name,
        liturgyItem: newItem(LiturgyItemTypeEnum.MUSICA, {
          ...(prev ?? {}),
          id: liturgyItemId,
          subtipo: draft.musicMode === ASK ? "" : draft.musicMode,
          id_music: draft.music.id_music,
          musica: draft.music.id_music,
          item: draft.music.name,
          has_instrumental_music: draft.music.has_instrumental_music,
          escolha: false,
          ref_id: sameMusic ? prev?.ref_id : undefined,
        }),
      };
    }
    case "bible": {
      if (!draft.bible) return "item_dialog.missing_verse";
      const displayTitle = common.title || draft.bible.reference;
      return {
        ...(base ?? {}),
        ...common,
        kind: "bible",
        title: displayTitle,
        bible: draft.bible,
        liturgyItem: newItem(LiturgyItemTypeEnum.BIBLIA, {
          ...(base?.liturgyItem ?? {}),
          id: liturgyItemId,
          item: displayTitle,
          subitem: draft.bible.reference,
          bible: draft.bible,
        }),
      };
    }
    case "moment":
      if (!common.title) return "item_dialog.missing_title";
      return {
        ...(base ?? {}),
        ...common,
        kind: "moment",
        children: base?.children ?? [],
      };
    case "folder": {
      if (!draft.folderPath) return "item_dialog.missing_folder";
      return {
        ...(base ?? {}),
        ...common,
        kind: "folder",
        title: common.title || draft.folderLabel || baseName(draft.folderPath),
        folder: draft.folderPath,
      };
    }
    case "online_video": {
      const url = draft.url.trim();
      if (!/^https?:\/\//i.test(url)) return "item_dialog.missing_url";
      const displayTitle = common.title || url;
      return {
        ...(base ?? {}),
        ...common,
        kind: "online_video",
        title: displayTitle,
        liturgyItem: newItem(LiturgyItemTypeEnum.VIDEO_ONLINE, {
          ...(base?.liturgyItem ?? {}),
          id: liturgyItemId,
          url,
          item: displayTitle,
        }),
      };
    }
    default: {
      if (!common.title) return "item_dialog.missing_title";
      const text = draft.noteText.trim();
      return {
        ...(base ?? {}),
        ...common,
        kind: "note",
        notes: text || undefined,
        liturgyItem: newItem(LiturgyItemTypeEnum.ANOTACAO, {
          ...(base?.liturgyItem ?? {}),
          id: liturgyItemId,
          item: common.title,
          subitem: text,
        }),
      };
    }
  }
}

/**
 * Marcado "muda toda semana": sem conteúdo ainda, o item é salvo assim mesmo
 * e fica pendente no programa. Com conteúdo, guarda a marca para o modelo.
 */
export function buildProgramItemWithFill(
  base: ProgramItem | null,
  draft: ItemDraft,
  newId: () => string
): ProgramItem | string {
  const result = buildProgramItem(base, draft, newId);
  if (!draft.fill || !canFillItem(draft.kind)) {
    return typeof result === "string" ? result : { ...result, fill: undefined };
  }
  if (typeof result !== "string") return { ...result, fill: true };
  if (!draft.title.trim()) return "item_dialog.missing_title";
  return {
    id: base?.id ?? newId(),
    kind: draft.kind,
    title: draft.title.trim(),
    subtitle: draft.subtitle.trim() || undefined,
    plannedMinutes: minutesOf(draft.plannedMinutes),
    fill: true,
  };
}
