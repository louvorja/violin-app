<template>
  <ModuleContainer
    :manifest="manifest"
    :style="{ minWidth: '300px' }"
    @close="close()"
    @show="onModuleShow"
  >
    <div class="mod-shell">
      <ModuleFormatDrawer v-model="show_format" :module-id="'timer'" :manifest="manifest" />
      <div class="timer-layout">
        <div
          ref="container"
          class="timer-stage"
          style="gap: 16px"
          :style="rootStyle"
          data-testid="timer-stage"
          :data-alert="alertLevel || 'none'"
        >
          <ModuleBackgroundMedia
            v-if="bgImage"
            :src="bgImage"
            class="sw-bg-img"
            :style="imageStyle"
          />
          <!-- Display -->
          <div
            class="sw-display"
            :class="{
              'sw-warning': mode === 'down' && alertActive && seconds > 0,
              'sw-done': mode === 'down' && seconds <= 0 && alarmed && !overtime,
            }"
            :style="[textStyle, displayColorStyle]"
            data-testid="timer-display"
          >
            <span class="sw-display__time">{{ display }}</span>
            <span
              v-if="extraLines"
              class="sw-display__clock"
              :style="[clockColorStyle, displayColorStyle]"
              data-testid="timer-extra"
            >
              {{ extraLines }}
            </span>
          </div>
          <ModuleAlertFrame :level="flashBorders ? alertLevel : ''" :color="displayColor" />
        </div>
        <ModuleTimerDock
          :mode="mode"
          :warning-seconds="showAlert ? alertSeconds : 0"
          :warnings="DOCK_WARNINGS"
          custom-warning
          :labels="dockLabels"
          @update:mode="mode = $event"
          @update:warning-seconds="setWarning"
        >
          <!-- ±1/5/10 min ao vivo, sem parar nem zerar a contagem. -->
          <div class="sw-adjust" role="group" :aria-label="tm('screen.adjust')">
            <LjButton
              v-for="step in ADJUST_STEPS"
              :key="step"
              size="sm"
              variant="subtle"
              :data-testid="`timer-adjust-${step > 0 ? 'plus' : 'minus'}-${Math.abs(step)}`"
              @click="adjustMinutes(step)"
            >
              {{ step > 0 ? "+" : "−" }}{{ Math.abs(step) }} min
            </LjButton>
          </div>
        </ModuleTimerDock>
      </div>
    </div>

    <TimerEndActionDialogs :end-action="endAction" />
    <SoundsDialog
      v-if="showSounds"
      v-model="showSounds"
      extras-only
      :extras-key="KEYS.MODULES.TIMER.SOUND_EXTRAS"
      @preview-extra="playExtra"
    />
  </ModuleContainer>
</template>

<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from "vue";
import { module as manifest } from "../manifest";
import ModuleContainer from "@/components/ModuleContainer.vue";
import ModuleBackgroundMedia from "@/components/ModuleBackgroundMedia.vue";
import ModuleFormatDrawer from "@/components/ModuleFormatDrawer.vue";
import ModuleAlertFrame from "@/components/ModuleAlertFrame.vue";
import ModuleTimerDock from "@/components/ModuleTimerDock.vue";
import TimerEndActionDialogs from "@/components/TimerEndActionDialogs.vue";
import { LjButton } from "@/components/ui";
/*
 * A janela de avisos e as contas são as do Temporizador de Culto: o comum
 * ganha "Definir por", "Exibir", ±min e avisos extras sem duplicar o código.
 */
