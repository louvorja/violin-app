import type { LiturgyEntry } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { newWorshipDocId, type LiturgyBinding } from "@/types/WorshipDoc";
import { computed, ref } from "vue";
import { DB_TABLE } from "@/constants/DbTables";
import { ModuleEnum } from "@/enums/ModuleEnum";
import $alert from "@/helpers/Alert";
import $idb from "@/helpers/IndexedDB";
import $snackbar from "@/helpers/Snackbar";
import Telemetry from "@/helpers/Telemetry";
import { useModuleI18n } from "@/composables/useModuleI18n";
import { useWorshipExportFlow } from "@/composables/useWorshipExportFlow";
import { getWorshipDoc } from "@/helpers/WorshipDocs";
import { useLiturgyLibrary } from "@/modules/liturgy/composables/useLiturgyLibrary";
import { DEFAULT_COLOR } from "@/modules/liturgy/item";

import type { WorshipPick } from "@/types/LiturgyLibrary";



import { importLiturgy, programToLiturgy } from "../program/liturgy";
import { liturgyTargetDate } from "../program/liturgyDate";
import { flushProgram, hasPendingConflict, peekProgram, saveProgramNow } from "./programStore";
import { newId, useProgram } from "./useProgram";

/** O `$alert` traduz na hora de pintar: recebe a chave, não o texto. */
const alertKey = (key: string) => `modules.${ModuleEnum.PRESENTATION_MODE}.${key}`;

type Meta = { name: string; color: string; binding: LiturgyBinding | null };

async function loadAnnouncements(): Promise<{ id: string; title: string }[]> {
  try {
    const all = await $idb.getAll<{ id: string | number; nome: string; ordem: number }>(
      DB_TABLE.ANNOUNCEMENTS
    );
    return all.sort((a, b) => a.ordem - b.ordem).map((a) => ({ id: String(a.id), title: a.nome }));
  } catch (e) {
    Telemetry.captureException(e, { source: "presentation_mode.load_announcements" });
    return [];
  }
}

function dateLabel(date: string): string {
  const [y, m, d] = date.split("-");
  return d && m && y ? `${d}/${m}/${y}` : date;
}

/**
 * A ponte entre o documento atual do Modo apresentação (liturgia ou programa)
 * e a biblioteca: carregar pelo seletor, salvar, gerenciar e exportar.
 *
 * O documento carregado é editado diretamente (mesmo UUID): não há cópia de
 * trabalho. Um programa novo sem documento é rascunho (`id` vazio) até o
 * primeiro Salvar, que nomeia e cria o `ProgramDoc`.
 */
