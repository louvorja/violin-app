import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPinia, setActivePinia } from "pinia";
import { createI18n } from "vue-i18n";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { createOverlaySlot, type OverlaySlot, type OverlaySurface } from "@/types/Overlay";
import OverlayRenderer from "../OverlayRenderer.vue";

const stored = vi.hoisted(() => ({ slots: [] as unknown[] }));
const surfaceOf = vi.hoisted(() => ({
  resolve: async (_feature: string): Promise<"projection" | "return"> => "projection",
}));

vi.mock("@/helpers/Overlay", () => ({
  readAllSlots: async () => stored.slots,
  getImage: async () => null,
  resolveImageUrl: () => "",
}));

vi.mock("@/helpers/OverlaySurface", () => ({
  overlaySurfaceOfFeature: (feature: string) => surfaceOf.resolve(feature),
}));

const i18n = createI18n({ legacy: false, locale: "pt", messages: { pt: {} } });

/**
 * O relógio marcado só para o retorno aparecia no telão a cada louvor
 * projetado: as caixas de visibilidade eram gravadas, mas nenhuma tela as lia.
 */
describe("OverlayRenderer: cada tela mostra só o que foi marcado para ela", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    $userdata.set(KEYS.MODULES.OVERLAY.ENABLED, true);
  });

  afterEach(() => {
    stored.slots = [];
    surfaceOf.resolve = async () => "projection";
  });

  const relogio = () =>
    createOverlaySlot({
      id: "relogio",
      content: "19:38",
      show_on_projection: false,
      show_on_return: true,
    });
  const logo = () => createOverlaySlot({ id: "logo", content: "Logo", order: 1 });
  const live = () =>
    createOverlaySlot({ id: "live", content: "Ao vivo", order: 2, show_on_obs: true });

  async function idsOn(props: { surface: OverlaySurface; feature?: string }, slots: OverlaySlot[]) {
    stored.slots = slots;
    const wrapper = mount(OverlayRenderer, { props, global: { plugins: [i18n] } });
    await flushPromises();
    const ids = wrapper.findAll("[data-slot-id]").map((el) => el.attributes("data-slot-id"));
    wrapper.unmount();
    return ids;
  }

  it("projeção não mostra o que está desmarcado para ela", async () => {
    expect(await idsOn({ surface: "projection" }, [relogio(), logo(), live()])).toEqual([
      "logo",
      "live",
    ]);
  });

  it("retorno mostra o relógio marcado só para ele", async () => {
    expect(await idsOn({ surface: "return" }, [relogio(), logo(), live()])).toEqual([
      "relogio",
      "logo",
      "live",
    ]);
  });

  it("OBS mostra só o que foi marcado para o OBS", async () => {
    expect(await idsOn({ surface: "obs" }, [relogio(), logo(), live()])).toEqual(["live"]);
  });

  it("slot antigo sem a caixa de projeção continua na projeção", async () => {
    const antigo = logo() as Partial<OverlaySlot>;
    delete antigo.show_on_projection;
    expect(await idsOn({ surface: "projection" }, [antigo as OverlaySlot])).toEqual(["logo"]);
  });

  it("utilitário no monitor de retorno segue a caixa do retorno", async () => {
    surfaceOf.resolve = async (feature) => (feature === "message_board" ? "return" : "projection");
    expect(
      await idsOn({ surface: "projection", feature: "message_board" }, [relogio(), logo()])
    ).toEqual(["relogio", "logo"]);
  });

  it("utilitário no monitor de projeção segue a caixa da projeção", async () => {
    expect(await idsOn({ surface: "projection", feature: "timer" }, [relogio(), logo()])).toEqual([
      "logo",
    ]);
  });

  it("nada aparece enquanto o monitor do utilitário não é conhecido", async () => {
    let answer: (s: "projection" | "return") => void = () => {};
    surfaceOf.resolve = () => new Promise((r) => (answer = r));
    stored.slots = [relogio(), logo()];
    const wrapper = mount(OverlayRenderer, {
      props: { surface: "projection", feature: "clock" },
      global: { plugins: [i18n] },
    });
    await flushPromises();
    expect(wrapper.findAll("[data-slot-id]")).toHaveLength(0);

    answer("return");
    await flushPromises();
    expect(wrapper.findAll("[data-slot-id]").map((el) => el.attributes("data-slot-id"))).toEqual([
      "relogio",
      "logo",
    ]);
    wrapper.unmount();
  });
});

/** Cada janela precisa dizer qual tela ela é; uma que esqueça voltaria a mostrar tudo. */
describe("as janelas declaram a sua tela", () => {
  const EXPECTED: Record<string, string> = {
    Projection: 'surface="projection"',
    ProjectionBible: 'surface="projection"',
    BackgroundProjection: 'surface="projection"',
    FileProjection: 'surface="projection"',
    ModuleProjection: 'surface="projection" :feature="moduleId"',
    AnnouncementsProjection: 'surface="projection" feature="announcements"',
    ProjectionReturn: 'surface="return"',
    ProjectionBibleReturn: 'surface="return"',
    BackgroundProjectionReturn: 'surface="return"',
    FileProjectionReturn: 'surface="return"',
    Obs: 'surface="obs"',
    ObsBible: 'surface="obs"',
  };

  it.each(Object.entries(EXPECTED))("%s", (view, attrs) => {
    const source = readFileSync(resolve(__dirname, `../../views/${view}.vue`), "utf8");
    expect(source).toContain(`<OverlayRenderer ${attrs} />`);
  });
});