// Carregada só ao abrir "Avisos": o módulo abre sem esperar a janela.
const SoundsDialog = defineAsyncComponent(
  () => import("@/modules/timer_worship/components/SoundsDialog.vue")
);
import { playBeep } from "@/helpers/AudioBeep";
import $userdata from "@/helpers/UserData";
import Media from "@/composables/useMedia";
import { useModuleProjection } from "@/composables/useModuleProjection";
import { useModuleI18n } from "@/composables/useModuleI18n";
import { useModuleFormat } from "@/composables/useModuleFormat";
import { useModuleBodyStyle } from "@/composables/useModuleBodyStyle";
import { useTimerEndAction } from "@/composables/useTimerEndAction";
import { useModuleLaunch } from "@/composables/useModuleLaunch";
import { launchBoolean, launchNumber, launchString } from "@/helpers/ModuleLaunch";
import { applyLaunchEndAction } from "@/helpers/LaunchEndAction";
import { KEYS } from "@/constants/UserDataKeys";
import { MediaEnum } from "@/enums/MediaEnum";
import { formatTimerSeconds, timerProjectionText } from "@/helpers/TimerText";
import {
  adjust,
  createCountdownState,
  endTimeText,
  overtimeTurnedOff,
  pause as pauseCountdown,
  refreshIdle,
  reset as resetCountdown,
  start as startCountdown,
  tick,
  type CountdownConfig,
  type CountdownEvent,
  type CountdownMode,
} from "@/modules/timer_worship/countdown";
import {
  getExtraCues,
  resolveExtraSound,
  setExtraCues,
  type WorshipExtraCue,
} from "@/modules/timer_worship/sounds";
import {
  DEFAULT_DURATION_MINUTES,
  timerDefineBy,
  timerDurationMinutes,
  timerExtraLines,
  timerSecondLine,
  timerTargetTime,
} from "../projectionText";

$userdata.setIfNull(KEYS.MODULES.TIMER.END_ACTION, MediaEnum.NONE);
// As opções novas nascem como era antes: hora de término.
$userdata.setIfNull(KEYS.MODULES.TIMER.DEFINE_BY, "end");
$userdata.setIfNull(KEYS.MODULES.TIMER.DURATION_MINUTES, DEFAULT_DURATION_MINUTES);
// O seletor "Exibir" nasce do que a antiga caixinha "Exibir hora" dizia.
$userdata.setIfNull(KEYS.MODULES.TIMER.SECOND_LINE, timerSecondLine());

const { show_format, fmt } = useModuleFormat("timer", manifest);
const { rootStyle, textStyle, alertStyle, warningStyle, bgImage, imageStyle, container } =
  useModuleBodyStyle("timer");
const endAction = useTimerEndAction("timer", KEYS.MODULES.TIMER);

const showSounds = ref(false);

const projection = useModuleProjection("timer", {
  onAction(action: string, payload?: unknown) {
    if (action === "toggle") toggle();
    else if (action === "reset") reset();
    else if (action === "set_time") setTimeFromPayload(payload);
    else if (action === "toggle_format") show_format.value = !show_format.value;
    else if (action === "sounds") showSounds.value = true;
    else if (action === "file_audio") endAction.handleFileAudio();
    else if (action === "file_video") endAction.handleFileVideo();
    else if (action === "online_video") endAction.handleOnlineVideo();
    else if (action === "music") endAction.handleMusic();
  },
});

function playAlarm(): void {
  try {
    playBeep(880, 0.25, 0.5, 0);
    playBeep(880, 0.25, 0.5, 0.3);
    playBeep(1100, 0.4, 0.5, 0.6);
  } catch {
    /* noop */
  }
}

const mode = computed<CountdownMode>({
  /*
   * Padrão "down", o mesmo da ribbon (manifest) e do Temporizador de Culto. Com
   * "up" aqui, quem nunca mexeu no seletor via "Regressivo" na ribbon enquanto
   * o módulo contava progressivo: 00:00:00 parado ao definir a hora, subindo
   * ao iniciar.
   */
  get: () => $userdata.get<CountdownMode>(KEYS.MODULES.TIMER.MODE, "down") ?? "down",
  set: (v: CountdownMode) => $userdata.set(KEYS.MODULES.TIMER.MODE, v),
});

const targetTime = computed<string>({
  get: () => timerTargetTime(),
  set: (v: string) => $userdata.set(KEYS.MODULES.TIMER.TARGET_TIME, v),
});
const defineBy = computed(() => timerDefineBy());
const durationMinutes = computed(() => timerDurationMinutes());

const overtime = computed<boolean>(
  () => $userdata.get<boolean>(KEYS.MODULES.TIMER.COUNT_OVERTIME, true) !== false
);
const flashBorders = computed<boolean>(
  () => $userdata.get<boolean>(KEYS.MODULES.TIMER.FLASH_BORDERS, true) !== false
);

