import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import type { Program, ProgramItem } from "@/types/Presentation";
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

const program = (items: ProgramItem[]): Program => ({
  id: "2026-12-09",
  date: "2026-12-09",
  plannedStart: "09:00",
  sessions: [{ id: "s1", label: "Culto", items }],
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

  it("percorre as sessões sem alterar o documento quando já está migrado", () => {
    const doc = program([item({ liturgyItem })]);
    expect(normalizeProgram(doc)).toBe(doc);
  });

  it("mapPaths normaliza `source` legado e converte o caminho da igreja", () => {
    const file = newItem(LiturgyItemTypeEnum.ARQUIVO, {
      id: "l2",
      dir: "igreja:Sábado/video.mp4",
      item: "Vídeo",
    });
    const mapped = mapPaths(program([item({ source: file })]), (p) =>
      p.replace("igreja:", "/acervo/")
    );
    const mappedItem = mapped.sessions[0].items[0];

    expect(mappedItem.liturgyItem?.dir).toBe("/acervo/Sábado/video.mp4");
    expect(mappedItem).not.toHaveProperty("source");
  });

  it("não quebra com documento sem sessões válidas", () => {
    const broken = { sessions: null } as unknown as Program;
    expect(normalizeProgram(broken)).toBe(broken);
  });

  it("migra os itens de todas as sessões", () => {
    const legacy = program([item({ source: liturgyItem })]);
    const normalized = normalizeProgram(legacy);

    expect(normalized).not.toBe(legacy);
    expect(normalized.sessions[0].items[0].liturgyItem).toEqual(liturgyItem);
    expect(normalized.sessions[0].items[0]).not.toHaveProperty("source");
  });
});
