import type { LiturgyItem, LiturgyMusicItem } from "@/types/Liturgy";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import { ICONS } from "@/config/Icons";
import { musicTitle } from "@root/config/musicCatalog.mjs";

import { DEFAULT_COLOR, newItem } from "./item";
import { lerHorario } from "./agenda";
import { cleanUtilityConfig, utilitySpec, utilitySummary } from "./utility";

export { DEFAULT_COLOR };

export type FormTranslator = (key: string, params?: Record<string, unknown>) => string;

export const COLORS = [
  "#00004F",
  "#1e40af",
  "#0891b2",
  "#059669",
  "#65a30d",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#db2777",
  "#475569",
  "#000000",
  "#ffffff",
];

export const DEFAULT_FORM_ERRORS = (): Record<string, string> => ({});

export const DEFAULT_FORM = (): LiturgyItem => ({
  id: "",
  tipo: LiturgyItemTypeEnum.ANOTACAO,
  item: "",
  subitem: "",
  cor: DEFAULT_COLOR,
  duration: 0,
  time: "",
  time_mode: "auto",
  dir: "",
  dir_info: "E",
  url: "",
  musica: -1,
  escolha: false,
  has_instrumental_music: false,
  subtipo: "",
  blocoId: "",
  overlay_id: "",
  overlay_action: "activate",
  linked_overlay_id: "",
  bible: undefined,
});

const ICON_MAP: Record<string, string> = {
  mp4: ICONS.MEDIA.VIDEO,
  webm: ICONS.MEDIA.VIDEO,
  mkv: ICONS.MEDIA.VIDEO,
  mov: ICONS.MEDIA.VIDEO,
  avi: ICONS.MEDIA.VIDEO,
  m4v: ICONS.MEDIA.VIDEO,
  mp3: ICONS.MEDIA.AUDIO,
  wav: ICONS.MEDIA.AUDIO,
  ogg: ICONS.MEDIA.AUDIO,
  flac: ICONS.MEDIA.AUDIO,
  aac: ICONS.MEDIA.AUDIO,
  m4a: ICONS.MEDIA.AUDIO,
  opus: ICONS.MEDIA.AUDIO,
  wma: ICONS.MEDIA.AUDIO,
  jpg: ICONS.MEDIA.IMAGE,
  jpeg: ICONS.MEDIA.IMAGE,
  png: ICONS.MEDIA.IMAGE,
  webp: ICONS.MEDIA.IMAGE,
  gif: ICONS.MEDIA.IMAGE,
  bmp: ICONS.MEDIA.IMAGE,
  heic: ICONS.MEDIA.IMAGE,
  heif: ICONS.MEDIA.IMAGE,
  pdf: ICONS.UI.FILE,
};

const isNoMusic = (form: LiturgyItem): boolean => {
  const id = Number(form.musica);
  return !form.musica || id === -1 || Number.isNaN(id);
};

/**
 * Regras únicas do formulário do item do culto. A liturgia e o programa
 * validam igual: todo item precisa apontar para algo que possa ser executado
 * (arquivo/pasta, música escolhida, link http(s), trecho bíblico, categoria
 * agendada ou módulo utilitário), não só ter um nome.
 */
export function validateWorshipItemForm(
  form: LiturgyItem,
  tr: FormTranslator
): Record<string, string> {
  const errors: Record<string, string> = {};
  const tipo = String(form.tipo || "");
  if (!tipo) {
    errors.tipo = tr("dialog.choose_type");
    return errors;
  }
  if (
    tipo !== LiturgyItemTypeEnum.ITENS_AGENDADOS &&
    tipo !== LiturgyItemTypeEnum.BIBLIA &&
    tipo !== "folder" &&
    !String(form.item || "").trim()
  ) {
    errors.item = tr("dialog.set_name");
  }
  if (tipo === LiturgyItemTypeEnum.BIBLIA && !form.bible) {
    errors.bible = tr("dialog.choose_verse");
  }
  if (tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS && !(form.ref_id || form.id)) {
    errors.ref_id = tr("dialog.choose_scheduled");
  }
  if (tipo === LiturgyItemTypeEnum.UTILITY && !utilitySpec(form.util_module)) {
    errors.util_module = tr("utility.choose_module");
  }
  if (tipo === LiturgyItemTypeEnum.ARQUIVO && !String(form.dir || "").trim()) {
    errors.dir = tr("dialog.missing_file");
  }
  if (tipo === "folder" && !String(form.dir || "").trim()) {
    errors.dir = tr("dialog.missing_folder");
  }
  if (
    tipo === LiturgyItemTypeEnum.VIDEO_ONLINE &&
    !/^https?:\/\//i.test(String(form.url || "").trim())
  ) {
    errors.url = tr("dialog.missing_url");
  }
  if (tipo === LiturgyItemTypeEnum.MUSICA && !form.escolha && isNoMusic(form)) {
    errors.item = tr("dialog.missing_music");
  }
  return errors;
}

