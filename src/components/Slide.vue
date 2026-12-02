<template>
  <div
    class="lj-slide"
    :class="[`lj-slide--align-${cfg.text_align}`, { 'lj-slide--ready': ready }]"
    :style="rootStyle"
  >
    <!-- Fundo (cor + imagem). Só pinta se houver imagem ou cor diferente do
         padrão; senão fica transparente sobre o root. -->
    <ModuleBackgroundMedia
      v-if="backgroundVideo"
      :src="cfg.background_image"
      :video="true"
      class="lj-slide__bg"
      :style="backgroundVideoStyle"
    />
    <div
      v-else-if="bgStyle.backgroundImage || cfg.background_color || cfg.custom_background_active"
      :key="bgKey"
      class="lj-slide__bg"
      :style="bgStyle"
    />

    <div v-if="backgroundBlurStyle" class="lj-slide__bg-blur" :style="backgroundBlurStyle" />

    <!-- Texto principal (capa OU letra).
         Na CAPA, mostra o nome da música em destaque (grande, cor da capa).
         O toggle `show_title_first_slide` controla se a capa exibe o título —
         desligado, a capa fica só com o fundo. Sem tira redundante no topo. -->
    <div class="lj-slide__content">
      <div
        v-if="showCenteredText"
        data-testid="slide-content"
        class="lj-slide__text"
        :class="[
          isCover ? 'lj-slide__text--cover' : 'lj-slide__text--lyric',
          { 'lj-slide__text--repeat': isRepeat },
        ]"
        :style="mainTextStyle"
        v-html="mainText"
      />
    </div>

    <!-- Texto auxiliar (lblLetra_aux Delphi) -->
    <div v-if="auxText" class="lj-slide__content lj-slide__content--aux">
      <div class="lj-slide__text lj-slide__text--aux" :style="auxTextStyle" v-html="auxText" />
    </div>

    <!-- Linha de progresso com opções independentes para projeção e retorno -->
    <div
      v-if="
        showProgress &&
        (progressTarget === 'return' ? cfg.show_progress_bar : cfg.show_projection_progress_bar)
      "
      v-playback-progress="progressClock ?? progress"
      class="lj-slide__progress"
      :style="{ background: cfg.progress_color }"
    />
  </div>
</template>

<script setup>
import { slideMainText } from "@/helpers/SlideText";
/**
 * Slide.vue — Renderizador canônico de slides do LouvorJA.
 *
 * Usado por:
 *   - Projection.vue          (janela de projeção fullscreen)
 *   - ProjectionReturn.vue    (stage display) — futuramente
 *   - modules/media/Index.vue (preview dentro da janela do media)
 *   - modules/media/Popup.vue (popup auxiliar)
 *
 * API uniforme: aceita `slide` (objeto com lyric/aux_lyric/url_image/cover/
 * image_position) e `title` (string da música, para o título do topo da capa).
 *
 * Tamanho dos textos: usa `cqh` (% da altura DESTE container) — automaticamente
 * ajusta tanto pra fullscreen (Projection) quanto pra preview menor (Slide
 * dentro do v-dialog do media). Sem multiplicadores arbitrários: o cfg.font_size_*
 * é a proporção direta, sem limites em pixels que travem telões de alta
 * resolução ou aumentem artificialmente o texto nas prévias pequenas.
 *
 * Fundo, cores, fontes, alinhamento, blur/borda da caixa de texto e refrão com
 * cor própria — tudo lido de useSlideStyle (única fonte de verdade).
 */
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import Strings from "@/helpers/Strings";
import Path from "@/helpers/Path";
import ModuleBackgroundMedia from "@/components/ModuleBackgroundMedia.vue";
import { useSlideStyle } from "@/composables/useSlideStyle";
import { vPlaybackProgress } from "@/directives/playbackProgress";

/** Resolve url_image: passa caminho relativo pra Path.file; absoluto retorna como-está. */
function _resolveImage(url) {
  if (!url) return null;
  if (typeof url !== "string") return null;
  // URL externa: no Electron o Path preserva a origem e habilita o cache local.
  if (/^https?:\/\//i.test(url)) {
    try {
      return Path.file(url);
    } catch {
      return url;
    }
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(url)) return url;
  try {
    return Path.file(url);
  } catch {
    return url;
  }
}

