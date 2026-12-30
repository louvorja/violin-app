import type { LiturgyEntry } from "@/types/Liturgy";
import { ref, watch } from "vue";
import { countExportFiles, useLiturgyExport } from "@/modules/liturgy/composables/useLiturgyExport";
import {
  DEFAULT_EXPORT_OPTIONS,
  type ExportCounts,
  type ExportOptions,
} from "@/modules/liturgy/package/collect";
import { flattenLiturgyItems } from "@/modules/liturgy/entries";


type Report = (_error: unknown, _operation: string, _properties?: Record<string, unknown>) => void;

export interface WorshipExportInput {
  name: string;
  color?: string;
  items: LiturgyEntry[];
}

/**
 * Fluxo de exportação `.llja` compartilhado por liturgia e Modo apresentação:
 * o módulo prepara as entradas e o nome/cor; o composable conta os arquivos,
 * abre a janela de opções e delega o pacote ao `useLiturgyExport`.
 */
export function useWorshipExportFlow(report: Report) {
  const { busy, exportLiturgy } = useLiturgyExport(report);
  const dialogOpen = ref(false);
  const counts = ref<ExportCounts>({
    liturgy: 0,
    media: 0,
    backgroundSound: 0,
    backgroundProjection: 0,
  });
  let pending: WorshipExportInput | null = null;
  watch(dialogOpen, (open) => {
    if (!open) pending = null;
  });

  async function openExport(input: WorshipExportInput): Promise<void> {
    if (busy.value) return;
    if (!flattenLiturgyItems(input.items).length) {
      await exportLiturgy({ name: input.name, items: input.items }, DEFAULT_EXPORT_OPTIONS);
      return;
    }
    pending = input;
    counts.value = {
      liturgy: 0,
      media: 0,
      backgroundSound: 0,
      backgroundProjection: 0,
    };
    try {
      counts.value = await countExportFiles(input.items);
    } catch (error) {
      report(error, "export_count");
    }
    dialogOpen.value = true;
  }

  async function confirmExport(options: ExportOptions): Promise<void> {
    const input = pending;
    pending = null;
    if (input) await exportLiturgy(input, options);
  }

  return { busy, dialogOpen, counts, openExport, confirmExport };
}