export interface WorshipItemBuildOptions {
  tr: FormTranslator;
  musicById?: (id: number) => LiturgyMusicItem | undefined;
  scheduledCategoryName?: (id: string) => string | undefined;
  scheduledForToday?: (catId: string) => Record<string, unknown> | undefined;
  overlaySlotName?: (id: string) => string | undefined;
  normalizeUrl?: (url: string) => string;
  newId?: () => string;
}

function generatedId(): string {
  return crypto.randomUUID?.() ?? `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Monta o `LiturgyItem` a partir do rascunho do formulário. É o único
 * construtor: a liturgia e o programa usam o mesmo item, e o programa só
 * acrescenta os campos próprios (`subtitle`, `fill`, filhos de momento).
 */
export function buildWorshipItemFromForm(
  form: LiturgyItem,
  opts: WorshipItemBuildOptions
): LiturgyItem {
  const f = form;
  const tr = opts.tr;
  const itemId = f.id || opts.newId?.() || generatedId();
  const duration = Math.max(0, Math.round(Number(f.duration) || 0));
  const hora = lerHorario(f.time);
  const rawTipo = String(f.tipo || "");
  const canonicalTipo =
    rawTipo === "folder"
      ? LiturgyItemTypeEnum.ARQUIVO
      : rawTipo === "moment"
        ? LiturgyItemTypeEnum.MOMENTO
        : f.tipo;
  const built: Partial<LiturgyItem> = {
    ...newItem(canonicalTipo, { id: itemId }),
    ...f,
    id: itemId,
    tipo: canonicalTipo,
    duration,
    time: f.blocoId ? "" : hora,
    time_mode: !f.blocoId && hora ? "manual" : "auto",
  };

  switch (rawTipo) {
    case "folder": {
      built.subtipo = "dir";
      built.dir = f.dir || "";
      built.item = String(f.item || "").trim() || f.dir.split(/[\\/]/).filter(Boolean).pop() || "";
      built.subitem = `${tr("inputs.folder_prefix")} ${built.dir}`.trim();
      built.children = undefined;
      break;
    }
    case "moment":
    case LiturgyItemTypeEnum.MOMENTO:
      built.children = Array.isArray(f.children) ? f.children : [];
      built.item = f.item || tr("types.momento");
      break;
    case LiturgyItemTypeEnum.ANOTACAO:
      built.subitem = f.subitem || "";
      break;
    case LiturgyItemTypeEnum.SITE:
      built.url = (opts.normalizeUrl ?? ((url: string) => url))(f.url);
      built.subitem = `${tr("inputs.site_prefix")} ${built.url}`.trim();
      break;
    case LiturgyItemTypeEnum.ARQUIVO: {
      const dir = f.dir || "";
      const isDir = f.subtipo === "dir" || dir.endsWith("/") || dir.endsWith("\\");
      built.subtipo = isDir ? "dir" : "arq";
      built.subitem = `${isDir ? tr("inputs.folder_prefix") : tr("inputs.file_prefix")} ${dir}`;
      break;
    }
    case LiturgyItemTypeEnum.MUSICA: {
      if (f.escolha || isNoMusic(f)) {
        built.escolha = true;
        built.musica = -1;
        built.subtipo = "escolha";
        built.subitem = tr("placeholders.music_choose");
        delete built.id_music;
        delete built.ref_id;
      } else {
        const m = opts.musicById?.(Number(f.musica));
        built.escolha = false;
        built.subtipo = f.subtipo || MusicActionEnum.SUNG;
        built.id_music = Number(f.musica);
        built.subitem = m
          ? musicTitle(m, tr("data.music_prefix"))
          : f.subitem || `${tr("data.music_prefix")} #${f.musica}`;
        if (m) {
          if (m.custom_song_id) built.ref_id = m.custom_song_id;
          else delete built.ref_id;
        } else if (f.ref_id) {
          // Catálogo indisponível (ou música personalizada ainda não carregada):
          // não perde o vínculo que já estava no item.
          built.ref_id = f.ref_id;
        }
      }
      break;
    }
    case LiturgyItemTypeEnum.ITENS_AGENDADOS: {
      const catId = String(f.ref_id || f.id || "");
      built.ref_id = catId;
      built.item = opts.scheduledCategoryName?.(catId) || f.item || "";
      const sched = catId ? opts.scheduledForToday?.(catId) : undefined;
      const arquivo = sched ? String(sched.arquivo || "") : "";
      if (arquivo) {
        const ext = arquivo.split(".").pop()?.toLowerCase() || "";
        const icon = ICON_MAP[ext] || ICONS.UI.FILE;
        const filename = arquivo.split(/[\\/]/).pop() || arquivo;
        built.subitem = `${icon}|||${filename}`;
      } else {
        built.subitem = "";
      }
      break;
    }
    case LiturgyItemTypeEnum.VIDEO_ONLINE:
      built.url = f.url || "";
      built.subitem = f.subitem || built.url;
      break;
    case LiturgyItemTypeEnum.MEDIA_LIBRARY:
      built.ref_id = f.ref_id;
      built.dir = f.dir || "";
      built.subtipo = f.subtipo || "";
      built.item = f.item || f.subitem || "";
      built.subitem = f.subitem || "";
      break;
    case LiturgyItemTypeEnum.BG_PROJECTION:
      built.ref_id = f.ref_id;
      built.dir = f.dir || "";
      built.subtipo = f.subtipo || "";
      built.item = f.item || f.subitem || "";
      built.subitem = f.subitem || "";
      break;
    case LiturgyItemTypeEnum.BG_SOUND:
      built.ref_id = f.ref_id;
      built.dir = f.dir || "";
      built.subtipo = "audio";
      built.item = f.item || f.subitem || "";
      built.subitem = f.subitem || "";
      break;
    case LiturgyItemTypeEnum.ANUNCIOS: {
      const children = Array.isArray(f.children) ? f.children : [];
      built.children = children;
      built.item = f.item || tr("types.anuncios");
      built.subitem =
        children.length === 1
          ? tr("anuncios.count_one")
          : children.length > 1
            ? tr("anuncios.count_many", { count: children.length })
            : "";
      break;
    }
    case LiturgyItemTypeEnum.OVERLAY: {
      const slotName = f.overlay_id ? opts.overlaySlotName?.(f.overlay_id) : undefined;
      built.overlay_id = f.overlay_id || "";
      built.overlay_action = f.overlay_action || "activate";
      const defaultLabel =
        (built.overlay_action === "activate" ? tr("overlay.activate") : tr("overlay.deactivate")) +
        ": " +
        (slotName || built.overlay_id);
      built.item = String(f.item || "").trim() || defaultLabel;
      built.subitem = slotName || built.overlay_id;
      break;
    }
    case LiturgyItemTypeEnum.BIBLIA:
      built.item = f.item || f.bible?.reference || tr("types.biblia");
      built.subitem = f.bible?.reference || "";
      break;
    case LiturgyItemTypeEnum.UTILITY: {
      const config = cleanUtilityConfig(f.util_module, f.util_config || {});
      const autoStart = !!f.util_autostart && !!utilitySpec(f.util_module)?.canAutoStart;
      built.util_module = f.util_module;
      built.util_config = config;
      built.util_autostart = autoStart;
      built.subitem = utilitySummary(f.util_module, config, autoStart, tr);
      break;
    }
  }

  if (canonicalTipo !== LiturgyItemTypeEnum.UTILITY) {
    delete built.util_module;
    delete built.util_config;
    delete built.util_autostart;
  }
  if (canonicalTipo !== LiturgyItemTypeEnum.BIBLIA) delete built.bible;
  if (
    canonicalTipo !== LiturgyItemTypeEnum.ANUNCIOS &&
    canonicalTipo !== LiturgyItemTypeEnum.MOMENTO
  ) {
    built.children = undefined;
  }

  const clean: Partial<LiturgyItem> = { ...built, id: itemId };
  delete clean.blocoId;
  return clean as LiturgyItem;
}
