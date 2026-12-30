import type { LiturgyItem } from "@/types/Liturgy";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref, computed } from "vue";
import { shallowMount, flushPromises } from "@vue/test-utils";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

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

function mountDialog(item: LiturgyItem | null = null) {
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
    const item: LiturgyItem = newItem(LiturgyItemTypeEnum.ARQUIVO, {
      id: "p1",
      dir: "/midia/video.mp4",
      item: "Vídeo",
      duration: 3,
      ref_id: "ref-1",
    });
    const wrapper = mountDialog(item);
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const form = dialog.props("form");
    expect(form).toMatchObject({
      id: "p1",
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
    const first: LiturgyItem = newItem(T.ANUNCIOS, {
      id: "p1",
      item: "Avisos",
      duration: 1,
      children: [{ id: "c1", title: "A", kind: "announcements", ref: "a1" }],
      ref_id: "old-ref",
      id_music: 9,
    });
    const wrapper = mountDialog(first);
    await flushPromises();
    let form = wrapper.findComponent(WorshipItemDialog).props("form");
    expect(form).toMatchObject({
      id: "p1",
      ref_id: "old-ref",
      id_music: 9,
    });
    expect(form.children?.map((c: { ref?: string }) => c.ref)).toEqual(["a1"]);

    const second: LiturgyItem = newItem(T.ANOTACAO, { id: "l2", item: "Nota", duration: 1 });
    await wrapper.setProps({ item: second });
    await flushPromises();
    form = wrapper.findComponent(WorshipItemDialog).props("form");
    expect(form).toMatchObject({ id: "l2", tipo: T.ANOTACAO });
    expect(form.ref_id).toBeUndefined();
    expect(form.id_music).toBeUndefined();
    expect(form.children).toBeUndefined();

    const withChildren: LiturgyItem = newItem(T.ANUNCIOS, {
      id: "p3",
      item: "Avisos",
      duration: 1,
      children: [{ id: "c1", title: "B", kind: "announcements", ref: "a2" }],
    });
    await wrapper.setProps({ item: withChildren });
    await flushPromises();
    const form3 = wrapper.findComponent(WorshipItemDialog).props("form");
    expect(form3.children?.map((c: { ref?: string }) => c.ref)).toEqual(["a2"]);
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
      item: LiturgyItem;
      blockId: string | null;
    };
    expect(saved.blockId).toBeNull();
    expect(saved.item).toMatchObject({ tipo: LiturgyItemTypeEnum.ANOTACAO, item: "Aviso" });
  });
  it("trocar de Anúncios para Momento limpa os filhos do tipo anterior", async () => {
    const first: LiturgyItem = newItem(T.ANUNCIOS, {
      id: "n",
      item: "Avisos",
      duration: 2,
      children: [
        { id: "c1", title: "Aviso", kind: "announcements", ref: "a1" },
        { id: "c2", title: "Outro", kind: "announcements", ref: "a2" },
      ],
    });
    const wrapper = mountDialog(first);
    await flushPromises();
    const dialog = wrapper.findComponent(WorshipItemDialog);
    const setField = dialog.props("setFormField") as (key: string, value: unknown) => void;
    setField("tipo", "moment");
    dialog.props("onTypeChange")();
    expect(dialog.props("form").children).toBeUndefined();
    dialog.props("saveItem")();
    await wrapper.vm.$nextTick();
    const saved = wrapper.emitted("save")?.[0]?.[0] as { item: LiturgyItem };
    expect(saved.item).toMatchObject({ tipo: T.MOMENTO });
    expect(saved.item.children).toEqual([]);
  });
});
