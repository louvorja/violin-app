/**
 * Vídeo local com trechos danificados no NAVEGADOR (Chrome real), pela liturgia,
 * tudo pela interface.
 *
 * Com service worker (build de produção, ou `npm run dev`, que declara
 * `VITE_TARGET=web`) o arquivo vai para o OPFS e o worker o serve em `/__opfs/`
 * com as mesmas trocas do protocolo do desktop (`lj_free`, `lj_fix`): a lógica e
 * os cenários são os do desktop (`helpers/damagedVideoPlayback.mjs`). Sem worker
 * (o Vite sem `web` declarado) o arquivo fica no IndexedDB como `blob:`: a visão
 * só de áudio é um `Blob` montado no navegador e o reparo não acontece (não há
 * onde guardar o anexo) — sobra a rede de segurança.
 *
 * Opt-in (o Chromium do Playwright não toca H.264; usa o Chrome instalado):
 *   LJ_DAMAGED_VIDEO=/caminho/video.mp4 LJ_DAMAGED_ZONES=21,100.9,114 \
 *   LJ_WEB_URL=http://localhost:<porta> npx playwright test e2e/damaged-video.web.spec.js
 * `LJ_WEB_URL` é o app web com `VITE_URL_DATABASE`/`VITE_URL_FILES` em
 * `http://e2e.mock` e `VITE_E2E=1` (`npm run dev` ou build + `vite preview` para o OPFS).
 */
import { test, expect } from "@playwright/test";
import nodeProcess from "node:process";
import {
  damagedZones,
  instrumentPlayback,
  playThroughZones,
} from "./helpers/damagedVideoPlayback.mjs";

const damagedVideo = nodeProcess.env.LJ_DAMAGED_VIDEO || "";

test.skip(!damagedVideo, "Teste do navegador com vídeo danificado é opt-in (LJ_DAMAGED_VIDEO)");
test.use({
  channel: "chrome",
  baseURL: nodeProcess.env.LJ_WEB_URL || "http://localhost:5002",
  serviceWorkers: "allow",
  trace: "off",
  screenshot: "off",
  video: "off",
});

/** Onde o app guardou o arquivo da liturgia: `opfs:` (com service worker) ou bytes no IndexedDB. */
function storedAs(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("louvorja-violin");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const records = await new Promise((resolve, reject) => {
        const request = db.transaction("liturgy.files").objectStore("liturgy.files").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const record = records.find((r) => /\.mp4$/i.test(r.name));
      return record ? (typeof record.path === "string" ? "opfs" : "blob") : null;
    } finally {
      db.close();
    }
  });
}

async function setup(page, context, { repair = true } = {}) {
  await context.route("http://e2e.mock/**", (route) => route.fulfill({ json: [] }));
  await page.addLocatorHandler(page.getByRole("dialog", { name: /Dica do LouvorJA/ }), (d) =>
    d.getByRole("contentinfo").getByRole("button", { name: "Fechar" }).click()
  );
  await page.goto("/");
  await page.getByTestId("modules-ready").waitFor({ state: "attached", timeout: 60_000 });
  // Com service worker (produção), espera ele assumir a página: daí o arquivo vai para o OPFS.
  if (await page.evaluate(() => navigator.serviceWorker?.getRegistration().then(Boolean))) {
    await page
      .waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30_000 })
      .catch(async () => {
        await page.reload();
        await page.getByTestId("modules-ready").waitFor({ state: "attached", timeout: 60_000 });
      });
  }
  if (!repair) await page.evaluate(() => (window.VideoEncoder = undefined));

  await page.getByRole("button", { name: "Editar liturgia" }).click();
  await page.getByTestId("liturgy-add-item").last().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".lif-field--type").getByRole("combobox").click();
  await page.getByRole("option", { name: "Arquivo", exact: true }).click();
  await dialog.getByTestId("item-name").fill("Vídeo danificado");
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Escolher arquivo", exact: true }).click();
  await (await chooser).setFiles(damagedVideo);
  await dialog.getByTestId("item-save").click();
  await expect(dialog).not.toBeVisible({ timeout: 120_000 });
  await expect.poll(() => storedAs(page), { timeout: 60_000 }).not.toBeNull();
  return storedAs(page);
}

/** Projeta pela liturgia, com o telão já aberto (o Chrome de teste não tem monitor de projeção). */
async function projectAndPlay(page, context) {
  const projection = await context.newPage();
  const logs = [];
  projection.on("console", (msg) => logs.push(msg.text()));
  await projection.goto("/projection/file");
  await page
    .locator(".liturgy-page [data-item-id]")
    .filter({ hasText: "Vídeo danificado" })
    .locator(".lit-card-text")
    .click();
  const { sound, picture } = await instrumentPlayback({ main: page, projection });
  return {
    logs,
    ...(await playThroughZones({ main: page, projection, sound, picture, zones: damagedZones })),
  };
}

test("navegador, rede de segurança: o som segue até o fim e a imagem volta depois de cada trecho", async ({
  page,
  context,
}) => {
  test.setTimeout(360_000);
  const storage = await setup(page, context, { repair: false });
  const result = await projectAndPlay(page, context);
  console.log(
    "[damaged-video:web:rede]",
    JSON.stringify({
      armazenamento: storage,
      recuperacoes: result.logs.filter((line) => line.includes("trecho danificado")).length,
      imagem_parada_s: result.frozen,
      som: result.sources.sound.slice(-40),
    })
  );
  // Com OPFS o service worker troca o `trak`; com `blob:` o som é um `Blob` só de áudio montado no navegador.
  if (storage === "opfs") expect(result.sources.sound).toContain("lj_free=");
  else expect(result.sources.sound).toMatch(/^blob:/);
  expect(result.soundErrors).toBe(0);
  expect(result.logs.some((line) => line.includes("vídeo local falhou"))).toBe(false);
});

test("navegador com OPFS: o vídeo é regravado e a imagem não para nos trechos", async ({
  page,
  context,
}) => {
  test.setTimeout(360_000);
  const storage = await setup(page, context);
  test.skip(storage !== "opfs", "sem service worker não há onde guardar o reparo");
  const result = await projectAndPlay(page, context);
  const sidecarBytes = await page.evaluate(async () => {
    let total = 0;
    const walk = async (dir) => {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === "directory") await walk(handle);
        else if (name === ".lj-video.bin") total += (await handle.getFile()).size;
      }
    };
    await walk(await navigator.storage.getDirectory());
    return total;
  });
  console.log(
    "[damaged-video:web:reparo]",
    JSON.stringify({
      anexo_mb: Number((sidecarBytes / 1048576).toFixed(2)),
      imagem_parada_s: result.frozen,
      recuperacoes: result.logs.filter((line) => line.includes("trecho danificado")).length,
      fonte_final: result.finalPicture.slice(-24),
      erros_da_imagem: result.pictureErrors,
    })
  );
  expect(result.finalPicture).toMatch(/lj_fix=\d+/);
  expect(result.soundErrors).toBe(0);
  for (const still of result.frozen) expect(still).toBeLessThan(0.3);
});
