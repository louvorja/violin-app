import type { LiturgyBlock, LiturgyEntry } from "@/types/Liturgy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { parseJaImport, useLiturgyLibrary } from "../useLiturgyLibrary";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { agendaEntriesParaPersistir, prepararAgendaEntries } from "../../agenda";
import { flattenLiturgyItems } from "../../entries";

import DocStore from "@/helpers/DocStore";
import type { LiturgyLibraryItem } from "@/types/LiturgyLibrary";
import Liturgy from "@/helpers/Liturgy";

afterEach(() => vi.restoreAllMocks());

describe("exclusão de uma liturgia salva", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
  });

  afterEach(() => vi.useRealTimers());

  it("desvincula todos os dias e a seleção atual sem apagar os itens da agenda", async () => {
    vi.spyOn(DocStore, "del").mockResolvedValue();
    const library = useLiturgyLibrary();
    const items = library.parseImport(
      JSON.stringify({ name: "Culto", items: [{ tipo: "anotacao", item: "Preservar" }] })
    )!.items;
    Liturgy.set(items, 0);
    Liturgy.setDayLiturgyId(0, "excluida");
    Liturgy.setDayLiturgyId(6, "excluida");
    Liturgy.setDayLiturgyId(3, "outra");
    Liturgy.setCurrentLiturgyId("excluida");

    await library.remove("excluida");

    expect(Liturgy.getCurrentLiturgyId()).toBeNull();
    expect(Liturgy.getDayLiturgyId(0)).toBeNull();
    expect(Liturgy.getDayLiturgyId(6)).toBeNull();
    expect(Liturgy.getDayLiturgyId(3)).toBe("outra");
    expect(Liturgy.entries(0)).toEqual(items);
  });

  it("preserva a seleção de outra liturgia ao excluir um registro inativo", async () => {
    vi.spyOn(DocStore, "del").mockResolvedValue();
    Liturgy.setCurrentLiturgyId("outra");
    Liturgy.setDayLiturgyId(6, "excluida");

    await useLiturgyLibrary().remove("excluida");

    expect(Liturgy.getCurrentLiturgyId()).toBe("outra");
    expect(Liturgy.getDayLiturgyId(6)).toBeNull();
  });

  it("mantém os vínculos se a exclusão no armazenamento falhar", async () => {
    vi.spyOn(DocStore, "del").mockRejectedValue(new Error("falha ao gravar"));
    Liturgy.setCurrentLiturgyId("original");
    Liturgy.setDayLiturgyId(6, "original");

    await expect(useLiturgyLibrary().remove("original")).rejects.toThrow("falha ao gravar");

    expect(Liturgy.getCurrentLiturgyId()).toBe("original");
    expect(Liturgy.getDayLiturgyId(6)).toBe("original");
  });
});

// Recorte fiel de um `liturgia.ja` real (formato Delphi/TIniFile), com dois
// grupos: um sem "categoria" (culto avulso) e um com ela (Escola Sabatina).
const JA_SAMPLE = `[Geral]
1=item_20250607165038648;item_20250607165348979;
7=item_20250607170541571;item_20250607170607989;
AlteraOrdem-1=07/06/2025 17:01:42
[item_20250607165038648]
tipo=arquivo
item=18h55: Cronometro
cor=$000099FF
subtipo=arq
subitem=Arquivo C:\\Users\\Sonoplastia\\Video.mp4
dir=C:\\Users\\Sonoplastia\\Video.mp4
dir_info=E
checked=
[item_20250607165348979]
tipo=musica
item=19h00: Louvor
cor=$000099FF
escolha=1
musica=-1
subtipo=escolha
subitem=Clique para escolher a m\xfasica
checked=
[item_20250607170541571]
tipo=categoria
item=Escola Sabatina
cor=$0000CCFF
[item_20250607170607989]
tipo=arquivo
item=08h50: Cron\xf4metro E.S.
cor=$0000CCFF
subtipo=arq
subitem=Arquivo C:\\Users\\Sonoplastia\\Cronometro.mp4
dir=C:\\Users\\Sonoplastia\\Cronometro.mp4
dir_info=E
checked=
`.replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

