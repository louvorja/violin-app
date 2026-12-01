/**
 * Vídeo local com trechos danificados, projetado pela liturgia no Electron real.
 *
 * O Chromium encerra o `<video>` no primeiro pacote que recusa. Aqui o som da
 * janela principal tem de seguir até o fim sem um erro, e a imagem da projeção
 * tem de voltar sozinha depois de cada trecho e terminar sincronizada com o som.
 *
 * Opt-in: precisa de um arquivo danificado de verdade (não vai no repositório).
 *   LJ_DAMAGED_VIDEO=/caminho/video.mp4 LJ_DAMAGED_ZONES=21,100.9,114 \
 *     npx playwright test e2e/damaged-video.electron.spec.js
 * `LJ_DAMAGED_ZONES` são os segundos dos trechos, para o teste passar por eles.
 */
import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import nodeProcess from "node:process";
import { closeElectronApp } from "./helpers/electron-processes.mjs";

const damagedVideo = nodeProcess.env.LJ_DAMAGED_VIDEO || "";
const zones = (nodeProcess.env.LJ_DAMAGED_ZONES || "")
  .split(",")
  .map(Number)
  .filter((n) => Number.isFinite(n) && n > 0);

test.skip(!damagedVideo, "Real Electron damaged-video test is opt-in (LJ_DAMAGED_VIDEO)");
test.use({ trace: "off", screenshot: "off", video: "off" });

test("vídeo danificado: o som segue até o fim e a imagem volta sincronizada depois de cada trecho", async () => {
  test.setTimeout(240_000);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "lj-damaged-video-"));
  const env = {
    ...nodeProcess.env,
    LJ_E2E_USER_DATA: root,
    LJ_E2E_BACKGROUND_WINDOWS: "1",
    ELECTRON_DEV: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  let app;

  try {
    await fs.mkdir(path.join(root, "storage"), { recursive: true });
    await fs.writeFile(
      path.join(root, "storage", "user_data.json"),
      JSON.stringify({
        options: {
          telemetry: false,
          check_updates_on_start: false,
          auto_download_updates: false,
          dev: { devtools_projections: false, devtools_main_window: false },
        },
      })
    );
    app = await electron.launch({
      args: [
        "-r",
        path.resolve("e2e/helpers/loopback-network.cjs"),
        ".",
        "--mute-audio",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
      ],
      cwd: nodeProcess.cwd(),
      env,
      timeout: 60_000,
    });

    const projectionLogs = [];
    let main;
    await expect
      .poll(
        () => {
          main = app
            .windows()
            .find(
              (page) => page.url().includes("localhost:5002") && !page.url().includes("/projection")
            );
          return Boolean(main);
        },
        { timeout: 60_000 }
      )
      .toBe(true);
    await main
      .locator('[data-testid="modules-ready"]')
      .waitFor({ state: "attached", timeout: 60_000 });
    await main.evaluate(async () => {
      const [display] = await window.louvorjaApi.displays.list();
      await window.louvorjaApi.displays.setPreferred("file_projection", display.id);
    });
    await main.evaluate(async (dir) => {
      const { default: Liturgy } = await import("/src/helpers/Liturgy.ts");
      Liturgy.set([{ id: "video-danificado", tipo: "arquivo", item: "Vídeo danificado", dir }]);
    }, damagedVideo);

    // Pela interface: abre a liturgia e clica no item, como o operador. A dica
    // de boas-vindas de um perfil novo abre por cima e é fechada antes.
    const tip = main.getByRole("dialog").filter({ hasText: "Dica do LouvorJA" });
    if (await tip.isVisible().catch(() => false)) {
      await tip.getByRole("button", { name: "Fechar" }).last().click();
    }
    await main.getByRole("button", { name: "Editar liturgia" }).click();
    await main.getByRole("button", { name: "Fechar: Liturgia", exact: true }).click();
    const item = main
      .locator(".shell-sidebar.liturgy-panel .liturgy-item")
      .filter({ hasText: "Vídeo danificado" });
    await item.click();

    let projection;
    await expect
      .poll(
        () => {
          projection = app
            .windows()
            .find((page) => /\/projection\/file(?:[?#]|$)/.test(page.url()));
          return Boolean(projection);
        },
        { timeout: 30_000 }
      )
      .toBe(true);
    projection.on("console", (msg) => projectionLogs.push(msg.text()));
    await projection.locator("video").waitFor({ state: "attached", timeout: 30_000 });

    // Erros do elemento de som e da imagem, contados desde já.
    await main.evaluate(() => {
      const el = document.getElementById("__audio");
      window.__ljSoundErrors = 0;
      el.addEventListener("error", () => window.__ljSoundErrors++);
    });
    await projection.evaluate(() => {
      const v = document.querySelector("video");
      window.__ljVideoErrors = 0;
      v.addEventListener("error", () => window.__ljVideoErrors++);
    });

    const sound = () =>
      main.evaluate(() => {
        const el = document.getElementById("__audio");
        return {
          t: el.currentTime,
          src: el.currentSrc || el.src,
          ended: el.ended,
          errors: window.__ljSoundErrors,
        };
      });
    const picture = () =>
      projection.evaluate(() => {
        const v = document.querySelector("video");
        return {
          t: v.currentTime,
          paused: v.paused,
          errors: window.__ljVideoErrors,
          readyState: v.readyState,
        };
      });

    await expect.poll(async () => (await sound()).t, { timeout: 30_000 }).toBeGreaterThan(0.5);
    expect((await sound()).src).toContain("lj_track=audio");

    // Passa por cada trecho danificado a partir de 4 s antes; o salto de posição
    // é o mesmo de arrastar a barra do player.
    for (const zone of zones.length ? zones : [21]) {
      await main.evaluate(
        (t) => {
          document.getElementById("__audio").currentTime = t;
        },
        Math.max(0, zone - 4)
      );
      await expect
        .poll(async () => (await sound()).t, { timeout: 30_000 })
        .toBeGreaterThan(zone + 5);
      // A imagem voltou e anda junto do som.
      await expect
        .poll(
          async () => {
            const [s, p] = [await sound(), await picture()];
            return !p.paused && Math.abs(p.t - s.t) < 0.6;
          },
          { timeout: 15_000 }
        )
        .toBe(true);
    }

    // Até o fim.
    const duration = await main.evaluate(() => document.getElementById("__audio").duration);
    await main.evaluate((t) => {
      document.getElementById("__audio").currentTime = t;
    }, duration - 3);
    await expect
      .poll(async () => (await sound()).ended || (await sound()).t >= duration - 0.3, {
        timeout: 30_000,
      })
      .toBe(true);

    const finalSound = await sound();
    const finalPicture = await picture().catch(() => null);
    expect(finalSound.errors).toBe(0);
    expect(projectionLogs.some((line) => line.includes("trecho danificado"))).toBe(true);
    expect(projectionLogs.some((line) => line.includes("vídeo local falhou"))).toBe(false);
    console.log(
      "[damaged-video]",
      JSON.stringify({
        recuperacoes: projectionLogs.filter((line) => line.includes("trecho danificado")).length,
        erros_da_imagem: finalPicture?.errors,
        erros_do_som: finalSound.errors,
      })
    );
  } finally {
    await closeElectronApp(app).catch(() => {});
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});
