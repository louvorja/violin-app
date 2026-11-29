/**
 * LocalVideoEngine — ponte do renderer para o player de vídeo local (libmpv)
 * do processo principal.
 *
 * O mpv entrega a imagem por textura compartilhada e, quando imagem e som vêm
 * do mesmo arquivo, também toca o som no processo principal (o Chromium morre
 * no pacote corrompido mesmo com um `<audio>`). Com trilhas separadas o som
 * continua no elemento de mídia do renderer.
 *
 * Este helper existe para o resto do código não falar direto com
 * `window.louvorjaApi` e para o `canPlay` ser respondido uma vez por URL (o
 * `projectFile` e o motor perguntam a mesma coisa).
 *
 * No browser/PWA, em builds sem o addon nativo ou sem `sharedTexture`,
 * `videoEngine` é null/indisponível e o app usa o `<video>` de sempre.
 *
 * @category helper-puro — Só delega IPC; seguro em teste sem Electron.
 */

import Platform from "@/helpers/Platform";

const CAN_PLAY_CACHE_MAX = 64;
const _canPlay = new Map<string, boolean>();

function api() {
  return Platform.videoEngine;
}

export default {
  /** O motor existe nesta execução (Electron com addon + libmpv + textura)? */
  get available(): boolean {
    const engine = api();
    return !!engine && engine.frames !== false;
  },

  async canPlay(url: string): Promise<boolean> {
    const value = typeof url === "string" ? url : "";
    if (!value) return false;
    const engine = api();
    // Sem `sharedTexture` o receptor do preload não existe: nem vale pedir ao
    // main para inicializar o mpv (o `<video>` é o caminho).
    if (!engine || engine.frames === false) return false;
    const cached = _canPlay.get(value);
    if (cached !== undefined) return cached;
    let result = false;
    try {
      result = (await engine.canPlay(value)) === true;
    } catch {
      result = false;
    }
    if (_canPlay.size >= CAN_PLAY_CACHE_MAX) {
      const oldest = _canPlay.keys().next().value;
      if (oldest !== undefined) _canPlay.delete(oldest);
    }
    _canPlay.set(value, result);
    return result;
  },

  async load(payload: VideoEngineLoad): Promise<VideoEngineLoadResult> {
    try {
      return (await api()?.load(payload)) ?? { ok: false, reason: "unavailable" };
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Error ? error.message : "load_failed",
      };
    }
  },

  command(action: string, value?: number): void {
    try {
      api()?.command(action, value);
    } catch {
      /* janela fechando */
    }
  },

  async status(): Promise<VideoEngineStatus | null> {
    try {
      return (await api()?.status()) ?? null;
    } catch {
      return null;
    }
  },

  onEvent(cb: (_event: VideoEngineEvent) => void): () => void {
    try {
      return api()?.onEvent(cb) ?? (() => {});
    } catch {
      return () => {};
    }
  },
};
