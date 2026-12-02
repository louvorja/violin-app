<template>
  <ModuleContainer
    ref="moduleContainer"
    :manifest="manifest"
    :title="songTitle"
    :before-close="confirmDiscard"
    @close="onClose"
  >
    <template #header>
      <div class="se-statusbar-inline" :class="{ 'se-statusbar-inline--mobile': mobileLayout }">
        <button class="se-rename-btn" :title="tm('labels.name')" @click="renameSong">
          <LjIcon size="14" :icon="ICONS.ACTIONS.EDIT_OUTLINE" />
        </button>
        <span v-if="dirty" class="se-dirty-dot" :title="tm('actions.save')">●</span>
        <span class="se-status-cell">
          <LjIcon size="13" :icon="ICONS.MEDIA.IMAGE" />
          <strong>{{ current + 1 }}</strong>
          /{{ slides.length }}
        </span>
        <span v-if="slideTime(activeSlide) > 0" class="se-status-cell">
          <LjIcon size="13" :icon="ICONS.TIMER.TIMER_OUTLINE" />
          {{ formatTime(slideTime(activeSlide)) }}
        </span>
        <span class="se-status-cell" :title="trackName">
          <LjIcon
            size="13"
            :color="audioPlaying ? 'success' : undefined"
            :icon="audioPlaying ? ICONS.MUSIC.NOTE_EIGHTH : ICONS.MUSIC.NOTE"
          />
          <strong data-testid="se-track">{{ trackLabel }}</strong>
          <span v-if="trackName" class="se-audio-time">
            {{ formatClock(audioCurrentTime) }} / {{ formatClock(audioDuration) }}
          </span>
          <span v-else class="se-audio-time">{{ tm("data.no_audio") }}</span>
        </span>
        <span class="se-status-cell">
          <LjIcon size="13" :icon="ICONS.FORMAT.ASPECT_RATIO" />
          {{ aspectRatioLabel }}
        </span>
      </div>
    </template>

    <nav v-if="mobileLayout" class="se-mobile-nav" :aria-label="tm('title')">
      <button
        v-for="pane in mobilePanes"
        :key="pane.value"
        type="button"
        :class="{ 'is-active': mobilePane === pane.value }"
        :aria-current="mobilePane === pane.value ? 'page' : undefined"
        @click="mobilePane = pane.value"
      >
        {{ pane.label }}
      </button>
    </nav>

    <!-- Workspace -->
    <div class="se-workspace" :class="{ 'se-workspace--mobile': mobileLayout }">
      <!-- Coluna esquerda: lista de slides -->
      <aside v-show="!mobileLayout || mobilePane === 'slides'" class="se-slide-list">
        <div class="se-slide-list-header">
          <span class="se-slide-list-title">{{ tm("labels.slides") }}</span>
          <span class="se-slide-list-count">{{ slides.length }}</span>
        </div>
        <div class="se-slide-list-body">
          <draggable
            :list="slides"
            item-key="id"
            handle=".se-thumb"
            :animation="150"
            :delay="300"
            :delay-on-touch-only="true"
            :touch-start-threshold="10"
            @end="onReorder"
          >
            <template #item="{ element, index }">
              <div
                class="se-thumb"
                :class="{ 'is-active': index === current }"
                :style="thumbStyle(element)"
                role="button"
                tabindex="0"
                @click="selectSlide(index)"
                @keydown.enter="selectSlide(index)"
              >
                <span class="se-thumb-num">{{ index + 1 }}</span>
                <span v-if="slideTime(element) > 0" class="se-thumb-time">
                  <LjIcon size="9" :icon="ICONS.TIMER.CLOCK" />
                  {{ formatTime(slideTime(element)) }}
                </span>
                <div
                  class="se-thumb-text"
                  :style="{ color: element.cor_letra, textAlign: element.text_align || 'center' }"
                >
                  {{ truncate(element.letra) || `(${element.tipo})` }}
                </div>
              </div>
            </template>
          </draggable>
          <button class="se-slide-list-add" @click="actNewSlide">
            <LjIcon size="18" :icon="ICONS.ACTIONS.ADD_CIRCLE" />
            <span>{{ tm("actions.new_slide") }}</span>
          </button>
        </div>
      </aside>

      <!-- Coluna central: preview + player ao pé -->
      <section v-show="!mobileLayout || mobilePane === 'preview'" class="se-center">
        <div class="se-preview-stage">
          <div class="se-preview-frame" :class="`is-${aspectRatio}`">
            <div class="se-preview" :style="previewStyle">
              <div class="se-preview-inner">
                <div
                  v-if="activeSlide.letra"
                  class="se-preview-text se-preview-text--main"
                  :style="mainTextStyle"
                >
                  {{ activeSlide.letra }}
                </div>
                <div
                  v-if="activeSlide.letra_aux"
                  class="se-preview-text se-preview-text--aux"
                  :style="auxTextStyle"
                >
                  {{ activeSlide.letra_aux }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Player persistente embaixo do preview (visível sempre que há áudio) -->
        <div v-if="audioUrl" class="se-player">
          <button
            type="button"
            class="se-player-play"
            :class="{ 'is-playing': audioPlaying }"
            :title="audioPlaying ? 'Pausar' : 'Reproduzir'"
            @click="togglePlay"
          >
            <LjIcon
              size="22"
              :icon="audioPlaying ? ICONS.PLAYER.PAUSE_PLAIN : ICONS.PLAYER.PLAYER"
            />
          </button>
          <div class="se-player-time">
            <span class="se-player-time-current">{{ formatClock(audioCurrentTime) }}</span>
            <span class="se-player-time-total">{{ formatClock(audioDuration) }}</span>
          </div>
          <div class="se-timeline" @click="onTimelineClick">
            <div class="se-timeline-fill" :style="{ width: `${timelineProgress}%` }" />
            <div
              v-for="s in slidesWithTime"
              :key="`m-${s.index}`"
              class="se-timeline-marker"
              :class="{ 'is-current': s.index === current }"
              :style="{ left: `${(s.time / audioDuration) * 100}%` }"
              :title="`Slide ${s.index + 1} — ${formatTime(s.time)}`"
              @click.stop="jumpToSlide(s.index)"
            />
            <div class="se-timeline-thumb" :style="{ left: `${timelineProgress}%` }" />
          </div>
          <div class="se-player-slide-badge" :title="trackName">
            <LjIcon size="12" :icon="ICONS.MUSIC.NOTE" />
            {{ current + 1 }}/{{ slides.length }}
          </div>
        </div>

        <!-- Áudio invisível, fonte de eventos para o player customizado -->
        <audio
          v-if="audioUrl"
          ref="audioEl"
          :src="audioUrl"
          hidden
          @play="onAudioPlay"
          @pause="audioPlaying = false"
          @ended="audioPlaying = false"
          @timeupdate="onAudioTime"
          @loadedmetadata="onAudioLoad"
        />
      </section>

      <!-- Coluna direita: painel de propriedades (accordions) -->
      <aside v-show="!mobileLayout || mobilePane === 'format'" class="se-editor-side">
        <!-- ===== Texto ===== -->
        <details class="se-panel" open>
          <summary class="se-panel-head">
            <LjIcon size="14" :icon="ICONS.BIBLE.FORMAT_PARAGRAPH" />
            <span>{{ tm("labels.main_text") }}</span>
            <LjIcon class="se-panel-chev" size="14" :icon="ICONS.UI.CHEVRON_DOWN" />
          </summary>
          <div class="se-panel-body">
            <LjTextarea
              v-model="activeSlide.letra"
              class="se-textarea"
              :rows="4"
              :placeholder="tm('labels.main_text')"
              @update:model-value="markDirty"
            />
            <label class="se-field-label">{{ tm("labels.aux_text") }}</label>
            <LjTextarea
              v-model="activeSlide.letra_aux"
              class="se-textarea se-textarea--aux"
              :rows="2"
              :placeholder="tm('labels.aux_text')"
              @update:model-value="markDirty"
            />
            <div class="se-row-inline">
              <label class="se-field-label">Alinhamento</label>
              <div class="se-seg">
                <button
                  type="button"
                  class="se-seg-btn"
                  :class="{ 'is-active': activeSlide.text_align === 'left' }"
                  title="Esquerda"
                  @click="
                    activeSlide.text_align = 'left';
                    markDirty();
                  "
                >
                  <LjIcon size="14" :icon="ICONS.FORMAT.ALIGN_LEFT" />
                </button>
                <button
                  type="button"
                  class="se-seg-btn"
                  :class="{ 'is-active': activeSlide.text_align === 'center' }"
                  title="Centro"
                  @click="
                    activeSlide.text_align = 'center';
                    markDirty();
                  "
                >
                  <LjIcon size="14" :icon="ICONS.FORMAT.ALIGN_CENTER" />
                </button>
                <button
                  type="button"
                  class="se-seg-btn"
                  :class="{ 'is-active': activeSlide.text_align === 'right' }"
                  title="Direita"
                  @click="
                    activeSlide.text_align = 'right';
                    markDirty();
                  "
                >
                  <LjIcon size="14" :icon="ICONS.FORMAT.ALIGN_RIGHT" />
                </button>
              </div>
            </div>
          </div>
        </details>

        <!-- ===== Cor & Tipografia ===== -->
        <details class="se-panel" open>
          <summary class="se-panel-head">
            <LjIcon size="14" :icon="ICONS.FORMAT.PALETTE_OUTLINE" />
            <span>Cor &amp; Tipografia</span>
            <LjIcon class="se-panel-chev" size="14" :icon="ICONS.UI.CHEVRON_DOWN" />
          </summary>
          <div class="se-panel-body">
            <div class="se-row-inline">
              <label class="se-field-label">{{ tm("labels.background") }}</label>
              <ColorField
                v-model="activeSlide.cor_fundo"
                size="sm"
                :aria-label="tm('labels.color')"
                @update:model-value="markDirty"
              />
            </div>
            <div class="se-row-inline">
              <label class="se-field-label">{{ tm("labels.main_text") }}</label>
              <ColorField
                v-model="activeSlide.cor_letra"
                size="sm"
                :aria-label="tm('labels.color')"
                @update:model-value="markDirty"
              />
              <LjInput
                :model-value="activeSlide.tamanho_letra"
                type="number"
                size="sm"
                :min="1"
                :max="100"
                class="se-num-input"
                :aria-label="tm('labels.size')"
                @update:model-value="
                  (v) => {
                    activeSlide.tamanho_letra = Number(v);
                    markDirty();
                  }
                "
              />
              <span class="se-suffix">%</span>
            </div>
            <div class="se-row-inline">
              <label class="se-field-label">{{ tm("labels.aux_text") }}</label>
              <ColorField
                v-model="activeSlide.cor_letra_aux"
                size="sm"
                :aria-label="tm('labels.color')"
                @update:model-value="markDirty"
              />
              <LjInput
                :model-value="activeSlide.tamanho_letra_aux"
                type="number"
                size="sm"
                :min="1"
                :max="100"
                class="se-num-input"
                :aria-label="tm('labels.size')"
                @update:model-value="
                  (v) => {
                    activeSlide.tamanho_letra_aux = Number(v);
                    markDirty();
                  }
                "
              />
              <span class="se-suffix">%</span>
            </div>
            <div class="se-checkbox-row">
              <LjCheckbox
                v-model="transparentBg"
                :label="tm('labels.transparent_bg')"
                @update:model-value="markDirty"
              />
            </div>
            <p
              v-if="globalFormatOverridesExternal"
              class="se-hint"
              data-testid="se-global-override-hint"
            >
              Formatação global de texto nas Opções está ativa e sobrescreve cor/tamanho ao
              projetar.
            </p>
          </div>
        </details>

        <!-- ===== Imagem de Fundo ===== -->
        <details class="se-panel">
          <summary class="se-panel-head">
            <LjIcon size="14" :icon="ICONS.UI.IMAGE_OUTLINE" />
            <span>Imagem de Fundo</span>
            <LjIcon class="se-panel-chev" size="14" :icon="ICONS.UI.CHEVRON_DOWN" />
          </summary>
          <div class="se-panel-body">
            <div v-if="activeImageUrl" class="se-img-preview-row">
              <div class="se-img-thumb" :style="{ backgroundImage: `url(${activeImageUrl})` }" />
              <div class="se-img-actions">
                <button type="button" class="se-act-btn" @click="actSetImage">
                  <LjIcon size="14" :icon="ICONS.ACTIONS.IMAGE_EDIT" />
                  Trocar
                </button>
                <button type="button" class="se-act-btn" @click="actRemoveImage">
                  <LjIcon size="14" :icon="ICONS.UI.IMAGE_OFF" />
                  Remover
                </button>
              </div>
            </div>
            <button v-else type="button" class="se-img-empty" @click="actSetImage">
              <LjIcon size="20" :icon="ICONS.ACTIONS.IMAGE_PLUS" />
              <span>Adicionar imagem de fundo</span>
            </button>

            <div v-if="activeImageUrl" class="se-row-inline">
              <label class="se-field-label">{{ tm("labels.position") }}</label>
              <LjSelect
                :model-value="activeSlide.imagem_posicao"
                :items="positionOptions"
                size="sm"
                class="se-select"
                :aria-label="tm('labels.position')"
                @update:model-value="
                  (v) => {
                    activeSlide.imagem_posicao = Number(v);
                    markDirty();
                  }
                "
              />
            </div>
          </div>
        </details>

        <!-- ===== Faixa de Áudio ===== -->
        <details class="se-panel">
          <summary class="se-panel-head">
            <LjIcon size="14" :icon="ICONS.MUSIC.NOTE" />
            <span>{{ tm("labels.audio_file") }} ({{ trackLabel }})</span>
            <LjIcon class="se-panel-chev" size="14" :icon="ICONS.UI.CHEVRON_DOWN" />
          </summary>
          <div class="se-panel-body">
            <button
              type="button"
              class="se-act-btn"
              data-testid="se-convert-track"
              @click="actConvertTrack"
            >
              <LjIcon size="14" :icon="playbackTrack ? ICONS.MUSIC.SING : ICONS.MUSIC.PLAYBACK" />
              {{ tm(playbackTrack ? "labels.convert_to_sung" : "labels.convert_to_playback") }}
            </button>
          </div>
        </details>

        <!-- ===== Replicar ===== -->
        <details class="se-panel">
          <summary class="se-panel-head">
            <LjIcon size="14" :icon="ICONS.ACTIONS.DUPLICATE" />
            <span>Replicar para</span>
            <LjIcon class="se-panel-chev" size="14" :icon="ICONS.UI.CHEVRON_DOWN" />
          </summary>
          <div class="se-panel-body">
            <div class="se-field">
              <label class="se-field-label">{{ tm("labels.replicate_bg") }}</label>
              <div class="se-actions-row">
                <button
                  type="button"
                  class="se-act-btn se-act-btn--small"
                  :title="tm('actions.replicate_bg_next')"
                  @click="replicateBg('next')"
                >
                  <LjIcon size="14" :icon="ICONS.ACTIONS.NEXT_BOLD" />
                  Seguinte
                </button>
                <button
                  type="button"
                  class="se-act-btn se-act-btn--small"
                  :title="tm('actions.replicate_bg_after')"
                  @click="replicateBg('after')"
                >
                  <LjIcon size="14" :icon="ICONS.ACTIONS.EXPAND_RIGHT" />
                  Todos seg.
                </button>
                <button
                  type="button"
                  class="se-act-btn se-act-btn--small"
                  :title="tm('actions.replicate_bg_all')"
                  @click="replicateBg('all')"
                >
                  <LjIcon size="14" :icon="ICONS.FORMAT.LINE_SPACING" />
                  Todos
                </button>
              </div>
            </div>
            <div class="se-field">
              <label class="se-field-label">{{ tm("labels.replicate_text") }}</label>
              <div class="se-actions-row">
                <button
                  type="button"
                  class="se-act-btn se-act-btn--small"
                  :title="tm('actions.replicate_text_next')"
                  @click="replicateText('next')"
                >
                  <LjIcon size="14" :icon="ICONS.ACTIONS.NEXT_BOLD" />
                  Seguinte
                </button>
                <button
                  type="button"
                  class="se-act-btn se-act-btn--small"
                  :title="tm('actions.replicate_text_after')"
                  @click="replicateText('after')"
                >
                  <LjIcon size="14" :icon="ICONS.ACTIONS.EXPAND_RIGHT" />
                  Todos seg.
                </button>
                <button
                  type="button"
                  class="se-act-btn se-act-btn--small"
                  :title="tm('actions.replicate_text_all')"
                  @click="replicateText('all')"
                >
                  <LjIcon size="14" :icon="ICONS.FORMAT.LINE_SPACING" />
                  Todos
                </button>
              </div>
            </div>
          </div>
        </details>
      </aside>
    </div>

    <input
      ref="fileSlja"
      type="file"
      accept=".slja,.lja,.zip,application/zip,application/x-zip-compressed,application/x-louvorja-slides,application/x-louvorja-slja,application/octet-stream"
      data-testid="slja-import-input"
      hidden
      @change="onLoadSlja"
    />
    <input ref="fileTxt" type="file" accept=".txt" hidden @change="onImportTxt" />
    <input ref="fileAudio" type="file" accept="audio/*" hidden @change="onPickAudio" />
    <input ref="fileImage" type="file" accept="image/*,.heic,.heif" hidden @change="onPickImage" />
    <SljaPackagePrompts ref="sljaPrompts" />
  </ModuleContainer>
</template>

<script setup>
import { LjCheckbox, LjIcon, LjInput, LjSelect, LjTextarea } from "@/components/ui";
import ColorField from "@/components/inputs/ColorField.vue";
import { ICONS } from "@/config/Icons";
import { ref, computed, onMounted, onBeforeUnmount, watch } from "vue";
import draggable from "vuedraggable";
import { module as manifest } from "../manifest";
import ModuleContainer from "@/components/ModuleContainer.vue";
import SljaPackagePrompts from "@/components/SljaPackagePrompts.vue";
import $broadcast from "@/helpers/Broadcast";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import SljaConverter from "@/helpers/SljaConverter";
import { plainSlideText } from "@/helpers/SlideText";
import AudioLibrary from "@/helpers/AudioLibrary";
import { ensureRenderableImage } from "@/helpers/ImageConvert";
import CustomSongs, { hasPlayback, hasSung } from "@/helpers/CustomSongs";
import { downloadSongPackages, readSongFile } from "@/helpers/CustomSongPackage";
import { convertActiveTrack } from "../helpers/trackConversion";
import $alert from "@/helpers/Alert";
import $snackbar from "@/helpers/Snackbar";
import { reportLocalFileFailure } from "@/helpers/LocalFailureNotice";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { useSlideStyle } from "@/composables/useSlideStyle";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import Media from "@/composables/useMedia";
import { readMusicPresentationPacket } from "@/presentation/MusicPresentationPacket";
import { useViewport } from "@/composables/useViewport";
import Platform from "@/helpers/Platform";

const SESSION_KEY = "slide_editor_song_v2";

const moduleContainer = ref(null);
const { width: viewportWidth } = useViewport();
const mobileLayout = computed(() => !Platform.isDesktop && viewportWidth.value <= 1000);
const mobilePane = ref("slides");
const mobilePanes = computed(() => [
  { value: "slides", label: tm("tabs.slides") },
  { value: "preview", label: tm("tabs.view") },
  { value: "format", label: tm("tabs.format") },
]);
const audioEl = ref(null);
const fileSlja = ref(null);
const fileTxt = ref(null);
const fileAudio = ref(null);
const fileImage = ref(null);
const sljaPrompts = ref(null);

const aspectRatio = ref("16-9");
const song = ref(CustomSongs.newSong());
const slides = computed({
  get: () => song.value.slides,
  set: (v) => {
    song.value.slides = v;
  },
});
const current = ref(0);
const dirty = ref(false);
const audioUrl = ref("");
const audioPlaying = ref(false);
const audioCurrentTime = ref(0);
const audioDuration = ref(0);

const tm = (key) => moduleContainer.value?.tm(key) || key;

const positionOptions = computed(() =>
  Array.from({ length: 9 }, (_, i) => ({ value: i + 1, label: tm(`positions.${i + 1}`) }))
);

const activeSlide = computed(() => slides.value[current.value] || CustomSongs.newSlide());

// Faixa em edição: anexar, tocar e gravar os tempos valem para ela. A ribbon
// acompanha pelo UserData, como faz com o botão de projeção.
const playbackTrack = ref(false);

function setTrack(playback) {
  if (playbackTrack.value === playback) return;
  audioEl.value?.pause();
  audioPlaying.value = false;
  playbackTrack.value = playback;
  $userdata.set(KEYS.MODULES.SLIDE_EDITOR.PLAYBACK_TRACK, playback);
}

function toggleTrack() {
  setTrack(!playbackTrack.value);
}

function actConvertTrack() {
  const wasBoth = hasSung(song.value) && hasPlayback(song.value);
  const converted = convertActiveTrack(song.value, playbackTrack.value);
  song.value = {
    ...song.value,
    audio_token: converted.audio_token,
    audio_name: converted.audio_name,
    playback_token: converted.playback_token,
    playback_name: converted.playback_name,
    slides: converted.slides,
  };
  setTrack(converted.nextIsPlayback);
  markDirty();
  const noticeKey = wasBoth
    ? "labels.tracks_swapped"
    : converted.nextIsPlayback
      ? "labels.track_converted_to_playback"
      : "labels.track_converted_to_sung";
  $snackbar.show(tm(noticeKey));
}

/** Música só com playback abre na faixa dele; as demais, na cantada. */
function resetTrack() {
  setTrack(!song.value.audio_token && !!song.value.playback_token);
}

const trackToken = computed(() =>
  playbackTrack.value ? song.value.playback_token || "" : song.value.audio_token || ""
);
const trackName = computed(() =>
  playbackTrack.value ? song.value.playback_name || "" : song.value.audio_name || ""
);
const trackLabel = computed(() =>
  tm(playbackTrack.value ? "labels.track_playback" : "labels.track_sung")
);

/** Início do slide na faixa em edição; o playback segue o cantado enquanto não tem o seu. */
function slideTime(slide) {
  const own = playbackTrack.value ? slide?.tempo_seconds_pb : undefined;
  return Number(own ?? slide?.tempo_seconds) || 0;
}

function setSlideTime(slide, seconds) {
  if (playbackTrack.value) slide.tempo_seconds_pb = seconds;
  else slide.tempo_seconds = seconds;
}

const transparentBg = computed({
  get: () => activeSlide.value.fundo_letra === false,
  set: (v) => {
    activeSlide.value.fundo_letra = !v;
  },
});

const songTitle = computed(() => song.value.nome || tm("data.untitled"));

function askName(title, defaultValue) {
  return new Promise((resolve) => {
    $alert.prompt({ title, input_default: defaultValue }, (val) => resolve(val));
  });
}

async function renameSong() {
  const name = await askName(tm("labels.name"), song.value.nome || "");
  if (name && name !== song.value.nome) {
    song.value.nome = name;
    markDirty();
  }
}

const aspectRatioLabel = computed(() => {
  if (aspectRatio.value === "full") return tm("actions.fullscreen_view");
  if (aspectRatio.value === "4-3") return tm("actions.ratio_4_3");
  return tm("actions.ratio_16_9");
});

const POSITION_MAP = {
  1: { x: "left", y: "top" },
  2: { x: "center", y: "top" },
  3: { x: "right", y: "top" },
  4: { x: "left", y: "center" },
  5: { x: "center", y: "center" },
  6: { x: "right", y: "center" },
  7: { x: "left", y: "bottom" },
  8: { x: "center", y: "bottom" },
  9: { x: "right", y: "bottom" },
};

const resolvedImages = ref(new Map());

const activeImageUrl = computed(() => {
  const tok = activeSlide.value?.imagem;
  if (!tok) return "";
  if (/^(https?|data|blob|file):/.test(tok)) return tok;
  return resolvedImages.value.get(tok) || "";
});

const previewStyle = computed(() => {
  const s = activeSlide.value;
  const style = { background: s.cor_fundo };
  const url = resolvedImages.value.get(s.imagem);
  if (url) {
    const pos = POSITION_MAP[s.imagem_posicao] || POSITION_MAP[5];
    style.backgroundImage = `url(${url})`;
    style.backgroundPosition = `${pos.x} ${pos.y}`;
    style.backgroundSize = "cover";
    style.backgroundRepeat = "no-repeat";
  }
  return style;
});

function thumbStyle(slide) {
  const url = resolvedImages.value.get(slide.imagem);
  const style = { background: slide.cor_fundo };
  if (url) {
    style.backgroundImage = `linear-gradient(rgba(0,0,0,0.25), rgba(0,0,0,0.5)), url(${url})`;
    style.backgroundSize = "cover";
    style.backgroundPosition = "center";
  }
  return style;
}

async function ensureImageResolved(token) {
  if (!token || resolvedImages.value.has(token)) return;
  if (/^(https?|data|blob|file):/.test(token)) {
    resolvedImages.value.set(token, token);
    return;
  }
  const url = await AudioLibrary.resolveImage(token);
  if (url) resolvedImages.value.set(token, url);
}

// Composable de estilo compartilhado — garante mesma fonte/peso/sombra que a
// projeção real e o restante do app. Sobrescrevemos só o fontSize (queremos
// cqh em vez de vh, pois o preview é menor) e o alinhamento por slide.
const slideStyle = useSlideStyle();

const previewSlideForStyle = computed(() => {
  const s = activeSlide.value;
  return {
    lyric: s.letra,
    aux_lyric: s.letra_aux,
    color: s.cor_letra,
    color_aux: s.cor_letra_aux,
    font_size_pct: s.tamanho_letra,
    font_size_aux_pct: s.tamanho_letra_aux,
    cover: s.tipo === "CAPA",
  };
});

const globalFormatOverridesExternal = computed(
  () =>
    slideStyle.cfg.value.custom_text_format_active && slideStyle.cfg.value.affect_external_slides
);

// No editor a prévia sempre espelha cor, tamanho e caixa editados no slide atual,
// mesmo quando a formatação global das Opções está ativa para projeção externa.
const mainTextStyle = computed(() => {
  const s = activeSlide.value;
  const isCover = s.tipo === "CAPA";
  const base = isCover
    ? slideStyle.coverStyle(previewSlideForStyle.value)
    : slideStyle.lyricStyle(previewSlideForStyle.value);
  const sizeVar =
    Number(s.tamanho_letra) ||
    (isCover ? slideStyle.cfg.value.font_size_cover : slideStyle.cfg.value.font_size_lyric);
  const colorVar =
    s.cor_letra || (isCover ? slideStyle.cfg.value.color_cover : slideStyle.cfg.value.color_lyric);
  return {
    ...base,
    color: colorVar,
    fontSize: `${sizeVar}cqh`,
    textTransform: "none",
    textAlign: s.text_align || "center",
    background: s.fundo_letra ? "rgba(0,0,0,0.55)" : "transparent",
    padding: "0.4cqh 1cqh",
    borderRadius: "0.4cqh",
  };
});

const auxTextStyle = computed(() => {
  const s = activeSlide.value;
  const base = slideStyle.auxStyle(previewSlideForStyle.value);
  const sizeVar = Number(s.tamanho_letra_aux) || slideStyle.cfg.value.font_size_aux;
  const colorVar = s.cor_letra_aux || slideStyle.cfg.value.color_aux;
  return {
    ...base,
    color: colorVar,
    fontSize: `${sizeVar}cqh`,
    textTransform: "none",
    textAlign: s.text_align || "center",
    background: s.fundo_letra ? "rgba(0,0,0,0.55)" : "transparent",
    padding: "0.4cqh 1cqh",
    borderRadius: "0.4cqh",
  };
});

function markDirty() {
  dirty.value = true;
}

function truncate(text) {
  if (!text) return "";
  return text.length > 60 ? text.slice(0, 57) + "…" : text;
}

function formatTime(s) {
  return SljaConverter.secondsToHms(s || 0);
}

function formatClock(s) {
  return SljaConverter.secondsToHms(s || 0, { fractional: false });
}

function goSlide(idx) {
  if (!slides.value.length) return;
  const clamped = Math.max(0, Math.min(slides.value.length - 1, idx));
  current.value = clamped;
  if (!audioEl.value) return;
  // Paridade Delphi (carregaSlide em fmEditorSlides.pas:1136): primeiro slide
  // sempre dá seek para 0, mesmo que não tenha tempo gravado — "começo da
  // música" é implícito. Outros slides só fazem seek se têm tempo gravado.
  const ts = slideTime(slides.value[clamped]);
  if (clamped === 0) {
    audioEl.value.currentTime = 0;
    audioCurrentTime.value = 0;
  } else if (ts > 0) {
    audioEl.value.currentTime = ts;
    audioCurrentTime.value = ts;
  }
}

function selectSlide(idx) {
  goSlide(idx);
  if (mobileLayout.value) mobilePane.value = "preview";
}

function onReorder() {
  markDirty();
}

let _sessionTimer = null;
watch(
  song,
  (val) => {
    if (_sessionTimer) clearTimeout(_sessionTimer);
    _sessionTimer = setTimeout(() => {
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(val));
      } catch {
        /* noop — quota cheia ou conteúdo grande demais */
      }
    }, 300);
  },
  { deep: true }
);

