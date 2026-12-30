import type { LiturgyItem } from "@/types/Liturgy";

import $path from "@/helpers/Path";
import { videoIdFromUrl } from "@/helpers/OnlineVideo";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import type { PreviewView } from "../components/StagePreview.vue";
import { KIND_ICONS } from "./kinds";
import { kindOf, kindOfPath } from "@/modules/liturgy/item";
import type { Playable } from "./playable";
import { needsModeChoice } from "./musicModes";

export function fileView(path: string, title: string): PreviewView {
  const kind = kindOfPath(path);
  if (kind === "image")
    return { kind: "image", title, icon: KIND_ICONS.image, playable: true, url: $path.local(path) };
  if (kind === "video")
    return { kind: "video", title, icon: KIND_ICONS.video, playable: true, url: $path.local(path) };
  return { kind: "other", title, icon: KIND_ICONS[kind], playable: true };
}

export function programView(item: LiturgyItem): PreviewView {
  const kind = kindOf(item);
  if (
    item.tipo === LiturgyItemTypeEnum.MUSICA &&
    item.id_music &&
    item.id_music > 0 &&
    !item.escolha
  ) {
    return {
      kind: "song",
      title: item.item,
      icon: KIND_ICONS.music,
      playable: true,
      songId: item.id_music,
      needsMode: needsModeChoice(item),
    };
  }
  if (item.tipo === LiturgyItemTypeEnum.VIDEO_ONLINE) {
    const videoId = videoIdFromUrl(item.url || item.subitem);
    if (videoId) {
      return {
        kind: "online",
        title: item.item,
        icon: KIND_ICONS.online_video,
        playable: true,
        videoId,
      };
    }
  }
  // Música personalizada: sem grade de slides na prévia, mas a versão em aberto também se escolhe aqui.
  if (needsModeChoice(item)) {
    return {
      kind: "other",
      title: item.item,
      icon: KIND_ICONS.music,
      playable: true,
      needsMode: true,
      hasInstrumental: !!item.has_instrumental_music,
    };
  }
  if (item.children?.length) {
    return {
      kind: "list",
      title: item.item,
      icon: KIND_ICONS[kind],
      playable: false,
      items: item.children.map((c) => c.title),
    };
  }
  if (item.bible) {
    return {
      kind: "text",
      title: item.item,
      icon: KIND_ICONS.bible,
      playable: true,
      text: item.bible.text,
      reference: item.bible.reference,
    };
  }
  if (kind === "note") {
    return {
      kind: "text",
      title: item.item,
      icon: KIND_ICONS.note,
      playable: true,
      text: item.subitem || item.item,
    };
  }
  if (item.tipo === LiturgyItemTypeEnum.ARQUIVO && item.dir) return fileView(item.dir, item.item);
  return { kind: "other", title: item.item, icon: KIND_ICONS[kind], playable: true };
}

/** Como o palco mostra um Playable em prévia. `item` é o do programa (ou o momento do filho). */
export function previewViewOf(target: Playable, item: LiturgyItem | null): PreviewView | null {
  if (target.type === "program") return item ? programView(item) : null;
  if (target.type === "file" || target.type === "folderFile")
    return fileView(target.entry.path, target.entry.name);
  if (target.type === "child") {
    const child = item?.children?.find((c) => c.id === target.childId);
    if (!child) return null;
    return child.path
      ? fileView(child.path, child.title)
      : { kind: "other", title: child.title, icon: KIND_ICONS[child.kind], playable: true };
  }
  if (target.type === "online") {
    return {
      kind: "online",
      title: target.title,
      icon: KIND_ICONS.online_video,
      playable: true,
      videoId: target.videoId,
    };
  }
  if (target.type === "canva") {
    return target.thumb
      ? {
          kind: "image",
          title: target.title,
          icon: KIND_ICONS.site,
          playable: true,
          url: target.thumb,
        }
      : { kind: "other", title: target.title, icon: KIND_ICONS.site, playable: true };
  }
  if (target.type === "bible") {
    const { reference, text } = target.ref;
    return {
      kind: "text",
      title: reference,
      icon: KIND_ICONS.bible,
      playable: true,
      text,
      reference,
    };
  }
  // A grade de prévia lê os slides do acervo; a música personalizada mostra só o título e o ▶.
  if (target.customId)
    return { kind: "other", title: target.title, icon: KIND_ICONS.music, playable: true };
  return {
    kind: "song",
    title: target.title,
    icon: KIND_ICONS.music,
    playable: true,
    songId: target.id_music,
    chooseMode: true,
  };
}
