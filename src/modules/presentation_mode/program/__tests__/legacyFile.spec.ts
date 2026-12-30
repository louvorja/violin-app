import type { ModelDoc, ProgramDoc } from "@/types/WorshipDoc";
import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import { normalizeProgramDoc } from "@/helpers/WorshipDocs";
import { toLegacyModel, toLegacyProgram } from "../legacyFile";


const baseProgram = (entries: ProgramDoc["entries"]): ProgramDoc => ({
  id: "22222222-2222-4222-8222-222222222222",
  kind: "program",
  name: "Programa 2026-12-25",
  color: "#00004F",
  binding: null,
  date: "2026-12-25",
  plannedStart: "09:00",
  entries,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

const model = (entries: ModelDoc["entries"]): ModelDoc => ({
  id: "model:sabado",
  kind: "model",
  slug: "sabado",
  name: "Sábado",
  plannedStart: "09:00",
  entries,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

describe("conversão da pasta da igreja (version 1)", () => {
  it("metadados do documento viajam no arquivo da pasta da igreja", () => {
    const program: ProgramDoc = {
      ...baseProgram([]),
      name: "Culto de sábado",
      color: "#123456",
      binding: { type: "day_of_week", value: "6" },
    };
    const file = toLegacyProgram(program);
    expect(normalizeProgramDoc(file)).toMatchObject({
      name: "Culto de sábado",
      color: "#123456",
      binding: { type: "day_of_week", value: "6" },
    });
  });

  it("arquivo antigo sem metadados ganha nome, cor e vínculo padrão", () => {
    const file = toLegacyProgram(baseProgram([]));
    delete file.name;
    delete file.color;
    delete file.binding;
    expect(normalizeProgramDoc(file)).toMatchObject({
      name: "Programa 2026-12-25",
      color: "#00004F",
      binding: null,
    });
  });

  it("anúncios sem seleção (todos) não viram seleção vazia no arquivo", () => {
    const program = baseProgram([
      newItem(LiturgyItemTypeEnum.ANUNCIOS, { id: "a", item: "Avisos", duration: 2 }),
    ]);
    const file = toLegacyProgram(program) as { entries: Record<string, unknown>[] };
    expect(file.entries[0]).not.toHaveProperty("children");
    expect(file.entries[0].liturgyItem as Record<string, unknown>).not.toHaveProperty(
      "anuncios_ids"
    );
    const back = normalizeProgramDoc(file)!;
    const item = back.entries[0] as unknown as Record<string, unknown>;
    expect(item.children).toBeUndefined();

    const modelFile = toLegacyModel(
      model([
        newItem(LiturgyItemTypeEnum.ANUNCIOS, {
          id: "a",
          item: "Avisos",
          duration: 2,
          children: [{ id: "c1", title: "Aviso", kind: "announcements", ref: "an1" }],
        }),
      ])
    ) as { entries: Record<string, unknown>[] };
    expect(modelFile.entries[0]).toMatchObject({
      children: [expect.objectContaining({ ref: "an1" })],
    });
    expect((modelFile.entries[0].liturgyItem as Record<string, unknown>).anuncios_ids).toEqual([
      "an1",
    ]);
  });

  it("anotação preserva texto e subtítulo no ida e volta", () => {
    const program = baseProgram([
      newItem(LiturgyItemTypeEnum.ANOTACAO, {
        id: "n",
        item: "Aviso",
        subitem: "Texto da nota",
        subtitle: "Legenda",
        duration: 1,
      }),
    ]);
    const file = toLegacyProgram(program) as { entries: Record<string, unknown>[] };
    expect(file.entries[0]).toMatchObject({ notes: "Texto da nota", subtitle: "Legenda" });
    const back = normalizeProgramDoc(file)!;
    const item = back.entries[0] as unknown as Record<string, unknown>;
    expect(item).toMatchObject({ subitem: "Texto da nota", subtitle: "Legenda" });
  });

  it("pasta preserva hora, fill e subtítulo no arquivo antigo", () => {
    const program = baseProgram([
      newItem(LiturgyItemTypeEnum.ARQUIVO, {
        id: "f",
        item: "Série",
        subtitle: "Pasta da igreja",
        subtipo: "dir",
        dir: "igreja:Sábado/Série",
        duration: 5,
        time: "19:00",
        time_mode: "manual",
        fill: true,
      }),
    ]);
    const file = toLegacyProgram(program) as { entries: Record<string, unknown>[] };
    expect(file.entries[0]).toMatchObject({
      kind: "folder",
      folder: "igreja:Sábado/Série",
      time: "19:00",
      time_mode: "manual",
      fill: true,
      subtitle: "Pasta da igreja",
    });
  });
});
