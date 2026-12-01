/**
 * `npm run electron:dev`: sobe o Vite e abre o Electron apontando para ele.
 *
 * A porta preferida é a 5002. Se ela já responder — outra worktree, outro
 * agente, um `npm run dev` esquecido —, o Vite sobe na próxima porta livre e o
 * Electron recebe o endereço por `LJ_DEV_URL` (lido em electron/main/devUrl.js).
 * Antes, o Vite pulava sozinho para a 5003 enquanto o `wait-on` e o Electron
 * continuavam na 5002: a janela abria o código de quem estivesse lá, e o erro
 * parecia ser do app.
 *
 * Também confere o binário do Electron: uma instalação interrompida (ou uma
 * limpeza) deixa `node_modules/electron/dist` só com LICENSE e version, e o
 * spawn falhava com ENOENT. O instalador do próprio pacote refaz a extração,
 * usando o zip em cache quando existe.
 *
 * Sobre os argumentos do Electron: no Linux, numa árvore recém-clonada, o
 * `chrome-sandbox` de `node_modules/electron/dist` vem com modo 0755 e o
 * Chromium aborta com "The SUID sandbox helper binary was found, but is not
 * configured correctly" antes de abrir qualquer janela. O
 * `appendSwitch("no-sandbox")` do `main.cjs` chega tarde — o bootstrap do
 * Chromium já decidiu usar o sandbox SUID —, então a flag vem na linha de
 * comando (medido no Ubuntu 24.04). Em produção o electron-builder gera o
 * pacote com o sandbox resolvido.
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";

const require = createRequire(import.meta.url);
const viteBin = path.join(path.dirname(require.resolve("vite/package.json")), "bin", "vite.js");

const PREFERRED_PORT = 5002;
const PORT_ATTEMPTS = 20;
const VITE_READY_TIMEOUT_MS = 120_000;

/** Alguém atende nessa porta? O Vite escuta em `localhost`, que pode ser só o ::1. */
function answers(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.setTimeout(500);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(false));
  });
}

async function isFree(port) {
  const [v4, v6] = await Promise.all([answers(port, "127.0.0.1"), answers(port, "::1")]);
  return !v4 && !v6;
}

/** "PID 123, node" quando o sistema sabe dizer; o aviso fica útil sem depender disso. */
function occupant(port) {
  if (process.platform === "win32") return "";
  try {
    const out = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const pid = /^p(\d+)/m.exec(out)?.[1];
    const command = /^c(.+)/m.exec(out)?.[1];
    return pid ? ` (PID ${pid}${command ? `, ${command}` : ""})` : "";
  } catch {
    return "";
  }
}

function electronBinary() {
  try {
    const binary = require("electron");
    return fs.existsSync(binary) ? binary : null;
  } catch {
    // Sem path.txt o pacote lança "Electron failed to install correctly".
    return null;
  }
}

function ensureElectron() {
  const found = electronBinary();
  if (found) return found;
  console.warn(
    "[electron:dev] O binário do Electron não está em node_modules/electron/dist; reinstalando..."
  );
  const env = { ...process.env };
  delete env.ELECTRON_OVERRIDE_DIST_PATH;
  delete env.ELECTRON_SKIP_BINARY_DOWNLOAD;
  execFileSync(process.execPath, [require.resolve("electron/install.js")], { stdio: "inherit", env });
  delete require.cache[require.resolve("electron")];
  const repaired = electronBinary();
  if (!repaired) throw new Error("o Electron continua sem binário; rode `npm rebuild electron`");
  return repaired;
}

async function choosePort() {
  for (let port = PREFERRED_PORT; port < PREFERRED_PORT + PORT_ATTEMPTS; port++) {
    if (await isFree(port)) return port;
  }
  throw new Error(
    `nenhuma porta livre entre ${PREFERRED_PORT} e ${PREFERRED_PORT + PORT_ATTEMPTS - 1}`
  );
}

async function waitForVite(port, vite) {
  const deadline = Date.now() + VITE_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (vite.exitCode !== null) throw new Error(`o Vite encerrou antes de responder (código ${vite.exitCode})`);
    try {
      const response = await fetch(`http://localhost:${port}/`);
      if (response.ok) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`o Vite não respondeu em ${VITE_READY_TIMEOUT_MS / 1000} s`);
}

const children = new Set();
let exiting = false;

function shutdown(code) {
  if (exiting) return;
  exiting = true;
  for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
  process.exitCode = code;
}

for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, () => shutdown(0));
}

let electron;
try {
  electron = ensureElectron();
} catch (error) {
  console.error(`[electron:dev] ${error.message}`);
  process.exit(1);
}

const port = await choosePort();
if (port !== PREFERRED_PORT) {
  console.warn(
    `[electron:dev] A porta ${PREFERRED_PORT} já está em uso${occupant(PREFERRED_PORT)}; usando a ${port}.\n` +
      `[electron:dev] IndexedDB e localStorage são por porta: nesta sessão começam separados dos da ${PREFERRED_PORT}. ` +
      "Preferências e documentos (arquivos do perfil) são os mesmos."
  );
}
const devUrl = `http://localhost:${port}`;

// --strictPort: se outro processo pegar a porta no meio, o Vite falha em vez de
// pular para outra que o Electron não conhece.
const vite = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], {
  stdio: "inherit",
  env: { ...process.env, VITE_TARGET: "desktop" },
});
children.add(vite);
vite.on("error", (error) => {
  console.error(`[electron:dev] Não foi possível iniciar o Vite: ${error.message}`);
  shutdown(1);
});
vite.on("exit", (code, signal) => {
  if (!exiting) console.error(`[electron:dev] O Vite encerrou (${signal ?? code}); fechando o Electron.`);
  shutdown(signal ? 1 : (code ?? 0));
});

try {
  await waitForVite(port, vite);
} catch (error) {
  console.error(`[electron:dev] ${error.message}`);
  shutdown(1);
}

if (!exiting) {
  const args = ["."];
  if (process.platform === "linux") {
    args.push("--no-sandbox");
    // Mesma razão do `executableArgs` no electron-builder.yml: sob Wayland a
    // projeção abre no monitor errado, e a plataforma gráfica é escolhida antes
    // de o `main.cjs` rodar. Aqui é o equivalente do atalho .desktop.
    args.push("--ozone-platform=x11");
  }

  const env = { ...process.env, ELECTRON_DEV: "1", LJ_DEV_URL: devUrl };
  // Herdada, essa variável faz o binário do Electron rodar como Node puro: o
  // `main.cjs` é avaliado, mas `require("electron").app` vem indefinido e o boot
  // quebra no primeiro acesso. Ferramentas que rodam dentro do Electron — o VS
  // Code é uma — a definem para os processos que lançam, e o wrapper oficial do
  // pacote não a remove.
  delete env.ELECTRON_RUN_AS_NODE;

  const app = spawn(electron, args, { stdio: "inherit", env });
  children.add(app);
  app.on("error", (error) => {
    console.error(`[electron:dev] Não foi possível abrir o Electron: ${error.message}`);
    shutdown(1);
  });
  // Fechar o app encerra o Vite junto, como o `concurrently -k` fazia.
  app.on("exit", (code, signal) => shutdown(signal ? 1 : (code ?? 0)));
}
