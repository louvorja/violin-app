/**
 * Vídeo local com trechos danificados, projetado pela liturgia no Electron real.
 *
 * O Chromium encerra o `<video>` no primeiro pacote que recusa. Cenários:
 * - rede de segurança (reparo desligado: sem `VideoEncoder`): o som segue até o
 *   fim sem erro e a imagem volta sozinha, sincronizada, depois de cada trecho;
 * - salto do operador para dentro de cada trecho, e de volta a um já passado (rede
 *   de segurança): a imagem volta em vez de esperar numa chave lá na frente;
 * - ao vivo: projetado sem preparo, o vídeo é varrido e regravado enquanto toca e
 *   as janelas trocam para cada revisão do reparo antes de chegar ao trecho;
 * - reparado antes do culto: o vídeo entra na liturgia, é varrido e regravado, e
 *   a projeção abre o reparo — nenhuma recuperação, imagem sempre andando.
 * Todos medem quanto tempo a imagem ficou parada em cada trecho.
 *
 * Opt-in: precisa de um arquivo danificado de verdade (não vai no repositório).
 *   LJ_DAMAGED_VIDEO=/caminho/video.mp4 LJ_DAMAGED_ZONES=21,100.9,114 \
 *     npx playwright test e2e/damaged-video.electron.spec.js
 * `LJ_DAMAGED_ZONES` são os segundos dos trechos. `LJ_DEV_URL` aponta para outro
 * Vite quando a 5002 é de outra sessão.
 */
import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import nodeProcess from "node:process";
import { closeElectronApp } from "./helpers/electron-processes.mjs";
import {
  damagedZones as zones,
  instrumentPlayback,
  playThroughZones,
  stillSeconds,
} from "./helpers/damagedVideoPlayback.mjs";

const damagedVideo = nodeProcess.env.LJ_DAMAGED_VIDEO || "";
const devHost = new URL(nodeProcess.env.LJ_DEV_URL || "http://localhost:5002").host;

test.skip(!damagedVideo, "Real Electron damaged-video test is opt-in (LJ_DAMAGED_VIDEO)");
test.use({ trace: "off", screenshot: "off", video: "off" });

