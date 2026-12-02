// @vitest-environment jsdom
/**
 * Exportação `.slja` da música: qual áudio entra no pacote e como o acervo e a
 * música personalizada chegam ao mesmo formato.
 *
 * O que se afirma aqui é o contrato com o conversor (slides, faixa, `faixa=...`)
 * e com o `buildSongPackages` (variante do documento), não o ZIP em si.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  get: vi.fn(),
  buildSlides: vi.fn(),
  fetch: vi.fn(),
  writeSlja: vi.fn(),
  downloadSongPackages: vi.fn(),
  getSong: vi.fn(),
  readMedia: vi.fn(),
  downloads: [] as string[],
}));

vi.mock("@/helpers/Database", () => ({ default: { get: h.get } }));
vi.mock("@/composables/useMedia", () => ({ buildSlidesFrom: h.buildSlides }));
vi.mock("@/helpers/Http", () => ({
  fetchWithTimeout: h.fetch,
  NET_TIMEOUT: { MEDIA: 1000, DEFAULT: 1000, QUICK: 1000, TRANSFER: 1000 },
}));
vi.mock("@/helpers/Path", () => ({
  default: {
    // No desktop a URL absoluta vira o protocolo do app (cache local no disco),
    // preservando o caminho relativo e mandando a origem em `source`.
    file: (rel: string) => {
      if (/^https?:/i.test(rel)) {
        const parsed = new URL(rel);
        return `louvorja://files${parsed.pathname}?source=${encodeURIComponent(rel)}`;
      }
      return `louvorja://files/${rel}`;
    },
    media: (rel: string) => `louvorja://local/${rel}`,
  },
}));
vi.mock("@/helpers/SljaConverter", () => ({
  default: { writeSlja: h.writeSlja, PLAYBACK_SUFFIX: " -PB" },
}));
vi.mock("@/helpers/CustomSongs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/helpers/CustomSongs")>();
  return {
    ...actual,
    getSong: h.getSong,
    default: { ...actual.default, getSong: h.getSong },
  };
});
vi.mock("@/helpers/CustomSongPackage", () => ({
  downloadSongPackages: h.downloadSongPackages,
}));
vi.mock("@/helpers/WebFileStore", () => ({ readDownloadedMedia: h.readMedia }));

const { exportMusicSlja } = await import("@/helpers/MusicSljaExport");

const MUSIC = {
  id_music: 42,
  name: "Culto: Abertura",
  url_music: "Musicas/42.opus",
  url_instrumental_music: "Musicas/42_pb.opus",
  url_image: "Imagens/capa.jpg",
  lyric: [
    { order: 1, show_slide: 1, lyric: "Primeira linha", aux_lyric: "First line", time: "00:00:10" },
    { order: 2, show_slide: 1, lyric: "Segunda<br>linha", time: "00:00:20", instrumental_time: "00:00:22" },
  ],
};

/** Slides como o `buildSlidesFrom` do player devolve (capa + letra). */
const SLIDES = [
  {
    lyric: "Culto: Abertura",
    cover: true,
    time: "00:00:00",
    instrumental_time: "00:00:00",
    url_image: "Imagens/capa.jpg",
  },
  {
    lyric: "Primeira linha",
    aux_lyric: "First line",
    cover: false,
    time: "00:00:10",
    instrumental_time: "00:00:10",
    url_image: "Imagens/capa.jpg",
  },
  {
    lyric: "Segunda<br>linha",
    cover: false,
    time: "00:00:20",
    instrumental_time: "00:00:22",
  },
];

beforeEach(() => {
  h.get.mockReset().mockResolvedValue({ ...MUSIC });
  h.buildSlides.mockReset().mockReturnValue(SLIDES.map((slide) => ({ ...slide })));
  h.fetch.mockReset().mockResolvedValue({ ok: true, blob: async () => new Blob(["x"]) });
  h.writeSlja.mockReset().mockResolvedValue(new Blob(["zip"]));
  h.downloadSongPackages.mockReset().mockResolvedValue([{ fileName: "x.slja", blob: new Blob() }]);
  h.getSong.mockReset();
  h.readMedia.mockReset().mockResolvedValue(null);
  h.downloads = [];
  Object.defineProperty(URL, "createObjectURL", {
    value: vi.fn(() => "blob:mock"),
    configurable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    h.downloads.push(this.download);
  });
});

