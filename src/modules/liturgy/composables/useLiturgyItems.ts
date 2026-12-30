import type { LiturgyBlock, LiturgyEntry, LiturgyItem, LiturgyMusicItem, ScheduledCategory } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { useLiturgyI18n, chaveLiturgia } from "../i18n";
import { requestLiturgyImport } from "../openRequests";
import { agendaEntriesParaPersistir, lerHorario, prepararAgendaEntries } from "../agenda";
import {
  findLiturgyItem,
  flattenLiturgyItems,
  newLiturgyBlock,
  normalizeLiturgyEntries,
  removeLiturgyItem,
  updateLiturgyItem,
} from "../entries";

import { useLiturgyExecution } from "./useLiturgyExecution";
import { useWorshipItemForm } from "./useWorshipItemForm";
import { loadWorshipMusics } from "../musics";
import { COLORS, DEFAULT_COLOR, DEFAULT_FORM } from "../itemForm";
export { COLORS, DEFAULT_COLOR, DEFAULT_FORM, DEFAULT_FORM_ERRORS } from "../itemForm";
import { ref, shallowRef, computed, watch, type Ref, type WritableComputedRef } from "vue";
import $liturgy from "@/helpers/Liturgy";
import $database from "@/helpers/Database";
import { ICONS } from "@/config/Icons";
import $alert from "@/helpers/Alert";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import Platform from "@/helpers/Platform";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { readAllSlots as readAllOverlaySlots } from "@/helpers/Overlay";
import type { OverlaySlot } from "@/types/Overlay";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";

import { localPathOf } from "@/helpers/FilePath";
import { useMusicCatalog } from "@/composables/useMusicCatalog";
import { musicTitle } from "@root/config/musicCatalog.mjs";
import {
  importLiturgyFile,
  LITURGY_FILE_ACCEPT,
  removeLiturgyFile,
  validateLiturgyFile,
} from "@/helpers/LiturgyFiles";

interface VideoItem {
  id: string;
  name: string;
  url: string;
  createdAt?: string;
  source?: "custom" | "online";
  origin?: string;
  originIcon?: string;
  channelId?: string;
  channelName?: string;
  playlistId?: string;
  playlistName?: string;
  categoryId?: string;
  categoryName?: string;
  categoryIcon?: string;
  categoryIconType?: "icon" | "image";
  categoryColor?: string;
}

interface VideoCategory {
  id: string;
  name: string;
  icon?: string;
  iconType?: "icon" | "image";
  color?: string;
}

interface OnlineVideoDefaultItem {
  title: string;
  url: string;
}

interface OnlineApiVideo {
  video_id: string;
  playlist_id: string;
  title: string;
}

interface OnlineApiData {
  channels?: { channel_id: string; title?: string; default_image: string }[];
  playlists?: { playlist_id: string; channel_id: string; title: string }[];
  videos?: OnlineApiVideo[];
}