/** Avisos extras da janela "Avisos" (só os que têm áudio escolhido tocam). */
const extraCues = computed<WorshipExtraCue[]>(() => getExtraCues(KEYS.MODULES.TIMER.SOUND_EXTRAS));

const config = computed<CountdownConfig>(() => ({
  mode: mode.value,
  defineBy: defineBy.value,
  target: targetTime.value,
  durationMinutes: durationMinutes.value,
  overtime: overtime.value,
  marks: [...new Set(extraCues.value.filter((c) => c.libraryId).map((c) => c.seconds))],
}));

/*
 * A contagem mora em `countdown.ts` (contas puras, testadas com relógio
 * falso); aqui ficam só a tela, o telão e os sons.
 */
const state = reactive(createCountdownState());
const seconds = computed(() => state.seconds);
const alarmed = computed(() => state.alarmed);

/*
 * Um único "despertador" alinhado à virada do segundo do relógio do sistema:
 * a contagem e o relógio da segunda linha viram juntos.
 */
const now = ref<Date>(new Date());
let tickHandle: ReturnType<typeof setTimeout> | null = null;
let disposed = false;
function scheduleTick(): void {
  if (disposed) return;
  const delay = 1000 - (Date.now() % 1000) + 15;
  tickHandle = setTimeout(() => {
    const t = Date.now();
    now.value = new Date(t);
    handleEvents(tick(state, config.value, t));
    scheduleTick();
  }, delay);
}
refreshIdle(state, config.value, Date.now());
scheduleTick();

const showAlert = computed<boolean>(
  () => $userdata.get<boolean>(KEYS.MODULES.TIMER.SHOW_ALERT, true) ?? true
);

const alertSeconds = computed<number>(() =>
  Math.max(0, Number($userdata.get<number>(KEYS.MODULES.TIMER.ALERT_SECONDS, 60)) || 60)
);

const alertActive = computed<boolean>(
  () =>
    mode.value === "down" &&
    state.started &&
    showAlert.value &&
    seconds.value <= alertSeconds.value &&
    (seconds.value > 0 || state.alarmed)
);

const { tm } = useModuleI18n("timer");
/*
 * Cor do número (e da moldura): "Cor do aviso" nos segundos de destaque,
 * "Cor do alerta" só depois do horário — as duas da Formatação.
 */
const displayColor = computed<string | undefined>(() => {
  // Passou do horário: vermelho mesmo com o aviso em "Não".
  if (mode.value === "down" && seconds.value <= 0 && state.alarmed && state.started) {
    return alertStyle.value.color;
  }
  return alertActive.value ? warningStyle.value.color : undefined;
});
const displayColorStyle = computed(() =>
  displayColor.value ? { color: displayColor.value } : null
);

/** Cor própria do relógio; desligada, o texto continua com `font_color`. */
const clockColor = computed<string | undefined>(() => {
  if (!fmt.clock_color_enabled) return undefined;
  const value = typeof fmt.clock_color === "string" ? fmt.clock_color.trim() : "";
  return value || undefined;
});
const clockColorStyle = computed(() => (clockColor.value ? { color: clockColor.value } : null));

/** Aviso/alerta manda mais que a cor própria; sem eles, vale a do relógio. */
const clockLineColor = computed<string | undefined>(
  () => displayColor.value || clockColor.value || undefined
);

function setWarning(value: number): void {
  // "Não" desliga o destaque; os outros botões ligam e definem os segundos.
  $userdata.set(KEYS.MODULES.TIMER.SHOW_ALERT, value > 0);
  if (value > 0) $userdata.set(KEYS.MODULES.TIMER.ALERT_SECONDS, value);
}

/** Personalizado, 30 s e os minutos; "Não" fica no fim para desligar o aviso. */
const DOCK_WARNINGS = [30, 60, 120, 300, 600, 0] as const;

