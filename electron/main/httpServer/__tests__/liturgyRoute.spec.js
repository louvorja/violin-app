// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { setupRoutes } = require("../routes.js");
const docStore = require("../../docStore.js");

const handlers = new Map();
let userData = {};

function response() {
  return {
    code: 200,
    body: undefined,
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function call(route, query = {}) {
  const res = response();
  handlers.get(route)({ query, headers: {} }, res);
  return res;
}

beforeAll(() => {
  setupRoutes(
    {
      get(route, handler) {
        handlers.set(route, handler);
      },
      post() {},
    },
    {
      getMainWindow: () => null,
      getUserData: () => userData,
      jsonCache: null,
      getDatabaseUrl: () => "",
      getApiToken: () => "",
      rendererRequests: null,
    }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  userData = {};
});

describe("GET /api/liturgy — dias unificados", () => {
  it("lê o DayDoc da coleção liturgy.library", () => {
    userData = {
      modules: {
        liturgy: {
          active_day: 0,
          days: { 6: [{ id: "antigo", tipo: "anotacao", item: "Antigo" }] },
        },
      },
    };
    vi.spyOn(docStore, "read").mockImplementation((collection) =>
      collection === "liturgy.library"
        ? [{ id: "day:6", kind: "day", weekday: 6, entries: [{ id: "novo", item: "Novo" }] }]
        : []
    );

    const res = call("/api/liturgy", { day: "6" });

    expect(res.body).toEqual({
      status: "ok",
      day: 6,
      items: [{ id: "novo", item: "Novo" }],
    });
  });

  it("cai para o UserData antigo quando o DayDoc ainda não existe", () => {
    userData = {
      modules: {
        liturgy: { active_day: 6, days: { 6: [{ id: "legado", item: "Legado" }] } },
      },
    };
    vi.spyOn(docStore, "read").mockReturnValue([]);

    const res = call("/api/liturgy", { day: "6" });

    expect(res.body.items).toEqual([{ id: "legado", item: "Legado" }]);
  });

  it("sem itens no dia pedido, usa o dia ativo também da coleção unificada", () => {
    userData = {
      modules: {
        liturgy: { active_day: 6, days: {} },
      },
    };
    vi.spyOn(docStore, "read").mockReturnValue([
      { id: "day:0", kind: "day", weekday: 0, entries: [] },
      { id: "day:6", kind: "day", weekday: 6, entries: [{ id: "sabado", item: "Sábado" }] },
    ]);

    const res = call("/api/liturgy", { day: "0" });

    expect(res.body).toMatchObject({
      day: 6,
      is_active_day: true,
      items: [{ id: "sabado", item: "Sábado" }],
    });
  });
});
