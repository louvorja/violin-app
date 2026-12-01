import type { Directive } from "vue";
import { clockPosition, type ClockProgress } from "@/helpers/PlaybackClock";

/**
 * `v-playback-progress` — preenche uma barra de reprodução.
 *
 * Com um relógio (`{ clock, start, end }`), a barra é uma animação linear da
 * Web Animations API que dura o trecho inteiro e cujo `currentTime` é a
 * posição da mídia: o compositor a desenha a cada quadro do monitor, sem
 * JavaScript por quadro e sem depender da thread principal. Só se reposiciona
 * quando o relógio muda (pausa, retomada, salto, travamento) ou o trecho troca.
 *
 * Antes cada barra recebia amostras do tempo e uma transição de `width`
 * adivinhava o intervalo entre elas: a barra andava aos trancos, refazia o
 * layout a cada quadro e engasgava justamente quando o Vue estava ocupado.
 *
 * Com um número, a barra fica parada naquela porcentagem — é o caso de quem
 * não recebe relógio (cliente remoto). Com `null`, a diretiva não mexe no
 * elemento.
 *
 * O elemento ocupa a largura toda da trilha e anda por `translateX`; a trilha
 * precisa de `overflow: hidden` para recortar a parte que ainda não chegou.
 */
export type PlaybackProgressValue = ClockProgress | number | null | undefined;

const KEYFRAMES: Keyframe[] = [{ transform: "translateX(-100%)" }, { transform: "translateX(0)" }];

interface BarState {
  animation: Animation | null;
  spanMs: number;
  applied: string;
}

const bars = new WeakMap<HTMLElement, BarState>();

function signature(value: PlaybackProgressValue): string {
  if (value === null || value === undefined) return "none";
  if (typeof value === "number") return `static:${value}`;
  const { clock, start, end } = value;
  return `clock:${start}:${end}:${clock.sampledAt}:${clock.position}:${clock.playing}:${clock.rate}`;
}

function release(state: BarState): void {
  state.animation?.cancel();
  state.animation = null;
  state.spanMs = 0;
}

function hold(el: HTMLElement, state: BarState, percent: number): void {
  release(state);
  const p = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  el.style.transform = `translateX(${p - 100}%)`;
}

function follow(el: HTMLElement, state: BarState, value: ClockProgress): void {
  const spanMs = (value.end - value.start) * 1000;
  const target = Math.max(0, Math.min(spanMs, (clockPosition(value.clock) - value.start) * 1000));
  if (typeof el.animate !== "function") {
    hold(el, state, (target / spanMs) * 100);
    return;
  }
  let animation = state.animation;
  if (!animation || state.spanMs !== spanMs) {
    animation?.cancel();
    el.style.transform = "translateX(-100%)";
    animation = el.animate(KEYFRAMES, { duration: spanMs, easing: "linear", fill: "both" });
    animation.pause();
    state.animation = animation;
    state.spanMs = spanMs;
  }
  animation.playbackRate = value.clock.rate;
  // play() no fim do trecho rebobina para o zero; ali a barra só fica cheia.
  if (value.clock.playing && target < spanMs) {
    animation.currentTime = target;
    animation.play();
  } else {
    // Nesta ordem a pausa para exatamente no alvo; ao contrário, ela só se
    // concretiza no quadro seguinte e a barra para um pouco adiante.
    animation.pause();
    animation.currentTime = target;
  }
}

function apply(el: HTMLElement, value: PlaybackProgressValue): void {
  let state = bars.get(el);
  if (!state) {
    state = { animation: null, spanMs: 0, applied: "" };
    bars.set(el, state);
  }
  const applied = signature(value);
  if (applied === state.applied) return;
  state.applied = applied;
  if (value === null || value === undefined) {
    release(state);
    el.style.removeProperty("transform");
  } else if (typeof value === "number") {
    hold(el, state, value);
  } else {
    follow(el, state, value);
  }
}

export const vPlaybackProgress: Directive<HTMLElement, PlaybackProgressValue> = {
  mounted: (el, binding) => apply(el, binding.value),
  updated: (el, binding) => apply(el, binding.value),
  beforeUnmount: (el) => {
    const state = bars.get(el);
    if (state) release(state);
    bars.delete(el);
  },
};

export default vPlaybackProgress;