const props = defineProps({
  /** Objeto do slide (lyric, aux_lyric, url_image, image_position, cover, color, font, font_size_pct, ...) */
  slide: { type: Object, default: null },
  /** Título da música (exibido no topo da capa quando show_title_first_slide=true) */
  title: { type: String, default: "" },
  /** Progresso 0-100 da barra inferior. Ignorado se showProgress=false. */
  progress: { type: Number, default: 0 },
  /** Relógio que move a barra inferior (`ClockProgress`); sem ele vale `progress`. */
  progressClock: { type: null, default: null },
  /** Permite a linha de progresso quando ativada nas opções do alvo. */
  showProgress: { type: Boolean, default: false },
  /** Separa o progresso da projeção do progresso no retorno de fundo. */
  progressTarget: { type: String, default: "projection" },
  // ---- API legada por props (compatibilidade com chamadores antigos) ----
  text: { type: String, default: null },
  aux_text: { type: String, default: null },
  image: { type: String, default: null },
  image_position: { type: [Number, String], default: null },
  cover: { type: Boolean, default: null },
});

const slideStyle = useSlideStyle();
const cfg = slideStyle.cfg;

// Slide normalizado: combina API nova (props.slide) com a legada (props.text etc).
// Sempre resolve url_image — relativo (do banco) → URL completa (Path.file).
const slideObj = computed(() => {
  const src = props.slide
    ? props.slide
    : {
        lyric: props.text ?? "",
        aux_lyric: props.aux_text ?? "",
        url_image: props.image ?? null,
        image_position: props.image_position ?? null,
        cover: props.cover === true,
      };
  return { ...src, url_image: _resolveImage(src.url_image) };
});

const isCover = computed(() => slideObj.value?.cover === true);
const mainText = computed(() => slideMainText(slideObj.value));
const auxText = computed(() => slideObj.value?.aux_lyric || slideObj.value?.lyric_aux || "");

// Slides de letra → sempre mostra.
// Capa → mostra quando show_title_first_slide está ligado (default). Desligado,
// a capa fica só com o fundo, sem texto algum.
const showCenteredText = computed(() => {
  if (!mainText.value) return false;
  if (isCover.value && !cfg.value.show_title_first_slide) return false;
  return true;
});

// Detecta refrão repetido (mesmo conteúdo do slide anterior → cor alterna).
const isRepeat = ref(false);
let _last = { text: "", aux: "", img: "", cover: false };
watch(
  () => ({
    text: mainText.value,
    aux: auxText.value,
    img: slideObj.value?.url_image,
    cover: isCover.value,
  }),
  (next) => {
    const same =
      Strings.clean(_last.text) === Strings.clean(next.text) &&
      Strings.clean(_last.aux) === Strings.clean(next.aux) &&
      _last.img === next.img &&
      _last.cover === next.cover;
    isRepeat.value = same ? !isRepeat.value : false;
    _last = { ...next };
  }
);

// Estilos derivados — todos via useSlideStyle (fonte única).
const bgStyle = computed(() => {
  void cfg.value;
  return slideStyle.bgStyle(slideObj.value);
});
const bgKey = computed(() => slideObj.value?.url_image || cfg.value.background_image || "default");
const customBackgroundWins = computed(() => {
  const current = slideObj.value;
  const isImported = current?.id_music == null;
  return cfg.value.custom_background_active && (!isImported || cfg.value.affect_external_slides);
});
const backgroundVideo = computed(
  () =>
    customBackgroundWins.value &&
    cfg.value.background_is_video === true &&
    !!cfg.value.background_image
);
const backgroundVideoStyle = computed(() => {
  const position = cfg.value.background_position;
  const objectFit = position === "contain" ? "contain" : position === "stretch" ? "fill" : "cover";
  return { objectFit };
});

const backgroundBlurStyle = computed(() => {
  const hasBackground = backgroundVideo.value || !!bgStyle.value.backgroundImage;
  return hasBackground ? slideStyle.bgBlurStyle() : null;
});

