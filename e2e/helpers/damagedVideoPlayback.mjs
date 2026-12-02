/**
 * Medição comum aos testes de vídeo com trecho danificado — desktop (Electron) e
 * navegador (Chrome): amostra o relógio do som (janela principal) e o da imagem
 * (projeção), passa por cada trecho e diz por quanto tempo a imagem ficou parada.
 */
import { expect } from "@playwright/test";
import nodeProcess from "node:process";

/** Segundos dos trechos danificados (`LJ_DAMAGED_ZONES`). */
export const damagedZones = (nodeProcess.env.LJ_DAMAGED_ZONES || "21")
  .split(",")
  .map(Number)
  .filter((n) => Number.isFinite(n) && n > 0);

/**
 * Amostras de tempo (relógio de parede comum às janelas) do som e da imagem, e
 * leitores do estado dos dois. Espera o som andar.
 */
export async function instrumentPlayback({ main, projection }) {
  await projection.locator("video").waitFor({ state: "attached", timeout: 30_000 });
  // As janelas recebem a projeção antes de o som abrir (ele espera o índice do arquivo).
  await main.waitForFunction(() => document.getElementById("__audio"), null, { timeout: 30_000 });
  await main.evaluate(() => {
    const el = document.getElementById("__audio");
    window.__ljSoundErrors = 0;
    window.__ljSound = [];
    el.addEventListener("error", () => window.__ljSoundErrors++);
    setInterval(() => window.__ljSound.push([Date.now(), el.currentTime]), 50);
  });
  await projection.evaluate(() => {
    const v = document.querySelector("video");
    window.__ljVideoErrors = 0;
    window.__ljPicture = [];
    v.addEventListener("error", () => window.__ljVideoErrors++);
    setInterval(() => window.__ljPicture.push([Date.now(), document.querySelector("video").currentTime]), 50);
  });
  const sound = () =>
    main.evaluate(() => {
      const el = document.getElementById("__audio");
      return { t: el.currentTime, src: el.currentSrc || el.src, ended: el.ended, errors: window.__ljSoundErrors };
    });
  const picture = () =>
    projection.evaluate(() => {
      const v = document.querySelector("video");
      return { t: v.currentTime, paused: v.paused, src: v.currentSrc || v.src, errors: window.__ljVideoErrors };
    });
  await expect.poll(async () => (await sound()).t, { timeout: 30_000 }).toBeGreaterThan(0.5);
  return { sound, picture };
}

/** Por quanto tempo de parede o quadro ficou o mesmo enquanto o som andava, na janela [de, até]. */
export function stillSeconds(pictureSamples, from, to) {
  const pics = pictureSamples.filter(([w]) => w >= from && w <= to);
  let still = 0;
  for (let i = 1; i < pics.length; i++) {
    if (Math.abs(pics[i][1] - pics[i - 1][1]) < 0.001) still += pics[i][0] - pics[i - 1][0];
  }
  return Number((still / 1000).toFixed(2));
}

/**
 * Passa por cada trecho (4 s antes até 5 s depois, pelo som) e vai ao fim do arquivo;
 * devolve a imagem parada em cada trecho e o estado final.
 */
export async function playThroughZones({ main, projection, sound, picture, zones = damagedZones }) {
  const sources = { sound: (await sound()).src, picture: (await picture()).src };
  for (const zone of zones) {
    await main.evaluate((t) => {
      document.getElementById("__audio").currentTime = t;
    }, Math.max(0, zone - 4));
    await expect.poll(async () => (await sound()).t, { timeout: 30_000 }).toBeGreaterThan(zone + 5);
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

  const duration = await main.evaluate(() => document.getElementById("__audio").duration);
  await main.evaluate((t) => {
    document.getElementById("__audio").currentTime = t;
  }, duration - 3);
  try {
    await expect
      .poll(async () => (await sound()).ended || (await sound()).t >= duration - 0.3, { timeout: 30_000 })
      .toBe(true);
  } catch (error) {
    const state = await main.evaluate(() => {
      const el = document.getElementById("__audio");
      return {
        t: el.currentTime,
        duration: el.duration,
        paused: el.paused,
        ended: el.ended,
        readyState: el.readyState,
        networkState: el.networkState,
        error: el.error?.message,
        src: el.currentSrc,
      };
    });
    console.log("[damaged-video] som não chegou ao fim:", JSON.stringify(state), "imagem:", JSON.stringify(await picture().catch(() => null)));
    throw error;
  }

  const soundSamples = await main.evaluate(() => window.__ljSound);
  const pictureSamples = await projection.evaluate(() => window.__ljPicture).catch(() => []);
  // Em cada trecho (de 1 s antes a 4 s depois, pelo relógio do som): por quanto
  // tempo de parede o quadro da imagem ficou o mesmo enquanto o som andava.
  const frozen = zones.map((zone) => {
    const inZone = soundSamples.filter(([, t]) => t >= zone - 1 && t <= zone + 4);
    if (inZone.length < 2) return null;
    return stillSeconds(pictureSamples, inZone[0][0], inZone[inZone.length - 1][0]);
  });
  return {
    sources,
    frozen,
    soundErrors: (await sound()).errors,
    pictureErrors: (await picture().catch(() => ({ errors: null }))).errors,
    finalPicture: (await picture().catch(() => ({ src: "" }))).src,
  };
}
