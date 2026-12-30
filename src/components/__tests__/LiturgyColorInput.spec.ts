import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import LiturgyColorInput from "../liturgy/LiturgyColorInput.vue";
import { mountUi } from "@/components/ui/__tests__/mountUi";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

let wrapper: VueWrapper | null = null;

function mountField(props: Record<string, unknown> = {}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  wrapper = mountUi(LiturgyColorInput, { attachTo: host, props }) as unknown as VueWrapper;
  return wrapper;
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("WorshipColorInput", () => {
  it("abre o picker de cor e emite a cor escolhida", async () => {
    const w = mountField({
      modelValue: "#00004f",
      colors: ["#ff0000", "#00ff00"],
      label: "Cor",
    });

    const trigger = w.get(".worship-color-input__trigger");
    expect(trigger.attributes("aria-label")).toBe("Cor");

    await trigger.trigger("click");
    await nextTick();

    const preset = document.querySelector('[data-color="#ff0000"]') as HTMLButtonElement | null;
    expect(preset).not.toBeNull();
    preset!.click();
    await nextTick();

    const emitted = w.emitted("update:modelValue") ?? [];
    expect(emitted.at(-1)).toEqual(["#ff0000"]);
  });
});
