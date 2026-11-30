/**
 * Vídeo local: quando o mpv desiste do arquivo no meio da reprodução, a mídia
 * volta para o caminho do `<video>`.
 *
 * O motor só avisa a janela principal (`onLocalVideoEngineFailure`). Aqui o
 * `useMedia` tira `engine` do payload da projeção — as janelas remontam o
 * `<video>` — e reabre o áudio pelo Chromium. A fonte já foi marcada como falha
 * no composable, então `localVideoEngineOwnsAudio` responde `false` e não há
 * laço entre engine e fallback.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { KEYS } from "@/constants/UserDataKeys";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";

const VIDEO = "louvorja://local/culto.mp4";

const h = vi.hoisted(() => ({
  audio: {
    isPaused: { value: false },
    currentTime: { value: 0 },
    duration: { value: 0 },
    progress: { value: 0 },
    buffered: { value: 100 },
    volume: { value: 100 },
    isFading: { value: false },
    setSrc: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    reset: vi.fn(),
    seekTo: vi.fn(),
    setElementKind: vi.fn(),
    setVolume: vi.fn(),
    setTelemetryContext: vi.fn(),
    setDurationHint: vi.fn(),
    takeOver: vi.fn(async () => {}),
    release: vi.fn(),
    advanceTime: vi.fn(),
    fadeIn: vi.fn(),
    fadeOut: vi.fn(),
    cleanup: vi.fn(),
    beginExternalClock: vi.fn(),
    endExternalClock: vi.fn(),
    pushExternalClock: vi.fn(),
    getElement: () => ({ currentTime: 0, paused: false, isConnected: true }),
    onTimeUpdate: () => () => {},
  },
  send: vi.fn(),
  canPlay: vi.fn(async () => true),
  ownsAudio: vi.fn(async () => true),
  failure: null as null | ((_failure: { source: string; reason: string }) => void),
}));

vi.mock("@/composables/useAudioPlayback", () => ({ useAudioPlayback: () => h.audio }));
vi.mock("@/composables/useLocalVideoPlayback", () => ({
  canLocalVideoEnginePlay: h.canPlay,
  localVideoEngineOwnsAudio: h.ownsAudio,
  restartLocalVideoPlayback: vi.fn(),
  onLocalVideoEngineFailure: (cb: (_failure: { source: string; reason: string }) => void) => {
    h.failure = cb;
    return () => {};
  },
}));
vi.mock("@/helpers/ProjectionWindows", () => ({
  openProjectionWindows: vi.fn(async () => {}),
  openVideoProjectionWindows: vi.fn(async () => {}),
  isVideoProjectionOpen: vi.fn(async () => false),
  openFileProjectionWindows: vi.fn(async () => {}),
  closeProjectionWindows: vi.fn(async () => {}),
  closeFileProjectionWindows: vi.fn(async () => {}),
  closeMusicProjectionWindows: vi.fn(async () => {}),
  presentationKeepsScreens: () => false,
}));
vi.mock("@/composables/useSlides", () => ({
  useSlides: () => ({
    goNext: vi.fn(),
    goPrev: vi.fn(),
    goFirst: vi.fn(),
    goLast: vi.fn(),
    reset: vi.fn(),
    setSlides: vi.fn(),
    setTimes: vi.fn(),
    setPlaybackId: vi.fn(),
    broadcastSlide: vi.fn(),
    presentationSnapshot: () => null,
    timeForPosition: () => 0,
  }),
}));
vi.mock("@/helpers/Broadcast", () => ({
  default: { send: h.send, listen: () => () => {}, getLastPayload: () => null },
}));

type Media = typeof import("@/composables/useMedia").default;
let media: Media;

const openParams = {
  url: VIDEO,
  title: "Culto",
  mediaType: "video" as const,
  playbackId: "p1",
};

/** Projeção de vídeo no ar, pelo motor. */
function projetarPeloMotor(): void {
  localStorage.setItem(
    KEYS.PROJECTION.LJ_FILE_PROJECTION,
    JSON.stringify({
      active: true,
      type: "video",
      url: VIDEO,
      title: "Culto",
      stage_epoch: 7,
      playback_id: "p1",
      engine: true,
    })
  );
}

const payloadProjetado = () =>
  JSON.parse(localStorage.getItem(KEYS.PROJECTION.LJ_FILE_PROJECTION) || "null");

beforeEach(async () => {
  setActivePinia(createPinia());
  media = (await import("@/composables/useMedia")).default;
  localStorage.removeItem(KEYS.PROJECTION.LJ_FILE_PROJECTION);
  h.send.mockClear();
  h.canPlay.mockClear();
  h.ownsAudio.mockReset().mockResolvedValue(true);
  h.audio.setElementKind.mockClear();
  h.audio.beginExternalClock.mockClear();
  media.unregisterNavigationDelegate();
});

describe("vídeo local: falha do mpv no meio do arquivo", () => {
  it("devolve a projeção ao <video> e reabre a mídia pelo Chromium", async () => {
    projetarPeloMotor();
    const open = vi.spyOn(media, "openAudio");

    await media.openAudio({ ...openParams }, false);
    expect(h.ownsAudio).toHaveBeenCalledTimes(1);
    expect(h.audio.setElementKind).toHaveBeenLastCalledWith("audio");
    expect(open).toHaveBeenCalledTimes(1);

    // A próxima pergunta ao composable já responde "não" (fonte marcada).
    h.ownsAudio.mockResolvedValue(false);
    h.failure?.({ source: VIDEO, reason: "error" });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const enviado = h.send.mock.calls.find(([tipo]) => tipo === BROADCAST_TYPE.FILE_PROJECTION);
    expect(enviado).toBeTruthy();
    const payload = enviado?.[1] as Record<string, unknown>;
    expect(payload.engine).toBeUndefined();
    expect(payload.playback_id).toBe("p1");
    expect(Number(payload.stage_epoch)).toBeGreaterThan(7);

    expect(payloadProjetado()).toMatchObject({ type: "video", url: VIDEO, playback_id: "p1" });
    expect(payloadProjetado().engine).toBeUndefined();

    // Reabriu a mídia preservando o palco, já pelo caminho do elemento.
    expect(open).toHaveBeenCalledTimes(2);
    expect(open.mock.calls[1][1]).toBe(true);
    expect(h.audio.setElementKind).toHaveBeenLastCalledWith("video");
  });

  it("ignora a falha de outra fonte (projeção e player continuam)", async () => {
    projetarPeloMotor();
    await media.openAudio({ ...openParams }, false);
    h.send.mockClear();
    const open = vi.spyOn(media, "openAudio");
    open.mockClear();

    h.failure?.({ source: "louvorja://local/outro.mp4", reason: "error" });
    await Promise.resolve();

    expect(h.send).not.toHaveBeenCalledWith(BROADCAST_TYPE.FILE_PROJECTION, expect.anything());
    expect(open).toHaveBeenCalledTimes(0);
    expect(payloadProjetado().engine).toBe(true);
  });
});
