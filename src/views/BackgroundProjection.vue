<template>
  <!--
    Raiz única de propósito: um `Transition` que é filho direto de um
    template com vários irmãos NÃO anima a saída — o Vue não pendura os ganchos
    nele. Tudo aqui dentro é `position: fixed`, então a raiz não atrapalha a
    sobreposição das camadas.
  -->
  <div class="projection-root">
    <!-- Layer 0: Fundo preto permanente -->
    <div class="layer-root-bg"></div>

    <!-- Layer: Fundo customizado (wallpaper) -->
    <div class="fp-wallpaper" :style="fallbackStyle"></div>

    <!-- MODO FILE PROJECTION -->
    <Transition name="fade" :duration="fadeDurationMs">
      <div
        v-if="fileState.active"
        class="file-projection"
        :style="{ '--fade-ms': fadeDurationMs + 'ms' }"
      >
        <img
          v-if="fileState.type === 'image'"
          :src="fileState.url"
          class="layer-file"
          :style="projectionZoom.styleFor(fileState.playback_id ?? fileState.url)"
          alt=""
        />
        <template v-else-if="fileState.type === 'video'">
          <video
            v-show="!videoFailed"
            ref="projVideoRef"
            :src="fileState.url"
            class="layer-file"
            muted
            playsinline
            preload="auto"
            @loadedmetadata="onVideoReady"
            @canplay="onVideoReady"
            @seeked="onVideoSeeked"
            @playing="onVideoPlaying"
            @waiting="onVideoBuffering"
            @stalled="onVideoBuffering"
            @error="onVideoError"
          ></video>
          <div v-if="videoFailed" class="layer-file video-unavailable">
            <span class="video-unavailable__title">{{ $t("projection.video_unavailable") }}</span>
            <span v-if="videoFailure" class="video-unavailable__hint">
              {{ $t(VIDEO_FAILURE_HINT[videoFailure]) }}
            </span>
          </div>
        </template>
        <template v-else-if="fileState.type === 'youtube'">
          <div v-show="!ytFailed" ref="ytContainer" class="layer-file"></div>
          <div v-if="ytFailed" class="layer-file video-unavailable">
            <span class="video-unavailable__title">{{ $t("projection.video_unavailable") }}</span>
            <span class="video-unavailable__hint">
              {{ $t("projection.video_unavailable_hint") }}
            </span>
          </div>
        </template>
        <canvas
          v-else-if="fileState.type === 'pdf'"
          ref="pdfCanvas"
          class="layer-file layer-file--pdf"
          :style="projectionZoom.styleFor(fileState.playback_id ?? fileState.url, currentPdfPage)"
        ></canvas>
      </div>
    </Transition>

    <!-- MODO BACKGROUND PROJECTION -->
    <!--
      O wrapper existe para o conjunto (fundo, fallback e camada de projeção)
      poder sair com fade quando o arquivo assume a tela. Ele é estático de
      propósito: os filhos são `position: fixed` e precisam continuar se ancorando
      na janela, e não nele.
    -->
    <Transition name="fade" :duration="fadeDurationMs">
      <div
        v-if="!fileState.active"
        class="bg-stack"
        :style="{ '--fade-ms': fadeDurationMs + 'ms' }"
      >
        <!--
          O item novo entra POR CIMA do atual, que continua opaco embaixo: o
          papel de parede nunca fica exposto no meio da troca. O fade só começa
          quando a mídia tem o primeiro frame (ou estoura o timeout).
        -->
        <Transition name="fade" :duration="fadeDurationMs" @after-leave="resetBgLayers">
          <div
            v-if="curBg.active"
            class="layer-bg-stack"
            :style="{ '--fade-ms': fadeDurationMs + 'ms' }"
          >
            <template v-for="layer in bgLayers" :key="layer.key">
              <img
                v-if="layer.type === 'image'"
                :src="layer.url"
                class="layer-bg"
                :class="{
                  'layer-bg--pending': layer.key === bgPendingKey,
                  'layer-bg--entering': layer.key === bgEnteringKey,
                }"
                alt=""
                @load="markBgLayerReady(layer.key)"
                @error="markBgLayerReady(layer.key)"
              />
              <video
                v-else
                :src="layer.url"
                class="layer-bg"
                :class="{
                  'layer-bg--pending': layer.key === bgPendingKey,
                  'layer-bg--entering': layer.key === bgEnteringKey,
                }"
                autoplay
                muted
                :loop="!loopFadeActive"
                @loadeddata="markBgLayerReady(layer.key)"
                @timeupdate="onBgVideoTimeUpdate($event, layer.key)"
                @ended="onBgVideoEnded(layer.key)"
                @error="markBgLayerReady(layer.key)"
              ></video>
            </template>
          </div>
        </Transition>
        <Transition name="fade">
          <div
            v-if="!curBg.active"
            class="layer-bg layer-bg--fallback"
            :style="{ ...fallbackStyle, '--fade-ms': fadeDurationMs + 'ms' }"
          ></div>
        </Transition>
        <Transition name="fade" :duration="fadeDurationMs">
          <div
            v-if="projActive"
            :key="projType"
            class="layer-projection"
            :style="{ '--fade-ms': fadeDurationMs + 'ms' }"
          >
            <!-- Bíblia: renderização com formatação própria -->
            <div
              v-if="projType === 'bible'"
              ref="container"
              class="bible-root"
              :class="[`align-${bibleVerticalAlign}`, `justify-${bibleHorizontalAlign}`]"
            >
              <Transition name="fade-verse" mode="out-in">
                <div
                  v-if="bibleActive && (bibleDisplayText || bibleDisplayReference)"
                  :key="bibleDisplayText + bibleDisplayReference"
                  class="bible-content"
                  :style="{
                    padding: `${bibleBorderSpacing}px`,
                    backgroundColor: bibleTextBackgroundEnabled
                      ? bibleTextBackgroundColor || 'transparent'
                      : 'transparent',
                  }"
                >
                  <span
                    v-if="bibleDisplayText"
                    class="bible-text"
                    :style="{
                      color: bibleFontColor,
                      fontSize: bibleFontSizePx + 'px',
                      fontFamily: bibleFont,
                      textAlign: bibleTextAlign,
                      ...bibleTextShadowStyle,
                    }"
                  >
                    {{ bibleDisplayText }}
                  </span>
                  <span
                    v-if="bibleDisplayReference"
                    class="bible-reference"
                    :style="{
                      color: bibleRefFontColor,
                      fontSize: bibleRefFontSizePx + 'px',
                      fontFamily: bibleRefFont,
                      textAlign: bibleTextAlign,
                    }"
                  >
                    {{ bibleDisplayReference }}
                  </span>
                </div>
                <div v-else class="bible-empty"></div>
              </Transition>
            </div>

            <!-- Música: renderização via Slide -->
            <Slide
              v-else
              :slide="slide!!"
              :title="title"
              :progress="progress"
              :progress-clock="progressClock"
              show-progress
              class="layer-slide"
            />
          </div>
        </Transition>
      </div>
    </Transition>

    <!-- Layer 2: Avisos (Utilitários) — por cima de tudo, como a janela própria fazia -->
    <Transition name="fade" :duration="fadeDurationMs">
      <div v-if="avisosAtivos" class="layer-avisos" :style="{ '--fade-ms': fadeDurationMs + 'ms' }">
        <AnnouncementsLayer hold-last-slide-on-close />
      </div>
    </Transition>

    <!-- Layer 3: Utilitários (timer, contador, relógio…) — por cima de tudo -->
    <Transition name="fade" :duration="fadeDurationMs">
      <div
        v-if="utilitarioAtivo"
        :key="utilitarioAtivo"
        class="layer-utilitario"
        :style="{ '--fade-ms': fadeDurationMs + 'ms' }"
      >
        <ModuleProjectionLayer :module-id="utilitarioAtivo" />
      </div>
    </Transition>

    <!-- Layer 4: Overlays -->
    <OverlayRenderer surface="projection" />
    <ProjectionClearScreen />
    <LibrasOverlay
      :slide-lyric="projType === 'music' ? (slide?.lyric as string) : undefined"
      :music-id="projType === 'music' ? (slide?.id_music as number | undefined) : undefined"
      :slide-index="projType === 'music' ? slideIndex : undefined"
      :verse-text="projType === 'bible' ? bibleText : undefined"
      :bible-version="projType === 'bible' ? bibleVersion : undefined"
      :bible-book-id="projType === 'bible' ? bibleBookId : undefined"
      :bible-chapter="projType === 'bible' ? Number(bibleChapter) || undefined : undefined"
      :bible-verses="projType === 'bible' ? bibleVerses : undefined"
      :type="projType"
    />
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { estiloDeFundo } from "@/helpers/BackgroundStyle";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { useProjectionZoom } from "@/composables/useProjectionZoom";
import { useProjectionCloseNotice } from "@/composables/useProjectionCloseNotice";
import { PROJECTION_TYPE } from "@/constants/Projection";
import { useProjectionState } from "@/composables/useProjectionState";
import {
  shouldStartLoopCrossfade,
  useBackgroundItemStack,
} from "@/composables/useBackgroundItemStack";
import { useContainerSize } from "@/composables/useContainerSize";
import $broadcast from "@/helpers/Broadcast";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import $userdata from "@/helpers/UserData";
import { getSetting } from "@/helpers/SettingsStorage";
import OverlayRenderer from "@/components/OverlayRenderer.vue";
import ProjectionClearScreen from "@/components/ProjectionClearScreen.vue";
import LibrasOverlay from "@/views/LibrasOverlay.vue";
import Slide from "@/components/Slide.vue";
import AnnouncementsLayer from "@/modules/announcements/components/ProjectionLayer.vue";
import ModuleProjectionLayer from "@/components/ModuleProjectionLayer.vue";
import { DEFAULT_BACKGROUND_COLOR, MAIN_BACKGROUND_ID, Settings } from "@/types/Settings";
import { KEYS } from "@/constants/UserDataKeys";
import { SETTINGS_TABLE } from "@/constants/DbTables";
import type { YTAPI, YTPlayer, VideoMediaState, FileProjectionState } from "@/types/Media";
import { VideoStateGate } from "@/helpers/VideoStateVersion";
import {
  FileProjectionActivationGate,
  readFileActivation,
} from "@/presentation/FileProjectionActivation";
import { VIDEO_FAILURE_HINT } from "@/helpers/LocalFileStatus";
import { mediaSourceDetails } from "@/helpers/MediaDiagnostics";
import {
  needsProjectedSourceResolution,
  resolveProjectedFileSource,
} from "@/helpers/ProjectedFileSource";
import { useProjectedVideoSync } from "@/composables/useProjectedVideoSync";
import {
  BackgroundPresentationGate,
  readStoredBackgroundState,
} from "@/presentation/BackgroundPresentationState";
import {
  AnnouncementsPresentationGate,
  type AnnouncementPacket,
} from "@/presentation/AnnouncementsPresentationState";
import { loadYtApi } from "@/composables/useYouTubeApi";
import { loadPdfDocument, type PDFDocumentProxy } from "@/helpers/PdfRuntime";
import { FONT, resolveFont } from "@/config/Fonts";
import { horizontalTextAlign, moduleCustomizationDefault } from "@/helpers/ModuleFormatting";
import Telemetry from "@/helpers/Telemetry";
import { normalizeYouTubeError } from "@/helpers/YouTubeError";
import { fileProjectionPageFor } from "@/helpers/FileProjectionPage";
import { PdfPageRenderQueue } from "@/helpers/PdfPageRenderQueue";

