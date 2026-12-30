import type { LiturgyBlock, LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";


import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

const store = new Map<string, Program>();
vi.mock("@/helpers/DocStore", () => ({
  default: {
    getAll: vi.fn(async () => [...store.values()]),
    get: vi.fn(async (_table: string, id: string) => store.get(id)),
    put: vi.fn(async (_table: string, value: Program) => {
      store.set(value.id, value);
    }),
  },
}));

const yesno = vi.fn((_data: unknown, cb: (_answer: string) => void) => cb("yes"));
vi.mock("@/helpers/Alert", () => ({
  default: {
    yesno: (...args: unknown[]) => yesno(...(args as [unknown, (_a: string) => void])),
    info: vi.fn(),
    error: vi.fn(),
    prompt: vi.fn(),
  },
}));

const { useProgram } = await import("../useProgram");

function item(id: string, plannedMinutes = 5): LiturgyItem {
  return newItem(LiturgyItemTypeEnum.ANOTACAO, { id, item: id, duration: plannedMinutes });
}
function block(id: string, label: string, items: LiturgyItem[]): LiturgyBlock {
  return { kind: "block", id, label, items };
}
function blocks(p: Program): LiturgyBlock[] {
  return p.entries.filter((entry): entry is LiturgyBlock => isWorshipBlock(entry));
}

describe("useProgram", () => {
  let program: ReturnType<typeof useProgram>;

  beforeEach(async () => {
    setActivePinia(createPinia());
    store.clear();
    program = useProgram();
    await program.setDate("2000-01-01");
    await program.setDate("2026-09-05");
    program.setEntries([
      block("s1", "Abertura", [item("a"), item("b")]),
      block("s2", "Palavra", [item("c")]),
    ]);
  });

  it("rascunho sem documento não grava sozinho; depois de salvo, grava cada edição", async () => {
    expect(store.size).toBe(0);
    const draft = program.program.value;
    program.adoptDocument(
      {
        ...draft,
        id: "77777777-7777-4777-8777-777777777777",
        kind: "program",
        name: "Culto de sábado",
        color: "#00004F",
        binding: null,
      },
      { resetRuntime: false }
    );
    program.setEntries([block("s1", "Abertura", [item("a")]), block("s2", "Palavra", [item("c")])]);
    await vi.waitFor(() =>
      expect(
        [...store.values()].some(
          (p) =>
            p.id === "77777777-7777-4777-8777-777777777777" &&
            p.date === "2026-09-05" &&
            p.name === "Culto de sábado" &&
            p.entries.length === 2
        )
      ).toBe(true)
    );
  });

  it("liturgia carregada no Modo apresentação não grava o arquivo de programa por data", async () => {
    const doc = program.program.value;
    program.adoptDocument(
      {
        ...doc,
        id: "88888888-8888-4888-8888-888888888888",
        kind: "liturgy",
        name: "Liturgia de sábado",
        color: "#00004F",
        binding: null,
      },
      { resetRuntime: false }
    );
    program.setEntries([block("s1", "Abertura", [item("a")])]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.size).toBe(0);
  });

  it("o item que sai do ar vira concluído, e voltar a ele o reabre", () => {
    program.goLive("a");
    program.goLive("b");
    expect(program.liveItemId.value).toBe("b");
    expect([...program.doneIds.value]).toEqual(["a"]);
    expect(program.nextItemId.value).toBe("c");

    program.goLive("a");
    expect([...program.doneIds.value]).toEqual(["b"]);
  });

  it("pular itens deixa o buraco à vista, e um clique conclui", () => {
    program.goLive("c");
    expect([...program.skippedIds.value]).toEqual(["a", "b"]);

    program.setDone("a", true);
    expect([...program.skippedIds.value]).toEqual(["b"]);
    program.setDone("a", false);
    expect([...program.skippedIds.value]).toEqual(["a", "b"]);
  });

  it("concluir o item no ar o tira do marcador", () => {
    program.goLive("b");
    program.setDone("b", true);
    expect(program.liveItemId.value).toBeNull();
    expect(program.doneIds.value.has("b")).toBe(true);
  });

  it("começar daqui conclui tudo antes e põe o marcador no item", () => {
    program.goLive("a");
    program.setDone("a", false);
    program.startHere("c");
    expect(program.liveItemId.value).toBe("c");
    expect([...program.doneIds.value].sort()).toEqual(["a", "b"]);
    expect(program.skippedIds.value.size).toBe(0);
  });

  it("bloco recolhido reabre quando um item dele entra no ar", () => {
    program.toggleBlock("s2");
    expect(program.collapsedBlocks.value.s2).toBe(true);
    program.goLive("a");
    expect(program.collapsedBlocks.value.s2).toBe(true);
    program.goLive("c");
    expect(program.collapsedBlocks.value.s2).toBe(false);
  });

  it("novo item entra logo depois do selecionado", () => {
    program.select("a");
    program.addItem(item("novo"), "s1");
    expect(blocks(program.program.value)[0].items.map((i) => i.id)).toEqual(["a", "novo", "b"]);
    expect(program.selectedItemId.value).toBe("novo");
  });

  it("novo item pode ser adicionado solto, fora de qualquer bloco", () => {
    program.addItem(item("solto"), null);
    const entries = program.program.value.entries;
    expect(entries).toHaveLength(3);
    expect(entries.at(-1)).toMatchObject({ id: "solto", item: "solto" });
    expect(isWorshipBlock(entries.at(-1))).toBe(false);
    expect(program.items.value.map((i) => i.id)).toEqual(["a", "b", "c", "solto"]);
  });

  it("trocar o bloco na edição move o item para o bloco novo", () => {
    program.updateItem("a", { item: "Boas-vindas" }, "s2");
    const [s1, s2] = blocks(program.program.value);
    expect(s1.items.map((i) => i.id)).toEqual(["b"]);
    expect(s2.items.map((i) => i.item)).toEqual(["c", "Boas-vindas"]);
  });

  it("mover um item para fora do bloco o deixa solto no fim do array, preservando a ordem", () => {
    program.select("a");
    program.addItem(item("novo"), null);
    program.updateItem("a", { item: "Saiu" }, null);
    const entries = program.program.value.entries;
    expect(blocks(program.program.value)[0].items.map((i) => i.id)).toEqual(["b"]);
    expect(entries.at(-1)).toMatchObject({ id: "a", item: "Saiu" });
  });

  it("reordenar ou remover filhos de anúncios muda a seleção do próprio item", () => {
    program.setEntries([
      block("s-an", "Anúncios", [
        newItem(LiturgyItemTypeEnum.ANUNCIOS, {
          id: "an",
          item: "Anúncios",
          duration: 4,
          children: [
            { id: "c1", title: "A", kind: "announcements", ref: "an1" },
            { id: "c2", title: "B", kind: "announcements", ref: "an2" },
          ],
        }),
      ]),
    ]);

    program.updateItem("an", {
      children: [
        { id: "c2", title: "B", kind: "announcements", ref: "an2" },
        { id: "c1", title: "A", kind: "announcements", ref: "an1" },
      ],
    });
    expect(program.items.value[0].children?.map((c) => c.ref)).toEqual(["an2", "an1"]);

    program.updateItem("an", {
      children: [{ id: "c2", title: "B", kind: "announcements", ref: "an2" }],
    });
    expect(program.items.value[0].children?.map((c) => c.ref)).toEqual(["an2"]);
  });

  it("duplicar cria cópia com id novo ao lado do original", () => {
    const copy = program.duplicateItem("b");
    const ids = blocks(program.program.value)[0].items.map((i) => i.id);
    expect(ids).toEqual(["a", "b", copy!.id]);
    expect(copy!.id).not.toBe("b");
  });

  it("excluir o item ao vivo tira-o do ar", () => {
    program.goLive("c");
    program.removeItem("b");
    expect(blocks(program.program.value)[0].items.map((i) => i.id)).toEqual(["a"]);
    program.removeItem("c");
    expect(program.liveItemId.value).toBeNull();
    expect(program.items.value.map((i) => i.id)).toEqual(["a"]);
  });

  it("A seguir: o primeiro não concluído, depois o seguinte ao que está no ar", () => {
    expect(program.upNextItem.value?.id).toBe("a");
    program.goLive("a");
    expect(program.upNextItem.value?.id).toBe("b");
    program.goLive("c");
    expect(program.upNextItem.value).toBeNull();
  });

  it("Item anterior: o que vem antes do que está no ar; sem nada no ar, antes do próximo", () => {
    expect(program.previousItem.value).toBeNull();
    program.goLive("b");
    expect(program.previousItem.value?.id).toBe("a");
    program.goLive("c");
    expect(program.previousItem.value?.id).toBe("b");
  });

  it("com a saída travada, o item na fila passa à frente em A seguir", () => {
    program.setOutputLocked(true);
    expect(program.outputLocked.value).toBe(true);
    program.goLive("a");
    program.prepare("c");
    expect(program.upNextItem.value?.id).toBe("c");
    program.removeItem("c");
    expect(program.preparedItemId.value).toBeNull();
    program.setOutputLocked(false);
  });

  it("trocar de data zera o estado ao vivo e carrega o outro programa salvo", async () => {
    const draft = program.program.value;
    program.adoptDocument(
      {
        ...draft,
        id: "99999999-9999-4999-8999-999999999999",
        kind: "program",
        name: "Culto de sábado",
        color: "#00004F",
        binding: null,
      },
      { resetRuntime: false }
    );
    program.setEntries([
      block("s1", "Abertura", [item("a"), item("b")]),
      block("s2", "Palavra", [item("c")]),
    ]);
    await vi.waitFor(() =>
      expect(
        [...store.values()].some((p) => p.date === "2026-09-05" && p.entries.length === 2)
      ).toBe(true)
    );

    program.goLive("a");
    await program.setDate("2026-09-12");
    expect(program.liveItemId.value).toBeNull();
    expect(program.program.value.entries).toEqual([]);
    expect(program.program.value.id).toBe("");

    await program.setDate("2026-09-05");
    expect(program.program.value.entries).toHaveLength(2);
    expect(program.program.value.id).toBe("99999999-9999-4999-8999-999999999999");
  });

  it("remover um bloco preserva os itens dele como soltos no mesmo ponto", () => {
    program.removeBlock("s1");
    const entries = program.program.value.entries;
    expect(entries.map((entry) => entry.id)).toEqual(["a", "b", "s2"]);
    expect(entries[0]).toMatchObject({ id: "a", item: "a" });
  });

  it("novo bloco entra depois do item solto selecionado", () => {
    program.setEntries([item("solto1"), item("solto2")]);
    program.select("solto1");
    program.addBlock("Novo");
    const entries = program.program.value.entries;
    expect(entries.map((entry) => entry.id)).toEqual(["solto1", expect.any(String), "solto2"]);
    expect(entries[1]).toMatchObject({ kind: "block", label: "Novo" });
  });

  it("mover item para um bloco inexistente não o perde: fica solto no fim", () => {
    program.updateItem("a", { item: "Mantido" }, "bloco-que-nao-existe");
    const entries = program.program.value.entries;
    expect(blocks(program.program.value)[0].items.map((i) => i.id)).toEqual(["b"]);
    expect(entries.at(-1)).toMatchObject({ id: "a", item: "Mantido" });
  });

  it("remover bloco mantém o item selecionado que virou solto", () => {
    program.select("a");
    program.removeBlock("s1");
    expect(program.selectedItemId.value).toBe("a");
    expect(program.items.value.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("pede confirmação antes de descartar alterações não salvas ao trocar de data", async () => {
    yesno.mockClear();
    yesno.mockImplementationOnce((_data, cb) => cb("no"));
    expect(await program.setDate("2027-01-01")).toBe(false);
    expect(program.date.value).toBe("2026-09-05");
    expect(yesno).toHaveBeenCalledOnce();

    yesno.mockImplementationOnce((_data, cb) => cb("yes"));
    expect(await program.setDate("2027-01-01")).toBe(true);
    expect(program.date.value).toBe("2027-01-01");
    expect(program.dirty.value).toBe(false);
  });

  it("novo programa só limpa depois de confirmar alterações não salvas", async () => {
    yesno.mockClear();
    yesno.mockImplementationOnce((_data, cb) => cb("no"));
    expect(await program.newProgram()).toBe(false);
    expect(program.program.value.entries).toHaveLength(2);
    expect(program.program.value.date).toBe("2026-09-05");

    yesno.mockImplementationOnce((_data, cb) => cb("yes"));
    expect(await program.newProgram()).toBe(true);
    expect(program.program.value).toMatchObject({
      id: "",
      kind: "program",
      name: "",
      color: "#00004F",
      binding: null,
      date: "2026-09-05",
      plannedStart: "09:00",
      entries: [],
    });
    expect(program.dirty.value).toBe(false);
  });
});
