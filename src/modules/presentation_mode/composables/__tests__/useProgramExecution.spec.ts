import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import type { ProgramItem } from "@/types/Presentation";
import type { LiturgyItem } from "@/types/Liturgy";
import { newItem } from "@/modules/liturgy/item";
import type {
  ItemExecutionAdapter,
  ItemExecutionRequest,
  ItemExecutionResult,
} from "@/modules/liturgy/composables/useItemExecution";

const open = vi.fn(async (_params?: unknown) => true);
const openAudio = vi.fn(async () => {});
const stop = vi.fn();
const dispatch = vi.fn(
  async (_item: LiturgyItem, _request?: ItemExecutionRequest): Promise<ItemExecutionResult> =>
    "projected"
);
const executeAnnouncements = vi.fn();
const openCustomMusic = vi.fn(async () => true);
const ensureLocal = vi.fn(async (_path: string, _name: string) => true);
const powerPointAsPdf = vi.fn(async (_path: string, _name: string) => "/cache/slides.pdf");

vi.mock("@/composables/useMedia", () => ({ default: { open, openAudio, stop } }));
vi.mock("@/helpers/CustomMusicCatalog", () => ({ openCustomMusic }));
vi.mock("@/helpers/Snackbar", () => ({ default: { error: vi.fn(), info: vi.fn() } }));
vi.mock("../useCloudFiles", () => ({ useCloudFiles: () => ({ ensureLocal }) }));
vi.mock("../usePowerPoint", () => ({
  isPowerPoint: (path: string) => /\.pptx?$/i.test(path),
  powerPointAsPdf,
}));
vi.mock("@/modules/liturgy/composables/useItemExecution", () => ({
  useItemExecution: (adapter?: ItemExecutionAdapter) => ({
    execute: async (item: LiturgyItem, request: ItemExecutionRequest = {}) => {
      const decision = adapter?.resolve ? await adapter.resolve(item, request) : item;
      if (decision === null) return "skipped";
      if (typeof decision === "object" && "handled" in decision) return decision.handled;
      return dispatch(decision, request);
    },
    executeAnnouncements,
  }),
}));

const { useProgramExecution, playMusicInMode } = await import("../useProgramExecution");

function music(fields: Partial<LiturgyItem> = {}): ProgramItem {
  return {
    id: "i1",
    kind: "music",
    title: "Grande Comandante",
    plannedMinutes: 3,
    liturgyItem: newItem(LiturgyItemTypeEnum.MUSICA, {
      id: "s1",
      id_music: 70,
      musica: 70,
      subtipo: "sung",
      ...fields,
    }),
  };
}

/**
 * Música com letra toca minimizada para a grade do palco; o que não tem letra
 * ou precisa de escolha continua no caminho da liturgia.
 */