/* ── Background state ── */

interface BgState {
  active: boolean;
  type: string;
  url: string;
  title: string;
}

const curBg = reactive<BgState>({ active: false, type: "", url: "", title: "" });
const backgroundGate = new BackgroundPresentationGate();

const fadeDurationMs = computed(
  () => $userdata.get<number>(KEYS.MODULES.BACKGROUND_PROJECTION.FADE_DURATION, 500) ?? 500
);
const loopFadeActive = computed(
  () =>
    $userdata.get<boolean>(KEYS.MODULES.BACKGROUND_PROJECTION.LOOP_FADE, false) === true &&
    fadeDurationMs.value > 0
);

const {
  layers: bgLayers,
  pendingKey: bgPendingKey,
  enteringKey: bgEnteringKey,
  markReady: markBgLayerReady,
  triggerLoopCrossfade,
  reset: resetBgLayers,
} = useBackgroundItemStack(curBg, fadeDurationMs);

function onBgVideoTimeUpdate(event: Event, key: string): void {
  if (!loopFadeActive.value) return;
  const video = event.target as HTMLVideoElement | null;
  if (!video) return;
  if (shouldStartLoopCrossfade(video.currentTime, video.duration, fadeDurationMs.value)) {
    triggerLoopCrossfade(key);
  }
}