describe("parseJaImport", () => {
  it("retorna null para texto que não é um .ja de liturgia", () => {
    expect(parseJaImport("não é ini")).toBeNull();
    expect(parseJaImport("[Geral]\nAlteraOrdem-1=07/06/2025")).toBeNull();
  });

  it("separa cada chave numérica de [Geral] em uma liturgia distinta", () => {
    const result = parseJaImport(JA_SAMPLE);
    expect(result).toHaveLength(2);
  });

  it("usa o item tipo categoria como nome, quando existe", () => {
    const result = parseJaImport(JA_SAMPLE)!;
    const escolaSabatina = result.find((l) => l.name === "Escola Sabatina");
    expect(escolaSabatina).toBeDefined();
    expect(escolaSabatina!.items[0]).toMatchObject({ kind: "block", label: "Escola Sabatina" });
    expect((escolaSabatina!.items[0] as LiturgyBlock).items[0].item).toContain("Cron");
  });

  it("usa o horário do primeiro item como nome, quando não há categoria", () => {
    const result = parseJaImport(JA_SAMPLE)!;
    const culto = result.find((l) => l.name.includes("18h55"));
    expect(culto).toBeDefined();
    expect(culto!.items).toHaveLength(2);
  });

  it("converte a cor TColor do Delphi ($00BBGGRR) para #RRGGBB", () => {
    const result = parseJaImport(JA_SAMPLE)!;
    const culto = result.find((l) => l.name.includes("18h55"))!;
    // $000099FF → BB=00 GG=99 RR=FF → #FF9900
    const first = flattenLiturgyItems(culto.items)[0];
    expect(first.cor).toBe("#FF9900");
  });

  it("converte escolha e musica para os tipos esperados pelo schema Vue", () => {
    const result = parseJaImport(JA_SAMPLE)!;
    const culto = result.find((l) => l.name.includes("18h55"))!;
    const musicaItem = flattenLiturgyItems(culto.items).find(
      (i) => i.tipo === LiturgyItemTypeEnum.MUSICA
    )!;
    expect(musicaItem.escolha).toBe(true);
    expect(musicaItem.musica).toBe(-1);
  });

  it("preserva o id da música selecionada no formato legado", () => {
    const result = parseJaImport(
      `[Geral]\n1=item_music\n[item_music]\ntipo=musica\nmusica=42\nsubtipo=ja\nitem=Louvor\n`
    )!;
    const music = flattenLiturgyItems(result[0].items)[0];
    expect(music.id_music).toBe(42);
    expect(music.musica).toBe(42);
  });

  it("preserva acentos (o chamador decodifica o arquivo como windows-1252)", () => {
    const result = parseJaImport(JA_SAMPLE)!;
    const musicaItem = flattenLiturgyItems(
      result.find((l) => l.name.includes("18h55"))!.items
    ).find((i) => i.tipo === LiturgyItemTypeEnum.MUSICA)!;
    expect(musicaItem.subitem).toBe("Clique para escolher a música");

    const escola = result.find((l) => l.name === "Escola Sabatina")!;
    const cronometro = flattenLiturgyItems(escola.items).find((i) => i.item.includes("Cronômetro"));
    expect(cronometro).toBeDefined();
  });

  it("preserva referências de mídia e overlay no import JSON", () => {
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          {
            id: "media-1",
            tipo: "biblioteca-midia",
            item: "Vídeo",
            ref_id: "media-42",
            linked_overlay_id: "overlay-1",
            overlay_action: "activate",
          },
        ],
      })
    );
    expect(flattenLiturgyItems(parsed!.items)[0]).toMatchObject({
      ref_id: "media-42",
      linked_overlay_id: "overlay-1",
      overlay_action: "activate",
    });
  });

  it("preserva o modo do horário no roundtrip JSON e recalcula a continuação", () => {
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          {
            id: "manual",
            tipo: "anotacao",
            item: "Início",
            time: "09:00",
            time_mode: "manual",
            duration: 5,
          },
          { id: "auto", tipo: "anotacao", item: "Continuação", time: "09:05", time_mode: "auto" },
        ],
      })
    )!;
    const persisted = agendaEntriesParaPersistir(parsed.items);
    const reimported = library.parseImport(
      JSON.stringify({ name: parsed.name, items: persisted })
    )!;
    const flatReimported = flattenLiturgyItems(reimported.items);
    expect(flatReimported[0]).toMatchObject({ time: "09:00", time_mode: "manual" });
    expect(flatReimported[1]).toMatchObject({ time: "", time_mode: "auto" });
    flatReimported[0].duration = 15;
    expect(prepararAgendaEntries(reimported.items)[1].time).toBe("09:15");
  });

  it("salva na biblioteca somente a hora manual e recupera os modos", async () => {
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          { id: "manual", time: "09:00", time_mode: "manual", duration: 5 },
          { id: "auto", time_mode: "auto" },
        ],
      })
    )!;
    const put = vi.spyOn(DocStore, "put").mockResolvedValue(undefined);
    const document = await library.save({
      name: parsed.name,
      entries: prepararAgendaEntries(parsed.items),
    });
    expect(put).toHaveBeenCalledOnce();
    const docItems = flattenLiturgyItems(document.entries);
    expect(docItems[0]).toMatchObject({ time: "09:00", time_mode: "manual" });
    expect(docItems[1]).toMatchObject({ time: "", time_mode: "auto" });
    vi.spyOn(DocStore, "get").mockResolvedValue(
      JSON.parse(JSON.stringify(document)) as LiturgyLibraryItem
    );
    const loaded = (await library.get(document.id))!;
    flattenLiturgyItems(loaded.entries)[0].duration = 10;
    expect(prepararAgendaEntries(loaded.entries)[1].time).toBe("09:10");
  });

  it("valida modo e hora externos sem apagar uma âncora legada válida", () => {
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          { id: "legacy", time: "19:00" },
          { id: "invalid", time: "25:00", time_mode: { manual: true } },
        ],
      })
    )!;
    const flat = flattenLiturgyItems(parsed.items);
    expect(flat[0].time).toBe("19:00");
    expect(flat[0].time_mode).toBeUndefined();
    expect(flat[1].time).toBe("");
    expect(flat[1].time_mode).toBeUndefined();
    expect(prepararAgendaEntries(parsed.items)[0]).toMatchObject({
      time: "19:00",
      time_mode: "manual",
    });
  });

  it("extrai o horário do título ao importar .ja e JSON sem hora explícita, sem alterar o título", () => {
    const ja = parseJaImport(JA_SAMPLE)!;
    const culto = ja.find((l) => l.name.includes("18h55"))!;
    const cultoFlat = flattenLiturgyItems(culto.items);
    expect(cultoFlat[0]).toMatchObject({
      item: "18h55: Cronometro",
      time: "18:55",
      time_mode: "manual",
    });
    expect(cultoFlat[1]).toMatchObject({
      item: "19h00: Louvor",
      time: "19:00",
      time_mode: "manual",
    });

    const escola = ja.find((l) => l.name === "Escola Sabatina")!;
    const escolaFlat = flattenLiturgyItems(escola.items);
    expect(escolaFlat.find((i) => i.item.includes("Cronômetro"))).toMatchObject({
      item: "08h50: Cronômetro E.S.",
      time: "08:50",
      time_mode: "manual",
    });

    const library = useLiturgyLibrary();
    const classicJson = library.parseImport(
      JSON.stringify({
        name: "Classic",
        items: [
          { id: "a", tipo: "anotacao", item: "09:00 - Boas-vindas", time: "" },
          {
            id: "b",
            tipo: "anotacao",
            item: "10:00 - Limpo no Violin",
            time: "",
            time_mode: "auto",
          },
          { id: "c", tipo: "anotacao", item: "09:30 Filho", blocoId: "b1" },
        ],
      })
    )!;
    const classicFlat = flattenLiturgyItems(classicJson.items);
    expect(classicFlat[0]).toMatchObject({ time: "09:00", time_mode: "manual" });
    expect(classicFlat[1]).toMatchObject({ time: "", time_mode: "auto" });
    expect(classicFlat[2].time).toBeUndefined();
  });
});

