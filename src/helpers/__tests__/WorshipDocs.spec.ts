import { SCHEMA_VERSION, dayDocId, modelDocId } from "@/types/WorshipDoc";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isProxy } from "vue";
import { KEYS } from "@/constants/UserDataKeys";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { kindOf } from "@/modules/liturgy/item";

const m = vi.hoisted(() => ({
  collections: new Map<string, Map<string, Record<string, unknown>>>(),
  user: new Map<string, unknown>(),
}));

const collection = (name: string) => {
  let c = m.collections.get(name);
  if (!c) {
    c = new Map();
    m.collections.set(name, c);
  }
  return c;
};

vi.mock("@/helpers/DocStore", () => ({
  default: {
    getAll: vi.fn(async (name: string) =>
      [...collection(name).values()].map((doc) => clone(doc))
    ),
    get: vi.fn(async (name: string, id: string) => {
      const doc = collection(name).get(id);
      return doc ? clone(doc) : undefined;
    }),
    put: vi.fn(async (name: string, value: Record<string, unknown>) => {
      collection(name).set(String(value.id), clone(value));
    }),
    putMany: vi.fn(async (name: string, values: Record<string, unknown>[]) => {
      for (const value of values) collection(name).set(String(value.id), clone(value));
    }),
    replace: vi.fn(
      async (
        name: string,
        values: Record<string, unknown>[],
        deleteIds: readonly string[] = []
      ) => {
        for (const value of values) collection(name).set(String(value.id), clone(value));
        for (const id of deleteIds) collection(name).delete(id);
      }
    ),
    del: vi.fn(async (name: string, id: string) => {
      collection(name).delete(id);
    }),
  },
}));

vi.mock("@/helpers/UserData", () => ({
  default: {
    get: (key: string, fallback?: unknown) => (m.user.has(key) ? m.user.get(key) : fallback),
    set: (key: string, value: unknown) => {
      m.user.set(key, value);
    },
  },
}));

import {
  flushWorshipDocs,
  getDayDoc,
  getLiturgyDoc,
  getModelDoc,
  getProgramDoc,
  initWorshipDocs,
  liturgies,
  removeWorshipDoc,
  resetWorshipDocsForTests,
  saveWorshipDoc,
  updateDayDoc,
} from "../WorshipDocs";
import { DB_TABLE } from "@/constants/DbTables";
import DocStore from "../DocStore";


const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const now = "2026-12-01T10:00:00.000Z";


beforeEach(() => {
  m.collections.clear();
  m.user.clear();
  vi.clearAllMocks();
  resetWorshipDocsForTests();
});