watch(
  () => slides.value.map((s) => s.imagem).filter(Boolean),
  (tokens) => {
    for (const tok of tokens) ensureImageResolved(tok);
  },
  { immediate: true, deep: true }
);

async function rebuildAudioUrl() {
  const token = trackToken.value;
  // Trocar de faixa desmonta o <audio> sem evento de pausa.
  audioPlaying.value = false;
  audioCurrentTime.value = 0;
  audioDuration.value = 0;
  if (!token) {
    audioUrl.value = "";
    return;
  }
  const url = await AudioLibrary.resolveAudio(token);
  if (token !== trackToken.value) return;
  audioUrl.value = url || "";
}

watch(trackToken, rebuildAudioUrl, { immediate: true });

// Invariante: sempre ter pelo menos 1 slide para evitar escritas perdidas em
// activeSlide (que faria fallback a um objeto descartável).
watch(
  () => slides.value.length,
  (n) => {
    if (n === 0) {
      song.value.slides = [CustomSongs.newSlide({ tipo: "LETRA" })];
      current.value = 0;
    } else if (current.value > n - 1) {
      current.value = n - 1;
    }
  },
  { immediate: true }
);

let _lastSyncTime = -1;

function onAudioPlay() {
  audioPlaying.value = true;
  _lastSyncTime = audioEl.value?.currentTime ?? -1;
}