export function useLiturgyItems(
  activeDay: Ref<number>,
  scheduledCategories: Ref<ScheduledCategory[]>
) {
  const { t, locale } = useLiturgyI18n();
  /** Prefixo de idioma das tabelas do banco (`pt_musics`, `es_musics`). */
  const idioma = (): string => (typeof locale.value === "string" ? locale.value : "pt");

  const dialog = ref(false);
  const editIndex = ref(-1);
  const fileImporting = ref(false);
  let selectedFile: File | null = null;
  let fileSaveToken = 0;
  watch(
    dialog,
    (open) => {
      if (!open) {
        selectedFile = null;
        fileSaveToken++;
        fileImporting.value = false;
      }
    },
    { flush: "sync" }
  );
  // Catálogo inteiro (≈1.900 músicas) que só é trocado, nunca alterado por dentro: um
  // `ref` profundo envolvia cada música em proxy e triplicava o custo de prepará-lo.
  const musicsCache = shallowRef<LiturgyMusicItem[] | null>(null);
  const isDraggingOver = ref(false);
  const menuOpen = ref(false);
  const overlaySlots = ref<OverlaySlot[]>([]);
  const overlaySlotsLoaded = ref(false);

  const { executeItem, playMusic, openLyric, openUrl, openFile, isYoutube } = useLiturgyExecution();

  async function loadOverlaySlots(): Promise<void> {
    if (overlaySlotsLoaded.value) return;
    overlaySlots.value = await readAllOverlaySlots();
    overlaySlotsLoaded.value = true;
  }

  useBroadcastListener(BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED, () => {
    overlaySlotsLoaded.value = false;
    overlaySlots.value = [];
  });

  const entries: WritableComputedRef<LiturgyEntry[]> = computed({
    get() {
      return prepararAgendaEntries($liturgy.entries(activeDay.value));
    },
    set(val: LiturgyEntry[]) {
      $liturgy.set(agendaEntriesParaPersistir(val), activeDay.value);
    },
  });

  /** Itens na ordem visual (sem os contêineres de bloco). */
  const items: WritableComputedRef<LiturgyItem[]> = computed({
    get: () => flattenLiturgyItems(entries.value),
    set: () => {
      /* a gravação passa por `entries` */
    },
  });

  const blocks = computed(
    (): LiturgyBlock[] => entries.value.filter(isWorshipBlock) as LiturgyBlock[]
  );

  const totalDuration = computed(() =>
    items.value.reduce((s, i) => s + (Number(i.duration) || 0), 0)
  );

  const { musics: musicsList } = useMusicCatalog(() => musicsCache.value || []);
  // Cada item exibido procurava sua música no catálogo inteiro (≈1.900 entradas).
  const musicById = computed(() => new Map(musicsList.value.map((m) => [Number(m.id_music), m])));

  const itemForm = useWorshipItemForm({
    t,
    scheduledCategories,
    getMusicById: (id) => musicById.value.get(id),
    overlaySlots,
    inferTimeFromTitle: true,
    isEditing: () => editIndex.value >= 0,
    normalizeUrl: (url) => $liturgy.validateUrl?.(url) ?? url,
    scheduledCategoryName: (id) =>
      scheduledCategories.value.find((category) => String(category.id) === String(id))?.nome,
    scheduledForToday: (catId) => {
      const activeDate = $liturgy.getActiveDate?.();
      const find = $liturgy.findScheduledForToday;
      return typeof find === "function"
        ? (find(catId, activeDate) as Record<string, unknown> | undefined)
        : undefined;
    },
    onFileDirChange: () => {
      selectedFile = null;
    },
    onFileSelectionReset: () => {
      selectedFile = null;
    },
  });
  const {
    form,
    formErrors,
    isAutoItemTitle,
    resetForm,
    setFormField,
    onTypeChange,
    setMusicChoice,
    onMusicChange,
    onScheduledCategoryChange,
    validate: validateItemForm,
    buildItem,
  } = itemForm;

  /* ============== Listing ============== */
  function isChecked(item: LiturgyItem): boolean {
    return $liturgy.isCheckedToday(item);
  }

  function toggleChecked(item: LiturgyItem): void {
    $liturgy.toggleChecked(item.id, activeDay.value);
    entries.value = [...entries.value];
  }

  function onReorder(value: LiturgyEntry[]): void {
    entries.value = normalizeLiturgyEntries(value);
  }

  /** Obsoleto no modelo de blocos aninhados; mantido como no-op para a timeline antiga. */
  function adjustBlocoAssignment(_itemId: string): void {}

  /* ============== Blocos ============== */
  const blockDialog = ref(false);
  const editingBlockId = ref<string | null>(null);
  const blockForm = ref({ label: "", time: "", cor: DEFAULT_COLOR });

  function openBlockDialog(block?: LiturgyBlock | string | null): void {
    const id = typeof block === "string" ? block : (block?.id ?? null);
    const rawEntries = $liturgy.entries(activeDay.value);
    const target =
      id !== null
        ? (rawEntries.find(
            (entry): entry is LiturgyBlock => isWorshipBlock(entry) && entry.id === id
          ) ?? null)
        : null;
    editingBlockId.value = target?.id ?? null;
    blockForm.value = {
      label: target?.label ?? "",
      time: target?.time ?? "",
      cor: target?.cor ?? DEFAULT_COLOR,
    };
    blockDialog.value = true;
  }

  function saveBlock(): void {
    const label = blockForm.value.label.trim();
    if (!label) return;
    const time = lerHorario(blockForm.value.time);
    const nextEntries = [...$liturgy.entries(activeDay.value)];
    if (editingBlockId.value) {
      const idx = nextEntries.findIndex(
        (entry) => isWorshipBlock(entry) && entry.id === editingBlockId.value
      );
      if (idx >= 0) {
        const current = nextEntries[idx] as LiturgyBlock;
        nextEntries[idx] = {
          ...current,
          label,
          time: time || "",
          time_mode: time ? "manual" : "auto",
          cor: blockForm.value.cor || DEFAULT_COLOR,
        };
      }
    } else {
      nextEntries.push(
        newLiturgyBlock(label, {
          time: time || undefined,
          time_mode: time ? "manual" : "auto",
          cor: blockForm.value.cor || DEFAULT_COLOR,
        })
      );
    }
    entries.value = normalizeLiturgyEntries(nextEntries);
    blockDialog.value = false;
  }

  function confirmRemoveBlock(blockId: string): void {
    const block = blocks.value.find((b) => b.id === blockId);
    if (!block) return;
    $alert.yesno({ text: chaveLiturgia("dialog.remove_block_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;
      const nextEntries = [...$liturgy.entries(activeDay.value)];
      const idx = nextEntries.findIndex((entry) => isWorshipBlock(entry) && entry.id === blockId);
      if (idx >= 0) {
        // Os itens do bloco não somem junto: viram soltos no mesmo ponto do array.
        nextEntries.splice(idx, 1, ...block.items);
        entries.value = normalizeLiturgyEntries(nextEntries);
      }
      blockDialog.value = false;
    });
  }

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

  function subtitleFor(item: LiturgyItem): string {
    if (item.tipo === LiturgyItemTypeEnum.MUSICA && item.escolha)
      return t("placeholders.music_choose");
    if (item.tipo === LiturgyItemTypeEnum.MUSICA) {
      const music = musicById.value.get(Number(item.id_music || item.musica));
      if (music) return musicTitle(music, t("data.music_prefix"));
    }
    // ITENS_AGENDADOS: re-resolve dinamicamente contra a data ativa (não snapshot).
    if (item.tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS) {
      const activeDate = $liturgy.getActiveDate();
      const sched = $liturgy.findScheduledForToday(item.ref_id || item.id, activeDate);
      const arquivo = sched ? String((sched as Record<string, unknown>).arquivo || "") : "";
      if (arquivo) {
        const ext = arquivo.split(".").pop()?.toLowerCase() || "";
        const icon = ICON_MAP[ext] || ICONS.UI.FILE;
        const filename = arquivo.split(/[\\/]/).pop() || arquivo;
        return `${icon}|||${filename}`;
      }
      return "";
    }
    return item.subitem || "";
  }

  /* ============== Color ============== */
  function changeColor(target: LiturgyItem | number): void {
    const item = typeof target === "number" ? items.value[target] : target;
    if (!item) return;
    const current = item.cor || DEFAULT_COLOR;
    const idx = COLORS.findIndex((c) => c.toLowerCase() === current.toLowerCase());
    const next = COLORS[(idx + 1) % COLORS.length];
    entries.value = updateLiturgyItem($liturgy.entries(activeDay.value), item.id, { cor: next });
  }

  /* ============== Bulk actions ============== */
  function markAll(checked: boolean): void {
    menuOpen.value = false;
    items.value.forEach((item) => {
      const isCheckedNow = $liturgy.isCheckedToday(item);
      if (checked !== isCheckedNow) {
        $liturgy.toggleChecked(item.id, activeDay.value);
      }
    });
    entries.value = [...entries.value];
  }

  function invertSelection(): void {
    menuOpen.value = false;
    items.value.forEach((item) => {
      $liturgy.toggleChecked(item.id, activeDay.value);
    });
    entries.value = [...entries.value];
  }

  function removeDone(): void {
    menuOpen.value = false;
    $alert.yesno({ text: chaveLiturgia("dialog.remove_done_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;
      let next = $liturgy.entries(activeDay.value);
      for (const item of flattenLiturgyItems(next)) {
        if ($liturgy.isCheckedToday(item)) next = removeLiturgyItem(next, item.id);
      }
      entries.value = normalizeLiturgyEntries(next);
    });
  }

  /* ============== Dialog ============== */
  function openItemDialog(target?: LiturgyItem | number): void {
    const flat = items.value;
    const index =
      typeof target === "number"
        ? target
        : target
          ? flat.findIndex((item) => item.id === target.id)
          : -1;
    const item = index >= 0 ? flat[index] : null;
    selectedFile = null;
    fileSaveToken++;
    fileImporting.value = false;
    editIndex.value = index;
    const initial = item ? { ...DEFAULT_FORM(), ...item } : null;
    const owner = item
      ? entries.value.find(
          (entry) => isWorshipBlock(entry) && entry.items.some((child) => child.id === item.id)
        )
      : null;
    const original = item ? $liturgy.get(item.id, activeDay.value) : null;
    resetForm(initial, {
      blockId: owner && isWorshipBlock(owner) ? owner.id : "",
      isNew: index < 0,
      original: original ?? null,
    });
    dialog.value = true;
    void loadOverlaySlots();
  }

  function quickAdd(tipo: LiturgyItemTypeEnum): void {
    openItemDialog();
    form.value.tipo = tipo;
    onTypeChange();
  }

  function appendToBlock(entries: LiturgyEntry[], blockId: string, item: LiturgyItem): void {
    const block = entries.find(
      (entry): entry is LiturgyBlock => isWorshipBlock(entry) && entry.id === blockId
    );
    if (block) block.items.push(item);
    else entries.push(item);
  }

  async function saveItem(): Promise<void> {
    if (fileImporting.value) return;
    const f = form.value;

    const errors = validateItemForm();
    if (Object.keys(errors).length) {
      formErrors.value = errors;
      return;
    }

    if (f.tipo === LiturgyItemTypeEnum.ARQUIVO && selectedFile) {
      const file = selectedFile;
      const token = ++fileSaveToken;
      fileImporting.value = true;
      try {
        const stored = await importLiturgyFile(file);
        if (!dialog.value || form.value !== f || token !== fileSaveToken || selectedFile !== file) {
          // Só este save criou a referência; nunca apague arquivos já salvos,
          // que podem ser compartilhados por cópias ou pela biblioteca.
          await removeLiturgyFile(stored.ref_id);
          return;
        }
        Object.assign(f, stored);
        selectedFile = null;
      } catch (error) {
        if (form.value === f && token === fileSaveToken) {
          formErrors.value.dir = t(liturgyFileErrorKey(error));
        }
        return;
      } finally {
        if (token === fileSaveToken) fileImporting.value = false;
      }
    }

    const targetBlockId = f.blocoId || null;
    const isEditing = editIndex.value >= 0;
    const finalItem = buildItem();
    const itemId = finalItem.id;

    let next = normalizeLiturgyEntries($liturgy.entries(activeDay.value));
    let origBlockId: string | null = null;
    let origEntryIndex = -1;
    let origItemIndex = -1;
    if (isEditing) {
      for (let i = 0; i < next.length; i++) {
        const entry = next[i];
        if (isWorshipBlock<LiturgyItem>(entry)) {
          const itemIndex = entry.items.findIndex((item) => item.id === itemId);
          if (itemIndex >= 0) {
            origBlockId = entry.id;
            origEntryIndex = i;
            origItemIndex = itemIndex;
            break;
          }
        } else if (entry.id === itemId) {
          origEntryIndex = i;
          break;
        }
      }
    }

    const samePlace =
      isEditing && origEntryIndex >= 0 && (origBlockId ?? "") === (targetBlockId ?? "");
    if (samePlace) {
      if (origBlockId) {
        const block = next[origEntryIndex] as LiturgyBlock;
        next[origEntryIndex] = {
          ...block,
          items: block.items.map((item, idx) => (idx === origItemIndex ? finalItem : item)),
        };
      } else {
        next[origEntryIndex] = finalItem;
      }
    } else {
      if (isEditing) next = removeLiturgyItem(next, itemId);
      if (targetBlockId) appendToBlock(next, targetBlockId, finalItem);
      else next.push(finalItem);
    }
    entries.value = next;
    dialog.value = false;
  }

  function confirmRemove(target?: LiturgyItem | number, fromDialog = false): void {
    const item =
      typeof target === "number"
        ? items.value[target]
        : target && typeof target === "object"
          ? target
          : undefined;
    if (!item) return;
    const id = item.id;

    $alert.yesno({ text: chaveLiturgia("dialog.remove_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;
      entries.value = removeLiturgyItem($liturgy.entries(activeDay.value), id);
      if (fromDialog) dialog.value = false;
    });
  }

  function cloneItem(target: LiturgyItem | number): void {
    const item = typeof target === "number" ? items.value[target] : target;
    if (!item) return;
    const clone: LiturgyItem & { checked_days?: string } = {
      ...item,
      id: crypto.randomUUID?.() ?? `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      checked: "",
    };
    delete clone.checked_days;
    let next = normalizeLiturgyEntries($liturgy.entries(activeDay.value));
    let placed = false;
    next = next.map((entry) => {
      if (!isWorshipBlock<LiturgyItem>(entry)) return entry;
      const idx = entry.items.findIndex((child) => child.id === item.id);
      if (idx < 0) return entry;
      placed = true;
      const items = [...entry.items];
      items.splice(idx + 1, 0, clone);
      return { ...entry, items };
    });
    if (!placed) {
      const idx = next.findIndex((entry) => !isWorshipBlock(entry) && entry.id === item.id);
      if (idx >= 0) next.splice(idx + 1, 0, clone);
      else next.push(clone);
    }
    entries.value = next;
  }

  function confirmClear(stopTimer?: () => void): void {
    if (!entries.value.length) return;
    $alert.yesno({ text: chaveLiturgia("dialog.clear_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;
      entries.value = [];
      if (stopTimer) stopTimer();
    });
  }

  function openSite(): void {
    openUrl(form.value.url);
  }

  /** Chave de aviso para falha ao guardar o arquivo do item. */
  function liturgyFileErrorKey(error: unknown): string {
    if (error instanceof Error && error.message === "unsupported_file")
      return "alerts.file_unsupported";
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "too_large") return "alerts.file_too_large";
    if (code === "storage_full") return "alerts.file_storage_full";
    return "alerts.file_import_failed";
  }

  /* ============== Browse file ============== */
  async function chooseFile(): Promise<void> {
    if (fileImporting.value) return;
    const api = Platform.api;
    if (Platform.isDesktop && api?.storage?.chooseFile) {
      const file = await api.storage.chooseFile();
      if (file) setFormField("dir", file);
    } else if (Platform.isDesktop && (api as unknown as Record<string, unknown>)?.chooseFile) {
      const file = await (
        api as unknown as { chooseFile: () => Promise<string | null> }
      ).chooseFile();
      if (file) setFormField("dir", file);
    } else {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = LITURGY_FILE_ACCEPT;
      const targetForm = form.value;
      inp.onchange = (e: Event) => {
        const target = e.target as HTMLInputElement;
        const f = target.files?.[0];
        if (!f || form.value !== targetForm || !dialog.value) return;
        try {
          validateLiturgyFile(f);
          setFormField("dir", f.name);
          selectedFile = f;
        } catch (error) {
          if (form.value === targetForm) {
            formErrors.value.dir = t(
              error instanceof Error && error.message === "unsupported_file"
                ? "alerts.file_unsupported"
                : "alerts.file_import_failed"
            );
          }
        }
      };
      inp.click();
    }
  }

  /* ============== External file drag-and-drop ============== */
  function onDragOver(e: DragEvent): void {
    if (
      e.dataTransfer?.types.includes("Files") ||
      e.dataTransfer?.types.includes("application/x-moz-file")
    ) {
      isDraggingOver.value = true;
    }
  }

  function onDragLeave(el: HTMLElement | null, e: DragEvent): void {
    if (!el?.contains(e.relatedTarget as Node | null)) {
      isDraggingOver.value = false;
    }
  }

  async function onDrop(e: DragEvent): Promise<void> {
    isDraggingOver.value = false;
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    for (const file of files) {
      // Liturgia inteira (.llja) não vira item: entra pelo import, com as perguntas dele.
      if (/\.llja$/i.test(file.name)) {
        requestLiturgyImport(file);
        continue;
      }
      await _addDroppedFile(file, e);
    }
    entries.value = normalizeLiturgyEntries($liturgy.entries(activeDay.value));
  }

  async function _addDroppedFile(file: File, e: DragEvent): Promise<void> {
    const name = file.name;
    const realPath = localPathOf(file);
    const filePath = realPath || name;
    const ext = name.split(".").pop()?.toLowerCase() || "";
    const textExts = ["txt", "rtf"];

    if (e.dataTransfer?.items) {
      const entries = Array.from(e.dataTransfer.items);
      for (const dtItem of entries) {
        if (
          (dtItem as unknown as { webkitGetAsEntry?: () => FileSystemEntry | null })
            .webkitGetAsEntry
        ) {
          const entry = (
            dtItem as unknown as { webkitGetAsEntry: () => FileSystemEntry | null }
          ).webkitGetAsEntry();
          if (entry && entry.isDirectory) {
            const dirPath = realPath ? realPath + "/" : entry.name + "/";
            $liturgy.add(
              {
                tipo: LiturgyItemTypeEnum.ARQUIVO,
                item: entry.name,
                subitem: `${t("inputs.folder_prefix")} ${realPath || entry.name}`,
                subtipo: "dir",
                dir: dirPath,
                dir_info: "E",
                cor: DEFAULT_COLOR,
              },
              activeDay.value
            );
            return;
          }
        }
      }
    }

    if (textExts.includes(ext)) {
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve((ev.target?.result as string) || "");
        reader.onerror = () => resolve("");
        reader.readAsText(file);
      });
      $liturgy.add(
        {
          tipo: LiturgyItemTypeEnum.ANOTACAO,
          item: name.replace(/\.[^.]+$/, ""),
          subitem: text.slice(0, 2000),
          cor: DEFAULT_COLOR,
        },
        activeDay.value
      );
    } else {
      let stored: { dir: string; ref_id: string } | undefined;
      if (!Platform.isDesktop) {
        try {
          stored = await importLiturgyFile(file);
        } catch (error) {
          $alert.error({
            text: chaveLiturgia(liturgyFileErrorKey(error)),
          });
          return;
        }
      }
      $liturgy.add(
        {
          tipo: LiturgyItemTypeEnum.ARQUIVO,
          item: name.replace(/\.[^.]+$/, ""),
          subitem: `${t("inputs.file_prefix")} ${filePath !== name ? filePath : name}`,
          subtipo: "arq",
          dir: filePath,
          ...stored,
          dir_info: "E",
          cor: DEFAULT_COLOR,
        },
        activeDay.value
      );
    }
  }

  /* ============== Music list ============== */
  async function loadMusicsList(): Promise<void> {
    musicsCache.value = await loadWorshipMusics(idioma());
  }

  const videosCache = shallowRef<VideoItem[]>([]);

  // ─── Biblioteca de Mídia / Som de fundo (itens por ref_id) ───

  interface MediaLibraryEntry {
    id: string;
    name: string;
    path: string;
    type: "image" | "video" | "pdf";
  }

  interface BgSoundEntry {
    id: string;
    name: string;
    path: string;
    mime?: string;
  }

  async function loadMediaLibraryEntries(): Promise<MediaLibraryEntry[]> {
    return $idb.getAll<MediaLibraryEntry>(DB_TABLE.MEDIA_LIBRARY);
  }

  async function loadBgSoundEntries(): Promise<BgSoundEntry[]> {
    return $idb.getAll<BgSoundEntry>(DB_TABLE.BACKGROUND_SOUND_LIBRARY);
  }

  const ONLINE_VIDEO_DEFAULTS: OnlineVideoDefaultItem[] = [
    {
      title: "Vitória (Adoradores 5) [Ao Vivo]",
      url: "https://www.youtube.com/watch?v=nlNluQp7cFI",
    },
    { title: "Além do Rio - Arautos do Rei", url: "https://www.youtube.com/watch?v=AmcX_HLy6b0" },
    { title: "Só o Começo - Vocal Livre", url: "https://www.youtube.com/watch?v=XktoQTwHSK4" },
  ];

  /** Cache em camadas (memória → tabelas online_* no IDB → rede) via Database. */
  async function loadOnlineApiVideos(): Promise<OnlineApiData | null> {
    return $database.get<OnlineApiData>(`${idioma()}_collections_online`, {
      silent: true,
    });
  }

  async function loadVideosList(): Promise<void> {
    let customCategories = new Map<string, VideoCategory>();
    try {
      const categories = await $idb.getAll<VideoCategory>(DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES);
      customCategories = new Map(categories.map((category) => [category.id, category]));
    } catch {
      customCategories = new Map();
    }

    let all: VideoItem[] = [];
    try {
      const customs = await $idb.getAll<VideoItem>(DB_TABLE.CUSTOM_ONLINE_VIDEOS);
      customs.sort((a, b) => ((a.createdAt || "") > (b.createdAt || "") ? -1 : 1));
      all = customs.map((v) => {
        const category = v.categoryId ? customCategories.get(v.categoryId) : undefined;
        return {
          ...v,
          source: "custom" as const,
          categoryName: category?.name,
          categoryIcon: category?.icon,
          categoryIconType: category?.iconType,
          categoryColor: category?.color,
        };
      });
    } catch {
      all = [];
    }

    const seen = new Set(all.map((v) => v.url));
    const api = await loadOnlineApiVideos();
    const channels = new Map((api?.channels ?? []).map((c) => [c.channel_id, c]));
    const playlists = new Map((api?.playlists ?? []).map((p) => [p.playlist_id, p]));
    for (const av of api?.videos ?? []) {
      const url = `https://www.youtube.com/watch?v=${av.video_id}`;
      if (seen.has(url)) continue;
      seen.add(url);
      const playlist = playlists.get(av.playlist_id);
      const channel = playlist ? channels.get(playlist.channel_id) : undefined;
      all.push({
        id: av.video_id,
        name: av.title,
        url,
        source: "online",
        channelId: playlist?.channel_id,
        channelName: channel?.title,
        playlistId: av.playlist_id,
        playlistName: playlist?.title,
        origin: playlist?.title || "",
        originIcon: channel?.default_image || "",
      });
    }

    if (!all.length) {
      for (const def of ONLINE_VIDEO_DEFAULTS) {
        all.push({ id: def.url, name: def.title, url: def.url, source: "custom" });
      }
    }

    all.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    videosCache.value = all;
  }

  function toggleMenuOpen(): void {
    menuOpen.value = !menuOpen.value;
  }

  function closeMenu(): void {
    menuOpen.value = false;
  }

  return {
    dialog,
    editIndex,
    form,
    formErrors,
    isAutoItemTitle,
    fileImporting,
    musicsCache,
    videosCache,
    isDraggingOver,
    menuOpen,
    overlaySlots,
    entries,
    items,
    blocks,
    blockDialog,
    blockForm,
    editingBlockId,
    openBlockDialog,
    saveBlock,
    confirmRemoveBlock,
    totalDuration,
    musicsList,
    isChecked,
    toggleChecked,
    onReorder,
    adjustBlocoAssignment,
    isYoutube,
    subtitleFor,
    changeColor,
    markAll,
    invertSelection,
    removeDone,
    openItemDialog,
    quickAdd,
    onTypeChange,
    setMusicChoice,
    onMusicChange,
    onScheduledCategoryChange,
    saveItem,
    confirmRemove,
    cloneItem,
    confirmClear,
    executeItem,
    playMusic,
    openLyric,
    openUrl,
    openFile,
    openSite,
    chooseFile,
    onDragOver,
    onDragLeave,
    onDrop,
    loadMusicsList,
    loadVideosList,
    loadMediaLibraryEntries,
    loadBgSoundEntries,
    loadOverlaySlots,
    setFormField,
    toggleMenuOpen,
    closeMenu,
  };
}
