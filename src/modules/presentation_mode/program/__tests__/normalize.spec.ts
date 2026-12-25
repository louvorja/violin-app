import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import type { Program, ProgramBlock, ProgramEntry, ProgramItem } from "@/types/Presentation";
import { isCultoBloco } from "@/types/Worship";
import { normalizeProgram, normalizeProgramItem } from "../normalize";
import { mapPaths } from "../portable";

const liturgyItem = newItem(LiturgyItemTypeEnum.MUSICA, {
  id: "l1",
  item: "Hino",
  id_music: 7,
  musica: 7,
});

const item = (extra: Record<string, unknown> = {}): ProgramItem =>
  ({
    id: "i1",
    kind: "music",
    title: "Hino",
    plannedMinutes: 3,
    ...extra,
  }) as ProgramItem;

const block = (items: ProgramItem[], extra: Partial<ProgramBlock> = {}): ProgramBlock => ({
  kind: "block",
  id: "s1",
  label: "Culto",
  items,
  ...extra,
});

const program = (entries: ProgramEntry[]): Program => ({
  id: "2026-12-09",
  date: "2026-12-09",
  plannedStart: "09:00",
  entries,
  createdAt: "",
  updatedAt: "",
});

describe("normalizeProgram", () => {
  it("traz `source` legado para `liturgyItem` e remove a chave antiga", () => {
    const normalized = normalizeProgramItem(item({ source: liturgyItem }) as ProgramItem);

    expect(normalized.liturgyItem).toEqual(liturgyItem);
    expect(normalized).not.toHaveProperty("source");
  });

  it("quando as duas chaves existem, o `liturgyItem` vence", () => {
    const old = { ...liturgyItem, id: "old" };
    const current = { ...liturgyItem, id: "current" };
    const normalized = normalizeProgramItem(
      item({ source: old, liturgyItem: current }) as ProgramItem
    );

    expect(normalized.liturgyItem).toEqual(current);
    expect(normalized).not.toHaveProperty("source");
  });

  it("normaliza itens dentro de blocos e itens soltos", () => {
    const doc = program([
      block([item({ source: liturgyItem })]),
      item({ id: "solto", source: liturgyItem }),
    ]);
    const normalized = normalizeProgram(doc);
    const first = normalized.entries[0] as ProgramBlock;
    expect(isCultoBloco(first)).toBe(true);
    expect(first.items[0].liturgyItem).toEqual(liturgyItem);
    expect(first.items[0]).not.toHaveProperty("source");
    expect((normalized.entries[1] as ProgramItem).liturgyItem).toEqual(liturgyItem);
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
        items: [expect.objectContaining({ id: "i1", liturgyItem })],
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
    const mappedBlock = mapped.entries[0] as ProgramBlock;
    const mappedItem = mappedBlock.items[0];

    expect(mappedItem.liturgyItem?.dir).toBe("/acervo/Sábado/video.mp4");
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
    const first = normalized.entries[0] as ProgramBlock;
    expect(first.items[0].liturgyItem).toEqual(liturgyItem);
    expect(first.items[0]).not.toHaveProperty("source");
  });
});
