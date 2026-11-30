/**
 * `useLocalVideoPlayback` — a janela principal conduzindo o mpv.
 *
 * O motor toca o arquivo e a imagem vai para as telas; este composable é quem
 * decide *quando* carregar, como o relógio do player acompanha o mpv (som no
 * mesmo arquivo) ou o elemento de mídia (trilhas separadas), quando a mídia
 * terminou e o que fazer quando o mpv desiste do arquivo — a fonte é marcada
 * como falha e a projeção volta ao `<video>`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { KEYS } from "@/constants/UserDataKeys";
import $appdata from "@/helpers/AppData";

const VIDEO = "louvorja://local/culto.mp4";
const AUDIO = "louvorja://local/trilha.m4a";

const h = vi.hoisted(() => {
  type LoadPayload = {
    url: string;
    startTime?: number;
    paused?: boolean;
    withAudio?: boolean;
    volume?: number;
  };
  const element = { currentTime: 0, paused: false, isConnected: true };
  const engine = {
    available: true,
    canPlay: vi.fn(async (_url: string) => true),
    load: vi.fn(async (_payload: LoadPayload) => ({ ok: true as const })),
    status: vi.fn(async (): Promise<unknown> => null),
    command: vi.fn(),
    listener: null as null | ((_event: unknown) => void),
    onEvent: vi.fn((cb: (_event: unknown) => void) => {
      engine.listener = cb;
      return () => {};
    }),
  };
  return {
    engine,
    element,
    audio: {
      isPaused: { value: false },
      beginExternalClock: vi.fn(),
      endExternalClock: vi.fn(),
      pushExternalClock: vi.fn(),
      getElement: () => element,
    },
  };
});

vi.mock("@/helpers/LocalVideoEngine", () => ({ default: h.engine }));
vi.mock("@/composables/useAudioPlayback", () => ({ useAudioPlayback: () => h.audio }));
vi.mock("@/helpers/MediaDiagnostics", () => ({ mediaDiagnosticLog: vi.fn() }));

type Playback = typeof import("@/composables/useLocalVideoPlayback");

/** Deixa o `watchEffect` e o `loadSource` (async) chegarem ao fim. */
async function settle(): Promise<void> {
  await nextTick();
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  await nextTick();
}

async function start(video = VIDEO, audio = video): Promise<Playback> {
  const playback = await import("@/composables/useLocalVideoPlayback");
  playback.startLocalVideoPlayback();
  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, true);
  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_SRC, video);
  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, audio);
  await settle();
  return playback;
}

/** Manda um estado do mpv pelo `status()` que o composable consulta. */
function engineState(patch: Record<string, unknown>): void {
  h.engine.status.mockResolvedValue({
    session: {
      url: VIDEO,
      loaded: true,
      withAudio: true,
      time: 0,
      duration: 0,
      paused: false,
      ...patch,
    },
  });
}

/** Evento `time` que o main empurra a cada 250 ms. */
function emitTime(patch: Record<string, unknown> = {}): void {
  h.engine.listener?.({
    type: "time",
    url: VIDEO,
    time: 0,
    duration: 0,
    paused: false,
    loaded: true,
    withAudio: true,
    ...patch,
  });
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  setActivePinia(createPinia());
  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, false);
  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_SRC, "");
  $appdata.set(KEYS.MODULES.MEDIA.CONFIG.AUDIO, "");
  h.engine.canPlay.mockReset().mockResolvedValue(true);
  h.engine.load.mockReset().mockResolvedValue({ ok: true });
  h.engine.status.mockReset().mockResolvedValue(null);
  h.engine.command.mockReset();
  h.engine.onEvent.mockClear();
  h.engine.listener = null;
  h.audio.beginExternalClock.mockReset();
  h.audio.endExternalClock.mockReset();
  h.audio.pushExternalClock.mockReset();
  h.element.currentTime = 0;
  h.element.paused = false;
  h.audio.isPaused.value = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useLocalVideoPlayback: carga", () => {
  it("toca imagem e som no mpv quando o arquivo é o mesmo", async () => {
    const playback = await start();

    expect(h.engine.load).toHaveBeenCalledTimes(1);
    const payload = h.engine.load.mock.calls[0][0];
    expect(payload).toMatchObject({ url: VIDEO, withAudio: true, startTime: 0, volume: 100 });
    expect(h.audio.beginExternalClock).toHaveBeenCalledTimes(1);
    expect(playback.useLocalVideoSession().value).toMatchObject({
      active: true,
      pending: false,
      source: VIDEO,
    });
  });

  it("trilhas separadas: o mpv faz só a imagem", async () => {
    await start(VIDEO, AUDIO);

    expect(h.engine.load.mock.calls[0][0]).toMatchObject({ url: VIDEO, withAudio: false });
    expect(h.audio.beginExternalClock).not.toHaveBeenCalled();
  });

  it("fonte que o motor não abre não deixa sessão pendente", async () => {
    h.engine.canPlay.mockResolvedValue(false);
    const playback = await start();

    expect(h.engine.load).not.toHaveBeenCalled();
    expect(h.engine.command).toHaveBeenCalledWith("stop");
    expect(playback.useLocalVideoSession().value).toMatchObject({ active: false, pending: false });
  });

  it("repetir o mesmo vídeo recarrega do começo", async () => {
    const playback = await start();
    expect(h.engine.load).toHaveBeenCalledTimes(1);

    playback.restartLocalVideoPlayback();
    await settle();

    expect(h.engine.load).toHaveBeenCalledTimes(2);
    expect(h.engine.load.mock.calls[1][0]).toMatchObject({ url: VIDEO });
  });

  it("fechar a mídia para o motor", async () => {
    const playback = await start();

    $appdata.set(KEYS.MODULES.MEDIA.CONFIG.VIDEO_FILE, false);
    await settle();

    expect(h.engine.command).toHaveBeenCalledWith("stop");
    expect(h.audio.endExternalClock).toHaveBeenCalled();
    expect(playback.useLocalVideoSession().value.active).toBe(false);
  });
});

