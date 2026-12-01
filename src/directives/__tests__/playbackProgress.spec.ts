import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, withDirectives, type PropType } from "vue";
import { mount } from "@vue/test-utils";
import { vPlaybackProgress, type PlaybackProgressValue } from "../playbackProgress";
import type { PlaybackClock } from "@/helpers/PlaybackClock";

/** Animação falsa: o jsdom não tem Web Animations, e o que importa é o que a diretiva pede a ela. */
class FakeAnimation {
  currentTime = 0;
  playbackRate = 1;
  playState: "running" | "paused" = "running";
  readonly calls: string[] = [];
  constructor(
    readonly keyframes: Keyframe[],
    readonly options: KeyframeAnimationOptions
  ) {}
  play() {
    this.calls.push(`play@${this.currentTime}`);
    this.playState = "running";
  }
  pause() {
    this.calls.push("pause");
    this.playState = "paused";
  }
  cancel() {
    this.calls.push("cancel");
  }
}

let animations: FakeAnimation[] = [];

const Bar = defineComponent({
  props: { value: { type: [Object, Number, null] as PropType<PlaybackProgressValue>, default: null } },
  setup: (props) => () => withDirectives(h("div", { class: "bar" }), [[vPlaybackProgress, props.value]]),
});

function clock(position: number, playing = true, sampledAt = Date.now()): PlaybackClock {
  return { sampledAt, position, playing, rate: 1 };
}

describe("v-playback-progress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    animations = [];
    HTMLElement.prototype.animate = function (keyframes, options) {
      const animation = new FakeAnimation(keyframes as Keyframe[], options as KeyframeAnimationOptions);
      animations.push(animation);
      return animation as unknown as Animation;
    } as HTMLElement["animate"];
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  });

  it("anima o trecho inteiro em linha reta e entra na posição da mídia", () => {
    mount(Bar, { props: { value: { clock: clock(30), start: 0, end: 240 } } });
    expect(animations).toHaveLength(1);
    const [animation] = animations;
    expect(animation.options).toMatchObject({ duration: 240_000, easing: "linear", fill: "both" });
    expect(animation.keyframes).toEqual([
      { transform: "translateX(-100%)" },
      { transform: "translateX(0)" },
    ]);
    expect(animation.currentTime).toBe(30_000);
    expect(animation.playState).toBe("running");
  });

  it("compensa a idade do relógio", () => {
    mount(Bar, { props: { value: { clock: clock(30, true, 98_500), start: 0, end: 240 } } });
    expect(animations[0].currentTime).toBe(31_500);
  });

  it("mede o slide a partir do começo do trecho", () => {
    mount(Bar, { props: { value: { clock: clock(31), start: 28, end: 36 } } });
    expect(animations[0].options.duration).toBe(8_000);
    expect(animations[0].currentTime).toBe(3_000);
  });

  it("não reposiciona quando o pai renderiza de novo com o mesmo relógio", async () => {
    const same = clock(30);
    const w = mount(Bar, { props: { value: { clock: same, start: 0, end: 240 } } });
    const before = animations[0].calls.length;
    vi.setSystemTime(105_000);
    await w.setProps({ value: { clock: { ...same }, start: 0, end: 240 } });
    expect(animations).toHaveLength(1);
    expect(animations[0].calls).toHaveLength(before);
  });

  it("pausa na posição exata — primeiro pausa, depois posiciona", async () => {
    const w = mount(Bar, { props: { value: { clock: clock(30), start: 0, end: 240 } } });
    animations[0].calls.length = 0;
    await w.setProps({ value: { clock: clock(42.25, false), start: 0, end: 240 } });
    expect(animations[0].calls).toEqual(["pause"]);
    expect(animations[0].currentTime).toBe(42_250);
  });

  it("um slide seguinte de mesma duração reaproveita a animação, no começo dele", async () => {
    const tick = clock(35.9);
    const w = mount(Bar, { props: { value: { clock: tick, start: 28, end: 36 } } });
    await w.setProps({ value: { clock: tick, start: 36, end: 44 } });
    expect(animations).toHaveLength(1);
    expect(animations[0].currentTime).toBe(0);
  });

  it("um trecho de outra duração cria outra animação e cancela a anterior", async () => {
    const tick = clock(35.9);
    const w = mount(Bar, { props: { value: { clock: tick, start: 28, end: 36 } } });
    await w.setProps({ value: { clock: tick, start: 36, end: 50 } });
    expect(animations).toHaveLength(2);
    expect(animations[0].calls).toContain("cancel");
    expect(animations[1].options.duration).toBe(14_000);
    expect(animations[1].currentTime).toBe(0);
  });

  it("no fim do trecho segura cheia em vez de tocar (play rebobinaria)", () => {
    mount(Bar, { props: { value: { clock: clock(50), start: 0, end: 40 } } });
    expect(animations[0].currentTime).toBe(40_000);
    expect(animations[0].calls.some((c) => c.startsWith("play"))).toBe(false);
  });

  it("número fixa a barra naquela porcentagem, sem animação", () => {
    const w = mount(Bar, { props: { value: 25 } });
    expect(animations).toHaveLength(0);
    expect((w.element as HTMLElement).style.transform).toBe("translateX(-75%)");
  });

  it("null devolve o elemento intacto", async () => {
    const w = mount(Bar, { props: { value: { clock: clock(30), start: 0, end: 240 } } });
    await w.setProps({ value: null });
    expect(animations[0].calls).toContain("cancel");
    expect((w.element as HTMLElement).style.transform).toBe("");
  });

  it("cancela a animação ao desmontar", () => {
    const w = mount(Bar, { props: { value: { clock: clock(30), start: 0, end: 240 } } });
    w.unmount();
    expect(animations[0].calls).toContain("cancel");
  });

  it("sem Web Animations, mostra a posição parada", () => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    const w = mount(Bar, { props: { value: { clock: clock(60), start: 0, end: 240 } } });
    expect((w.element as HTMLElement).style.transform).toBe("translateX(-75%)");
  });
});
