/**
 * Ações por linha de música: o menu do botão de opções e o do botão direito na
 * linha oferecem as mesmas opções, e a exportação `.slja` abre a escolha do
 * áudio (cantado, playback, só letra, as duas faixas).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, nextTick, ref } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { mountUi } from "@/components/ui/__tests__/mountUi";
import pt from "@/lang/pt.json";

const h = vi.hoisted(() => ({
  exportMusicSlja: vi.fn(
    async (): Promise<{ files: string[]; missingImages: string[] }> => ({
      files: ["Musica.slja"],
      missingImages: [],
    })
  ),
  executeMusic: vi.fn(),
  hydrate: vi.fn(),
  snackbar: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn(), show: vi.fn() },
}));

vi.mock("@/composables/useViewport", () => ({ useViewport: () => ({ width: ref(1200) }) }));
vi.mock("@/composables/useRowReveal", () => ({ useRowReveal: () => ref(true) }));
vi.mock("@/helpers/Favorites", () => ({ default: { isFavorite: () => false, toggle: vi.fn() } }));
vi.mock("@/helpers/Liturgy", () => ({ default: { addMusic: vi.fn() } }));
vi.mock("@/composables/useMedia", () => ({ default: { openLyric: vi.fn() } }));
vi.mock("@/helpers/MusicExecution", () => ({ executeMusic: h.executeMusic }));
vi.mock("@/helpers/Snackbar", () => ({ default: h.snackbar }));
vi.mock("@/modules/musics/composables/usePlaylists", () => ({
  usePlaylists: () => ({
    playlists: ref([]),
    addSong: vi.fn(),
    isSongInPlaylist: () => false,
    hydrate: h.hydrate,
  }),
}));
vi.mock("@/helpers/MusicSljaExport", () => ({ exportMusicSlja: h.exportMusicSlja }));

const { default: MusicMenuTable } = await import("@/components/MusicMenuTable.vue");

const Host = defineComponent({
  components: { MusicMenuTable },
  props: {
    hasAudio: { type: Boolean, default: true },
    hasPlayback: { type: Boolean, default: true },
    customSongId: { type: String, default: "" },
  },
  template: `
    <table>
      <tbody>
        <tr>
          <td>
            <MusicMenuTable
              :id_music="7"
              name="Louvor Teste"
              :has-audio="hasAudio"
              :has_instrumental_music="hasPlayback"
              :custom-song-id="customSongId"
              :defer-quick-actions="false"
            />
          </td>
        </tr>
      </tbody>
    </table>
  `,
});

/** Favoritos, Histórico e Coletâneas usam linha em `<div>` — não `<tr>`. */
const HostList = defineComponent({
  components: { MusicMenuTable },
  template: `
    <div class="lj-music-row" role="listitem">
      <div class="row-actions">
        <MusicMenuTable
          :id_music="7"
          name="Louvor Teste"
          :has_instrumental_music="true"
          :defer-quick-actions="false"
        />
      </div>
    </div>
  `,
});

const wrappers: VueWrapper[] = [];

afterEach(() => {
  while (wrappers.length) wrappers.pop()!.unmount();
  document.body.innerHTML = "";
});

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

const DIALOG_STUBS = {
  LjButton: {
    props: ["title", "icon", "disabled"],
    emits: ["click"],
    template:
      '<button type="button" :title="title" :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>',
  },
  LjIcon: { template: '<span class="stub-icon" />' },
  LjDialog: {
    props: ["modelValue", "title"],
    template: '<div v-if="modelValue" class="stub-dialog"><slot /><slot name="footer" /></div>',
  },
};

function mountRow(props: Record<string, unknown> = {}): VueWrapper {
  const wrapper = mountUi(Host, {
    attachTo: document.body,
    props,
    global: { stubs: DIALOG_STUBS },
  });
  wrappers.push(wrapper as unknown as VueWrapper);
  return wrapper as unknown as VueWrapper;
}

const menuitems = () => Array.from(document.querySelectorAll('[role="menuitem"]'));
const byText = (text: string) => menuitems().find((el) => el.textContent?.includes(text));

const rightClickRow = async (wrapper: VueWrapper) => {
  wrapper
    .find("tr")
    .element.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 30 })
    );
  await flush();
};

