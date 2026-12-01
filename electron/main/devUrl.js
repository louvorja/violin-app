/**
 * Endereço do Vite em desenvolvimento.
 *
 * O `scripts/electron-dev.mjs` prefere a 5002 e, se ela estiver ocupada (outra
 * worktree, outro agente, um `npm run dev` esquecido), sobe o Vite na próxima
 * porta livre e repassa o endereço por `LJ_DEV_URL`. Sem a variável — testes
 * E2E, quem lança o Electron à mão — vale a 5002 de sempre.
 *
 * Só aceita `http://localhost:<porta>`: a variável escolhe a porta, não o
 * servidor de onde a janela principal carrega código.
 */
const DEFAULT_DEV_URL = "http://localhost:5002";

function resolveDevUrl(value) {
  const match = typeof value === "string" ? /^http:\/\/localhost:(\d{4,5})\/?$/.exec(value.trim()) : null;
  const port = match ? Number(match[1]) : 0;
  return port >= 1024 && port <= 65535 ? `http://localhost:${port}` : DEFAULT_DEV_URL;
}

const DEV_URL = resolveDevUrl(process.env.LJ_DEV_URL);
const DEV_PORT = Number(new URL(DEV_URL).port);

module.exports = { DEFAULT_DEV_URL, DEV_URL, DEV_PORT, resolveDevUrl };
