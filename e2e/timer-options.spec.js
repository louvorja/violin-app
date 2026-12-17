import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

/*
 * Temporizador comum com o que o de Culto ganhou (#88): definir por duração,
 * "Exibir" abaixo da contagem, ±minutos sem zerar e avisos extras com áudio
 * da Biblioteca de Mídia. O relógio da página começa às 10:58.
 */
const START = new Date(2026, 10, 5, 10, 58, 0);

async function openTimer(page, settings = {}) {
  await page.clock.install({ time: START });
  await page.route("http://e2e.mock/**", (route) => route.fulfill({ json: [] }));
  await page.route("**/json_db/**", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  await page
    .locator('[data-testid="modules-ready"]')
    .waitFor({ state: "attached", timeout: 30_000 });
  await page.locator("#ribbon-tab-utilities").click();
  await page.locator('[data-testid="ribbon-btn-timer"]').click();
  await expect(page.getByTestId("timer-display")).toBeVisible();
  await page.clock.setSystemTime(START);
  await page.evaluate(async (settings) => {
    const { default: userdata } = await import("/src/helpers/UserData.ts");
    userdata.set("modules.timer.mode", "down");
    for (const [key, value] of Object.entries(settings)) {
      userdata.set(`modules.timer.${key}`, value);
    }
    const { default: media } = await import("/src/composables/useMedia.ts");
    window.__played = [];
    media.openAudio = async (params) => {
      window.__played.push(params.title);
    };
  }, settings);
}

const display = (page) => page.getByTestId("timer-display");
const extra = (page) => page.getByTestId("timer-extra");
const toggle = (page) => page.getByTestId("ribbon-btn-timer_toggle");
const played = (page) => page.evaluate(() => window.__played);

async function setTarget(page, value) {
  const time = page.locator('input[type="time"]').first();
  await time.fill(value);
  await time.dispatchEvent("change");
}

test("duração: mostra o término, pausar congela e retomar continua", async ({ page }) => {
  await openTimer(page, { define_by: "duration", duration_minutes: 10 });
  await expect(page.getByTestId("ribbon-btn-timer_duration_minutes")).toBeVisible();
  await expect(page.locator('input[type="time"]')).toHaveCount(0);
  await expect(display(page)).toContainText("00:10:00");
  await expect(extra(page)).toHaveText("11:08");

  await toggle(page).click();
  await page.clock.runFor(60_000);
  await toggle(page).click();
  const atPause = (await display(page).innerText()).split("\n")[0];
  await page.clock.runFor(120_000);
  await expect(display(page)).toContainText(atPause);
  await toggle(page).click();
  await page.clock.runFor(2_000);
  await expect(display(page)).not.toContainText(atPause);
});

test("hora de término continua como era: o horário digitado manda", async ({ page }) => {
  await openTimer(page);
  await setTarget(page, "11:00");
  await expect(display(page)).toContainText("00:02:00");
  await expect(extra(page)).toHaveText("11:00");
  await toggle(page).click();
  await page.clock.runFor(30_000);
  await expect(display(page)).toContainText(/00:01:[23]\d/);
});

test("±min sem zerar: pausado, o horário anda junto", async ({ page }) => {
  await openTimer(page);
  await setTarget(page, "11:00");
  await toggle(page).click();
  await page.clock.runFor(30_000);
  await toggle(page).click();
  await page.getByTestId("timer-adjust-plus-5").click();
  await expect(display(page)).toContainText(/00:06:[23]\d/);
  await expect(extra(page)).toHaveText("11:05");
  await expect(toggle(page)).toContainText("Iniciar");
  await page.getByTestId("timer-adjust-minus-1").click();
  await expect(extra(page)).toHaveText("11:04");
});

test("Exibir: relógio, os dois e nada; a caixinha antiga desligada vira Nada", async ({ page }) => {
  await openTimer(page);
  await setTarget(page, "11:00");
  const exibir = async (label) => {
    await page.getByTestId("ribbon-btn-timer_second_line").getByRole("combobox").click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  await exibir("Relógio");
  await expect(extra(page)).toHaveText(/10:58:\d\d/);
  await exibir("Os dois");
  await expect(extra(page)).toContainText("11:00");
  await expect(extra(page)).toContainText(/10:58:\d\d/);
  await exibir("Nada");
  await expect(extra(page)).toHaveCount(0);
});

test("avisos extras: toca o áudio da biblioteca faltando 2:00, separado do de Culto", async ({
  page,
}) => {
  await openTimer(page);
  await page.evaluate(async () => {
    const { default: idb } = await import("/src/helpers/IndexedDB.ts");
    const { DB_TABLE } = await import("/src/constants/DbTables.ts");
    await idb.put(DB_TABLE.MEDIA_LIBRARY, {
      id: "aviso-2min",
      name: "Faltam dois minutos",
      type: "audio",
      mime: "audio/mpeg",
      data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "audio/mpeg" }),
    });
  });

  await page.getByTestId("ribbon-btn-timer_sounds").click();
  // Só os avisos extras: abertura, 5 e 1 min são do Temporizador de Culto.
  await expect(page.getByTestId("tw-sound-start")).toHaveCount(0);
  await page.getByTestId("tw-extra-add").click();
  const time = page.getByTestId("tw-extra-0-time");
  await time.fill("2:00");
  await time.press("Enter");
  await page.getByTestId("tw-extra-0-pick").click();
  await page.getByText("Faltam dois minutos").click();
  await expect(page.getByTestId("tw-extra-0")).toContainText("Faltam dois minutos");
  // O Escape logo depois de escolher pode cair na busca que está fechando.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 1_000 });
  }).toPass();

  await setTarget(page, "11:01"); // 3 min
  await toggle(page).click();
  await page.clock.runFor(50_000);
  expect(await played(page)).toEqual([]);
  await page.clock.runFor(15_000); // passa por 2:00
  await expect.poll(() => played(page)).toEqual(["Faltam dois minutos"]);

  const worshipExtras = await page.evaluate(async () => {
    const { default: userdata } = await import("/src/helpers/UserData.ts");
    return userdata.get("modules.timer_worship.sound_extras", []);
  });
  expect(worshipExtras).toEqual([]);
});
