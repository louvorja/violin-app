import { describe, expect, it } from "vitest";
import {
  CLOCK_RESYNC_S,
  IDLE_CLOCK,
  clockPosition,
  clockProgress,
  nextPlaybackClock,
  readPlaybackClock,
  readSlideProgressClock,
  type PlaybackClock,
} from "../PlaybackClock";

const tocando: PlaybackClock = { sampledAt: 10_000, position: 30, playing: true, rate: 1 };

describe("PlaybackClock", () => {
  it("extrapola a posição enquanto toca, sem limite de idade", () => {
    expect(clockPosition(tocando, 10_000)).toBe(30);
    expect(clockPosition(tocando, 12_500)).toBeCloseTo(32.5);
    // Uma faixa inteira sem republicar continua certa: o relógio só muda em eventos.
    expect(clockPosition(tocando, 10_000 + 180_000)).toBeCloseTo(210);
  });

  it("respeita a velocidade e para quando pausado", () => {
    expect(clockPosition({ ...tocando, rate: 1.5 }, 12_000)).toBeCloseTo(33);
    expect(clockPosition({ ...tocando, playing: false }, 99_000)).toBe(30);
  });

  it("mantém o mesmo objeto enquanto a leitura confirma a previsão", () => {
    const leitura = { sampledAt: 11_000, position: 31 + CLOCK_RESYNC_S / 2, playing: true, rate: 1 };
    expect(nextPlaybackClock(tocando, leitura)).toBe(tocando);
  });

  it("republica na pausa, no salto e no desvio", () => {
    const pausa = nextPlaybackClock(tocando, { sampledAt: 11_000, position: 31, playing: false, rate: 1 });
    expect(pausa).not.toBe(tocando);
    expect(pausa).toMatchObject({ position: 31, playing: false });

    const salto = nextPlaybackClock(tocando, { sampledAt: 11_000, position: 90, playing: true, rate: 1 });
    expect(salto.position).toBe(90);

    const atraso = nextPlaybackClock(tocando, {
      sampledAt: 11_000,
      position: 31 - CLOCK_RESYNC_S * 2,
      playing: true,
      rate: 1,
    });
    expect(atraso).not.toBe(tocando);
  });

  it("aceita só relógio válido vindo de outra janela", () => {
    expect(readPlaybackClock(tocando)).toEqual(tocando);
    expect(readPlaybackClock(null)).toBeNull();
    expect(readPlaybackClock({ ...tocando, position: -1 })).toBeNull();
    expect(readPlaybackClock({ ...tocando, rate: 0 })).toBeNull();
    expect(readPlaybackClock({ ...tocando, playing: "sim" })).toBeNull();
    expect(readPlaybackClock({ ...tocando, sampledAt: Number.NaN })).toBeNull();
  });

  it("monta a barra só com relógio e trecho válidos", () => {
    expect(clockProgress(tocando, 0, 240)).toEqual({ clock: tocando, start: 0, end: 240 });
    expect(clockProgress(null, 0, 240)).toBeNull();
    expect(clockProgress(tocando, 0, 0)).toBeNull();
    expect(clockProgress(tocando, 20, 10)).toBeNull();
    expect(clockProgress(tocando, undefined, undefined)).toBeNull();
  });

  it("lê relógio, duração e trecho do SLIDE_PROGRESS", () => {
    expect(
      readSlideProgressClock({ clock: tocando, duration: 240, slide_start: 28, slide_end: 35 })
    ).toEqual({ clock: tocando, duration: 240, slideSpan: { start: 28, end: 35 } });
    expect(readSlideProgressClock({ clock: tocando })).toEqual({
      clock: tocando,
      duration: 0,
      slideSpan: null,
    });
    expect(readSlideProgressClock({ slide_progress: 40 })).toBeNull();
    expect(readSlideProgressClock({ clock: IDLE_CLOCK, duration: -5 })?.duration).toBe(0);
  });
});
