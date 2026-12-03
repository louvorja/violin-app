import { beforeEach, describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock("@/helpers/IndexedDB", () => ({
  default: {
    get: vi.fn(async (_table: string, id: string) => rows.get(id)),
    put: vi.fn(async (_table: string, row: Record<string, unknown>) => {
      rows.set(String(row.id), row);
    }),
  },
}));
vi.mock("@/composables/useBackgroundSound", () => ({ useBackgroundSound: () => ({}) }));

import $idb from "@/helpers/IndexedDB";
import { LITURGICAL_AUDIOS } from "@/config/LiturgicalAudios";
import { refreshLiturgicalAudioPaths } from "../LiturgicalAudios";

const closing = LITURGICAL_AUDIOS.find((a) => a.id === "liturgical-closing")!;

describe("endereço dos áudios litúrgicos no boot", () => {
  beforeEach(() => {
    rows.clear();
    vi.mocked($idb.put).mockClear();
  });

  it("troca o endereço antigo do arquivo e mantém o que o usuário mudou", async () => {
    rows.set(closing.id, {
      id: closing.id,
      name: "Encerramento renomeado",
      categoryId: "minha",
      path: "louvorja://app/assets/closing-versaoAntiga.mp3",
      bundled: true,
    });

    await refreshLiturgicalAudioPaths();

    expect(rows.get(closing.id)).toEqual({
      id: closing.id,
      name: "Encerramento renomeado",
      categoryId: "minha",
      path: closing.url,
      bundled: true,
    });
  });

  it("não recria o que o usuário apagou nem regrava o que já está em dia", async () => {
    rows.set(closing.id, { id: closing.id, path: closing.url, bundled: true });

    await refreshLiturgicalAudioPaths();

    expect([...rows.keys()]).toEqual([closing.id]);
    expect($idb.put).not.toHaveBeenCalled();
  });
});
