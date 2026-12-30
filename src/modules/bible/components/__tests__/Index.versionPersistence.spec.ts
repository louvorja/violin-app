import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { ref } from "vue";
import { mountUi } from "@/components/ui/__tests__/mountUi";

const selectedVersion = ref<number | null>(null);
const userdataSet = vi.fn((key: string, value: unknown) => {
  if (key === "modules.bible.selected_version" && typeof value === "number") {
    selectedVersion.value = value;
  }
});
const appDataStore = new Map<string, unknown>();
const appDataSet = vi.fn((key: string, value: unknown) => {
  appDataStore.set(key, value);
});
const databaseGet = vi.fn(async (_key: string): Promise<unknown> => null);

const VERSIONS = [
  { id_bible_version: 1, name: "Almeida Corrigida Fiel", abbreviation: "ACF" },
  { id_bible_version: 2, name: "Almeida Revista e Atualizada", abbreviation: "ARA" },
];
const BOOKS = [
  { id_bible_book: 1, name: "Gênesis", abbreviation: "Gn", chapters: 2, color: "#4caf50" },
  { id_bible_book: 2, name: "Êxodo", abbreviation: "Êx", chapters: 1, color: "#2196f3" },
];

vi.mock("@/helpers/Platform", () => ({
  default: { isDesktop: false, isMac: false, isWeb: true },
}));
vi.mock("@/helpers/UserData", () => ({
  default: {
    get: (key: string, fallback?: unknown) =>
      key === "modules.bible.selected_version" ? selectedVersion.value : fallback,
    set: (key: string, value: unknown) => userdataSet(key, value),
  },
}));
vi.mock("@/helpers/AppData", () => ({
  default: {
    get: (key: string, fallback?: unknown) =>
      appDataStore.has(key) ? appDataStore.get(key) : fallback,
    set: (key: string, value: unknown) => appDataSet(key, value),
  },
}));
vi.mock("@/helpers/Database", () => ({
  default: { get: (key: string) => databaseGet(key) },
}));
vi.mock("@/helpers/BibleDownloads", () => ({
  resolveDownloadedBibleVersions: vi.fn(async () => new Set([1, 2])),
}));
vi.mock("@/helpers/Broadcast", () => ({
  default: { send: vi.fn(), listen: () => () => {}, getLastPayload: () => null },
}));
vi.mock("@/helpers/BroadcastTypes", () => ({
  BROADCAST_TYPE: new Proxy({}, { get: (_target, key) => String(key) }),
}));
vi.mock("@/helpers/Hotkeys", () => ({
  default: { register: vi.fn(), unregister: vi.fn() },
}));
vi.mock("@/helpers/PlayerKeyboard", () => ({
  default: { hasKeys: () => false },
}));
vi.mock("@/helpers/Modules", () => ({
  default: { get: () => ({ show: true }) },
}));
vi.mock("@/helpers/ProjectionWindows", () => ({
  default: {
    openBibleWindow: vi.fn(async () => {}),
    closeBibleWindows: vi.fn(async () => {}),
    closeProjectionWindows: vi.fn(async () => {}),
  },
}));
vi.mock("@/helpers/Dom", () => ({ scrollToElement: vi.fn() }));
vi.mock("@/composables/useBroadcastListener", () => ({ useBroadcastListener: vi.fn() }));
vi.mock("@/composables/useViewport", () => ({
  useViewport: () => ({ width: ref(1400), height: ref(800) }),
}));
vi.mock("@/composables/useSyncManager", () => ({
  useSyncManager: () => ({
    ensureBibleBundle: vi.fn(async () => {}),
    bundleInstalling: ref(false),
    bundlePercent: ref(0),
    bibleRevision: ref(0),
  }),
}));
vi.mock("@/components/ModuleContainer.vue", () => ({
  default: {
    methods: {
      tm: (key: string) => key,
      t: (key: string) => key,
    },
    template: '<div><slot name="header" /><slot /><slot name="footer" /></div>',
  },
}));
vi.mock("@/modules/bible/components/Screen.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/ModuleFormatDrawer.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/BibleSpotlight.vue", () => ({
  default: {
    props: ["modelValue", "initialBuffer", "versionId"],
    template: '<div class="stub-spotlight" />',
  },
}));
vi.mock("@/components/ShortcutKeys.vue", () => ({ default: { template: "<span />" } }));
vi.mock("@/components/ui", () => {
  const pass = { template: "<span><slot /></span>" };
  return {
    LjButton: {
      props: ["disabled"],
      template: "<button :disabled='disabled'><slot /></button>",
    },
    LjCheckbox: pass,
    LjDivider: pass,
    LjIcon: pass,
    LjInput: { template: "<input />" },
    LjPopover: { template: '<span><slot name="trigger" /><slot /></span>' },
    LjProgress: pass,
    LjSkeleton: pass,
    LjSelect: {
      props: ["modelValue", "items", "itemValue", "itemLabel", "placeholder", "ariaLabel"],
      emits: ["update:modelValue"],
      template: `<select class="stub-select" :value="modelValue" @change="$emit('update:modelValue', Number($event.target.value))">
        <option v-for="item in items ?? []" :key="item[itemValue]" :value="item[itemValue]">
          {{ item[itemLabel] }}
        </option>
      </select>`,
    },
  };
});

const { default: Index } = await import("../Index.vue");

let wrapper: VueWrapper | null = null;

async function mountBible(): Promise<VueWrapper> {
  wrapper = mountUi(Index);
  await flushPromises();
  return wrapper;
}

const versionSelect = (w: VueWrapper) => w.find(".bible-header .stub-select");

beforeEach(() => {
  selectedVersion.value = null;
  userdataSet.mockClear();
  appDataSet.mockClear();
  appDataStore.clear();
  databaseGet.mockReset();
  databaseGet.mockImplementation(async (key) => {
    if (key === "pt_bible_version") return VERSIONS;
    if (key === "pt_bible_book") return BOOKS;
    if (/^bible_\d+_\d+_\d+$/.test(key)) return { "1": "No princípio Deus criou os céus." };
    return null;
  });
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("Bíblia — persistência da versão selecionada", () => {
  it("abre na versão previamente selecionada quando ela existe no catálogo", async () => {
    selectedVersion.value = 2;
    const w = await mountBible();

    expect(versionSelect(w).element).toHaveProperty("value", "2");
    expect(appDataSet).toHaveBeenCalledWith("modules.bible.data.id_bible_version", 2);
    expect(databaseGet).toHaveBeenCalledWith("bible_2_1_1");
  });

  it("sem preferência válida começa na primeira versão e persiste a escolha efetiva", async () => {
    selectedVersion.value = 999;
    const w = await mountBible();

    expect(versionSelect(w).element).toHaveProperty("value", "1");
    expect(userdataSet).toHaveBeenCalledWith("modules.bible.selected_version", 1);
    expect(databaseGet).toHaveBeenCalledWith("bible_1_1_1");
  });

  it("trocar a versão no seletor persiste a escolha e mantém a sessão sincronizada", async () => {
    const w = await mountBible();
    expect(versionSelect(w).element).toHaveProperty("value", "1");

    await versionSelect(w).setValue("2");
    await flushPromises();

    expect(userdataSet).toHaveBeenCalledWith("modules.bible.selected_version", 2);
    expect(selectedVersion.value).toBe(2);
    expect(appDataSet).toHaveBeenCalledWith("modules.bible.data.id_bible_version", 2);
    expect(versionSelect(w).element).toHaveProperty("value", "2");
    expect(databaseGet).toHaveBeenCalledWith("bible_2_1_1");
  });
});
