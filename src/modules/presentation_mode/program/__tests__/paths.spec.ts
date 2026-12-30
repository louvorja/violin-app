import type { LiturgyBlock } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { describe, expect, it } from "vitest";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import { isUrl, programFilePaths } from "../paths";
import { newItem } from "@/modules/liturgy/item";

describe("programFilePaths", () => {
  it("junta os arquivos dos itens (blocos e soltos) e dos momentos, sem URLs nem repetidos", () => {
    const program = {
      entries: [
        {
          kind: "block",
          id: "s",
          label: "Culto",
          items: [
            newItem(LiturgyItemTypeEnum.ARQUIVO, { id: "a", item: "A", dir: "/igreja/a.mp4" }),
            newItem(LiturgyItemTypeEnum.ARQUIVO, { id: "b", item: "B", dir: "https://youtu.be/x" }),
            newItem(LiturgyItemTypeEnum.MOMENTO, {
              id: "m",
              item: "M",
              children: [
                { id: "1", title: "1", kind: "image", path: "/igreja/a.mp4" },
                { id: "2", title: "2", kind: "image", path: "/igreja/b.png" },
                { id: "3", title: "anúncio", kind: "announcements" },
              ],
            }),
            newItem(LiturgyItemTypeEnum.MUSICA, { id: "c", item: "C", dir: "/nao/conta.mp3" }),
          ],
        } as LiturgyBlock,
        newItem(LiturgyItemTypeEnum.ARQUIVO, { id: "solto", item: "Solto", dir: "/igreja/c.mp4" }),
      ],
    } as unknown as Program;
    expect(programFilePaths(program)).toEqual(["/igreja/a.mp4", "/igreja/b.png", "/igreja/c.mp4"]);
  });

  it("isUrl separa endereço de caminho do disco", () => {
    expect(isUrl("https://www.youtube.com/watch?v=x")).toBe(true);
    expect(isUrl("louvorja://local/x")).toBe(true);
    expect(isUrl("/Users/x/a.mp4")).toBe(false);
    expect(isUrl("C:\\Igreja\\a.mp4")).toBe(false);
  });
});
