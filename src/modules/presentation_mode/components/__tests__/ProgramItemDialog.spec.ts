import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref, computed } from "vue";
import { shallowMount, flushPromises } from "@vue/test-utils";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import type { ProgramItem } from "@/types/Presentation";
import { LiturgyItemTypeEnum as T } from "@/enums/LiturgyItemTypeEnum";

const mocks = vi.hoisted(() => ({
  songs: [] as Array<{ id: string; nome: string }>,
  dbGet: vi.fn(async (_table: string) => [] as unknown),
}));

vi.mock("@/composables/useModuleI18n", () => ({
  useModuleI18n: () => ({
    tm: (key: string) => `pm:${key}`,
    t: (key: string) => `global:${key}`,
  }),
}));
vi.mock("@/modules/liturgy/i18n", () => ({
  useLiturgyI18n: () => ({
    t: (key: string) => `li:${key}`,
    locale: ref("pt"),
  }),
}));
vi.mock("../../composables/useFileLibrary", () => ({
  useFileLibrary: () => ({ folders: ref([]) }),
}));
vi.mock("../../composables/useOverlayLibrary", () => ({
  useOverlayLibrary: () => ({ slots: ref([]), refresh: vi.fn(async () => {}) }),
}));
vi.mock("../../composables/useCustomOnlineVideos", () => ({
  useCustomOnlineVideos: () => ({
    videos: ref([]),
    load: vi.fn(async () => {}),
    categoryOf: () => null,
    categoryImageOf: () => "",
    displayName: (video: { name: string }) => video.name,
  }),
}));
vi.mock("../../composables/useOnlineCatalog", () => ({
  useOnlineCatalog: () => ({
    allVideos: ref([]),
    playlistById: computed(() => new Map()),
    channelById: computed(() => new Map()),
    load: vi.fn(async () => {}),
  }),
}));
vi.mock("@/helpers/Liturgy", () => ({
  default: { scheduledCategories: () => [] },
}));
vi.mock("@/helpers/Database", () => ({
  default: { get: (...args: [string]) => mocks.dbGet(...args) },
  setDatabaseTimingReporter: vi.fn(),
}));
vi.mock("@/helpers/IndexedDB", () => ({
  default: { getAll: vi.fn(async () => []), put: vi.fn(async () => {}) },
}));
vi.mock("@/helpers/CustomSongs", () => ({
  listSongs: vi.fn(async () => mocks.songs),
  hasPlayback: () => false,
}));
vi.mock("@/helpers/Platform", () => ({
  default: { api: undefined },
}));

import ProgramItemDialog from "../ProgramItemDialog.vue";
import WorshipItemDialog from "@/modules/liturgy/components/WorshipItemDialog.vue";

function mountDialog(item: ProgramItem | null = null) {
  return shallowMount(ProgramItemDialog, {
    props: {
      modelValue: true,
      item,
      blockId: "b1",
      blocks: [{ id: "b1", label: "Culto", time: "09:00" }],
    },
  });
}

beforeEach(() => {
  mocks.songs = [];
  mocks.dbGet.mockReset();
  mocks.dbGet.mockResolvedValue([]);
});

