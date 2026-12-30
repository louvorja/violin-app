import type { BiblePassage } from "@/types/Bible";
import type { LiturgyItem } from "@/types/Liturgy";

import DateTime from "@/helpers/DateTime";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import type { LibrarySong } from "./song";
import type { LibraryEntry } from "../composables/useFileLibrary";
import type { MediaMeta } from "../composables/useMediaMeta";
import { newId } from "../composables/useProgram";
import { newItem } from "@/modules/liturgy/item";
import type { MusicMode } from "./musicModes";

/** Nome do arquivo sem a extensão — o título que o item do programa mostra. */
export function fileTitle(entry: LibraryEntry): string {
  return entry.name.replace(/\.[^.]+$/, "");
}

/**
 * Música do acervo como item do programa. `modeLabel` vai no subtítulo quando
 * não é o formato de sempre. `mode: null` deixa a versão para a hora.
 */
export function songItem(
  song: LibrarySong,
  mode: MusicMode | null,
  modeLabel: string
): LiturgyItem {
  const seconds = DateTime.toNumber(song.duration);
  return newItem(LiturgyItemTypeEnum.MUSICA, {
    id: newId(),
    subtipo: mode ?? "",
    id_music: song.id_music,
    musica: song.id_music,
    // Como a liturgia: id negativo + `ref_id` com o UUID da música personalizada.
    ...(song.customId ? { ref_id: song.customId } : {}),
    item: song.name,
    subtitle: [song.album, modeLabel].filter(Boolean).join(" · ") || undefined,
    duration: seconds > 0 ? Math.ceil(seconds / 60) : 3,
    has_instrumental_music: song.has_instrumental_music,
  });
}

export function fileItem(entry: LibraryEntry, meta: MediaMeta | null): LiturgyItem {
  const seconds = meta?.duration ?? 0;
  return newItem(LiturgyItemTypeEnum.ARQUIVO, {
    id: newId(),
    dir: entry.path,
    item: fileTitle(entry),
    subtitle: entry.name,
    // Imagem não tem duração própria: um minuto é o ponto de partida mais comum.
    duration: seconds > 0 ? Math.ceil(seconds / 60) : 1,
  });
}

/** Som de fundo como item do programa: o motor da liturgia o toca pelo `ref_id`. */
export function backgroundSoundItem(
  sound: { id: string; name: string; fileName?: string },
  subtitle?: string
): LiturgyItem {
  const title = sound.name || (sound.fileName || "").replace(/\.[^.]+$/, "") || sound.id;
  return newItem(LiturgyItemTypeEnum.BG_SOUND, {
    id: newId(),
    ref_id: sound.id,
    item: title,
    subitem: title,
    subtitle,
    subtipo: "audio",
    duration: 5,
  });
}

/** Projeção de fundo como item do programa: o motor da liturgia a ativa pelo `ref_id`. */
export function backgroundProjectionItem(
  file: { id: string; name: string; type: "image" | "video" },
  subtitle?: string
): LiturgyItem {
  const title = (file.name || "").trim() || file.id;
  return newItem(LiturgyItemTypeEnum.BG_PROJECTION, {
    id: newId(),
    ref_id: file.id,
    item: title,
    subitem: title,
    subtitle,
    subtipo: file.type,
    duration: file.type === "video" ? 5 : 1,
  });
}

/** Pasta da biblioteca como item: comum (o operador escolhe na hora) ou série (passa o próximo). */
export function folderItem(path: string, title: string): LiturgyItem {
  return newItem(LiturgyItemTypeEnum.ARQUIVO, {
    id: newId(),
    subtipo: "dir",
    dir: path,
    item: title,
    duration: 5,
  });
}

/** Vídeo do YouTube como item do programa: o motor da liturgia o abre pelo link. */
export function onlineItem(video: {
  id: string;
  title: string;
  duration: number | null;
  channel?: string;
}): LiturgyItem {
  const seconds = video.duration ?? 0;
  return newItem(LiturgyItemTypeEnum.VIDEO_ONLINE, {
    id: newId(),
    url: `https://www.youtube.com/watch?v=${video.id}`,
    item: video.title,
    subtitle: video.channel || undefined,
    duration: seconds > 0 ? Math.ceil(seconds / 60) : 5,
  });
}

/** Prefixo do `ref_id` de um item de site que é design do Canva. */
export const CANVA_REF = "canva:";

/**
 * Design do Canva aberto no navegador, como item de site. O `view_url` do
 * Canva expira; o `ref_id` guarda o design para a execução pedir um novo.
 */
export function canvaSiteItem(design: { id: string; title: string; url: string }): LiturgyItem {
  return newItem(LiturgyItemTypeEnum.SITE, {
    id: newId(),
    url: design.url,
    item: design.title,
    subtitle: "Canva",
    duration: 5,
    ref_id: `${CANVA_REF}${design.id}`,
  });
}

/** O design do Canva por trás de um item de site, se for um. */
export function canvaDesignOf(item: Pick<LiturgyItem, "ref_id" | "tipo">): string | null {
  const ref = item.ref_id ?? "";
  return item.tipo === LiturgyItemTypeEnum.SITE && ref.startsWith(CANVA_REF)
    ? ref.slice(CANVA_REF.length)
    : null;
}

/** Trecho da Bíblia como item do programa: o título é a referência. */
export function bibleItem(ref: BiblePassage): LiturgyItem {
  return newItem(LiturgyItemTypeEnum.BIBLIA, {
    id: newId(),
    item: ref.reference,
    subitem: ref.reference,
    bible: ref,
    // Leitura curta: um minuto a cada três versículos, no mínimo um.
    duration: Math.max(1, Math.ceil(ref.verses.length / 3)),
  });
}
