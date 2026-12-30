import type { LiturgyBlock, LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { describe, it, expect } from "vitest";

import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";
import {
  forecast,
  formatDuration,
  formatHHMM,
  parseHHMM,
  plannedStarts,
  blockStarts,
  totalMinutes,
} from "../time";

function item(id: string, plannedMinutes: number): LiturgyItem {
  return newItem(LiturgyItemTypeEnum.ANOTACAO, { id, item: id, duration: plannedMinutes });
}

function block(
  id: string,
  label: string,
  items: LiturgyItem[],
  extra: Partial<Omit<LiturgyBlock, "kind" | "id" | "label" | "items">> = {}
): LiturgyBlock {
  return { kind: "block", id, label, items, ...extra };
}

// 09:00 · abertura (3 + 5) · palavra (4 + 30) → término planejado 09:42
const program: Program = {
  id: "55555555-5555-4555-8555-555555555555",
  kind: "program",
  name: "Programa 2026-09-05",
  color: "#00004F",
  binding: null,
  date: "2026-09-05",
  plannedStart: "09:00",
  createdAt: "",
  updatedAt: "",
  entries: [
    block("s1", "Abertura", [item("a", 3), item("b", 5)]),
    block("s2", "Palavra", [item("c", 4), item("d", 30)]),
  ],
};

const at = (hhmm: string, seconds = 0) => parseHHMM(hhmm)! + seconds / 60;
const none = new Set<string>();

describe("relógio do programa", () => {
  it("formata horas e durações", () => {
    expect(parseHHMM("09:05")).toBe(545);
    expect(parseHHMM("25:00")).toBeNull();
    expect(formatHHMM(545.9)).toBe("09:05");
    expect(formatDuration(8)).toBe("8m");
    expect(formatDuration(72)).toBe("1h12m");
    expect(formatDuration(120)).toBe("2h");
  });

  it("encadeia o horário previsto de cada item e de cada bloco", () => {
    const starts = plannedStarts(program);
    expect(formatHHMM(starts.get("b")!)).toBe("09:03");
    expect(formatHHMM(starts.get("d")!)).toBe("09:12");
    expect(formatHHMM(blockStarts(program).get("s2")!)).toBe("09:08");
    expect(totalMinutes(program)).toBe(42);
  });

  it("item solto no array entra na ordem e no relógio", () => {
    const loose: Program = {
      ...program,
      entries: [
        block("s1", "Abertura", [item("a", 3)]),
        item("solto", 5),
        block("s2", "Palavra", [item("c", 4)]),
      ],
    };
    const starts = plannedStarts(loose);
    expect(formatHHMM(starts.get("solto")!)).toBe("09:03");
    expect(formatHHMM(starts.get("c")!)).toBe("09:08");
    expect(formatHHMM(blockStarts(loose).get("s2")!)).toBe("09:08");
  });

  it("antes de começar, o previsto é o planejado", () => {
    const f = forecast(program, {
      now: at("08:50"),
      liveItemId: null,
      liveStartedAt: null,
      doneIds: none,
    });
    expect(formatHHMM(f.plannedEnd)).toBe("09:42");
    expect(f.deltaMinutes).toBe(0);
    expect(f.status).toBe("on_time");
  });

  it("item ao vivo que começou tarde atrasa o término", () => {
    // "c" devia começar 09:08; entrou 09:12 → termina 09:46.
    const f = forecast(program, {
      now: at("09:12"),
      liveItemId: "c",
      liveStartedAt: at("09:12"),
      doneIds: none,
    });
    expect(f.deltaMinutes).toBeCloseTo(4);
    expect(f.status).toBe("late");
  });

  it("item que estourou a duração não devolve tempo", () => {
    // "c" (4m) no ar desde 09:08 e ainda rodando às 09:15: faltam 30m de "d".
    const f = forecast(program, {
      now: at("09:15"),
      liveItemId: "c",
      liveStartedAt: at("09:08"),
      doneIds: none,
    });
    expect(formatHHMM(f.forecastEnd)).toBe("09:45");
    expect(f.deltaMinutes).toBeCloseTo(3);
  });

  it("adiantado quando o programa anda antes do planejado", () => {
    const f = forecast(program, {
      now: at("09:05"),
      liveItemId: "c",
      liveStartedAt: at("09:05"),
      doneIds: none,
    });
    expect(f.deltaMinutes).toBeCloseTo(-3);
    expect(f.status).toBe("early");
  });

  it("menos de um minuto de diferença conta como no horário", () => {
    const f = forecast(program, {
      now: at("09:08", 40),
      liveItemId: "c",
      liveStartedAt: at("09:08", 40),
      doneIds: none,
    });
    expect(f.status).toBe("on_time");
  });

  it("programa vazio ou de outra data não compara com o relógio", () => {
    const empty = { ...program, entries: [] };
    expect(
      forecast(empty, { now: at("10:40"), liveItemId: null, liveStartedAt: null, doneIds: none })
        .status
    ).toBe("on_time");
    const other = forecast(program, {
      now: null,
      liveItemId: null,
      liveStartedAt: null,
      doneIds: none,
    });
    expect(other.deltaMinutes).toBe(0);
    expect(formatHHMM(other.forecastEnd)).toBe("09:42");
  });

  it("entre itens, conta só o que não foi concluído", () => {
    const f = forecast(program, {
      now: at("09:10"),
      liveItemId: null,
      liveStartedAt: null,
      doneIds: new Set(["a", "b"]),
    });
    expect(formatHHMM(f.forecastEnd)).toBe("09:44");
  });

  it("âncora manual do bloco segura o início e o previsto até ele", () => {
    const anchored: Program = {
      ...program,
      entries: [
        block("s1", "Abertura", [item("a", 3), item("b", 5)]),
        block("s2", "Palavra", [item("c", 4), item("d", 30)], {
          time: "09:30",
          time_mode: "manual",
        }),
      ] satisfies LiturgyEntry[],
    };
    // s1 termina 09:08; o bloco seguinte só começa 09:30 e termina 10:04.
    expect(formatHHMM(blockStarts(anchored).get("s2")!)).toBe("09:30");
    const starts = plannedStarts(anchored);
    expect(formatHHMM(starts.get("c")!)).toBe("09:30");
    expect(formatHHMM(starts.get("d")!)).toBe("09:34");

    const before = forecast(anchored, {
      now: at("08:50"),
      liveItemId: null,
      liveStartedAt: null,
      doneIds: none,
    });
    expect(formatHHMM(before.plannedEnd)).toBe("10:04");
    expect(before.deltaMinutes).toBe(0);
    expect(before.status).toBe("on_time");

    const live = forecast(anchored, {
      now: at("09:40"),
      liveItemId: "c",
      liveStartedAt: at("09:40"),
      doneIds: none,
    });
    expect(formatHHMM(live.forecastEnd)).toBe("10:14");
    expect(live.deltaMinutes).toBeCloseTo(10);
    expect(live.status).toBe("late");
  });

  it("âncora manual do item desloca o item e os seguintes", () => {
    const anchored: Program = {
      ...program,
      entries: [
        block("s1", "Abertura", [
          item("a", 3),
          { ...item("b", 5), time: "09:20", time_mode: "manual" },
        ]),
      ],
    };
    const starts = plannedStarts(anchored);
    expect(formatHHMM(starts.get("a")!)).toBe("09:00");
    expect(formatHHMM(starts.get("b")!)).toBe("09:20");
    const f = forecast(anchored, {
      now: null,
      liveItemId: null,
      liveStartedAt: null,
      doneIds: none,
    });
    expect(formatHHMM(f.plannedEnd)).toBe("09:25");
  });

  it("hora legada sem time_mode também vale como âncora manual", () => {
    const legacy: Program = {
      ...program,
      entries: [
        block("s1", "Abertura", [item("a", 3), item("b", 5)]),
        block("s2", "Palavra", [item("c", 4)], { time: "09:30" }),
      ],
    };
    expect(formatHHMM(blockStarts(legacy).get("s2")!)).toBe("09:30");
  });
});