describe("useLocalVideoPlayback: relógio", () => {
  it("o evento `time` do main alimenta o relógio externo", async () => {
    await start();

    emitTime({ time: 12.5, duration: 60, paused: false });
    await settle();

    expect(h.audio.pushExternalClock).toHaveBeenCalledWith({
      currentTime: 12.5,
      duration: 60,
      paused: false,
    });
  });

  it("no fim do arquivo publica a duração como 'ainda tocando'", async () => {
    await start();

    emitTime({ loaded: false, time: 60, duration: 60, paused: true });
    await settle();

    expect(h.audio.pushExternalClock).toHaveBeenCalledWith(
      { currentTime: 60, duration: 60, paused: false },
      true
    );
  });

  it("o poll continua como rede de segurança quando o som é do mpv", async () => {
    await start();
    engineState({ time: 30, duration: 60, paused: false });

    await vi.advanceTimersByTimeAsync(1_000);

    expect(h.audio.pushExternalClock).toHaveBeenCalledWith({
      currentTime: 30,
      duration: 60,
      paused: false,
    });
  });

  it("trilhas separadas: o elemento é o relógio e o mpv é corrigido", async () => {
    await start(VIDEO, AUDIO);
    h.element.currentTime = 10;
    h.element.paused = false;
    engineState({ withAudio: false, time: 5, duration: 60, paused: true });

    await vi.advanceTimersByTimeAsync(300);

    expect(h.engine.command).toHaveBeenCalledWith("seek", 10);
    expect(h.audio.pushExternalClock).not.toHaveBeenCalled();

    // Tempo já alinhado: só a pausa diverge (elemento pausado, mpv tocando).
    h.element.paused = true;
    engineState({ withAudio: false, time: 10.1, duration: 60, paused: false });
    await vi.advanceTimersByTimeAsync(300);

    expect(h.engine.command).toHaveBeenCalledWith("pause");
  });

  it("evento de tempo de outra fonte é ignorado", async () => {
    await start();

    h.engine.listener?.({
      type: "time",
      url: "louvorja://local/outro.mp4",
      time: 9,
      duration: 60,
      paused: false,
      loaded: true,
      withAudio: true,
    });
    await settle();

    expect(h.audio.pushExternalClock).not.toHaveBeenCalled();
  });
});

describe("useLocalVideoPlayback: transporte", () => {
  it("reafirma play/pause quando a UI muda durante o `load`", async () => {
    const pending: { resolve?: (_result: { ok: true }) => void } = {};
    h.engine.load.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          pending.resolve = resolve;
        })
    );

    await start();
    h.audio.isPaused.value = true;
    pending.resolve?.({ ok: true });
    await settle();

    expect(h.engine.command).toHaveBeenCalledWith("pause");
  });

  it("reconhece a mesma mídia com `?`/`#` diferente", async () => {
    const playback = await import("@/composables/useLocalVideoPlayback");

    await expect(
      playback.localVideoEngineOwnsAudio(`${VIDEO}?t=10`, `${VIDEO}#trecho`)
    ).resolves.toBe(true);
    await expect(
      playback.localVideoEngineOwnsAudio(`${VIDEO}?t=10`, "louvorja://local/outro.mp4")
    ).resolves.toBe(false);

    // O `sync` usa a mesma regra: vídeo e áudio "iguais" mantêm o som no mpv.
    await start(`${VIDEO}?t=10`, VIDEO);
    expect(h.engine.load.mock.calls[0][0]).toMatchObject({ withAudio: true });
  });
});

describe("useLocalVideoPlayback: falha do mpv", () => {
  it("devolve a fonte ao <video> e avisa quem reenvia a projeção", async () => {
    const playback = await start();
    const failure = vi.fn();
    playback.onLocalVideoEngineFailure(failure);

    h.engine.listener?.({ type: "ended", reason: "error", error: "codec" });
    await settle();

    expect(failure).toHaveBeenCalledWith({ source: VIDEO, reason: "error", error: "codec" });
    expect(playback.useLocalVideoSession().value).toMatchObject({ active: false, source: "" });
    expect(h.audio.endExternalClock).toHaveBeenCalled();
    // A fonte fica marcada: o próximo pedido já vai direto para o `<video>`.
    await expect(playback.canLocalVideoEnginePlay(VIDEO)).resolves.toBe(false);
    expect(h.engine.canPlay).toHaveBeenCalledTimes(1);
  });

  it("fim natural (eof) não conta como falha", async () => {
    const playback = await start();
    const failure = vi.fn();
    playback.onLocalVideoEngineFailure(failure);
    engineState({ loaded: false, time: 60, duration: 60 });

    h.engine.listener?.({ type: "ended", reason: "eof" });
    await settle();

    expect(failure).not.toHaveBeenCalled();
    await expect(playback.canLocalVideoEnginePlay(VIDEO)).resolves.toBe(true);
  });
});
