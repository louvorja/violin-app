import type { LiturgyBlock, LiturgyEntry } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";


import { normalizeLiturgyEntries } from "../entries";
import { agendaEntriesParaPersistir, prepararAgendaEntries } from "../agenda";

const T = LiturgyItemTypeEnum;

describe("normalizeLiturgyEntries", () => {
  it("converte o formato plano antigo (BLOCO + blocoId) preservando ordem dos soltos", () => {
    const legacy = [
      newItem(T.BLOCO, { id: "b1", item: "Abertura", time: "09:00", cor: "#112233" }),
      newItem(T.MUSICA, { id: "m1", item: "Hino", blocoId: "b1", duration: 5 }),
      newItem(T.ANOTACAO, { id: "solto1", item: "Aviso" }),
      newItem(T.BLOCO, { id: "b2", item: "Palavra", time: "09:10" }),
      newItem(T.BIBLIA, { id: "bi1", item: "Leitura", blocoId: "b2", duration: 3 }),
    ];
    const entries = normalizeLiturgyEntries(legacy);

    expect(entries.map((e) => (isWorshipBlock(e) ? `block:${e.label}` : e.item))).toEqual([
      "block:Abertura",
      "Aviso",
      "block:Palavra",
    ]);
    const [b1, , b2] = entries as [LiturgyBlock, unknown, LiturgyBlock];
    expect(b1).toMatchObject({ kind: "block", time: "09:00", cor: "#112233" });
    expect(b1.items.map((i) => i.id)).toEqual(["m1"]);
    expect(b1.items[0]).not.toHaveProperty("blocoId");
    expect(b2.items.map((i) => i.id)).toEqual(["bi1"]);
  });

  it("aceita o modelo novo com bloco objeto e item solto no mesmo array", () => {
    const entries: LiturgyEntry[] = [
      {
        kind: "block",
        id: "b1",
        label: "Culto",
        items: [newItem(T.MUSICA, { id: "m1", item: "Hino" })],
      },
      newItem(T.ANOTACAO, { id: "s1", item: "Lembrete" }),
    ];
    expect(normalizeLiturgyEntries(entries)).toEqual(entries);
  });

  it("trata bloco sem items ou sem id como bloco vazio com id gerado", () => {
    const entries = normalizeLiturgyEntries([
      { kind: "block", id: "b1", label: "Vazio" },
      { kind: "block", label: "Sem id" },
    ]);
    expect(entries[0]).toEqual({ kind: "block", id: "b1", label: "Vazio", items: [] });
    expect(entries[1]).toMatchObject({ kind: "block", label: "Sem id", items: [] });
    expect(typeof (entries[1] as LiturgyBlock).id).toBe("string");
    expect((entries[1] as LiturgyBlock).id).not.toBe("");
  });

  it("agenda entende entradas mistas: bloco com âncora e item solto no meio", () => {
    const entries: LiturgyEntry[] = [
      {
        kind: "block",
        id: "b1",
        label: "Abertura",
        time: "09:00",
        time_mode: "manual",
        items: [newItem(T.MUSICA, { id: "m1", item: "Hino", duration: 5 })],
      },
      newItem(T.ANOTACAO, { id: "s1", item: "Aviso", duration: 2, time_mode: "auto" }),
      {
        kind: "block",
        id: "b2",
        label: "Palavra",
        time: "09:30",
        time_mode: "manual",
        items: [newItem(T.BIBLIA, { id: "bi1", item: "Leitura", duration: 3 })],
      },
    ];
    const prepared = prepararAgendaEntries(entries);
    expect(prepared.map((e) => e.time)).toEqual(["09:00", "09:05", "09:30"]);
    const persisted = agendaEntriesParaPersistir(entries);
    expect(persisted[0]).toMatchObject({ time: "09:00", time_mode: "manual" });
    expect(persisted[1]).toMatchObject({ time: "", time_mode: "auto" });
    expect(persisted[2]).toMatchObject({ time: "09:30", time_mode: "manual" });
    expect((persisted[0] as LiturgyBlock).items[0].time).toBeUndefined();
  });
});
