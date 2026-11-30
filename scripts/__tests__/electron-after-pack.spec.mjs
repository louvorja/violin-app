// @vitest-environment node
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const asar = require("@electron/asar");
const afterPack = require("../electron-after-pack.cjs");

const PROJECT_DIR = path.resolve(__dirname, "..", "..");
const { required, optional } = afterPack.readManifest(PROJECT_DIR);

/** @type {string[]} */
let tempDirs = [];

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lj-after-pack-"));
  tempDirs.push(dir);
  return dir;
}

/**
 * Cria um `app.asar` falso com os manifests informados.
 *
 * @param {string[]} dependencyNames
 * @param {{ withAddonBinary?: boolean }} [options]
 */
async function fakeApp(dependencyNames, options = {}) {
  const appOutDir = tempDir();
  const sourceDir = path.join(tempDir(), "app");
  const resourcesDir = path.join(appOutDir, "resources");

  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(
    path.join(sourceDir, "package.json"),
    JSON.stringify({ name: "fake-app", main: "electron/main.cjs" })
  );
  for (const name of dependencyNames) {
    const dir = path.join(sourceDir, "node_modules", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name, version: "1.0.0" })
    );
  }

  fs.mkdirSync(resourcesDir, { recursive: true });
  await asar.createPackage(sourceDir, path.join(resourcesDir, "app.asar"));

  if (options.withAddonBinary !== false) {
    const binary = path.join(
      resourcesDir,
      "app.asar.unpacked",
      "node_modules",
      "electron-libmpv",
      "build",
      "Release",
      "electron-libmpv.node"
    );
    fs.mkdirSync(path.dirname(binary), { recursive: true });
    fs.writeFileSync(binary, "");
  }

  return {
    appOutDir,
    electronPlatformName: "win32",
    packager: { appInfo: { productFilename: "LouvorJA Violin" } },
  };
}

afterEach(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
  tempDirs = [];
  vi.restoreAllMocks();
});

describe("electron-after-pack", () => {
  it("aponta o asar e o diretório solto por plataforma", () => {
    const context = {
      appOutDir: "/out/win-unpacked",
      electronPlatformName: "win32",
      packager: { appInfo: { productFilename: "LouvorJA Violin" } },
    };
    expect(afterPack.resolveAppPaths(context)).toMatchObject({
      resourcesDir: path.join("/out/win-unpacked", "resources"),
      asarPath: path.join("/out/win-unpacked", "resources", "app.asar"),
      plainAppDir: path.join("/out/win-unpacked", "resources", "app"),
    });

    expect(
      afterPack.resolveAppPaths({
        appOutDir: "/out/mac-arm64",
        electronPlatformName: "darwin",
        packager: { appInfo: { productFilename: "LouvorJA Violin" } },
      }).asarPath
    ).toBe(
      path.join(
        "/out/mac-arm64",
        "LouvorJA Violin.app",
        "Contents",
        "Resources",
        "app.asar"
      )
    );
  });

  it("normaliza as entradas do asar (barras, prefixo e pacotes com escopo)", () => {
    const entries = afterPack.normalizeEntries([
      "/package.json",
      "\\node_modules\\fs-extra\\package.json",
      "/node_modules/@noble/hashes/package.json",
    ]);

    expect(entries.has("package.json")).toBe(true);
    expect(entries.has("node_modules/fs-extra/package.json")).toBe(true);
    expect(
      afterPack.missingFromEntries(entries, ["@noble/hashes", "fs-extra"])
    ).toEqual([]);
  });

  it("passa quando todas as dependências de produção estão no asar", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const context = await fakeApp([...required, ...optional]);

    await expect(afterPack(context)).resolves.toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it("falha quando falta uma dependência de produção", async () => {
    const context = await fakeApp(
      required.filter((name) => name !== "fs-extra")
    );

    await expect(afterPack(context)).rejects.toThrow(/fs-extra/);
    await expect(afterPack(context)).rejects.toThrow(/npm ci/);
  });

  it("só avisa quando falta a dependência opcional do player", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const context = await fakeApp(required, { withAddonBinary: false });

    await expect(afterPack(context)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("opcional"));
  });

  it("avisa quando o binário do player não foi empacotado", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const context = await fakeApp([...required, ...optional], {
      withAddonBinary: false,
    });

    await expect(afterPack(context)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("binário do player")
    );
  });

  it("confere o diretório solto quando o asar está desligado", async () => {
    const appOutDir = tempDir();
    const plainAppDir = path.join(appOutDir, "resources", "app");
    fs.mkdirSync(plainAppDir, { recursive: true });
    fs.writeFileSync(path.join(plainAppDir, "package.json"), "{}");
    for (const name of [...required, ...optional]) {
      const dir = path.join(plainAppDir, "node_modules", name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "package.json"), "{}");
    }

    vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(
      afterPack({
        appOutDir,
        electronPlatformName: "linux",
        packager: { appInfo: { productFilename: "LouvorJA Violin" } },
      })
    ).resolves.toBeUndefined();
  });

  it("falha quando nem o asar nem o diretório solto existem", async () => {
    const context = {
      appOutDir: tempDir(),
      electronPlatformName: "win32",
      packager: { appInfo: { productFilename: "LouvorJA Violin" } },
    };

    await expect(afterPack(context)).rejects.toThrow(/app\.asar/);
  });
});

describe("configuração de empacotamento", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(PROJECT_DIR, "package.json"), "utf8")
  );
  const builderConfig = fs.readFileSync(
    path.join(PROJECT_DIR, "electron-builder.yml"),
    "utf8"
  );

  it("desliga o rebuild nativo no Windows e no Linux", () => {
    for (const script of [
      "electron:build:win",
      "electron:build:win:arm64",
      "electron:build:linux",
    ]) {
      expect(manifest.scripts[script]).toContain("--config.npmRebuild=false");
    }
  });

  it("não usa beforeBuild (false desliga a cópia do node_modules)", () => {
    expect(builderConfig).not.toMatch(/^beforeBuild:/m);
    expect(builderConfig).toContain(
      "afterPack: scripts/electron-after-pack.cjs"
    );
  });
});
