import type { Program } from "@/types/Presentation";
import type { LiturgyBinding, WorshipDoc } from "@/types/WorshipDoc";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type { WorshipPick } from "@/types/LiturgyLibrary";


const date = ref("2026-11-17");
const program = ref<Program>(makeProgram());
const dirty = ref(false);
const setDate = vi.fn(async (next: string, _force?: boolean, _skipDirtyCheck?: boolean) => {
  date.value = next;
  return true;
});
const adoptDocument = vi.fn((doc: Program, opts?: { resetRuntime?: boolean; dirty?: boolean }) => {
  program.value = doc;
  date.value = doc.date;
  dirty.value = opts?.dirty ?? false;
});
const markClean = vi.fn(() => {
  dirty.value = false;
});
const confirmDiscardChanges = vi.fn(async () => true);
const librarySave = vi.fn();
const libraryUpdateMeta = vi.fn();
const docs = new Map<string, WorshipDoc>();
const getWorshipDoc = vi.fn((id: string) => docs.get(id));
const peekProgram = vi.fn(async (_date: string) => null as { entries: unknown[] } | null);
const saveProgramNow = vi.fn(async (_program: Program) => "saved" as const);
const flushProgram = vi.fn(async () => undefined);
const hasPendingConflict = vi.fn(() => false);
const importLiturgy = vi.fn(() => ({
  entries: [{ kind: "block", id: "s1", label: "Culto", items: [] }],
  plannedStart: "19:00",
}));
const programToLiturgy = vi.fn((doc: Program) => [
  { id: "conv", tipo: "anotacao", item: doc.name || "Programa" },
]);
const snackSuccess = vi.fn();
const snackWarning = vi.fn();
const track = vi.fn();
const captureException = vi.fn();
const alertInfo = vi.fn();
const alertError = vi.fn();
const openExport = vi.fn(async (_input: unknown) => undefined);
const confirmExport = vi.fn(async () => undefined);
let alertAnswer = "yes";
const yesno = vi.fn((_data: unknown, cb: (_answer: string) => void) => cb(alertAnswer));

function makeProgram(patch: Partial<Program> = {}): Program {
  const now = "2026-11-01T00:00:00.000Z";
  return {
    id: "",
    kind: "program",
    name: "",
    color: "#00004F",
    binding: null,
    date: "2026-11-17",
    plannedStart: "09:00",
    entries: [],
    createdAt: now,
    updatedAt: now,
    ...patch,
  };
}

function makePick(patch: Partial<WorshipPick> = {}): WorshipPick {
  return {
    kind: "liturgy",
    id: "lit-1",
    name: "Liturgia de sábado",
    color: "#123456",
    entries: [{ id: "l1" }] as never,
    binding: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-10T00:00:00.000Z",
    ...patch,
  };
}