function onBgVideoEnded(key: string): void {
  if (!loopFadeActive.value) return;
  triggerLoopCrossfade(key);
}

function activateBg(value: unknown): void {
  const p = backgroundGate.accept(value);
  if (!p) return;
  if (p.active === false) {
    curBg.active = false;
    curBg.type = "";
    curBg.url = "";
    return;
  }
  Object.assign(curBg, {
    active: true,
    type: p.type || "image",
    url: p.url || "",
    title: p.title || "",
  });
}

/* ── Wallpaper via IndexedDB ── */

const wpColor = ref(DEFAULT_BACKGROUND_COLOR);
const wpImageUrl = ref("");
const wpPosition = ref("cover");
let wpBlobUrl: string | null = null;

const fallbackStyle = computed(() =>
  estiloDeFundo({
    color: wpColor.value,
    imageUrl: wpImageUrl.value,
    position: wpPosition.value,
  })
);

/* ── Projection state ── */

const { slide, title, progress, progressClock, slideIndex } = useProjectionState();

const fileState = reactive<{ active: boolean; type: string; url: string; playback_id?: string }>({
  active: false,
  type: "",
  url: "",
});
const projVideoRef = ref<HTMLVideoElement | null>(null);
let fileActivationGeneration = 0;
let activeResolvedBlobUrl: string | null = null;
const {
  videoFailed,
  videoFailure,
  beginPlayback: beginVideoPlayback,
  clearPlayback: clearVideoPlayback,
  prepareVideo: prepareProjVideo,
  requestVideoState: requestProjVideoState,
  onVideoReady,
  onVideoSeeked,
  onVideoPlaying,
  onVideoBuffering,
  onVideoError,
  handleVideoState,
  dispose: disposeVideoSync,
} = useProjectedVideoSync({
  videoRef: projVideoRef,
  isVideoActive: () => fileState.active && fileState.type === "video",
  getPlaybackId: () => fileState.playback_id,
  getSourceUrl: () => fileState.url,
  windowRole: "background_projection",
  firstFrameRole: "projection",
  telemetryPrefix: "background_projection_video",
  logLabel: "background projection video",
  logPrefix: "[BackgroundProjection]",
});
const ytContainer = ref<HTMLDivElement | null>(null);
let ytPlayer: YTPlayer | null = null;

/* ── PDF state ── */
const pdfCanvas = ref<HTMLCanvasElement | null>(null);
// Zoom de imagem/PDF escolhido no Modo apresentação: esta tela só aplica o recorte.
const projectionZoom = useProjectionZoom();

let pdfDoc: PDFDocumentProxy | null = null;
let pdfLoadGeneration = 0;
const pdfRenderQueue = new PdfPageRenderQueue();
let currentPdfPage = ref(1);
let _ytInitializing = false;
let ytGeneration = 0;
let ytAwaitingSync = false;
let ytSyncFallbackTimer: ReturnType<typeof setTimeout> | null = null;
const youtubeStateGate = new VideoStateGate();
const activationGate = new FileProjectionActivationGate();
const ytFailed = ref(false);
let _ytSyncTimer: ReturnType<typeof setInterval> | null = null;

/* ── Avisos (Utilitários) ── */

/*
 * Os avisos renderizam AQUI quando há Projeção de Fundo, em vez de numa janela
 * própria: é o que faz eles entrarem e saírem com o mesmo fade das músicas, da
 * bíblia e do arquivo. O estado vem pelos mesmos broadcasts de sempre — a
 * camada (`ProjectionLayer.vue`) e este sinal leem o mesmo pacote, então os dois
 * concordam sobre quando o aviso está no ar.
 */
const announcementsGate = new AnnouncementsPresentationGate();
const avisosAtivos = ref(false);

useBroadcastListener(BROADCAST_TYPE.ANNOUNCEMENTS_STATE, (payload: unknown) => {
  const packet: AnnouncementPacket | null = announcementsGate.accept(payload);
  if (packet) avisosAtivos.value = packet.active;
});