describe("useProgramExecution", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    open.mockClear();
    openAudio.mockClear();
    stop.mockClear();
    dispatch.mockClear();
    dispatch.mockResolvedValue("projected");
    executeAnnouncements.mockClear();
    openCustomMusic.mockClear();
    ensureLocal.mockClear();
    ensureLocal.mockResolvedValue(true);
    powerPointAsPdf.mockClear();
    powerPointAsPdf.mockResolvedValue("/cache/slides.pdf");
    delete (window as { louvorjaApi?: unknown }).louvorjaApi;
  });

  it("música cantada abre minimizada, sem passar pela liturgia", async () => {
    const result = await useProgramExecution().execute(music());
    expect(result).toBe("projected");
    expect(open).toHaveBeenCalledWith({
      id_music: 70,
      mode: MusicActionEnum.AUDIO,
      minimized: true,
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("versão em aberto: toca a escolhida agora; a do item, quando definida, vence", async () => {
    const execution = useProgramExecution();
    await execution.execute(music({ subtipo: "" }), "pb");
    await execution.execute(music({ subtipo: "lyric" }), "pb");
    expect(open.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      { id_music: 70, mode: MusicActionEnum.INSTRUMENTAL, minimized: true },
      { id_music: 70, mode: MusicActionEnum.NO_AUDIO, minimized: true },
    ]);
  });

  it("playback e só letra também vão para a grade", async () => {
    const execution = useProgramExecution();
    await execution.execute(music({ subtipo: "pb" }));
    await execution.execute(music({ subtipo: "lyric" }));
    expect(open.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      { id_music: 70, mode: MusicActionEnum.INSTRUMENTAL, minimized: true },
      { id_music: 70, mode: MusicActionEnum.NO_AUDIO, minimized: true },
    ]);
  });

  it("só áudio toca sem ir às telas, cantado ou playback", async () => {
    const execution = useProgramExecution();
    expect(await execution.execute(music({ subtipo: "audio" }))).toBe("skipped");
    expect(await execution.execute(music({ subtipo: "audio_pb" }))).toBe("skipped");
    expect(openAudio.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      { id_music: 70, mode: MusicActionEnum.AUDIO },
      { id_music: 70, mode: MusicActionEnum.INSTRUMENTAL },
    ]);
    expect(open).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("música a escolher segue pela liturgia, que pede a escolha", async () => {
    dispatch.mockResolvedValueOnce("failed");
    expect(await useProgramExecution().execute(music({ escolha: true }))).toBe("failed");
    expect(open).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("música personalizada toca pelo palco, minimizada, no formato do item", async () => {
    await useProgramExecution().execute(music({ id_music: -3, ref_id: "custom", subtipo: "pb" }));
    expect(openCustomMusic).toHaveBeenCalledWith("custom", MusicActionEnum.INSTRUMENTAL, {
      minimized: true,
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("item com sub-itens não executa", async () => {
    const announcements: ProgramItem = {
      id: "n",
      kind: "announcements",
      title: "Anúncios",
      plannedMinutes: 5,
      children: [{ id: "c", title: "Aviso", kind: "image" }],
    };
    expect(await useProgramExecution().execute(announcements)).toBe("skipped");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("sub-item de anúncio usa a seleção/ordem dos filhos e começa pelo clicado", () => {
    const announcements: ProgramItem = {
      id: "n",
      kind: "announcements",
      title: "Anúncios",
      plannedMinutes: 5,
      liturgyItem: newItem(LiturgyItemTypeEnum.ANUNCIOS, {
        id: "l-n",
        item: "Anúncios",
        anuncios_ids: ["antigo"],
      }),
      children: [
        { id: "c2", title: "B", kind: "image", ref: "an2" },
        { id: "c1", title: "A", kind: "image", ref: "an1" },
      ],
    };
    const execution = useProgramExecution();
    expect(execution.executeChild(announcements, "c1")).toBe(true);
    expect(executeAnnouncements).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "l-n",
        tipo: LiturgyItemTypeEnum.ANUNCIOS,
        anuncios_ids: ["an2", "an1"],
      }),
      1
    );
  });

  it("arquivo local chega ao despacho com overlay, cor e tipo de origem preservados", async () => {
    const item: ProgramItem = {
      id: "p-file",
      kind: "image",
      title: "Foto do culto",
      plannedMinutes: 1,
      liturgyItem: newItem(LiturgyItemTypeEnum.ARQUIVO, {
        id: "l-file",
        dir: "/culto/foto.jpg",
        item: "Foto do culto",
        cor: "#112233",
        linked_overlay_id: "overlay-1",
      }),
    };
    expect(await useProgramExecution().execute(item)).toBe("projected");
    expect(ensureLocal).toHaveBeenCalledWith("/culto/foto.jpg", "Foto do culto");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "l-file",
        tipo: LiturgyItemTypeEnum.ARQUIVO,
        dir: "/culto/foto.jpg",
        cor: "#112233",
        linked_overlay_id: "overlay-1",
      }),
      {}
    );
  });

  it("PowerPoint local vira PDF mantendo o overlay vinculado", async () => {
    const item: ProgramItem = {
      id: "p-ppt",
      kind: "presentation",
      title: "Slides",
      plannedMinutes: 5,
      liturgyItem: newItem(LiturgyItemTypeEnum.ARQUIVO, {
        id: "l-ppt",
        dir: "/culto/slides.pptx",
        item: "Slides",
        linked_overlay_id: "overlay-2",
      }),
    };
    expect(await useProgramExecution().execute(item)).toBe("projected");
    expect(powerPointAsPdf).toHaveBeenCalledWith("/culto/slides.pptx", "Slides");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        dir: "/cache/slides.pdf",
        linked_overlay_id: "overlay-2",
      }),
      {}
    );
  });

  it("download recusado aborta sem despachar o arquivo", async () => {
    ensureLocal.mockResolvedValueOnce(false);
    const item: ProgramItem = {
      id: "p-cloud",
      kind: "video",
      title: "Vídeo na nuvem",
      plannedMinutes: 5,
      liturgyItem: newItem(LiturgyItemTypeEnum.ARQUIVO, {
        id: "l-cloud",
        dir: "/OneDrive/video.mp4",
      }),
    };
    expect(await useProgramExecution().execute(item)).toBe("skipped");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("design do Canva renova o link e mantém o overlay do item", async () => {
    const designUrl = vi.fn(async () => ({ ok: true, url: "https://canva.com/view/novo" }));
    (window as { louvorjaApi?: unknown }).louvorjaApi = { canva: { designUrl } };
    const item: ProgramItem = {
      id: "p-canva",
      kind: "site",
      title: "Arte do culto",
      plannedMinutes: 5,
      liturgyItem: newItem(LiturgyItemTypeEnum.SITE, {
        id: "l-canva",
        url: "https://canva.com/view/antigo",
        item: "Arte do culto",
        ref_id: "canva:design-1",
        linked_overlay_id: "overlay-site",
      }),
    };
    expect(await useProgramExecution().execute(item)).toBe("projected");
    expect(designUrl).toHaveBeenCalledWith("design-1");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: LiturgyItemTypeEnum.SITE,
        url: "https://canva.com/view/novo",
        linked_overlay_id: "overlay-site",
      }),
      {}
    );
  });

  it("Bíblia criada no programa vira item BÍBLIA e segue pelo motor da liturgia", async () => {
    const bible = {
      reference: "João 3:16",
      text: "Porque Deus amou…",
      book_id: 43,
      chapter: 3,
      verses: [16],
      version_id: 1,
    };
    const item: ProgramItem = {
      id: "p-bible",
      kind: "bible",
      title: "Leitura",
      plannedMinutes: 2,
      bible,
    };
    expect(await useProgramExecution().execute(item)).toBe("projected");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p-bible",
        tipo: LiturgyItemTypeEnum.BIBLIA,
        item: "Leitura",
        subitem: "João 3:16",
        bible,
      }),
      {}
    );
  });

  it("arquivo solto da biblioteca passa pelo mesmo adaptador de nuvem/PowerPoint", async () => {
    const execution = useProgramExecution();
    execution.projectPath("/biblioteca/slides.pptx", "Slides da biblioteca");
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalled());
    expect(ensureLocal).toHaveBeenCalledWith("/biblioteca/slides.pptx", "Slides da biblioteca");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: LiturgyItemTypeEnum.ARQUIVO, dir: "/cache/slides.pdf" }),
      {}
    );
  });

  it("a versão do topo vence a do item; playback sem playback cai no cantado", async () => {
    $userdata.set(KEYS.MODULES.PRESENTATION_MODE.MUSIC_MODE_OVERRIDE, "lyric");
    playMusicInMode(70, "pb");
    expect(open).toHaveBeenLastCalledWith({
      id_music: 70,
      mode: MusicActionEnum.NO_AUDIO,
      minimized: true,
    });

    $userdata.set(KEYS.MODULES.PRESENTATION_MODE.MUSIC_MODE_OVERRIDE, "pb");
    open.mockClear();
    open.mockResolvedValueOnce(false);
    playMusicInMode(70, "sung");
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(open.mock.calls.map((c) => (c[0] as { mode: string }).mode)).toEqual([
      MusicActionEnum.INSTRUMENTAL,
      MusicActionEnum.AUDIO,
    ]);
    $userdata.set(KEYS.MODULES.PRESENTATION_MODE.MUSIC_MODE_OVERRIDE, "");
  });
});
