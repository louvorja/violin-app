import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { timerDurationMinutes, timerIdleText, timerSecondLine } from "../projectionText";

const T = KEYS.MODULES.TIMER;
const NOW = new Date(2026, 10, 5, 10, 58, 30);

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("Temporizador comum — o que vai abaixo da contagem", () => {
  it("quem nunca mexeu vê o término, como antes", () => {
    expect(timerSecondLine()).toBe("target");
  });

  it("a caixinha antiga desligada vira Nada", () => {
    $userdata.set(T.SHOW_TARGET_TIME, false);
    expect(timerSecondLine()).toBe("none");
  });

  it("o seletor novo manda mais que a caixinha antiga", () => {
    $userdata.set(T.SHOW_TARGET_TIME, false);
    $userdata.set(T.SECOND_LINE, "clock");
    expect(timerSecondLine()).toBe("clock");
  });
});

describe("Temporizador comum — prévia no telão antes de iniciar", () => {
  it("por hora de término mostra o horário digitado", () => {
    $userdata.set(T.TARGET_TIME, "11:00");
    expect(timerIdleText(NOW)).toContain("11:00");
  });

  it("por duração mostra agora + duração", () => {
    $userdata.set(T.DEFINE_BY, "duration");
    $userdata.set(T.DURATION_MINUTES, 15);
    expect(timerIdleText(NOW)).toContain("11:13");
  });

  it("duração inválida volta a 30 min; acima de 24 h fica em 24 h", () => {
    $userdata.set(T.DURATION_MINUTES, 0);
    expect(timerDurationMinutes()).toBe(30);
    $userdata.set(T.DURATION_MINUTES, 5000);
    expect(timerDurationMinutes()).toBe(1440);
  });
});
