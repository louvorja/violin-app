#!/usr/bin/env node
"use strict";

/**
 * player-setup — deixa o addon nativo do player (`electron-libmpv`) pronto
 * para uso, baixando um binário pré-compilado ou compilando localmente.
 *
 * Por que existe: compilar o addon no Windows exige o Visual Studio com o
 * workload de C++ (MSVC), que é uma instalação grande e opcional. O binário é
 * Node-API e independente da versão do Node/Electron, então um `.node` gerado
 * na CI serve para qualquer máquina da mesma plataforma/arquitetura.
 *
 * Ordem padrão:
 *   1. `--addon`/`LJ_PLAYER_ADDON_URL` explícito? instala (valida antes);
 *   2. o `.node` já existe e é válido? encerra;
 *   3. baixa o asset `player-addon-<plataforma>-<arch>.node` da última release;
 *   4. compila com `npm rebuild electron-libmpv` (toolchain local);
 *   5. sem binário nem toolchain, explica o que falta e sai com erro.
 *
 * Uso:
 *   npm run player:setup -- --check
 *   npm run player:setup -- --addon .\player-addon-win32-x64.node
 *   npm run player:setup -- --libmpv C:\caminho\libmpv-2.dll
 *   npm run player:setup -- --build
 *
 * @category script — Node puro; não importa código do renderer/electron.
 */

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE_DIR = path.join(ROOT, "node_modules", "electron-libmpv");
const PACKAGE_ENTRY = path.join(PACKAGE_DIR, "index.js");
const ADDON_PATH = path.join(PACKAGE_DIR, "build", "Release", "electron-libmpv.node");
const LIBMPV_DIR = path.join(ROOT, "native", "libmpv");
const ADDON_VERSION = "1.2.1";
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 90_000;

/** Nome do runtime do libmpv por plataforma. */
const RUNTIME_LIB = Object.freeze({
  win32: "libmpv-2.dll",
  darwin: "libmpv.2.dylib",
  linux: "libmpv.so.2",
});

/** Magic numbers aceitos como "binário nativo" (PE/Mach-O/ELF). */
const MACHO_MAGICS = new Set([
  0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca, 0xcafebabf,
]);

/** @param {string} [platform] @param {string} [arch] */
export function assetName(platform = process.platform, arch = process.arch) {
  return `player-addon-${platform}-${arch}.node`;
}

/** @param {string} [platform] */
export function runtimeLibName(platform = process.platform) {
  return RUNTIME_LIB[platform] ?? null;
}

/** Caminhos onde o app procura o libmpv (espelha o engine). */
function libmpvSearchPaths() {
  const name = runtimeLibName();
  if (!name) return [];
  const candidates = [process.env.LJ_LIBMPV_PATH, path.join(LIBMPV_DIR, name)];
  if (process.platform === "darwin") {
    candidates.push(
      `/opt/homebrew/opt/mpv/lib/${name}`,
      `/opt/homebrew/lib/${name}`,
      `/usr/local/opt/mpv/lib/${name}`,
      `/usr/local/lib/${name}`
    );
  } else if (process.platform === "win32") {
    candidates.push(
      path.join(path.dirname(process.execPath), name),
      // Em desenvolvimento o processo principal roda dentro do Electron.
      path.join(ROOT, "node_modules", "electron", "dist", name)
    );
  } else {
    candidates.push(
      `/usr/lib/x86_64-linux-gnu/${name}`,
      `/usr/lib/aarch64-linux-gnu/${name}`,
      `/usr/lib64/${name}`,
      `/usr/lib/${name}`,
      `/usr/local/lib/${name}`
    );
  }
  return candidates.filter(Boolean);
}

/**
 * O arquivo tem a assinatura de um binário nativo da plataforma?
 * Evita gravar um HTML de erro 404 no lugar do `.node`.
 * @param {Buffer} bytes
 * @param {string} [platform]
 */
export function validateNativeBinary(bytes, platform = process.platform) {
  if (!bytes || bytes.length < 8) return false;
  const [a, b, c, d] = bytes;
  if (platform === "win32") return a === 0x4d && b === 0x5a; // MZ
  if (platform === "linux") return a === 0x7f && b === 0x45 && c === 0x4c && d === 0x46; // ELF
  if (platform === "darwin") {
    const be = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
    const le = ((d << 24) | (c << 16) | (b << 8) | a) >>> 0;
    return MACHO_MAGICS.has(be) || MACHO_MAGICS.has(le);
  }
  return true;
}

/** @param {string} text */
function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

/** @param {string} value */
function isUrl(value) {
  return /^https?:\/\//i.test(value);
}

/** @param {number} bytes */
function human(bytes) {
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/**
 * Baixa um arquivo, com limite de tamanho e timeout.
 * @param {string} url
 */
async function download(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`URL inválida: ${url}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`protocolo não suportado: ${parsed.protocol}`);
  }
  // HTTP só para um servidor local (teste); qualquer download remoto é HTTPS.
  if (
    parsed.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsed.hostname)
  ) {
    throw new Error(`use HTTPS para baixar de ${parsed.hostname}`);
  }
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} em ${url}`);
    error.status = response.status;
    throw error;
  }
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_DOWNLOAD_BYTES) {
    throw new Error(`download grande demais (${human(declared)})`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_DOWNLOAD_BYTES) {
    throw new Error(`download grande demais (${human(bytes.length)})`);
  }
  return bytes;
}

