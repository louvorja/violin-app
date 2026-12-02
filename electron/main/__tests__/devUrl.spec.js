// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { DEFAULT_DEV_URL, resolveDevUrl } = require("../devUrl.js");

/**
 * O `electron:dev` sobe o Vite em outra porta quando a 5002 está ocupada e
 * avisa o Electron por LJ_DEV_URL. A variável só escolhe a porta do localhost.
 */
describe("devUrl", () => {
  it("sem variável, vale a 5002 de sempre", () => {
    expect(resolveDevUrl(undefined)).toBe("http://localhost:5002");
    expect(DEFAULT_DEV_URL).toBe("http://localhost:5002");
  });

  it("aceita a porta que o electron:dev escolheu", () => {
    expect(resolveDevUrl("http://localhost:5003")).toBe("http://localhost:5003");
    expect(resolveDevUrl(" http://localhost:5010/ ")).toBe("http://localhost:5010");
  });

  it("não deixa a variável apontar o app para outro servidor", () => {
    for (const value of [
      "http://evil.test:5003",
      "https://localhost:5003",
      "http://localhost.evil.test:5003",
      "http://localhost:5003/src",
      "http://localhost:80",
      "http://localhost:70000",
      "http://127.0.0.1:5003",
      "",
    ]) {
      expect(resolveDevUrl(value), value).toBe(DEFAULT_DEV_URL);
    }
  });
});
