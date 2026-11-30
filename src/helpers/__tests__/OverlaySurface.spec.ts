import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const platform = vi.hoisted(() => ({
  isDesktop: false,
  displays: null as null | {
    getPreferred: (_feature: string) => Promise<{ id: number } | null>;
    getRoles: () => Promise<{ role: string; displayId: number | null }[]>;
  },
}));

vi.mock("@/helpers/Platform", () => ({ default: platform }));

import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { overlaySurfaceOfFeature } from "@/helpers/OverlaySurface";

const ROLES = [
  { role: "projection", displayId: 2 },
  { role: "stage", displayId: 3 },
  { role: "operator", displayId: 1 },
];

/**
 * O painel de recados, o relógio e os outros utilitários abrem no monitor que o
 * operador escolhe na ribbon. A sobreposição "só no retorno" precisa aparecer
 * neles quando estão no monitor de retorno, e só neles.
 */
describe("overlaySurfaceOfFeature", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    platform.isDesktop = false;
    platform.displays = null;
    $userdata.set(KEYS.OPTIONS.DISPLAYS.FEATURE_ROLES, {});
  });

  function desktop(preferred: number | null, roles = ROLES) {
    platform.isDesktop = true;
    platform.displays = {
      getPreferred: async () => (preferred == null ? null : { id: preferred }),
      getRoles: async () => roles,
    };
  }

  it("desktop: utilitário no monitor de retorno é retorno", async () => {
    desktop(3);
    expect(await overlaySurfaceOfFeature("message_board")).toBe("return");
  });

  it("desktop: utilitário no monitor de projeção é projeção", async () => {
    desktop(2);
    expect(await overlaySurfaceOfFeature("message_board")).toBe("projection");
  });

  it("desktop: retorno e projeção no mesmo monitor vale projeção", async () => {
    desktop(2, [
      { role: "projection", displayId: 2 },
      { role: "stage", displayId: 2 },
    ]);
    expect(await overlaySurfaceOfFeature("clock")).toBe("projection");
  });

  it("desktop: sem monitor resolvido ou IPC falhando, projeção", async () => {
    desktop(null);
    expect(await overlaySurfaceOfFeature("timer")).toBe("projection");

    platform.displays = {
      getPreferred: async () => {
        throw new Error("ipc");
      },
      getRoles: async () => ROLES,
    };
    expect(await overlaySurfaceOfFeature("timer")).toBe("projection");
  });

  it("web: segue o papel escolhido ou o padrão do módulo", async () => {
    expect(await overlaySurfaceOfFeature("message_board")).toBe("projection");
    expect(await overlaySurfaceOfFeature("clock")).toBe("return");

    $userdata.set(KEYS.OPTIONS.DISPLAYS.FEATURE_ROLES, { message_board: "stage" });
    expect(await overlaySurfaceOfFeature("message_board")).toBe("return");
  });
});