describe("ProgramItemDialog → WorshipItemDialog", () => {
  it("abre o diálogo compartilhado com o id do liturgyItem (não o do programa) e o bloco", async () => {
    const item: ProgramItem = {
      id: "p1",
      kind: "video",
      title: "Vídeo",
      plannedMinutes: 3,
      liturgyItem: newItem(LiturgyItemTypeEnum.ARQUIVO, {
        id: "l1",
        dir: "/midia/video.mp4",
        item: "Vídeo",
        ref_id: "ref-1",
      }),
    };
    const wrapper = mountDialog(item);
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const form = dialog.props("form");
    expect(form).toMatchObject({
      id: "l1",
      tipo: LiturgyItemTypeEnum.ARQUIVO,
      dir: "/midia/video.mp4",
      ref_id: "ref-1",
      blocoId: "b1",
    });
    const extra = dialog.props("extraTypeOptions") as Array<{ value: string; label: string }>;
    expect(extra).toEqual([
      { value: "moment", label: "pm:kinds.moment" },
      { value: "folder", label: "pm:kinds.folder" },
    ]);
  });

  it("traduz erros do programa e da liturgia no namespace certo", async () => {
    const wrapper = mountDialog();
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const setField = dialog.props("setFormField") as (key: string, value: unknown) => void;
    setField("tipo", LiturgyItemTypeEnum.ARQUIVO);
    setField("item", "Arquivo");
    setField("dir", "");
    dialog.props("saveItem")();
    await wrapper.vm.$nextTick();
    expect((dialog.props("formErrors") as Record<string, string>).dir).toBe(
      "li:dialog.missing_file"
    );

    setField("tipo", LiturgyItemTypeEnum.BIBLIA);
    setField("bible", undefined);
    dialog.props("saveItem")();
    await wrapper.vm.$nextTick();
    expect((dialog.props("formErrors") as Record<string, string>).bible).toBe(
      "li:dialog.choose_verse"
    );

    setField("tipo", T.VIDEO_ONLINE);
    setField("item", "Vídeo");
    setField("url", "");
    dialog.props("saveItem")();
    await wrapper.vm.$nextTick();
    expect((dialog.props("formErrors") as Record<string, string>).url).toBe(
      "li:dialog.missing_url"
    );
  });

  it("limpa campos opcionais ao abrir outro item e usa os filhos como anúncios selecionados", async () => {
    const first: ProgramItem = {
      id: "p1",
      kind: "announcements",
      title: "Avisos",
      plannedMinutes: 1,
      liturgyItem: newItem(T.ANUNCIOS, {
        id: "l1",
        item: "Avisos",
        anuncios_ids: ["a1"],
        ref_id: "old-ref",
        id_music: 9,
      }),
    };
    const wrapper = mountDialog(first);
    await flushPromises();
    let form = wrapper.findComponent(WorshipItemDialog).props("form");
    expect(form).toMatchObject({
      id: "l1",
      anuncios_ids: ["a1"],
      ref_id: "old-ref",
      id_music: 9,
    });

    const second: ProgramItem = {
      id: "p2",
      kind: "note",
      title: "Nota",
      plannedMinutes: 1,
      liturgyItem: newItem(T.ANOTACAO, { id: "l2", item: "Nota" }),
    };
    await wrapper.setProps({ item: second });
    await flushPromises();
    form = wrapper.findComponent(WorshipItemDialog).props("form");
    expect(form).toMatchObject({ id: "l2", tipo: T.ANOTACAO });
    expect(form.ref_id).toBeUndefined();
    expect(form.id_music).toBeUndefined();
    expect(form.anuncios_ids).toBeUndefined();

    const withChildren: ProgramItem = {
      id: "p3",
      kind: "announcements",
      title: "Avisos",
      plannedMinutes: 1,
      children: [{ id: "c1", title: "B", kind: "image", ref: "a2" }],
      liturgyItem: newItem(T.ANUNCIOS, { id: "l3", item: "Avisos" }),
    };
    await wrapper.setProps({ item: withChildren });
    await flushPromises();
    expect(wrapper.findComponent(WorshipItemDialog).props("form").anuncios_ids).toEqual(["a2"]);
  });

  it("música personalizada guarda ref_id e metadados, e trocar pelo catálogo limpa o ref_id", async () => {
    mocks.songs = [{ id: "custom-uuid", nome: "Minha canção" }];
    mocks.dbGet.mockImplementation(async (table: string) =>
      table === "pt_musics" ? [{ id_music: 7, name: "Hino do catálogo", duration: "00:03:00" }] : []
    );
    const wrapper = mountDialog();
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const setField = dialog.props("setFormField") as (key: string, value: unknown) => void;
    setField("tipo", T.MUSICA);
    dialog.props("onTypeChange")();
    setField("musica", -2);
    dialog.props("onMusicChange")();
    let form = dialog.props("form");
    expect(form).toMatchObject({ ref_id: "custom-uuid", item: "Minha canção" });
    expect(form.subitem).toContain("Minha canção");

    setField("musica", 7);
    dialog.props("onMusicChange")();
    form = dialog.props("form");
    expect(form.ref_id).toBeUndefined();
    expect(form.subitem).toContain("Hino do catálogo");
  });

  it("pasta acompanha o título pelo nome da pasta enquanto o operador não escreve outro", async () => {
    const wrapper = mountDialog();
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const setField = dialog.props("setFormField") as (key: string, value: unknown) => void;
    setField("tipo", "folder");
    dialog.props("onTypeChange")();
    setField("dir", "/series/serie");
    expect(dialog.props("form")).toMatchObject({ item: "serie", dir: "/series/serie" });
    setField("item", "Série especial");
    setField("dir", "/series/outra");
    expect(dialog.props("form")).toMatchObject({ item: "Série especial", dir: "/series/outra" });
  });

  it("salva emitindo o item do programa e o bloco escolhido", async () => {
    const wrapper = mountDialog();
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const setField = dialog.props("setFormField") as (key: string, value: unknown) => void;
    setField("tipo", LiturgyItemTypeEnum.ANOTACAO);
    setField("item", "Aviso");
    setField("dir", "");
    setField("blocoId", "");
    dialog.props("saveItem")();
    await wrapper.vm.$nextTick();
    const saved = wrapper.emitted("save")?.[0]?.[0] as {
      item: ProgramItem;
      blockId: string | null;
    };
    expect(saved.blockId).toBeNull();
    expect(saved.item).toMatchObject({ kind: "note", title: "Aviso" });
  });
});
