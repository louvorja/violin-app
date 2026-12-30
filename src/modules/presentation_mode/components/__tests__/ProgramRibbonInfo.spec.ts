import type { Program } from "@/types/Presentation";
import { describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import { mount } from "@vue/test-utils";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

const program = ref<Program>({
  id: "p1",
  kind: "program",
  name: "Culto de sábado",
  color: "#123456",
  binding: null,
  date: "2026-12-05",
  plannedStart: "19:00",
  entries: [],
  createdAt: "",
  updatedAt: "",
});

vi.mock("@/composables/useModuleI18n", () => ({
  useModuleI18n: () => ({
    tm: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    t: (key: string) => key,
    locale: ref("pt-BR"),
  }),
}));
vi.mock("../../composables/useProgram", () => ({
  useProgram: () => ({
    program,
    items: computed(() => {
      const out = [];
      for (const entry of program.value.entries) {
        if ("items" in entry) out.push(...entry.items);
        else out.push(entry);
      }
      return out;
    }),
  }),
}));

import ProgramRibbonInfo from "../ProgramRibbonInfo.vue";

describe("ProgramRibbonInfo", () => {
  it("mostra nome, quantidade de itens e duração do programa", () => {
    program.value = {
      ...program.value,
      entries: [
        {
          kind: "block",
          id: "b1",
          label: "Culto",
          items: [
            newItem(LiturgyItemTypeEnum.ANOTACAO, { id: "a", item: "A", duration: 3 }),
            newItem(LiturgyItemTypeEnum.ANOTACAO, { id: "b", item: "B", duration: 62 }),
          ],
        },
      ],
    };
    const wrapper = mount(ProgramRibbonInfo, { global: { stubs: { LjIcon: true } } });

    expect(wrapper.text()).toContain("Culto de sábado");
    expect(wrapper.text()).toContain('ribbon_info.item_many:{"count":2}');
    expect(wrapper.text()).toContain("1h05m");
  });

  it("em rascunho sem nome usa o nome padrão da data e mostra lista vazia", () => {
    program.value = { ...program.value, name: "", entries: [] };
    const wrapper = mount(ProgramRibbonInfo, { global: { stubs: { LjIcon: true } } });

    expect(wrapper.text()).toContain('program.save_default_name:{"date":"05/12/2026"}');
    expect(wrapper.text()).toContain("ribbon_info.empty");
  });
});
