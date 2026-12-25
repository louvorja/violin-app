import { describe, it, expect, beforeEach, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Program, ProgramBlock, ProgramItem } from "@/types/Presentation";
import { isCultoBloco } from "@/types/Worship";

const store = new Map<string, Program>();
vi.mock("@/helpers/DocStore", () => ({
  default: {
    get: vi.fn(async (_table: string, id: string) => store.get(id)),
    put: vi.fn(async (_table: string, value: Program) => {
      store.set(value.id, value);
    }),
  },
}));

const { useProgram } = await import("../useProgram");

function item(id: string, plannedMinutes = 5): ProgramItem {
  return { id, kind: "note", title: id, plannedMinutes };
}
function block(id: string, label: string, items: ProgramItem[]): ProgramBlock {
  return { kind: "block", id, label, items };
}
function blocks(p: Program): ProgramBlock[] {
  return p.entries.filter((entry): entry is ProgramBlock => isCultoBloco(entry));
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

  it("grava o programa por data no DocStore", () => {
    expect(store.get("2026-09-05")?.entries).toHaveLength(2);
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
    expect(entries.at(-1)).toMatchObject({ id: "solto", title: "solto" });
    expect(isCultoBloco(entries.at(-1))).toBe(false);
    expect(program.items.value.map((i) => i.id)).toEqual(["a", "b", "c", "solto"]);
  });

  it("trocar o bloco na edição move o item para o bloco novo", () => {
    program.updateItem("a", { title: "Boas-vindas" }, "s2");
    const [s1, s2] = blocks(program.program.value);
    expect(s1.items.map((i) => i.id)).toEqual(["b"]);
    expect(s2.items.map((i) => i.title)).toEqual(["c", "Boas-vindas"]);
  });

  it("mover um item para fora do bloco o deixa solto no fim do array, preservando a ordem", () => {
    program.select("a");
    program.addItem(item("novo"), null);
    program.updateItem("a", { title: "Saiu" }, null);
    const entries = program.program.value.entries;
    expect(blocks(program.program.value)[0].items.map((i) => i.id)).toEqual(["b"]);
    expect(entries.at(-1)).toMatchObject({ id: "a", title: "Saiu" });
  });

  it("reordenar ou remover filhos de anúncios sincroniza os ids do item de liturgia", async () => {
    const { LiturgyItemTypeEnum } = await import("@/enums/LiturgyItemTypeEnum");
    const { newItem } = await import("@/modules/liturgy/item");
    program.setEntries([
      block("s-an", "Anúncios", [
        {
          id: "an",
          kind: "announcements",
          title: "Anúncios",
          plannedMinutes: 4,
          liturgyItem: newItem(LiturgyItemTypeEnum.ANUNCIOS, {
            id: "l-an",
            item: "Anúncios",
            anuncios_ids: ["an1", "an2"],
          }),
          children: [
            { id: "c1", title: "A", kind: "image", ref: "an1" },
            { id: "c2", title: "B", kind: "image", ref: "an2" },
          ],
        },
      ]),
    ]);

    program.updateItem("an", {
      children: [
        { id: "c2", title: "B", kind: "image", ref: "an2" },
        { id: "c1", title: "A", kind: "image", ref: "an1" },
      ],
    });
    expect(program.items.value[0].liturgyItem?.anuncios_ids).toEqual(["an2", "an1"]);

    program.updateItem("an", {
      children: [{ id: "c2", title: "B", kind: "image", ref: "an2" }],
    });
    expect(program.items.value[0].liturgyItem?.anuncios_ids).toEqual(["an2"]);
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

  it("trocar de data zera o estado ao vivo e carrega o outro programa", async () => {
    program.goLive("a");
    await program.setDate("2026-09-12");
    expect(program.liveItemId.value).toBeNull();
    expect(program.program.value.entries).toEqual([]);

    await program.setDate("2026-09-05");
    expect(program.program.value.entries).toHaveLength(2);
  });

  it("remover um bloco preserva os itens dele como soltos no mesmo ponto", () => {
    program.removeBlock("s1");
    const entries = program.program.value.entries;
    expect(entries.map((entry) => entry.id)).toEqual(["a", "b", "s2"]);
    expect(entries[0]).toMatchObject({ id: "a", title: "a" });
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
    program.updateItem("a", { title: "Mantido" }, "bloco-que-nao-existe");
    const entries = program.program.value.entries;
    expect(blocks(program.program.value)[0].items.map((i) => i.id)).toEqual(["b"]);
    expect(entries.at(-1)).toMatchObject({ id: "a", title: "Mantido" });
  });

  it("remover bloco mantém o item selecionado que virou solto", () => {
    program.select("a");
    program.removeBlock("s1");
    expect(program.selectedItemId.value).toBe("a");
    expect(program.items.value.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
});
