import type { LiturgyItem } from "@/types/Liturgy";

import {
  executeWithAdapter,
  type ItemExecutionAdapter,
  type ItemExecutionRequest,
  type ItemExecutionResult,
} from "../itemExecution";
import { useLiturgyExecution } from "./useLiturgyExecution";

export type {
  ItemExecutionAdapter,
  ItemExecutionDecision,
  ItemExecutionRequest,
  ItemExecutionResult,
} from "../itemExecution";

/**
 * Execução de um item da liturgia com adaptador opcional. Sem adaptador é o
 * caminho da liturgia; o programa registra o adaptador dele e chama o mesmo
 * `execute`, recebendo de volta o que aconteceu (`projected`/`skipped`/`failed`).
 */
export function useItemExecution(adapter?: ItemExecutionAdapter) {
  const { executeItem, executeAnnouncements } = useLiturgyExecution();

  function execute(
    item: LiturgyItem,
    request: ItemExecutionRequest = {}
  ): Promise<ItemExecutionResult> {
    return executeItem(item, { ...request, adapter });
  }

  return { execute, executeAnnouncements };
}

// Reexporta o helper puro para quem só precisa da ordem sem os efeitos do módulo.
export { executeWithAdapter };
