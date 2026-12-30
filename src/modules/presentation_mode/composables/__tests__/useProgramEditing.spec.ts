import type { Program } from "@/types/Presentation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

const store = new Map<string, Program>();
vi.mock("@/helpers/DocStore", () => ({
  default: {
    get: vi.fn(async (_table: string, id: string) => store.get(id)),
    put: vi.fn(async (_table: string, value: Program) => {
      store.set(value.id, value);
    }),
  },
}));
const yesno = vi.fn((_data: unknown, cb: (_answer: string) => void) => cb("yes"));
vi.mock("@/helpers/Alert", () => ({
  default: { yesno: (...args: unknown[]) => yesno(...(args as [unknown, (_a: string) => void])) },
}));

const { useProgram } = await import("../useProgram");
const { useProgramEditing } = await import("../useProgramEditing");

describe("useProgramEditing — blocos", () => {
  beforeEach(async () => {
    setActivePinia(createPinia());
    store.clear();
    yesno.mockClear();
  });

  it("salva o bloco e fecha o diálogo; editar mantém o diálogo até salvar", async () => {
    const program = useProgram();
    await program.setDate("2026-09-05");
    const editing = useProgramEditing({
      findItem: (id) => program.items.value.find((item) => item.id === id) ?? null,
      tm: (key) => key,
      alertKey: (key) => key,
    });

    editing.openNewBlock();
    expect(editing.blockDialogOpen.value).toBe(true);
    editing.onSaveBlock({ label: "Culto", time: "09:00", cor: "#112233" });
    expect(editing.blockDialogOpen.value).toBe(false);
    expect(program.program.value.entries[0]).toMatchObject({
      kind: "block",
      label: "Culto",
      time: "09:00",
      time_mode: "manual",
      cor: "#112233",
    });

    const block = program.program.value.entries[0];
    editing.openEditBlock(block.id);
    expect(editing.blockDialogOpen.value).toBe(true);
    editing.onSaveBlock({ label: "Culto atualizado", time: "" });
    expect(editing.blockDialogOpen.value).toBe(false);
    expect(program.program.value.entries[0]).toMatchObject({
      label: "Culto atualizado",
      time: "",
      time_mode: "auto",
    });
  });

  it("excluir bloco confirma, preserva itens como soltos e fecha o diálogo", async () => {
    const program = useProgram();
    await program.setDate("2026-09-05");
    program.setEntries([
      {
        kind: "block",
        id: "b1",
        label: "Culto",
        items: [newItem(LiturgyItemTypeEnum.ANOTACAO, { id: "i1", item: "Aviso", duration: 1 })],
      },
    ]);
    const editing = useProgramEditing({
      findItem: (id) => program.items.value.find((item) => item.id === id) ?? null,
      tm: (key) => key,
      alertKey: (key) => key,
    });
    editing.openEditBlock("b1");
    editing.confirmRemoveBlock();
    expect(yesno).toHaveBeenCalledOnce();
    expect(editing.blockDialogOpen.value).toBe(false);
    expect(program.program.value.entries).toEqual([
      expect.objectContaining({ id: "i1", tipo: LiturgyItemTypeEnum.ANOTACAO, item: "Aviso" }),
    ]);
  });
});
