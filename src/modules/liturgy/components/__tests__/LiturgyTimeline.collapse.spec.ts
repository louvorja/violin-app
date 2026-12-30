import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

vi.mock("vuedraggable", () => ({
  default: {
    props: ["modelValue"],
    template: `<div class="draggable-stub"><template v-for="(el, i) in modelValue" :key="el.id"><slot name="item" :element="el" :index="i" /></template></div>`,
  },
}));
vi.mock("../LiturgyItem.vue", () => ({
  default: {
    props: ["element"],
    template: `<div class="lit-item-stub">{{ element.item }}</div>`,
  },
}));
vi.mock("../../i18n", () => ({
  useLiturgyI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/helpers/ScrollMemory", () => ({
  setScrollPosition: vi.fn(),
  restoreScrollPosition: vi.fn(),
}));

import LiturgyTimeline from "../LiturgyTimeline.vue";
import { resetCollapsedBlocos } from "../../composables/useCollapsedBlocos";

const bloco = (id: string, label: string, items: LiturgyItem[]): LiturgyBlock => ({
  kind: "block",
  id,
  label,
  cor: "#00004F",
  items,
});
const filho = (id: string): LiturgyItem => ({
  id,
  tipo: LiturgyItemTypeEnum.ANOTACAO,
  subtipo: "",
  musica: -1,
  item: `Item ${id}`,
  subitem: "",
  cor: "#00004F",
  duration: 1,
  dir: "",
  dir_info: "E",
  url: "",
  escolha: false,
  has_instrumental_music: false,
});

const ENTRIES: LiturgyEntry[] = [
  bloco("b1", "Bloco Um", [filho("i1"), filho("i2")]),
  /* Solto: diretamente no array, fora de qualquer bloco. */
  filho("solto"),
  bloco("b2", "Bloco Dois", [filho("i3")]),
];

function montar(isChecked: (item: LiturgyItem) => boolean = () => false) {
  return mount(LiturgyTimeline, {
    global: {
      stubs: {
        LjTooltip: { template: "<slot />" },
      },
    },
    props: {
      entries: ENTRIES,
      isChecked,
      subtitleFor: () => "",
      onReorder: vi.fn(),
      openItemDialog: vi.fn(),
      openBlockDialog: vi.fn(),
      cloneItem: vi.fn(),
      confirmRemove: vi.fn(),
      executeItem: vi.fn(),
      playMusic: vi.fn(),
      openLyric: vi.fn(),
      changeColor: vi.fn(),
      toggleChecked: vi.fn(),
    },
  });
}

const colapso = (wrapper: ReturnType<typeof montar>, id: string) =>
  wrapper.find(`[data-item-id="${id}"] .tl-collapse`);

const botoesRecolher = (wrapper: ReturnType<typeof montar>) =>
  wrapper.findAll(".tl-bloco-collapse");

describe("bloco: recolher e expandir", () => {
  beforeEach(() => {
    resetCollapsedBlocos();
  });

  it("começa tudo expandido", () => {
    const wrapper = montar();

    expect(botoesRecolher(wrapper)).toHaveLength(2);
    expect(wrapper.find(".tl-collapse--closed").exists()).toBe(false);
    expect(botoesRecolher(wrapper)[0].attributes("aria-expanded")).toBe("true");
  });

  it("recolher esconde os itens do bloco e mantém o item solto fora dele", async () => {
    const wrapper = montar();

    await botoesRecolher(wrapper)[0].trigger("click");

    expect(colapso(wrapper, "b1").classes()).toContain("tl-collapse--closed");
    expect(wrapper.find(`[data-item-id="b1"] [data-item-id="i1"]`).exists()).toBe(true);
    expect(wrapper.find(`[data-item-id="b1"] [data-item-id="solto"]`).exists()).toBe(false);
  });

  it("marca item concluído no wrapper, inclusive dentro de bloco", () => {
    const wrapper = montar((item) => item.id === "i1" || item.id === "solto");
    expect(wrapper.find('[data-item-id="i1"]').classes()).toContain("tl-item--checked");
    expect(wrapper.find('[data-item-id="solto"]').classes()).toContain("tl-item--checked");
    expect(wrapper.find('[data-item-id="i2"]').classes()).not.toContain("tl-item--checked");
  });

  it("os blocos recolhem de forma independente", async () => {
    const wrapper = montar();

    await botoesRecolher(wrapper)[0].trigger("click");

    expect(colapso(wrapper, "b1").classes()).toContain("tl-collapse--closed");
    expect(colapso(wrapper, "b2").classes()).not.toContain("tl-collapse--closed");
  });

  it("mantém o bloco recolhido ao desmontar e voltar para a timeline", async () => {
    const first = montar();
    await botoesRecolher(first)[0].trigger("click");
    expect(colapso(first, "b1").classes()).toContain("tl-collapse--closed");
    first.unmount();

    const reopened = montar();
    expect(colapso(reopened, "b1").classes()).toContain("tl-collapse--closed");
    expect(botoesRecolher(reopened)[0].attributes("aria-expanded")).toBe("false");
  });

  it("o segundo clique reexpande e o aria acompanha", async () => {
    const wrapper = montar();
    const botao = botoesRecolher(wrapper)[0];

    await botao.trigger("click");
    expect(botao.attributes("aria-expanded")).toBe("false");

    await botao.trigger("click");
    expect(botao.attributes("aria-expanded")).toBe("true");
    expect(colapso(wrapper, "b1").classes()).not.toContain("tl-collapse--closed");
  });
});
