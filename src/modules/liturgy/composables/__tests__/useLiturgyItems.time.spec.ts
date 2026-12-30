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

describe("campo Hora da liturgia", () => {
  beforeEach(() => {
    saved.value = [];
    nextId = 0;
  });

  it("cria, edita e limpa uma hora manual sem salvar horas calculadas", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("item", "Manual");
    ui.setFormField("time", "19:30");
    ui.setFormField("duration", 5);
    ui.saveItem();
    expect(saved.value[0]).toMatchObject({ time: "19:30", time_mode: "manual" });
    ui.openItemDialog(0);
    expect(ui.form.value.time).toBe("19:30");
    ui.setFormField("time", "20:15");
    ui.saveItem();
    expect(saved.value[0]).toMatchObject({ time: "20:15", time_mode: "manual" });
    ui.openItemDialog(0);
    ui.setFormField("time", "");
    ui.saveItem();
    expect(saved.value[0]).toMatchObject({ time: "", time_mode: "auto" });
    expect(ui.items.value[0].time).toBe("");
  });

  it("preenche e sincroniza a hora do título, mas respeita ajuste e limpeza explícitos", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("item", "08:30 Louvor");
    expect(ui.form.value.time).toBe("08:30");
    ui.setFormField("item", "Louvor às 9h");
    expect(ui.form.value.time).toBe("09:00");
    ui.setFormField("item", "Louvor sem horário");
    expect(ui.form.value.time).toBe("");
    ui.setFormField("item", "09:30 Louvor");
    ui.setFormField("time", "10:15");
    ui.setFormField("item", "11:30 Louvor");
    expect(ui.form.value.time).toBe("10:15");
    ui.setFormField("time", "");
    ui.setFormField("item", "12:30 Louvor");
    expect(ui.form.value.time).toBe("");
    ui.saveItem();
    expect(saved.value[0]).toMatchObject({ item: "12:30 Louvor", time: "", time_mode: "auto" });
  });

  it("salva a hora inferida como âncora manual e preserva a escolha ao reabrir", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog();
    ui.setFormField("item", "8h30 Louvor");
    ui.saveItem();
    expect(saved.value[0]).toMatchObject({
      item: "8h30 Louvor",
      time: "08:30",
      time_mode: "manual",
    });
    const reopened = useLiturgyItems(ref(0), ref([]));
    reopened.openItemDialog(0);
    expect(reopened.form.value.time).toBe("08:30");
  });

  it("infere o horário do bloco e deixa o filho gerenciado mesmo com horário no título", () => {
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openBlockDialog();
    ui.blockForm.value = { label: "8h Bloco", time: "", cor: "#00004F" };
    ui.saveBlock();
    const blockId = (saved.value[0] as LiturgyBlock).id;

    ui.openItemDialog();
    ui.setFormField("item", "09:30 Filho");
    ui.setFormField("blocoId", blockId);
    expect(ui.form.value.time).toBe("");
    ui.saveItem();
    const savedBlock = saved.value[0] as LiturgyBlock;
    expect(savedBlock.items[0]).toMatchObject({ item: "09:30 Filho", time_mode: "auto" });
    expect(savedBlock.items[0].time).toBeUndefined();
  });

  it("item dentro de bloco com âncora calcula pelo início do bloco", () => {
    saved.value = [
      block("bloco", [item("filho", { duration: 5 })], { time: "10:00", time_mode: "manual" }),
    ];
    const ui = useLiturgyItems(ref(0), ref([]));
    expect(ui.items.value[0].time).toBe("10:00");
    ui.openItemDialog(0);
    expect(ui.form.value.blocoId).toBe("bloco");
    ui.setFormField("duration", 10);
    ui.saveItem();
    const savedBlock = saved.value[0] as LiturgyBlock;
    expect(savedBlock.items[0].duration).toBe(10);
    expect(savedBlock.items[0].time).toBeUndefined();
    expect(savedBlock.items[0].time_mode).toBe("auto");
  });

  it("reordenar entradas preserva âncoras manuais e recalcula automáticos", () => {
    saved.value = [
      item("inicio", { time: "08:00", time_mode: "manual", duration: 5 }),
      item("curto", { time_mode: "auto", duration: 3 }),
      item("longo", { time_mode: "auto", duration: 10 }),
    ];
    const ui = useLiturgyItems(ref(0), ref([]));
    const prepared = ui.entries.value;
    expect(prepared.map((e) => !isWorshipBlock(e) && e.time)).toEqual(["08:00", "08:05", "08:08"]);
    ui.onReorder([prepared[0], prepared[2], prepared[1]]);
    expect(ui.items.value.map((entry) => entry.time)).toEqual(["08:00", "08:05", "08:15"]);
    expect(saved.value.map((e) => (!isWorshipBlock(e) ? e.time : undefined))).toEqual([
      "08:00",
      "",
      "",
    ]);
  });

  it("remover item concluído recalcula a continuação", () => {
    saved.value = [
      item("concluido", { checked: "done", time: "08:00", time_mode: "manual", duration: 5 }),
      item("seguinte", { time_mode: "auto", duration: 3 }),
    ];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.removeDone();
    expect(ui.items.value[0]).toMatchObject({ id: "seguinte", time: "" });
  });

  it("digitar a hora em um item sem duração não propaga a mesma hora para os itens abaixo", () => {
    saved.value = [
      item("a", { item: "Abertura", duration: 0, time: "", time_mode: "auto" }),
      item("b", { item: "Oração", duration: 0, time: "", time_mode: "auto" }),
      item("c", { item: "Sermão", duration: 0, time: "", time_mode: "auto" }),
    ];
    const ui = useLiturgyItems(ref(0), ref([]));
    ui.openItemDialog(0);
    ui.setFormField("time", "09:00");
    ui.saveItem();
    expect(ui.items.value.map((entry) => entry.time)).toEqual(["09:00", "", ""]);
  });
});
