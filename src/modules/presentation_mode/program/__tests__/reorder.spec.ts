import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";

import { describe, expect, it } from "vitest";


import { applyBlockDrag, applyRootDrag } from "../reorder";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

const item = (id: string, title = id): LiturgyItem =>
  newItem(LiturgyItemTypeEnum.ANOTACAO, { id, item: title, duration: 1 });
const block = (id: string, items: LiturgyItem[] = []): LiturgyBlock => ({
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
    const current: LiturgyEntry[] = [a, loose, b];

    const dragged: LiturgyEntry[] = [{ ...b, items: [] }, { ...a, items: [] }, loose];
    const next = applyRootDrag(current, dragged);

    expect(next.map((entry) => entry.id)).toEqual(["b", "a", "loose"]);
    expect((next[0] as LiturgyBlock).items.map((entry) => entry.id)).toEqual(["y"]);
    expect((next[1] as LiturgyBlock).items.map((entry) => entry.id)).toEqual(["x"]);
  });

  it("item que sai do bloco para a raiz entra como solto sem duplicar no bloco", () => {
    const a = block("a", [item("x"), item("z")]);
    const current: LiturgyEntry[] = [a, item("loose")];
    // destino na raiz primeiro: bloco ainda com item, e listas atualizadas depois
    const withLoose: LiturgyEntry[] = [
      { ...a, items: [item("x"), item("z")] },
      item("loose"),
      item("x"),
    ];
    const afterRoot = applyRootDrag(current, withLoose);
    const afterSource = applyBlockDrag(afterRoot, "a", [item("z")]);

    expect(afterSource.map((entry) => entry.id)).toEqual(["a", "loose", "x"]);
    expect((afterSource[0] as LiturgyBlock).items.map((entry) => entry.id)).toEqual(["z"]);
  });

  it("item que sai da raiz para um bloco permanece no bloco e some dos soltos", () => {
    const a = block("a", [item("x")]);
    const loose = item("loose");
    const current: LiturgyEntry[] = [a, loose];
    // bloco recebe o item primeiro; depois a raiz devolve a lista sem o solto,
    // mas ainda com o snapshot antigo do bloco
    const afterDest = applyBlockDrag(current, "a", [item("x"), loose]);
    const afterRoot = applyRootDrag(afterDest, [{ ...a, items: [item("x")] }]);

    expect(afterRoot.map((entry) => entry.id)).toEqual(["a"]);
    expect((afterRoot[0] as LiturgyBlock).items.map((entry) => entry.id)).toEqual(["x", "loose"]);
  });

  it("mover item entre dois blocos preserva os dois lados independentemente da ordem dos eventos", () => {
    const current: LiturgyEntry[] = [block("a", [item("x"), item("y")]), block("b", [item("z")])];

    const destFirst = applyBlockDrag(current, "b", [item("z"), item("x")]);
    const finalDestFirst = applyBlockDrag(destFirst, "a", [item("y")]);
    const sourceFirst = applyBlockDrag(current, "a", [item("y")]);
    const finalSourceFirst = applyBlockDrag(sourceFirst, "b", [item("z"), item("x")]);

    for (const result of [finalDestFirst, finalSourceFirst]) {
      expect(isWorshipBlock(result[0])).toBe(true);
      expect((result[0] as LiturgyBlock).items.map((item) => item.id)).toEqual(["y"]);
      expect((result[1] as LiturgyBlock).items.map((item) => item.id)).toEqual(["z", "x"]);
    }
  });

  it("bloco vazio continua existindo ao receber/soltar itens", () => {
    const current: LiturgyEntry[] = [block("vazio"), item("loose")];
    const afterAdd = applyBlockDrag(current, "vazio", [item("loose")]);
    const afterMove = applyRootDrag(afterAdd, [{ ...block("vazio", []), id: "vazio" }]);
    expect(afterMove.map((entry) => entry.id)).toEqual(["vazio"]);
    expect((afterMove[0] as LiturgyBlock).items.map((item) => item.id)).toEqual(["loose"]);
  });
});