/* ── Utilitários (timer, contador, relógio, cronômetro, quadro, painel) ── */

/*
 * Os Utilitários entravam por `/projection/module`, uma janela FULLSCREEN
 * própria: aparecia por cima do telão como um retângulo preto, sem fade nenhum.
 * Aqui eles viram mais uma camada.
 *
 * Vários utilitários podem estar ativos ao mesmo tempo (um relógio e um
 * contador, por exemplo) — mas só cabe um no telão. Quem manda é o último que
 * falou: a ordem de chegada é a ordem em que o operador os ligou.
 */
/**
 * Quem está no ar, do mais antigo ao mais recente. A ordem É o estado: quem
 * está ligado está na lista, e a frente é o último da lista.
 */
const ordemModulos = ref<string[]>([]);
/** null quando nenhum utilitário está no ar — é o que faz a camada sair. */
const utilitarioAtivo = ref<string | null>(null);

/** Liga ou desliga um utilitário, mantendo qual fica na frente. */
function _utilitario(id: string, ativo: boolean): void {
  if (!id) return;
  const ordem = ordemModulos.value.filter((m) => m !== id);

  if (ativo) {
    ordem.push(id);
    ordemModulos.value = ordem;
    /* O último que falou manda: foi o que o operador ligou por último. */
    utilitarioAtivo.value = id;
    return;
  }

  /* Desligado sai de vez, para não ressuscitar quando outro for desligado. */
  ordemModulos.value = ordem;
  if (utilitarioAtivo.value === id) {
    /* Sobrou outro no ar: ele volta à frente em vez de o telão esvaziar. */
    utilitarioAtivo.value = ordem[ordem.length - 1] ?? null;
  }
}

/*
 * Quem decide o que está na tela é o clique em "Projetar", NÃO o valor emitido.
 *
 * `MODULE_PROJECTION_VALUE` é fluxo: o timer manda `active:true` na hora, ligado
 * ou não (o `watch` tem `immediate: true`), e o relógio manda a hora todo
 * segundo. Com janela própria isso não importava — não havia onde aparecer. Na
 * janela de fundo importaria: bastava abrir o módulo para o telão paintar.
 */
useBroadcastListener(BROADCAST_TYPE.MODULE_PROJECTION_OPEN, (payload: unknown) => {
  const packet = payload as { module?: string } | null;
  if (typeof packet?.module !== "string") return;
  _utilitario(packet.module, true);
});

/*
 * Fechar é o mesmo caminho de desligar — e o evento não traz `active`: tratá-lo
 * como "no ar" manteria o utilitário preso na tela depois do ESC.
 */
useBroadcastListener(BROADCAST_TYPE.MODULE_PROJECTION_CLOSE, (payload: unknown) => {
  const packet = payload as { module?: string } | null;
  if (typeof packet?.module !== "string") return;
  _utilitario(packet.module, false);
});

const projActive = computed(() => !!slide.value);
const projType = computed(() => {
  if (slide.value && (slide.value as any).is_bible) return "bible";
  return "music";
});

/* ── Bible state ── */

const { container, fontSizePc } = useContainerSize();

const bibleText = ref("");
const bibleReference = ref("");
const bibleBook = ref("");
const bibleBookId = ref<number | undefined>(undefined);
const bibleChapter = ref("");
const bibleVerses = ref<number[]>([]);
const bibleVersion = ref("");
const bibleVersionId = ref<number | undefined>(undefined);
const bibleActive = ref(false);

const _bibleTick = ref(0);

function bud(key: string, fallback: unknown = null): unknown {
  void _bibleTick.value;
  const manifestDefault = moduleCustomizationDefault("bible", key, fallback);
  const v = $userdata.get(`modules.bible.${key}`, manifestDefault);
  return v == null ? manifestDefault : v;
}

const bibleFont = computed(() =>
  resolveFont(bud("font", null) as string, FONT.PROJECTION.FALLBACK)
);
const bibleFontColor = computed(() => bud("font_color", "#FFFFFF") as string);
const bibleFontSize = computed(() => bud("font_size", 15) as number);
const bibleTextShadow = computed(() => bud("text_shadow", false) as boolean);
const bibleTextShadowColor = computed(() => bud("text_shadow_color", "#000000") as string);
const bibleTextShadowBlur = computed(() => bud("text_shadow_blur", 4) as number);
const bibleRefFont = computed(() =>
  resolveFont(bud("reference_font", null) as string, FONT.PROJECTION.FALLBACK)
);
const bibleRefFontColor = computed(() => bud("reference_font_color", "#FB8C00") as string);
const bibleRefFontSize = computed(() => bud("reference_font_size", 10) as number);
const bibleVerticalAlign = computed(() => bud("vertical_align", "center") as string);
const bibleHorizontalAlign = computed(() => bud("horizontal_align", "center") as string);
const bibleShowReference = computed(() => bud("show_reference", true) as boolean);
const bibleShowVersion = computed(() => bud("show_version", true) as boolean);
const bibleReferenceOnly = computed(() => bud("reference_only", false) as boolean);
const bibleBorderSpacing = computed(() => Number(bud("border_spacing", 10)) || 10);
const bibleTextBackgroundEnabled = computed(() => bud("text_background_enabled", false) as boolean);
const bibleTextBackgroundColor = computed(
  () => bud("text_background_color", "transparent") as string
);

const bibleFontSizePx = computed(() => fontSizePc(bibleFontSize.value));
const bibleRefFontSizePx = computed(() => fontSizePc(bibleRefFontSize.value));