describe("documentos unificados do culto", () => {
  it("migra a biblioteca antiga (`items`) para `entries`, guarda backup e grava o marcador", async () => {
    collection(DB_TABLE.LITURGY_LIBRARY).set("lit-1", {
      id: "lit-1",
      name: "Culto",
      color: "#123456",
      items: [{ id: "i1", tipo: "anotacao", item: "Aviso" }],
      binding: null,
      createdAt: now,
      updatedAt: now,
    });

    await initWorshipDocs();

    const doc = getLiturgyDoc("lit-1")!;
    expect(doc.kind).toBe("liturgy");
    expect(doc.entries[0]).toMatchObject({ id: "i1", tipo: "anotacao", item: "Aviso" });

    const stored = collection(DB_TABLE.LITURGY_LIBRARY).get("lit-1")!;
    expect(stored.kind).toBe("liturgy");
    expect(stored.entries).toBeInstanceOf(Array);
    expect(stored).not.toHaveProperty("items");
    expect(collection(DB_TABLE.LITURGY_LIBRARY).get("__meta__")).toMatchObject({
      kind: "meta",
      schema: SCHEMA_VERSION,
    });
    const backup = collection(DB_TABLE.LITURGY_LIBRARY_V1).get("lit-1")!;
    expect(backup.items).toBeInstanceOf(Array);
    expect(backup).not.toHaveProperty("kind");
  });

  it("migra os dias, vínculos e notas do UserData para documentos `day`", async () => {
    m.user.set(`${KEYS.MODULES.LITURGY.DAYS}.0`, [
      { id: "i1", tipo: "anotacao", item: "Domingo" },
    ]);
    m.user.set(KEYS.MODULES.LITURGY.DAY_LITURGIES, { "0": "lit-1" });
    m.user.set(`${KEYS.MODULES.LITURGY.DAY_NOTES}.0`, "<p>Nota do dia</p>");
    m.user.set(KEYS.MODULES.LITURGY.LEGACY_ITEMS, [
      { id: "velho", tipo: "anotacao", item: "Formato antigo" },
    ]);

    await initWorshipDocs();

    const sunday = getDayDoc(0)!;
    expect(sunday).toMatchObject({
      id: dayDocId(0),
      kind: "day",
      weekday: 0,
      linkedLiturgyId: "lit-1",
      notes: "<p>Nota do dia</p>",
    });
    expect(sunday.entries[0]).toMatchObject({ id: "i1", item: "Domingo" });
    expect(getDayDoc(new Date().getDay())!.entries[0]).toMatchObject({ id: "velho" });
    // Restos do formato muito antigo saem do UserData; dias/notas ficam como rollback.
    expect(m.user.get(KEYS.MODULES.LITURGY.LEGACY_ITEMS)).toEqual([]);
    expect(m.user.get(`${KEYS.MODULES.LITURGY.DAYS}.0`)).toBeInstanceOf(Array);
  });

  it("migra programas e modelos antigos, achatando o item do programa", async () => {
    collection(DB_TABLE.PRESENTATION_PROGRAMS).set("2026-10-10", {
      id: "2026-10-10",
      date: "2026-10-10",
      plannedStart: "08:55",
      entries: [
        {
          kind: "block",
          id: "s",
          label: "Culto",
          items: [
            {
              id: "a",
              kind: "folder",
              title: "Anúncios",
              plannedMinutes: 6,
              folder: "igreja:Sábado/Anúncios",
            },
            {
              id: "b",
              kind: "video",
              title: "Relógio",
              plannedMinutes: 2,
              subtitle: "Canal",
              liturgyItem: {
                id: "lb",
                tipo: LiturgyItemTypeEnum.ARQUIVO,
                dir: "igreja:Sábado/relogio.mp4",
                time: "09:00",
                checked: "ontem",
              },
            },
          ],
        },
      ],
      createdAt: now,
      updatedAt: now,
    });
    collection(DB_TABLE.PRESENTATION_MODELS).set("sabado", {
      id: "sabado",
      name: "Sábado",
      plannedStart: "09:00",
      entries: [
        {
          id: "m",
          kind: "music",
          title: "Hino",
          plannedMinutes: 4,
          fill: true,
          liturgyItem: { id: "lm", tipo: LiturgyItemTypeEnum.MUSICA, id_music: 7 },
        },
      ],
      updatedAt: now,
    });

    await initWorshipDocs();

    const program = getProgramDoc("2026-10-10")!;
    expect(program.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(program).toMatchObject({
      kind: "program",
      date: "2026-10-10",
      plannedStart: "08:55",
    });
    const items = (program.entries[0] as unknown as { items: Record<string, unknown>[] }).items;
    expect(items[0]).toMatchObject({
      id: "a",
      tipo: LiturgyItemTypeEnum.ARQUIVO,
      subtipo: "dir",
      item: "Anúncios",
      duration: 6,
      dir: "igreja:Sábado/Anúncios",
    });
    expect(kindOf(items[0] as never)).toBe("folder");
    expect(items[1]).toMatchObject({
      id: "b",
      tipo: LiturgyItemTypeEnum.ARQUIVO,
      item: "Relógio",
      dir: "igreja:Sábado/relogio.mp4",
      subtitle: "Canal",
      duration: 2,
    });
    expect(items[1]).not.toHaveProperty("liturgyItem");
    expect(items[1]).not.toHaveProperty("checked");

    const model = getModelDoc("sabado")!;
    expect(model).toMatchObject({
      id: modelDocId("sabado"),
      kind: "model",
      slug: "sabado",
      name: "Sábado",
    });
    expect(model.entries[0]).toMatchObject({
      id: "m",
      tipo: LiturgyItemTypeEnum.MUSICA,
      fill: true,
      id_music: 7,
    });
  });

  it("é idempotente: com o marcador, não reimporta coleções antigas nem ressuscita exclusões", async () => {
    collection(DB_TABLE.PRESENTATION_PROGRAMS).set("2026-10-10", {
      id: "2026-10-10",
      date: "2026-10-10",
      plannedStart: "09:00",
      entries: [],
      createdAt: now,
      updatedAt: now,
    });
    await initWorshipDocs();
    const migrated = getProgramDoc("2026-10-10")!;
    expect(migrated).toBeDefined();

    await removeWorshipDoc(migrated.id);
    resetWorshipDocsForTests();
    await initWorshipDocs();

    expect(getProgramDoc("2026-10-10")).toBeUndefined();
    expect(liturgies()).toEqual([]);
  });

  it("grava e remove documentos pelo cache unificado", async () => {
    await initWorshipDocs();
    updateDayDoc(0, { notes: "<b>oi</b>" });
    saveWorshipDoc({
      id: "lit-nova",
      kind: "liturgy",
      name: "Nova",
      color: "#00004F",
      entries: [],
      binding: null,
      createdAt: now,
      updatedAt: now,
    });
    await flushWorshipDocs();

    expect(collection(DB_TABLE.LITURGY_LIBRARY).get("day:0")).toMatchObject({
      kind: "day",
      notes: "<b>oi</b>",
    });
    expect(collection(DB_TABLE.LITURGY_LIBRARY).get("lit-nova")).toMatchObject({
      kind: "liturgy",
      name: "Nova",
    });

    await removeWorshipDoc("lit-nova");
    expect(getLiturgyDoc("lit-nova")).toBeUndefined();
    expect(collection(DB_TABLE.LITURGY_LIBRARY).get("lit-nova")).toBeUndefined();
  });
  it("não grava meta nem limpa o UserData quando a migração falha", async () => {
    m.user.set(`${KEYS.MODULES.LITURGY.DAYS}.0`, [
      { id: "i1", tipo: "anotacao", item: "Domingo" },
    ]);
    m.user.set(KEYS.MODULES.LITURGY.LEGACY_ITEMS, [
      { id: "velho", tipo: "anotacao", item: "Formato antigo" },
    ]);
    vi.mocked(DocStore.putMany).mockRejectedValueOnce(new Error("disco cheio"));

    await expect(initWorshipDocs()).rejects.toThrow("disco cheio");

    expect(collection(DB_TABLE.LITURGY_LIBRARY).has("__meta__")).toBe(false);
    expect(collection(DB_TABLE.LITURGY_LIBRARY).has("day:0")).toBe(false);
    expect(m.user.get(KEYS.MODULES.LITURGY.LEGACY_ITEMS)).toHaveLength(1);

    await initWorshipDocs();
    expect(collection(DB_TABLE.LITURGY_LIBRARY).get("__meta__")).toMatchObject({
      schema: SCHEMA_VERSION,
    });
    expect(getDayDoc(0)).toBeDefined();
    expect(m.user.get(KEYS.MODULES.LITURGY.LEGACY_ITEMS)).toEqual([]);
  });

  it("falha de leitura não vira coleção vazia nem marca a migração", async () => {
    m.user.set(`${KEYS.MODULES.LITURGY.DAYS}.0`, [
      { id: "i1", tipo: "anotacao", item: "Domingo" },
    ]);
    vi.mocked(DocStore.getAll).mockRejectedValueOnce(new Error("IPC indisponível"));

    await expect(initWorshipDocs()).rejects.toThrow("IPC indisponível");

    expect(collection(DB_TABLE.LITURGY_LIBRARY).has("__meta__")).toBe(false);
    expect(m.user.get(`${KEYS.MODULES.LITURGY.DAYS}.0`)).toHaveLength(1);
  });

  it("grava os dias com objeto plano (nunca o Proxy reativo)", async () => {
    await initWorshipDocs();
    updateDayDoc(0, { notes: "<p>oi</p>" });
    await flushWorshipDocs();

    const call = vi
      .mocked(DocStore.put)
      .mock.calls.find(([name, doc]) => name === DB_TABLE.LITURGY_LIBRARY && doc.id === "day:0");
    expect(call).toBeDefined();
    const sent = call![1] as { notes?: string };
    expect(isProxy(sent)).toBe(false);
    expect(sent.notes).toBe("<p>oi</p>");
  });

  it("descarta estado de execução (checked) fora do dia e não infere hora em item persistido", async () => {
    collection(DB_TABLE.LITURGY_LIBRARY).set("lit-1", {
      id: "lit-1",
      name: "Culto",
      color: "#123456",
      items: [{ id: "i1", tipo: "anotacao", item: "Aviso", checked: "25/12/2026" }],
      binding: null,
      createdAt: now,
      updatedAt: now,
    });
    collection(DB_TABLE.PRESENTATION_PROGRAMS).set("2026-10-10", {
      id: "2026-10-10",
      date: "2026-10-10",
      plannedStart: "09:00",
      entries: [
        {
          id: "p1",
          kind: "note",
          title: "18h55: Cronometro",
          plannedMinutes: 1,
          liturgyItem: { id: "l1", tipo: "anotacao", item: "18h55: Cronometro" },
        },
      ],
      createdAt: now,
      updatedAt: now,
    });

    await initWorshipDocs();

    expect(getLiturgyDoc("lit-1")!.entries[0]).not.toHaveProperty("checked");
    const item = getProgramDoc("2026-10-10")!.entries[0] as unknown as Record<string, unknown>;
    expect(item.item).toBe("18h55: Cronometro");
    expect(item.time).toBeUndefined();
    expect(item.time_mode).toBeUndefined();
  });

  it("atualiza programas do schema 2 (`program:data`) para UUID e remove o id antigo", async () => {
    collection(DB_TABLE.LITURGY_LIBRARY).set("__meta__", {
      id: "__meta__",
      kind: "meta",
      schema: 2,
      migratedAt: now,
    });
    collection(DB_TABLE.LITURGY_LIBRARY).set("program:2026-10-10", {
      id: "program:2026-10-10",
      kind: "program",
      date: "2026-10-10",
      plannedStart: "09:00",
      entries: [],
      createdAt: now,
      updatedAt: now,
    });
    // A origem antiga não pode ser reimportada nessa atualização.
    collection(DB_TABLE.PRESENTATION_PROGRAMS).set("2026-10-11", {
      id: "2026-10-11",
      date: "2026-10-11",
      plannedStart: "09:00",
      entries: [],
      createdAt: now,
      updatedAt: now,
    });

    await initWorshipDocs();

    const upgraded = getProgramDoc("2026-10-10")!;
    expect(upgraded.date).toBe("2026-10-10");
    expect(upgraded.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(upgraded.id).not.toBe("program:2026-10-10");
    expect(collection(DB_TABLE.LITURGY_LIBRARY).has("program:2026-10-10")).toBe(false);
    expect(collection(DB_TABLE.LITURGY_LIBRARY).get(upgraded.id)).toBeDefined();
    expect(getProgramDoc("2026-10-11")).toBeUndefined();
    expect(collection(DB_TABLE.LITURGY_LIBRARY).get("__meta__")).toMatchObject({
      schema: SCHEMA_VERSION,
    });
  });

});
