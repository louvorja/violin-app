import { describe, expect, it, vi } from "vitest";
import CategoryManagerDialog from "../CategoryManagerDialog.vue";
import { mountUi } from "@/components/ui/__tests__/mountUi";
import { LjSwitch } from "@/components/ui";

vi.mock("@/helpers/Alert", () => ({
  default: { confirm: vi.fn(async () => true) },
}));

function montar(categoriesSidebar = false) {
  return mountUi(CategoryManagerDialog, {
    props: {
      modelValue: true,
      categories: [],
      saving: false,
      moduleId: "media_library",
      categoriesSidebar,
    },
    global: {
      stubs: {
        LjDialog: {
          props: ["modelValue", "title"],
          template: "<div><slot /><slot name='footer' /></div>",
        },
      },
    },
  });
}

describe("CategoryManagerDialog — categorias na lateral", () => {
  it("mostra a opção com o rótulo traduzido e o estado atual", () => {
    const wrapper = montar(true);
    const toggle = wrapper.findComponent(LjSwitch);

    expect(toggle.exists()).toBe(true);
    expect(toggle.props("modelValue")).toBe(true);
    expect(toggle.props("label")).toBe("Categorias na lateral");
  });

  it("alternar emite update:categoriesSidebar com o novo valor", async () => {
    const wrapper = montar(false);
    const toggle = wrapper.findComponent(LjSwitch);

    await toggle.find("input").setValue(true);

    expect(wrapper.emitted("update:categoriesSidebar")?.[0]).toEqual([true]);
  });
});
