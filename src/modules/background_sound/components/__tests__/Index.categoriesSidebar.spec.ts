import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { DB_TABLE } from "@/constants/DbTables";
import CategoryChipsBar from "@/components/CategoryChipsBar.vue";

const categoriesSidebarPref = ref(false);
const idbGetAll = vi.fn(async (_store: string): Promise<unknown[]> => []);

vi.mock("@/helpers/Platform", () => ({
  default: {
    isDesktop: false,
    isMac: false,
    isWeb: true,
    api: { shell: { openPath: vi.fn(async () => ({ ok: false })) } },
    displays: { getPreferred: async () => null },
  },
}));
vi.mock("@/helpers/UserData", () => ({
  default: {
    get: (key: string, fallback?: unknown) =>
      key === "modules.background_sound.categories_sidebar"
        ? categoriesSidebarPref.value
        : fallback,
    set: vi.fn(),
  },
}));
vi.mock("@/helpers/Broadcast", () => ({
  default: { send: vi.fn(), listen: () => () => {}, getLastPayload: () => null },
}));
vi.mock("@/helpers/BroadcastTypes", () => ({
  BROADCAST_TYPE: new Proxy({}, { get: (_target, key) => String(key) }),
}));
vi.mock("@/helpers/Snackbar", () => ({
  default: { show: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));
vi.mock("@/helpers/Alert", () => ({
  default: { confirm: vi.fn(async () => false), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/helpers/LocalFailureNotice", () => ({
  notifyLocalEnvironmentFailure: vi.fn(),
  reportLocalFileFailure: vi.fn(),
}));
vi.mock("@/helpers/LocalEnvironmentErrors", () => ({
  classifyLocalEnvironmentError: vi.fn(() => "unknown"),
}));
vi.mock("@/helpers/FilePath", () => ({
  localPathOf: (path: string) => path,
  localPath: (path: string) => path,
}));
vi.mock("@/helpers/Path", () => ({ default: { media: (path: string) => path } }));
vi.mock("@/helpers/IndexedDB", () => ({
  default: {
    getAll: (...args: unknown[]) => idbGetAll(String(args[0])),
    get: vi.fn(async () => undefined),
    put: vi.fn(async () => {}),
    del: vi.fn(async () => {}),
  },
}));
vi.mock("@/helpers/SettingsStorage", () => ({ getSetting: vi.fn(async () => undefined) }));
vi.mock("@/helpers/BackgroundSoundPath", () => ({
  resolveBackgroundSoundPath: (path: string) => path,
}));
vi.mock("@/helpers/BackgroundSoundPlayback", () => ({
  playDefaultBackgroundSound: vi.fn(async () => {}),
}));
vi.mock("@/composables/useBroadcastListener", () => ({ useBroadcastListener: vi.fn() }));
vi.mock("@/composables/useBackgroundSound", () => ({
  useBackgroundSound: () => ({
    currentFile: ref(null),
    isPlaying: ref(false),
    volume: ref(50),
    repeat: ref(false),
    fadeInMs: ref(0),
    fadeOutMs: ref(0),
    autoPause: ref(false),
    unplayableFile: ref(null),
    stop: vi.fn(),
    stopWithFade: vi.fn(),
    playFile: vi.fn(),
    toggleWithFade: vi.fn(),
    seek: vi.fn(),
    setVolume: vi.fn(),
    cleanup: vi.fn(),
  }),
}));
vi.mock("@/components/ModuleContainer.vue", () => ({
  default: {
    methods: {
      tm: (key: string, named?: Record<string, unknown>) =>
        named?.name ? `${key}:${String(named.name)}` : key,
      t: (key: string) => key,
    },
    template: "<div><slot /></div>",
  },
}));
vi.mock("@/components/CategoryManagerDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/CategoryDragGhost.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/ui", () => {
  const pass = { template: "<span><slot /></span>" };
  return {
    LjButton: {
      props: ["title"],
      template: `<button type="button" :data-title="title" @click="$emit('click', $event)"><slot /></button>`,
    },
    LjCheckbox: pass,
    LjContextMenu: pass,
    LjDialog: pass,
    LjEmpty: pass,
    LjField: pass,
    LjIcon: pass,
    LjInput: { template: "<input />" },
    LjSelect: pass,
  };
});

const { default: Index } = await import("../Index.vue");

const CATEGORY = {
  id: "cat-1",
  name: "Culto",
  icon: "music",
  iconType: "icon" as const,
  color: "#4CAF50",
};
const FILE = {
  id: "snd-1",
  name: "fundo",
  fileName: "fundo.mp3",
  path: "fundo.mp3",
  categoryId: "cat-1",
};

let wrapper: VueWrapper | null = null;

async function mountIndex(): Promise<VueWrapper> {
  idbGetAll.mockImplementation(async (store) => {
    if (store === DB_TABLE.BACKGROUND_SOUND_CATEGORY) return [{ ...CATEGORY }];
    if (store === DB_TABLE.BACKGROUND_SOUND_LIBRARY) return [{ ...FILE }];
    return [];
  });
  const w = mount(Index);
  await flushPromises();
  return w;
}

beforeEach(() => {
  categoriesSidebarPref.value = false;
  idbGetAll.mockReset();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  window.innerWidth = 1024;
  window.dispatchEvent(new Event("resize"));
});

describe("Som de Fundo: categorias na lateral", () => {
  it("desligado mantém as categorias na faixa superior", async () => {
    wrapper = await mountIndex();

    expect(wrapper.find(".bgs-workspace--sidebar").exists()).toBe(false);
    expect(wrapper.find(".bgs-chips--sidebar").exists()).toBe(false);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("bar");
  });

  it("ligado coloca as categorias à esquerda da grade de áudio", async () => {
    categoriesSidebarPref.value = true;
    wrapper = await mountIndex();

    expect(wrapper.find(".bgs-workspace--sidebar").exists()).toBe(true);
    expect(wrapper.find(".bgs-chips--sidebar").exists()).toBe(true);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("sidebar");
    expect(wrapper.find(".bgs-audio-grid").find(".bgs-audio-card").exists()).toBe(true);
  });

  it("em janela estreita volta para a faixa superior", async () => {
    categoriesSidebarPref.value = true;
    wrapper = await mountIndex();
    expect(wrapper.find(".bgs-workspace--sidebar").exists()).toBe(true);

    window.innerWidth = 800;
    window.dispatchEvent(new Event("resize"));
    await nextTick();

    expect(wrapper.find(".bgs-workspace--sidebar").exists()).toBe(false);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("bar");
  });
});