vi.mock("../useProgram", () => ({
  useProgram: () => ({
    date,
    program,
    dirty,
    setDate: (...args: unknown[]) => setDate(...(args as [string, boolean?, boolean?])),
    adoptDocument: (...args: unknown[]) =>
      adoptDocument(...(args as [Program, { resetRuntime?: boolean; dirty?: boolean }?])),
    markClean: () => markClean(),
    confirmDiscardChanges: () => confirmDiscardChanges(),
  }),
  newId: () => "novo",
}));
vi.mock("../programStore", () => ({
  peekProgram: (...args: unknown[]) => peekProgram(...(args as [string])),
  flushProgram: () => flushProgram(),
  hasPendingConflict: () => hasPendingConflict(),
  saveProgramNow: (...args: unknown[]) => saveProgramNow(...(args as [Program])),
}));
vi.mock("../../program/liturgy", () => ({
  importLiturgy: (...args: unknown[]) => importLiturgy(...(args as [])),
  programToLiturgy: (...args: unknown[]) => programToLiturgy(...(args as [Program])),
}));
vi.mock("@/helpers/WorshipDocs", () => ({
  getWorshipDoc: (...args: unknown[]) => getWorshipDoc(...(args as [string])),
}));
vi.mock("@/modules/liturgy/composables/useLiturgyLibrary", () => ({
  useLiturgyLibrary: () => ({
    save: (...args: unknown[]) => librarySave(...args),
    updateMeta: (...args: unknown[]) => libraryUpdateMeta(...args),
  }),
}));
vi.mock("@/composables/useWorshipExportFlow", () => ({
  useWorshipExportFlow: () => ({
    busy: ref(false),
    dialogOpen: ref(false),
    counts: ref({
      liturgy: 0,
      media: 0,
      backgroundSound: 0,
      backgroundProjection: 0,
    }),
    openExport: (...args: unknown[]) => openExport(...(args as [unknown])),
    confirmExport: (...args: unknown[]) => confirmExport(...(args as [])),
  }),
}));
vi.mock("@/helpers/Alert", () => ({
  default: {
    yesno: (...args: unknown[]) => yesno(...(args as [unknown, (_answer: string) => void])),
    error: (...args: unknown[]) => alertError(...args),
    info: (...args: unknown[]) => alertInfo(...args),
    prompt: vi.fn(),
  },
}));
vi.mock("@/helpers/Snackbar", () => ({
  default: {
    success: (...args: unknown[]) => snackSuccess(...args),
    warning: (...args: unknown[]) => snackWarning(...args),
    error: vi.fn(),
  },
}));
vi.mock("@/helpers/Telemetry", () => ({
  default: {
    track: (...args: unknown[]) => track(...args),
    captureException: (...args: unknown[]) => captureException(...args),
  },
}));
vi.mock("@/helpers/IndexedDB", () => ({ default: { getAll: vi.fn(async () => []) } }));
vi.mock("@/composables/useModuleI18n", () => ({
  useModuleI18n: () => ({
    tm: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    t: (key: string) => key,
  }),
}));

const { useProgramLiturgy } = await import("../useProgramLiturgy");