function onAudioTime() {
  if (!audioEl.value) return;
  audioCurrentTime.value = audioEl.value.currentTime;
  if (audioPlaying.value) syncSlideFromAudio();
}

// Auto-sync apenas em playback contínuo: avança o slide quando o tempo cruza
// um marker gravado. Saltos (seek, navegação manual) são ignorados — quem
// causa o salto já sabe em que slide quer ficar.
function syncSlideFromAudio() {
  const t = audioCurrentTime.value;
  const last = _lastSyncTime;
  _lastSyncTime = t;
  if (last < 0) return;
  if (Math.abs(t - last) > 1.5) return; // delta grande = seek, não sincroniza
  // Avanço linear: procura primeiro marker cruzado em (last, t].
  for (let i = 0; i < slides.value.length; i++) {
    const ts = slideTime(slides.value[i]);
    if (ts > 0 && ts > last && ts <= t && i !== current.value) {
      current.value = i;
      break;
    }
  }
}
function onAudioLoad() {
  if (!audioEl.value) return;
  audioDuration.value = audioEl.value.duration || 0;
}
function onSeek(seconds) {
  if (!audioEl.value) return;
  const v = Number(seconds);
  if (Number.isFinite(v)) {
    audioEl.value.currentTime = v;
    audioCurrentTime.value = v;
  }
}

