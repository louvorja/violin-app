import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const mocks = vi.hoisted(() => ({
  getByNameAny: vi.fn(),
}));

vi.mock("@/modules/liturgy/i18n", () => ({
  useLiturgyI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/modules/liturgy/composables/useLiturgyLibrary", () => ({
  useLiturgyLibrary: () => ({ getByNameAny: mocks.getByNameAny }),
  WEEKDAY_KEYS: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
}));

import LiturgyMetaDialog from "../liturgy/LiturgyMetaDialog.vue";

const stubs = {
  LjDialog: {
    props: ["modelValue", "title"],
    template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>',
  },
  LjField: {
    props: ["error", "label"],
    template:
      '<div><span class="label">{{ label }}</span><slot /><span v-if="error" class="err">{{ error }}</span></div>',
  },
  LjInput: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template:
      '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  LjButton: {
    props: ["disabled"],
    emits: ["click"],
    template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
  },
  LjPopover: { template: '<div><slot name="trigger" /><slot /></div>' },
  LjColorPicker: true,
  LjDivider: true,
  LjSelect: true,
  LjIcon: true,
};

describe("LiturgyMetaDialog", () => {
  beforeEach(() => {
    mocks.getByNameAny.mockReset();
    mocks.getByNameAny.mockResolvedValue(undefined);
  });

  it("devolve nome, cor e vínculo inicias ao salvar", async () => {
    const wrapper = mount(LiturgyMetaDialog, {
      props: {
        modelValue: true,
        title: "Gerenciar programa",
        docId: "lit-1",
        initial: {
          name: "Culto de Sábado",
          color: "#123456",
          binding: { type: "date", value: "2026-12-25" },
        },
      },
      global: { stubs },
    });
    await flushPromises();

    const saveBtn = wrapper.findAll("button").find((b) => b.text() === "actions.save");
    await saveBtn!.trigger("click");
    await flushPromises();

    expect(wrapper.emitted("submit")![0][0]).toEqual({
      name: "Culto de Sábado",
      color: "#123456",
      binding: { type: "date", value: "2026-12-25" },
    });
  });

  it("não salva vínculo de dia/data sem valor válido", async () => {
    const wrapper = mount(LiturgyMetaDialog, {
      props: {
        modelValue: true,
        docId: "lit-1",
        initial: {
          name: "Culto de Sábado",
          color: "#00004F",
          binding: { type: "day_of_week", value: "" },
        },
      },
      global: { stubs },
    });
    await flushPromises();

    const saveBtn = wrapper.findAll("button").find((b) => b.text() === "actions.save");
    await saveBtn!.trigger("click");
    await flushPromises();

    expect(wrapper.emitted("submit")).toBeUndefined();
    expect(wrapper.find(".err").text()).toBe("library.manage_binding_day_required");
  });

  it("impede nome já usado por outro documento", async () => {
    mocks.getByNameAny.mockResolvedValue({ id: "lit-2", name: "Culto Quarta" });
    const wrapper = mount(LiturgyMetaDialog, {
      props: {
        modelValue: true,
        docId: "lit-1",
        initial: { name: "Culto de Sábado", color: "#00004F", binding: null },
      },
      global: { stubs },
    });
    await flushPromises();

    await wrapper.find("input").setValue("Culto Quarta");
    const saveBtn = wrapper.findAll("button").find((b) => b.text() === "actions.save");
    await saveBtn!.trigger("click");
    await flushPromises();

    expect(wrapper.emitted("submit")).toBeUndefined();
    expect(wrapper.find(".err").text()).toBe("library.name_exists");
  });

  it("permite manter o mesmo nome do próprio documento", async () => {
    mocks.getByNameAny.mockResolvedValue({ id: "lit-1", name: "Culto de Sábado" });
    const wrapper = mount(LiturgyMetaDialog, {
      props: {
        modelValue: true,
        docId: "lit-1",
        initial: { name: "Culto de Sábado", color: "#00004F", binding: null },
      },
      global: { stubs },
    });
    await flushPromises();

    const saveBtn = wrapper.findAll("button").find((b) => b.text() === "actions.save");
    await saveBtn!.trigger("click");
    await flushPromises();

    expect(wrapper.emitted("submit")).toHaveLength(1);
  });
});
