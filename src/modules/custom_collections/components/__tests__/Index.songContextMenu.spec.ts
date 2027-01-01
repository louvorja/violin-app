import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { mountUi } from "@/components/ui/__tests__/mountUi";

const song = {
  id: "song-1",
  nome: "Louvor da manhã",
  slides: [{ letra: "Primeiro slide", cor_fundo: "#112233", cor_letra: "#ffffff" }],
};

vi.mock("@/helpers/Platform", () => ({ default: { isDesktop: true } }));
vi.mock("@/composables/useViewport", () => ({
  useViewport: () => ({ width: ref(1400), height: ref(800) }),
}));
vi.mock("@/helpers/Modules", () => ({ default: { open: vi.fn() } }));
vi.mock("@/helpers/CustomSongs", () => ({
  default: {
    listSongs: vi.fn(async () => [{ ...song }]),
    listCollections: vi.fn(async () => []),
    saveCollection: vi.fn(),
  },
  hasPlayback: () => true,
  hasSung: () => true,
}));
vi.mock("@/helpers/CustomMusicCatalog", () => ({ playCustomSong: vi.fn(async () => {}) }));
vi.mock("@/helpers/CustomSongPackage", () => ({
  downloadSongPackages: vi.fn(),
  importSongFiles: vi.fn(),
}));
vi.mock("@/helpers/AudioLibrary", () => ({
  default: { resolveImage: vi.fn(async () => null) },
}));
vi.mock("@/helpers/Alert", () => ({
  default: { prompt: vi.fn(), confirm: vi.fn(async () => false) },
}));
vi.mock("@/components/ModuleContainer.vue", () => ({
  default: {
    methods: {
      tm: (key: string) => key,
      t: (key: string) => key,
    },
    template: '<div><slot name="header" /><slot /></div>',
  },
}));
vi.mock("@/components/MusicMenuTable.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/SljaPackagePrompts.vue", () => ({ default: { template: "<div />" } }));

const { default: Index } = await import("../Index.vue");

let wrapper: VueWrapper | null = null;

beforeEach(async () => {
  wrapper = mountUi(Index, {
    global: {
      stubs: {
        LjTabs: { template: "<div />" },
        LjButton: { template: "<button />" },
        LjEmpty: { template: "<div />" },
        LjToast: { template: "<div />" },
      },
    },
  });
  await flushPromises();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("Coletâneas Personalizadas — menu de contexto do card da música", () => {
  it("abre ao clicar com o botão direito com as mesmas opções dos três pontos", async () => {
    const card = wrapper!.find(".cc-song");
    expect(card.exists()).toBe(true);

    await card.trigger("contextmenu", { clientX: 40, clientY: 40 });
    await nextTick();

    const menu = document.body.querySelector(".lj-menu--context");
    expect(menu).not.toBeNull();
    const labels = Array.from(menu!.querySelectorAll(".lj-menu__item .lj-menu__text")).map(
      (item) => item.textContent?.trim()
    );
    expect(labels).toHaveLength(7);
    expect(labels.some((label) => /export/i.test(label ?? ""))).toBe(true);
  });
});
