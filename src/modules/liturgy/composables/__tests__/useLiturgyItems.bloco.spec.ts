import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";


const saved = ref<LiturgyEntry[]>([]);
let nextId = 0;

vi.mock("../../i18n", () => ({
  useLiturgyI18n: () => ({ t: (key: string) => key, locale: ref("pt") }),
  chaveLiturgia: (key: string) => key,
}));
vi.mock("../useLiturgyExecution", () => ({ useLiturgyExecution: () => ({}) }));
vi.mock("@/composables/useBroadcastListener", () => ({ useBroadcastListener: vi.fn() }));
vi.mock("@/composables/useMusicCatalog", () => ({
  useMusicCatalog: () => ({ musics: computed(() => []) }),
}));
vi.mock("@/helpers/Overlay", () => ({ readAllSlots: async () => [] }));
vi.mock("@/helpers/Alert", () => ({
  default: { yesno: (_data: unknown, callback: (_answer: string) => void) => callback("yes") },
}));
vi.mock("@/helpers/Liturgy", () => ({
  default: {
    entries: () => saved.value,
    list: () => saved.value,
    get: (id: string) =>
      saved.value
        .flatMap((entry) =>
          isWorshipBlock<LiturgyItem>(entry) ? [entry, ...entry.items] : [entry]
        )
        .find((entry) => entry.id === id) ?? null,
    set: (entries: LiturgyEntry[]) => {
      saved.value = entries;
    },
    add: (data: LiturgyItem) => {
      const item = { ...data, id: `item-${++nextId}` };
      saved.value = [...saved.value, item as LiturgyEntry];
      return item;
    },
    isCheckedToday: (entry: LiturgyItem) => entry.checked === "done",
    remove: (id: string) => {
      saved.value = saved.value.filter((e) => e.id !== id);
    },
  },
}));

import { DEFAULT_FORM, useLiturgyItems } from "../useLiturgyItems";

const item = (id: string, extra: Partial<LiturgyItem> = {}): LiturgyItem => ({
  ...DEFAULT_FORM(),
  id,
  item: id,
  ...extra,
});

const block = (
  id: string,
  items: LiturgyItem[] = [],
  extra: Partial<LiturgyBlock> = {}
): LiturgyBlock => ({
  kind: "block",
  id,
  label: id,
  items,
  ...extra,
});

function names(entries: LiturgyEntry[] = saved.value): string[] {
  return entries.flatMap((entry) =>
    isWorshipBlock<LiturgyItem>(entry)
      ? [entry.label, ...entry.items.map((i) => i.item || i.id)]
      : [entry.item || entry.id]
  );
}

describe("item em relação ao bloco", () => {
  beforeEach(() => {
    saved.value = [];
    nextId = 0;
  });

  it("item novo com bloco entra no fim daquele bloco", () => {
    saved.value = [block("a", [item("a1")]), block("b", [item("b1")])];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("item", "a2");
    ui.setFormField("blocoId", "a");
    ui.saveItem();

    expect(names()).toEqual(["a", "a1", "a2", "b", "b1"]);
    const first = saved.value[0] as LiturgyBlock;
    expect(first.items[1].item).toBe("a2");
  });

  it("item novo sem bloco entra solto no fim do array", () => {
    saved.value = [block("a", [item("a1")])];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("item", "solto");
    ui.saveItem();

    expect(names()).toEqual(["a", "a1", "solto"]);
    expect(isWorshipBlock(saved.value[1])).toBe(false);
  });

  it("trocar de bloco na edição move o item para o bloco novo", () => {
    saved.value = [block("a", [item("a1"), item("a2")]), block("b", [item("b1")])];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog(0);
    ui.setFormField("blocoId", "b");
    ui.saveItem();

    expect(names()).toEqual(["a", "a2", "b", "b1", "a1"]);
  });

  it("editar sem mexer no bloco preserva a posição", () => {
    saved.value = [block("a", [item("a1")]), block("b")];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog(0);
    ui.setFormField("item", "a1 renomeado");
    ui.saveItem();

    expect(names()).toEqual(["a", "a1 renomeado", "b"]);
    expect((saved.value[0] as LiturgyBlock).items[0].item).toBe("a1 renomeado");
  });

  it("sair do bloco deixa o item solto no fim do array", () => {
    saved.value = [block("a", [item("a1"), item("a2")]), block("b", [item("b1")])];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog(0);
    ui.setFormField("blocoId", "");
    ui.saveItem();

    const entries = saved.value;
    expect(isWorshipBlock(entries[0])).toBe(true);
    expect((entries[0] as LiturgyBlock).items.map((i) => i.id)).toEqual(["a2"]);
    expect(entries.at(-1)).toMatchObject({ id: "a1" });
  });

  it("criar bloco pelo diálogo e remover bloco preservando os itens como soltos", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openBlockDialog();
    ui.blockForm.value = { label: "Abertura", time: "19:00", cor: "#112233" };
    ui.saveBlock();
    expect(saved.value[0] as LiturgyBlock).toMatchObject({
      kind: "block",
      label: "Abertura",
      time: "19:00",
      time_mode: "manual",
      cor: "#112233",
    });

    ui.openItemDialog();
    ui.setFormField("item", "Hino");
    ui.setFormField("blocoId", (saved.value[0] as LiturgyBlock).id);
    ui.saveItem();
    expect((saved.value[0] as LiturgyBlock).items.map((i) => i.item)).toEqual(["Hino"]);

    ui.confirmRemoveBlock((saved.value[0] as LiturgyBlock).id);
    expect(saved.value).toHaveLength(1);
    expect(isWorshipBlock(saved.value[0])).toBe(false);
    expect(saved.value[0]).toMatchObject({ item: "Hino" });
  });
});

