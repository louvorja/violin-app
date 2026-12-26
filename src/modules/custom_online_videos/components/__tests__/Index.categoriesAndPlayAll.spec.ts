import { mount } from "@vue/test-utils";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { DB_TABLE } from "@/constants/DbTables";

const draggingId = ref<string | null>(null);
const dropTargetId = ref<string | null>(null);
const playOnlineVideoSequence = vi.fn();
const idbPut = vi.fn(async () => {});
const snackbarShow = vi.fn();
const snackbarSuccess = vi.fn();
const snackbarError = vi.fn();
const alertError = vi.fn();
// O palco de verdade muda de época a cada abertura e a cada fechamento, venha de onde vier.
const stageEpoch = ref(0);
const openYouTube = vi.fn(async () => {
  stageEpoch.value++;
  return true;
});
const closeMedia = vi.fn(() => {
  stageEpoch.value++;
});
const viewModePref = ref<string>("grid");
const categoriesSidebarPref = ref(false);
const downloadState = vi.fn(() => "none");
const exportFile = vi.fn(async () => ({ ok: true, path: "/tmp/video.mp4" }));

const savedVideos = [
  {
    id: "v1",
    name: "Louvor A",
    url: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    createdAt: "2026-01-02T00:00:00Z",
    categoryId: "cat-1",
  },
  {
    id: "v2",
    name: "Louvor B",
    url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
    createdAt: "2026-01-01T00:00:00Z",
    categoryId: "cat-2",
  },
];

const savedCategories = [
  { id: "cat-1", name: "Louvores", icon: "music", iconType: "icon", color: "#3498db" },
  { id: "cat-2", name: "Sermões", icon: "book", iconType: "icon", color: "#9b59b6" },
];

vi.mock("@/composables/useCategoryDrag", () => ({
  useCategoryDrag: () => ({
    draggingId,
    dropTargetId,
    touchGhost: ref(null),
    shouldSuppressClick: () => false,
    shouldSuppressCategoryClick: () => false,
    onCardDragStart: vi.fn(),
    onCardDragEnd: vi.fn(),
    onCategoryDragOver: vi.fn(),
    onCategoryDragLeave: vi.fn(),
    onCategoryDrop: vi.fn(),
    onCardTouchStart: vi.fn(),
  }),
}));

vi.mock("@/modules/musics/composables/usePlaylistPlayback", () => ({
  usePlaylistPlayback: () => ({
    currentSong: ref(null),
    playOnlineVideoSequence,
  }),
}));

vi.mock("@/composables/useOnlineVideoDownloads", () => ({
  useOnlineVideoDownloads: () => ({
    available: false,
    adopt: vi.fn(),
    remove: vi.fn(),
    stateOf: downloadState,
  }),
}));

vi.mock("@/helpers/OnlineVideo", () => ({
  fetchYoutubeTitle: vi.fn(),
  prepare: vi.fn(),
  exportFile,
}));

vi.mock("@/helpers/Http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/helpers/Http")>();
  return {
    ...actual,
    fetchWithTimeout: vi.fn(async () => ({ ok: false })),
  };
});

vi.mock("@/composables/useBroadcastListener", () => ({
  useBroadcastListener: vi.fn(),
}));

vi.mock("@/composables/useMedia", () => ({
  default: { openYouTube, close: closeMedia, stageEpoch: () => stageEpoch.value },
}));

vi.mock("@/helpers/IndexedDB", () => ({
  default: {
    getAll: vi.fn(async (table: string) => {
      if (table === DB_TABLE.CUSTOM_ONLINE_VIDEOS) return savedVideos.map((v) => ({ ...v }));
      if (table === DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES)
        return savedCategories.map((c) => ({ ...c }));
      return [];
    }),
    get: vi.fn(async () => undefined),
    put: idbPut,
    del: vi.fn(),
  },
}));

vi.mock("@/helpers/Alert", () => ({
  default: { error: alertError, confirm: vi.fn(async () => false) },
}));

vi.mock("@/helpers/Snackbar", () => ({
  default: { show: snackbarShow, success: snackbarSuccess, error: snackbarError },
}));

vi.mock("@/helpers/UserData", () => ({
  default: {
    get: (key: string, fallback?: unknown) =>
      key === "options.online_video_view_mode"
        ? viewModePref.value
        : key === "modules.custom_online_videos.categories_sidebar"
          ? categoriesSidebarPref.value
          : fallback,
  },
}));

