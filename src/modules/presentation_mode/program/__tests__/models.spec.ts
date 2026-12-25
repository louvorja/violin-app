import { describe, expect, it } from "vitest";
import type { ProgramBlock, ProgramEntry, ProgramItem } from "@/types/Presentation";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import {
  contentLabel,
  hasContent,
  isPending,
  modelFromProgram,
  pendingItems,
  entriesFromModel,
  slugOf,
} from "../models";

const hymn = (fill: boolean, withSong = true): ProgramItem => ({
  id: "m1",
  kind: "music",
  title: "Música 1 – em pé",
  subtitle: "Ancião",
  plannedMinutes: 4,
  ...(fill ? { fill: true } : {}),
  ...(withSong
    ? { liturgyItem: { id: "src", tipo: 1, id_music: 466, item: "Um Pouco Mais" } as never }
    : {}),
});

const program = (): { plannedStart: string; entries: ProgramEntry[] } => ({
  plannedStart: "08:55",
  entries: [
    {
      kind: "block",
      id: "s1",
      label: "Escola Sabatina",
      items: [
        hymn(true),
        {
          id: "f",
          kind: "folder",
          title: "Minuto da Saúde",
          plannedMinutes: 1,
          folder: "igreja:Sábado/Minuto Saúde",
        },
        { id: "n", kind: "note", title: "Lição nas classes", plannedMinutes: 40 },
      ],
    },
  ],
});

let n = 0;
const id = () => `id${++n}`;

describe("modelos de culto", () => {
  it("pendente é o que muda toda semana e ainda não tem conteúdo", () => {
    expect(isPending(hymn(true, false))).toBe(true);
    expect(isPending(hymn(true))).toBe(false);
    expect(isPending(hymn(false, false))).toBe(false);
  });

  it("o modelo leva a estrutura; os itens da semana vão vazios", () => {
    const model = modelFromProgram(program(), "Sábado", new Date("2026-10-09T21:42:00Z"));
    expect(model).toMatchObject({ id: "sabado", name: "Sábado", plannedStart: "08:55" });
    const [first, folder, note] = (model.entries[0] as ProgramBlock).items;
    expect(first).toEqual({
      id: "m1",
      kind: "music",
      title: "Música 1 – em pé",
      subtitle: "Ancião",
      plannedMinutes: 4,
      fill: true,
    });
    expect(folder.folder).toBe("igreja:Sábado/Minuto Saúde");
    expect(note.title).toBe("Lição nas classes");
    expect(pendingItems(model).map((i) => i.title)).toEqual(["Música 1 – em pé"]);
  });

  it("o programa novo nasce com ids próprios e com as pendências", () => {
    const model = modelFromProgram(program(), "Sábado");
    const a = entriesFromModel(model, id);
    const b = entriesFromModel(model, id);
    const ids = (entries: ProgramEntry[]) => {
      const firstBlock = entries[0] as ProgramBlock;
      return [firstBlock.id, ...firstBlock.items.map((i) => i.id)];
    };
    expect(ids(a).some((x) => ids(b).includes(x))).toBe(false);
    expect(ids(a)).not.toContain("m1");
    expect(pendingItems({ entries: a })).toHaveLength(1);
    expect((a[0] as ProgramBlock).items[1].folder).toBe("igreja:Sábado/Minuto Saúde");
  });

  it("mostra o que foi escolhido ao lado do título", () => {
    expect(contentLabel(hymn(true))).toBe("Um Pouco Mais");
    expect(contentLabel(hymn(false))).toBe("");
    expect(
      contentLabel({ ...hymn(true, false), kind: "folder", folder: "/x/Música Especial" })
    ).toBe("Música Especial");
  });

  it("nome do arquivo do modelo sem acento nem espaço", () => {
    expect(slugOf("Sábado manhã")).toBe("sabado-manha");
    expect(slugOf("  ")).toBe("modelo");
  });

  it("música para escolher depois conta como pendência e o modelo a deixa vazia", () => {
    const chooseLater: ProgramItem = {
      id: "m2",
      kind: "music",
      title: "Música do momento",
      plannedMinutes: 3,
      liturgyItem: newItem(LiturgyItemTypeEnum.MUSICA, {
        id: "src",
        item: "Música do momento",
        escolha: true,
        subtipo: "escolha",
      }),
    };
    expect(hasContent(chooseLater)).toBe(false);
    expect(isPending(chooseLater)).toBe(true);
    expect(isPending({ ...chooseLater, fill: true })).toBe(true);

    const model = modelFromProgram(
      {
        plannedStart: "09:00",
        entries: [{ kind: "block", id: "s1", label: "Culto", items: [chooseLater] }],
      },
      "Sábado"
    );
    const modelItem = (model.entries[0] as ProgramBlock).items[0];
    expect(modelItem).toMatchObject({
      id: "m2",
      title: "Música do momento",
      fill: true,
    });
    expect(modelItem.liturgyItem).toBeUndefined();
  });
});
