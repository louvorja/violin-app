import { useLiturgyI18n, chaveLiturgia } from "../i18n";
import { requestLiturgyImport } from "../openRequests";
import { cleanUtilityConfig, utilitySpec, utilitySummary } from "../utility";
import {
  agendaParaPersistir,
  agruparPorBloco,
  blocoDaSecao,
  indiceFimDoBloco,
  lerHorario,
  prepararAgenda,
  reposicionarParaBloco,
} from "../agenda";
import { useLiturgyExecution } from "./useLiturgyExecution";
import { ref, shallowRef, computed, watch, type Ref, type WritableComputedRef } from "vue";
import $liturgy from "@/helpers/Liturgy";
import $database from "@/helpers/Database";
import { ICONS } from "@/config/Icons";
import $alert from "@/helpers/Alert";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import Platform from "@/helpers/Platform";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import { readAllSlots as readAllOverlaySlots } from "@/helpers/Overlay";
import type { OverlaySlot } from "@/types/Overlay";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import type { LiturgyItem, ScheduledCategory, LiturgyMusicItem } from "@/types/Liturgy";
import { hasPlayback, listSongs as listCustomSongs } from "@/helpers/CustomSongs";
import { AUDIO_EXT, VIDEO_EXT } from "@constants/FileTypes";
import { localPathOf } from "@/helpers/FilePath";
import { useMusicCatalog } from "@/composables/useMusicCatalog";
import { musicTitle } from "@root/config/musicCatalog.mjs";
import { canLinkOverlay } from "../overlayLink";
import { horarioDoTitulo } from "../titleTime";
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
export const DEFAULT_COLOR = "#00004F";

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