beforeEach(() => {
  h.exportMusicSlja.mockClear();
  h.snackbar.info.mockClear();
  h.snackbar.success.mockClear();
  h.snackbar.warning.mockClear();
  h.snackbar.error.mockClear();
  h.executeMusic.mockClear();
});

describe("MusicMenuTable — botão direito na linha", () => {
  it("abre o mesmo menu do botão de opções, com a exportação", async () => {
    const wrapper = mountRow();
    await rightClickRow(wrapper);

    expect(byText("Exportar .slja")).toBeTruthy();
    // Os grupos do menu também vieram (submenu "Executar").
    expect(byText(pt.components.music_menu.execute)).toBeTruthy();
  });

  it("abre com um clique e fecha ao perder o foco", async () => {
    const wrapper = mountRow();
    await rightClickRow(wrapper);
    expect(menuitems().length).toBeGreaterThan(0);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();
    expect(menuitems()).toHaveLength(0);
  });

  it("funciona na linha em <div> (Favoritos, Histórico, Coletâneas)", async () => {
    const wrapper = mountUi(HostList, {
      attachTo: document.body,
      global: { stubs: DIALOG_STUBS },
    }) as unknown as VueWrapper;
    wrappers.push(wrapper);
    await flush();

    wrapper
      .find(".lj-music-row")
      .element.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 8, clientY: 9 })
      );
    await flush();

    expect(byText("Exportar .slja")).toBeTruthy();
  });

  it("abre a escolha do áudio e exporta o pacote com a opção escolhida", async () => {
    const wrapper = mountRow();
    await rightClickRow(wrapper);

    byText("Exportar .slja")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    expect(wrapper.find(".stub-dialog").exists()).toBe(true);
    for (const kind of ["sung", "playback", "lyrics", "both"]) {
      expect(wrapper.find(`[data-testid="mmt-export-${kind}"]`).exists()).toBe(true);
    }

    await wrapper.find('[data-testid="mmt-export-lyrics"]').trigger("click");
    await flush();

    expect(h.exportMusicSlja).toHaveBeenCalledWith(
      expect.objectContaining({ id_music: 7, name: "Louvor Teste" }),
      "lyrics"
    );
    expect(h.snackbar.success).toHaveBeenCalled();
  });

  it("desabilita as faixas que a música não tem", async () => {
    const wrapper = mountRow({ hasAudio: false, hasPlayback: false });
    await rightClickRow(wrapper);
    byText("Exportar .slja")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    const enabled = (kind: string) =>
      !((wrapper.find(`[data-testid="mmt-export-${kind}"]`).element as HTMLButtonElement).disabled);
    expect(enabled("sung")).toBe(false);
    expect(enabled("playback")).toBe(false);
    expect(enabled("both")).toBe(false);
    expect(enabled("lyrics")).toBe(true);
  });

  it("avisa quando o pacote saiu sem a imagem de fundo", async () => {
    h.exportMusicSlja.mockResolvedValueOnce({ files: ["x.slja"], missingImages: ["https://x/img.jpg"] });
    const wrapper = mountRow();
    await rightClickRow(wrapper);
    byText("Exportar .slja")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
    await wrapper.find('[data-testid="mmt-export-sung"]').trigger("click");
    await flush();

    expect(h.snackbar.warning).toHaveBeenCalled();
    expect(h.snackbar.success).not.toHaveBeenCalled();
  });

  it("falha da exportação avisa na snackbar", async () => {
    h.exportMusicSlja.mockRejectedValueOnce(new Error("no_playback"));
    const wrapper = mountRow();
    await rightClickRow(wrapper);
    byText("Exportar .slja")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
    await wrapper.find('[data-testid="mmt-export-playback"]').trigger("click");
    await flush();

    expect(h.snackbar.error).toHaveBeenCalledWith(
      pt.components.music_menu.export_no_playback
    );
    expect(h.snackbar.success).not.toHaveBeenCalled();
  });

  it("distingue o cantado ausente do playback ausente", async () => {
    h.exportMusicSlja.mockRejectedValueOnce(new Error("no_audio"));
    const wrapper = mountRow();
    await rightClickRow(wrapper);
    byText("Exportar .slja")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
    await wrapper.find('[data-testid="mmt-export-sung"]').trigger("click");
    await flush();

    expect(h.snackbar.error).toHaveBeenCalledWith(
      pt.components.music_menu.export_no_audio
    );
  });
});