const dockLabels = computed(() => ({
  mode: tm("ribbon.mode"),
  up: tm("mode.up"),
  down: tm("mode.down"),
  warning: tm("ribbon.warning"),
  warnings: ["m30", "m1", "m2", "m5", "m10", "off"].map((k) => tm(`warning.${k}`)),
  custom: tm("warning.custom"),
  customPlaceholder: tm("warning.custom_placeholder"),
}));

/*
 * Aviso de tempo para a moldura (tela e telão): amarelo nos segundos de
 * destaque, vermelho depois do zero. Só com a contagem iniciada — parado,
 * mesmo perto do horário, nada pisca no telão.
 */
const alertLevel = computed<"" | "warning" | "danger">(() => {
  if (mode.value !== "down" || !state.started) return "";
  if (seconds.value <= 0) return state.alarmed ? "danger" : "";
  return alertActive.value ? "warning" : "";
});

const display = computed<string>(() => formatTimerSeconds(seconds.value));

/** Linha(s) abaixo da contagem: término, relógio atual ou os dois. */
const extraLines = computed<string>(() =>
  timerExtraLines(endTimeText(state, config.value, now.value.getTime()), now.value)
);

const projecao = computed<string>(() =>
  timerProjectionText(display.value, extraLines.value !== "", extraLines.value)
);

/** Toca o áudio de um aviso extra; sem áudio na biblioteca, fica em silêncio. */
async function playExtra(cue: WorshipExtraCue): Promise<void> {
  try {
    const sound = await resolveExtraSound(cue);
    if (sound) await Media.openAudio({ url: sound.url, title: sound.title });
  } catch {
    /* noop */
  }
}

/*
 * O comum não tem abertura nem os avisos fixos de 5 e 1 min: só o bipe e a
 * ação "Ao terminar" no fim, e os avisos extras que o operador marcou.
 */
function handleEvents(events: CountdownEvent[]): void {
  for (const event of events) {
    if (event === "end") {
      playAlarm();
      endAction.triggerTimerEndAction();
    } else if (event.startsWith("mark:")) {
      const at = Number(event.slice("mark:".length));
      for (const cue of extraCues.value) if (cue.seconds === at) void playExtra(cue);
    }
  }
}

/*
 * Trocar o modo ou o "Definir por" recomeça; mudar o horário ou a duração com
 * a contagem parada só atualiza a prévia.
 */
watch(mode, () => reset());
watch(defineBy, () => reset());
watch([targetTime, durationMinutes], () => {
  if (!state.started) refreshIdle(state, config.value, Date.now());
});

/*
 * Desligar o excedido no meio dele precisa parar a contagem em 00:00:00; sem
 * isto o botão ficava em "Pausar" com o display congelado.
 */
watch(overtime, (on) => {
  if (!on) overtimeTurnedOff(state, config.value, Date.now());
});

watch(
  () => state.running,
  (value) => $userdata.set(KEYS.MODULES.TIMER.RUNNING, value)
);

function setTimeFromPayload(payload: unknown): void {
  const value = (payload as { url?: string } | null)?.url;
  if (!value) return;
  if (!/^\d{1,2}:\d{2}$/.test(value)) return;
  const [h, m] = value.split(":").map(Number);
  if (h > 23 || m > 59) return;
  targetTime.value = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  reset();
}

/** Na barra de baixo, em ordem: −10 −5 −1 +1 +5 +10. */
const ADJUST_STEPS = [-10, -5, -1, 1, 5, 10] as const;

/** Botões ±1/5/10 min: somam ou tiram tempo sem parar nem zerar. */
function adjustMinutes(delta: number): void {
  const result = adjust(state, config.value, delta, Date.now());
  if (result.target) targetTime.value = result.target;
  if (result.durationMinutes) {
    $userdata.set(KEYS.MODULES.TIMER.DURATION_MINUTES, result.durationMinutes);
  }
}

const projectionActive = ref(true);

function emitProjection(): void {
  projection.emit({
    text: projectionActive.value ? projecao.value : "",
    active: projectionActive.value,
    color: projectionActive.value ? displayColor.value : undefined,
    clockColor: projectionActive.value ? clockLineColor.value : undefined,
    alert:
      projectionActive.value && flashBorders.value && alertLevel.value
        ? alertLevel.value
        : undefined,
  });
}

