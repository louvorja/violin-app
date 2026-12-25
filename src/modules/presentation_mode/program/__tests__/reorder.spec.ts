import { describe, expect, it } from "vitest";
import { isCultoBloco } from "@/types/Worship";
import type { ProgramBlock, ProgramEntry, ProgramItem } from "@/types/Presentation";
import { applyBlockDrag, applyRootDrag } from "../reorder";

const item = (id: string, title = id): ProgramItem => ({
  id,
  kind: "note",
  title,
  plannedMinutes: 1,
});
const block = (id: string, items: ProgramItem[] = []): ProgramBlock => ({
  kind: "block",
  id,
  label: id,
  items,
});

describe("arraste do programa", () => {
  it("reordena blocos e itens soltos na raiz preservando o conteúdo atual dos blocos", () => {
    const a = block("a", [item("x")]);
    const loose = item("loose");
    const b = block("b", [item("y")]);
    const current: ProgramEntry[] = [a, loose, b];

    const dragged: ProgramEntry[] = [{ ...b, items: [] }, { ...a, items: [] }, loose];
    const next = applyRootDrag(current, dragged);

    expect(next.map((entry) => entry.id)).toEqual(["b", "a", "loose"]);
    expect((next[0] as ProgramBlock).items.map((entry) => entry.id)).toEqual(["y"]);
    expect((next[1] as ProgramBlock).items.map((entry) => entry.id)).toEqual(["x"]);
  });

  it("item que sai do bloco para a raiz entra como solto sem duplicar no bloco", () => {
    const a = block("a", [item("x"), item("z")]);
    const current: ProgramEntry[] = [a, item("loose")];
    // destino na raiz primeiro: bloco ainda com item, e listas atualizadas depois
    const withLoose: ProgramEntry[] = [
      { ...a, items: [item("x"), item("z")] },
      item("loose"),
      item("x"),
    ];
    const afterRoot = applyRootDrag(current, withLoose);
    const afterSource = applyBlockDrag(afterRoot, "a", [item("z")]);

    expect(afterSource.map((entry) => entry.id)).toEqual(["a", "loose", "x"]);
    expect((afterSource[0] as ProgramBlock).items.map((entry) => entry.id)).toEqual(["z"]);
  });

  it("item que sai da raiz para um bloco permanece no bloco e some dos soltos", () => {
    const a = block("a", [item("x")]);
    const loose = item("loose");
    const current: ProgramEntry[] = [a, loose];
    // bloco recebe o item primeiro; depois a raiz devolve a lista sem o solto,
    // mas ainda com o snapshot antigo do bloco
    const afterDest = applyBlockDrag(current, "a", [item("x"), loose]);
    const afterRoot = applyRootDrag(afterDest, [{ ...a, items: [item("x")] }]);

    expect(afterRoot.map((entry) => entry.id)).toEqual(["a"]);
    expect((afterRoot[0] as ProgramBlock).items.map((entry) => entry.id)).toEqual(["x", "loose"]);
  });

  it("mover item entre dois blocos preserva os dois lados independentemente da ordem dos eventos", () => {
    const current: ProgramEntry[] = [block("a", [item("x"), item("y")]), block("b", [item("z")])];

    const destFirst = applyBlockDrag(current, "b", [item("z"), item("x")]);
    const finalDestFirst = applyBlockDrag(destFirst, "a", [item("y")]);
    const sourceFirst = applyBlockDrag(current, "a", [item("y")]);
    const finalSourceFirst = applyBlockDrag(sourceFirst, "b", [item("z"), item("x")]);

    for (const result of [finalDestFirst, finalSourceFirst]) {
      expect(isCultoBloco(result[0])).toBe(true);
      expect((result[0] as ProgramBlock).items.map((item) => item.id)).toEqual(["y"]);
      expect((result[1] as ProgramBlock).items.map((item) => item.id)).toEqual(["z", "x"]);
    }
  });

  it("bloco vazio continua existindo ao receber/soltar itens", () => {
    const current: ProgramEntry[] = [block("vazio"), item("loose")];
    const afterAdd = applyBlockDrag(current, "vazio", [item("loose")]);
    const afterMove = applyRootDrag(afterAdd, [{ ...block("vazio", []), id: "vazio" }]);
    expect(afterMove.map((entry) => entry.id)).toEqual(["vazio"]);
    expect((afterMove[0] as ProgramBlock).items.map((item) => item.id)).toEqual(["loose"]);
  });
});