const mainTextStyle = computed(() => {
  const base = isCover.value
    ? slideStyle.coverStyle(slideObj.value)
    : slideStyle.lyricStyle(slideObj.value);
  const box = slideStyle.textBoxStyle();
  // Override de cor pra refrão (apenas em letras, não na capa)
  const out = { ...base, ...box };
  if (!isCover.value && isRepeat.value) {
    out.color = slideStyle.repeatColor();
  }
  // O fontSize do useSlideStyle vem em vh — substituímos por cqh via CSS
  // (mais correto pro preview menor). Removemos o inline pra não sobrepor o
  // CSS class .lj-slide__text--cover/lyric.
  delete out.fontSize;
  return out;
});

const auxTextStyle = computed(() => {
  const out = { ...slideStyle.auxStyle(slideObj.value), ...slideStyle.textBoxStyle() };
  delete out.fontSize;
  return out;
});

// CSS vars consumidas pelas classes .lj-slide__text--*
const rootStyle = computed(() => ({
  ...slideStyle.rootStyle.value,
  "--lj-cover-size": slideStyle.coverSizePct(slideObj.value),
  "--lj-lyric-size": slideStyle.lyricSizePct(slideObj.value),
  "--lj-aux-size": slideStyle.auxSizePct(slideObj.value),
}));

// Fade-in da preview ao montar (espelha o AlphaBlend do fmMusica Delphi).
// Gate em document.fonts.ready: o slide fica em opacity:0 até a fonte de
// projeção estar carregada e rasterizada. Sem isso, o browser renderiza com a
// fonte do sistema (FOUT) e troca para a woff2 — o flash aparece no telão.
const ready = ref(false);
onMounted(async () => {
  try {
    await document.fonts.ready;
  } catch {
    /* font-loading API ausente — segue com fade-in imediato */
  }
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      ready.value = true;
    })
  );
});
onUnmounted(() => {
  ready.value = false;
});
</script>

<style scoped>
.lj-slide,
.lj-slide :deep(*) {
  user-select: none;
}

.lj-slide {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  font-family: var(--lj-font-projection);
  background: #000;
  opacity: 0;
  /* Fade-in rápido (120ms) — antes 256ms herdado do AlphaBlend Delphi soava
     arrastado pra UX moderna. */
  transition: opacity 120ms linear;
  /* container queries → cqh = % da altura deste elemento.
     Quando Slide está em fullscreen (Projection), cqh ~ vh. Quando está num
     preview menor, cqh acompanha o container — mesma proporção visual. */
  container-type: size;
  container-name: lj-slide;
}

.lj-slide--ready {
  opacity: 1;
}

.lj-slide__bg {
  position: absolute;
  inset: 0;
}

/* Desfoque numa camada própria: o fundo abaixo mantém o enquadramento
   original e a camada acima apenas borra o que está atrás. */
.lj-slide__bg-blur {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.lj-slide__content {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4cqw;
}

.lj-slide--align-top .lj-slide__content {
  align-items: flex-start;
  padding-top: 8cqh;
}

.lj-slide--align-bottom .lj-slide__content {
  align-items: flex-end;
  padding-bottom: 8cqh;
}

.lj-slide__content--aux {
  align-items: flex-start;
  padding-top: 6cqh;
}

.lj-slide__text {
  letter-spacing: 0.01em;
  text-transform: uppercase;
  text-align: center;
  font-weight: 700;
  line-height: 1.25;
  text-shadow:
    0 2px 12px rgba(0, 0, 0, 0.9),
    0 0 40px rgba(0, 0, 0, 0.6);
  padding: 0.2em 0.4em;
  max-width: 92cqw;
}

.lj-slide__text--cover {
  font-size: calc(var(--lj-cover-size, 18) * 1cqh);
  letter-spacing: 0.02em;
}

.lj-slide__text--lyric {
  font-size: calc(var(--lj-lyric-size, 10) * 1cqh);
  font-weight: 600;
}

.lj-slide__text--aux {
  font-size: calc(var(--lj-aux-size, 8) * 1cqh);
  font-weight: 600;
  opacity: 0.95;
}

.lj-slide__progress {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 4px;
}
</style>
