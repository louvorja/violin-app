import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { currentHourMinute, formatTimerSeconds, timerProjectionText } from "@/helpers/TimerText";
import type { CountdownDefineBy } from "@/modules/timer_worship/countdown";
import { clockText, type WorshipSecondLine } from "@/modules/timer_worship/projectionText";

export type TimerSecondLine = WorshipSecondLine;

export const DEFAULT_DURATION_MINUTES = 30;
const MAX_DURATION_MINUTES = 24 * 60;

export function timerTargetTime(now = new Date()): string {
  const saved = $userdata.get<string>(KEYS.MODULES.TIMER.TARGET_TIME, "");
  return typeof saved === "string" && /^\d{2}:\d{2}$/.test(saved) ? saved : currentHourMinute(now);
}

/** Hora de término (padrão, como sempre foi) ou duração em minutos. */
export function timerDefineBy(): CountdownDefineBy {
  return $userdata.get<string>(KEYS.MODULES.TIMER.DEFINE_BY, "end") === "duration"
    ? "duration"
    : "end";
}

export function timerDurationMinutes(): number {
  const value = Number(
    $userdata.get<number>(KEYS.MODULES.TIMER.DURATION_MINUTES, DEFAULT_DURATION_MINUTES)
  );
  if (!Number.isFinite(value) || value < 1) return DEFAULT_DURATION_MINUTES;
  return Math.min(Math.round(value), MAX_DURATION_MINUTES);
}

/**
 * O que vai abaixo da contagem. Quem nunca mexeu no seletor herda a antiga
 * caixinha "Exibir hora na projeção": desligada vira "Só a contagem".
 */
export function timerSecondLine(): TimerSecondLine {
  const value = $userdata.get<string>(KEYS.MODULES.TIMER.SECOND_LINE, "");
  if (value === "target" || value === "clock" || value === "both" || value === "none") return value;
  return $userdata.get<boolean>(KEYS.MODULES.TIMER.SHOW_TARGET_TIME, true) !== false
    ? "target"
    : "none";
}

/** Linha(s) abaixo da contagem: término, relógio, os dois ou nada. */
export function timerExtraLines(endTime: string, now = new Date()): string {
  const line = timerSecondLine();
  if (line === "none") return "";
  if (line === "clock") return clockText(now);
  if (line === "both") return `${endTime}\n${clockText(now)}`;
  return endTime;
}

/** Hora de término antes de iniciar: a digitada, ou agora + duração. */
function idleEndTime(now: Date): string {
  if (timerDefineBy() === "duration") {
    return currentHourMinute(new Date(now.getTime() + timerDurationMinutes() * 60_000));
  }
  return timerTargetTime(now);
}

/** O que o Temporizador projeta antes de ser iniciado. */
export function timerIdleText(now = new Date()): string {
  const extra = timerExtraLines(idleEndTime(now), now);
  return timerProjectionText(formatTimerSeconds(0), extra !== "", extra);
}