const timelineProgress = computed(() => {
  if (!audioDuration.value) return 0;
  return Math.min(100, (audioCurrentTime.value / audioDuration.value) * 100);
});

const slidesWithTime = computed(() =>
  slides.value.map((s, index) => ({ index, time: slideTime(s) })).filter((s) => s.time > 0)
);

function onTimelineClick(ev) {
  if (!audioEl.value || !audioDuration.value) return;
  const rect = ev.currentTarget.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  onSeek(ratio * audioDuration.value);
}

function jumpToSlide(idx) {
  goSlide(idx);
}

function loadSongFromShare() {
  try {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (!saved) return;
    const data = JSON.parse(saved);
    if (data && Array.isArray(data.slides)) {
      song.value = data;
      current.value = 0;
      dirty.value = false;
      resetTrack();
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    /* noop */
  }
}

function onOpenSong(ev) {
  const data = ev?.detail;
  if (data && Array.isArray(data.slides)) {
    song.value = data;
    current.value = 0;
    dirty.value = false;
    resetTrack();
  }
}

function actAudioRemove() {
  if (playbackTrack.value) {
    song.value.playback_token = "";
    song.value.playback_name = "";
    // Sem a faixa, os tempos gravados para ela não têm a que se referir.
    for (const slide of slides.value) delete slide.tempo_seconds_pb;
  } else {
    song.value.audio_token = "";
    song.value.audio_name = "";
  }
  audioUrl.value = "";
  audioPlaying.value = false;
  markDirty();
}

const RIBBON_HANDLERS = {
  new: actNew,
  open: actOpen,
  save: actSave,
  save_as: actSaveAs,
  export: actExport,
  import_txt: actImportTxt,
  project: toggleProject,
  new_slide: actNewSlide,
  duplicate_slide: actDuplicateSlide,
  remove_slide: actRemoveSlide,
  split_slide: actSplitSlide,
  merge_next: actMergeNext,
  first: () => goSlide(0),
  prev: () => goSlide(current.value - 1),
  next: () => goSlide(current.value + 1),
  last: () => goSlide(slides.value.length - 1),
  audio_track: toggleTrack,
  audio_attach: actAttachAudio,
  audio_convert: actConvertTrack,
  audio_remove: actAudioRemove,
  play_pause: togglePlay,
  record_advance: recordAdvance,
  record_start: recordStart,
  record_retroactive: recordRetroactive,
  record_clear: recordClear,
  view_full: () => (aspectRatio.value = "full"),
  view_4_3: () => (aspectRatio.value = "4-3"),
  view_16_9: () => (aspectRatio.value = "16-9"),
};

useBroadcastListener(BROADCAST_TYPE.MODULE_RIBBON_ACTION, (payload) => {
  if (payload?.module !== "slide_editor") return;
  const handler = RIBBON_HANDLERS[payload.action];
  if (handler) handler();
});

onMounted(() => {
  // O estado da ribbon fica no UserData e sobrevive ao fechamento do app.
  if ($userdata.get(KEYS.MODULES.SLIDE_EDITOR.PLAYBACK_TRACK, false)) {
    $userdata.set(KEYS.MODULES.SLIDE_EDITOR.PLAYBACK_TRACK, false);
  }
  loadSongFromShare();
  window.addEventListener("lj:open-song", onOpenSong);
});

onBeforeUnmount(() => {
  window.removeEventListener("lj:open-song", onOpenSong);
  if (isProjecting.value || _projectionClaimPending) actStopProject();
  else {
    _projectionGeneration += 1;
    cancelProjectionBroadcasts();
  }
  AudioLibrary.clearSession();
});

function confirmDiscard() {
  if (!dirty.value) return true;
  return new Promise((resolve) => {
    $alert.yesno({ title: tm("data.discard_changes"), translate: false }, (resp) =>
      resolve(resp === "yes")
    );
  });
}

function onClose() {
  if (isProjecting.value || _projectionClaimPending) actStopProject();
  AudioLibrary.clearSession();
}

// ===== Ações =====

async function actNew() {
  if (dirty.value) {
    const ok = await confirmDiscard();
    if (!ok) return;
  }
  song.value = CustomSongs.newSong(tm("data.untitled"));
  current.value = 0;
  dirty.value = false;
  resetTrack();
  AudioLibrary.clearSession();
}

function actOpen() {
  fileSlja.value.click();
}

async function onLoadSlja(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    // Um arquivo `Música -PB.slja` (ou tag `faixa=playback`) abre direto no playback;
    // arquivos legados sem indicação perguntam ao operador antes de carregar.
    const opened = await readSongFile(file, tm("data.untitled"), {
      classifyLegacyTrack: sljaPrompts.value
        ? (item) => sljaPrompts.value.classifyLegacyTrack(item)
        : undefined,
    });
    if (opened.cancelled || !opened.song) return;
    song.value = opened.song;
    current.value = 0;
    dirty.value = false;
    resetTrack();
    if (opened.loose) $alert.message(tm("data.lja_without_media"));
  } catch (err) {
    $alert.message(tm("data.invalid_file") + "\n\n" + (err?.message || err));
  }
}

