import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import type { ProgramItem } from "@/types/Presentation";
import { buildProgramItemFromForm, validateProgramForm } from "../itemForm";
const T = LiturgyItemTypeEnum;
import type { LiturgyItem } from "@/types/Liturgy";
import { DEFAULT_FORM } from "@/modules/liturgy/composables/useLiturgyItems";

let n = 0;
const id = () => `novo-${++n}`;
const tr = (key: string) => key;
const formOf = (patch: Partial<LiturgyItem> = {}): LiturgyItem => ({
  ...DEFAULT_FORM(),
  item: "Item",
  ...patch,
});

describe("WorshipItemDialog → ProgramItem", () => {
  it("preserva cor, overlay e ref_id do item de origem ao editar arquivo", () => {
    const base: ProgramItem = {
      id: "p1",
      kind: "video",
      title: "Vídeo",
      plannedMinutes: 2,
      liturgyItem: newItem(T.ARQUIVO, {
        id: "l1",
        dir: "/midia/antigo.mp4",
        item: "Vídeo",
        cor: "#112233",
        linked_overlay_id: "overlay-1",
        ref_id: "arquivo-lib",
      }),
    };
    const form = formOf({
      id: "p1",
      tipo: T.ARQUIVO,
      item: "Novo vídeo",
      dir: "/midia/novo.mp4",
      duration: 3,
      cor: "#112233",
      linked_overlay_id: "overlay-1",
      ref_id: "arquivo-lib",
    });
    const result = buildProgramItemFromForm(base, form, {}, id, tr);
    expect(result).toMatchObject({
      id: "p1",
      kind: "video",
      title: "Novo vídeo",
      plannedMinutes: 3,
      liturgyItem: {
        id: "l1",
        tipo: T.ARQUIVO,
        dir: "/midia/novo.mp4",
        cor: "#112233",
        linked_overlay_id: "overlay-1",
        ref_id: "arquivo-lib",
      },
    });
  });

  it("música para escolher depois mantém escolha e não exige música", () => {
    const form = formOf({
      tipo: T.MUSICA,
      item: "Música do momento",
      escolha: true,
      musica: -1,
      subtipo: "escolha",
    });
    expect(validateProgramForm(form, tr)).toEqual({});
    const item = buildProgramItemFromForm(null, form, {}, id, tr);
    expect(item).toMatchObject({
      kind: "music",
      liturgyItem: { tipo: T.MUSICA, escolha: true, subtipo: "escolha" },
    });
  });

  it("valida Bíblia sem trecho e arquivo sem caminho", () => {
    expect(validateProgramForm(formOf({ tipo: T.BIBLIA }), tr).bible).toBe("dialog.choose_verse");
    expect(validateProgramForm(formOf({ tipo: T.ARQUIVO, dir: "" }), tr).dir).toBe(
      "dialog.missing_file"
    );
  });

  it("valida categoria de agendado e música sem seleção (incluindo o sentinela -1)", () => {
    expect(
      validateProgramForm(formOf({ tipo: T.ITENS_AGENDADOS, item: "", id: "" }), tr).ref_id
    ).toBe("dialog.choose_scheduled");
    expect(
      validateProgramForm(formOf({ tipo: T.ITENS_AGENDADOS, item: "", ref_id: "cat" }), tr)
    ).toEqual({});
    expect(
      validateProgramForm(
        formOf({ tipo: T.MUSICA, item: "Música", escolha: false, musica: -1 }),
        tr
      ).item
    ).toBe("dialog.missing_music");
    expect(
      validateProgramForm(
        formOf({ tipo: T.MUSICA, item: "Música", escolha: false, musica: -2 }),
        tr
      )
    ).toEqual({});
  });

  it("valida URL de vídeo on-line e limpa metadados antigos ao escolher música depois", () => {
    expect(validateProgramForm(formOf({ tipo: T.VIDEO_ONLINE, url: "" }), tr).url).toBe(
      "dialog.missing_url"
    );
    expect(
      validateProgramForm(formOf({ tipo: T.VIDEO_ONLINE, url: "https://youtu.be/abc" }), tr)
    ).toEqual({});
    const result = buildProgramItemFromForm(
      null,
      formOf({
        tipo: T.MUSICA,
        item: "Música",
        escolha: true,
        musica: -1,
        id_music: 7,
        ref_id: "custom-old",
        checked: "antigo",
      }),
      {},
      id,
      tr
    );
    expect(result.liturgyItem?.id_music).toBeUndefined();
    expect(result.liturgyItem?.ref_id).toBeUndefined();
    expect(result.liturgyItem?.checked).toBeUndefined();
  });

  it("item solto guarda hora manual; item de bloco não guarda hora", () => {
    const loose = buildProgramItemFromForm(
      null,
      formOf({ tipo: T.ANOTACAO, item: "Aviso", time: "09:10", time_mode: "manual", blocoId: "" }),
      {},
      id,
      tr
    );
    expect(loose).toMatchObject({ time: "09:10", time_mode: "manual" });
    const child = buildProgramItemFromForm(
      null,
      formOf({
        tipo: T.ANOTACAO,
        item: "Aviso",
        time: "09:10",
        time_mode: "manual",
        blocoId: "b1",
      }),
      {},
      id,
      tr
    );
    expect(child.time).toBeUndefined();
    expect(child.time_mode).toBeUndefined();
  });

  it("momento e pasta continuam tipos do programa, sem liturgyItem", () => {
    const moment = buildProgramItemFromForm(
      {
        id: "m",
        kind: "moment",
        title: "M",
        plannedMinutes: 2,
        children: [{ id: "c", title: "F", kind: "image", path: "/a.jpg" }],
      },
      formOf({ tipo: "moment" as LiturgyItem["tipo"], item: "Momento" }),
      { children: [{ id: "c", title: "F", kind: "image", path: "/a.jpg" }] },
      id,
      tr
    );
    expect(moment).toMatchObject({ kind: "moment", title: "Momento" });
    expect(moment.liturgyItem).toBeUndefined();
    expect(moment.children).toHaveLength(1);

    const folder = buildProgramItemFromForm(
      null,
      formOf({ tipo: "folder" as LiturgyItem["tipo"], item: "", dir: "/series/serie" }),
      {},
      id,
      tr
    );
    expect(folder).toMatchObject({ kind: "folder", title: "serie", folder: "/series/serie" });
    expect(folder.liturgyItem).toBeUndefined();
  });

  it("fill fica marcado no item e filhos de anúncios sincronizam anuncios_ids", () => {
    const form = formOf({
      tipo: T.ANUNCIOS,
      item: "Anúncios",
      anuncios_ids: ["an1", "an2"],
    });
    const base: ProgramItem = {
      id: "n",
      kind: "announcements",
      title: "Anúncios",
      plannedMinutes: 4,
      liturgyItem: newItem(T.ANUNCIOS, { id: "l", item: "Anúncios", anuncios_ids: ["an1", "an2"] }),
      children: [
        { id: "c2", title: "B", kind: "image", ref: "an2" },
        { id: "c1", title: "A", kind: "image", ref: "an1" },
      ],
    };
    const result = buildProgramItemFromForm(base, form, { fill: true }, id, tr);
    expect(result.fill).toBe(true);
    expect(result.liturgyItem?.anuncios_ids).toEqual(["an2", "an1"]);
  });

  it("mantém subtítulo e ref_id da música quando o catálogo não está disponível", () => {
    const form = formOf({
      tipo: T.MUSICA,
      item: "Minha canção",
      subitem: "Música Minha canção",
      musica: -2,
      id_music: -2,
      ref_id: "custom-uuid",
      escolha: false,
    });
    const item = buildProgramItemFromForm(null, form, {}, id, tr);
    expect(item.liturgyItem).toMatchObject({
      tipo: T.MUSICA,
      subitem: "Música Minha canção",
      ref_id: "custom-uuid",
      id_music: -2,
    });
  });
});
