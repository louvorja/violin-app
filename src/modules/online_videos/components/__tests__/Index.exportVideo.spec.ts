import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import { ref } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import pt from "@/lang/pt.json";
import es from "@/lang/es.json";
import ptModule from "../../lang/pt.json";

/**
 * Vídeos On-line: o botão direito no card do vídeo abre o menu com
 * "Exportar vídeo" — o arquivo que o yt-dlp já baixou vai para onde o operador
 * escolher. Canal e playlist não têm arquivo, então não recebem menu.
 *
 * A interação do menu (abrir no botão direito, submenu) é do primitivo
 * `LjContextMenu`; aqui o que se afirma é a ligação: itens certos, desabilitado
 * enquanto não há download e a ação chamando o helper com ID e título.
 */
const downloadState = vi.fn(() => "none");
const exportFile = vi.fn(
  async (_id?: string, _name?: string): Promise<{ ok: boolean; path?: string; error?: string }> => ({
    ok: true,
    path: "/tmp/video.mp4",
  })
);
const snackbarSuccess = vi.fn();
const snackbarError = vi.fn();

const catalog = {
  channels: [{ channel_id: "ch-1", title: "Canal A", custom_url: "@canal-a" }],
  playlists: [{ playlist_id: "pl-1", channel_id: "ch-1", title: "Playlist A" }],
  videos: [
    {
      video_id: "aaaaaaaaaaa",
      playlist_id: "pl-1",
      title: "Louvor A",
      thumbnail: "",
      sequence: 1,
    },
    { video_id: "bbbbbbbbbbb", playlist_id: "pl-1", title: "Louvor B", sequence: 2 },
  ],
};

vi.mock("@/helpers/Database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/helpers/Database")>()),
  default: { get: vi.fn(async () => catalog) },
}));

vi.mock("@/helpers/UserData", () => ({
  default: { get: (_key: string, fallback?: unknown) => fallback, set: vi.fn() },
}));

vi.mock("@/composables/useOnlineVideoDownloads", () => ({
  useOnlineVideoDownloads: () => ({
    available: false,
    stateOf: downloadState,
    refresh: vi.fn(async () => {}),
  }),
}));

vi.mock("@/composables/useOnlineVideoStage", () => ({
  useOnlineVideoStage: () => ({
    projectingId: ref<string | null>(null),
    project: vi.fn(async () => {}),
    stop: vi.fn(),
  }),
}));

vi.mock("@/modules/musics/composables/usePlaylistPlayback", () => ({
  usePlaylistPlayback: () => ({
    currentSong: ref(null),
    playOnlineVideoSequence: vi.fn(),
  }),
}));

vi.mock("@/composables/useMedia", () => ({
  default: { openYouTube: vi.fn(async () => {}) },
}));

vi.mock("@/helpers/OnlineVideo", () => ({
  prepare: vi.fn(),
  exportFile,
}));

vi.mock("@/helpers/Snackbar", () => ({
  default: { success: snackbarSuccess, error: snackbarError, show: vi.fn() },
}));

vi.mock("@/composables/useBroadcastListener", () => ({
  useBroadcastListener: vi.fn(),
}));

const { default: Index } = await import("../Index.vue");

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 10));
};

async function mountWithSearch(term = "Louvor"): Promise<VueWrapper> {
  const i18n = createI18n({
    legacy: false,
    locale: "pt",
    fallbackLocale: "pt",
    messages: { pt, es },
    missingWarn: true,
    fallbackWarn: false,
  });
  // As traduções do módulo entram em tempo de execução; no teste, entram aqui.
  i18n.global.mergeLocaleMessage("pt", { modules: { online_videos: ptModule } });
  const wrapper = mount(Index, {
    global: {
      plugins: [i18n],
      stubs: {
        ModuleContainer: {
          template: '<div><slot name="header" /><slot /></div>',
          methods: { tm: (key: string) => key, t: (key: string) => key },
        },
        OnlineVideoCard: {
          props: ["entity", "variant"],
          template: '<div class="stub-ovcard">{{ entity.title }}</div>',
        },
        LjContextMenu: {
          props: ["items"],
          template: `<div class="stub-ctx">
            <slot />
            <button
              v-for="(item, idx) in items"
              :key="idx"
              class="stub-ctx-item"
              :data-label="item.label"
              :data-disabled="item.disabled ? 'true' : undefined"
              @click="item.action && item.action()"
            >{{ item.label }}</button>
          </div>`,
        },
      },
    },
  });
  await flush();
  await wrapper.find(".ov-search-input").setValue(term);
  await flush();
  return wrapper as unknown as VueWrapper;
}

beforeEach(() => {
  downloadState.mockReset().mockReturnValue("none");
  exportFile.mockClear();
  snackbarSuccess.mockClear();
  snackbarError.mockClear();
});

describe("online_videos — exportar o vídeo baixado pelo botão direito", () => {
  it("cada vídeo dos resultados tem o menu com exportar", async () => {
    const wrapper = await mountWithSearch();

    expect(wrapper.findAll(".stub-ovcard")).toHaveLength(2);
    expect(wrapper.findAll(".stub-ctx")).toHaveLength(2);

    const items = wrapper
      .findAll(".stub-ctx-item")
      .map((el) => el.attributes("data-label"))
      .filter((label, index, all) => all.indexOf(label) === index);
    expect(items).toEqual([pt.actions.export]);
  });

  it("exportar fica desabilitado enquanto o vídeo não foi baixado", async () => {
    const wrapper = await mountWithSearch();

    const first = wrapper.findAll(".stub-ctx-item")[0];
    expect(first.attributes("data-disabled")).toBe("true");
  });

  it("com o vídeo baixado, exportar chama o helper com ID e título", async () => {
    downloadState.mockReturnValue("downloaded");
    const wrapper = await mountWithSearch();

    const first = wrapper.findAll(".stub-ctx-item")[0];
    expect(first.attributes("data-disabled")).toBeUndefined();

    await first.trigger("click");
    await flush();

    expect(exportFile).toHaveBeenCalledWith("aaaaaaaaaaa", "Louvor A");
    expect(snackbarSuccess).toHaveBeenCalled();
  });

  it("erro de exportação avisa, mas cancelar no diálogo fica em silêncio", async () => {
    downloadState.mockReturnValue("downloaded");
    const wrapper = await mountWithSearch();
    const first = wrapper.findAll(".stub-ctx-item")[0];

    exportFile.mockResolvedValueOnce({ ok: false, error: "copy_failed" });
    await first.trigger("click");
    await flush();
    expect(snackbarError).toHaveBeenCalled();

    snackbarError.mockClear();
    exportFile.mockResolvedValueOnce({ ok: false, error: "cancelled" });
    await first.trigger("click");
    await flush();
    expect(snackbarError).not.toHaveBeenCalled();
  });
});