async function materializeMedia(s) {
  const out = { ...s };
  // Áudio: pkg:// é volátil (sessionAudio), só persiste se importado como lib://
  for (const [tokenKey, nameKey, fallback] of [
    ["audio_token", "audio_name", "audio.mp3"],
    ["playback_token", "playback_name", "playback.mp3"],
  ]) {
    const token = out[tokenKey];
    if (!token || !token.startsWith("pkg://audio/")) continue;
    const blob = await AudioLibrary.getAudioBlob(token);
    if (blob) {
      out[tokenKey] = await AudioLibrary.importAudio(
        blob,
        out[nameKey] || token.split("/").pop() || fallback
      );
    }
  }
  // Imagens por slide: mesma lógica
  const newSlides = [];
  for (const slide of out.slides || []) {
    if (slide.imagem && slide.imagem.startsWith("pkg://")) {
      const blob = await AudioLibrary.getImageBlob(slide.imagem);
      if (blob) {
        const name = slide.imagem.split("/").pop() || "image.png";
        const newToken = await AudioLibrary.importImage(blob, name);
        newSlides.push({ ...slide, imagem: newToken });
        continue;
      }
    }
    newSlides.push(slide);
  }
  out.slides = newSlides;
  return out;
}

async function actSave() {
  try {
    const materialized = await materializeMedia(song.value);
    const saved = await CustomSongs.saveSong(materialized);
    song.value = saved;
    dirty.value = false;
    $alert.info({
      title: tm("actions.save"),
      text: songTitle.value,
      translate: false,
    });
  } catch (err) {
    $alert.error({
      title: tm("data.save_error"),
      text: String(err?.message || err),
      translate: false,
    });
  }
}

