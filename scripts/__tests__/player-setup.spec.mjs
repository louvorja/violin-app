// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assetName, parseArgs, runtimeLibName, validateNativeBinary } from "../player-setup.mjs";

describe("player-setup", () => {
  it("nomeia o artefato por plataforma e arquitetura", () => {
    expect(assetName("win32", "x64")).toBe("player-addon-win32-x64.node");
    expect(assetName("darwin", "arm64")).toBe("player-addon-darwin-arm64.node");
    expect(assetName("linux", "x64")).toBe("player-addon-linux-x64.node");
  });

  it("conhece o runtime do libmpv por plataforma", () => {
    expect(runtimeLibName("win32")).toBe("libmpv-2.dll");
    expect(runtimeLibName("darwin")).toBe("libmpv.2.dylib");
    expect(runtimeLibName("linux")).toBe("libmpv.so.2");
    expect(runtimeLibName("freebsd")).toBeNull();
  });

  it("aceita PE, ELF e Mach-O e recusa conteúdo de erro", () => {
    const pe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0, 0, 0, 0]);
    const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
    const machoLe = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]);
    const machoBe = Buffer.from([0xfe, 0xed, 0xfa, 0xcf, 0, 0, 0, 0]);
    const html = Buffer.from("<!DOCTYPE html><html>404</html>");

    expect(validateNativeBinary(pe, "win32")).toBe(true);
    expect(validateNativeBinary(pe, "linux")).toBe(false);
    expect(validateNativeBinary(elf, "linux")).toBe(true);
    expect(validateNativeBinary(elf, "win32")).toBe(false);
    expect(validateNativeBinary(machoLe, "darwin")).toBe(true);
    expect(validateNativeBinary(machoBe, "darwin")).toBe(true);
    expect(validateNativeBinary(html, "win32")).toBe(false);
    expect(validateNativeBinary(Buffer.alloc(0), "linux")).toBe(false);
  });

  it("interpreta as opções da linha de comando", () => {
    expect(parseArgs(["--check"])).toMatchObject({ check: true });
    expect(parseArgs(["--addon", "a.node", "--build"])).toMatchObject({
      addon: "a.node",
      build: true,
    });
    expect(parseArgs(["--libmpv", "libmpv-2.dll"])).toMatchObject({
      libmpv: "libmpv-2.dll",
    });
    expect(() => parseArgs(["--nope"])).toThrow(/opção desconhecida/);
    expect(() => parseArgs(["--addon"])).toThrow(/precisa de um arquivo ou URL/);
  });
});
