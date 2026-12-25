import { describe, expect, it } from "vitest";
import {
  OverlayVisibilityGate,
  isCanonicalOverlayPayload,
  sanitizeOverlaySlot,
  serializeOverlayState,
} from "@/presentation/OverlayVisibilityState";
import { OVERLAY_SLOT_VERSION, createOverlaySlot } from "@/types/Overlay";

describe("OverlayVisibilityGate", () => {
  it("accepts only ordered global visibility snapshots", () => {
    const gate = new OverlayVisibilityGate();
    expect(gate.accept({ enabled: true, overlay_epoch: 10 })?.enabled).toBe(true);
    expect(gate.accept({ enabled: false, overlay_epoch: 9 })).toBeNull();
    expect(gate.accept({ enabled: false, overlay_epoch: 10 })).toBeNull();
    expect(gate.accept({ enabled: false, slot: { id: "a" } })).toBeNull();
    expect(gate.accept({ enabled: false, overlay_epoch: 11 })?.enabled).toBe(false);
    expect(gate.accept({ enabled: true, overlay_epoch: Infinity })).toBeNull();
  });

  it("sanitizes legacy slots and carries them through canonical snapshots", () => {
    const gate = new OverlayVisibilityGate();
    const legacy = {
      id: "legacy-1",
      content: "Aviso antigo",
      show_on_obs: false,
      order: 2,
      extra_untrusted: { nested: true },
    };
    const obsSlot = createOverlaySlot({
      id: "obs-1",
      content: "Ao vivo",
      show_on_projection: false,
      show_on_return: false,
      show_on_obs: true,
      order: 1,
    });

    const packet = serializeOverlayState(true, 100, [legacy as never, obsSlot]);
    expect(isCanonicalOverlayPayload(packet)).toBe(true);
    expect(isCanonicalOverlayPayload({ enabled: true, overlay_epoch: 100 })).toBe(false);
    expect(isCanonicalOverlayPayload({})).toBe(false);

    const accepted = gate.accept(packet);
    expect(accepted?.enabled).toBe(true);
    expect(accepted?.slots?.map((s) => s.id)).toEqual(["obs-1", "legacy-1"]);
    // Slot v1 ganha show_on_obs: true na migração para v2, sem campos extras.
    expect(accepted?.slots?.[1]).toMatchObject({
      id: "legacy-1",
      show_on_obs: true,
      version: OVERLAY_SLOT_VERSION,
    });
    expect("extra_untrusted" in (accepted?.slots?.[1] ?? {})).toBe(false);
    expect(sanitizeOverlaySlot({ id: "" })).toBeNull();
    expect(gate.accept({ enabled: true, overlay_epoch: 101, slots: "invalid" })).toBeNull();
  });
});
