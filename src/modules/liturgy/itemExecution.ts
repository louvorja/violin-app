import type { LiturgyItem } from "@/types/Liturgy";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import { ativarOverlayVinculado, prepararExecucao } from "./linkedOverlay";

/**
 * Ordem única de execução de um item do culto, compartilhada pela liturgia e
 * pelo programa do Modo apresentação:
 *
 * 1. recolhe o overlay vinculado do item anterior se este assume o telão;
 * 2. pergunta ao adaptador (pode reescrever o item, tratar sozinho ou abortar);
 * 3. despacha pelo tipo no motor da liturgia;
 * 4. se projetou, ativa o overlay vinculado deste item.
 *
 * A liturgia usa sem adaptador; o programa passa um adaptador para o que só
 * ele sabe fazer (música minimizada no palco, Canva com link renovado, nuvem e
 * PowerPoint como PDF) sem perder o `liturgyItem` original — e, com ele, o
 * overlay vinculado.
 */

export type ItemExecutionResult = "projected" | "skipped" | "failed";

export interface ItemExecutionRequest {
  /** Formato efetivo da música escolhido nesta execução (topo do módulo ou na hora). */
  musicMode?: string;
  /** Slide inicial, para anúncios. */
  startAt?: number;
}

export type ItemExecutionDecision =
  | LiturgyItem
  /** O adaptador já tratou o item; o despacho padrão não roda. */
  | { handled: ItemExecutionResult }
  /** Aborta sem projetar (ex.: download recusado). */
  | null;

export interface ItemExecutionAdapter {
  resolve?(
    item: LiturgyItem,
    request: ItemExecutionRequest
  ): ItemExecutionDecision | Promise<ItemExecutionDecision>;
}

export interface ItemExecutionDeps {
  dispatch: (item: LiturgyItem, request: ItemExecutionRequest) => Promise<ItemExecutionResult>;
  onError?: (error: unknown, item: LiturgyItem) => void;
}

function isHandled(
  decision: Exclude<ItemExecutionDecision, null>
): decision is { handled: ItemExecutionResult } {
  return typeof decision === "object" && decision !== null && "handled" in decision;
}

export async function executeWithAdapter(
  item: LiturgyItem,
  request: ItemExecutionRequest = {},
  deps: ItemExecutionDeps,
  adapter?: ItemExecutionAdapter
): Promise<ItemExecutionResult> {
  let current = item;
  try {
    const musicMode =
      item.tipo === LiturgyItemTypeEnum.MUSICA ? (request.musicMode ?? item.subtipo) : undefined;
    await prepararExecucao(item, musicMode);

    const decision = adapter?.resolve ? await adapter.resolve(item, request) : item;
    if (decision === null) return "skipped";
    if (isHandled(decision)) {
      if (decision.handled === "projected") await ativarOverlayVinculado(item);
      return decision.handled;
    }

    current = decision;
    const result = await deps.dispatch(current, request);
    if (result === "projected") await ativarOverlayVinculado(current);
    return result;
  } catch (error) {
    deps.onError?.(error, current);
    return "failed";
  }
}
