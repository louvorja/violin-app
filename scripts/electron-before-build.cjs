"use strict";

/**
 * electron-builder `beforeBuild` — decide se as dependências nativas são
 * recompiladas para a arquitetura que está sendo empacotada.
 *
 * O único módulo nativo de produção é o `electron-libmpv` (Node-API, que não
 * precisa de rebuild para o Electron: o binário gerado pelo `npm ci` ou pelo
 * `npm run player:setup -- --addon` carrega no Electron 41).
 *
 * - **macOS**: recompila sempre, por arquitetura. O app universal é montado com
 *   `lipo` e precisa de um `.node` x64 e um arm64.
 * - **Windows/Linux**: nunca recompila aqui. Assim uma máquina sem MSVC (ou sem
 *   a cross-toolchain ARM) consegue empacotar: usa o `.node` que já está em
 *   `node_modules` — pré-compilado via `player:setup` ou gerado pelo `npm ci`.
 *   Se ele não existir, o pacote sai sem o player e o vídeo cai no `<video>`
 *   (a CI/release conferem o arquivo antes de empacotar).
 *
 * Revisar quando o `libmpv` for empacotado: aí os jobs precisam rodar na
 * arquitetura nativa (ou receber binários pré-compilados) e este hook sai.
 *
 * @param {{ platform: { nodeName: string } }} context
 * @returns {boolean}
 */
module.exports = function beforeBuild({ platform }) {
  return platform.nodeName === "darwin";
};