async function actSaveAs() {
  const name = await askName(tm("actions.save_as"), song.value.nome || tm("data.untitled"));
  if (!name) return;
  try {
    const materialized = await materializeMedia(song.value);
    // Salvar como cria um NOVO registro na biblioteca (não sobrescreve a origem).
    const saved = await CustomSongs.saveSong({
      ...materialized,
      id: crypto.randomUUID(),
      nome: name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    song.value = saved;
    dirty.value = false;
    $alert.info({
      title: tm("actions.save_as"),
      text: name,
      translate: false,
    });
  } catch (err) {
    $alert.error({
      title: tm("data.save_error"),
      text: String(err?.message || err),
      translate: false,
    });
  }
}

// Exporta a apresentação atual como .slja (único com as duas faixas ou par clássico).
async function actExport() {
  try {
    let mode = "classic";
    if (hasSung(song.value) && hasPlayback(song.value) && sljaPrompts.value) {
      const picked = await sljaPrompts.value.chooseExportMode();
      if (!picked) return;
      mode = picked;
    }
    await downloadSongPackages(song.value, songTitle.value, { mode });
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    const key =
      code === "no_playback"
        ? "data.export_no_playback"
        : code === "no_audio"
          ? "data.export_no_audio"
          : "data.invalid_file";
    $alert.message(tm(key) + (key === "data.invalid_file" ? "\n\n" + (err?.message || err) : ""));
  }
}

function actImportTxt() {
  fileTxt.value.click();
}

async function readTxtWithEncoding(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

async function onImportTxt(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  let text;
  try {
    text = await readTxtWithEncoding(file);
  } catch (error) {
    if (!reportLocalFileFailure(error, [file.name])) throw error;
    return;
  }

  const idx = current.value;
  const newSlide = CustomSongs.newSlide({
    ...slides.value[idx],
    letra: text,
    id: crypto.randomUUID(),
    tempo_seconds: 0,
    tempo_seconds_pb: undefined,
  });
  slides.value.splice(idx + 1, 0, newSlide);
  current.value = idx + 1;
  splitSlideAt(current.value);
  markDirty();
}

async function toProjectionPayload(s, title = song.value.nome) {
  if (!s) return null;
  let urlImage = null;
  if (s.imagem) {
    urlImage =
      resolvedImages.value.get(s.imagem) || (await AudioLibrary.resolveImage(s.imagem)) || null;
  }
  return {
    lyric: plainSlideText(s.letra),
    aux_lyric: plainSlideText(s.letra_aux),
    url_image: urlImage,
    image_position: typeof s.imagem_posicao === "number" ? s.imagem_posicao - 1 : 4,
    cover: s.tipo === "CAPA",
    tipo: s.tipo,
    color: s.cor_letra,
    color_aux: s.cor_letra_aux,
    font_size_pct: s.tamanho_letra,
    font_size_aux_pct: s.tamanho_letra_aux,
    name: plainSlideText(title),
  };
}

let _projectionGeneration = 0;
let _projectionBroadcastId = 0;
let _projTimer = null;
let _projectionClaimPending = false;

function cancelProjectionBroadcasts() {
  _projectionBroadcastId += 1;
  if (_projTimer) clearTimeout(_projTimer);
  _projTimer = null;
}

async function broadcastCurrentSlide() {
  if (!isProjecting.value) return;
  const generation = _projectionGeneration;
  const broadcastId = ++_projectionBroadcastId;
  const slideIndex = current.value;
  const totalSlides = slides.value.length;
  const title = song.value.nome;
  const active = activeSlide.value;
  const next = slides.value[slideIndex + 1];
  const slidePayload = await toProjectionPayload(active, title);
  if (
    !isProjecting.value ||
    generation !== _projectionGeneration ||
    broadcastId !== _projectionBroadcastId
  )
    return;
  const nextPayload = await toProjectionPayload(next, title);
  if (
    !isProjecting.value ||
    generation !== _projectionGeneration ||
    broadcastId !== _projectionBroadcastId
  )
    return;
  $broadcast.send(BROADCAST_TYPE.SLIDE_CHANGE, {
    slide_index: slideIndex,
    slide: slidePayload,
    next_slide: nextPayload,
    title,
    progress: 0,
    total_slides: totalSlides,
  });
}

// Flag de "estamos projetando" para esta sessão do editor. Enquanto verdadeiro,
// trocas de slide refletem imediatamente nas janelas de projeção abertas.
// Espelhada em UserData (PROJECTING) para o ícone dinâmico da ribbon.
const isProjecting = ref(false);

async function actProject() {
  // stopForSlideEditor() clears the old player synchronously and only waits for
  // an already-opening file/video window before closing it. Utility downloads continue.
  const released = Media.stopForSlideEditor();
  const generation = ++_projectionGeneration;
  _projectionClaimPending = true;
  $userdata.set(KEYS.MODULES.SLIDE_EDITOR.PROJECTING, true);
  try {
    await released;
  } catch (err) {
    console.warn("[slide_editor] liberação da projeção anterior falhou:", err);
  }
  if (generation !== _projectionGeneration) return;
  try {
    await Media.openProjectionStage();
  } catch (err) {
    console.warn("[slide_editor] openProjectionWindows falhou:", err);
  }
  if (generation !== _projectionGeneration) return;
  _projectionClaimPending = false;
  isProjecting.value = true;
  await broadcastCurrentSlide();
}

function actStopProject() {
  _projectionGeneration += 1;
  _projectionClaimPending = false;
  cancelProjectionBroadcasts();
  isProjecting.value = false;
  $userdata.set(KEYS.MODULES.SLIDE_EDITOR.PROJECTING, false);
  // Limpa a tela e encerra as janelas de projeção de música.
  $broadcast.send(BROADCAST_TYPE.MEDIA_CLOSE);
  Media.closeProjectionStage().catch((e) => {
    console.warn("[slide_editor] closeProjectionWindows falhou:", e);
  });
}

function toggleProject() {
  if (isProjecting.value) actStopProject();
  else void actProject();
}

// Re-emite quando a janela /projection (ou /projection/return) monta e pede
// estado. Sem isso, ela mostra tela em branco até a próxima troca de slide.
useBroadcastListener(BROADCAST_TYPE.REQUEST_SLIDE_STATE, () => {
  if (!isProjecting.value) return;
  broadcastCurrentSlide();
});

// Se algo externo encerrar a projeção (ESC global, Media.close), reseta o
// estado local e o flag da ribbon para o ícone voltar ao inicial.
useBroadcastListener(BROADCAST_TYPE.MEDIA_CLOSE, () => {
  const hadClaim = _projectionClaimPending || isProjecting.value;
  _projectionGeneration += 1;
  _projectionClaimPending = false;
  cancelProjectionBroadcasts();
  if (!hadClaim) return;
  isProjecting.value = false;
  $userdata.set(KEYS.MODULES.SLIDE_EDITOR.PROJECTING, false);
});

// A new music session takes the stage. Cancel pending image conversion before
// an old editor slide can arrive after its canonical snapshot.
useBroadcastListener(BROADCAST_TYPE.MUSIC_PRESENTATION_SNAPSHOT, (payload) => {
  const packet = readMusicPresentationPacket(payload);
  if (!packet?.snapshot.active || (!_projectionClaimPending && !isProjecting.value)) return;
  _projectionGeneration += 1;
  _projectionClaimPending = false;
  cancelProjectionBroadcasts();
  isProjecting.value = false;
  $userdata.set(KEYS.MODULES.SLIDE_EDITOR.PROJECTING, false);
});

// Reflete trocas e edições do slide ativo na janela de projeção ao vivo,
// com debounce para evitar flood durante digitação.
function scheduleProjectionBroadcast() {
  if (!isProjecting.value) return;
  cancelProjectionBroadcasts();
  _projTimer = setTimeout(() => {
    _projTimer = null;
    void broadcastCurrentSlide();
  }, 120);
}
watch(current, scheduleProjectionBroadcast);
watch(() => activeSlide.value, scheduleProjectionBroadcast, { deep: true });

function actNewSlide() {
  const cur = slides.value[current.value];
  const tipo = slides.value.length === 0 ? "CAPA" : "LETRA";
  const ns = CustomSongs.newSlide({
    tipo,
    cor_fundo: cur?.cor_fundo,
    cor_letra: cur?.cor_letra,
    cor_letra_aux: cur?.cor_letra_aux,
    tamanho_letra: cur?.tamanho_letra,
    tamanho_letra_aux: cur?.tamanho_letra_aux,
    fundo_letra: cur?.fundo_letra ?? true,
    imagem: cur?.imagem,
    imagem_posicao: cur?.imagem_posicao,
  });
  slides.value.splice(current.value + 1, 0, ns);
  current.value = Math.min(current.value + 1, slides.value.length - 1);
  markDirty();
}

function actDuplicateSlide() {
  const s = slides.value[current.value];
  if (!s) return;
  slides.value.splice(current.value + 1, 0, { ...s, id: crypto.randomUUID() });
  current.value += 1;
  markDirty();
}

function actRemoveSlide() {
  if (slides.value.length <= 1) {
    // Mantém invariante de pelo menos 1 slide: reseta o único restante.
    slides.value.splice(0, 1, CustomSongs.newSlide({ tipo: "LETRA" }));
    current.value = 0;
  } else {
    slides.value.splice(current.value, 1);
    current.value = Math.max(0, current.value - 1);
  }
  markDirty();
}

function splitSlideAt(idx) {
  const s = slides.value[idx];
  if (!s) return;
  const parts = (s.letra || "").split(/\r?\n/);
  if (parts.length <= 1) return;
  const fragments = parts.map((line, i) => {
    const letra = line.replace(/\|/g, "\n");
    if (i === 0) return { ...s, letra };
    return {
      ...s,
      id: crypto.randomUUID(),
      letra,
      tempo_seconds: 0,
      tempo_seconds_pb: undefined,
    };
  });
  slides.value.splice(idx, 1, ...fragments);
}

function actSplitSlide() {
  splitSlideAt(current.value);
  markDirty();
}

function actMergeNext() {
  const i = current.value;
  if (i >= slides.value.length - 1) return;
  const cur = slides.value[i];
  const next = slides.value[i + 1];
  cur.letra = `${cur.letra || ""}\n${next.letra || ""}`.trim();
  slides.value.splice(i + 1, 1);
  markDirty();
}

function actAttachAudio() {
  fileAudio.value.click();
}

async function onPickAudio(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const token = await AudioLibrary.importAudio(file, file.name);
  if (playbackTrack.value) {
    song.value.playback_token = token;
    song.value.playback_name = file.name;
  } else {
    song.value.audio_token = token;
    song.value.audio_name = file.name;
  }
  markDirty();
}

function requireAudio() {
  if (!audioEl.value) {
    $alert.info({
      title: tm("data.no_audio"),
      text: "Anexe um arquivo de áudio para usar este recurso.",
      translate: false,
    });
    return false;
  }
  return true;
}

function togglePlay() {
  if (!requireAudio()) return;
  if (!audioEl.value.paused) {
    audioEl.value.pause();
    return;
  }
  // Seek para o tempo do slide atual antes de iniciar (paridade Delphi:1136).
  // Slide sem tempo gravado: toca de onde estiver — não bloqueia, pois o
  // operador pode estar avaliando ou querendo gravar a partir daqui.
  const start = slideTime(activeSlide.value);
  if (start > 0) audioEl.value.currentTime = start;
  audioEl.value.play();
}

function roundSeconds(s) {
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 1000) / 1000;
}

function recordAdvance() {
  if (!requireAudio() || !slides.value.length) return;
  // Paridade Delphi (acaoSlide 'prox_grava' em fmEditorSlides.pas:629):
  // avança PRIMEIRO, depois grava o tempo atual no slide novo. A premissa é
  // "este tempo é o início do próximo slide". Gravar no slide atual e depois
  // avançar fazia o syncSlideFromAudio puxar o operador de volta.
  if (current.value >= slides.value.length - 1) return;
  const seconds = roundSeconds(audioEl.value.currentTime);
  current.value += 1;
  setSlideTime(activeSlide.value, seconds);
  markDirty();
}

function recordStart() {
  if (!requireAudio() || !slides.value.length) return;
  setSlideTime(activeSlide.value, roundSeconds(audioEl.value.currentTime));
  markDirty();
}

// "Retroativo" — paridade Delphi (btGravaRClick em fmEditorSlides.pas:634):
// se é o primeiro slide, faz seek para 0; senão pega o tempo já gravado no
// slide atual, recua um pouco, faz seek e regrava. Permite ajustar o início
// do slide quando percebeu-se que estava atrasado.
const RETROACTIVE_OFFSET_S = 1;
function recordRetroactive() {
  if (!requireAudio() || !slides.value.length) return;
  if (current.value === 0) {
    audioEl.value.currentTime = 0;
    audioCurrentTime.value = 0;
    return;
  }
  const cur = slideTime(activeSlide.value) || roundSeconds(audioEl.value.currentTime);
  const newTime = roundSeconds(Math.max(0, cur - RETROACTIVE_OFFSET_S));
  audioEl.value.currentTime = newTime;
  audioCurrentTime.value = newTime;
  setSlideTime(activeSlide.value, newTime);
  markDirty();
}

function recordClear() {
  // No playback, limpar devolve os slides aos tempos do cantado.
  for (const s of slides.value) {
    if (playbackTrack.value) delete s.tempo_seconds_pb;
    else s.tempo_seconds = 0;
  }
  markDirty();
}

function actSetImage() {
  if (!fileImage.value) return;
  fileImage.value.click();
}

async function onPickImage(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    // HEIC/HEIF não decodifica no Chromium — converte para JPEG antes.
    const { blob, name } = await ensureRenderableImage(file.name, file);
    const token = await AudioLibrary.importImage(blob, name);
    activeSlide.value.imagem = token;
    await ensureImageResolved(token);
    markDirty();
  } catch (err) {
    $alert.error({
      title: "Erro ao adicionar imagem",
      text: String(err?.message || err),
      translate: false,
    });
  }
}

function actRemoveImage() {
  if (!slides.value.length) return;
  activeSlide.value.imagem = "";
  markDirty();
}

function copyVisualFields(src, dst, mode) {
  if (mode === "bg") {
    dst.cor_fundo = src.cor_fundo;
    dst.imagem = src.imagem;
    dst.imagem_posicao = src.imagem_posicao;
  } else if (mode === "text") {
    dst.tamanho_letra = src.tamanho_letra;
    dst.tamanho_letra_aux = src.tamanho_letra_aux;
    dst.cor_letra = src.cor_letra;
    dst.cor_letra_aux = src.cor_letra_aux;
    dst.fundo_letra = src.fundo_letra;
    dst.text_align = src.text_align;
  }
}

function applyReplicate(scope, mode) {
  const src = activeSlide.value;
  if (scope === "next") {
    const tgt = slides.value[current.value + 1];
    if (tgt) copyVisualFields(src, tgt, mode);
  } else if (scope === "after") {
    for (let i = current.value + 1; i < slides.value.length; i++) {
      copyVisualFields(src, slides.value[i], mode);
    }
  } else if (scope === "all") {
    for (let i = 0; i < slides.value.length; i++) {
      if (i !== current.value) copyVisualFields(src, slides.value[i], mode);
    }
  }
  markDirty();
}

function replicateBg(scope) {
  applyReplicate(scope, "bg");
}

function replicateText(scope) {
  applyReplicate(scope, "text");
}
</script>

<style scoped>
/* ============ Header inline (status compacto + rename) ============ */
.se-statusbar-inline {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 8px;
  font-size: 11px;
  font-family: monospace;
  flex-shrink: 0;
}
.se-rename-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--lj-radius-sm);
  cursor: pointer;
  color: inherit;
  opacity: 0.55;
  transition:
    background 0.12s,
    opacity 0.12s;
}
.se-rename-btn:hover {
  background: color-mix(in srgb, var(--lj-ui-accent) 10%, transparent);
  opacity: 1;
}
.se-dirty-dot {
  color: var(--lj-warning);
  font-size: 14px;
  flex-shrink: 0;
}
.se-status-cell {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  opacity: 0.78;
}
.se-status-cell strong {
  color: var(--lj-ui-accent);
}
.se-audio-time {
  margin-left: 4px;
  opacity: 0.7;
}

