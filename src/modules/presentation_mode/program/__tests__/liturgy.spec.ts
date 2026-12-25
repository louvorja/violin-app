import { describe, it, expect } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { isCultoBloco } from "@/types/Worship";
import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { Program, ProgramBlock, ProgramEntry, ProgramItem } from "@/types/Presentation";
import { newItem } from "@/modules/liturgy/item";
import { normalizeLiturgyEntries } from "@/modules/liturgy/entries";
import { importLiturgy, programToLiturgy } from "../liturgy";

function ids() {
  let n = 0;
  return () => `id${++n}`;
}

const T = LiturgyItemTypeEnum;

const block = (
  id: string,
  label: string,
  items: LiturgyItem[],
  extra: Partial<LiturgyBlock> = {}
): LiturgyBlock => ({
  kind: "block",
  id,
  label,
  items,
  ...extra,
});

const pblock = (
  id: string,
  label: string,
  items: ProgramItem[],
  extra: Partial<ProgramBlock> = {}
): ProgramBlock => ({ kind: "block", id, label, items, ...extra });

describe("importar liturgia", () => {
  const announcements = [
    { id: "an1", title: "Semana da Família" },
    { id: "an2", title: "Batismo" },
    { id: "an3", title: "Ofertas" },
  ];

  const entries: LiturgyEntry[] = [
    newItem(T.ANOTACAO, { id: "solto", item: "Aviso inicial", duration: 2 }),
    block(
      "b1",
      "Abertura",
      [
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
      ],
      { time: "09:00", time_mode: "manual" }
    ),
    block(
      "b2",
      "Anúncios",
      [
        newItem(T.ANUNCIOS, {
          id: "n1",
          item: "Anúncios da semana",
          anuncios_ids: ["an3", "an1"],
          duration: 6,
        }),
      ],
      { time: "09:20", time_mode: "manual" }
    ),
  ];

  it("vira blocos e itens soltos, guardando o item de origem", () => {
    const result = importLiturgy(entries, {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });

    expect(result.plannedStart).toBe("09:00");
    expect(result.entries[0]).toMatchObject({ id: "id1", kind: "note", title: "Aviso inicial" });
    const [abertura, anuncios] = result.entries.filter(isCultoBloco) as ProgramBlock[];
    expect(abertura.label).toBe("Abertura");
    expect(abertura.items.map((i) => i.kind)).toEqual(["music", "video"]);
    expect(abertura.items[0].liturgyItem).toMatchObject({ tipo: T.MUSICA, id_music: 10 });
    expect(abertura).toMatchObject({ time: "09:00", time_mode: "manual" });
    expect(anuncios).toMatchObject({ time: "09:20", time_mode: "manual" });
  });

  it("preserva a cor do bloco da liturgia", () => {
    const result = importLiturgy([block("b1", "Abertura", [], { cor: "#112233" })], {
      newId: ids(),
      defaultBlockLabel: "Geral",
    });
    expect(result.entries[0]).toMatchObject({ kind: "block", label: "Abertura", cor: "#112233" });
  });

  it("anúncios viram sub-itens na ordem de projeção e sincronizam os ids", () => {
    const result = importLiturgy(entries, {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });
    const anuncios = (result.entries.filter(isCultoBloco) as ProgramBlock[])[1];
    const news = anuncios.items[0];
    expect(news.kind).toBe("announcements");
    expect(news.children?.map((c) => c.ref)).toEqual(["an3", "an1"]);
    expect(news.liturgyItem?.anuncios_ids).toEqual(["an3", "an1"]);
  });

  it("preserva âncoras de bloco/item e descarta agenda e checked da liturgia", () => {
    const anchored: LiturgyEntry[] = [
      block(
        "b1",
        "Abertura",
        [
          newItem(T.ANOTACAO, {
            id: "a1",
            item: "Aviso",
            duration: 5,
            checked: "16/12/2026",
          }),
        ],
        { time: "09:00", time_mode: "manual" }
      ),
      newItem(T.ANOTACAO, {
        id: "a2",
        item: "Estudo",
        duration: 10,
        time: "09:25",
        time_mode: "manual",
      }),
      block("b2", "Palavra", [], { time: "09:40", time_mode: "manual" }),
    ];
    const result = importLiturgy(anchored, { newId: ids(), defaultBlockLabel: "Geral" });
    expect(result.plannedStart).toBe("09:00");
    const [abertura, palavra] = result.entries.filter(isCultoBloco) as ProgramBlock[];
    expect(abertura.time).toBeUndefined();
    expect(palavra).toMatchObject({ time: "09:40", time_mode: "manual" });
    const loose = result.entries.find((entry) => !isCultoBloco(entry)) as ProgramItem;
    expect(loose).toMatchObject({ time: "09:25", time_mode: "manual" });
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
    const result = importLiturgy([item], { newId: ids(), defaultBlockLabel: "Geral" });
    expect(result.entries[0]).toMatchObject({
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
      defaultBlockLabel: "Geral",
      announcements,
    });

    const programItem = result.entries[0] as ProgramItem;
    expect(programItem.kind).toBe("bible");
    expect(programItem.title).toBe("João 3:16 (NVI)");
    expect(programItem.bible).toEqual(bible);
  });

  it("anúncios sem seleção trazem todos", () => {
    const item = newItem(T.ANUNCIOS, { id: "x", item: "Todos" });
    const result = importLiturgy([item], {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });
    const programItem = result.entries[0] as ProgramItem;
    expect(programItem.children).toHaveLength(3);
    expect(result.plannedStart).toBeNull();
  });

  it("aceita o formato antigo plano (itens BLOCO + blocoId) ao normalizar", () => {
    const legacy = normalizeLiturgyEntries([
      newItem(T.BLOCO, { id: "b1", item: "Abertura" }),
      newItem(T.ANOTACAO, { id: "a1", item: "Aviso", blocoId: "b1" }),
      newItem(T.ANOTACAO, { id: "solto", item: "Solto" }),
    ]);
    expect(legacy[0]).toMatchObject({ kind: "block", label: "Abertura" });
    expect((legacy[0] as LiturgyBlock).items.map((i) => i.id)).toEqual(["a1"]);
    expect(legacy[1]).toMatchObject({ id: "solto" });
  });
});