/**
 * Hash publicado ao lado do binário (`<url>.sha256`), quando existir.
 * @param {string} source arquivo local ou URL
 */
async function expectedSha256(source) {
  try {
    let text;
    if (isUrl(source)) {
      const response = await fetch(`${source}.sha256`, {
        redirect: "follow",
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      text = await response.text();
    } else {
      const sidecar = `${source}.sha256`;
      if (!fs.existsSync(sidecar)) return null;
      text = fs.readFileSync(sidecar, "utf8");
    }
    const match = /[a-f0-9]{64}/i.exec(text);
    return match ? match[0].toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * O binário de origem (arquivo ou URL), validado e conferido contra o hash.
 * @param {string} source
 * @param {string} label
 */
async function readBinary(source, label) {
  const bytes = isUrl(source) ? await download(source) : fs.readFileSync(source);
  if (!bytes.length) throw new Error(`${label} vazio: ${source}`);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error(
      `${label} parece um .zip: ${source}. Extraia o artifact e passe o arquivo .node.`
    );
  }
  if (!validateNativeBinary(bytes)) {
    throw new Error(`${label} não parece um binário nativo de ${process.platform}: ${source}`);
  }
  const expected = await expectedSha256(source);
  if (expected) {
    const actual = sha256(bytes);
    if (actual !== expected) {
      throw new Error(
        `hash do ${label} não confere (esperado ${expected.slice(0, 12)}…, veio ${actual.slice(0, 12)}…)`
      );
    }
  }
  return bytes;
}

/** @param {string} target @param {Buffer} bytes */
function writeAtomic(target, bytes) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, bytes, { mode: 0o644 });
  try {
    fs.renameSync(temporary, target);
  } catch (error) {
    try {
      fs.unlinkSync(temporary);
    } catch {
      /* arquivo temporário já saiu */
    }
    if (["EPERM", "EBUSY", "EACCES"].includes(error?.code)) {
      throw new Error(
        `não foi possível substituir ${path.relative(ROOT, target)} (${error.code}). ` +
          "Feche o app/Electron antes de rodar o setup."
      );
    }
    throw error;
  }
}

/** @param {string} file */
function existingBinaryIsValid(file) {
  try {
    return fs.statSync(file).isFile() && validateNativeBinary(fs.readFileSync(file));
  } catch {
    return false;
  }
}

/**
 * Roda npm no diretório do projeto.
 * @param {string[]} args
 */
function npm(args) {
  const executable = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(executable, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });
  return result.status ?? 1;
}

/**
 * Garante o pacote JS (sem rodar o install script). A `optionalDependency`
 * pode ter sido descartada quando o `node-gyp` falhou; o wrapper `index.js`
 * ainda é necessário para carregar o `.node`.
 */
function ensurePackage() {
  if (fs.existsSync(PACKAGE_ENTRY)) return true;
  console.log("[player] pacote electron-libmpv ausente; instalando sem compilar...");
  const status = npm([
    "install",
    `electron-libmpv@${ADDON_VERSION}`,
    "--ignore-scripts",
    "--no-save",
    "--no-audit",
    "--no-fund",
  ]);
  return status === 0 && fs.existsSync(PACKAGE_ENTRY);
}

/** @param {string} source */
async function installAddon(source) {
  // Valida antes de instalar o pacote: um arquivo errado não pode ter efeito
  // colateral (nem baixar dependência).
  const bytes = await readBinary(source, "addon");
  if (!ensurePackage()) {
    throw new Error("não foi possível instalar o pacote electron-libmpv");
  }
  writeAtomic(ADDON_PATH, bytes);
  console.log(
    `[player] addon instalado: ${path.relative(ROOT, ADDON_PATH)} (${human(bytes.length)})`
  );
  if (process.platform === "linux") {
    console.warn(
      "[player] no Linux o addon também precisa do helper electron-libmpv-helper;\n" +
        "         prefira: npm run player:setup -- --build"
    );
  }
}

/** Compila o addon com o toolchain local. */
function buildAddon() {
  if (!ensurePackage()) {
    throw new Error("não foi possível instalar o pacote electron-libmpv");
  }
  console.log("[player] compilando electron-libmpv (node-gyp)...");
  const status = npm(["rebuild", "electron-libmpv"]);
  if (status !== 0 || !existingBinaryIsValid(ADDON_PATH)) {
    return false;
  }
  console.log("[player] addon compilado:", path.relative(ROOT, ADDON_PATH));
  return true;
}

