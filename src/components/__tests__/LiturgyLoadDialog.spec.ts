import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import type { WorshipLibraryItem } from "@/types/LiturgyLibrary";
import { ICONS } from "@/config/Icons";
import { programToLiturgy } from "@/helpers/ProgramToLiturgy";

const now = "2026-11-01T10:00:00Z";
const items: WorshipLibraryItem[] = [
  {
    id: "lit-sabado",
    kind: "liturgy",
    name: "Culto de sábado",
    color: "#123456",
    entries: [{ id: "i1", item: "Abertura" }] as never,
    binding: { type: "day_of_week", value: "6" },
    updatedAt: "2026-11-10T10:00:00Z",
    createdAt: now,
  },
  {
    id: "prog-natal",
    kind: "program",
    name: "Programa de Natal",
    color: "#654321",
    entries: [{ id: "p1", item: "Natal" }] as never,
    binding: null,
    date: "2026-12-25",
    plannedStart: "19:00",
    updatedAt: "2026-11-12T10:00:00Z",
    createdAt: now,
  },
];

const library = {
  loading: ref(false),
  listAll: vi.fn(async () => items),
  get: vi.fn(async (id: string) => items.find((i) => i.id === id) ?? null),
  getByName: vi.fn(async (_name: string): Promise<{ id: string } | null> => null),
  getByNameAny: vi.fn(async (_name: string): Promise<{ id: string } | null> => null),
  save: vi.fn(),
  remove: vi.fn(),
};
let answer = "yes";
const yesno = vi.fn((_data: unknown, cb: (_answer: string) => void) => cb(answer));

vi.mock("@/modules/liturgy/i18n", async () => {
  const map: Record<string, string> = {
    "library.load_title": "Carregar Liturgia",
    "library.load_search": "Pesquisar",
    "library.load_confirm": "Carregar este documento?",
    "library.load_empty": "Nenhuma liturgia ou programa salvo.",
    "library.kind_liturgy": "Liturgia",
    "library.kind_program": "Programa",
    "library.duplicate_prefix": "Cópia de",
    "library.duplicate_prefix_n": "Cópia ({n}) de",
    "library.duplicate_success": 'Liturgia duplicada como "{name}".',
    "library.delete_confirm": 'Excluir a liturgia "<b>{name}</b>"?',
    "library.delete_confirm_program": 'Excluir o programa "<b>{name}</b>"?',
    "library.duplicate_program_success": 'Programa copiado como liturgia "{name}".',
    "library.weekday_saturday": "Sábado",
    "library.manage_binding_13th": "13º Sábado",
    "actions.clone": "Duplicar",
    "actions.delete": "Excluir",
  };
  return {
    useLiturgyI18n: () => ({
      t: (key: string, values?: Record<string, unknown>) => {
        let text = map[key] ?? key;
        for (const [name, value] of Object.entries(values ?? {})) {
          text = text.replace(`{${name}}`, String(value));
        }
        return text;
      },
      locale: ref("pt-BR"),
    }),
  };
});
vi.mock("@/modules/liturgy/composables/useLiturgyLibrary", () => ({
  useLiturgyLibrary: () => library,
  WEEKDAY_KEYS: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
}));
vi.mock("@/helpers/ProgramToLiturgy", () => ({
  programToLiturgy: vi.fn((doc: { name: string }) => [
    { id: "conv", tipo: "anotacao", item: doc.name },
  ]),
}));
vi.mock("@/helpers/Alert", () => ({
  default: {
    yesno: (...args: unknown[]) => yesno(...(args as [unknown, (_answer: string) => void])),
    info: vi.fn(),
  },
  escapeHtml: (text: string) => String(text),
}));

import LiturgyLoadDialog from "../liturgy/LiturgyLoadDialog.vue";

const stubs = {
  LjDialog: { props: ["modelValue", "title"], template: "<div><slot /></div>" },
  LjInput: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template:
      '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  LjButton: { template: "<button><slot /></button>" },
  LjIcon: {
    props: ["icon"],
    template: '<i class="icon" :data-icon="icon" />',
  },
  LjEmpty: { props: ["title"], template: "<p>{{ title }}</p>" },
  LjProgress: true,
};

async function open(props: Record<string, unknown> = {}) {
  const wrapper = mount(LiturgyLoadDialog, {
    props: { modelValue: false, ...props },
    global: { stubs },
  });
  await wrapper.setProps({ modelValue: true });
  await vi.waitFor(() => expect(library.listAll).toHaveBeenCalled());
  return wrapper;
}

