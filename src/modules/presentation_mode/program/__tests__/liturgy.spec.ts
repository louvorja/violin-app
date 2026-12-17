import { describe, it, expect } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { Program } from "@/types/Presentation";
import { importLiturgy, programToLiturgy } from "../liturgy";
import { newItem } from "@/modules/liturgy/item";

function ids() {
  let n = 0;
  return () => `id${++n}`;
}

const T = LiturgyItemTypeEnum;

describe("importar liturgia", () => {
  const announcements = [
    { id: "an1", title: "Semana da Família" },
    { id: "an2", title: "Batismo" },
    { id: "an3", title: "Ofertas" },
  ];

  const liturgy = [
    newItem(T.ANOTACAO, { id: "solto", item: "Aviso inicial", duration: 2 }),
    newItem(T.BLOCO, { id: "b1", item: "Abertura", time: "09:00" }),
    newItem(T.MUSICA, {
      id: "m1",
      item: "Firme nas Promessas",
      id_music: 10,
      musica: 10,
      duration: 5,
    }),
    newItem(T.ARQUIVO, {
      id: "f1",
      item: "Testemunho",
      dir: "C:\\Culto\\Testemunho.MP4",
      duration: 4,
    }),
    newItem(T.BLOCO, { id: "b2", item: "Anúncios", time: "09:20" }),
    newItem(T.ANUNCIOS, {
      id: "n1",
      item: "Anúncios da semana",
      anuncios_ids: ["an3", "an1"],
      duration: 6,
    }),
  ];

  it("vira sessões nos blocos e guarda o item de origem", () => {
    const result = importLiturgy(liturgy, {
      newId: ids(),
      defaultSessionLabel: "Geral",
      announcements,
    });

    expect(result.plannedStart).toBe("09:00");
    expect(result.sessions.map((s) => s.label)).toEqual(["Geral", "Abertura", "Anúncios"]);

    const [geral, abertura] = result.sessions;
    expect(geral.items[0]).toMatchObject({
      title: "Aviso inicial",
      kind: "note",
      plannedMinutes: 2,
    });
    expect(abertura.items.map((i) => i.kind)).toEqual(["music", "video"]);
    expect(abertura.items[0].liturgyItem).toMatchObject({ tipo: T.MUSICA, id_music: 10 });
  });

  it("anúncios viram sub-itens na ordem de projeção", () => {
    const result = importLiturgy(liturgy, {
      newId: ids(),
      defaultSessionLabel: "Geral",
      announcements,
    });
    const news = result.sessions[2].items[0];
    expect(news.kind).toBe("announcements");
    // A liturgia projeta na ordem global dos anúncios, não na da seleção.
    expect(news.children?.map((c) => c.ref)).toEqual(["an1", "an3"]);
  });

  it("item Bíblia leva o trecho e o título da referência", () => {
    const bible = {
      reference: "João 3:16 (NVI)",
      text: "Porque Deus amou o mundo…",
      book_id: 43,
      chapter: 3,
      verses: [16],
      version_id: 1,
    };
    const item = newItem(T.BIBLIA, { id: "bv", item: "João 3:16 (NVI)", bible, duration: 1 });
    const result = importLiturgy([item], {
      newId: ids(),
      defaultSessionLabel: "Geral",
      announcements,
    });

    const programItem = result.sessions[0].items[0];
    expect(programItem.kind).toBe("bible");
    expect(programItem.title).toBe("João 3:16 (NVI)");
    expect(programItem.bible).toEqual(bible);
  });

  it("anúncios sem seleção trazem todos", () => {
    const item = newItem(T.ANUNCIOS, { id: "x", item: "Todos" });
    const result = importLiturgy([item], {
      newId: ids(),
      defaultSessionLabel: "Geral",
      announcements,
    });
    expect(result.sessions[0].items[0].children).toHaveLength(3);
    expect(result.plannedStart).toBeNull();
  });
});

describe("salvar programa como liturgia", () => {
  const program: Program = {
    id: "2026-09-05",
    date: "2026-09-05",
    plannedStart: "09:00",
    createdAt: "",
    updatedAt: "",
    sessions: [
      {
        id: "s1",
        label: "Abertura",
        items: [
          {
            id: "i1",
            kind: "music",
            title: "Bendito Louvor",
            plannedMinutes: 6,
            liturgyItem: newItem(T.MUSICA, { id: "orig", id_music: 7, musica: 7, item: "Antigo" }),
          },
        ],
      },
      {
        id: "s2",
        label: "Palavra",
        items: [
          {
            id: "i2",
            kind: "bible",
            title: "Leitura bíblica",
            plannedMinutes: 2,
            bible: {
              reference: "João 3:16",
              text: "Porque Deus amou…",
              book_id: 43,
              chapter: 3,
              verses: [16],
            },
          },
        ],
      },
    ],
  };

  it("item Bíblia conserva a cor e o overlay do item de origem", () => {
    const passage = {
      reference: "João 3:16 (NVI)",
      text: "Porque Deus amou o mundo…",
      book_id: 43,
      chapter: 3,
      verses: [16],
      version_id: 1,
    };
    const liturgyItem = newItem(T.BIBLIA, {
      id: "orig",
      item: "Leitura",
      cor: "#112233",
      linked_overlay_id: "overlay-1",
      bible: passage,
    });
    const withLiturgyItem: Program = {
      ...program,
      sessions: [
        {
          id: "s1",
          label: "Palavra",
          items: [
            {
              id: "i1",
              kind: "bible",
              title: "Leitura",
              plannedMinutes: 1,
              bible: passage,
              liturgyItem,
            },
          ],
        },
      ],
    };

    const items = programToLiturgy(withLiturgyItem, ids());
    expect(items[1]).toMatchObject({
      tipo: T.BIBLIA,
      cor: "#112233",
      linked_overlay_id: "overlay-1",
      bible: passage,
      item: "Leitura",
      subitem: "João 3:16 (NVI)",
    });
  });

  it("cada sessão vira bloco com horário e os itens voltam ao tipo de origem", () => {
    const items = programToLiturgy(program, ids());
    expect(items.map((i) => i.tipo)).toEqual([T.BLOCO, T.MUSICA, T.BLOCO, T.BIBLIA]);
    expect(items[0]).toMatchObject({ item: "Abertura", time: "09:00" });
    expect(items[2]).toMatchObject({ item: "Palavra", time: "09:06" });
    expect(items[1]).toMatchObject({
      item: "Bendito Louvor",
      id_music: 7,
      duration: 6,
      blocoId: items[0].id,
    });
    expect(items[3]).toMatchObject({
      item: "Leitura bíblica",
      subitem: "João 3:16",
      bible: { book_id: 43, chapter: 3, verses: [16] },
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });
});