const bibleTextShadowStyle = computed(() => {
  if (!bibleTextShadow.value) return {};
  const color = bibleTextShadowColor.value || "#000000";
  const blur = bibleTextShadowBlur.value || 4;
  return { textShadow: `0 0 ${blur}px ${color}, 0 0 ${blur}px ${color}` };
});

const bibleTextAlign = computed(() => horizontalTextAlign(bibleHorizontalAlign.value));

function numbersInterval(numbers: number[]): string {
  if (!numbers || numbers.length === 0) return "";
  const sorted = [...numbers].sort((a, b) => a - b);
  const result: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      result.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  result.push(start === end ? `${start}` : `${start}-${end}`);
  return result.join(", ");
}

const bibleReferenceOnlyText = computed(() => {
  if (!bibleBook.value || !bibleChapter.value) return "";
  const interval = numbersInterval(bibleVerses.value);
  return `${bibleBook.value} ${bibleChapter.value}${interval ? `:${interval}` : ""}`;
});

const bibleDisplayText = computed(() => {
  if (bibleReferenceOnly.value) return bibleReferenceOnlyText.value;
  return bibleText.value;
});

const bibleDisplayReference = computed(() => {
  if (bibleReferenceOnly.value) return "";
  if (!bibleShowReference.value) return "";
  if (!bibleShowVersion.value) return bibleReferenceOnlyText.value;
  return bibleReference.value;
});

useProjectionCloseNotice(PROJECTION_TYPE.BACKGROUND);

useBroadcastListener(BROADCAST_TYPE.BIBLE_VERSE, (payload: unknown) => {
  const p = payload as Record<string, unknown>;
  if (p?.active) {
    bibleText.value = (p.text as string) || "";
    bibleReference.value = (p.reference as string) || "";
    bibleBook.value = (p.book as string) || "";
    bibleBookId.value = p.book_id as number | undefined;
    bibleChapter.value = (p.chapter as string) || "";
    bibleVerses.value = (p.verses as number[]) || [];
    bibleVersion.value = (p.version as string) || "";
    bibleVersionId.value = p.version_id as number | undefined;
    bibleActive.value = true;
  } else {
    bibleActive.value = false;
  }
});

useBroadcastListener(BROADCAST_TYPE.BIBLE_FORMAT_CHANGED, () => {
  _bibleTick.value += 1;
});

/* ── Broadcast listeners ── */

function readPendingBg(): void {
  if (curBg.active) return;
  try {
    const stored = localStorage.getItem(KEYS.PROJECTION.LJ_BACKGROUND_PROJECTION);
    if (stored) {
      const p = JSON.parse(stored);
      activateBg(readStoredBackgroundState(p));
    }
  } catch {
    /* ignore */
  }
}

readPendingBg();
setTimeout(readPendingBg, 500);

useBroadcastListener(BROADCAST_TYPE.BACKGROUND_PROJECTION, (payload: unknown) => {
  activateBg(payload);
});

function commitFileActivation(
  p: FileProjectionState,
  diagnostics: Record<string, unknown>,
  resolvedBlobUrl: string | null
): void {
  if (activeResolvedBlobUrl && activeResolvedBlobUrl !== resolvedBlobUrl) {
    URL.revokeObjectURL(activeResolvedBlobUrl);
  }
  activeResolvedBlobUrl = resolvedBlobUrl;
  const previousPlaybackId = fileState.playback_id;
  fileState.active = true;
  fileState.type = p.type;
  fileState.url = p.url;
  fileState.playback_id = p.playback_id;
  youtubeStateGate.begin(p.playback_id);
  beginVideoPlayback(p.playback_id, previousPlaybackId, p.type === "video", diagnostics);
  Telemetry.setRuntimeContext?.({ playback_id: p.playback_id ?? null });
  reloadWallpaper();
  if (p.type === "video") nextTick(() => prepareProjVideo());
  if (p.type === "pdf") nextTick(() => loadPdf(p.url, p.page || 1, p.playback_id));
  if (p.type === "youtube") nextTick(() => _initYoutube());
}

function applyFileActivation(payload: unknown): void {
  const p = activationGate.accept(payload);
  if (!p) return;
  const generation = ++fileActivationGeneration;
  ++pdfLoadGeneration;
  pdfRenderQueue.invalidate();
  _destroyYoutube();
  if (pdfDoc) {
    void pdfDoc.loadingTask.destroy().catch(() => {});
    pdfDoc = null;
  }
  if (!needsProjectedSourceResolution(p)) {
    const diagnostics = {
      requested_source: {
        ...mediaSourceDetails(p.url),
        blob_mime: "unknown",
        codec: "unknown",
      },
      blob_resolution: p.url?.startsWith("blob:") ? "no_library_reference" : "not_requested",
    };
    commitFileActivation(p, diagnostics, null);
    return;
  }
  void resolveProjectedFileSource(p).then((resolved) => {
    if (generation !== fileActivationGeneration) {
      if (resolved.resolvedBlobUrl) URL.revokeObjectURL(resolved.resolvedBlobUrl);
      return;
    }
    commitFileActivation(resolved.payload, resolved.diagnostics, resolved.resolvedBlobUrl);
  });
}

watch(
  () => [fileState.active, fileState.type, fileState.url, fileState.playback_id],
  async ([active, type]) => {
    if (active && type === "video") {
      await nextTick();
      prepareProjVideo();
    }
  }
);

function readPendingFile(): void {
  try {
    const states = [
      localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION),
      localStorage.getItem(KEYS.PROJECTION.LJ_YOUTUBE_PROJECTION),
    ].flatMap((raw) => (raw ? [readFileActivation(JSON.parse(raw))] : []));
    const current = states
      .filter((state) => state !== null)
      .sort((a, b) => b.stage_epoch - a.stage_epoch)[0];
    if (current) applyFileActivation(current);
  } catch {
    /* transient recovery cache may be unavailable */
  }
}

