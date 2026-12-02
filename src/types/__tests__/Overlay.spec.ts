import { describe, expect, it } from "vitest";
import {
  OVERLAY_SLOT_VERSION,
  OVERLAY_STYLE_DEFAULTS,
  createOverlaySlot,
  isOverlayVisibleOn,
  normalizeOverlaySlot,
  type OverlaySlot,
} from "@/types/Overlay";

/**
 * "Duplicar" pede um id novo passando `id: undefined` junto com o resto do slot
 * copiado. O spread dos overrides vem por último na fábrica, então esse
 * `undefined` apagava o id gerado e a cópia chegava ao IndexedDB sem chave:
 * `put` falhava com "key path did not yield a value" e o botão não fazia nada
 * além de encher o console de erro.
 */
describe("createOverlaySlot", () => {
  it("gera um id quando nenhum é pedido", () => {
    expect(createOverlaySlot().id).toMatch(/[0-9a-f-]{36}/);
  });

  it("gera um id novo quando o override traz id undefined", () => {
    const original = createOverlaySlot({ name: "Logo" });
    const copy = createOverlaySlot({ ...original, id: undefined, name: "Logo (cópia)" });

    expect(copy.id).toBeTruthy();
    expect(copy.id).not.toBe(original.id);
    expect(copy.name).toBe("Logo (cópia)");
  });

  it("gera um id novo quando o override traz id vazio", () => {
    expect(createOverlaySlot({ id: "" }).id).toBeTruthy();
  });

  it("respeita um id explícito", () => {
    expect(createOverlaySlot({ id: "fixo" }).id).toBe("fixo");
  });
});

/**
 * As caixas "Mostrar no retorno" e "Mostrar no OBS" existiam no editor, mas
 * nenhuma tela as lia: toda sobreposição ia para projeção, retorno e OBS. Um
 * operador que quis o relógio só no retorno via ele ir junto para o telão a
 * cada louvor projetado.
 */
describe("visibilidade por tela", () => {
  it("slot novo vai para projeção e retorno, não para o OBS", () => {
    const slot = createOverlaySlot();
    expect(isOverlayVisibleOn(slot, "projection")).toBe(true);
    expect(isOverlayVisibleOn(slot, "return")).toBe(true);
    expect(isOverlayVisibleOn(slot, "obs")).toBe(false);
  });

  it("cada tela obedece só à sua caixa", () => {
    const soRetorno = createOverlaySlot({ show_on_projection: false, show_on_return: true });
    expect(isOverlayVisibleOn(soRetorno, "projection")).toBe(false);
    expect(isOverlayVisibleOn(soRetorno, "return")).toBe(true);

    const soProjecao = createOverlaySlot({ show_on_return: false });
    expect(isOverlayVisibleOn(soProjecao, "projection")).toBe(true);
    expect(isOverlayVisibleOn(soProjecao, "return")).toBe(false);

    const comObs = createOverlaySlot({ show_on_obs: true });
    expect(isOverlayVisibleOn(comObs, "obs")).toBe(true);
  });
});

describe("normalizeOverlaySlot: slots gravados por versões anteriores", () => {
  /** Slot como a versão 1 gravava: sem `version` e sem `show_on_projection`. */
  function slotV1(extra: Record<string, unknown> = {}): OverlaySlot {
    const slot = createOverlaySlot({ id: "antigo" }) as Partial<OverlaySlot>;
    delete slot.show_on_projection;
    delete slot.version;
    return { ...slot, ...extra } as OverlaySlot;
  }

  it("slot da versão 1 continua na projeção e no OBS, onde sempre apareceu", () => {
    const slot = normalizeOverlaySlot(slotV1({ show_on_obs: false }));
    expect(slot.show_on_projection).toBe(true);
    expect(slot.show_on_obs).toBe(true);
    expect(slot.version).toBe(OVERLAY_SLOT_VERSION);
  });

  it("slot da versão 1 mantém o retorno como está salvo", () => {
    expect(normalizeOverlaySlot(slotV1({ show_on_return: false })).show_on_return).toBe(false);
    expect(normalizeOverlaySlot(slotV1()).show_on_return).toBe(true);
  });

  it("a migração não se repete: OBS desmarcado depois dela fica desmarcado", () => {
    const migrado = normalizeOverlaySlot(slotV1());
    expect(normalizeOverlaySlot(migrado)).toEqual(migrado);

    const desmarcado = normalizeOverlaySlot({ ...migrado, show_on_obs: false });
    expect(desmarcado.show_on_obs).toBe(false);
    expect(isOverlayVisibleOn(desmarcado, "obs")).toBe(false);
  });

  it("slot novo nasce na versão atual e com o OBS desmarcado", () => {
    const slot = normalizeOverlaySlot(createOverlaySlot());
    expect(slot.version).toBe(OVERLAY_SLOT_VERSION);
    expect(slot.show_on_obs).toBe(false);
  });

  it("slot da versão atual respeita a projeção desligada", () => {
    expect(
      normalizeOverlaySlot(createOverlaySlot({ show_on_projection: false })).show_on_projection
    ).toBe(false);
  });

  it("completa campos ausentes com o padrão de um slot novo", () => {
    const raw = createOverlaySlot({ style: { color: "#FF0000" } as never }) as Partial<OverlaySlot>;
    delete raw.show_on_projection;
    delete raw.show_on_return;
    delete raw.show_on_obs;
    const slot = normalizeOverlaySlot(raw as OverlaySlot);
    expect(slot.show_on_projection).toBe(true);
    expect(slot.show_on_return).toBe(true);
    expect(slot.show_on_obs).toBe(false);
    expect(slot.style.color).toBe("#FF0000");
    expect(slot.style.font).toBe(OVERLAY_STYLE_DEFAULTS.font);
  });
});