describe("Bíblia no import JSON", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("preserva o trecho válido e descarta um trecho que não dá para projetar", () => {
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          {
            tipo: "biblia",
            item: "João 3:16 (NVI)",
            bible: {
              reference: "João 3:16 (NVI)",
              text: "Porque Deus amou o mundo…",
              book_id: 43,
              chapter: 3,
              verses: [16],
              version_id: 1,
            },
          },
          {
            tipo: "biblia",
            item: "Sem trecho",
            bible: { reference: "?", text: "?", book_id: 0, chapter: 0, verses: [] },
          },
        ],
      })
    )!;

    expect(flattenLiturgyItems(parsed.items)[0].tipo).toBe(LiturgyItemTypeEnum.BIBLIA);
    expect(flattenLiturgyItems(parsed.items)[0].bible).toMatchObject({
      book_id: 43,
      chapter: 3,
      verses: [16],
    });
    // Sem trecho projetável, o item deixa de ser Bíblia em vez de falhar no ar.
    expect(flattenLiturgyItems(parsed.items)[1].tipo).toBe(LiturgyItemTypeEnum.ANOTACAO);
    expect(flattenLiturgyItems(parsed.items)[1].bible).toBeUndefined();
  });

  it("usa a referência como nome e só mantém bible no tipo Bíblia", () => {
    const passage = {
      reference: "João 3:16 (NVI)",
      text: "Porque Deus amou o mundo…",
      book_id: 43,
      chapter: 3,
      verses: [16],
      version_id: 1,
    };
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          { tipo: "biblia", item: "", bible: passage },
          { tipo: "anotacao", item: "Aviso", bible: passage },
        ],
      })
    )!;

    expect(flattenLiturgyItems(parsed.items)[0].item).toBe("João 3:16 (NVI)");
    expect(flattenLiturgyItems(parsed.items)[0].bible).toMatchObject({ book_id: 43 });
    expect(flattenLiturgyItems(parsed.items)[1].bible).toBeUndefined();
  });

  it("rejeita texto acima do limite e rebaixa o item para anotação", () => {
    const library = useLiturgyLibrary();
    const parsed = library.parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          {
            tipo: "biblia",
            item: "Longo",
            bible: {
              reference: "João 3:16",
              text: "x".repeat(100_001),
              book_id: 43,
              chapter: 3,
              verses: [16],
            },
          },
        ],
      })
    )!;

    expect(flattenLiturgyItems(parsed.items)[0].tipo).toBe(LiturgyItemTypeEnum.ANOTACAO);
    expect(flattenLiturgyItems(parsed.items)[0].bible).toBeUndefined();
  });
});

describe("item Utilitário ao importar", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("preserva módulo, configuração e 'iniciar automaticamente'", () => {
    const parsed = useLiturgyLibrary().parseImport(
      JSON.stringify({
        name: "Culto",
        items: [
          {
            tipo: "utilitario",
            item: "Escola Sabatina",
            util_module: "timer_worship",
            util_config: { mode: "down", define_by: "end", target: "10:45", minutes: 30 },
            util_autostart: true,
          },
        ],
      })
    );
    expect(flattenLiturgyItems(parsed!.items)[0]).toMatchObject({
      tipo: LiturgyItemTypeEnum.UTILITY,
      util_module: "timer_worship",
      util_config: { mode: "down", define_by: "end", target: "10:45" },
      util_autostart: true,
    });
  });

  it("descarta módulo desconhecido", () => {
    const parsed = useLiturgyLibrary().parseImport(
      JSON.stringify({
        name: "Culto",
        items: [{ tipo: "utilitario", item: "X", util_module: "rm -rf", util_config: { a: 1 } }],
      })
    );
    expect(flattenLiturgyItems(parsed!.items)[0].util_module).toBeUndefined();
    expect(flattenLiturgyItems(parsed!.items)[0].util_config).toBeUndefined();
  });
});