describe("MusicSljaExport — acervo", () => {
  it("cantado: slides do telão com a capa, quebras e imagens no pacote", async () => {
    await exportMusicSlja({ id_music: 42, name: "Abertura" }, "sung");

    expect(h.get).toHaveBeenCalledWith("music_42", { silent: true });
    const args = h.writeSlja.mock.calls[0][0];
    expect(args.meta).toEqual({ faixa: "cantado" });
    expect(args.slides).toHaveLength(3);
    expect(args.slides[0]).toMatchObject({ tipo: "CAPA", tempo_seconds: 0 });
    expect(args.slides[1]).toMatchObject({
      tipo: "LETRA",
      letra: "Primeira linha",
      letra_aux: "First line",
      tempo_seconds: 10,
      imagem: "imagens/capa.jpg",
    });
    // `<br>` do player vira quebra de linha — o conversor grava `|` no INI.
    expect(args.slides[2].letra).toBe("Segunda\nlinha");
    // Pacote de uma faixa só não leva o tempo do playback.
    expect(args.slides[2]).not.toHaveProperty("tempo_seconds_pb");
    expect(args.audio).toBeInstanceOf(Blob);
    expect(args.audioName).toBe("42.opus");
    // A mesma imagem em vários slides entra uma vez só (e é buscada uma vez).
    expect(args.images.size).toBe(1);
    expect(
      h.fetch.mock.calls.filter(([url]) => String(url).includes("Imagens/capa.jpg"))
    ).toHaveLength(1);
    expect(h.downloads).toEqual(["Abertura.slja"]);
  });

  it("somente letra: pacote sem áudio nenhum", async () => {
    await exportMusicSlja({ id_music: 42 }, "lyrics");

    const args = h.writeSlja.mock.calls[0][0];
    expect(args.audio).toBeNull();
    expect(args.playbackAudio).toBeUndefined();
    expect(args.meta).toBeUndefined();
    expect(h.downloads).toEqual(["Culto_ Abertura.slja"]);
  });

  it("playback: tempos do instrumental e sufixo clássico no nome", async () => {
    await exportMusicSlja({ id_music: 42 }, "playback");

    const args = h.writeSlja.mock.calls[0][0];
    expect(args.meta).toEqual({ faixa: "playback" });
    expect(args.slides[2].tempo_seconds).toBe(22);
    expect(args.audioName).toBe("42_pb.opus");
    expect(h.downloads).toEqual(["Culto_ Abertura -PB.slja"]);
  });

  it("cantado + playback: modo unificado com os dois tempos por slide", async () => {
    await exportMusicSlja({ id_music: 42 }, "both");

    const args = h.writeSlja.mock.calls[0][0];
    expect(args.meta).toEqual({ faixa: "ambos" });
    expect(args.playbackAudio).toBeInstanceOf(Blob);
    expect(args.playbackAudioName).toBe("42_pb.opus");
    // Slide cujo tempo difere no playback ganha o tempo do playback.
    expect(args.slides[2]).toMatchObject({ tempo_seconds: 20, tempo_seconds_pb: 22 });
    // Slide com tempos iguais não ganha chave extra.
    expect(args.slides[1]).not.toHaveProperty("tempo_seconds_pb");
  });

  it("recusa o pacote quando a faixa pedida não existe no registro", async () => {
    h.get.mockResolvedValue({ ...MUSIC, url_music: "" });
    await expect(exportMusicSlja({ id_music: 42 }, "sung")).rejects.toThrow("no_audio");

    h.get.mockResolvedValue({ ...MUSIC, url_instrumental_music: "" });
    await expect(exportMusicSlja({ id_music: 42 }, "playback")).rejects.toThrow("no_playback");
    await expect(exportMusicSlja({ id_music: 42 }, "both")).rejects.toThrow("no_playback");
    expect(h.writeSlja).not.toHaveBeenCalled();
  });

  it("música inexistente no catálogo", async () => {
    h.get.mockResolvedValue(null);
    await expect(exportMusicSlja({ id_music: 99 }, "lyrics")).rejects.toThrow("music_not_found");
  });

  it("avisa quais imagens não puderam ser baixadas e exporta sem elas", async () => {
    h.fetch.mockResolvedValue({ ok: false, status: 503 });
    const result = await exportMusicSlja({ id_music: 42 }, "lyrics");

    expect(result.missingImages).toEqual([
      "louvorja://files/Imagens/capa.jpg",
    ]);
    const args = h.writeSlja.mock.calls[0][0];
    expect(args.images.size).toBe(0);
    expect(args.slides.every((slide: { imagem?: string }) => !slide.imagem)).toBe(true);
    expect(h.downloads).toHaveLength(1);
  });

  it("usa a imagem já baixada no acervo, sem tocar na rede", async () => {
    h.readMedia.mockResolvedValue(new Blob(["local"]));

    const result = await exportMusicSlja({ id_music: 42 }, "lyrics");

    expect(result.missingImages).toEqual([]);
    expect(h.writeSlja.mock.calls[0][0].images.size).toBe(1);
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it("resolve a URL absoluta pelo protocolo do app e não pelo cache HTTP", async () => {
    h.buildSlides.mockReturnValue([
      { ...SLIDES[0], url_image: "https://files.test/Imagens/capa.jpg" },
    ]);

    await exportMusicSlja({ id_music: 42 }, "lyrics");

    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.fetch.mock.calls[0][0]).toBe(
      "louvorja://files/Imagens/capa.jpg?source=https%3A%2F%2Ffiles.test%2FImagens%2Fcapa.jpg"
    );
    expect(h.fetch.mock.calls[0][1]).toMatchObject({ cache: "no-store" });
  });

  it("nome da faixa volta legível depois de o protocolo codificar a URL", async () => {
    h.get.mockResolvedValue({
      ...MUSIC,
      url_music: "https://files.test/2026%20-%20Culto/Meu%20Lugar.opus",
    });

    await exportMusicSlja({ id_music: 42 }, "sung");

    expect(h.writeSlja.mock.calls[0][0].audioName).toBe("Meu Lugar.opus");
  });

  it("tenta a extensão equivalente quando o registro pede .mp3 que virou .opus", async () => {
    h.get.mockResolvedValue({
      ...MUSIC,
      url_instrumental_music: "https://files.test/Album/PB.mp3",
    });
    h.fetch.mockImplementation(async (url: string) =>
      String(url).includes(".mp3")
        ? { ok: false, status: 404 }
        : { ok: true, blob: async () => new Blob(["x"]) }
    );

    const result = await exportMusicSlja({ id_music: 42 }, "both");

    expect(result.missingImages).toEqual([]);
    expect(h.fetch.mock.calls.some(([url]) => String(url).endsWith("/Album/PB.opus"))).toBe(true);
    expect(h.writeSlja.mock.calls[0][0].playbackAudio).toBeInstanceOf(Blob);
    expect(h.writeSlja.mock.calls[0][0].meta).toEqual({ faixa: "ambos" });
  });

  it("busca o registro atual quando a faixa do cache sumiu", async () => {
    h.get
      .mockResolvedValueOnce({ ...MUSIC, url_instrumental_music: "https://files.test/old/PB.mp3" })
      .mockResolvedValueOnce({ ...MUSIC, url_instrumental_music: "https://files.test/new/PB.opus" });
    h.fetch.mockImplementation(async (url: string) =>
      String(url).includes("/old/")
        ? { ok: false, status: 404 }
        : { ok: true, blob: async () => new Blob(["x"]) }
    );

    const result = await exportMusicSlja({ id_music: 42 }, "both");

    expect(h.get).toHaveBeenNthCalledWith(2, "music_42", { silent: true, fresh: true });
    expect(result.files).toEqual(["Culto_ Abertura.slja"]);
    expect(h.writeSlja.mock.calls[0][0].playbackAudio).toBeInstanceOf(Blob);
  });

  it("não repete o download quando o registro atual é o mesmo", async () => {
    h.get.mockResolvedValue({ ...MUSIC, url_instrumental_music: "https://files.test/old/PB.mp3" });
    h.fetch.mockImplementation(async (url: string) =>
      String(url).includes("Musicas/42.opus")
        ? { ok: true, blob: async () => new Blob(["x"]) }
        : { ok: false, status: 404 }
    );

    await expect(exportMusicSlja({ id_music: 42 }, "both")).rejects.toThrow("no_playback");

    expect(h.get).toHaveBeenCalledTimes(2);
    expect(h.writeSlja).not.toHaveBeenCalled();
  });

  it("tenta a imagem de novo antes de desistir", async () => {
    h.fetch
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValue({ ok: true, blob: async () => new Blob(["x"]) });

    const result = await exportMusicSlja({ id_music: 42 }, "lyrics");

    expect(result.missingImages).toEqual([]);
    expect(h.writeSlja.mock.calls[0][0].images.size).toBe(1);
  });
});

describe("MusicSljaExport — música personalizada", () => {
  const SONG = {
    id: "song-1",
    nome: "Minha canção",
    audio_token: "lib://audio/a",
    audio_name: "cantado.mp3",
    playback_token: "lib://audio/b",
    playback_name: "playback.mp3",
    slides: [],
    createdAt: "",
    updatedAt: "",
  };

  it("cantado envia a variante sem o playback", async () => {
    h.getSong.mockResolvedValue({ ...SONG });

    await exportMusicSlja({ customSongId: "song-1" }, "sung");

    const [variant, name, options] = h.downloadSongPackages.mock.calls[0];
    expect(variant.audio_token).toBe("lib://audio/a");
    expect(variant.playback_token).toBeUndefined();
    expect(name).toBe("Minha canção");
    expect(options).toEqual({ mode: "classic" });
  });

  it("playback envia a variante sem o cantado", async () => {
    h.getSong.mockResolvedValue({ ...SONG });

    await exportMusicSlja({ customSongId: "song-1" }, "playback");

    const [variant] = h.downloadSongPackages.mock.calls[0];
    expect(variant.audio_token).toBe("");
    expect(variant.playback_token).toBe("lib://audio/b");
  });

  it("somente letra envia a variante sem as duas faixas", async () => {
    h.getSong.mockResolvedValue({ ...SONG });

    await exportMusicSlja({ customSongId: "song-1" }, "lyrics");

    const [variant] = h.downloadSongPackages.mock.calls[0];
    expect(variant.audio_token).toBe("");
    expect(variant.playback_token).toBeUndefined();
  });

  it("as duas faixas usam o pacote unificado", async () => {
    h.getSong.mockResolvedValue({ ...SONG });

    await exportMusicSlja({ customSongId: "song-1" }, "both");

    const [, , options] = h.downloadSongPackages.mock.calls[0];
    expect(options).toEqual({ mode: "unified" });
  });

  it("faixa escolhida que a música não tem falha antes de gerar o pacote", async () => {
    h.getSong.mockResolvedValue({ ...SONG, playback_token: undefined });
    await expect(exportMusicSlja({ customSongId: "song-1" }, "playback")).rejects.toThrow(
      "no_playback"
    );
    await expect(exportMusicSlja({ customSongId: "song-1" }, "both")).rejects.toThrow(
      "no_playback"
    );
    expect(h.downloadSongPackages).not.toHaveBeenCalled();
  });
});
