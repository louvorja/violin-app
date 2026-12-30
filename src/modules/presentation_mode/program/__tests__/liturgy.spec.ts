import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { describe, it, expect } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";



import { kindOf, newItem } from "@/modules/liturgy/item";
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
  items: LiturgyItem[],
  extra: Partial<LiturgyBlock> = {}
): LiturgyBlock => ({ kind: "block", id, label, items, ...extra });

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
          children: [
            { id: "c3", title: "Ofertas", kind: "announcements", ref: "an3" },
            { id: "c1", title: "Semana da Família", kind: "announcements", ref: "an1" },
          ],
          duration: 6,
        }),
      ],
      { time: "09:20", time_mode: "manual" }
    ),
  ];

  it("vira blocos e itens soltos no item único", () => {
    const result = importLiturgy(entries, {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });

    expect(result.plannedStart).toBe("09:00");
    expect(result.entries[0]).toMatchObject({
      id: "id1",
      tipo: T.ANOTACAO,
      item: "Aviso inicial",
    });
    const [abertura, anuncios] = result.entries.filter(isWorshipBlock) as LiturgyBlock[];
    expect(abertura.label).toBe("Abertura");
    expect(abertura.items.map((i) => kindOf(i))).toEqual(["music", "video"]);
    expect(abertura.items[0]).toMatchObject({ tipo: T.MUSICA, id_music: 10, duration: 5 });
    expect(abertura).toMatchObject({ time: "09:00", time_mode: "manual" });
    expect(anuncios).toMatchObject({ time: "09:20", time_mode: "manual" });
  });

  it("anúncio migrado com título igual ao id recebe o nome real da biblioteca", () => {
    const item = newItem(T.ANUNCIOS, {
      id: "n1",
      item: "Anúncios",
      duration: 3,
      children: [{ id: "c1", title: "an3", kind: "announcements", ref: "an3" }],
    });
    const result = importLiturgy([item], {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });
    const news = result.entries[0] as LiturgyItem;
    expect(news.children?.[0]).toMatchObject({ title: "Ofertas", ref: "an3" });
  });

  it("preserva a cor do bloco da liturgia", () => {
    const result = importLiturgy([block("b1", "Abertura", [], { cor: "#112233" })], {
      newId: ids(),
      defaultBlockLabel: "Geral",
    });
    expect(result.entries[0]).toMatchObject({ kind: "block", label: "Abertura", cor: "#112233" });
  });

  it("anúncios viram sub-itens na ordem de projeção", () => {
    const result = importLiturgy(entries, {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });
    const anuncios = (result.entries.filter(isWorshipBlock) as LiturgyBlock[])[1];
    const news = anuncios.items[0];
    expect(kindOf(news)).toBe("announcements");
    expect(news.children?.map((c) => c.ref)).toEqual(["an3", "an1"]);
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
    const [abertura, palavra] = result.entries.filter(isWorshipBlock) as LiturgyBlock[];
    expect(abertura.time).toBeUndefined();
    expect(palavra).toMatchObject({ time: "09:40", time_mode: "manual" });
    const loose = result.entries.find((entry) => !isWorshipBlock(entry)) as LiturgyItem;
    expect(loose).toMatchObject({ time: "09:25", time_mode: "manual" });
    const saved = abertura.items[0];
    expect(saved).not.toHaveProperty("checked");
    expect(saved).not.toHaveProperty("blocoId");
    expect(saved.time).toBeUndefined();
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
      tipo: T.MUSICA,
      fill: true,
      escolha: true,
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

    const programItem = result.entries[0] as LiturgyItem;
    expect(kindOf(programItem)).toBe("bible");
    expect(programItem.item).toBe("João 3:16 (NVI)");
    expect(programItem.bible).toEqual(bible);
  });

  it("anúncios sem seleção trazem todos", () => {
    const item = newItem(T.ANUNCIOS, { id: "x", item: "Todos" });
    const result = importLiturgy([item], {
      newId: ids(),
      defaultBlockLabel: "Geral",
      announcements,
    });
    const programItem = result.entries[0] as LiturgyItem;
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
    id: "33333333-3333-4333-8333-333333333333",
    kind: "program",
    name: "Programa 2026-09-05",
    color: "#00004F",
    binding: null,
    date: "2026-09-05",
    plannedStart: "09:00",
    createdAt: "",
    updatedAt: "",
    entries: [
      pblock("s1", "Abertura", [
        newItem(T.MUSICA, {
          id: "i1",
          item: "Bendito Louvor",
          id_music: 7,
          musica: 7,
          duration: 6,
        }),
      ]),
      pblock("s2", "Palavra", [
        newItem(T.BIBLIA, {
          id: "i2",
          item: "Leitura bíblica",
          subitem: "João 3:16",
          duration: 2,
          bible: {
            reference: "João 3:16",
            text: "Porque Deus amou…",
            book_id: 43,
            chapter: 3,
            verses: [16],
          },
        }),
      ]),
    ] as LiturgyEntry[],
  };

  it("item Bíblia conserva a cor e o overlay do item", () => {
    const passage = {
      reference: "João 3:16 (NVI)",
      text: "Porque Deus amou o mundo…",
      book_id: 43,
      chapter: 3,
      verses: [16],
      version_id: 1,
    };
    const bibleItem = newItem(T.BIBLIA, {
      id: "i1",
      item: "Leitura",
      cor: "#112233",
      linked_overlay_id: "overlay-1",
      duration: 1,
      bible: passage,
    });
    const doc: Program = {
      ...program,
      entries: [pblock("s1", "Palavra", [bibleItem])],
    };

    const entries = programToLiturgy(doc, ids());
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

  it("momento sem filhos vira anotação ao salvar o programa como liturgia", () => {
    const doc: Program = {
      ...program,
      entries: [
        newItem(T.MOMENTO, {
          id: "m",
          item: "Anúncios",
          subtitle: "Sem mídia",
          duration: 3,
        }),
      ] as LiturgyEntry[],
    };
    const entry = programToLiturgy(doc, ids())[0] as LiturgyItem;
    expect(entry).toMatchObject({ tipo: T.ANOTACAO, item: "Anúncios", subitem: "Sem mídia" });
  });
  it("anotação mantém o texto (subitem) mesmo com subtítulo definido", () => {
    const doc: Program = {
      ...program,
      entries: [
        newItem(T.ANOTACAO, {
          id: "n",
          item: "Aviso",
          subitem: "Texto da nota",
          subtitle: "Legenda",
          duration: 2,
        }),
      ] as LiturgyEntry[],
    };
    const entry = programToLiturgy(doc, ids())[0] as LiturgyItem;
    expect(entry.subitem).toBe("Texto da nota");
    expect(entry.subtitle).toBeUndefined();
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
        pblock("s1", "Abertura", [newItem(T.ANOTACAO, { id: "a", item: "Aviso", duration: 5 })]),
        newItem(T.ANOTACAO, {
          id: "solto",
          item: "Solto",
          duration: 2,
          time: "09:20",
          time_mode: "manual",
        }),
        pblock("s2", "Palavra", [newItem(T.ANOTACAO, { id: "b", item: "Leitura", duration: 10 })], {
          time: "09:30",
          time_mode: "manual",
        }),
      ] as LiturgyEntry[],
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
          newItem(T.MOMENTO, {
            id: "m",
            item: "Anúncios",
            duration: 3,
            children: [
              { id: "c1", kind: "image", title: "Foto 1", path: "/midia/foto.jpg", seconds: 90 },
              { id: "c2", kind: "video", title: "Vídeo 1", path: "/midia/video.mp4" },
            ],
          }),
          newItem(T.ARQUIVO, {
            id: "f",
            item: "Série",
            duration: 5,
            subtipo: "dir",
            dir: "/series/serie",
          }),
          newItem(T.ANOTACAO, {
            id: "n",
            item: "Hino 1",
            subitem: "Escolher",
            duration: 4,
            fill: true,
          }),
        ]),
      ] as LiturgyEntry[],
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
          newItem(T.ANUNCIOS, {
            id: "a",
            item: "Avisos",
            duration: 4,
            cor: "#123456",
            linked_overlay_id: "overlay-a",
            children: [
              { id: "c1", title: "B", kind: "announcements", ref: "an2" },
              { id: "c2", title: "A", kind: "announcements", ref: "an1" },
            ],
          }),
          newItem(T.OVERLAY, {
            id: "o",
            item: "Logo",
            duration: 1,
            overlay_id: "slot-1",
            overlay_action: "deactivate",
            cor: "#654321",
          }),
        ]),
      ] as LiturgyEntry[],
    };

    const bloco = programToLiturgy(doc, ids())[0] as LiturgyBlock;
    expect(bloco.items[0]).toMatchObject({
      tipo: T.ANUNCIOS,
      cor: "#123456",
      linked_overlay_id: "overlay-a",
    });
    expect(bloco.items[0].children?.map((c) => c.ref)).toEqual(["an2", "an1"]);
    expect(bloco.items[1]).toMatchObject({
      tipo: T.OVERLAY,
      overlay_id: "slot-1",
      overlay_action: "deactivate",
      cor: "#654321",
    });
  });

  it("descarta marcação e referência antiga de bloco ao devolver para liturgia", () => {
    const doc: Program = {
      ...program,
      entries: [
        pblock("s1", "Culto", [
          newItem(T.ANOTACAO, {
            id: "i1",
            item: "Aviso",
            duration: 5,
            blocoId: "antigo",
            checked: "hoje",
          }),
        ]),
      ] as LiturgyEntry[],
    };
    const blockOut = programToLiturgy(doc, ids())[0] as LiturgyBlock;
    const out = blockOut.items[0];
    expect(out).toMatchObject({ tipo: T.ANOTACAO, item: "Aviso" });
    expect(out.blocoId).toBeUndefined();
    expect(out.checked).toBeUndefined();
  });
});
