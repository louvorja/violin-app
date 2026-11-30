import { describe, expect, it, vi } from "vitest";
import { createOverlaySlot, type OverlaySlot } from "@/types/Overlay";

const stored = vi.hoisted(() => ({ docs: [] as unknown[] }));

vi.mock("@/helpers/IndexedDB", () => ({
  default: { getAll: async () => stored.docs },
}));

import { readAllSlots } from "@/helpers/Overlay";

/**
 * Quem lê sobreposições do disco recebe o slot já completo: a janela de
 * projeção, o editor e a liturgia não precisam saber que versões anteriores
 * não gravavam `show_on_projection` nem `version`.
 */
describe("readAllSlots", () => {
  it("completa os slots antigos e mantém a ordem", async () => {
    const antigo = createOverlaySlot({
      id: "b",
      order: 1,
      show_on_return: false,
    }) as Partial<OverlaySlot>;
    delete antigo.show_on_projection;
    delete antigo.version;
    const novo = createOverlaySlot({ id: "a", order: 0, show_on_projection: false });
    stored.docs = [antigo, novo];

    const slots = await readAllSlots();

    expect(slots.map((s) => s.id)).toEqual(["a", "b"]);
    expect(slots[0].show_on_projection).toBe(false);
    expect(slots[1].show_on_projection).toBe(true);
    expect(slots[1].show_on_return).toBe(false);
    expect(slots[1].show_on_obs).toBe(true);
    expect(slots[0].show_on_obs).toBe(false);
  });
});