/* ============ Workspace ============ */
.se-workspace {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr) 280px;
  height: 100%;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  background: var(--lj-surface-bg, #fafafa);
}

/* Slide list */
.se-slide-list {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--lj-surface-divider);
  background: var(--lj-surface-bg-soft);
  min-height: 0;
}
.se-slide-list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  opacity: 0.5;
  font-weight: 600;
  border-bottom: 1px solid var(--lj-surface-divider);
  flex-shrink: 0;
}
.se-slide-list-count {
  background: color-mix(in srgb, var(--lj-ui-accent) 12%, transparent);
  color: var(--lj-ui-accent);
  padding: 1px 6px;
  border-radius: var(--lj-radius-pill);
  font-size: 10px;
}
.se-slide-list-body {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
}
.se-thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: var(--lj-radius-md);
  cursor: pointer;
  touch-action: pan-y;
  margin-bottom: 6px;
  overflow: hidden;
  background-size: cover;
  background-position: center;
  border: 2px solid transparent;
  transition:
    border-color var(--lj-transition-normal),
    transform 0.1s;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
}
.se-thumb:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}
.se-thumb.is-active {
  border-color: var(--lj-ui-accent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--lj-ui-accent) 40%, transparent);
}
.se-thumb-num {
  position: absolute;
  top: 4px;
  left: 6px;
  font-size: 10px;
  font-weight: 700;
  color: white;
  background: rgba(0, 0, 0, 0.55);
  padding: 1px 5px;
  border-radius: var(--lj-radius-lg);
  font-family: monospace;
}
.se-thumb-time {
  position: absolute;
  bottom: 4px;
  right: 6px;
  font-size: 9px;
  color: var(--lj-success);
  background: rgba(0, 0, 0, 0.55);
  padding: 1px 5px;
  border-radius: var(--lj-radius-lg);
  font-family: monospace;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.se-thumb-text {
  font-size: 9px;
  text-align: center;
  overflow: hidden;
  max-height: 100%;
  white-space: pre-line;
  line-height: 1.1;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.7);
}
.se-slide-list-add {
  width: 100%;
  padding: 8px;
  background: transparent;
  border: 1px dashed var(--lj-surface-border);
  border-radius: var(--lj-radius-md);
  color: var(--lj-ui-accent);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  margin-top: 4px;
  transition:
    background var(--lj-transition-normal),
    border-color var(--lj-transition-normal);
}
.se-slide-list-add:hover {
  background: color-mix(in srgb, var(--lj-ui-accent) 6%, transparent);
  border-color: color-mix(in srgb, var(--lj-ui-accent) 50%, transparent);
}

/* Preview stage */
.se-preview-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #1a1a1f 0%, #2c2c34 100%);
  padding: 24px;
  min-width: 0;
  overflow: hidden;
}
.se-preview-frame {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 100%;
  max-height: 100%;
}
.se-preview-frame.is-full {
  width: 100%;
  height: 100%;
}
.se-preview-frame.is-16-9 {
  aspect-ratio: 16 / 9;
  width: min(100%, calc(100% * 16 / 9));
  max-height: 100%;
}
.se-preview-frame.is-4-3 {
  aspect-ratio: 4 / 3;
  width: min(100%, calc(100% * 4 / 3));
  max-height: 100%;
}
.se-preview {
  width: 100%;
  height: 100%;
  position: relative;
  container-type: size;
  background-size: cover;
  background-position: center;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: var(--lj-radius-sm);
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.06),
    0 12px 40px rgba(0, 0, 0, 0.5),
    0 4px 8px rgba(0, 0, 0, 0.3);
}
.se-preview-inner {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 1.5cqh;
  padding: 4cqh;
}
.se-preview-text {
  /* font-family/font-weight/textShadow/letterSpacing/color/textAlign vêm
     inline via useSlideStyle (paridade com a projeção real). */
  width: 100%;
  white-space: pre-line;
}
.se-preview-text--aux {
  opacity: 0.92;
}

/* ============ Painel direito ============ */
.se-editor-side {
  display: flex;
  flex-direction: column;
  padding: 6px 8px 12px;
  border-left: 1px solid var(--lj-surface-divider);
  background: var(--lj-surface-bg, #fff);
  overflow-y: auto;
  overflow-x: hidden;
  min-height: 0;
  min-width: 0;
  gap: 2px;
  box-sizing: border-box;
}
.se-editor-side * {
  box-sizing: border-box;
  min-width: 0;
}

/* Accordion-style panel (uses <details>) */
.se-panel {
  border-top: 1px solid var(--lj-surface-divider);
}
.se-panel:first-child {
  border-top: none;
}
.se-panel-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 4px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  font-weight: 600;
  color: var(--lj-text-muted);
  cursor: pointer;
  user-select: none;
  list-style: none;
}
.se-panel-head::-webkit-details-marker {
  display: none;
}
.se-panel-head > span {
  flex: 1;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
.se-panel-chev {
  transition: transform var(--lj-transition-normal);
  opacity: 0.55;
}
.se-panel[open] .se-panel-chev {
  transform: rotate(180deg);
}
.se-panel-head:hover {
  color: var(--lj-ui-accent);
}
.se-panel-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px 4px 10px;
}
.se-panel-audio-name {
  font-family: monospace;
  font-size: 10px;
  letter-spacing: 0;
  text-transform: none;
  opacity: 0.85;
}

/* Textarea */
.se-textarea {
  width: 100%;
  resize: vertical;
  padding: 6px 8px;
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-sm);
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  line-height: 1.45;
  outline: none;
  transition: border-color var(--lj-transition-fast);
}
.se-textarea:focus {
  border-color: var(--lj-ui-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--lj-ui-accent) 10%, transparent);
}
.se-textarea--aux {
  font-style: italic;
  opacity: 0.88;
}

/* Form fields */
.se-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.se-field-label {
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--lj-text-subtle);
  font-weight: 500;
  flex-shrink: 0;
}

/* Linha horizontal: label à esquerda + controles à direita */
.se-row-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.se-row-inline > .se-field-label {
  min-width: 88px;
  max-width: 88px;
}