const { default: Index } = await import("../Index.vue");
const { default: CategoryChipsBar } = await import("@/components/CategoryChipsBar.vue");

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

function mountView() {
  return mount(Index, {
    global: {
      stubs: {
        ModuleContainer: {
          template: '<div><slot name="header" /><slot /></div>',
          methods: {
            tm: (key: string) => key,
            t: (key: string) => key,
          },
        },
        OnlineVideoDownloadsBar: { template: "<div />" },
        OnlineVideoDownload: { template: "<div />" },
        OnlineVideoDownloadBadge: { template: "<div />" },
        CategoryDragGhost: { template: "<div />" },
        CategoryManagerDialog: { template: "<div />" },
        CategoryItemIcon: { template: "<div />" },
        CategoryChip: {
          props: ["categoryId", "name", "active", "count", "showPlay", "playLabel"],
          emits: ["select", "play", "add", "edit"],
          template:
            '<button class="stub-chip" :data-cat="categoryId" @click="$emit(\'select\')" @dblclick="$emit(\'play\')">{{ name }} ({{ count }})</button>',
        },
        LjMenu: {
          props: ["items"],
          template: `<div class="stub-menu">
            <slot name="trigger" />
            <template v-for="(item, idx) in items" :key="idx">
              <span
                v-if="!item.separator"
                class="stub-menu-item"
                :data-label="item.label"
                :data-disabled="item.disabled ? 'true' : undefined"
                @click="item.action && item.action()"
              >{{ item.label }}</span>
              <template v-if="item.children">
                <span
                  v-for="(child, ci) in item.children"
                  :key="'c' + ci"
                  class="stub-submenu-item"
                  :data-label="child.label"
                  @click="child.action && child.action()"
                >{{ child.label }}</span>
              </template>
            </template>
          </div>`,
        },
        LjButton: {
          props: ["disabled"],
          emits: ["click"],
          template: '<button :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>',
        },
        LjCard: {
          emits: ["click"],
          template: '<div class="stub-card" @click="$emit(\'click\', $event)"><slot /></div>',
        },
        LjDialog: {
          props: ["modelValue"],
          template: '<div v-if="modelValue" class="stub-dialog"><slot /><slot name="footer" /></div>',
        },
        LjEmpty: { template: "<div />" },
        LjField: { template: '<div class="stub-field"><slot /></div>' },
        LjIcon: { template: "<span />" },
        LjInput: {
          props: ["modelValue", "placeholder"],
          emits: ["update:modelValue", "keydown"],
          template:
            '<input class="stub-input" :value="modelValue" :placeholder="placeholder" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
        LjSelect: { template: "<select />" },
      },
    },
  });
}

describe("custom_online_videos — categorias visíveis e Tocar Todas (#51, #67)", () => {
  beforeEach(() => {
    draggingId.value = null;
    dropTargetId.value = null;
    playOnlineVideoSequence.mockClear();
    idbPut.mockClear();
    alertError.mockClear();
    snackbarShow.mockClear();
    snackbarSuccess.mockClear();
    snackbarError.mockClear();
    viewModePref.value = "grid";
    categoriesSidebarPref.value = false;
    downloadState.mockReset().mockReturnValue("none");
    exportFile.mockClear();
  });

  it("mantém chips de categoria fora da área rolável e destaca o cabeçalho ao arrastar (#51)", async () => {
    const wrapper = mountView();
    await flush();

    const chips = wrapper.find(".cv-chips");
    const scroll = wrapper.find(".cv-scroll");
    expect(chips.exists()).toBe(true);
    expect(scroll.exists()).toBe(true);
    expect(scroll.element.contains(chips.element)).toBe(false);
    expect(chips.classes()).not.toContain("cv-chips--dragging");
    expect(wrapper.find(".cv-workspace--sidebar").exists()).toBe(false);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("bar");

    draggingId.value = "v1";
    await flush();

    expect(wrapper.find(".cv-chips").classes()).toContain("cv-chips--dragging");
    expect(wrapper.find(".cv-chips-drag-hint").exists()).toBe(true);
  });

  it("categorias na lateral ficam à esquerda da lista e continuam aceitando arraste", async () => {
    categoriesSidebarPref.value = true;
    const wrapper = mountView();
    await flush();

    expect(wrapper.find(".cv-workspace--sidebar").exists()).toBe(true);
    expect(wrapper.find(".cv-chips--sidebar").exists()).toBe(true);
    expect(wrapper.findComponent(CategoryChipsBar).props("layout")).toBe("sidebar");
    const workspace = wrapper.find(".cv-workspace").element;
    const children = Array.from(workspace.children);
    expect(children.indexOf(wrapper.find(".cv-chips").element)).toBeLessThan(
      children.indexOf(wrapper.find(".cv-scroll").element)
    );

    draggingId.value = "v1";
    await flush();
    expect(wrapper.find(".cv-chips--dragging").exists()).toBe(true);
    expect(wrapper.find(".cv-chips-drag-hint").exists()).toBe(true);
  });

  it("permite mover vídeo para outra categoria pelo submenu do botão de opções (#51)", async () => {
    const wrapper = mountView();
    await flush();

    const targetItem = wrapper
      .findAll(".stub-submenu-item")
      .find((el) => el.attributes("data-label") === "Sermões");
    expect(targetItem).toBeDefined();

    await targetItem!.trigger("click");
    await flush();

    expect(idbPut).toHaveBeenCalledWith(
      DB_TABLE.CUSTOM_ONLINE_VIDEOS,
      expect.objectContaining({ id: "v1", categoryId: "cat-2" })
    );
    expect(snackbarShow).toHaveBeenCalled();
  });

  it("menu do card: exportar, excluir e só então o submenu de categorias", async () => {
    const wrapper = mountView();
    await flush();

    const firstCard = wrapper.findAll(".stub-card")[0];
    const labels = firstCard
      .findAll(".stub-menu-item")
      .map((el) => el.attributes("data-label"));
    expect(labels).toEqual([
      "actions.export",
      "delete",
      "move_to_category",
      "manage_categories",
    ]);
    // As categorias ficam dentro do submenu, não soltas no menu.
    const submenu = firstCard
      .findAll(".stub-submenu-item")
      .map((el) => el.attributes("data-label"));
    expect(submenu).toEqual(["uncategorized", "Louvores", "Sermões"]);
  });

  it("excluir saiu do card: a ação vive só no menu", async () => {
    const wrapper = mountView();
    await flush();

    const first = wrapper.find(".cv-grid-card");
    expect(first.exists()).toBe(true);
    expect(first.findAll('[aria-label="delete"]')).toHaveLength(0);
  });

  it("exportar fica desabilitado até o vídeo estar baixado", async () => {
    const wrapper = mountView();
    await flush();

    const exportItem = wrapper
      .findAll(".stub-menu-item")
      .find((el) => el.attributes("data-label") === "actions.export");
    expect(exportItem?.attributes("data-disabled")).toBe("true");
  });

  it("com o vídeo baixado, exportar chama o helper com o ID e o nome", async () => {
    downloadState.mockReturnValue("downloaded");
    const wrapper = mountView();
    await flush();

    const exportItem = wrapper
      .findAll(".stub-menu-item")
      .find((el) => el.attributes("data-label") === "actions.export");
    expect(exportItem?.attributes("data-disabled")).toBeUndefined();

    await exportItem!.trigger("click");
    await flush();

    expect(exportFile).toHaveBeenCalledWith("aaaaaaaaaaa", "Louvor A");
    expect(snackbarSuccess).toHaveBeenCalled();
  });

  it("reproduz todas filtradas por categoria ou geral e reproduz categoria direta (#67)", async () => {
    const wrapper = mountView();
    await flush();

    const playAllBtn = wrapper.find(".cv-chips-play-all");
    expect(playAllBtn.exists()).toBe(true);
    await playAllBtn.trigger("click");

    expect(playOnlineVideoSequence).toHaveBeenCalledWith(
      "title",
      expect.arrayContaining([
        expect.objectContaining({ itemKey: "v1", videoId: "aaaaaaaaaaa" }),
        expect.objectContaining({ itemKey: "v2", videoId: "bbbbbbbbbbb" }),
      ])
    );

    playOnlineVideoSequence.mockClear();
    // Desseleciona cat-2 para filtrar só cat-1 ("Louvores")
    await wrapper.find('.stub-chip[data-cat="cat-2"]').trigger("click");
    await flush();
    await wrapper.find(".cv-chips-play-all").trigger("click");

    expect(playOnlineVideoSequence).toHaveBeenCalledWith("Louvores", [
      expect.objectContaining({ itemKey: "v1", videoId: "aaaaaaaaaaa" }),
    ]);

    playOnlineVideoSequence.mockClear();
    // Play direto de uma categoria via evento @play no chip
    await wrapper.find('.stub-chip[data-cat="cat-2"]').trigger("dblclick");
    expect(playOnlineVideoSequence).toHaveBeenCalledWith("Sermões", [
      expect.objectContaining({ itemKey: "v2", videoId: "bbbbbbbbbbb" }),
    ]);
  });

  it("filtra pela busca no cabeçalho e exibe Parar Projeção ao lado de Tocar Todas apenas durante projeção", async () => {
    const wrapper = mountView();
    await flush();

    const searchInput = wrapper.find(".cv-search-input");
    expect(searchInput.exists()).toBe(true);
    expect(wrapper.find(".cv-header-stop").exists()).toBe(false);
    expect(wrapper.find(".cv-header-actions .cv-chips-play-all").exists()).toBe(true);

    await searchInput.setValue("Sermões");
    await flush();
    expect(wrapper.findAll(".cv-grid-card")).toHaveLength(1);
    expect(wrapper.find(".cv-chips-play-all").text()).toContain("(1)");
    expect(wrapper.find(".cv-search-clear").exists()).toBe(true);

    await wrapper.find(".cv-search-clear").trigger("click");
    await flush();
    expect(wrapper.findAll(".cv-grid-card")).toHaveLength(2);
    expect(wrapper.find(".cv-chips-play-all").text()).toContain("(2)");

    await wrapper.find(".stub-card").trigger("click");
    await flush();
    const stopBtn = wrapper.find(".cv-header-actions .cv-header-stop");
    expect(stopBtn.exists()).toBe(true);

    await stopBtn.trigger("click");
    await flush();
    expect(wrapper.find(".cv-header-stop").exists()).toBe(false);
  });

  it("impede duplicar vídeo ao adicionar a mesma URL do YouTube em formato diferente", async () => {
    const wrapper = mountView();
    await flush();

    expect(wrapper.findAll(".cv-grid-card")).toHaveLength(2);
    await wrapper.find(".stub-chip").trigger("dblclick"); // no-op to keep ts happy if needed
    // Abre dialog de adição clicando no botão "+" dentro da barra de categorias
    const vm = wrapper.vm as unknown as { openAdd: () => void };
    vm.openAdd();
    await flush();

    const urlInput = wrapper.find(".stub-dialog .stub-input");
    expect(urlInput.exists()).toBe(true);
    await urlInput.setValue("https://youtu.be/aaaaaaaaaaa");
    await flush();

    const saveBtn = wrapper
      .findAll(".stub-dialog button")
      .find((b) => b.text().includes("save"));
    expect(saveBtn).toBeDefined();
    await saveBtn!.trigger("click");
    await flush();

    expect(alertError).toHaveBeenCalledWith({
      text: "modules.custom_online_videos.duplicate_video",
    });
    expect(idbPut).not.toHaveBeenCalled();
    expect(wrapper.findAll(".cv-grid-card")).toHaveLength(2);
  });

  it("o Parar Projeção some quando o vídeo avulso é fechado pelo player (#83)", async () => {
    const wrapper = mountView();
    await flush();
    const stopButton = () => wrapper.findAll("button").find((b) => b.text() === "stop");

    expect(stopButton()).toBeUndefined();
    await wrapper.find(".cv-grid-card").trigger("click");
    await flush();
    expect(stopButton()).toBeDefined();
    expect(wrapper.find(".cv-grid-card--active").exists()).toBe(true);

    // O "X" do player fecha a mídia sem passar por esta tela.
    closeMedia();
    await flush();

    expect(stopButton()).toBeUndefined();
    expect(wrapper.find(".cv-grid-card--active").exists()).toBe(false);
  });

  it("o Parar Projeção desta tela fecha a mídia e some", async () => {
    const wrapper = mountView();
    await flush();
    const stopButton = () => wrapper.findAll("button").find((b) => b.text() === "stop");
    closeMedia.mockClear();

    await wrapper.find(".cv-grid-card").trigger("click");
    await flush();
    await stopButton()!.trigger("click");
    await flush();

    expect(closeMedia).toHaveBeenCalledWith(true);
    expect(stopButton()).toBeUndefined();
  });

  it("alterna entre miniatura e lista conforme preferência global em Configurações", async () => {
    const wrapper = mountView();
    await flush();

    expect(wrapper.find(".cv-grid").exists()).toBe(true);
    expect(wrapper.find(".cv-list").exists()).toBe(false);

    viewModePref.value = "list";
    await flush();

    expect(wrapper.find(".cv-list").exists()).toBe(true);
    expect(wrapper.find(".cv-grid").exists()).toBe(false);
    expect(wrapper.findAll(".cv-list-item")).toHaveLength(2);
  });
});
