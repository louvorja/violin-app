import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  platform: {
    isDesktop: true,
    api: null as {
      libraryFiles?: Record<string, unknown> | null;
    } | null,
  },
}));

vi.mock("@/helpers/Platform", () => ({ default: h.platform }));

async function load() {
  vi.resetModules();
  return import("@/helpers/LibraryFiles");
}

beforeEach(() => {
  h.platform.isDesktop = true;
  h.platform.api = null;
});

describe("LibraryFiles — caminhos gerenciados", () => {
  it("reconhece o caminho relativo e extrai a cauda de um absoluto antigo", async () => {
    const { managedLibraryRel, isManagedLibraryPath, extractManagedLibraryRel } = await load();
    expect(managedLibraryRel("media-library/file_1/foto.png")).toBe(
      "media-library/file_1/foto.png"
    );
    expect(managedLibraryRel("opfs:background-sound/abc/audio.mp3")).toBe(
      "background-sound/abc/audio.mp3"
    );
    // Registro antigo com caminho completo: o prune ainda precisa reconhecer.
    expect(managedLibraryRel("C:\\Acervo\\media-library\\file_1\\foto.png")).toBe(
      "media-library/file_1/foto.png"
    );
    expect(managedLibraryRel("louvorja://local/Users/x/background-projection/id/capa.jpg")).toBe(
      "background-projection/id/capa.jpg"
    );
    expect(isManagedLibraryPath("media-library/file_1/foto.png")).toBe(true);
    expect(isManagedLibraryPath("musics/qualquer.mp3")).toBe(false);
    // O menu de exportar também aceita o caminho absoluto antigo.
    expect(extractManagedLibraryRel("C:\\Acervo\\background-projection\\id\\capa.jpg")).toBe(
      "background-projection/id/capa.jpg"
    );
    expect(extractManagedLibraryRel("/home/x/media-library/id/a.pdf")).toBe(
      "media-library/id/a.pdf"
    );
  });

  it("prune manda ao main só caminhos normalizados das quatro pastas", async () => {
    const prune = vi.fn(async () => ({ removed: 2 }));
    h.platform.api = { libraryFiles: { prune } };
    const { pruneLibraryFiles } = await load();
    const removed = await pruneLibraryFiles([
      "media-library/id/foto.png",
      "C:\\Acervo\\liturgy-files\\lf-1\\anexo.pdf",
      "musics/qualquer.mp3",
      "lixo/fora.txt",
    ]);
    expect(removed).toBe(2);
    expect(prune).toHaveBeenCalledWith([
      "media-library/id/foto.png",
      "liturgy-files/lf-1/anexo.pdf",
    ]);
  });

  it("openDesktopLibraryFile retorna null quando ausente (ENOENT) mas propaga erro real de leitura", async () => {
    const openRead = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("EACCES: permission denied"));
    h.platform.api = { libraryFiles: { openRead, readChunk: vi.fn(), closeRead: vi.fn() } };
    const { openDesktopLibraryFile } = await load();

    expect(await openDesktopLibraryFile("media-library/a/ausente.jpg")).toBeNull();
    await expect(openDesktopLibraryFile("media-library/b/travado.jpg")).rejects.toThrow("EACCES");
  });
});

describe("LibraryFiles — exportar", () => {
  it("aceita blob guardado no registro mesmo sem caminho do acervo", async () => {
    const { canExportLibraryFile } = await load();
    const data = new Blob(["abc"], { type: "image/jpeg" });

    expect(canExportLibraryFile("blob:http://localhost/abc", data)).toBe(true);
    expect(canExportLibraryFile("blob:http://localhost/abc")).toBe(false);
    expect(canExportLibraryFile("background-projection/id/a.jpg")).toBe(true);
    expect(canExportLibraryFile("musics/a.mp3")).toBe(false);
  });

  it("manda ao main o caminho relativo e o nome com a extensão real", async () => {
    const exportFile = vi.fn(async () => ({ ok: true, path: "/home/diego/Downloads/Foto.jpg" }));
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { exportLibraryFile } = await load();

    const result = await exportLibraryFile("media-library/id1/Foto.jpg", "Foto");

    expect(exportFile).toHaveBeenCalledWith("media-library/id1/Foto.jpg", "Foto.jpg");
    expect(result).toEqual({ ok: true, path: "/home/diego/Downloads/Foto.jpg" });
  });

  it("não duplica a extensão quando o nome do item já termina com ela", async () => {
    const exportFile = vi.fn(async () => ({ ok: true }));
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { exportLibraryFile } = await load();

    await exportLibraryFile("background-sound/id1/hino.mp3", "hino.mp3");

    expect(exportFile).toHaveBeenCalledWith("background-sound/id1/hino.mp3", "hino.mp3");
  });

  it("recusa caminho fora das pastas gerenciadas sem chamar o main", async () => {
    const exportFile = vi.fn();
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { exportLibraryFile } = await load();

    await expect(exportLibraryFile("musics/hino.mp3", "hino")).resolves.toEqual({
      ok: false,
      error: "unsupported",
    });
    await expect(exportLibraryFile("https://exemplo.test/video.mp4")).resolves.toEqual({
      ok: false,
      error: "unsupported",
    });
    expect(exportFile).not.toHaveBeenCalled();
  });

  it("repassa cancelar e translate erro desconhecido para unknown", async () => {
    const exportFile = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "cancelled" })
      .mockResolvedValueOnce({ ok: false, error: "algo_novo" });
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { exportLibraryFile } = await load();

    await expect(exportLibraryFile("media-library/id1/a.pdf")).resolves.toEqual({
      ok: false,
      error: "cancelled",
    });
    await expect(exportLibraryFile("media-library/id1/a.pdf")).resolves.toEqual({
      ok: false,
      error: "unknown",
    });
  });

  it("sem o canal no bridge (build antigo) não quebra", async () => {
    h.platform.api = { libraryFiles: {} };
    const { exportLibraryFile } = await load();

    await expect(exportLibraryFile("media-library/id1/a.pdf")).resolves.toEqual({
      ok: false,
      error: "unsupported",
    });
  });

  it("no navegador, sem OPFS o arquivo não existe", async () => {
    h.platform.isDesktop = false;
    h.platform.api = null;
    const { exportLibraryFile } = await load();

    await expect(exportLibraryFile("media-library/id1/a.pdf", "a")).resolves.toEqual({
      ok: false,
      error: "missing",
    });
  });
});