.se-num-input {
  width: 64px;
  flex-shrink: 0;
}
.se-suffix {
  font-size: 10px;
  opacity: 0.5;
}
.se-checkbox-row {
  display: flex;
  align-items: center;
  min-height: 22px;
  padding-left: 2px;
}

/* Segmented control (alinhamento) */
.se-seg {
  display: inline-flex;
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-xs);
  overflow: hidden;
}
.se-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 22px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: 0.55;
  transition:
    background 0.12s,
    opacity 0.12s,
    color 0.12s;
}
.se-seg-btn + .se-seg-btn {
  border-left: 1px solid var(--lj-surface-border);
}
.se-seg-btn:hover {
  background: color-mix(in srgb, var(--lj-ui-accent) 6%, transparent);
  opacity: 1;
}
.se-seg-btn.is-active {
  background: color-mix(in srgb, var(--lj-ui-accent) 18%, transparent);
  color: var(--lj-ui-accent);
  opacity: 1;
}

/* Botões de ação (Imagem, Replicar) */
.se-actions-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.se-act-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 11px;
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-sm);
  background: transparent;
  color: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background 0.12s,
    border-color 0.12s,
    color 0.12s;
}
.se-act-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--lj-ui-accent) 6%, transparent);
  border-color: color-mix(in srgb, var(--lj-ui-accent) 40%, transparent);
  color: var(--lj-ui-accent);
}
.se-act-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.se-act-btn--small {
  padding: 3px 6px;
  font-size: 10px;
  flex: 1 0 auto;
  justify-content: center;
}

/* Imagem de Fundo */
.se-img-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 80px;
  padding: 14px;
  border: 1px dashed var(--lj-surface-border-strong);
  border-radius: var(--lj-radius-md);
  background: var(--lj-surface-bg-soft);
  color: var(--lj-text-subtle);
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  transition:
    background 0.12s,
    border-color 0.12s,
    color 0.12s;
}
.se-img-empty:hover {
  background: color-mix(in srgb, var(--lj-ui-accent) 6%, transparent);
  border-color: color-mix(in srgb, var(--lj-ui-accent) 50%, transparent);
  color: var(--lj-ui-accent);
}
.se-img-preview-row {
  display: flex;
  gap: 8px;
  align-items: stretch;
}
.se-img-thumb {
  width: 80px;
  aspect-ratio: 16 / 9;
  border-radius: var(--lj-radius-sm);
  background-size: cover;
  background-position: center;
  background-color: var(--lj-surface-bg-soft);
  border: 1px solid var(--lj-surface-border);
  flex-shrink: 0;
}
.se-img-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}
.se-img-actions .se-act-btn {
  justify-content: flex-start;
  width: 100%;
}

/* Select nativo */
.se-select {
  flex: 1;
  height: 22px;
  padding: 0 6px;
  font-size: 11px;
  font-family: inherit;
  border: 1px solid var(--lj-surface-border);
  border-radius: var(--lj-radius-xs);
  background: transparent;
  color: inherit;
  outline: none;
  cursor: pointer;
}
.se-select:focus {
  border-color: var(--lj-ui-accent);
}

/* ============ Coluna central (preview + player) ============ */
.se-center {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.se-center .se-preview-stage {
  flex: 1;
}

/* Player persistente abaixo do preview */
.se-player {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  background: rgba(0, 0, 0, 0.85);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  color: #fff;
  flex-shrink: 0;
}
.se-player-play {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background 0.12s,
    transform 0.08s;
}
.se-player-play:hover {
  background: rgba(255, 255, 255, 0.22);
}
.se-player-play:active {
  transform: scale(0.95);
}
.se-player-play.is-playing {
  background: var(--lj-success);
  color: #fff;
}
.se-player-time {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: monospace;
  font-size: 11px;
  line-height: 1.15;
  min-width: 56px;
  flex-shrink: 0;
}
.se-player-time-current {
  color: #fff;
  font-weight: 600;
}
.se-player-time-total {
  opacity: 0.55;
  font-size: 9px;
}

/* Timeline com markers de slides gravados */
.se-timeline {
  flex: 1;
  position: relative;
  height: 8px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: var(--lj-radius-sm);
  cursor: pointer;
  min-width: 0;
}
.se-timeline-fill {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  background: color-mix(in srgb, var(--lj-success) 55%, transparent);
  border-radius: var(--lj-radius-sm);
  transition: width 0.08s linear;
  pointer-events: none;
}
.se-timeline-marker {
  position: absolute;
  top: -1px;
  width: 2px;
  height: 10px;
  background: rgba(255, 255, 255, 0.45);
  transform: translateX(-50%);
  transition:
    background 0.12s,
    transform 0.12s;
}
.se-timeline-marker:hover {
  background: #fff;
  transform: translateX(-50%) scaleY(1.4);
}
.se-timeline-marker.is-current {
  background: var(--lj-ui-accent);
  width: 3px;
  height: 14px;
  top: -3px;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--lj-ui-accent) 25%, transparent);
}
.se-timeline-thumb {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.4);
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.se-player-slide-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: var(--lj-radius-pill);
  background: rgba(255, 255, 255, 0.1);
  font-size: 10px;
  font-family: monospace;
  white-space: nowrap;
  opacity: 0.85;
  flex-shrink: 0;
}

@media (max-width: 1000px) {
  .se-statusbar-inline--mobile {
    flex-wrap: wrap;
    min-width: 0;
    gap: var(--lj-space-2);
    padding: 0;
  }

  .se-statusbar-inline--mobile .se-rename-btn {
    width: 40px;
    height: 40px;
    opacity: 1;
  }

  .se-statusbar-inline--mobile .se-status-cell {
    white-space: nowrap;
  }

  .se-mobile-nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--lj-space-2);
    flex-shrink: 0;
    padding: var(--lj-space-2) var(--lj-space-3);
    border-bottom: 1px solid var(--lj-surface-border);
  }

  .se-mobile-nav button {
    min-width: 0;
    min-height: 44px;
    padding-inline: var(--lj-space-1);
    border: 1px solid var(--lj-surface-border);
    border-radius: var(--lj-radius-sm);
    background: var(--lj-surface-bg-soft);
    color: var(--lj-text);
    font: inherit;
    font-size: var(--lj-text-sm);
    cursor: pointer;
  }

  .se-mobile-nav button.is-active {
    border-color: var(--lj-ui-accent);
    background: var(--lj-ui-accent-soft);
    color: var(--lj-ui-accent-text);
    font-weight: var(--lj-weight-semibold);
  }

  .se-workspace--mobile {
    display: flex;
    flex: 1;
    height: auto;
    min-height: 0;
  }

  .se-workspace--mobile .se-slide-list,
  .se-workspace--mobile .se-center,
  .se-workspace--mobile .se-editor-side {
    flex: 1;
    width: 100%;
    min-width: 0;
    min-height: 0;
    border: 0;
  }

  .se-workspace--mobile .se-slide-list-body {
    padding: var(--lj-space-3);
  }

  .se-workspace--mobile .se-slide-list-body > :first-child {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--lj-space-2);
  }

  .se-workspace--mobile .se-thumb {
    min-width: 0;
    margin: 0;
  }

  .se-workspace--mobile .se-thumb:focus-visible {
    outline: 2px solid var(--lj-ui-accent);
    outline-offset: 2px;
  }

  .se-workspace--mobile .se-slide-list-add {
    min-height: 44px;
  }

  /* Redondo: crescer só a altura deixava o botão oval. */
  .se-workspace--mobile .se-player-play {
    width: 44px;
    height: 44px;
  }

  .se-workspace--mobile .se-preview-stage {
    padding: var(--lj-space-3);
  }

  .se-workspace--mobile .se-editor-side {
    padding: var(--lj-space-3);
  }

  .se-workspace--mobile .se-panel-head,
  .se-workspace--mobile .se-checkbox-row {
    min-height: 44px;
    font-size: var(--lj-text-sm);
  }

  .se-workspace--mobile .se-textarea,
  .se-workspace--mobile .se-select,
  .se-workspace--mobile .se-num-input {
    font-size: 16px;
  }

  .se-workspace--mobile .se-select,
  .se-workspace--mobile .se-num-input,
  .se-workspace--mobile .se-color-input,
  .se-workspace--mobile .se-seg-btn,
  .se-workspace--mobile .se-act-btn {
    min-height: 44px;
  }

  .se-workspace--mobile .se-num-input {
    width: 60px;
  }

  .se-workspace--mobile .se-color-input {
    width: 44px;
  }

  .se-workspace--mobile .se-seg-btn {
    width: 44px;
  }

  .se-workspace--mobile .se-row-inline > .se-field-label {
    min-width: 72px;
    max-width: 72px;
  }

  .se-workspace--mobile .se-field-label {
    font-size: var(--lj-text-xs);
  }

  .se-workspace--mobile .se-act-btn {
    flex: 1;
    justify-content: center;
    font-size: var(--lj-text-sm);
  }
}
</style>
