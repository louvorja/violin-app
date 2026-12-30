import type { LiturgyItem } from "@/types/Liturgy";

import { POWERPOINT_ENABLED } from "../../composables/usePowerPoint";
import { describe, expect, it } from "vitest";

import { acceptsInMoment, stepChild, withFiles } from "../moment";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

let n = 0;
const id = () => `c${++n}`;
const moment = (): LiturgyItem =>
  newItem(LiturgyItemTypeEnum.MOMENTO, { id: "m", item: "Anúncios", duration: 5, children: [] });

describe("momento", () => {
  it("aceita foto, vídeo e PDF/apresentação; recusa áudio e o que não é mídia", () => {
    expect(["a.jpg", "b.mp4", "c.pdf"].every(acceptsInMoment)).toBe(true);
    // PowerPoint ligado: entra e vira PDF fiel na hora de ir ao ar.
    expect(acceptsInMoment("d.pptx")).toBe(POWERPOINT_ENABLED);
    expect(["e.mp3", "f.txt"].some(acceptsInMoment)).toBe(false);
  });

  it("acrescenta arquivos sem repetir e com o nome como título", () => {
    const item = moment();
    item.children = withFiles(
      item,
      ["/Igreja/Anúncios/Batismo.jpg", "/Igreja/Anúncios/Retiro.mp4", "/x/musica.mp3"],
      id
    );
    item.children = withFiles(
      item,
      ["/Igreja/Anúncios/Batismo.jpg", "/Igreja/Anúncios/Ceia.png"],
      id
    );
    expect(item.children.map((c) => [c.title, c.kind])).toEqual([
      ["Batismo", "image"],
      ["Retiro", "video"],
      ["Ceia", "image"],
    ]);
  });

  it("anda entre os filhos, sem passar das pontas", () => {
    const item = moment();
    item.children = withFiles(item, ["/a/1.jpg", "/a/2.jpg", "/a/3.jpg"], id);
    const [a, b, c] = item.children;
    expect(stepChild(item, a.id, "next")?.id).toBe(b.id);
    expect(stepChild(item, c.id, "next")).toBeNull();
    expect(stepChild(item, b.id, "prev")?.id).toBe(a.id);
    expect(stepChild(item, a.id, "last")?.id).toBe(c.id);
    expect(stepChild(item, "x", "next")).toBeNull();
  });
});