describe("LibraryFiles — exportar registro antigo", () => {
  it("caminho absoluto guardado no registro é exportado pelo próprio arquivo", async () => {
    const exportFile = vi.fn(async () => ({ ok: true, path: "/tmp/foto.jpg" }));
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { canExportLibraryFile, exportLibraryFile } = await load();

    expect(canExportLibraryFile("/Users/diego/Desktop/foto.jpg")).toBe(true);
    await expect(exportLibraryFile("/Users/diego/Desktop/foto.jpg", "Foto")).resolves.toEqual({
      ok: true,
      path: "/tmp/foto.jpg",
    });
    expect(exportFile).toHaveBeenCalledWith("/Users/diego/Desktop/foto.jpg", "Foto.jpg");
  });

  it("louvorja://local vira caminho absoluto (com espaços e acentos decodificados)", async () => {
    const exportFile = vi.fn(async () => ({ ok: true }));
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { exportLibraryFile } = await load();

    await exportLibraryFile(
      "louvorja://local/Users/diego/Desktop/meu%20v%C3%ADdeo.mp4",
      "meu vídeo"
    );

    expect(exportFile).toHaveBeenCalledWith(
      "/Users/diego/Desktop/meu vídeo.mp4",
      "meu vídeo.mp4"
    );
  });

  it("louvorja://local do Windows mantém a letra do drive", async () => {
    const exportFile = vi.fn(async () => ({ ok: true }));
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { exportLibraryFile } = await load();

    await exportLibraryFile("louvorja://local/C:/Culto/fundo.jpg", "fundo");

    expect(exportFile).toHaveBeenCalledWith("C:/Culto/fundo.jpg", "fundo.jpg");
  });

  it("registro que só aponta para HTTP não tem arquivo para exportar", async () => {
    const exportFile = vi.fn();
    h.platform.api = { libraryFiles: { export: exportFile } };
    const { canExportLibraryFile, exportLibraryFile } = await load();

    expect(canExportLibraryFile("https://exemplo.test/video.mp4")).toBe(false);
    expect(canExportLibraryFile("blob:https://exemplo.test/antigo")).toBe(false);
    await expect(exportLibraryFile("https://exemplo.test/video.mp4")).resolves.toEqual({
      ok: false,
      error: "unsupported",
    });
    expect(exportFile).not.toHaveBeenCalled();
  });

  it("bytes no registro (modelo antigo) exportam como download, sem IPC", async () => {
    const exportFile = vi.fn();
    h.platform.api = { libraryFiles: { export: exportFile } };
    const create = vi.fn(() => "blob:mock");
    const revoke = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: create, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revoke, configurable: true });
    try {
      const { canExportLibraryFile, exportLibraryFile } = await load();
      const data = new Blob(["conteudo"], { type: "image/jpeg" });

      expect(canExportLibraryFile("blob:antigo", data)).toBe(true);
      await expect(exportLibraryFile("blob:antigo", "foto.jpg", data)).resolves.toEqual({
        ok: true,
      });
      expect(exportFile).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      delete (URL as unknown as Record<string, unknown>).createObjectURL;
      delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
    }
  });

  it("Blob vazio no registro não conta como arquivo", async () => {
    h.platform.api = { libraryFiles: { export: vi.fn() } };
    const { canExportLibraryFile } = await load();

    expect(canExportLibraryFile("blob:antigo", new Blob([]))).toBe(false);
    expect(canExportLibraryFile("blob:antigo", new ArrayBuffer(0))).toBe(false);
  });
});
