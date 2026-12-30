import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";


import { normalizeProgram, normalizeProgramItem } from "../normalize";
import { mapPaths } from "../portable";

const liturgyItem = newItem(LiturgyItemTypeEnum.MUSICA, {
  id: "l1",
  item: "Hino",
  id_music: 7,
  musica: 7,
});

const item = (extra: Record<string, unknown> = {}): LiturgyItem =>
  ({
    id: "i1",
    kind: "music",
    title: "Hino",
    plannedMinutes: 3,
    ...extra,
  }) as unknown as LiturgyItem;

const block = (items: LiturgyItem[], extra: Partial<LiturgyBlock> = {}): LiturgyBlock => ({
  kind: "block",
  id: "s1",
  label: "Culto",
  items,
  ...extra,
});

const program = (entries: LiturgyEntry[]): Program => ({
  id: "44444444-4444-4444-8444-444444444444",
  kind: "program",
  name: "Programa 2026-12-09",
  color: "#00004F",
  binding: null,
  date: "2026-12-09",
  plannedStart: "09:00",
  entries,
  createdAt: "",
  updatedAt: "",
});

describe("normalizeProgram", () => {
  it("achata o item antigo com `source` no item único e remove as chaves antigas", () => {
    const normalized = normalizeProgramItem(item({ source: liturgyItem }));

    expect(normalized).toMatchObject({
      id: "i1",
      tipo: LiturgyItemTypeEnum.MUSICA,
      item: "Hino",
      duration: 3,
      id_music: 7,
      musica: 7,
    });
    expect(normalized).not.toHaveProperty("source");
    expect(normalized).not.toHaveProperty("liturgyItem");
    expect(normalized).not.toHaveProperty("kind");
    expect(normalized).not.toHaveProperty("title");
    expect(normalized).not.toHaveProperty("plannedMinutes");
  });

  it("quando as duas chaves existem, o `liturgyItem` vence", () => {
    const old = newItem(LiturgyItemTypeEnum.MUSICA, { id: "old", subtipo: "sung" });
    const current = newItem(LiturgyItemTypeEnum.MUSICA, { id: "current", subtipo: "pb" });
    const normalized = normalizeProgramItem(item({ source: old, liturgyItem: current }));

    expect(normalized.subtipo).toBe("pb");
    expect(normalized).not.toHaveProperty("source");
  });

  it("normaliza itens dentro de blocos e itens soltos", () => {
    const doc = program([
      block([item({ source: liturgyItem })]),
      item({ id: "solto", source: liturgyItem }),
    ]);
    const normalized = normalizeProgram(doc);
    const first = normalized.entries[0] as LiturgyBlock;
    expect(isWorshipBlock(first)).toBe(true);
    expect(first.items[0]).toMatchObject({ id: "i1", tipo: LiturgyItemTypeEnum.MUSICA });
    expect(first.items[0]).not.toHaveProperty("source");
    expect(normalized.entries[1]).toMatchObject({ id: "solto", tipo: LiturgyItemTypeEnum.MUSICA });
  });

  it("aceita o formato legado com `sessions` e converte para `entries`", () => {
    const legacy = {
      id: "2026-12-09",
      date: "2026-12-09",
      plannedStart: "09:00",
      sessions: [
        {
          id: "s1",
          label: "Culto",
          time: "09:10",
          time_mode: "manual",
          items: [item({ source: liturgyItem })],
        },
      ],
      createdAt: "",
      updatedAt: "",
    } as unknown as Program;
    const normalized = normalizeProgram(legacy);
    expect(normalized).not.toHaveProperty("sessions");
    expect(normalized.entries).toEqual([
      {
        kind: "block",
        id: "s1",
        label: "Culto",
        time: "09:10",
        time_mode: "manual",
        items: [expect.objectContaining({ id: "i1", tipo: LiturgyItemTypeEnum.MUSICA })],
      },
    ]);
  });

  it("trata bloco sem `items` como bloco vazio", () => {
    const normalized = normalizeProgram({
      ...program([]),
      entries: [{ kind: "block", id: "b1", label: "Vazio" }],
    } as unknown as Program);
    expect(normalized.entries).toEqual([{ kind: "block", id: "b1", label: "Vazio", items: [] }]);
  });

  it("mapPaths normaliza `source` legado e converte o caminho da igreja", () => {
    const file = newItem(LiturgyItemTypeEnum.ARQUIVO, {
      id: "l2",
      dir: "igreja:Sábado/video.mp4",
      item: "Vídeo",
    });
    const mapped = mapPaths(program([block([item({ source: file })])]), (p) =>
      p.replace("igreja:", "/acervo/")
    );
    const mappedBlock = mapped.entries[0] as LiturgyBlock;
    const mappedItem = mappedBlock.items[0];

    expect(mappedItem.dir).toBe("/acervo/Sábado/video.mp4");
    expect(mappedItem).not.toHaveProperty("source");
  });

  it("não quebra com documento sem entradas/sessões válidas", () => {
    const broken = { sessions: null } as unknown as Program;
    expect(normalizeProgram(broken).entries).toEqual([]);
  });

  it("migra os itens de todas as entradas", () => {
    const legacy = program([block([item({ source: liturgyItem })])]);
    const normalized = normalizeProgram(legacy);

    expect(normalized).not.toBe(legacy);
    const first = normalized.entries[0] as LiturgyBlock;
    expect(first.items[0]).toMatchObject({ id: "i1", tipo: LiturgyItemTypeEnum.MUSICA });
    expect(first.items[0]).not.toHaveProperty("source");
  });
});