async function launch({ repair = true, somethingPlaying = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "lj-damaged-video-"));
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
  const env = {
    ...nodeProcess.env,
    LJ_E2E_USER_DATA: root,
    LJ_E2E_BACKGROUND_WINDOWS: "1",
    ELECTRON_DEV: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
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
  let main;
  await expect
    .poll(
      () => {
        main = app
          .windows()
          .find((page) => page.url().includes(devHost) && !page.url().includes("/projection"));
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
  // Sem codificador a regravação não acontece: sobra só a rede de segurança.
  if (!repair) await main.evaluate(() => (window.VideoEncoder = undefined));
  // Uma música tocando quando o vídeo entra na liturgia: o preparo antes do culto espera.
  if (somethingPlaying) {
    await main.evaluate(async () => {
      const { default: AppData } = await import("/src/helpers/AppData.ts");
      const { KEYS } = await import("/src/constants/UserDataKeys.ts");
      AppData.set(KEYS.MODULES.MEDIA.IS_PLAYING, true);
    });
  }
  await main.evaluate(async (dir) => {
    const { default: Liturgy } = await import("/src/helpers/Liturgy.ts");
    Liturgy.set([{ id: "video-danificado", tipo: "arquivo", item: "Vídeo danificado", dir }]);
  }, damagedVideo);
  return { app, main, root };
}

/** Projeta pela interface; devolve as janelas e leitores do som e da imagem. */
async function openProjection({ app, main }) {
  const tip = main.getByRole("dialog").filter({ hasText: "Dica do LouvorJA" });
  if (await tip.isVisible().catch(() => false)) {
    await tip.getByRole("button", { name: "Fechar" }).last().click();
  }
  await main.getByRole("button", { name: "Editar liturgia" }).click();
  await main.getByRole("button", { name: "Fechar: Liturgia", exact: true }).click();
  await main
    .locator(".shell-sidebar.liturgy-panel .liturgy-item")
    .filter({ hasText: "Vídeo danificado" })
    .click();

  let projection;
  await expect
    .poll(
      () => {
        projection = app.windows().find((page) => /\/projection\/file(?:[?#]|$)/.test(page.url()));
        return Boolean(projection);
      },
      { timeout: 30_000 }
    )
    .toBe(true);
  const logs = [];
  projection.on("console", (msg) => logs.push(msg.text()));
  const { sound, picture } = await instrumentPlayback({ main, projection });
  return { projection, logs, sound, picture };
}

/** Projeta e passa por cada trecho; devolve a medição. */
async function projectAndPlay(run) {
  const { main } = run;
  const { projection, logs, sound, picture } = await openProjection(run);
  return { logs, ...(await playThroughZones({ main, projection, sound, picture, zones })) };
}

test("rede de segurança: o som segue até o fim e a imagem volta sincronizada depois de cada trecho", async () => {
  test.setTimeout(240_000);
  let run;
  try {
    run = await launch({ repair: false });
    const result = await projectAndPlay(run);
    expect(result.sources.sound).toContain("lj_free=");
    expect(result.soundErrors).toBe(0);
    expect(result.logs.some((line) => line.includes("trecho danificado"))).toBe(true);
    expect(result.logs.some((line) => line.includes("vídeo local falhou"))).toBe(false);
    console.log(
      "[damaged-video:sem-reparo]",
      JSON.stringify({
        recuperacoes: result.logs.filter((line) => line.includes("trecho danificado")).length,
        imagem_parada_s: result.frozen,
        erros_do_som: result.soundErrors,
      })
    );
  } finally {
    await closeElectronApp(run?.app).catch(() => {});
    if (run) await fs.rm(run.root, { recursive: true, force: true }).catch(() => {});
  }
});

/** O operador salta direto para dentro do trecho danificado (e volta a um já passado). */
async function seekIntoDamage(run) {
  const { main } = run;
  const { projection, logs, sound, picture } = await openProjection(run);
  const targets = [...zones.map((z) => z + 0.4), zones[0] + 0.4];
  const results = [];
  for (const target of targets) {
    const recoveriesBefore = logs.filter((line) => line.includes("trecho danificado")).length;
    const at = await main.evaluate((t) => {
      document.getElementById("__audio").currentTime = t;
      return Date.now();
    }, target);
    await new Promise((r) => setTimeout(r, 7000));
    const [s, p] = [await sound(), await picture()];
    const pictureSamples = await projection.evaluate(() => window.__ljPicture).catch(() => []);
    results.push({
      salto_para: Number(target.toFixed(2)),
      imagem_parada_s: stillSeconds(pictureSamples, at, at + 7000),
      voltou: !p.paused && Math.abs(p.t - s.t) < 0.3,
      som_t: Number(s.t.toFixed(2)),
      imagem_t: Number(p.t.toFixed(2)),
      recuperacoes:
        logs.filter((line) => line.includes("trecho danificado")).length - recoveriesBefore,
    });
  }
  return {
    results,
    logs,
    soundErrors: (await sound()).errors,
    failed: logs.filter((line) => line.includes("vídeo local falhou")),
  };
}

test("salto para dentro do trecho danificado: a imagem volta sincronizada", async () => {
  test.setTimeout(240_000);
  let run;
  try {
    run = await launch({ repair: false });
    const result = await seekIntoDamage(run);
    console.log(
      "[damaged-video:salto]",
      JSON.stringify({
        saltos: result.results,
        falhas: result.failed,
        erros_do_som: result.soundErrors,
      })
    );
    for (const line of result.logs.filter((l) =>
      /trecho danificado|falhou|VideoResilience/i.test(l)
    ))
      console.log("  log:", line.slice(0, 220));
    expect(result.soundErrors).toBe(0);
    expect(result.failed).toEqual([]);
    for (const r of result.results) expect(r.voltou).toBe(true);
  } finally {
    await closeElectronApp(run?.app).catch(() => {});
    if (run) await fs.rm(run.root, { recursive: true, force: true }).catch(() => {});
  }
});

test("ao vivo: projetado sem preparo, a imagem não para nos trechos", async () => {
  test.setTimeout(240_000);
  let run;
  try {
    run = await launch({ somethingPlaying: true });
    // Nada preparado antes do clique: o que vier de reparo é do modo ao vivo.
    const before = await run.main.evaluate(async (dir) => {
      const { default: Path } = await import("/src/helpers/Path.ts");
      return window.louvorjaApi.videoResilience.state(Path.media(dir));
    }, damagedVideo);
    expect(before).toMatchObject({ verdict: null });
    const result = await projectAndPlay(run);
    const recoveries = result.logs.filter((line) => line.includes("trecho danificado")).length;
    console.log(
      "[damaged-video:ao-vivo]",
      JSON.stringify({
        imagem_parada_s: result.frozen,
        recuperacoes: recoveries,
        fonte_inicial: result.sources.picture.slice(-24),
        fonte_final: result.finalPicture.slice(-24),
        erros_da_imagem: result.pictureErrors,
      })
    );
    expect(result.finalPicture).toMatch(/lj_fix=\d+/);
    expect(result.soundErrors).toBe(0);
    expect(result.logs.some((line) => line.includes("vídeo local falhou"))).toBe(false);
    for (const still of result.frozen) expect(still).toBeLessThan(0.3);
  } finally {
    await closeElectronApp(run?.app).catch(() => {});
    if (run) await fs.rm(run.root, { recursive: true, force: true }).catch(() => {});
  }
});

test("reparado antes do culto: toca inteiro, sem recuperação e sem imagem parada", async () => {
  test.setTimeout(360_000);
  let run;
  try {
    run = await launch();
    const url = await run.main.evaluate(async (dir) => {
      const { default: Path } = await import("/src/helpers/Path.ts");
      return Path.media(dir);
    }, damagedVideo);
    const started = Date.now();
    await expect
      .poll(
        async () => {
          const state = await run.main.evaluate(
            (u) => window.louvorjaApi.videoResilience.state(u),
            url
          );
          return state.verdict === "repaired" && state.complete;
        },
        {
          timeout: 180_000,
          intervals: [500],
        }
      )
      .toBe(true);
    const preparedS = (Date.now() - started) / 1000;

    const result = await projectAndPlay(run);
    expect(result.sources.picture).toMatch(/lj_fix=\d+/);
    expect(result.sources.sound).toMatch(/lj_fix=\d+/);
    expect(result.soundErrors).toBe(0);
    expect(result.pictureErrors).toBe(0);
    expect(result.logs.some((line) => line.includes("trecho danificado"))).toBe(false);
    for (const still of result.frozen) expect(still).toBeLessThan(0.3);
    console.log(
      "[damaged-video:reparado]",
      JSON.stringify({
        preparo_s: Number(preparedS.toFixed(1)),
        imagem_parada_s: result.frozen,
        erros_da_imagem: result.pictureErrors,
      })
    );
  } finally {
    await closeElectronApp(run?.app).catch(() => {});
    if (run) await fs.rm(run.root, { recursive: true, force: true }).catch(() => {});
  }
});
