// @vitest-environment node
/**
 * `videoEngine` — o que o mpv recebe para tocar.
 *
 * O motor roda no processo principal e a fronteira é a URL que chega do
 * renderer: só `louvorja:` de arquivo local (acervo, bibliotecas, vídeo
 * baixado) vira caminho no disco; áudio, imagem, diretório, arquivo que sumiu e
 * qualquer outro esquema continuam no `<video>`. Os comandos de transporte
 * também são normalizados aqui (faixa de volume, de velocidade e seek ≥ 0).
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const root = fs.mkdtempSync(join(tmpdir(), "louvorja-video-engine-"));
const video = join(root, "culto.mp4");
const audio = join(root, "hino.mp3");
const image = join(root, "foto.jpg");
const folder = join(root, "pasta");
const filesDir = join(root, "files");
const inFiles = join(filesDir, "videos", "clipe.mp4");
const youtubeFile = join(root, "T8YHfGrk3ok.mp4");

const onlineVideo = { fileFor: vi.fn(async () => null) };

function stub(modulePath, exports) {
  const resolved = require.resolve(modulePath);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
}

stub("electron", { ipcMain: { handle: () => {}, on: () => {} }, sharedTexture: null });
stub("../protocol.js", {
  localPathFromUrl: (url) => {
    const match = /^louvorja:\/\/local\/(.+)$/.exec(String(url));
    return match ? decodeURIComponent(match[1]) : null;
  },
});
stub("../mediaResolver.js", {
  resolveReadSync: (relative) =>
    relative === "videos/clipe.mp4" ? { path: inFiles } : null,
});
stub("../onlineVideo/index.js", onlineVideo);

const engine = require("../videoEngine/index.js");

beforeAll(() => {
  fs.writeFileSync(video, "video");
  fs.writeFileSync(audio, "audio");
  fs.writeFileSync(image, "image");
  fs.writeFileSync(youtubeFile, "video");
  fs.mkdirSync(folder);
  fs.mkdirSync(join(filesDir, "videos"), { recursive: true });
  fs.writeFileSync(inFiles, "video");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("localFilePathFor", () => {
  it("abre o vídeo local do acervo", async () => {
    await expect(
      engine.localFilePathFor(`louvorja://local/${encodeURIComponent(video)}`)
    ).resolves.toBe(video);
  });

  it("abre o vídeo das bibliotecas via mediaResolver", async () => {
    await expect(
      engine.localFilePathFor("louvorja://files/videos/clipe.mp4")
    ).resolves.toBe(inFiles);
  });

  it("respeita o paciente de percent-encoding do caminho", async () => {
    const espaco = join(root, "meu vídeo.mp4");
    fs.writeFileSync(espaco, "video");
    await expect(
      engine.localFilePathFor(`louvorja://local/${encodeURIComponent(espaco)}`)
    ).resolves.toBe(espaco);
  });

  it("abre o vídeo baixado do YouTube pelo id", async () => {
    onlineVideo.fileFor.mockResolvedValueOnce(youtubeFile);
    await expect(
      engine.localFilePathFor("louvorja://onlinevideo/T8YHfGrk3ok.mp4")
    ).resolves.toBe(youtubeFile);
    expect(onlineVideo.fileFor).toHaveBeenCalledWith("T8YHfGrk3ok");
  });

  it("recusa id de YouTube fora do formato", async () => {
    onlineVideo.fileFor.mockClear();
    await expect(
      engine.localFilePathFor("louvorja://onlinevideo/curto.mp4")
    ).resolves.toBeNull();
    expect(onlineVideo.fileFor).not.toHaveBeenCalled();
  });

  it("áudio, imagem, diretório e arquivo que sumiu ficam no <video>", async () => {
    for (const alvo of [audio, image, folder, join(root, "nao-existe.mp4")]) {
      await expect(
        engine.localFilePathFor(`louvorja://local/${encodeURIComponent(alvo)}`)
      ).resolves.toBeNull();
    }
  });

  it("ignora outros esquemas e entradas inválidas", async () => {
    for (const url of [
      "https://exemplo.test/video.mp4",
      "blob:abc",
      "louvorja://onlinestream/T8YHfGrk3ok/video",
      "louvorja://local/",
      "",
      null,
      undefined,
    ]) {
      await expect(engine.localFilePathFor(url)).resolves.toBeNull();
    }
  });

  it("não abre arquivo quando o mediaResolver não conhece o relativo", async () => {
    await expect(
      engine.localFilePathFor("louvorja://files/fora/inexistente.mp4")
    ).resolves.toBeNull();
  });
});

describe("applyPlayerCommand", () => {
  const fakePlayer = () => ({
    property: vi.fn(),
    command: vi.fn(),
  });

  it("play e pause usam a propriedade pause", () => {
    const player = fakePlayer();
    expect(engine.applyPlayerCommand(player, "play")).toBe(true);
    expect(engine.applyPlayerCommand(player, "pause")).toBe(true);
    expect(player.property).toHaveBeenNthCalledWith(1, "pause", "no");
    expect(player.property).toHaveBeenNthCalledWith(2, "pause", "yes");
  });

  it("seek absoluto nunca vai para antes do zero", () => {
    const player = fakePlayer();
    engine.applyPlayerCommand(player, "seek", -12);
    engine.applyPlayerCommand(player, "seek", 42.5);
    expect(player.command).toHaveBeenNthCalledWith(1, "seek", 0, "absolute");
    expect(player.command).toHaveBeenNthCalledWith(2, "seek", 42.5, "absolute");
  });

  it("volume fica em 0–100 e velocidade em 0,25–4", () => {
    const player = fakePlayer();
    engine.applyPlayerCommand(player, "volume", 140);
    engine.applyPlayerCommand(player, "volume", -3);
    engine.applyPlayerCommand(player, "rate", 12);
    engine.applyPlayerCommand(player, "rate", 0.1);
    expect(player.property).toHaveBeenNthCalledWith(1, "volume", 100);
    expect(player.property).toHaveBeenNthCalledWith(2, "volume", 0);
    expect(player.property).toHaveBeenNthCalledWith(3, "speed", 4);
    expect(player.property).toHaveBeenNthCalledWith(4, "speed", 0.25);
  });

  it("mute aceita qualquer valor como liga/desliga", () => {
    const player = fakePlayer();
    engine.applyPlayerCommand(player, "mute", true);
    engine.applyPlayerCommand(player, "mute", 0);
    expect(player.property).toHaveBeenNthCalledWith(1, "mute", "yes");
    expect(player.property).toHaveBeenNthCalledWith(2, "mute", "no");
  });

  it("ignora ação desconhecida e entrada sem valor numérico", () => {
    const player = fakePlayer();
    expect(engine.applyPlayerCommand(player, "explode")).toBe(false);
    expect(engine.applyPlayerCommand(player, "seek", "10")).toBe(false);
    expect(engine.applyPlayerCommand(player, "volume", null)).toBe(false);
    expect(player.property).not.toHaveBeenCalled();
    expect(player.command).not.toHaveBeenCalled();
  });

  it("sem player não faz nada", () => {
    expect(engine.applyPlayerCommand(null, "play")).toBe(false);
  });
});