watch(
  [projecao, alertActive, alertLevel, flashBorders, clockLineColor, projectionActive],
  emitProjection,
  { immediate: true }
);

function toggle(): void {
  if (state.running) pause();
  else start();
}

function start(): void {
  handleEvents(startCountdown(state, config.value, Date.now()));
}

function pause(): void {
  pauseCountdown(state, config.value, Date.now());
}

function reset(): void {
  resetCountdown(state, config.value, Date.now());
}

/*
 * Item "Utilitário" da liturgia: abre já configurado e, se o item pediu,
 * começa a contar. O `nextTick` deixa o watcher de modo (que reinicia) rodar antes.
 */
useModuleLaunch("timer", async ({ config, autoStart }) => {
  const T = KEYS.MODULES.TIMER;
  const newMode = launchString(config, "mode");
  if (newMode === "up" || newMode === "down") mode.value = newMode;
  const by = launchString(config, "define_by");
  if (by === "end" || by === "duration") $userdata.set(T.DEFINE_BY, by);
  const target = launchString(config, "target");
  if (target) targetTime.value = target;
  const minutes = launchNumber(config, "minutes");
  if (minutes) $userdata.set(T.DURATION_MINUTES, Math.max(1, minutes));
  const secondLine = launchString(config, "second_line");
  if (secondLine) $userdata.set(T.SECOND_LINE, secondLine);
  // "Os deste item": a lista do item substitui os avisos extras do módulo.
  if (launchString(config, "extras_mode") === "custom" && Array.isArray(config.extras)) {
    setExtraCues(config.extras as WorshipExtraCue[], T.SOUND_EXTRAS);
  }
  const warning = launchNumber(config, "warning");
  if (warning !== undefined) setWarning(warning);
  const over = launchBoolean(config, "overtime");
  if (over !== undefined) $userdata.set(KEYS.MODULES.TIMER.COUNT_OVERTIME, over);
  await applyLaunchEndAction(config, KEYS.MODULES.TIMER);
  await nextTick();
  reset();
  if (autoStart) start();
});

// Fechar zera a contagem e tira o módulo do telão. O horário continua salvo,
// então reabrir e iniciar retoma do ponto certo.
function close(): void {
  if (!projectionActive.value && !state.running) return;
  projectionActive.value = false;
  reset();
  emitProjection();
}

/*
 * O X da aba fecha por Modules.close(); o ModuleContainer traduz a mudança de
 * visibilidade no evento `show`, sem o módulo precisar ler AppData.
 */
function onModuleShow(visible: boolean): void {
  if (!visible) {
    close();
    return;
  }
  projectionActive.value = true;
  emitProjection();
}

// Fechar o app com a contagem rodando deixava a chave em "true", e o botão da
// ribbon abria em "Pausar" sem nada contando.
$userdata.set(KEYS.MODULES.TIMER.RUNNING, false);

onBeforeUnmount(() => {
  projection.emit({ active: false, text: "" });
  disposed = true;
  if (tickHandle !== null) clearTimeout(tickHandle);
  tickHandle = null;
});
</script>

<style scoped>
.mod-shell {
  display: flex;
  height: 100%;
}

.timer-layout {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}
.timer-stage {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-grow: 1;
}

.sw-display {
  position: relative;
  z-index: 1;
  font-size: 3.5rem;
  font-weight: 300;
  letter-spacing: 0.05em;
  font-variant-numeric: tabular-nums;
  transition: color var(--lj-transition-slow);
  white-space: pre-line;
}
.sw-display__time,
.sw-display__clock {
  display: block;
}
.sw-warning {
  color: #f59e0b;
}
.sw-done {
  color: #ef4444;
  animation: sw-pulse 0.8s ease-in-out infinite alternate;
}
.sw-adjust {
  display: flex;
  flex-wrap: wrap;
  gap: var(--lj-space-2);
}
.sw-bg-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
  pointer-events: none;
}
@keyframes sw-pulse {
  from {
    opacity: 1;
  }
  to {
    opacity: 0.35;
  }
}
</style>