/** Mensagem por plataforma quando a compilação não é possível. */
function printToolchainHint() {
  if (process.platform === "win32") {
    console.error(
      "[player] para compilar no Windows é preciso o Visual Studio Build Tools com o\n" +
        '         workload "Desktop development with C++" (MSVC). Sem ele, use um\n' +
        "         binário pré-compilado: npm run player:setup -- --addon <arquivo.node>"
    );
  } else if (process.platform === "darwin") {
    console.error(
      "[player] para compilar no macOS é preciso o Xcode Command Line Tools:\n" +
        "         xcode-select --install"
    );
  } else {
    console.error(
      "[player] para compilar no Linux instale o toolchain e os headers de EGL/GBM:\n" +
        "         sudo apt install build-essential libegl-dev libgles-dev libgbm-dev"
    );
  }
}

/** @param {string} source */
async function installLibmpv(source) {
  const name = runtimeLibName();
  if (!name) throw new Error(`plataforma sem runtime de libmpv conhecido: ${process.platform}`);
  const bytes = await readBinary(source, "libmpv");
  const target = path.join(LIBMPV_DIR, name);
  writeAtomic(target, bytes);
  console.log(`[player] libmpv instalado: ${path.relative(ROOT, target)} (${human(bytes.length)})`);
  if (process.platform === "win32") {
    console.log(`[player] aponte para ele com: setx LJ_LIBMPV_PATH "${target}"`);
  } else {
    console.log(`[player] aponte para ele com: export LJ_LIBMPV_PATH="${target}"`);
  }
  console.log("[player] o app também procura em native/libmpv automaticamente.");
}

/** Diagnóstico sem baixar/compilar. Retorna true quando o player está pronto. */
function check() {
  const addonOk = existingBinaryIsValid(ADDON_PATH);
  const libmpv = libmpvSearchPaths().find((candidate) => {
    try {
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
  console.log("[player] plataforma:", `${process.platform}-${process.arch}`);
  console.log("[player] pacote:", fs.existsSync(PACKAGE_ENTRY) ? "ok" : "ausente");
  console.log(
    "[player] addon:",
    addonOk ? `ok (${path.relative(ROOT, ADDON_PATH)})` : "ausente/inválido"
  );
  console.log(
    "[player] libmpv:",
    libmpv
      ? libmpv === path.join(LIBMPV_DIR, runtimeLibName() ?? "")
        ? `native/libmpv (${path.basename(libmpv)})`
        : libmpv
      : "não encontrado (o vídeo cai no <video> até instalar)"
  );
  return addonOk && Boolean(libmpv);
}

/** @param {string[]} argv */
export function parseArgs(argv) {
  const options = { addon: "", build: false, libmpv: "", check: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--addon") {
      const value = argv[++index] ?? "";
      if (!value || value.startsWith("--")) throw new Error("--addon precisa de um arquivo ou URL");
      options.addon = value;
    } else if (arg === "--libmpv") {
      const value = argv[++index] ?? "";
      if (!value || value.startsWith("--"))
        throw new Error("--libmpv precisa de um arquivo ou URL");
      options.libmpv = value;
    } else if (arg === "--build") {
      options.build = true;
    } else if (arg === "--check") {
      options.check = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`opção desconhecida: ${arg}`);
    }
  }
  return options;
}

function printHelp() {
  console.log(
    [
      "Uso: npm run player:setup -- [opções]",
      "",
      "  --check              só diagnostica o addon e o libmpv",
      "  --addon <arquivo|url> binário pré-compilado (player-addon-<plat>-<arch>.node)",
      "  --build              compila com o toolchain local (node-gyp)",
      "  --libmpv <arquivo|url> instala o runtime em native/libmpv/",
      "",
      "Sem --addon/--build, tenta o asset da última release e depois compila.",
      "Env: LJ_PLAYER_ADDON_URL, LJ_LIBMPV_PATH.",
    ].join("\n")
  );
}

/**
 * @param {string[]} argv
 * @returns {Promise<number>} exit code
 */
export async function main(argv) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      printHelp();
      return 0;
    }

    if (options.libmpv) {
      await installLibmpv(options.libmpv);
    }
    if (options.check) {
      return check() ? 0 : 1;
    }
    if (options.build) {
      if (buildAddon()) return 0;
      printToolchainHint();
      return 1;
    }

    const explicit = options.addon || process.env.LJ_PLAYER_ADDON_URL || "";
    if (explicit) {
      await installAddon(explicit);
      return 0;
    }

    if (existingBinaryIsValid(ADDON_PATH)) {
      console.log("[player] addon já está pronto:", path.relative(ROOT, ADDON_PATH));
      return 0;
    }

    const latest = `https://github.com/louvorja/violin-app/releases/latest/download/${assetName()}`;
    try {
      console.log("[player] buscando binário pré-compilado:", latest);
      await installAddon(latest);
      return 0;
    } catch (error) {
      // 404 num release ainda sem o asset é esperado; qualquer outra falha
      // (rede, hash, formato) também cai na compilação local.
      console.log(
        `[player] pré-compilado indisponível (${error instanceof Error ? error.message : error}).`
      );
    }

    console.log("[player] tentando compilar localmente...");
    if (buildAddon()) return 0;
    printToolchainHint();
    return 1;
  } catch (error) {
    console.error("[player]", error instanceof Error ? error.message : error);
    return 1;
  }
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error("[player]", error);
      process.exitCode = 1;
    }
  );
}