describe("useProgramLiturgy — carregar documento", () => {
  beforeEach(() => {
    date.value = "2026-11-17";
    program.value = makeProgram();
    dirty.value = false;
    docs.clear();
    alertAnswer = "yes";
    hasPendingConflict.mockReturnValue(false);
    peekProgram.mockResolvedValue(null);
    saveProgramNow.mockResolvedValue("saved");
    setDate.mockImplementation(
      async (next: string, _force?: boolean, _skipDirtyCheck?: boolean) => {
        date.value = next;
        return true;
      }
    );
    adoptDocument.mockImplementation(
      (doc: Program, opts?: { resetRuntime?: boolean; dirty?: boolean }) => {
        program.value = doc;
        date.value = doc.date;
        dirty.value = opts?.dirty ?? false;
      }
    );
    markClean.mockImplementation(() => {
      dirty.value = false;
    });
    confirmDiscardChanges.mockResolvedValue(true);
    importLiturgy.mockReturnValue({
      entries: [{ kind: "block", id: "s1", label: "Culto", items: [] }],
      plannedStart: "19:00",
    });
    programToLiturgy.mockImplementation((doc: Program) => [
      { id: "conv", tipo: "anotacao", item: doc.name || "Programa" },
    ]);
    for (const fn of [
      setDate,
      adoptDocument,
      markClean,
      confirmDiscardChanges,
      librarySave,
      libraryUpdateMeta,
      getWorshipDoc,
      peekProgram,
      saveProgramNow,
      flushProgram,
      hasPendingConflict,
      importLiturgy,
      programToLiturgy,
      snackSuccess,
      track,
      captureException,
      alertInfo,
      alertError,
      openExport,
      confirmExport,
      yesno,
    ])
      fn.mockClear();
  });

  it("carrega liturgia salva no próprio documento (mesmo UUID) e aplica o vínculo de data", async () => {
    const liturgy = useProgramLiturgy();
    await liturgy.loadPick(makePick({ binding: { type: "day_of_week", value: "6" } }));

    expect(setDate).toHaveBeenCalledWith("2026-11-21", false, true);
    expect(importLiturgy).toHaveBeenCalledOnce();
    const doc = adoptDocument.mock.calls.at(-1)![0] as Program;
    expect(doc).toMatchObject({
      id: "lit-1",
      kind: "liturgy",
      name: "Liturgia de sábado",
      color: "#123456",
      date: "2026-11-21",
      plannedStart: "19:00",
    });
    expect(doc.entries).toEqual([{ kind: "block", id: "s1", label: "Culto", items: [] }]);
    expect(snackSuccess).toHaveBeenCalledOnce();
  });

  it("liturgia do dia (id nulo) vira rascunho sem documento e mantém a data", async () => {
    const liturgy = useProgramLiturgy();
    await liturgy.loadPick(makePick({ id: null }));

    expect(setDate).not.toHaveBeenCalled();
    const doc = adoptDocument.mock.calls.at(-1)![0] as Program;
    expect(doc).toMatchObject({ id: "", kind: "program", name: "", date: "2026-11-17" });
    expect(doc.entries).toHaveLength(1);
  });

  it("carrega o próprio ProgramDoc escolhido e troca para a data dele", async () => {
    const selected = makeProgram({
      id: "picked-1",
      kind: "program",
      name: "Programa da igreja",
      date: "2026-12-05",
      plannedStart: "08:30",
      entries: [{ id: "i1" }] as never,
      binding: null,
    });
    setDate.mockImplementationOnce(async (next: string) => {
      date.value = next;
      program.value = makeProgram({ date: next });
      return true;
    });
    const pick = makePick({
      kind: "program",
      id: selected.id,
      name: selected.name,
      date: selected.date,
      plannedStart: selected.plannedStart,
      entries: selected.entries,
      color: "#00004F",
    });

    const liturgy = useProgramLiturgy();
    await liturgy.loadPick(pick);

    expect(setDate).toHaveBeenCalledWith("2026-12-05", true, true);
    const doc = adoptDocument.mock.calls.at(-1)![0] as Program;
    expect(doc).toMatchObject({
      id: "picked-1",
      kind: "program",
      name: "Programa da igreja",
      date: "2026-12-05",
      plannedStart: "08:30",
    });
    expect(snackSuccess).toHaveBeenCalledWith(
      'alerts.program_loaded:{"name":"Programa da igreja"}'
    );
  });

  it("pede confirmação extra quando o dia de destino da liturgia já tem programa", async () => {
    peekProgram.mockResolvedValueOnce({ entries: [{ id: "s0" }] });
    alertAnswer = "no";
    const liturgy = useProgramLiturgy();

    await liturgy.loadPick(makePick({ binding: { type: "day_of_week", value: "6" } }));

    expect(yesno).toHaveBeenCalledOnce();
    expect(setDate).not.toHaveBeenCalled();
    expect(importLiturgy).not.toHaveBeenCalled();
  });

  it("conflito do programa aberto (setDate false) aborta o carregamento", async () => {
    setDate.mockResolvedValueOnce(false);
    const liturgy = useProgramLiturgy();

    await liturgy.loadPick(makePick({ binding: { type: "day_of_week", value: "6" } }));

    expect(setDate).toHaveBeenCalledOnce();
    expect(importLiturgy).not.toHaveBeenCalled();
    expect(adoptDocument).not.toHaveBeenCalled();
  });

  it("pede confirmação e não descarta alterações não salvas ao cancelar", async () => {
    dirty.value = true;
    confirmDiscardChanges.mockResolvedValueOnce(false);
    const liturgy = useProgramLiturgy();

    await liturgy.loadPick(makePick());

    expect(confirmDiscardChanges).toHaveBeenCalledOnce();
    expect(setDate).not.toHaveBeenCalled();
    expect(adoptDocument).not.toHaveBeenCalled();
  });

  it("não carrega com edição deste computador presa em conflito", async () => {
    hasPendingConflict.mockReturnValueOnce(true);
    const liturgy = useProgramLiturgy();

    await liturgy.loadPick(makePick());

    expect(alertInfo).toHaveBeenCalledOnce();
    expect(setDate).not.toHaveBeenCalled();
    expect(adoptDocument).not.toHaveBeenCalled();
  });
});

