import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";

import { describe, expect, it } from "vitest";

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

const hymn = (fill: boolean, withSong = true): LiturgyItem =>
  newItem(LiturgyItemTypeEnum.MUSICA, {
    id: "m1",
    item: "Música 1 – em pé",
    subtitle: "Ancião",
    duration: 4,
    ...(fill ? { fill: true } : {}),
    ...(withSong ? { id_music: 466, musica: 466 } : {}),
  });

const program = (): { plannedStart: string; entries: LiturgyEntry[] } => ({
  plannedStart: "08:55",
  entries: [
    {
      kind: "block",
      id: "s1",
      label: "Escola Sabatina",
      items: [
        hymn(true),
        newItem(LiturgyItemTypeEnum.ARQUIVO, {
          id: "f",
          subtipo: "dir",
          item: "Minuto da Saúde",
          duration: 1,
          dir: "igreja:Sábado/Minuto Saúde",
        }),
        newItem(LiturgyItemTypeEnum.ANOTACAO, {
          id: "n",
          item: "Lição nas classes",
          duration: 40,
        }),
      ],
    },
  ],
});

let n = 0;
const id = () => `id${++n}`;

describe("modelos de culto", () => {
  it("pendente é o que muda toda semana (ou escolher a música) e ainda não tem conteúdo", () => {
    expect(isPending(hymn(true, false))).toBe(true);
    expect(isPending(hymn(true))).toBe(false);
    expect(isPending(hymn(false, false))).toBe(true);
  });

  it("o modelo leva a estrutura; os itens da semana vão vazios", () => {
    const model = modelFromProgram(program(), "Sábado", new Date("2026-10-09T21:42:00Z"));
    expect(model).toMatchObject({
      id: "model:sabado",
      kind: "model",
      slug: "sabado",
      name: "Sábado",
      plannedStart: "08:55",
    });
    const [first, folder, note] = (model.entries[0] as LiturgyBlock).items;
    expect(first).toMatchObject({
      id: "m1",
      tipo: LiturgyItemTypeEnum.MUSICA,
      item: "Música 1 – em pé",
      subtitle: "Ancião",
      duration: 4,
      fill: true,
      escolha: true,
      musica: -1,
    });
    expect(first.id_music).toBeUndefined();
    expect(folder.dir).toBe("igreja:Sábado/Minuto Saúde");
    expect(note.item).toBe("Lição nas classes");
    expect(pendingItems(model).map((i) => i.item)).toEqual(["Música 1 – em pé"]);
  });

  it("o programa novo nasce com ids próprios e com as pendências", () => {
    const model = modelFromProgram(program(), "Sábado");
    const a = entriesFromModel(model, id);
    const b = entriesFromModel(model, id);
    const ids = (entries: LiturgyEntry[]) => {
      const firstBlock = entries[0] as LiturgyBlock;
      return [firstBlock.id, ...firstBlock.items.map((i) => i.id)];
    };
    expect(ids(a).some((x) => ids(b).includes(x))).toBe(false);
    expect(ids(a)).not.toContain("m1");
    expect(pendingItems({ entries: a })).toHaveLength(1);
    expect((a[0] as LiturgyBlock).items[1].dir).toBe("igreja:Sábado/Minuto Saúde");
  });

  it("mostra o que foi escolhido ao lado do título", () => {
    expect(contentLabel(hymn(true))).toBe("Música 1 – em pé");
    expect(contentLabel(hymn(false))).toBe("");
    expect(
      contentLabel(
        newItem(LiturgyItemTypeEnum.ARQUIVO, {
          id: "f",
          item: "Música Especial",
          subtitle: "Música Especial",
          dir: "/x/Música Especial",
          subtipo: "dir",
          fill: true,
          duration: 1,
        })
      )
    ).toBe("Música Especial");
  });

  it("nome do arquivo do modelo sem acento nem espaço", () => {
    expect(slugOf("Sábado manhã")).toBe("sabado-manha");
    expect(slugOf("  ")).toBe("modelo");
  });

  it("música para escolher depois conta como pendência e o modelo a deixa vazia", () => {
    const chooseLater: LiturgyItem = newItem(LiturgyItemTypeEnum.MUSICA, {
      id: "m2",
      item: "Música do momento",
      duration: 3,
      escolha: true,
      subtipo: "escolha",
    });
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
    const modelItem = (model.entries[0] as LiturgyBlock).items[0];
    expect(modelItem).toMatchObject({
      id: "m2",
      item: "Música do momento",
      fill: true,
    });
    expect(modelItem.id_music).toBeUndefined();
  });
});