export function useProgramLiturgy() {
  const { tm } = useModuleI18n(ModuleEnum.PRESENTATION_MODE);
  const { date, program, setDate, adoptDocument, dirty, markClean, confirmDiscardChanges } =
    useProgram();
  const library = useLiturgyLibrary();

  function reportError(
    error: unknown,
    operation: string,
    properties: Record<string, unknown> = {}
  ): void {
    Telemetry.captureException(error, { source: `presentation_mode.${operation}`, ...properties });
    Telemetry.track("presentation_operation_failed", { operation, ...properties });
  }

  const defaultProgramName = () =>
    tm("program.save_default_name", { date: dateLabel(program.value.date || date.value) });

  /* ─── Carregar documento (liturgia ou programa) ─── */

  /** O dia de destino já tem programa? O operador confirma antes de trocar a data. */
  function confirmDateReplace(target: string): Promise<boolean> {
    const [y, m, d] = target.split("-");
    return new Promise((resolve) => {
      $alert.yesno(
        {
          title: tm("alerts.import_date_title"),
          text: tm("alerts.import_date_replace", { date: `${d}/${m}/${y}` }),
          translate: false,
        },
        (resp?: string) => resolve(resp === "yes")
      );
    });
  }

  function pickToProgramDoc(pick: WorshipPick, targetDate: string, plannedStart: string): Program {
    const now = new Date().toISOString();
    return {
      id: pick.id ?? "",
      kind: pick.id ? pick.kind : "program",
      name: pick.name,
      color: pick.color || DEFAULT_COLOR,
      binding: pick.binding ?? null,
      date: targetDate,
      plannedStart,
      entries: pick.entries as LiturgyEntry[],
      createdAt: pick.createdAt ?? now,
      updatedAt: pick.updatedAt ?? now,
    };
  }

  /**
   * Carrega a liturgia ou o programa escolhido no seletor. Liturgia salva vira
   * o documento atual (`kind: "liturgy"`, mesmo UUID) com as entradas
   * importadas para o formato executável; programa carrega o próprio
   * `ProgramDoc`; a liturgia do dia (sem id) vira rascunho.
   */
  async function loadPick(pick: WorshipPick): Promise<void> {
    // Com edição deste computador presa num conflito, trocar o documento
    // descartaria o que ainda não foi para a pasta da igreja.
    if (hasPendingConflict()) {
      $alert.info({ text: alertKey("alerts.import_conflict") });
      return;
    }
    if (!(await confirmDiscardChanges())) return;

    try {
      if (pick.kind === "program") {
        const target = pick.date ?? date.value;
        const changedDate = target !== date.value;
        // `loadProgram` relê a pasta/local e mantém o `programStore` na data
        // certa; o documento escolhido é o mesmo da biblioteca.
        const ok = await setDate(target, true, true);
        if (!ok) return;
        if (program.value.id !== pick.id) {
          await flushProgram();
          adoptDocument(
            pickToProgramDoc(
              pick,
              target,
              pick.plannedStart || program.value.plannedStart || "09:00"
            )
          );
        }
        Telemetry.track("presentation_program_loaded", {
          items: pick.entries.length,
          changed_date: changedDate,
        });
        $snackbar.success(tm("alerts.program_loaded", { name: pick.name }));
        return;
      }

      // Liturgia salva com vínculo troca a data do programa como antes; a do
      // dia (id nulo) fica na data atual.
      const target = pick.id ? liturgyTargetDate(pick.binding, date.value) : null;
      const changingDate = !!target && target !== date.value;

      if (changingDate) {
        const existing = await peekProgram(target);
        if (existing?.entries.length && !(await confirmDateReplace(target))) return;
        if (!(await setDate(target, false, true))) return;
      }

      const imported = importLiturgy(pick.entries as LiturgyEntry[], {
        newId,
        defaultBlockLabel: tm("program.default_block"),
        announcements: await loadAnnouncements(),
      });
      const targetDate = target ?? date.value;
      const plannedStart = imported.plannedStart || program.value.plannedStart || "09:00";

      if (pick.id) {
        const doc: Program = {
          ...pickToProgramDoc(pick, targetDate, plannedStart),
          kind: "liturgy",
          entries: imported.entries,
        };
        await flushProgram();
        adoptDocument(doc);
      } else {
        const now = new Date().toISOString();
        await flushProgram();
        adoptDocument({
          id: "",
          kind: "program",
          name: "",
          color: DEFAULT_COLOR,
          binding: null,
          date: targetDate,
          plannedStart,
          entries: imported.entries,
          createdAt: now,
          updatedAt: now,
        });
      }
      Telemetry.track("presentation_liturgy_imported", {
        items: pick.entries.length,
        source: pick.id ? "library" : "day",
        changed_date: changingDate,
      });
      $snackbar.success(tm("alerts.imported", { name: pick.name, n: pick.entries.length }));
    } catch (e) {
      reportError(e, "liturgy_import");
      $alert.error({ text: alertKey("alerts.import_failed") });
    }
  }

  /* ─── Meta (nome, cor e vínculo) compartilhada ─── */

  const metaOpen = ref(false);
  const metaAction = ref<"save" | "manage">("save");
  const metaTitle = computed(() =>
    tm(metaAction.value === "manage" ? "ribbon.btn.manage_program" : "ribbon.btn.save_program")
  );
  const metaDocId = ref<string | null>(null);
  const metaInitial = ref<Meta | null>(null);

  function openSaveMeta(): void {
    metaAction.value = "save";
    metaDocId.value = null;
    metaInitial.value = {
      name: defaultProgramName(),
      color: program.value.color || DEFAULT_COLOR,
      binding: null,
    };
    metaOpen.value = true;
  }

  async function openManageProgram(): Promise<void> {
    const doc = program.value;
    if (doc.id) {
      const existing = getWorshipDoc(doc.id);
      if (existing) {
        metaDocId.value = doc.id;
        metaInitial.value = {
          name: existing.name || defaultProgramName(),
          color: existing.color || DEFAULT_COLOR,
          binding: existing.binding ?? null,
        };
      } else if (doc.kind === "liturgy") {
        // A liturgia foi excluída enquanto estava aberta: vira programa novo.
        adoptDocument(
          { ...doc, id: "", kind: "program", name: "", color: DEFAULT_COLOR, binding: null },
          { resetRuntime: false, dirty: true }
        );
        metaDocId.value = null;
        metaInitial.value = {
          name: defaultProgramName(),
          color: DEFAULT_COLOR,
          binding: null,
        };
      } else {
        metaDocId.value = doc.id;
        metaInitial.value = {
          name: doc.name || defaultProgramName(),
          color: doc.color || DEFAULT_COLOR,
          binding: doc.binding ?? null,
        };
      }
      metaAction.value = "manage";
      metaOpen.value = true;
      return;
    }
    metaAction.value = "manage";
    metaDocId.value = null;
    metaInitial.value = {
      name: doc.name || defaultProgramName(),
      color: doc.color || DEFAULT_COLOR,
      binding: doc.binding ?? null,
    };
    metaOpen.value = true;
  }

  async function persistProgramDoc(doc: Program, successKey: string): Promise<boolean> {
    const result = await saveProgramNow(doc);
    if (result === "saved") {
      $snackbar.success(tm(successKey));
      Telemetry.track("presentation_program_saved", {
        kind: doc.kind,
        items: program.value.entries.length,
      });
      return true;
    }
    if (result === "conflict") {
      $alert.info({ text: alertKey("alerts.save_conflict") });
      return false;
    }
    $alert.error({ text: alertKey("alerts.save_failed") });
    return false;
  }

  async function createProgramFromDraft(meta: Meta, successKey: string): Promise<void> {
    const now = new Date().toISOString();
    const doc: Program = {
      ...program.value,
      id: newWorshipDocId(),
      kind: "program",
      name: meta.name,
      color: meta.color,
      binding: meta.binding,
      date: program.value.date || date.value,
      createdAt: now,
      updatedAt: now,
    };
    adoptDocument(doc, { resetRuntime: false, dirty: true });
    if (await persistProgramDoc(doc, successKey)) markClean();
  }

  /** Confirmação do diálogo compartilhado de metadados. */
  async function onMetaSubmit(meta: Meta): Promise<void> {
    metaOpen.value = false;
    const doc = program.value;
    const wasDirty = dirty.value;
    try {
      if (!metaDocId.value) {
        // Rascunho: Salvar (com itens) ou Gerenciar nomeiam e criam o ProgramDoc.
        await createProgramFromDraft(
          meta,
          metaAction.value === "manage" ? "alerts.managed" : "alerts.saved"
        );
        return;
      }

      if (doc.kind === "liturgy") {
        if (!getWorshipDoc(doc.id)) {
          // Liturgia excluída: cria um programa novo com o que está na tela.
          await createProgramFromDraft(
            meta,
            metaAction.value === "manage" ? "alerts.managed" : "alerts.saved"
          );
          return;
        }
        const saved = await library.updateMeta(doc.id, meta);
        adoptDocument(
          {
            ...doc,
            name: saved.name,
            color: saved.color,
            binding: saved.binding,
            updatedAt: saved.updatedAt,
          },
          { resetRuntime: false, dirty: wasDirty }
        );
        $snackbar.success(tm("alerts.managed"));
        Telemetry.track("presentation_program_managed", { kind: "liturgy" });
        return;
      }

      const now = new Date().toISOString();
      const updated: Program = {
        ...doc,
        name: meta.name,
        color: meta.color,
        binding: meta.binding,
        updatedAt: now,
      };
      adoptDocument(updated, { resetRuntime: false, dirty: wasDirty });
      if (await persistProgramDoc(updated, "alerts.managed")) markClean();
    } catch (e) {
      reportError(e, "manage");
      $alert.error({ text: alertKey("alerts.save_failed") });
    }
  }

  /* ─── Salvar programa ─── */

  async function saveProgram(): Promise<void> {
    const doc = program.value;
    if (!doc.entries.length) {
      $alert.info({ text: alertKey("alerts.program_empty") });
      return;
    }

    try {
      if (doc.id && doc.kind === "liturgy") {
        const existing = getWorshipDoc(doc.id);
        if (!existing || existing.kind !== "liturgy") {
          adoptDocument(
            { ...doc, id: "", kind: "program", name: "", color: DEFAULT_COLOR, binding: null },
            { resetRuntime: false, dirty: true }
          );
          openSaveMeta();
          return;
        }
        const saved = await library.save({
          id: doc.id,
          name: existing.name,
          color: existing.color,
          entries: programToLiturgy(doc, newId),
          binding: existing.binding ?? null,
        });
        adoptDocument(
          {
            ...program.value,
            name: saved.name,
            color: saved.color,
            binding: saved.binding,
            updatedAt: saved.updatedAt,
          },
          { resetRuntime: false }
        );
        markClean();
        $snackbar.success(tm("alerts.saved"));
        Telemetry.track("presentation_program_saved", {
          kind: "liturgy",
          items: doc.entries.length,
        });
        return;
      }

      if (doc.id) {
        const wasDirty = dirty.value;
        const next: Program = { ...doc, updatedAt: new Date().toISOString() };
        adoptDocument(next, { resetRuntime: false, dirty: wasDirty });
        if (await persistProgramDoc(next, "alerts.saved")) markClean();
        return;
      }

      // Programa nunca salvo/nomeado: nome, cor e vínculo opcional.
      openSaveMeta();
    } catch (e) {
      reportError(e, "save");
      $alert.error({ text: alertKey("alerts.save_failed") });
    }
  }

  /* ─── Exportar programa (mesmo pacote .llja da liturgia) ─── */

  const exportFlow = useWorshipExportFlow(reportError);

  async function exportProgram(): Promise<void> {
    if (exportFlow.busy.value) return;
    if (!program.value.entries.length) {
      $snackbar.warning(tm("alerts.program_empty"));
      return;
    }
    const doc = program.value;
    const name = doc.name.trim() || defaultProgramName();
    const items = programToLiturgy(doc, newId);
    await exportFlow.openExport({
      name,
      ...(doc.color ? { color: doc.color } : {}),
      items,
    });
  }

  return {
    loadPick,
    saveProgram,
    openManageProgram,
    exportProgram,
    metaOpen,
    metaTitle,
    metaDocId,
    metaInitial,
    onMetaSubmit,
    exportDialog: exportFlow.dialogOpen,
    exportCounts: exportFlow.counts,
    confirmExport: exportFlow.confirmExport,
  };
}
