import type { LiturgyItem } from "@/types/Liturgy";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";


const { prepararExecucao, ativarOverlayVinculado } = vi.hoisted(() => ({
  prepararExecucao: vi.fn(async () => {}),
  ativarOverlayVinculado: vi.fn(async () => {}),
}));

vi.mock("../linkedOverlay", () => ({ prepararExecucao, ativarOverlayVinculado }));

import {
  executeWithAdapter,
  type ItemExecutionAdapter,
  type ItemExecutionResult,
} from "../itemExecution";

function item(patch: Partial<LiturgyItem> = {}): LiturgyItem {
  return {
    id: "item-1",
    tipo: LiturgyItemTypeEnum.MUSICA,
    subtipo: "sung",
    item: "Hino",
    subitem: "",
    cor: "#4F0000",
    duration: 3,
    musica: 7,
    id_music: 7,
    dir: "",
    dir_info: "E",
    url: "",
    escolha: false,
    has_instrumental_music: false,
    ...patch,
  };
}

describe("ordem única de execução (executeWithAdapter)", () => {
  beforeEach(() => {
    prepararExecucao.mockClear();
    ativarOverlayVinculado.mockClear();
  });

  it("sem adaptador: prepara overlay, despacha e ativa o vínculo quando projetou", async () => {
    const order: string[] = [];
    prepararExecucao.mockImplementationOnce(async () => {
      order.push("prepare");
    });
    ativarOverlayVinculado.mockImplementationOnce(async () => {
      order.push("activate");
    });
    const dispatch = vi.fn(async (): Promise<ItemExecutionResult> => {
      order.push("dispatch");
      return "projected";
    });

    const result = await executeWithAdapter(item(), {}, { dispatch });

    expect(result).toBe("projected");
    expect(prepararExecucao).toHaveBeenCalledWith(
      expect.objectContaining({ id: "item-1" }),
      "sung"
    );
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: "item-1" }), {});
    expect(order).toEqual(["prepare", "dispatch", "activate"]);
  });

  it("passa o formato escolhido na execução para preparar e despachar", async () => {
    const dispatch = vi.fn(async (): Promise<ItemExecutionResult> => "projected");
    const source = item({ subtipo: "" });

    await executeWithAdapter(source, { musicMode: "pb" }, { dispatch });

    expect(prepararExecucao).toHaveBeenCalledWith(expect.objectContaining({ id: "item-1" }), "pb");
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: "item-1" }), {
      musicMode: "pb",
    });
  });

  it("adaptador pode reescrever o item e o overlay ativa no item reescrito", async () => {
    const dispatch = vi.fn(async (): Promise<ItemExecutionResult> => "projected");
    const rewritten = item({ dir: "/cache/slides.pdf", tipo: LiturgyItemTypeEnum.ARQUIVO });
    const adapter: ItemExecutionAdapter = {
      resolve: () => rewritten,
    };

    const result = await executeWithAdapter(item(), {}, { dispatch }, adapter);

    expect(result).toBe("projected");
    expect(dispatch).toHaveBeenCalledWith(rewritten, {});
    expect(ativarOverlayVinculado).toHaveBeenCalledWith(rewritten);
  });

  it("adaptador pode tratar sozinho, projetar e ativar o overlay do item original", async () => {
    const dispatch = vi.fn();
    const adapter: ItemExecutionAdapter = { resolve: () => ({ handled: "projected" }) };

    const result = await executeWithAdapter(item(), {}, { dispatch }, adapter);

    expect(result).toBe("projected");
    expect(dispatch).not.toHaveBeenCalled();
    expect(ativarOverlayVinculado).toHaveBeenCalledWith(expect.objectContaining({ id: "item-1" }));
  });

  it("adaptador pode tratar sem ativar overlay ou abortar", async () => {
    const dispatch = vi.fn();
    const skipped = await executeWithAdapter(
      item(),
      {},
      { dispatch },
      { resolve: () => ({ handled: "skipped" }) }
    );
    const aborted = await executeWithAdapter(item(), {}, { dispatch }, { resolve: () => null });

    expect(skipped).toBe("skipped");
    expect(aborted).toBe("skipped");
    expect(dispatch).not.toHaveBeenCalled();
    expect(ativarOverlayVinculado).not.toHaveBeenCalled();
  });

  it("erro do adaptador ou do despacho vira failed e é reportado", async () => {
    const onError = vi.fn();
    const dispatch = vi.fn();
    const adapterError = new Error("adaptador falhou");
    const result = await executeWithAdapter(
      item(),
      {},
      { dispatch, onError },
      {
        resolve: () => {
          throw adapterError;
        },
      }
    );
    expect(result).toBe("failed");
    expect(onError).toHaveBeenCalledWith(adapterError, expect.objectContaining({ id: "item-1" }));

    const dispatchError = new Error("despacho falhou");
    const result2 = await executeWithAdapter(
      item(),
      {},
      {
        dispatch: async () => {
          throw dispatchError;
        },
        onError,
      }
    );
    expect(result2).toBe("failed");
    expect(onError).toHaveBeenLastCalledWith(
      dispatchError,
      expect.objectContaining({ id: "item-1" })
    );
  });

  it("despacho sem projeção não ativa overlay", async () => {
    const dispatch = vi.fn(async (): Promise<ItemExecutionResult> => "skipped");

    const result = await executeWithAdapter(item(), {}, { dispatch });

    expect(result).toBe("skipped");
    expect(ativarOverlayVinculado).not.toHaveBeenCalled();
  });
});
