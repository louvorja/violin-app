// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const beforeBuild = require("../electron-before-build.cjs");

describe("electron-before-build", () => {
  it("recompila no macOS (as duas fatias do app universal)", () => {
    expect(beforeBuild({ platform: { nodeName: "darwin" } })).toBe(true);
  });

  it("não recompila no Windows nem no Linux", () => {
    expect(beforeBuild({ platform: { nodeName: "win32" } })).toBe(false);
    expect(beforeBuild({ platform: { nodeName: "linux" } })).toBe(false);
  });
});