describe("useProgramLiturgy — salvar programa", () => {
  beforeEach(() => {
    date.value = "2026-11-17";
    program.value = makeProgram();
    dirty.value = false;
    docs.clear();
    alertAnswer = "yes";
    hasPendingConflict.mockReturnValue(false);
    peekProgram.mockResolvedValue(null);
    saveProgramNow.mockResolvedValue("saved");
    librarySave.mockImplementation(async (data: Record<string, unknown>) => ({
      ...data,
      updatedAt: "2026-11-20T00:00:00.000Z",
    }));
    libraryUpdateMeta.mockImplementation(async (id: string, meta: Record<string, unknown>) => ({
      id,
      ...meta,
      updatedAt: "2026-11-21T00:00:00.000Z",
    }));
    importLiturgy.mockReturnValue({ entries: [], plannedStart: "" });
    programToLiturgy.mockImplementation((doc: Program) => [
      { id: "conv", tipo: "anotacao", item: doc.name || "Programa" },
    ]);
    for (const fn of [
      setDate,
      adoptDocument,
      markClean,
      confirmDiscardChanges,
      librarySave,
      libraryUpdateMeta,
      getWorshipDoc,
      peekProgram,
      saveProgramNow,
      flushProgram,
      hasPendingConflict,
      importLiturgy,
      programToLiturgy,
      snackSuccess,
      track,
      captureException,
      alertInfo,
      alertError,
      openExport,
      confirmExport,
      yesno,
    ])
      fn.mockClear();
  });

  it("programa vazio avisa e não abre o modal", async () => {
    const liturgy = useProgramLiturgy();
    await liturgy.saveProgram();

    expect(alertInfo).toHaveBeenCalledWith({
      text: "modules.presentation_mode.alerts.program_empty",
    });
    expect(liturgy.metaOpen.value).toBe(false);
    expect(saveProgramNow).not.toHaveBeenCalled();
  });

  it("rascunho: abre o modal e cria o ProgramDoc com nome, cor e vínculo", async () => {
    program.value = makeProgram({
      entries: [{ kind: "block", id: "s1", label: "Culto", items: [] }],
      plannedStart: "08:55",
      color: "#112233",
    });
    const liturgy = useProgramLiturgy();

    await liturgy.saveProgram();

    expect(liturgy.metaOpen.value).toBe(true);
    expect(liturgy.metaTitle.value).toBe("ribbon.btn.save_program");
    expect(liturgy.metaInitial.value).toMatchObject({
      name: 'program.save_default_name:{"date":"17/11/2026"}',
      color: "#112233",
      binding: null,
    });
    expect(saveProgramNow).not.toHaveBeenCalled();

    const binding: LiturgyBinding = { type: "date", value: "2026-12-25" };
    await liturgy.onMetaSubmit({ name: "Culto de Natal", color: "#ABCDEF", binding });

    expect(liturgy.metaOpen.value).toBe(false);
    const doc = adoptDocument.mock.calls.at(-1)![0] as Program;
    expect(doc).toMatchObject({
      kind: "program",
      name: "Culto de Natal",
      color: "#ABCDEF",
      binding,
      date: "2026-11-17",
      plannedStart: "08:55",
      entries: [{ kind: "block", id: "s1", label: "Culto", items: [] }],
    });
    expect(doc.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(saveProgramNow).toHaveBeenCalledWith(doc);
    expect(snackSuccess).toHaveBeenCalledWith("alerts.saved");
  });

  it("ProgramDoc carregado sobrescreve o próprio documento direto, sem modal", async () => {
    const current = makeProgram({
      id: "p1",
      kind: "program",
      name: "Culto de sábado",
      color: "#00004F",
      binding: null,
      entries: [{ kind: "block", id: "s1", label: "Culto", items: [] }],
    });
    program.value = current;
    docs.set(current.id, current);
    const liturgy = useProgramLiturgy();

    await liturgy.saveProgram();

    expect(liturgy.metaOpen.value).toBe(false);
    expect(saveProgramNow).toHaveBeenCalledWith(
      expect.objectContaining({ id: "p1", kind: "program", name: "Culto de sábado" })
    );
    expect(snackSuccess).toHaveBeenCalledWith("alerts.saved");
  });

  it("conflito ao gravar a pasta não mostra snack de sucesso", async () => {
    const current = makeProgram({
      id: "p1",
      kind: "program",
      name: "Culto de sábado",
      entries: [{ id: "i1" }] as never,
    });
    program.value = current;
    docs.set(current.id, current);
    saveProgramNow.mockResolvedValueOnce("conflict" as never);
    const liturgy = useProgramLiturgy();

    await liturgy.saveProgram();

    expect(alertInfo).toHaveBeenCalledWith({
      text: "modules.presentation_mode.alerts.save_conflict",
    });
    expect(snackSuccess).not.toHaveBeenCalled();
  });

  it("liturgia carregada: converte as entradas e sobrescreve a mesma LiturgyDoc", async () => {
    const binding: LiturgyBinding = { type: "day_of_week", value: "6" };
    const current = makeProgram({
      id: "lit-1",
      kind: "liturgy",
      name: "Culto de sábado",
      color: "#123456",
      binding,
      entries: [{ kind: "block", id: "s1", label: "Culto", items: [] }],
    });
    program.value = current;
    docs.set("lit-1", {
      id: "lit-1",
      kind: "liturgy",
      name: "Culto de sábado",
      color: "#123456",
      binding,
      entries: [],
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-10T00:00:00.000Z",
    });
    const liturgy = useProgramLiturgy();

    await liturgy.saveProgram();

    expect(liturgy.metaOpen.value).toBe(false);
    expect(programToLiturgy).toHaveBeenCalledWith(current, expect.any(Function));
    const idGen = (programToLiturgy.mock.calls[0] as unknown[])[1] as () => string;
    expect(idGen()).toBe("novo");
    expect(librarySave).toHaveBeenCalledWith({
      id: "lit-1",
      name: "Culto de sábado",
      color: "#123456",
      entries: [{ id: "conv", tipo: "anotacao", item: "Culto de sábado" }],
      binding,
    });
    expect(saveProgramNow).not.toHaveBeenCalled();
    expect(snackSuccess).toHaveBeenCalledWith("alerts.saved");
  });

  it("liturgia excluída enquanto carregada cai no modal de primeiro salvamento", async () => {
    program.value = makeProgram({
      id: "lit-sumiu",
      kind: "liturgy",
      name: "Culto",
      entries: [{ id: "i1" }] as never,
    });
    const liturgy = useProgramLiturgy();

    await liturgy.saveProgram();

    expect(liturgy.metaOpen.value).toBe(true);
    expect(program.value).toMatchObject({ id: "", kind: "program", name: "" });
  });
});

describe("useProgramLiturgy — gerenciar programa", () => {
  beforeEach(() => {
    date.value = "2026-11-17";
    program.value = makeProgram();
    dirty.value = false;
    docs.clear();
    saveProgramNow.mockResolvedValue("saved");
    libraryUpdateMeta.mockImplementation(async (id: string, meta: Record<string, unknown>) => ({
      id,
      ...meta,
      updatedAt: "2026-11-21T00:00:00.000Z",
    }));
    for (const fn of [
      adoptDocument,
      markClean,
      librarySave,
      libraryUpdateMeta,
      getWorshipDoc,
      saveProgramNow,
      snackSuccess,
      track,
      captureException,
      alertInfo,
      alertError,
    ])
      fn.mockClear();
  });

  it("ProgramDoc: altera nome, cor e vínculo preservando entradas, data e início", async () => {
    const binding: LiturgyBinding = { type: "date", value: "2026-12-25" };
    const current = makeProgram({
      id: "p1",
      kind: "program",
      name: "Antigo",
      color: "#00004F",
      binding: null,
      date: "2026-11-17",
      plannedStart: "08:00",
      entries: [{ id: "i1" }] as never,
    });
    program.value = current;
    docs.set("p1", current);
    const liturgy = useProgramLiturgy();

    await liturgy.openManageProgram();
    expect(liturgy.metaOpen.value).toBe(true);
    expect(liturgy.metaTitle.value).toBe("ribbon.btn.manage_program");
    expect(liturgy.metaInitial.value).toMatchObject({
      name: "Antigo",
      color: "#00004F",
      binding: null,
    });

    await liturgy.onMetaSubmit({ name: "Novo", color: "#ABCDEF", binding });

    expect(saveProgramNow).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p1",
        kind: "program",
        date: "2026-11-17",
        plannedStart: "08:00",
        entries: [{ id: "i1" }],
        name: "Novo",
        color: "#ABCDEF",
        binding,
      })
    );
    expect(snackSuccess).toHaveBeenCalledWith("alerts.managed");
  });

  it("LiturgyDoc carregada: atualiza metadados da mesma liturgia sem gravar programa por data", async () => {
    const current = makeProgram({
      id: "lit-1",
      kind: "liturgy",
      name: "Culto",
      color: "#123456",
      binding: null,
      entries: [{ id: "i1" }] as never,
    });
    program.value = current;
    docs.set("lit-1", {
      id: "lit-1",
      kind: "liturgy",
      name: "Culto",
      color: "#123456",
      binding: null,
      entries: [],
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    });
    const liturgy = useProgramLiturgy();

    await liturgy.openManageProgram();
    await liturgy.onMetaSubmit({ name: "Culto novo", color: "#FEDCBA", binding: null });

    expect(libraryUpdateMeta).toHaveBeenCalledWith("lit-1", {
      name: "Culto novo",
      color: "#FEDCBA",
      binding: null,
    });
    expect(saveProgramNow).not.toHaveBeenCalled();
    expect(program.value).toMatchObject({ id: "lit-1", kind: "liturgy", name: "Culto novo" });
    expect(snackSuccess).toHaveBeenCalledWith("alerts.managed");
  });

  it("rascunho: nomeia e cria o ProgramDoc mesmo vazio", async () => {
    const liturgy = useProgramLiturgy();
    await liturgy.openManageProgram();
    expect(liturgy.metaOpen.value).toBe(true);
    expect(liturgy.metaTitle.value).toBe("ribbon.btn.manage_program");

    await liturgy.onMetaSubmit({ name: "Programa da semana", color: "#222222", binding: null });

    const doc = adoptDocument.mock.calls.at(-1)![0] as Program;
    expect(doc).toMatchObject({ kind: "program", name: "Programa da semana", entries: [] });
    expect(saveProgramNow).toHaveBeenCalledWith(doc);
    expect(snackSuccess).toHaveBeenCalledWith("alerts.managed");
  });
});