describe("item Bíblia", () => {
  const passage = {
    reference: "João 3:16 (NVI)",
    text: "Porque Deus amou o mundo de tal maneira…",
    book_id: 43,
    chapter: 3,
    verses: [16],
    version_id: 1,
  };

  beforeEach(() => {
    saved.value = [];
    nextId = 0;
  });

  it("salva o trecho e usa a referência como nome quando o título fica vazio", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.BIBLIA);
    ui.setFormField("bible", passage);
    ui.saveItem();

    expect(saved.value[0]).toMatchObject({
      tipo: LiturgyItemTypeEnum.BIBLIA,
      item: passage.reference,
      subitem: passage.reference,
      bible: passage,
    });
  });

  it("não salva sem o trecho escolhido", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.BIBLIA);
    ui.setFormField("item", "Leitura");
    ui.saveItem();

    expect(saved.value).toEqual([]);
    expect(ui.formErrors.value.bible).toBe("dialog.choose_verse");
  });

  it("trocar para outro tipo descarta o trecho", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.BIBLIA);
    ui.setFormField("bible", passage);
    ui.setFormField("tipo", LiturgyItemTypeEnum.SITE);
    ui.onTypeChange();

    expect(ui.form.value.bible).toBeUndefined();
  });
});

describe("nome automático ao trocar o tipo", () => {
  beforeEach(() => {
    saved.value = [];
    nextId = 0;
  });

  it("usa o tipo como nome quando o nome está vazio e acompanha enquanto automático", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.MUSICA);
    ui.onTypeChange();
    expect(ui.form.value.item).toBe("types.musica");

    ui.setFormField("tipo", LiturgyItemTypeEnum.BIBLIA);
    ui.onTypeChange();
    expect(ui.form.value.item).toBe("types.biblia");
  });

  it("não sobrescreve o nome escrito pelo operador", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("item", "Oração inicial");
    ui.setFormField("tipo", LiturgyItemTypeEnum.MUSICA);
    ui.onTypeChange();
    expect(ui.form.value.item).toBe("Oração inicial");
  });

  it("limpa o erro de nome quando o tipo preenche o título", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.ANUNCIOS);
    ui.setFormField("item", "");
    ui.saveItem();
    expect(ui.formErrors.value.item).toBe("dialog.set_name");

    ui.setFormField("tipo", LiturgyItemTypeEnum.MUSICA);
    ui.setFormField("item", "");
    ui.onTypeChange();

    expect(ui.form.value.item).toBe("types.musica");
    expect(ui.formErrors.value.item).toBeUndefined();
  });

  it("identifica o título automático e deixa de reconhecê-lo após edição", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.BIBLIA);
    ui.onTypeChange();

    expect(ui.isAutoItemTitle("types.biblia")).toBe(true);
    ui.setFormField("item", "Leitura da Palavra");
    expect(ui.isAutoItemTitle("Leitura da Palavra")).toBe(false);
  });
});

describe("validação unificada do item", () => {
  beforeEach(() => {
    saved.value = [];
    nextId = 0;
  });

  it("exige caminho em arquivo, link http(s) em vídeo on-line e música escolhida", async () => {
    const ui = useLiturgyItems(ref(0), ref([]));

    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.ARQUIVO);
    ui.onTypeChange();
    ui.setFormField("item", "Arquivo");
    await ui.saveItem();
    expect(ui.formErrors.value.dir).toBe("dialog.missing_file");
    expect(saved.value).toEqual([]);

    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.VIDEO_ONLINE);
    ui.onTypeChange();
    ui.setFormField("item", "Vídeo");
    ui.setFormField("url", "youtube.com/watch?v=x");
    await ui.saveItem();
    expect(ui.formErrors.value.url).toBe("dialog.missing_url");

    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.MUSICA);
    ui.onTypeChange();
    ui.setFormField("item", "Hino");
    ui.setFormField("escolha", false);
    ui.setFormField("musica", -1);
    await ui.saveItem();
    expect(ui.formErrors.value.item).toBe("dialog.missing_music");
    expect(saved.value).toEqual([]);
  });

  it("música com escolher depois continua válida sem seleção", async () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.MUSICA);
    ui.onTypeChange();
    ui.setFormField("item", "Hino do momento");
    await ui.saveItem();

    expect(ui.formErrors.value).toEqual({});
    expect(saved.value[0]).toMatchObject({
      tipo: LiturgyItemTypeEnum.MUSICA,
      escolha: true,
      musica: -1,
    });
  });

  it("selecionar uma música tira o modo escolher depois mesmo sem metadados do catálogo", async () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("tipo", LiturgyItemTypeEnum.MUSICA);
    ui.onTypeChange();
    expect(ui.form.value.escolha).toBe(true);
    ui.setFormField("item", "Hino escolhido");
    ui.setFormField("musica", 42);
    ui.onMusicChange();
    expect(ui.form.value.escolha).toBe(false);
    await ui.saveItem();
    expect(ui.formErrors.value).toEqual({});
    expect(saved.value[0]).toMatchObject({
      tipo: LiturgyItemTypeEnum.MUSICA,
      id_music: 42,
      escolha: false,
    });
  });

  it("salvar edição de item que sumiu do array não grava na posição -1", async () => {
    saved.value = [item("sumido")];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog(0);
    saved.value = [];
    ui.setFormField("item", "Recriado");
    await ui.saveItem();
    expect(saved.value).toHaveLength(1);
    expect(saved.value[0]).toMatchObject({ id: "sumido", item: "Recriado" });
  });
});