describe("salvar programa como liturgia", () => {
  const program: Program = {
    id: "2026-09-05",
    date: "2026-09-05",
    plannedStart: "09:00",
    createdAt: "",
    updatedAt: "",
    entries: [
      pblock("s1", "Abertura", [
        {
          id: "i1",
          kind: "music",
          title: "Bendito Louvor",
          plannedMinutes: 6,
          liturgyItem: newItem(T.MUSICA, { id: "orig", id_music: 7, musica: 7, item: "Antigo" }),
        },
      ]),
      pblock("s2", "Palavra", [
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
      ]),
    ].filter(Boolean) as ProgramEntry[],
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
      entries: [
        pblock("s1", "Palavra", [
          {
            id: "i1",
            kind: "bible",
            title: "Leitura",
            plannedMinutes: 1,
            bible: passage,
            liturgyItem,
          },
        ]),
      ],
    };

    const entries = programToLiturgy(withLiturgyItem, ids());
    const bloco = entries[0] as LiturgyBlock;
    expect(bloco.kind).toBe("block");
    expect(bloco.items[0]).toMatchObject({
      tipo: T.BIBLIA,
      cor: "#112233",
      linked_overlay_id: "overlay-1",
      bible: passage,
      item: "Leitura",
      subitem: "João 3:16 (NVI)",
    });
  });

  it("cada bloco vira bloco com horário e os itens voltam ao tipo de origem", () => {
    const entries = programToLiturgy(program, ids());
    const [abertura, palavra] = entries as LiturgyBlock[];
    expect(abertura).toMatchObject({ kind: "block", label: "Abertura", time: "09:00" });
    expect(palavra).toMatchObject({ kind: "block", label: "Palavra", time: "09:06" });
    expect(abertura.items[0]).toMatchObject({
      tipo: T.MUSICA,
      item: "Bendito Louvor",
      id_music: 7,
      duration: 6,
    });
    expect(palavra.items[0]).toMatchObject({
      tipo: T.BIBLIA,
      item: "Leitura bíblica",
      subitem: "João 3:16",
      bible: { book_id: 43, chapter: 3, verses: [16] },
    });
  });

  it("bloco manual preserva horário escolhido e item solto mantém posição", () => {
    const doc: Program = {
      ...program,
      entries: [
        pblock("s1", "Abertura", [
          {
            id: "a",
            kind: "note",
            title: "Aviso",
            plannedMinutes: 5,
            liturgyItem: newItem(T.ANOTACAO, { id: "la", item: "Aviso" }),
          },
        ]),
        {
          id: "solto",
          kind: "note",
          title: "Solto",
          plannedMinutes: 2,
          time: "09:20",
          time_mode: "manual",
          liturgyItem: newItem(T.ANOTACAO, { id: "ls", item: "Solto" }),
        },
        pblock(
          "s2",
          "Palavra",
          [
            {
              id: "b",
              kind: "note",
              title: "Leitura",
              plannedMinutes: 10,
              liturgyItem: newItem(T.ANOTACAO, { id: "lb", item: "Leitura" }),
            },
          ],
          { time: "09:30", time_mode: "manual" }
        ),
      ].filter(Boolean) as ProgramEntry[],
    };

    const result = programToLiturgy(doc, ids());
    expect(result[0]).toMatchObject({
      kind: "block",
      label: "Abertura",
      time: "09:00",
      time_mode: "manual",
    });
    expect(result[1]).toMatchObject({ item: "Solto", time: "09:20", time_mode: "manual" });
    expect(result[2]).toMatchObject({
      kind: "block",
      label: "Palavra",
      time: "09:30",
      time_mode: "manual",
    });
  });

  it("momento, pasta e pendência viram itens de liturgia executáveis", () => {
    const doc: Program = {
      ...program,
      entries: [
        pblock("s1", "Culto", [
          {
            id: "m",
            kind: "moment",
            title: "Anúncios",
            plannedMinutes: 3,
            children: [
              { id: "c1", kind: "image", title: "Foto 1", path: "/midia/foto.jpg", seconds: 90 },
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
        ]),
      ].filter(Boolean) as ProgramEntry[],
    };

    const result = programToLiturgy(doc, ids());
    const bloco = result[0] as LiturgyBlock;
    expect(bloco.items.map((i) => i.tipo)).toEqual([T.ARQUIVO, T.ARQUIVO, T.ARQUIVO, T.ANOTACAO]);
    expect(bloco.items[0]).toMatchObject({
      tipo: T.ARQUIVO,
      dir: "/midia/foto.jpg",
      item: "Foto 1",
      duration: 2,
    });
    expect(bloco.items[2]).toMatchObject({
      tipo: T.ARQUIVO,
      dir: "/series/serie",
      subtipo: "dir",
      item: "Série",
      duration: 5,
    });
    expect(bloco.items[3]).toMatchObject({ tipo: T.ANOTACAO, item: "Hino 1", subitem: "Escolher" });
  });

  it("anúncios exportam a seleção/ordem dos filhos e preservam overlays", () => {
    const doc: Program = {
      ...program,
      entries: [
        pblock("s1", "Culto", [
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
        ]),
      ].filter(Boolean) as ProgramEntry[],
    };

    const bloco = programToLiturgy(doc, ids())[0] as LiturgyBlock;
    expect(bloco.items[0]).toMatchObject({
      tipo: T.ANUNCIOS,
      anuncios_ids: ["an2", "an1"],
      cor: "#123456",
      linked_overlay_id: "overlay-a",
    });
    expect(bloco.items[1]).toMatchObject({
      tipo: T.OVERLAY,
      overlay_id: "slot-1",
      overlay_action: "deactivate",
      cor: "#654321",
    });
  });

  it("descarta agenda e marcação antigas do liturgyItem ao devolver para liturgia", () => {
    const doc: Program = {
      ...program,
      entries: [
        pblock("s1", "Culto", [
          {
            id: "i1",
            kind: "note",
            title: "Aviso",
            plannedMinutes: 5,
            liturgyItem: newItem(T.ANOTACAO, {
              id: "l1",
              item: "Aviso",
              time: "08:00",
              time_mode: "manual",
              blocoId: "antigo",
              checked: "hoje",
            }),
          },
        ]),
      ],
    };
    const blockOut = programToLiturgy(doc, ids())[0] as LiturgyBlock;
    const out = blockOut.items[0];
    expect(out).toMatchObject({ tipo: T.ANOTACAO, item: "Aviso" });
    expect(out.time).toBeUndefined();
    expect(out.time_mode).toBeUndefined();
    expect(out.blocoId).toBeUndefined();
    expect(out.checked).toBeUndefined();
  });
});
