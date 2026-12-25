// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { setupRoutes } = require("../routes.js");
const { RendererRequestRegistry } = require("../rendererRequestRegistry.js");

const handlers = { get: new Map() };
let nextResponse = { status: "ok", mime: "", data: null };
let receivedPayloads = [];
let listener = null;

function response() {
  return {
    code: 200,
    body: undefined,
    headers: {},
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    status(code) {
      this.code = code;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    json(body) {
      this.body = body;
      this.headersSent = true;
      this.writableEnded = true;
      return this;
    },
    send(body) {
      this.body = body;
      this.headersSent = true;
      this.writableEnded = true;
      return this;
    },
    on() {},
    once() {},
    off() {},
  };
}

async function callImage(query) {
  const res = response();
  await handlers.get.get("/api/overlay/image")({ query, headers: {} }, res);
  return res;
}

beforeEach(() => {
  handlers.get.clear();
  receivedPayloads = [];
  nextResponse = { status: "ok", mime: "", data: null };
  listener = null;

  const sender = {
    isDestroyed: () => false,
    send: (channel, payload) => {
      if (channel !== "http:overlay-image") return;
      receivedPayloads.push(payload);
      if (!payload?.requestId || !listener) return;
      listener({ sender }, { requestId: payload.requestId, payload: nextResponse });
    },
  };
  const mainWindow = { isDestroyed: () => false, webContents: sender };
  const ipc = { on: vi.fn(), off: vi.fn() };
  const registry = new RendererRequestRegistry({ getMainWindow: () => mainWindow });
  registry.attach(ipc);
  listener = ipc.on.mock.calls[0][1];

  setupRoutes(
    {
      get(route, handler) {
        handlers.get.set(route, handler);
      },
      post() {},
    },
    {
      getMainWindow: () => mainWindow,
      getUserData: () => ({}),
      jsonCache: null,
      getDatabaseUrl: () => "",
      getApiToken: () => "",
      rendererRequests: registry,
    }
  );
});

describe("GET /api/overlay/image", () => {
  it("rejeita id ausente ou acima do limite", async () => {
    expect((await callImage({})).code).toBe(400);
    expect((await callImage({ id: "   " })).code).toBe(400);
    expect((await callImage({ id: "a".repeat(257) })).code).toBe(400);
    expect(receivedPayloads).toHaveLength(0);
  });

  it("retorna 404 quando a imagem não existe no acervo de sobreposições", async () => {
    nextResponse = { status: "ok", mime: "", data: null };
    const res = await callImage({ id: "missing-id" });
    expect(res.code).toBe(404);
    expect(receivedPayloads[0]?.id).toBe("missing-id");
  });

  it("entrega os bytes da imagem com Content-Type e cabeçalhos de proteção", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    nextResponse = { status: "ok", mime: "image/png", data: bytes };
    const res = await callImage({ id: "logo-1" });
    expect(res.code).toBe(200);
    expect(Buffer.compare(res.body, Buffer.from(bytes))).toBe(0);
    expect(res.headers["Content-Type"]).toBe("image/png");
    expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(res.headers["Content-Security-Policy"]).toContain("sandbox");
  });

  it("rejeita MIME não-imagem vindo do renderer com 502", async () => {
    nextResponse = { status: "ok", mime: "text/html", data: new Uint8Array([60, 62]) };
    const res = await callImage({ id: "bad-mime" });
    expect(res.code).toBe(502);
  });
});
