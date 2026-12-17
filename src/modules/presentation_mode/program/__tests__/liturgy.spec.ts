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

  it("anúncios viram sub-itens na ordem de projeção e sincronizam os ids", () => {
    const result = importLiturgy(liturgy, {
      newId: ids(),
      defaultSessionLabel: "Geral",
      announcements,
    });
    const news = result.sessions[2].items[0];
    expect(news.kind).toBe("announcements");
    // A seleção manda na ordem de projeção; a lista do programa e a liturgia ficam iguais.
    expect(news.children?.map((c) => c.ref)).toEqual(["an3", "an1"]);
    expect(news.liturgyItem?.anuncios_ids).toEqual(["an3", "an1"]);
  });

  it("preserva âncoras de bloco/item e descarta agenda e checked da liturgia", () => {
    const anchored = [
      newItem(T.BLOCO, { id: "b1", item: "Abertura", time: "09:00" }),
      newItem(T.ANOTACAO, {
        id: "a1",
        item: "Aviso",
        duration: 5,
        checked: "16/12/2026",
        blocoId: "b1",
      }),
      newItem(T.BLOCO, { id: "b2", item: "Palavra", time: "09:20" }),
      newItem(T.ANOTACAO, {
        id: "a2",
        item: "Estudo",
        duration: 10,
        time: "09:25",
        time_mode: "manual",
      }),
    ];
    const result = importLiturgy(anchored, { newId: ids(), defaultSessionLabel: "Geral" });

    expect(result.plannedStart).toBe("09:00");
    const [abertura, palavra] = result.sessions;
    expect(abertura.time).toBeUndefined();
    expect(palavra).toMatchObject({ time: "09:20", time_mode: "manual" });
    expect(palavra.items[0]).toMatchObject({ time: "09:25", time_mode: "manual" });
    const saved = abertura.items[0].liturgyItem!;
    expect(saved).not.toHaveProperty("checked");
    expect(saved).not.toHaveProperty("time");
    expect(saved).not.toHaveProperty("time_mode");
    expect(saved).not.toHaveProperty("blocoId");
  });

  it("música para escolher depois vira pendência de toda semana no programa", () => {
    const item = newItem(T.MUSICA, {
      id: "m-escolha",
      item: "Música do momento",
      escolha: true,
      subtipo: "escolha",
    });
    const result = importLiturgy([item], { newId: ids(), defaultSessionLabel: "Geral" });
    expect(result.sessions[0].items[0]).toMatchObject({
      kind: "music",
      fill: true,
      liturgyItem: { escolha: true },
    });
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

  it("sessão e item com âncora manual exportam o horário escolhido", () => {
    const doc: Program = {
      ...program,
      sessions: [
        {
          id: "s1",
          label: "Abertura",
          items: [
            {
              id: "a",
              kind: "note",
              title: "Aviso",
              plannedMinutes: 5,
              liturgyItem: newItem(T.ANOTACAO, { id: "la", item: "Aviso" }),
            },
          ],
        },
        {
          id: "s2",
          label: "Palavra",
          time: "09:30",
          time_mode: "manual",
          items: [
            {
              id: "b",
              kind: "note",
              title: "Leitura",
              plannedMinutes: 10,
              time: "09:35",
              time_mode: "manual",
              liturgyItem: newItem(T.ANOTACAO, { id: "lb", item: "Leitura" }),
            },
          ],
        },
      ],
    };

    const items = programToLiturgy(doc, ids());
    expect(items[0]).toMatchObject({ tipo: T.BLOCO, item: "Abertura", time: "09:00" });
    expect(items[1].time_mode).toBeUndefined();
    expect(items[2]).toMatchObject({
      tipo: T.BLOCO,
      item: "Palavra",
      time: "09:30",
      time_mode: "manual",
    });
    expect(items[3]).toMatchObject({
      tipo: T.ANOTACAO,
      item: "Leitura",
      time: "09:35",
      time_mode: "manual",
      blocoId: items[2].id,
    });
  });

  it("momento, pasta e pendência viram itens de liturgia executáveis", () => {
    const doc: Program = {
      ...program,
      sessions: [
        {
          id: "s1",
          label: "Culto",
          items: [
            {
              id: "m",
              kind: "moment",
              title: "Anúncios",
              plannedMinutes: 3,
              children: [
                {
                  id: "c1",
                  kind: "image",
                  title: "Foto 1",
                  path: "/midia/foto.jpg",
                  seconds: 90,
                },
                { id: "c2", kind: "video", title: "Vídeo 1", path: "/midia/video.mp4" },
              ],
            },
            {
              id: "f",
              kind: "folder",
              title: "Série",
              plannedMinutes: 5,
              folder: "/series/serie",
            },
            {
              id: "n",
              kind: "note",
              title: "Hino 1",
              plannedMinutes: 4,
              fill: true,
              notes: "Escolher",
            },
          ],
        },
      ],
    };

    const items = programToLiturgy(doc, ids());
    expect(items.map((i) => i.tipo)).toEqual([
      T.BLOCO,
      T.ARQUIVO,
      T.ARQUIVO,
      T.ARQUIVO,
      T.ANOTACAO,
    ]);
    expect(items[1]).toMatchObject({
      tipo: T.ARQUIVO,
      dir: "/midia/foto.jpg",
      item: "Foto 1",
      duration: 2,
      blocoId: items[0].id,
    });
    expect(items[2]).toMatchObject({ dir: "/midia/video.mp4", item: "Vídeo 1" });
    expect(items[3]).toMatchObject({
      tipo: T.ARQUIVO,
      dir: "/series/serie",
      subtipo: "dir",
      item: "Série",
      duration: 5,
    });
    expect(items[4]).toMatchObject({ tipo: T.ANOTACAO, item: "Hino 1", subitem: "Escolher" });
  });

  it("anúncios exportam a seleção/ordem dos filhos e preservam overlays", () => {
    const doc: Program = {
      ...program,
      sessions: [
        {
          id: "s1",
          label: "Culto",
          items: [
            {
              id: "a",
              kind: "announcements",
              title: "Avisos",
              plannedMinutes: 4,
              liturgyItem: newItem(T.ANUNCIOS, {
                id: "l-a",
                item: "Avisos",
                anuncios_ids: ["antigo"],
                cor: "#123456",
                linked_overlay_id: "overlay-a",
              }),
              children: [
                { id: "c1", title: "B", kind: "image", ref: "an2" },
                { id: "c2", title: "A", kind: "image", ref: "an1" },
              ],
            },
            {
              id: "o",
              kind: "overlay",
              title: "Logo",
              plannedMinutes: 1,
              liturgyItem: newItem(T.OVERLAY, {
                id: "l-o",
                item: "Logo",
                overlay_id: "slot-1",
                overlay_action: "deactivate",
                cor: "#654321",
              }),
            },
          ],
        },
      ],
    };

    const items = programToLiturgy(doc, ids());
    expect(items[1]).toMatchObject({
      tipo: T.ANUNCIOS,
      anuncios_ids: ["an2", "an1"],
      cor: "#123456",
      linked_overlay_id: "overlay-a",
    });
    expect(items[2]).toMatchObject({
      tipo: T.OVERLAY,
      overlay_id: "slot-1",
      overlay_action: "deactivate",
      cor: "#654321",
    });
  });
});