useBroadcastListener(BROADCAST_TYPE.FILE_PROJECTION, (payload: unknown) => {
  if ((payload as { action?: string } | null)?.action === "clear") {
    activationGate.retire();
    ++fileActivationGeneration;
    ++pdfLoadGeneration;
    pdfRenderQueue.invalidate();
    _destroyYoutube();
    clearVideoPlayback();
    youtubeStateGate.clear();
    fileState.active = false;
    reloadWallpaper();
    return;
  }
  applyFileActivation(payload);
});

useBroadcastListener(BROADCAST_TYPE.ONLINE_VIDEO_PROJECTION, applyFileActivation);

useBroadcastListener(BROADCAST_TYPE.FILE_PROJECTION_PAGE, (payload: unknown) => {
  const p = fileProjectionPageFor(payload, fileState.playback_id);
  if (!p || p.source !== "operator") return;
  if (fileState.active && fileState.type === "pdf" && pdfDoc) {
    currentPdfPage.value = p.page;
    renderPdfPage(p.page);
  }
});

useBroadcastListener(BROADCAST_TYPE.MEDIA_CLOSE, () => {
  activationGate.retire();
  ++fileActivationGeneration;
  ++pdfLoadGeneration;
  pdfRenderQueue.invalidate();
  _destroyYoutube();
  if (pdfDoc) {
    try {
      void pdfDoc.loadingTask.destroy().catch(() => {});
    } catch {
      /* ignore */
    }
    pdfDoc = null;
  }
  fileState.active = false;
  clearVideoPlayback();
  youtubeStateGate.clear();
  fileState.type = "";
  fileState.url = "";
  fileState.playback_id = undefined;
  Telemetry.setRuntimeContext?.({ playback_id: null, presentation_revision: null });
  try {
    localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
  } catch {
    /* ignore */
  }
  reloadWallpaper();
});

useBroadcastListener(BROADCAST_TYPE.YOUTUBE_CONTROL, (payload: unknown) => {
  if (!ytPlayer || !fileState.active || fileState.type !== "youtube") return;
  const data = payload as { action?: string; value?: number; playback_id?: string };
  if (!fileState.playback_id || data?.playback_id !== fileState.playback_id) return;
  switch (data.action) {
    case "pause":
      ytPlayer.pauseVideo();
      break;
    case "play":
      ytPlayer.playVideo();
      break;
    case "seekTo":
      if (typeof data.value === "number") ytPlayer.seekTo(data.value, true);
      break;
  }
});

useBroadcastListener(BROADCAST_TYPE.VIDEO_STATE, (payload: unknown) => {
  if (!fileState.active) return;
  if (fileState.type === "video") {
    handleVideoState(payload);
    return;
  }
  if (fileState.type !== "youtube" || !ytPlayer) return;
  const data = payload as VideoMediaState;
  if (!youtubeStateGate.accepts(data)) return;
  if (ytSyncFallbackTimer) clearTimeout(ytSyncFallbackTimer);
  ytSyncFallbackTimer = null;
  try {
    if (Math.abs(ytPlayer.getCurrentTime() - data.currentTime) > 1)
      ytPlayer.seekTo(data.currentTime, true);
    if (data.isPaused) ytPlayer.pauseVideo();
    else ytPlayer.playVideo();
  } catch {
    /* player was disposed */
  } finally {
    ytAwaitingSync = false;
    _startYtSync();
  }
});

function getYT(): YTAPI | null {
  return (window as unknown as { YT?: YTAPI }).YT ?? null;
}