export function useLiturgyItems(
  activeDay: Ref<number>,
  scheduledCategories: Ref<ScheduledCategory[]>
) {
  const { t, locale } = useLiturgyI18n();
  /** Prefixo de idioma das tabelas do banco (`pt_musics`, `es_musics`). */
  const idioma = (): string => (typeof locale.value === "string" ? locale.value : "pt");

  const dialog = ref(false);
  const editIndex = ref(-1);
  const form = ref<LiturgyItem>(DEFAULT_FORM());
  const formErrors = ref<Record<string, string>>(DEFAULT_FORM_ERRORS());
  const fileImporting = ref(false);
  let selectedFile: File | null = null;
  let fileSaveToken = 0;
  /** Nome que o formulário preencheu a partir do tipo; um nome escrito pelo operador o substitui. */
  let autoItemTitle = "";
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
  let titleTimeEnabled = false;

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

  const items: WritableComputedRef<LiturgyItem[]> = computed({
    get() {
      return prepararAgenda($liturgy.list(activeDay.value));
    },
    set(val: LiturgyItem[]) {
      $liturgy.set(agendaParaPersistir(val), activeDay.value);
    },
  });

  const totalDuration = computed(() =>
    items.value.reduce((s, i) => s + (Number(i.duration) || 0), 0)
  );

  const { musics: musicsList } = useMusicCatalog(() => musicsCache.value || []);
  // Cada item exibido procurava sua música no catálogo inteiro (≈1.900 entradas).
  const musicById = computed(() => new Map(musicsList.value.map((m) => [Number(m.id_music), m])));

  /* ============== Listing ============== */
  function isChecked(item: LiturgyItem): boolean {
    return $liturgy.isCheckedToday(item);
  }

  function toggleChecked(item: LiturgyItem): void {
    $liturgy.toggleChecked(item.id, activeDay.value);
    items.value = [...items.value];
  }

  function onReorder(value: LiturgyItem[]): void {
    const oldMap = new Map(items.value.map((item, i) => [item.id, i]));

    const movedBlocoIds = new Set<string>();
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (item.tipo === LiturgyItemTypeEnum.BLOCO) {
        const oldIdx = oldMap.get(item.id);
        if (oldIdx !== undefined && oldIdx !== i) {
          movedBlocoIds.add(item.id);
        }
      }
    }

    const childrenByBloco = new Map<string, LiturgyItem[]>();
    const childIds = new Set<string>();
    for (const item of value) {
      if (
        item.tipo !== LiturgyItemTypeEnum.BLOCO &&
        item.blocoId &&
        movedBlocoIds.has(item.blocoId)
      ) {
        childIds.add(item.id);
        if (!childrenByBloco.has(item.blocoId)) childrenByBloco.set(item.blocoId, []);
        childrenByBloco.get(item.blocoId)!.push(item);
      }
    }

    const withoutChildren = value.filter((x) => !childIds.has(x.id));
    const repositioned: LiturgyItem[] = [];
    for (const item of withoutChildren) {
      repositioned.push(item);
      if (childrenByBloco.has(item.id)) {
        repositioned.push(...childrenByBloco.get(item.id)!);
      }
    }

    items.value = agruparPorBloco(repositioned);
  }

  function adjustBlocoAssignment(itemId: string): void {
    const list = items.value;
    const idx = list.findIndex((i) => i.id === itemId);
    if (idx < 0) return;

    const item = list[idx];

    let nearestBloco: LiturgyItem | null = null;
    for (let i = idx - 1; i >= 0; i--) {
      if (list[i].tipo === LiturgyItemTypeEnum.BLOCO) {
        nearestBloco = list[i];
        break;
      }
    }
    const currBlocoId = nearestBloco?.id;

    const prev = list[idx - 1];
    const next = list[idx + 1];
    const prevInBloco =
      (prev?.tipo === LiturgyItemTypeEnum.BLOCO && prev.id === currBlocoId) ||
      prev?.blocoId === currBlocoId;
    const nextInBloco = next?.blocoId === currBlocoId;

    if (item.blocoId && item.blocoId === currBlocoId) {
      if (!prevInBloco && !nextInBloco) {
        $liturgy.update(itemId, { blocoId: undefined }, activeDay.value);
        items.value = [...items.value];
      }
      return;
    }

    if (currBlocoId && prevInBloco && nextInBloco) {
      $liturgy.update(itemId, { blocoId: currBlocoId }, activeDay.value);
      items.value = [...items.value];
    }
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
  function changeColor(index: number): void {
    const current = items.value[index]?.cor || DEFAULT_COLOR;
    const idx = COLORS.findIndex((c) => c.toLowerCase() === current.toLowerCase());
    const next = COLORS[(idx + 1) % COLORS.length];
    $liturgy.update(items.value[index].id, { cor: next }, activeDay.value);
    items.value = [...items.value];
  }

  /* ============== Bulk actions ============== */
  function markAll(checked: boolean): void {
    menuOpen.value = false;
    items.value.forEach((item) => {
      if (item.tipo === LiturgyItemTypeEnum.BLOCO) return;
      const isCheckedNow = $liturgy.isCheckedToday(item);
      if (checked !== isCheckedNow) {
        $liturgy.toggleChecked(item.id, activeDay.value);
      }
    });
    items.value = [...items.value];
  }

  function invertSelection(): void {
    menuOpen.value = false;
    items.value.forEach((item) => {
      if (item.tipo === LiturgyItemTypeEnum.BLOCO) return;
      $liturgy.toggleChecked(item.id, activeDay.value);
    });
    items.value = [...items.value];
  }

  function removeDone(): void {
    menuOpen.value = false;
    $alert.yesno({ text: chaveLiturgia("dialog.remove_done_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;
      const toRemove = items.value
        .filter((i) => i.tipo !== LiturgyItemTypeEnum.BLOCO && $liturgy.isCheckedToday(i))
        .map((i) => i.id);
      $liturgy.set(agendaParaPersistir(items.value), activeDay.value);
      toRemove.forEach((id) => $liturgy.remove(id, activeDay.value));
      items.value = [...items.value];
    });
  }

  /* ============== Dialog ============== */
  function fillTimeFromTitle(): void {
    if (!titleTimeEnabled || form.value.blocoId) return;
    form.value.time = horarioDoTitulo(form.value.item);
    form.value.time_mode = form.value.time ? "manual" : "auto";
  }

  function openItemDialog(index = -1): void {
    selectedFile = null;
    fileSaveToken++;
    fileImporting.value = false;
    editIndex.value = index;
    form.value = index >= 0 ? { ...DEFAULT_FORM(), ...items.value[index] } : DEFAULT_FORM();
    // O nome que veio do item é do operador, não do formulário.
    autoItemTitle = "";
    // Compatibilidade com itens agendados legados que guardavam a categoria em `id`.
    if (
      form.value.tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS &&
      !form.value.ref_id &&
      form.value.id
    ) {
      form.value.ref_id = form.value.id;
    }
    if (!form.value.blocoId && form.value.time_mode === "auto") form.value.time = "";
    const original = $liturgy.list(activeDay.value).find((entry) => entry.id === form.value.id);
    // Abrir preserva também a escolha de deixar Hora vazia. Editar o título
    // pode sugerir uma nova hora, até o operador tocar no campo Hora.
    // A inferência é efêmera: abrir um legado nunca modifica os dados.
    titleTimeEnabled = index < 0 || form.value.time_mode !== "manual";
    if (original?.time_mode !== "auto") fillTimeFromTitle();
    formErrors.value = DEFAULT_FORM_ERRORS();
    if (form.value.subtipo === "ja" || form.value.subtipo === "div") {
      form.value.subtipo = "sung";
    }
    dialog.value = true;
    void loadOverlaySlots();
  }

  function quickAdd(tipo: LiturgyItemTypeEnum): void {
    openItemDialog();
    form.value.tipo = tipo;
    onTypeChange();
  }

  function onTypeChange(): void {
    selectedFile = null;
    if (editIndex.value < 0) form.value.id = "";
    // Sem nome (ou ainda com o nome do tipo anterior), o tipo vira o nome:
    // "Música", "Bíblia", "Bloco"…
    const titulo = String(form.value.item ?? "").trim();
    if (!titulo || form.value.item === autoItemTitle) {
      autoItemTitle = t(`types.${form.value.tipo}`);
      form.value.item = autoItemTitle;
      // O nome que acabou de ser preenchido não é um erro do operador.
      delete formErrors.value.item;
    }
    if (form.value.tipo !== LiturgyItemTypeEnum.MUSICA) {
      form.value.musica = -1;
      form.value.escolha = false;
    }
    if (form.value.tipo !== LiturgyItemTypeEnum.VIDEO_ONLINE) {
      form.value.url = "";
      form.value.subitem = "";
    }
    if (form.value.tipo !== LiturgyItemTypeEnum.OVERLAY) {
      form.value.overlay_id = "";
      form.value.overlay_action = "activate";
    }
    // Arquivo selecionado pertence ao tipo anterior — limpa ao trocar.
    form.value.dir = "";
    form.value.ref_id = undefined;
    form.value.subtipo = "";
    if (form.value.tipo !== LiturgyItemTypeEnum.BIBLIA) form.value.bible = undefined;
    if (form.value.tipo === LiturgyItemTypeEnum.MUSICA && form.value.musica === -1) {
      form.value.escolha = true;
    }
    if (form.value.tipo === LiturgyItemTypeEnum.BLOCO) {
      form.value.blocoId = undefined;
    }
    // O vínculo pertence ao tipo anterior, não à nova ação da liturgia.
    form.value.linked_overlay_id = "";
    if (form.value.tipo !== LiturgyItemTypeEnum.UTILITY) {
      form.value.util_module = undefined;
      form.value.util_config = undefined;
      form.value.util_autostart = undefined;
    }
  }

  function setMusicChoice(later: boolean | string): void {
    form.value.escolha = !!later;
    if (later) form.value.musica = -1;
    if (!canLinkOverlay(form.value)) form.value.linked_overlay_id = "";
  }

  function onMusicChange(): void {
    const m = musicById.value.get(Number(form.value.musica));
    if (m) {
      form.value.has_instrumental_music = !!m.has_instrumental_music;
      form.value.escolha = false;
    }
  }

  function onScheduledCategoryChange(): void {
    const catId = form.value.ref_id || "";
    const c = scheduledCategories.value.find((x) => String(x.id) === String(catId));
    if (c) setFormField("item", c.nome);
    // Atualiza a duração com base no item agendado do dia ativo.
    const activeDate = $liturgy.getActiveDate();
    const sched = catId ? $liturgy.findScheduledForToday(catId, activeDate) : undefined;
    const arquivo = sched ? String((sched as Record<string, unknown>).arquivo || "") : "";
    const ext = arquivo.split(".").pop()?.toLowerCase() || "";
    const isMedia = [...VIDEO_EXT, ...AUDIO_EXT].includes(ext);
    if (isMedia) {
      const dur = (sched as Record<string, unknown>).duracao;
      form.value.duration = typeof dur === "number" && dur > 0 ? Math.round(dur / 60) : 0;
    } else {
      form.value.duration = 0;
    }
  }

  /**
   * Gravar o item não muda a posição dele, então quem trocou o bloco vai para
   * depois do último item vinculado ao bloco novo — é assim que a linha do
   * item volta a entrar no bloco que o operador escolheu. Saiu do bloco: para
   * depois do último filho do bloco de onde ele saiu, fora do `blocoId`, sem
   * viajar até o fim da liturgia. Campo intocado não move nada: editar nome
   * ou duração não embaralha a ordem da liturgia.
   */
  function reposicionarAposSalvar(
    original: LiturgyItem,
    built: Partial<LiturgyItem>
  ): LiturgyItem[] | null {
    const antes = original.blocoId || "";
    const depois = built.blocoId || "";
    if (antes === depois) return null;

    const vista = [...items.value];
    const indice = vista.findIndex((i) => i.id === original.id);
    if (indice < 0) return null;

    const destino = depois || blocoDaSecao(vista, indice);
    if (!destino) return null;
    return reposicionarParaBloco(vista, original.id, destino);
  }

  async function saveItem(): Promise<void> {
    if (fileImporting.value) return;
    const f = form.value;

    if (!f.tipo) {
      formErrors.value = { tipo: t("dialog.choose_type") };
      return;
    }
    // Bíblia tira o nome da referência do trecho, então o campo pode ficar vazio.
    if (
      f.tipo !== LiturgyItemTypeEnum.ITENS_AGENDADOS &&
      f.tipo !== LiturgyItemTypeEnum.BIBLIA &&
      !String(f.item || "").trim()
    ) {
      formErrors.value = { item: t("dialog.set_name") };
      return;
    }
    if (f.tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS && !(f.ref_id || f.id)) {
      formErrors.value = { ref_id: t("dialog.choose_scheduled") };
      return;
    }
    if (f.tipo === LiturgyItemTypeEnum.BIBLIA && !f.bible) {
      formErrors.value = { bible: t("dialog.choose_verse") };
      return;
    }
    if (f.tipo === LiturgyItemTypeEnum.UTILITY && !utilitySpec(f.util_module)) {
      formErrors.value = { util_module: t("utility.choose_module") };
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

    const hora = lerHorario(f.time);
    const rawDuration = Number(f.duration);
    const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;
    const built: Partial<LiturgyItem> = {
      ...f,
      duration,
      time: f.blocoId ? "" : hora,
      time_mode: !f.blocoId && hora ? "manual" : "auto",
    };
    switch (f.tipo) {
      case LiturgyItemTypeEnum.ANOTACAO:
        built.subitem = f.subitem || "";
        break;
      case LiturgyItemTypeEnum.SITE:
        built.url = $liturgy.validateUrl(f.url);
        built.subitem = `${t("inputs.site_prefix")} ${built.url}`;
        break;
      case LiturgyItemTypeEnum.ARQUIVO: {
        const isDir = f.dir.endsWith("/") || f.dir.endsWith("\\");
        built.subtipo = isDir ? "dir" : "arq";
        built.subitem = `${isDir ? t("inputs.folder_prefix") : t("inputs.file_prefix")} ${f.dir}`;
        break;
      }
      case LiturgyItemTypeEnum.MUSICA: {
        if (f.escolha || Number(f.musica) === -1) {
          built.escolha = true;
          built.musica = -1;
          built.subtipo = "escolha";
          built.subitem = t("placeholders.music_choose");
        } else {
          const m = musicById.value.get(Number(f.musica));
          built.escolha = false;
          built.subtipo = f.subtipo || MusicActionEnum.SUNG;
          built.subitem = m
            ? musicTitle(m, t("data.music_prefix"))
            : `${t("data.music_prefix")} #${f.musica}`;
          built.id_music = Number(f.musica);
          // Música personalizada → salva UUID em ref_id
          if (m?.custom_song_id) {
            built.ref_id = m.custom_song_id;
          }
        }
        break;
      }
      case LiturgyItemTypeEnum.ITENS_AGENDADOS: {
        const catId = f.ref_id || f.id;
        const c = scheduledCategories.value.find((x) => String(x.id) === String(catId));
        built.ref_id = String(catId || "");
        built.item = c?.nome || f.item || "";
        // Resolve o item agendado do dia ativo para extrair ícone + nome do arquivo.
        const activeDate = $liturgy.getActiveDate();
        const sched = catId ? $liturgy.findScheduledForToday(catId, activeDate) : undefined;
        const arquivo = sched ? String((sched as Record<string, unknown>).arquivo || "") : "";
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
        /*
         * A segunda linha da lista é o NOME do vídeo (o título do YouTube,
         * resolvido no formulário). A URL fica no item e é o que a execução
         * usa; mostrá-la na lista escondia o nome que o operador escolheu.
         */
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
        const ids = Array.isArray(f.anuncios_ids) ? f.anuncios_ids : [];
        built.anuncios_ids = ids;
        built.item = f.item || t("types.anuncios");
        built.subitem =
          ids.length === 1
            ? t("anuncios.count_one")
            : ids.length > 1
              ? t("anuncios.count_many", { count: ids.length })
              : "";
        break;
      }
      case LiturgyItemTypeEnum.OVERLAY: {
        const slot = overlaySlots.value.find((s) => s.id === f.overlay_id);
        built.overlay_id = f.overlay_id || "";
        built.overlay_action = f.overlay_action || "activate";
        const defaultLabel =
          (built.overlay_action === "activate" ? t("overlay.activate") : t("overlay.deactivate")) +
          ": " +
          (slot?.name || built.overlay_id);
        // Preserva o nome que o operador escolheu; gera o padrão só quando vazio.
        built.item = String(f.item || "").trim() || defaultLabel;
        built.subitem = slot?.name || built.overlay_id;
        break;
      }
      case LiturgyItemTypeEnum.BLOCO:
        built.subitem = "";
        built.blocoId = undefined;
        break;
      case LiturgyItemTypeEnum.BIBLIA:
        built.item = f.item || f.bible?.reference || t("types.biblia");
        built.subitem = f.bible?.reference || "";
        break;
      case LiturgyItemTypeEnum.UTILITY: {
        const config = cleanUtilityConfig(f.util_module, f.util_config || {});
        const autoStart = !!f.util_autostart && !!utilitySpec(f.util_module)?.canAutoStart;
        built.util_module = f.util_module;
        built.util_config = config;
        built.util_autostart = autoStart;
        built.subitem = utilitySummary(f.util_module, config, autoStart, t);
        break;
      }
    }
    // Os campos do utilitário só existem no item utilitário.
    if (f.tipo !== LiturgyItemTypeEnum.UTILITY) {
      delete built.util_module;
      delete built.util_config;
      delete built.util_autostart;
    }

    // Fixar o modo legado antes de alterar duração evita que uma continuação
    // antiga pareça uma nova hora manual depois de recalcular a agenda.
    const persisted = agendaParaPersistir(items.value);
    $liturgy.set(persisted, activeDay.value);
    let reposicionada: LiturgyItem[] | null = null;
    if (editIndex.value >= 0) {
      const original = items.value[editIndex.value];
      $liturgy.update(original.id, built, activeDay.value);
      reposicionada = reposicionarAposSalvar(original, built);
    } else {
      const destino = indiceFimDoBloco(persisted, built.blocoId);
      if (destino < persisted.length) {
        $liturgy.insert(built, activeDay.value, destino);
      } else {
        $liturgy.add(built, activeDay.value);
      }
    }
    items.value = reposicionada ?? [...items.value];
    dialog.value = false;
  }

  function confirmRemove(index?: number, fromDialog = false): void {
    if (index === undefined || index < 0 || index >= items.value.length) return;
    const item = items.value[index];
    const id = item.id;

    $alert.yesno({ text: chaveLiturgia("dialog.remove_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;

      $liturgy.set(agendaParaPersistir(items.value), activeDay.value);
      if (item.tipo === LiturgyItemTypeEnum.BLOCO) {
        const list = $liturgy.list(activeDay.value);
        for (const child of list) {
          if (child.blocoId === id) {
            $liturgy.update(child.id, { blocoId: undefined }, activeDay.value);
          }
        }
      }

      $liturgy.remove(id, activeDay.value);
      items.value = [...items.value];
      if (fromDialog) dialog.value = false;
    });
  }

  function cloneItem(index: number): void {
    if (index < 0 || index >= items.value.length) return;

    const persisted = agendaParaPersistir(items.value);
    const itemToClone = persisted[index];
    $liturgy.set(persisted, activeDay.value);

    const {
      id,
      checked_days: _,
      ...cloned
    } = itemToClone as LiturgyItem & { checked_days?: string };

    $liturgy.insert(cloned, activeDay.value, index + 1);

    items.value = $liturgy.list(activeDay.value);
  }

  function confirmClear(stopTimer?: () => void): void {
    if (!items.value.length) return;
    $alert.yesno({ text: chaveLiturgia("dialog.clear_confirm") }, (btn?: string) => {
      if (btn !== "yes") return;
      $liturgy.clear(activeDay.value);
      items.value = [];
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
    items.value = [...items.value];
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
    try {
      const data = await $database.get<LiturgyMusicItem[] | { data: LiturgyMusicItem[] }>(
        `${idioma()}_musics`
      );
      const catalog = Array.isArray(data) ? data : data?.data || [];

      // Músicas personalizadas (custom_collections) — IDs virtuais negativos
      // Começam em -2 para evitar conflito com o placeholder -1 do select.
      const customSongs = await listCustomSongs();
      const customItems: LiturgyMusicItem[] = customSongs.map((s, i) => ({
        id_music: -(i + 2),
        name: s.nome,
        custom_song_id: s.id,
        has_instrumental_music: hasPlayback(s),
      }));

      musicsCache.value = [...catalog, ...customItems];
    } catch {
      musicsCache.value = [];
    }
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

  /** O título ainda é o que o formulário preencheu ao trocar o tipo? */
  function isAutoItemTitle(value?: string | null): boolean {
    return !!autoItemTitle && String(value ?? "") === autoItemTitle;
  }

  function setFormField(field: string, value: unknown): void {
    (form.value as Record<string, unknown>)[field] = value;
    if (field === "item" && value !== autoItemTitle) autoItemTitle = "";
    if (field === "time") titleTimeEnabled = false;
    if (field === "dir" && form.value.tipo === LiturgyItemTypeEnum.ARQUIVO) {
      form.value.ref_id = undefined;
      selectedFile = null;
    }
    if (field === "blocoId") {
      form.value.time = "";
      form.value.time_mode = "auto";
    }
    if (field === "item" || field === "blocoId") fillTimeFromTitle();
    if (formErrors.value[field]) {
      delete formErrors.value[field];
    }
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
    items,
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
