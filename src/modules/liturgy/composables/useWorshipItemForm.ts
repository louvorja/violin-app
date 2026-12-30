import type { LiturgyItem, LiturgyMusicItem, ScheduledCategory } from "@/types/Liturgy";
import { ref, type ComputedRef, type Ref } from "vue";
import { AUDIO_EXT, VIDEO_EXT } from "@/constants/FileTypes";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { musicTitle } from "@root/config/musicCatalog.mjs";

import type { OverlaySlot } from "@/types/Overlay";
import { canLinkOverlay } from "../overlayLink";
import { horarioDoTitulo } from "../titleTime";
import {
  DEFAULT_FORM,
  DEFAULT_FORM_ERRORS,
  buildWorshipItemFromForm,
  validateWorshipItemForm,
  type FormTranslator,
  type WorshipItemBuildOptions,
} from "../itemForm";

export interface WorshipItemFormOptions {
  t: FormTranslator;
  scheduledCategories: Ref<ScheduledCategory[]> | ComputedRef<ScheduledCategory[]>;
  getMusicById?: (id: number) => LiturgyMusicItem | undefined;
  overlaySlots?: Ref<OverlaySlot[]> | ComputedRef<OverlaySlot[]>;
  typeLabel?: (tipo: string) => string;
  folderLabelOf?: (path: string) => string;
  /** Programa: o título de uma pasta acompanha o nome dela enquanto for automático. */
  folderTitleFollowsDir?: boolean;
  /** Liturgia e programa preenchem Hora a partir do título (ex.: "08:30 Louvor"). */
  inferTimeFromTitle?: boolean;
  isEditing?: () => boolean;
  normalizeUrl?: (url: string) => string;
  scheduledCategoryName?: (id: string) => string | undefined;
  scheduledForToday?: (catId: string) => Record<string, unknown> | undefined;
  newId?: () => string;
  onFileDirChange?: () => void;
  onFileSelectionReset?: () => void;
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/**
 * Estado e regras do formulário do item do culto, usados pela liturgia e pelo
 * programa. A liturgia é a base: tipo, nome automático, música, agendados,
 * horário pelo título, validação e construção do `LiturgyItem` vivem aqui.
 * O programa só acrescenta os campos dele (subtítulo, fill, filhos, pasta).
 */
export function useWorshipItemForm(options: WorshipItemFormOptions) {
  const {
    t,
    scheduledCategories,
    getMusicById,
    overlaySlots,
    typeLabel,
    folderLabelOf,
    folderTitleFollowsDir = false,
    inferTimeFromTitle = true,
    isEditing,
    normalizeUrl,
    scheduledForToday,
    newId,
    onFileDirChange,
    onFileSelectionReset,
  } = options;

  const form = ref<LiturgyItem>(DEFAULT_FORM());
  const formErrors = ref<Record<string, string>>(DEFAULT_FORM_ERRORS());
  /** Nome que o formulário preencheu a partir do tipo; um nome escrito pelo operador o substitui. */
  let autoItemTitle = "";
  let titleTimeEnabled = true;

  const typeLabelOf = (tipo: string): string => (typeLabel ? typeLabel(tipo) : t(`types.${tipo}`));

  const isAutoItemTitle = (value?: string | null): boolean =>
    !!autoItemTitle && String(value ?? "") === autoItemTitle;

  function fillTimeFromTitle(): void {
    if (!inferTimeFromTitle || form.value.blocoId) return;
    if (!titleTimeEnabled) return;
    form.value.time = horarioDoTitulo(form.value.item);
    form.value.time_mode = form.value.time ? "manual" : "auto";
  }

  function resetForm(
    initial: Partial<LiturgyItem> | null = null,
    opts: {
      blockId?: string | null;
      isNew?: boolean;
      original?: Pick<LiturgyItem, "time_mode"> | null;
    } = {}
  ): void {
    const next: LiturgyItem = { ...DEFAULT_FORM(), ...(initial ?? {}) };
    if ("blockId" in opts) next.blocoId = opts.blockId ?? "";
    // Compatibilidade com itens agendados legados que guardavam a categoria em `id`.
    if (next.tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS && !next.ref_id && next.id) {
      next.ref_id = next.id;
    }
    if (!next.blocoId && next.time_mode === "auto") next.time = "";
    if (next.subtipo === "ja" || next.subtipo === "div") next.subtipo = "sung";
    form.value = next;
    autoItemTitle = "";
    const isNew = opts.isNew ?? !next.id;
    titleTimeEnabled = isNew || next.time_mode !== "manual";
    formErrors.value = DEFAULT_FORM_ERRORS();
    if (inferTimeFromTitle && opts.original?.time_mode !== "auto") fillTimeFromTitle();
  }

  function setFormField(field: string, value: unknown): void {
    const previousDir = form.value.dir;
    (form.value as unknown as Record<string, unknown>)[field] = value;
    if (field === "item" && value !== autoItemTitle) autoItemTitle = "";
    if (field === "time" && inferTimeFromTitle) titleTimeEnabled = false;
    if (field === "dir" && form.value.tipo === LiturgyItemTypeEnum.ARQUIVO) {
      form.value.ref_id = undefined;
      onFileDirChange?.();
    }
    if (folderTitleFollowsDir && field === "dir" && String(form.value.tipo) === "folder") {
      const title = String(form.value.item || "").trim();
      const labelOf = folderLabelOf ?? baseName;
      const label = labelOf(String(value || ""));
      const previousLabel = previousDir ? labelOf(previousDir) : "";
      if (!title || title === autoItemTitle || title === previousLabel) {
        autoItemTitle = label;
        form.value.item = label;
      }
    }
    if (field === "blocoId") {
      form.value.time = "";
      form.value.time_mode = "auto";
    }
    if (field === "item" || field === "blocoId") fillTimeFromTitle();
    if (formErrors.value[field]) delete formErrors.value[field];
  }

  function onTypeChange(): void {
    if (!isEditing?.()) form.value.id = "";
    onFileSelectionReset?.();
    const tipo = String(form.value.tipo || "");
    const titulo = String(form.value.item ?? "").trim();
    if (!titulo || form.value.item === autoItemTitle) {
      autoItemTitle = typeLabelOf(tipo);
      form.value.item = autoItemTitle;
      delete formErrors.value.item;
    }
    if (form.value.tipo !== LiturgyItemTypeEnum.MUSICA) {
      form.value.musica = -1;
      form.value.escolha = false;
      form.value.has_instrumental_music = false;
      form.value.id_music = undefined;
    }
    form.value.url = "";
    form.value.subitem = "";
    if (form.value.tipo !== LiturgyItemTypeEnum.OVERLAY) {
      form.value.overlay_id = "";
      form.value.overlay_action = "activate";
    }
    form.value.dir = "";
    form.value.ref_id = undefined;
    form.value.subtipo = "";
    if (form.value.tipo !== LiturgyItemTypeEnum.BIBLIA) form.value.bible = undefined;
    // Os filhos de um tipo não valem para o próximo (anúncios ≠ momento).
    form.value.children = undefined;
    if (form.value.tipo === LiturgyItemTypeEnum.MUSICA && form.value.musica === -1) {
      form.value.escolha = true;
    }
    form.value.linked_overlay_id = "";
    if (form.value.tipo !== LiturgyItemTypeEnum.UTILITY) {
      form.value.util_module = undefined;
      form.value.util_config = undefined;
      form.value.util_autostart = undefined;
    }
  }

  function setMusicChoice(later: boolean | string): void {
    form.value.escolha = !!later;
    if (later) {
      form.value.musica = -1;
      form.value.id_music = undefined;
      form.value.ref_id = undefined;
    }
    if (!canLinkOverlay(form.value)) form.value.linked_overlay_id = "";
  }

  function onMusicChange(): void {
    const id = Number(form.value.musica);
    if (id === -1 || id === 0 || Number.isNaN(id)) return;
    // Uma música real escolhida não pode continuar marcada como "escolher depois"
    // mesmo que o catálogo ainda não tenha carregado os metadados dela.
    form.value.escolha = false;
    const m = getMusicById?.(id);
    if (!m) return;
    form.value.has_instrumental_music = !!m.has_instrumental_music;
    form.value.ref_id = m.custom_song_id || undefined;
    const name = String(m.name || "").trim();
    if (!name) return;
    form.value.subitem = musicTitle(m, t("data.music_prefix"));
    const title = String(form.value.item || "").trim();
    if (!title || isAutoItemTitle(title)) {
      autoItemTitle = name;
      form.value.item = name;
    }
  }

  function onScheduledCategoryChange(): void {
    const catId = String(form.value.ref_id || "");
    const cat = scheduledCategories.value.find((c) => String(c.id) === catId);
    if (cat) setFormField("item", cat.nome);
    const sched = catId ? scheduledForToday?.(catId) : undefined;
    const arquivo = sched ? String(sched.arquivo || "") : "";
    const ext = arquivo.split(".").pop()?.toLowerCase() || "";
    const isMedia = [...VIDEO_EXT, ...AUDIO_EXT].includes(ext);
    if (isMedia) {
      const dur = sched?.duracao;
      form.value.duration = typeof dur === "number" && dur > 0 ? Math.round(dur / 60) : 0;
    } else {
      form.value.duration = 0;
    }
  }

  function validate(): Record<string, string> {
    return validateWorshipItemForm(form.value, t);
  }

  function buildItem(overrides: Partial<WorshipItemBuildOptions> = {}): LiturgyItem {
    return buildWorshipItemFromForm(form.value, {
      tr: t,
      musicById: getMusicById,
      scheduledCategoryName:
        options.scheduledCategoryName ??
        ((id) => scheduledCategories.value.find((c) => String(c.id) === String(id))?.nome),
      scheduledForToday,
      overlaySlotName: (id) => overlaySlots?.value.find((slot) => slot.id === id)?.name,
      normalizeUrl,
      newId,
      ...overrides,
    });
  }

  return {
    form,
    formErrors,
    isAutoItemTitle,
    fillTimeFromTitle,
    resetForm,
    setFormField,
    onTypeChange,
    setMusicChoice,
    onMusicChange,
    onScheduledCategoryChange,
    validate,
    buildItem,
  };
}
