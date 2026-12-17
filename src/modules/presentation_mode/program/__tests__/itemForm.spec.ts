import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import type { ProgramItem } from "@/types/Presentation";
import { buildProgramItem, buildProgramItemWithFill, type ItemDraft } from "../itemForm";

const T = LiturgyItemTypeEnum;

let n = 0;
const id = () => `novo-${++n}`;

const draft = (patch: Partial<ItemDraft> = {}): ItemDraft => ({
  kind: "file",
  title: "",
  subtitle: "",
  plannedMinutes: 3,
  fill: false,
  music: null,
  musicMode: "ask",
  bible: null,
  filePath: "",
  url: "",
  folderPath: null,
  folderLabel: "",
  noteText: "",
  ...patch,
});

const fileBase = (): ProgramItem => ({
  id: "p1",
  kind: "image",
  title: "Foto",
  plannedMinutes: 2,
  liturgyItem: newItem(T.ARQUIVO, {
    id: "l1",
    dir: "/fotos/foto.jpg",
    item: "Foto",
    cor: "#112233",
    linked_overlay_id: "overlay-1",
    ref_id: "arquivo-da-biblioteca",
  }),
});

describe("diálogo do item: montagem", () => {
  it("trocar o arquivo de uma imagem mantém cor, overlay e deriva o tipo pela extensão", () => {
    const result = buildProgramItem(
      fileBase(),
      draft({ kind: "file", filePath: "/midia/novo.mp4", title: "Novo vídeo" }),
      id
    );

    expect(result).toMatchObject({ id: "p1", kind: "video", title: "Novo vídeo" });
    const liturgyItem = (result as ProgramItem).liturgyItem!;
    expect(liturgyItem).toMatchObject({
      id: "l1",
      tipo: T.ARQUIVO,
      dir: "/midia/novo.mp4",
      cor: "#112233",
      linked_overlay_id: "overlay-1",
    });
    // O caminho mudou: o vínculo com o arquivo antigo da biblioteca não vale mais.
    expect(liturgyItem.ref_id).toBeUndefined();
  });

  it("manter o mesmo arquivo preserva o vínculo com a biblioteca", () => {
    const result = buildProgramItem(
      fileBase(),
      draft({ kind: "file", filePath: "/fotos/foto.jpg", title: "Foto nova" }),
      id
    );
    expect((result as ProgramItem).liturgyItem?.ref_id).toBe("arquivo-da-biblioteca");
  });

  it("editar a Bíblia preserva cor, overlay e campos do item de origem", () => {
    const passage = {
      reference: "João 3:16",
      text: "Porque Deus amou…",
      book_id: 43,
      chapter: 3,
      verses: [16],
      version_id: 1,
    };
    const base: ProgramItem = {
      id: "p2",
      kind: "bible",
      title: "Leitura",
      plannedMinutes: 2,
      bible: { ...passage, reference: "João 3:15", verses: [15] },
      liturgyItem: newItem(T.BIBLIA, {
        id: "l2",
        item: "Leitura",
        cor: "#445566",
        linked_overlay_id: "overlay-2",
        ref_id: "origem",
      }),
    };

    const result = buildProgramItem(
      base,
      draft({ kind: "bible", title: "Nova leitura", bible: passage }),
      id
    ) as ProgramItem;

    expect(result).toMatchObject({ id: "p2", kind: "bible", title: "Nova leitura", bible: passage });
    expect(result.liturgyItem).toMatchObject({
      id: "l2",
      tipo: T.BIBLIA,
      item: "Nova leitura",
      subitem: "João 3:16",
      cor: "#445566",
      linked_overlay_id: "overlay-2",
      ref_id: "origem",
      bible: passage,
    });
  });

  it("editar vídeo on-line preserva o item de liturgia e atualiza a URL", () => {
    const base: ProgramItem = {
      id: "p3",
      kind: "online_video",
      title: "Vídeo",
      plannedMinutes: 4,
      liturgyItem: newItem(T.VIDEO_ONLINE, {
        id: "l3",
        url: "https://youtu.be/antigo",
        item: "Vídeo",
        cor: "#223344",
        linked_overlay_id: "overlay-3",
      }),
    };

    const result = buildProgramItem(
      base,
      draft({ kind: "online_video", title: "Novo", url: "https://youtu.be/novo" }),
      id
    ) as ProgramItem;

    expect(result.liturgyItem).toMatchObject({
      id: "l3",
      tipo: T.VIDEO_ONLINE,
      url: "https://youtu.be/novo",
      item: "Novo",
      cor: "#223344",
      linked_overlay_id: "overlay-3",
    });
  });

  it("editar anotação preserva cor e overlay e atualiza o texto", () => {
    const base: ProgramItem = {
      id: "p4",
      kind: "note",
      title: "Aviso",
      plannedMinutes: 1,
      notes: "Antigo",
      liturgyItem: newItem(T.ANOTACAO, {
        id: "l4",
        item: "Aviso",
        subitem: "Antigo",
        cor: "#334455",
        linked_overlay_id: "overlay-4",
      }),
    };

    const result = buildProgramItem(
      base,
      draft({ kind: "note", title: "Recado", noteText: "Novo texto" }),
      id
    ) as ProgramItem;

    expect(result).toMatchObject({ notes: "Novo texto" });
    expect(result.liturgyItem).toMatchObject({
      id: "l4",
      tipo: T.ANOTACAO,
      item: "Recado",
      subitem: "Novo texto",
      cor: "#334455",
      linked_overlay_id: "overlay-4",
    });
  });

  it("trocar a música não deixa o ref_id da música personalizada anterior", () => {
    const base: ProgramItem = {
      id: "p5",
      kind: "music",
      title: "Personalizada",
      plannedMinutes: 4,
      liturgyItem: newItem(T.MUSICA, {
        id: "l5",
        item: "Personalizada",
        id_music: -2,
        musica: -2,
        ref_id: "custom-1",
        cor: "#554433",
      }),
    };

    const result = buildProgramItem(
      base,
      draft({
        kind: "music",
        title: "Hino",
        music: { id_music: 7, name: "Hino", has_instrumental_music: true },
        musicMode: "pb",
      }),
      id
    ) as ProgramItem;

    expect(result.liturgyItem).toMatchObject({
      id_music: 7,
      subtipo: "pb",
      cor: "#554433",
      escolha: false,
    });
    expect(result.liturgyItem?.ref_id).toBeUndefined();
  });

  it("tipo que o diálogo não cria mantém filhos, notas e o item de liturgia", () => {
    const base: ProgramItem = {
      id: "p6",
      kind: "announcements",
      title: "Anúncios",
      subtitle: "Antigo",
      plannedMinutes: 5,
      children: [{ id: "c1", title: "Aviso", kind: "image", ref: "an1" }],
      liturgyItem: newItem(T.ANUNCIOS, {
        id: "l6",
        item: "Anúncios",
        anuncios_ids: ["an1"],
        cor: "#665544",
        linked_overlay_id: "overlay-6",
      }),
    };

    const result = buildProgramItem(
      base,
      draft({ kind: "announcements", title: "Avisos", subtitle: "Responsável", plannedMinutes: 6 }),
      id
    ) as ProgramItem;

    expect(result).toMatchObject({
      title: "Avisos",
      subtitle: "Responsável",
      plannedMinutes: 6,
      children: base.children,
    });
    expect(result.liturgyItem).toMatchObject({
      id: "l6",
      item: "Avisos",
      subitem: "Responsável",
      anuncios_ids: ["an1"],
      cor: "#665544",
      linked_overlay_id: "overlay-6",
    });
  });

  it("marca de toda semana: com conteúdo guarda a marca; sem conteúdo vira pendência", () => {
    const filled = buildProgramItemWithFill(
      null,
      draft({
        kind: "music",
        title: "Hino 1",
        fill: true,
        music: { id_music: 7, name: "Hino 1", has_instrumental_music: false },
        musicMode: "sung",
      }),
      id
    ) as ProgramItem;
    expect(filled.fill).toBe(true);
    expect(filled.liturgyItem?.id_music).toBe(7);

    const pending = buildProgramItemWithFill(
      null,
      draft({ kind: "file", title: "Foto da semana", fill: true }),
      id
    ) as ProgramItem;
    expect(pending).toMatchObject({ kind: "file", title: "Foto da semana", fill: true });
    expect(pending.liturgyItem).toBeUndefined();

    const notFill = buildProgramItemWithFill(
      fileBase(),
      draft({ kind: "file", filePath: "/fotos/foto.jpg", fill: false }),
      id
    ) as ProgramItem;
    expect(notFill.fill).toBeUndefined();
  });
});