describe("useProgramLiturgy — exportar programa", () => {
  beforeEach(() => {
    date.value = "2026-11-17";
    program.value = makeProgram();
    dirty.value = false;
    programToLiturgy.mockClear();
    openExport.mockClear();
    openExport.mockImplementation(async () => undefined);
    programToLiturgy.mockImplementation((doc: Program) => [
      { id: "conv", tipo: "anotacao", item: doc.name || "Programa" },
    ]);
  });

  it("converte o programa atual e usa nome/cor do documento no pacote da liturgia", async () => {
    const current = makeProgram({
      id: "p1",
      kind: "program",
      name: "Culto de sábado",
      color: "#123456",
      entries: [{ id: "i1" }] as never,
    });
    program.value = current;
    const liturgy = useProgramLiturgy();

    await liturgy.exportProgram();

    expect(programToLiturgy).toHaveBeenCalledWith(current, expect.any(Function));
    const idGen = (programToLiturgy.mock.calls[0] as unknown[])[1] as () => string;
    expect(idGen()).toBe("novo");
    expect(openExport).toHaveBeenCalledWith({
      name: "Culto de sábado",
      color: "#123456",
      items: [{ id: "conv", tipo: "anotacao", item: "Culto de sábado" }],
    });
  });

  it("rascunho sem nome exporta com o nome padrão da data", async () => {
    program.value = makeProgram({ color: "#00004F", entries: [{ id: "i1" }] as never });
    const liturgy = useProgramLiturgy();

    await liturgy.exportProgram();

    expect(openExport).toHaveBeenCalledWith({
      name: 'program.save_default_name:{"date":"17/11/2026"}',
      color: "#00004F",
      items: [{ id: "conv", tipo: "anotacao", item: "Programa" }],
    });
  });

  it("programa vazio avisa e não abre a exportação", async () => {
    program.value = makeProgram();
    const liturgy = useProgramLiturgy();

    await liturgy.exportProgram();

    expect(snackWarning).toHaveBeenCalledWith("alerts.program_empty");
    expect(openExport).not.toHaveBeenCalled();
  });
});