function _embedUrlToId(url: string): string | null {
  const m = url.match(/\/embed\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

function _loadYtApi(cb: (YT: YTAPI) => void, isCurrent: () => boolean): void {
  ytFailed.value = false;
  loadYtApi()
    .then((YT) => {
      if (isCurrent()) cb(YT);
    })
    .catch((e: Error) => {
      if (!isCurrent()) return;
      _ytInitializing = false;
      ytFailed.value = true;
      console.warn("[BackgroundProjection] YouTube indisponível:", e?.message || e);
    });
}

function _initYoutube(): void {
  if (_ytInitializing) return;
  _destroyYoutube();
  _ytInitializing = true;
  const generation = ytGeneration;
  const playbackId = fileState.playback_id;
  const isCurrent = () =>
    generation === ytGeneration &&
    fileState.active &&
    fileState.type === "youtube" &&
    fileState.playback_id === playbackId;
  const id = _embedUrlToId(fileState.url);
  if (!id || !ytContainer.value) {
    _ytInitializing = false;
    return;
  }

  _loadYtApi((YT: YTAPI) => {
    if (!isCurrent() || !ytContainer.value) return;
    ytPlayer = new YT.Player(ytContainer.value, {
      height: "100%",
      width: "100%",
      videoId: id,
      origin: window.location.origin,
      playerVars: {
        autoplay: 1,
        mute: 1,
        rel: 0,
        controls: 0,
        modestbranding: 1,
        cc_load_policy: 0,
      },
      events: {
        onReady: () => {
          if (!isCurrent()) return;
          _ytInitializing = false;
          Telemetry.track("music_youtube_player_ready", {
            playback_id: fileState.playback_id,
            source_type: "youtube",
            window_role: "background_projection",
          });
          if (ytPlayer) ytPlayer.playVideo();
          setTimeout(() => {
            if (isCurrent() && ytPlayer && typeof ytPlayer.unMute === "function") {
              ytPlayer.unMute();
            }
          }, 500);
          ytAwaitingSync = true;
          $broadcast.send(BROADCAST_TYPE.REQUEST_VIDEO_STATE, { playback_id: playbackId });
          ytSyncFallbackTimer = setTimeout(() => {
            if (!isCurrent() || !ytAwaitingSync) return;
            ytAwaitingSync = false;
            _broadcastYtState();
            _startYtSync();
          }, 800);
        },
        onApiChange: () => {
          if (!isCurrent()) return;
          try {
            if (typeof (ytPlayer as any)?.setOption === "function")
              (ytPlayer as any).setOption("captions", "track", {});
          } catch {
            console.error("Erro ao desativar o captions do Youtube");
          }
        },
        onStateChange: (e: { data: number }) => {
          if (!isCurrent()) return;
          Telemetry.track("music_youtube_state_changed", {
            playback_id: fileState.playback_id,
            state: e.data,
            window_role: "background_projection",
          });
          _broadcastYtState();
        },
        onError: (e: unknown) => {
          if (!isCurrent()) return;
          const normalized = normalizeYouTubeError(e);
          const error = new Error(normalized.message);
          error.name = normalized.name;
          Telemetry.track("music_playback_failed", {
            playback_id: fileState.playback_id,
            stage: "youtube_player",
            reason: normalized.kind,
            error_name: normalized.name,
            ...normalized.properties,
            source_kind: "youtube",
            is_desktop: false,
            platform: "web",
            window_role: "background_projection",
          });
          Telemetry.captureException(error, {
            playback_id: fileState.playback_id,
            operation: "youtube_player",
            stage: "youtube_player",
            ...normalized.properties,
          });
        },
      },
    });
  }, isCurrent);
}

function _destroyYoutube(): void {
  ++ytGeneration;
  ytAwaitingSync = false;
  if (ytSyncFallbackTimer) clearTimeout(ytSyncFallbackTimer);
  ytSyncFallbackTimer = null;
  if (_ytSyncTimer) {
    clearInterval(_ytSyncTimer);
    _ytSyncTimer = null;
  }
  if (ytPlayer) {
    try {
      ytPlayer.destroy();
    } catch {
      /* ignore */
    }
    ytPlayer = null;
  }
  _ytInitializing = false;
  ytFailed.value = false;
}

function _broadcastYtState(): void {
  if (ytAwaitingSync || !ytPlayer || !ytPlayer.getCurrentTime || !fileState.active) return;
  const yt = getYT();
  if (!yt) return;
  try {
    $broadcast.send(BROADCAST_TYPE.YOUTUBE_STATE, {
      currentTime: ytPlayer.getCurrentTime(),
      isPaused: ytPlayer.getPlayerState() !== yt.PlayerState.PLAYING,
      duration: ytPlayer.getDuration() || 0,
      state: ytPlayer.getPlayerState(),
      playback_id: fileState.playback_id,
      sampledAt: Date.now(),
    });
  } catch {
    /* ignore */
  }
}

function _startYtSync(): void {
  _stopYtSync();
  _ytSyncTimer = setInterval(() => {
    _broadcastYtState();
  }, 2000);
}

function _stopYtSync(): void {
  if (_ytSyncTimer) {
    clearInterval(_ytSyncTimer);
    _ytSyncTimer = null;
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.key === "Escape") {
    e.preventDefault();
    setTimeout(() => window.close(), 200);
  }
}

/* ── PDF helpers ── */

async function loadPdf(url: string, pageNum: number, expectedPlaybackId?: string): Promise<void> {
  if (fileState.playback_id !== expectedPlaybackId || fileState.url !== url || !fileState.active)
    return;
  const generation = ++pdfLoadGeneration;
  pdfRenderQueue.invalidate();
  try {
    const doc = await loadPdfDocument({ url });
    if (
      generation !== pdfLoadGeneration ||
      fileState.playback_id !== expectedPlaybackId ||
      !fileState.active
    ) {
      await doc.loadingTask.destroy();
      return;
    }
    pdfDoc = doc;
    currentPdfPage.value = pageNum;
    await renderPdfPage(pageNum);
  } catch (err) {
    console.error("BackgroundProjection: PDF load error", err);
  }
}

async function renderPdfPage(pageNum: number): Promise<void> {
  const canvas = pdfCanvas.value;
  const doc = pdfDoc;
  if (!canvas || !doc) return;
  try {
    await pdfRenderQueue.run(async (isCurrent) => {
      if (pdfDoc !== doc) return;
      const page = await doc.getPage(pageNum);
      if (!isCurrent() || pdfDoc !== doc) return;
      const vp = page.getViewport({ scale: 1.5 });
      canvas.width = vp.width;
      canvas.height = vp.height;
      await page.render({ canvas, viewport: vp }).promise;
    });
  } catch (err) {
    console.error("BackgroundProjection: PDF render error", err);
  }
}

interface MainSettings {
  color?: string;
  position?: string;
  image?: ArrayBuffer;
  mime?: string;
}

async function reloadWallpaper(): Promise<void> {
  const useCustom =
    fileState.active &&
    $userdata.get<boolean>(KEYS.OPTIONS.FILE_PROJECTION.BACKGROUND_ENABLED, false) === true;
  const id = useCustom ? SETTINGS_TABLE.FILE_PROJECTION_BACKGROUND : MAIN_BACKGROUND_ID;
  const s = await getSetting<Settings>(id).catch(() => null);
  if (s) {
    wpColor.value = s.color || DEFAULT_BACKGROUND_COLOR;
    wpPosition.value = s.position || "cover";
    if (s.image) {
      if (wpBlobUrl) URL.revokeObjectURL(wpBlobUrl);
      const blob = new Blob([s.image], { type: s.mime || "image/png" });
      wpBlobUrl = URL.createObjectURL(blob);
      wpImageUrl.value = wpBlobUrl;
    } else {
      if (wpBlobUrl) {
        URL.revokeObjectURL(wpBlobUrl);
        wpBlobUrl = null;
      }
      wpImageUrl.value = "";
    }
  }
}

useBroadcastListener(BROADCAST_TYPE.WALLPAPER_UPDATE, () => {
  reloadWallpaper();
});

useBroadcastListener(BROADCAST_TYPE.FILE_PROJECTION_BG_UPDATE, () => {
  reloadWallpaper();
});

onMounted(async () => {
  document.body.style.margin = "0";
  document.body.style.overflow = "hidden";
  document.body.style.background = "#000";
  window.addEventListener("keydown", onKey);
  window.addEventListener("focus", requestProjVideoState);
  window.addEventListener("pageshow", requestProjVideoState);
  document.addEventListener("visibilitychange", requestProjVideoState);
  document.addEventListener("resume", requestProjVideoState);
  const requestBibleState = () => {
    if (!bibleActive.value) $broadcast.send(BROADCAST_TYPE.REQUEST_BIBLE_STATE);
  };
  requestBibleState();
  setTimeout(requestBibleState, 500);
  readPendingFile();
  setTimeout(readPendingFile, 500);
  await reloadWallpaper();
});

onBeforeUnmount(() => {
  ++pdfLoadGeneration;
  fileState.active = false;
  pdfRenderQueue.invalidate();
  disposeVideoSync();
  if (activeResolvedBlobUrl) URL.revokeObjectURL(activeResolvedBlobUrl);
  if (pdfDoc) {
    void pdfDoc.loadingTask.destroy().catch(() => {});
    pdfDoc = null;
  }
  _destroyYoutube();
  if (wpBlobUrl) URL.revokeObjectURL(wpBlobUrl);
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("focus", requestProjVideoState);
  window.removeEventListener("pageshow", requestProjVideoState);
  document.removeEventListener("visibilitychange", requestProjVideoState);
  document.removeEventListener("resume", requestProjVideoState);
});
</script>

<style scoped>
.fp-wallpaper {
  position: fixed;
  inset: 0;
  z-index: 0;
}
.layer-root-bg {
  position: fixed;
  inset: 0;
  background: #000;
}
.layer-bg {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: 1;
}
.layer-bg--fallback {
  z-index: 0;
}
.layer-bg--pending {
  opacity: 0;
}
.layer-bg--entering {
  animation: layer-fade-in var(--fade-ms, 500ms) linear both;
}
@keyframes layer-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

/* Vue Transition */
.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--fade-ms, 500ms) linear;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/*
 * A raiz não desenha nada e não posiciona: existe só para o template ter um
 * único elemento na raiz, porque é isso que faz o `Transition` pendurar os
 * ganchos de entrada E de saída. Sem `position`, os filhos `fixed` continuam
 * se ancorando na janela.
 */
.projection-root {
  display: block;
}

.layer-projection {
  position: fixed;
  inset: 0;
  z-index: 1;
}
/* Acima de tudo, como a janela de avisos fazia: o aviso cobria o telão inteiro. */
.layer-avisos {
  position: fixed;
  inset: 0;
  z-index: 3;
}
/*
 * Utilitário: fica ACIMA dos slides (mesmo `z-index` da camada de música, e
 * depois dela no documento) e ABAIXO do arquivo e dos avisos.
 *
 * Z-index 4 — "era uma janela por cima, então por cima" — escondia o VÍDEO: com
 * o fundo aberto o vídeo também não abre janela, ele vira `.file-projection`
 * (`z-index: 2`), e um timer ligado esconderia a coisa principal do telão. A
 * ordem de quem manda é a mesma de sempre: arquivo > avisos > utilitário >
 * slides. Desligar o vídeo traz o utilitário de volta, sem refazer nada.
 */
.layer-utilitario {
  position: fixed;
  inset: 0;
  z-index: 1;
}
.layer-slide {
  width: 100%;
  height: 100%;
}
.layer-file {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.layer-file--pdf {
  object-fit: unset;
  display: block;
  margin: 0 auto;
}
.file-projection {
  position: fixed;
  inset: 0;
  z-index: 2;
}

/* Bible rendering inside background projection */
.bible-root {
  position: absolute;
  inset: 0;
  display: flex;
  width: 100%;
  height: 100%;
}
.align-start {
  align-items: flex-start;
}
.align-center {
  align-items: center;
}
.align-end {
  align-items: flex-end;
}
.justify-start {
  justify-content: flex-start;
}
.justify-center {
  justify-content: center;
}
.justify-end {
  justify-content: flex-end;
}
.bible-content {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  max-width: 100%;
  width: 100%;
  padding: 24px;
}
.bible-text {
  white-space: pre-wrap;
  line-height: 1.45;
}
.bible-reference {
  margin-top: 0.4em;
  letter-spacing: 0.02em;
}
.bible-empty {
  position: relative;
  z-index: 1;
  text-align: center;
  color: rgba(255, 255, 255, 0.35);
  user-select: none;
}
.fade-verse-enter-active,
.fade-verse-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}
.fade-verse-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.fade-verse-leave-to {
  opacity: 0;
}

/* Um vídeo que não carrega deixava a tela em branco na frente da igreja. */
.video-unavailable {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--lj-space-2);
  width: 100%;
  height: 100%;
  color: rgb(255 255 255 / 62%);
  text-align: center;
}

.video-unavailable__title {
  font-size: 1.5rem;
}

.video-unavailable__hint {
  font-size: 0.95rem;
  color: rgb(255 255 255 / 42%);
}
</style>
