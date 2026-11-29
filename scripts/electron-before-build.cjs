"use strict";

/**
 * electron-builder `beforeBuild` — decide se as dependências nativas são
 * recompiladas para a arquitetura que está sendo empacotada.
 *
 * O único módulo nativo de produção hoje é `electron-libmpv` (Node-API, que
 * não precisa de rebuild para o Electron: o binário do `npm ci` já carrega).
 * Nos runners x64 do GitHub, empacotar arm64 faria o node-gyp tentar uma
 * compilação cruzada sem toolchain (aarch64-linux-gnu / MSVC ARM64), e um job
 * de release inteiro cairia por causa de um addon que hoje é opcional.
 *
 * macOS é a exceção: o clang da Apple compila as duas fatias e o merge
 * universal precisa de um binário por arquitetura. Devolver `false` nos demais
 * casos mantém o binário que o `npm ci` construiu na arquitetura do runner; no
 * pacote de outra arquitetura ele falha ao carregar e o vídeo cai no `<video>`.
 *
 * Revisar quando o `libmpv` for empacotado: aí os jobs precisam rodar na
 * arquitetura nativa (ou receber binários pré-compilados) e este hook sai.
 *
 * @param {{ platform: { nodeName: string }, arch: string }} context
 * @returns {boolean}
 */
module.exports = function beforeBuild({ platform, arch }) {
  if (arch === process.arch) return true;
  return platform.nodeName === "darwin";
};
