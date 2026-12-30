import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

vi.mock("../../composables/useFileLibrary", async () => {
  const { computed, ref } = await import("vue");
  const lib = {
    supported: true,
    entries: ref([
      {
        name: "Louvor.mp3",
        path: "/pasta/Louvor.mp3",
        isDir: false,
        ext: "mp3",
        size: 1,
        mtimeMs: 1,
      },
      {
        name: "Sermão.pdf",
        path: "/pasta/Sermão.pdf",
        isDir: false,
        ext: "pdf",
        size: 1,
        mtimeMs: 1,
      },
      { name: "Capa.jpg", path: "/pasta/Capa.jpg", isDir: false, ext: "jpg", size: 1, mtimeMs: 1 },
    ]),
    folders: ref([{ path: "/pasta", label: "Pasta" }]),
    source: ref("__all__"),
    counts: computed(() => ({ __all__: 3, __favorites__: 0, "/pasta": 3 })),
    location: ref("/pasta"),
    loading: ref(false),
    loaded: ref(true),
    missing: ref(false),
    selected: ref(null),
    hiddenCount: ref(0),
    showHidden: ref(false),
    canGoUp: computed(() => false),
    isFavorite: () => false,
    toggleFavorite: vi.fn(),
    reorderFolders: vi.fn(),
    goUp: vi.fn(),
    toggleShowHidden: vi.fn(),
    openSource: vi.fn(async () => {}),
    addFolder: vi.fn(async () => {}),
    load: vi.fn(async () => {}),
    select: vi.fn(),
    enter: vi.fn(async () => {}),
    removeFolder: vi.fn(async () => {}),
  };
  return {
    ALL: "__all__",
    FAVORITES: "__favorites__",
    fileKind: (ext: string) =>
      ext === "mp3" ? "audio" : ext === "pdf" ? "pdf" : ext === "jpg" ? "image" : null,
    readFolder: vi.fn(async () => []),
    useFileLibrary: () => lib,
  };
});

vi.mock("../../composables/useSeries", async () => {
  const { ref } = await import("vue");
  return {
    useFolderSeries: () => ({
      series: { openDialog: vi.fn() },
      dir: ref(null),
      doc: ref(null),
      progress: ref(null),
      playedOn: ref(null),
      menuFor: () => [],
    }),
  };
});

vi.mock("../../composables/useFolderItems", () => ({
  useFolderItems: () => ({ summaryOf: () => null }),
}));

vi.mock("../../composables/useMediaMeta", async () => {
  const { computed } = await import("vue");
  return {
    useMediaMeta: () => ({ meta: computed(() => new Map()), request: vi.fn() }),
  };
});

vi.mock("../../composables/useCloudFiles", () => ({
  useCloudFiles: () => ({ stateOf: () => "local", downloadAll: vi.fn() }),
}));

vi.mock("@/composables/useModuleI18n", async () => {
  const { ref } = await import("vue");
  return {
    useModuleI18n: () => ({
      t: (key: string) => key,
      tm: (key: string) => key,
      locale: ref("pt"),
    }),
  };
});

vi.mock("@/helpers/Alert", () => ({
  default: { yesno: vi.fn() },
}));

vi.mock("../FileGrid.vue", () => ({
  default: {
    name: "FileGrid",
    props: ["entries"],
    template:
      '<div class="grid-stub"><span v-for="e in entries" :key="e.path" class="grid-entry">{{ e.name }}</span></div>',
  },
}));

vi.mock("../SeriesBar.vue", () => ({
  default: { name: "SeriesBar", template: "<div />" },
}));

import LibraryFiles from "../LibraryFiles.vue";

function mountFiles() {
  return mount(LibraryFiles, {
    props: { livePath: null, returnPath: null },
    global: {
      stubs: {
        LjInput: {
          props: ["modelValue"],
          emits: ["update:modelValue"],
          template:
            '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
        LjButton: { template: '<button v-bind="$attrs"><slot /></button>' },
        LjContextMenu: { template: "<div><slot /></div>" },
        LjEmpty: true,
        LjIcon: true,
        LjTabs: true,
      },
    },
  });
}

describe("LibraryFiles — busca", () => {
  it("mostra o campo de busca e filtra os arquivos pelo nome, sem diferenciar acento ou caixa", async () => {
    const wrapper = mountFiles();
    const input = wrapper.find('[data-testid="pm-files-search"]');
    expect(input.exists()).toBe(true);

    await input.setValue("LOUVOR");
    expect(wrapper.findAll(".grid-entry").map((e) => e.text())).toEqual(["Louvor.mp3"]);

    await input.setValue("sermao");
    expect(wrapper.findAll(".grid-entry").map((e) => e.text())).toEqual(["Sermão.pdf"]);

    await input.setValue("nao existe");
    expect(wrapper.find(".grid-stub").exists()).toBe(false);
    expect(wrapper.find(".pm-files__empty").text()).toContain("library.no_search_results");
  });
});
