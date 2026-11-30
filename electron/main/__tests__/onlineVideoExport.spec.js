// @vitest-environment node
/**
 * "Exportar vídeo" — copiar o arquivo que o yt-dlp já baixou para onde o
 * operador escolher.
 *
 * A fronteira é o que importa: o renderer manda só o ID e um nome sugerido; o
 * caminho de origem vem do store do main e o destino, do diálogo do sistema. O
 * nome sugerido é normalizado aqui (título de vídeo traz `:`, `/` e `?`), e o
 * vídeo que não está no disco não abre diálogo nenhum.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import Module, { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const file = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const INDEX = file("../onlineVideo/index.js");
const PATHS = file("../paths.js");
const { exportFileName } = require("../exportName.js");

const ID = "abcdefghijk";
const roots = [];

async function withFakeElectron(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lj-video-export-"));
  roots.push(root);
  const downloads = path.join(root, "downloads");
  fs.mkdirSync(downloads, { recursive: true });
  const seen = { handlers: new Map(), saveDialog: vi.fn(), fromWebContents: vi.fn(() => "win") };
  const electron = {
    dialog: { showSaveDialog: seen.saveDialog },
    app: {
      getPath: (name) => path.join(root, name),
      getAppPath: () => path.join(root, "program"),
    },
    BrowserWindow: { fromWebContents: seen.fromWebContents },
  };

  const originalLoad = Module._load;
  const originalUserData = process.env.LJ_E2E_USER_DATA;
  process.env.LJ_E2E_USER_DATA = root;
  Module._load = function (request, ...rest) {
    return request === "electron" ? electron : originalLoad.call(this, request, ...rest);
  };
  for (const f of [INDEX, PATHS]) delete require.cache[f];
  try {
    return await fn(seen, { root, downloads });
  } finally {
    await require(INDEX).releaseDataDir();
    Module._load = originalLoad;
    if (originalUserData === undefined) delete process.env.LJ_E2E_USER_DATA;
    else process.env.LJ_E2E_USER_DATA = originalUserData;
    for (const f of [INDEX, PATHS]) delete require.cache[f];
  }
}

/** Registra os handlers e devolve o do export + um caminho baixado de verdade. */
function setup() {
  const onlineVideo = require(INDEX);
  const handlers = new Map();
  onlineVideo.registerIpc({ handle: (channel, handler) => handlers.set(channel, handler) });
  const manager = onlineVideo.getManager();
  return { onlineVideo, handler: handlers.get("onlineVideo:exportVideo"), manager };
}

afterAll(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

describe("exportFileName", () => {
  it("troca o que o sistema não aceita e garante a extensão real", () => {
    expect(exportFileName("Culto: 01/02?", ".mp4")).toBe("Culto 01 02.mp4");
    expect(exportFileName("  ", ".mp4", "video")).toBe("video.mp4");
    expect(exportFileName(null, ".webm", "video")).toBe("video.webm");
    expect(exportFileName("x".repeat(400), ".mp4")).toHaveLength(124);
  });

  it("não duplica a extensão quando o título já termina com ela", () => {
    expect(exportFileName("hino.mp4", ".mp4")).toBe("hino.mp4");
    expect(exportFileName("HINO.MP4", ".mp4")).toBe("HINO.mp4");
  });

  it("arquivo sem extensão mantém o nome", () => {
    expect(exportFileName("LEIAME", "")).toBe("LEIAME");
    expect(exportFileName("", "")).toBe("arquivo");
  });
});

describe("onlineVideo:exportVideo", () => {
  it("recusa ID inválido antes de inicializar qualquer coisa", async () => {
    await withFakeElectron(async (seen) => {
      const { handler } = setup();
      await expect(handler({}, "../etc/passwd", "x")).resolves.toEqual({
        ok: false,
        error: "invalid",
      });
      expect(seen.saveDialog).not.toHaveBeenCalled();
    });
  });

  it("não abre o diálogo quando o vídeo não está baixado", async () => {
    await withFakeElectron(async (seen) => {
      const { handler } = setup();
      await expect(handler({}, ID, "Culto")).resolves.toEqual({
        ok: false,
        error: "not_downloaded",
      });
      expect(seen.saveDialog).not.toHaveBeenCalled();
    });
  });

  it("copia para o destino escolhido e devolve o caminho", async () => {
    await withFakeElectron(async (seen, { root }) => {
      const { handler, manager } = setup();
      fs.mkdirSync(manager.store.dir, { recursive: true });
      fs.writeFileSync(manager.store.pathFor(ID), "video-bytes");
      const target = path.join(root, "culto.mp4");
      seen.saveDialog.mockResolvedValue({ canceled: false, filePath: target });
      const sender = { id: 7 };

      await expect(handler({ sender }, ID, "Culto: 01/02?")).resolves.toEqual({
        ok: true,
        path: target,
      });

      expect(fs.readFileSync(target, "utf8")).toBe("video-bytes");
      expect(seen.fromWebContents).toHaveBeenCalledWith(sender);
      const options = seen.saveDialog.mock.calls[0][1];
      expect(options.defaultPath).toBe(path.join(root, "downloads", "Culto 01 02.mp4"));
      expect(options.filters[0]).toEqual({ name: "Vídeo MP4", extensions: ["mp4"] });
    });
  });

  it("cancelar no diálogo não copia nada", async () => {
    await withFakeElectron(async (seen, { root }) => {
      const { handler, manager } = setup();
      fs.mkdirSync(manager.store.dir, { recursive: true });
      fs.writeFileSync(manager.store.pathFor(ID), "video-bytes");
      seen.saveDialog.mockResolvedValue({ canceled: true });

      await expect(handler({}, ID, "Culto")).resolves.toEqual({
        ok: false,
        error: "cancelled",
      });
      expect(fs.readdirSync(root)).toEqual(expect.arrayContaining(["downloads"]));
    });
  });

  it("falha de cópia (destino sem permissão) volta como copy_failed", async () => {
    await withFakeElectron(async (seen, { root }) => {
      const { handler, manager } = setup();
      fs.mkdirSync(manager.store.dir, { recursive: true });
      fs.writeFileSync(manager.store.pathFor(ID), "video-bytes");
      // Destino dentro de um diretório que é um arquivo: o copyFile falha.
      const blocker = path.join(root, "bloqueio");
      fs.writeFileSync(blocker, "");
      seen.saveDialog.mockResolvedValue({
        canceled: false,
        filePath: path.join(blocker, "culto.mp4"),
      });

      await expect(handler({}, ID, "Culto")).resolves.toEqual({
        ok: false,
        error: "copy_failed",
      });
    });
  });
});
