import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { DB_TABLE } from "@/constants/DbTables";
import CategoryChipsBar from "@/components/CategoryChipsBar.vue";

const categoriesSidebarPref = ref(false);
const userdataSet = vi.fn((key: string, value: unknown) => {
  if (key === "modules.background_projection.categories_sidebar") {
    categoriesSidebarPref.value = value === true;
  }
});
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
      key === "modules.background_projection.categories_sidebar"
        ? categoriesSidebarPref.value
        : fallback,
    set: (key: string, value: unknown) => userdataSet(key, value),
  },
}));
vi.mock("@/helpers/Broadcast", () => ({
  default: { send: vi.fn(), listen: () => () => {}, getLastPayload: () => null },
}));
vi.mock("@/helpers/BroadcastTypes", () => ({
  BROADCAST_TYPE: new Proxy({}, { get: (_target, key) => String(key) }),
}));
vi.mock("@/helpers/Snackbar", () => ({ default: { show: vi.fn() } }));
vi.mock("@/helpers/Alert", () => ({
  default: { confirm: vi.fn(async () => false), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/helpers/LocalFailureNotice", () => ({ reportLocalFileFailure: vi.fn() }));
vi.mock("@/helpers/FilePath", () => ({
  localPathOf: (path: string) => path,
  localPath: (p: string) => p,
}));
vi.mock("@/helpers/ProjectionWindows", () => ({
  closeBackgroundProjectionWindows: vi.fn(async () => {}),
  openBackgroundProjectionWindows: vi.fn(async () => {}),
}));
vi.mock("@/helpers/Path", () => ({ default: { media: (path: string) => path } }));
vi.mock("@/helpers/IndexedDB", () => ({
  default: {
    getAll: (...args: unknown[]) => idbGetAll(String(args[0])),
    put: vi.fn(async () => {}),
    del: vi.fn(async () => {}),
  },
}));
vi.mock("@/helpers/ImageConvert", () => ({
  isHeic: () => false,
  ensureRenderableImage: vi.fn(),
}));
vi.mock("@/composables/useBroadcastListener", () => ({ useBroadcastListener: vi.fn() }));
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
vi.mock("@/components/CategoryManagerDialog.vue", () => ({
  default: {
    name: "CategoryManagerDialog",
    props: ["modelValue", "categoriesSidebar"],
    emits: ["update:categoriesSidebar"],
    template: '<div class="stub-category-manager" />',
  },
}));
vi.mock("@/components/CategoryDragGhost.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/ui", () => {
  const pass = { template: "<span><slot /></span>" };
  return {
    LjContextMenu: pass,
    LjButton: {
      props: ["title"],
      template: `<button type="button" :data-title="title" @click="$emit('click', $event)"><slot /></button>`,
    },
    LjDialog: pass,
    LjDivider: pass,
    LjEmpty: pass,
    LjField: pass,
    LjIcon: pass,
    LjInput: { template: "<input />" },
    LjSelect: pass,
    LjTabs: pass,
  };
});

const { default: Index } = await import("../Index.vue");

const CATEGORY = {
  id: "cat-1",
  name: "Culto",
  icon: "folder",
  iconType: "icon" as const,
  color: "#4CAF50",
};
const FILE = {
  id: "bg-1",
  name: "ceu.mp4",
  path: "blob:ceu",
  type: "video" as const,
  categoryId: "cat-1",
  addedAt: 1,
};

let wrapper: VueWrapper | null = null;

async function mountIndex(): Promise<VueWrapper> {
  idbGetAll.mockImplementation(async (store) => {
    if (store === DB_TABLE.BACKGROUND_PROJECTION_CATEGORIES) return [{ ...CATEGORY }];
    if (store === DB_TABLE.BACKGROUND_PROJECTION_LIBRARY) return [{ ...FILE }];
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

describe("Projeção de Fundo: categorias na lateral", () => {
  it("desligado mantém as categorias na faixa superior", async () => {
    wrapper = await mountIndex();

    expect(wrapper.find(".bg-workspace--sidebar").exists()).toBe(false);
    expect(wrapper.find(".bg-category-chips--sidebar").exists()).toBe(false);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("bar");
    expect(wrapper.find(".bg-category-chips").findComponent(CategoryChipsBar).exists()).toBe(true);
  });

  it("ligado coloca as categorias à esquerda da grade", async () => {
    categoriesSidebarPref.value = true;
    wrapper = await mountIndex();

    expect(wrapper.find(".bg-workspace--sidebar").exists()).toBe(true);
    expect(wrapper.find(".bg-category-chips--sidebar").exists()).toBe(true);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("sidebar");
    expect(wrapper.find(".bg-grid").exists()).toBe(true);
  });

  it("a opção fica no modal de categorias e aplica a lateral ao ativá-la", async () => {
    wrapper = await mountIndex();
    const dialog = wrapper.findComponent({ name: "CategoryManagerDialog" });
    expect(dialog.props("categoriesSidebar")).toBe(false);

    dialog.vm.$emit("update:categoriesSidebar", true);
    await nextTick();
    await flushPromises();

    expect(userdataSet).toHaveBeenCalledWith(
      "modules.background_projection.categories_sidebar",
      true
    );
    expect(wrapper.findComponent({ name: "CategoryManagerDialog" }).props("categoriesSidebar")).toBe(
      true
    );
    expect(wrapper.find(".bg-workspace--sidebar").exists()).toBe(true);
  });

  it("em janela estreita volta para a faixa superior sem perder a preferência", async () => {
    categoriesSidebarPref.value = true;
    wrapper = await mountIndex();
    expect(wrapper.find(".bg-workspace--sidebar").exists()).toBe(true);

    window.innerWidth = 800;
    window.dispatchEvent(new Event("resize"));
    await nextTick();

    expect(wrapper.find(".bg-workspace--sidebar").exists()).toBe(false);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("bar");
    expect(categoriesSidebarPref.value).toBe(true);
  });
});
