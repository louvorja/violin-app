"use strict";

/**
 * electron-builder `afterPack` — confere o pacote montado antes de virar
 * instalador.
 *
 * O caso que isto pega é o pior possível: um `app.asar` com o app inteiro e
 * **nenhuma** dependência de produção. O empacotamento "passa", o instalador
 * sai, e o app morre no primeiro `require` do main process — `fs-extra` em
 * `electron/main/storageBootstrap.js` ("Cannot find module 'fs-extra'").
 *
 * Aconteceu de verdade: `beforeBuild` devolvendo `false` faz o electron-builder
 * entender que o `node_modules` é tratado fora do empacotador
 * (`_nodeModulesHandledExternally`) e ele deixa de copiar as dependências. Não
 * existe aviso, só o instalador quebrado. Ver `electron-builder.yml` e
 * docs/architecture.md, "Player de vídeo local".
 *
 * Regras:
 * - toda `dependencies` precisa estar em `node_modules/<nome>/package.json`
 *   dentro do asar; faltando uma, o empacotamento falha;
 * - `optionalDependencies` (o addon do player) só avisa — sem ele o vídeo cai
 *   no `<video>` de propósito;
 * - com `asar: false` (build de desenvolvimento), a conferência é no diretório
 *   `resources/app` solto.
 */

const fs = require("node:fs");
const path = require("node:path");

const PROJECT_DIR = path.resolve(__dirname, "..");

/** Caminho do binário do player dentro do `node_modules` empacotado. */
const ADDON_BINARY = path.join(
  "node_modules",
  "electron-libmpv",
  "build",
  "Release",
  "electron-libmpv.node"
);

/**
 * Dependências declaradas no `package.json` do projeto.
 *
 * @param {string} [projectDir]
 * @returns {{ required: string[], optional: string[] }}
 */
function readManifest(projectDir = PROJECT_DIR) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(projectDir, "package.json"), "utf8")
  );
  return {
    required: Object.keys(manifest.dependencies || {}),
    optional: Object.keys(manifest.optionalDependencies || {}),
  };
}

/**
 * Diretórios do app montado para a plataforma sendo empacotada.
 *
 * macOS: `LouvorJA Violin.app/Contents/Resources`; Windows/Linux: `resources`.
 *
 * @param {{ appOutDir: string, electronPlatformName: string, packager: { appInfo: { productFilename: string } } }} context
 */
function resolveAppPaths(context) {
  const resourcesDir =
    context.electronPlatformName === "darwin"
      ? path.join(
          context.appOutDir,
          `${context.packager.appInfo.productFilename}.app`,
          "Contents",
          "Resources"
        )
      : path.join(context.appOutDir, "resources");

  return {
    resourcesDir,
    asarPath: path.join(resourcesDir, "app.asar"),
    unpackedDir: path.join(resourcesDir, "app.asar.unpacked"),
    plainAppDir: path.join(resourcesDir, "app"),
  };
}

/**
 * @param {readonly string[]} entries caminhos devolvidos por `listPackage`
 * @returns {Set<string>}
 */
function normalizeEntries(entries) {
  return new Set(
    entries.map((entry) =>
      String(entry).replace(/\\/g, "/").replace(/^\/+/, "")
    )
  );
}

/** @param {string} name */
function nodeModuleManifest(name) {
  return `node_modules/${name}/package.json`;
}

/**
 * @param {Set<string>} entries
 * @param {readonly string[]} names
 * @returns {string[]}
 */
function missingFromEntries(entries, names) {
  return names.filter((name) => !entries.has(nodeModuleManifest(name)));
}

/**
 * @param {string[]} missing
 * @param {string} asarPath
 */
function missingDependenciesMessage(missing, asarPath) {
  return [
    `O pacote saiu sem ${missing.length} dependência(s) de produção: ${missing.join(", ")}.`,
    `Esperado em ${asarPath}: ${missing.map(nodeModuleManifest).join(", ")}.`,
    "",
    'O app quebra no primeiro `require` do main process (ex.: "Cannot find module \'fs-extra\'").',
    'Isso acontece quando o empacotamento roda sem `node_modules` — quase sempre porque',
    '`beforeBuild` devolveu `false` (o electron-builder entende como "node_modules tratados',
    'fora do pacote") ou porque o `npm ci` não terminou. Rode `npm ci` e reempacote.',
  ].join("\n");
}

/**
 * @param {import("electron-builder").AfterPackContext} context
 */
async function afterPack(context) {
  const paths = resolveAppPaths(context);
  const { required, optional } = readManifest();

  const usesAsar = fs.existsSync(paths.asarPath);
  if (!usesAsar && !fs.existsSync(path.join(paths.plainAppDir, "package.json"))) {
    throw new Error(
      [
        `afterPack: nem ${paths.asarPath} nem ${path.join(paths.plainAppDir, "package.json")} existem.`,
        "Sem o asar (ou o diretório solto) não há como conferir as dependências do pacote.",
      ].join("\n")
    );
  }

  /** @type {(name: string) => boolean} */
  let contains;
  if (usesAsar) {
    const asar = require("@electron/asar");
    const entries = normalizeEntries(asar.listPackage(paths.asarPath));
    contains = (name) => entries.has(nodeModuleManifest(name));
  } else {
    contains = (name) =>
      fs.existsSync(path.join(paths.plainAppDir, nodeModuleManifest(name)));
  }

  const missingRequired = required.filter((name) => !contains(name));
  if (missingRequired.length > 0) {
    throw new Error(missingDependenciesMessage(missingRequired, paths.asarPath));
  }

  const missingOptional = optional.filter((name) => !contains(name));
  if (missingOptional.length > 0) {
    console.warn(
      `afterPack: dependência(s) opcional(is) ausente(s): ${missingOptional.join(", ")}. ` +
        "O app empacota, mas o recurso correspondente cai no fallback."
    );
  }

  if (contains("electron-libmpv")) {
    const addonBinary = usesAsar
      ? path.join(paths.unpackedDir, ADDON_BINARY)
      : path.join(paths.plainAppDir, ADDON_BINARY);
    if (!fs.existsSync(addonBinary)) {
      console.warn(
        `afterPack: o binário do player não está em ${addonBinary}. ` +
          "O vídeo local vai cair no <video> (sem libmpv) até o addon ser empacotado."
      );
    }
  }
}

module.exports = afterPack;
module.exports.afterPack = afterPack;
module.exports.resolveAppPaths = resolveAppPaths;
module.exports.readManifest = readManifest;
module.exports.normalizeEntries = normalizeEntries;
module.exports.missingFromEntries = missingFromEntries;
module.exports.missingDependenciesMessage = missingDependenciesMessage;