describe("WorshipLoadDialog", () => {
  beforeEach(() => {
    answer = "yes";
    yesno.mockClear();
    library.listAll.mockClear();
    library.get.mockClear();
    library.getByNameAny.mockResolvedValue(null);
    library.save.mockClear();
    library.remove.mockClear();
  });

  it("lista liturgias e programas com ícones diferentes e devolve o documento escolhido", async () => {
    const wrapper = await open();

    const rows = wrapper.findAll(".llo-item");
    expect(rows).toHaveLength(2);
    expect(rows[0].attributes("data-kind")).toBe("liturgy");
    expect(rows[1].attributes("data-kind")).toBe("program");
    expect(rows[0].find(".icon").attributes("data-icon")).toBe(ICONS.MODULES.LITURGY);
    expect(rows[1].find(".icon").attributes("data-icon")).toBe(ICONS.MODULES.PRESENTATION_MODE);
    expect(rows[1].text()).toContain("Programa");
    expect(rows[1].text()).toContain("25/12/2026");
    expect(rows[1].text()).toContain("19:00");

    expect(rows[0].findAll("button")).toHaveLength(3);
    expect(rows[1].findAll("button")).toHaveLength(3);

    await rows[1].find(".llo-item__main").trigger("click");
    await vi.waitFor(() => expect(wrapper.emitted("picked")).toBeTruthy());
    const picked = wrapper.emitted("picked")![0][0] as Record<string, unknown>;
    expect(picked).toMatchObject({
      kind: "program",
      id: "prog-natal",
      name: "Programa de Natal",
      color: "#654321",
      date: "2026-12-25",
      plannedStart: "19:00",
    });

    wrapper.emitted("picked")!.length = 0;
    await rows[0].find(".llo-item__main").trigger("click");
    await vi.waitFor(() => expect(wrapper.emitted("picked")).toBeTruthy());
    expect(wrapper.emitted("picked")![0][0]).toMatchObject({
      kind: "liturgy",
      id: "lit-sabado",
      name: "Culto de sábado",
    });
  });

  it("cancelar a confirmação não devolve nada", async () => {
    answer = "no";
    const wrapper = await open();
    await wrapper.findAll(".llo-item__main")[0].trigger("click");

    expect(wrapper.emitted("picked")).toBeUndefined();
    answer = "yes";
  });

  it("a liturgia do dia aparece primeiro e devolve id nulo", async () => {
    const optionExtra = {
      name: "Liturgia deste dia (atual)",
      subtitle: "sábado, 15/11",
      entries: [{ id: "dia-1", tipo: "anotacao", item: "Dia" }] as never,
    };
    const wrapper = await open({ optionExtra });

    const rows = wrapper.findAll(".llo-item__main");
    expect(rows).toHaveLength(3);
    expect(wrapper.text()).toContain("Liturgia deste dia (atual)");
    await rows[0].trigger("click");

    await vi.waitFor(() => expect(wrapper.emitted("picked")).toBeTruthy());
    const picked = wrapper.emitted("picked")![0][0] as Record<string, unknown>;
    expect(picked).toMatchObject({ kind: "liturgy", id: null });
    expect(picked.entries).toHaveLength(1);
    expect(library.get).not.toHaveBeenCalled();
  });

  it("busca programa também pela data", async () => {
    const wrapper = await open();
    const input = wrapper.find("input");
    await input.setValue("2026-12-25");

    const rows = wrapper.findAll(".llo-item");
    expect(rows).toHaveLength(1);
    expect(rows[0].attributes("data-kind")).toBe("program");
  });

  it("duplicar programa cria uma cópia na biblioteca como liturgia convertida", async () => {
    library.save.mockImplementation(async (data: Record<string, unknown>) => ({
      ...data,
      id: "copia-programa",
    }));
    const wrapper = await open();
    const row = wrapper.findAll(".llo-item")[1];
    await row.findAll("button")[1].trigger("click");

    await vi.waitFor(() => expect(library.save).toHaveBeenCalledOnce());
    expect(programToLiturgy).toHaveBeenCalledWith(
      expect.objectContaining({ id: "prog-natal", kind: "program" }),
      expect.any(Function)
    );
    expect(library.save.mock.calls[0][0]).toMatchObject({
      name: "Cópia de Programa de Natal",
      color: "#654321",
      binding: null,
      entries: [{ id: "conv" }],
    });
  });

  it("excluir programa confirma, avisa o módulo antes de remover e emite o id", async () => {
    const beforeDelete = vi.fn();
    const wrapper = await open({ beforeDelete });
    const row = wrapper.findAll(".llo-item")[1];
    await row.findAll("button")[2].trigger("click");

    await vi.waitFor(() => expect(library.remove).toHaveBeenCalledWith("prog-natal"));
    expect(yesno).toHaveBeenCalledOnce();
    expect(beforeDelete).toHaveBeenCalledWith(
      expect.objectContaining({ id: "prog-natal", kind: "program" })
    );
    expect(wrapper.emitted("deleted")).toEqual([["prog-natal"]]);
  });

  it("duplicar numera a cópia e avança quando o nome já existe", async () => {
    library.getByNameAny.mockImplementation(async (name: string) =>
      name === "Cópia de Culto de sábado" ? { id: "existente" } : null
    );
    library.save.mockImplementation(async (data: Record<string, unknown>) => ({
      ...data,
      id: "copia-nova",
    }));

    const wrapper = await open();
    const row = wrapper.findAll(".llo-item")[0];
    const botoes = row.findAll("button");
    await botoes[1].trigger("click");

    await vi.waitFor(() => expect(library.save).toHaveBeenCalledOnce());
    expect(library.save.mock.calls[0][0]).toMatchObject({
      name: "Cópia (2) de Culto de sábado",
    });
  });
});
