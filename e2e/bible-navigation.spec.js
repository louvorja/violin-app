import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const books = [
  { id_bible_book: 1, name: "Gênesis", abbreviation: "Gn", chapters: 50 },
  { id_bible_book: 43, name: "João", abbreviation: "Jo", chapters: 21 },
];
const versions = [
  { id_bible_version: 1, name: "Versão A", abbreviation: "A" },
  { id_bible_version: 2, name: "Versão B", abbreviation: "B" },
];
const chapter = (version, book, number) =>
  Object.fromEntries(
    Array.from({ length: 20 }, (_, i) => [String(i + 1), `${version}: ${book} ${number}:${i + 1}`])
  );

async function start(page, openModule = true) {
  await page.route("http://e2e.mock/**", (route) => route.fulfill({ json: [] }));
  await page.route("**/json_db/**", (route) => route.fulfill({ json: [] }));
  await page.route("**/db/bible-bundle*", (route) =>
    route.fulfill({ status: 503, body: "offline" })
  );
  await page.goto("/");
  await page
    .locator('[data-testid="modules-ready"]')
    .waitFor({ state: "attached", timeout: 30_000 });
  await page.evaluate(
    async ({ books, versions }) => {
      const { default: database } = await import("/src/helpers/Database.ts");
      await database.seed("pt_bible_book", books);
      await database.seed("pt_bible_version", versions);
      for (const version of versions) {
        for (const book of books) {
          for (const number of [1, 2, 12]) {
            await database.seed(
              `bible_${version.id_bible_version}_${book.id_bible_book}_${number}`,
              Object.fromEntries(
                Array.from({ length: 20 }, (_, i) => [
                  String(i + 1),
                  `${version.abbreviation}: ${book.name} ${number}:${i + 1}`,
                ])
              )
            );
          }
        }
      }
    },
    { books, versions }
  );
  if (!openModule) return;
  await page.locator("#ribbon-tab-bible").click();
  await page.locator('[data-testid="ribbon-btn-bible"]').click();
  await expect(page.locator("#listVerse_1")).toContainText(chapter("A", "Gênesis", 1)["1"]);
}

async function selected(page) {
  return page.evaluate(async () => {
    const { default: data } = await import("/src/helpers/AppData.ts");
    const { KEYS } = await import("/src/constants/UserDataKeys.ts");
    return data.get(KEYS.MODULES.BIBLE.DATA.ROOT);
  });
}

async function chooseVersion(page, label) {
  const trigger = page.locator('.bible-header [role="combobox"]');
  await trigger.click();
  await page.getByRole("option", { name: `${label} - Versão ${label}` }).click();
  await expect(page.locator("#listVerse_1")).toContainText(`${label}:`);
  /*
   * A Reka devolve o foco ao gatilho depois de escolher o item. Esperar essa
   * devolução AQUI evita que ela caia depois do próximo `focus()` do teste —
   * com o foco no gatilho, a busca rápida ignora a tecla (é o guard que impede
   * digitar para filtrar a lista de abrir a busca), e o "g" se perdia.
   */
  await expect(trigger).toBeFocused();
}

test("teclado com alvo window/document não quebra a busca da Bíblia", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  for (const target of ["window", "document"]) {
    await page.evaluate((target) => {
      (target === "window" ? window : document).dispatchEvent(
        new KeyboardEvent("keydown", { key: "g", bubbles: true, cancelable: true })
      );
    }, target);
    expect(errors.filter((message) => message.includes("closest"))).toEqual([]);
    await expect(page.locator(".quicknav-step.current")).toContainText("Capítulo");
    await page.keyboard.press("Escape");
    await expect(page.locator(".quicknav-card")).toBeHidden();
  }
  // O mesmo atalho continua respeitando o campo de seleção de versões.
  await page.locator('.bible-header [role="combobox"]').focus();
  await page.keyboard.press("g");
  await expect(page.locator(".quicknav-card")).toBeHidden();
});

test("busca rápida mantém capítulo 12 mesmo com pausa entre os dígitos", async ({ page }) => {
  await start(page);
  await page.locator("#listBook_1").focus();
  await page.keyboard.press("g");
  await expect(page.locator(".quicknav-step.current")).toContainText("Capítulo");
  await page.keyboard.press("1");
  await page.waitForTimeout(800);
  await page.keyboard.press("2");
  await expect(page.locator(".quicknav-step.current")).toContainText("Versículo");
  await expect(page.locator(".quicknav-preview")).toHaveText("Gênesis 12:");
  await page.keyboard.press("3");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => selected(page))
    .toMatchObject({ chapter: 12, verses: [3], text: "A: Gênesis 12:3" });
});

test("trocar a versão preserva o versículo e as setas continuam na nova versão", async ({
  page,
  context,
}) => {
  await start(page);
  await page.locator("#listChapter_12").click();
  await page.locator("#listVerse_3").click();
  const projection = await context.newPage();
  await projection.goto("/projection/bible");
  await expect(projection.locator(".projection-bible-text")).toHaveText("A: Gênesis 12:3");
  await chooseVersion(page, "B");
  await expect(projection.locator(".projection-bible-text")).toHaveText("B: Gênesis 12:3");
  await page.getByTestId("ribbon-btn-bible_next_verse").click();
  await expect(projection.locator(".projection-bible-text")).toHaveText("B: Gênesis 12:4");
  await page.getByTestId("ribbon-btn-bible_prev_verse").click();
  await expect(projection.locator(".projection-bible-text")).toHaveText("B: Gênesis 12:3");
  await expect
    .poll(() => selected(page))
    .toMatchObject({ id_bible_version: 2, chapter: 12, verses: [3] });
});

test("busca rápida usa a versão escolhida e continua nela ao passar versículos", async ({
  page,
  context,
}) => {
  await start(page);
  await chooseVersion(page, "B");
  await page.locator("#listBook_1").focus();
  await page.keyboard.press("g");
  await expect(page.locator(".quicknav-step.current")).toContainText("Capítulo");
  await page.keyboard.type("12");
  await expect(page.locator(".quicknav-step.current")).toContainText("Versículo");
  await page.keyboard.press("3");
  await page.keyboard.press("Enter");
  await expect(page.locator(".quicknav-card")).toBeHidden();
  const projection = await context.newPage();
  await projection.goto("/projection/bible");
  await expect(projection.locator(".projection-bible-text")).toHaveText("B: Gênesis 12:3");
  await page.getByTestId("ribbon-btn-bible_next_verse").click();
  await expect(projection.locator(".projection-bible-text")).toHaveText("B: Gênesis 12:4");
});

test("busca rápida da Shell carrega ao abrir pela primeira vez", async ({ page }) => {
  await start(page, false);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("louvorja:open-bible-search")));
  await expect(page.locator(".quicknav-hidden-input")).toBeFocused();
  await page.keyboard.press("g");
  await expect(page.locator(".quicknav-step.current")).toContainText("Capítulo");
  await page.keyboard.type("12");
  await expect(page.locator(".quicknav-preview")).toHaveText("Gênesis 12:");
  await page.keyboard.press("3");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => selected(page))
    .toMatchObject({ id_bible_version: 1, chapter: 12, verses: [3], text: "A: Gênesis 12:3" });
  await page.getByTestId("ribbon-btn-bible_next_verse").click();
  await expect
    .poll(() => selected(page))
    .toMatchObject({ chapter: 12, verses: [4], text: "A: Gênesis 12:4" });
});

test("seleção externa sincroniza a versão antes de navegar pelos versículos", async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const { default: broadcast } = await import("/src/helpers/Broadcast.ts");
    broadcast.send("bible_verse_intent", {
      book_id: 43,
      chapter: 12,
      verses: [3],
      version_id: 2,
      text: "B: João 12:3",
      reference: "João 12:3",
      active: true,
    });
  });
  await expect
    .poll(() => selected(page))
    .toMatchObject({
      id_bible_version: 2,
      id_bible_book: 43,
      chapter: 12,
      verses: [3],
      text: "B: João 12:3",
    });
  await page.getByTestId("ribbon-btn-bible_next_verse").click();
  await expect
    .poll(() => selected(page))
    .toMatchObject({ id_bible_version: 2, verses: [4], text: "B: João 12:4" });
});

test("trocar A para B e voltar para A durante a carga preserva o capítulo", async ({ page }) => {
  await start(page);
  await page.locator("#listVerse_3").click();
  await page.evaluate(async () => {
    const { default: database } = await import("/src/helpers/Database.ts");
    const get = database.get.bind(database);
    database.get = (key, ...args) =>
      key === "bible_2_1_1"
        ? new Promise((resolve) => {
            window.__finishBibleVersion = async () => resolve(await get(key, ...args));
          })
        : get(key, ...args);
  });
  await page.locator('.bible-header [role="combobox"]').click();
  await page.getByRole("option", { name: "B - Versão B" }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__finishBibleVersion)).toBe("function");
  await chooseVersion(page, "A");
  await page.evaluate(() => window.__finishBibleVersion());
  await page.getByTestId("ribbon-btn-bible_next_verse").click();
  await expect
    .poll(() => selected(page))
    .toMatchObject({ id_bible_version: 1, chapter: 1, verses: [4], text: "A: Gênesis 1:4" });
});

/** Referências que a Bíblia mandou projetar, na ordem (canal das janelas de projeção). */
async function watchProjected(page) {
  await page.evaluate(() => {
    window.__projected = [];
    const ch = new BroadcastChannel("louvorja");
    ch.onmessage = (e) => {
      if (e.data?.type === "bible_verse_intent" && e.data.payload?.reference) {
        window.__projected.push(e.data.payload.reference);
      }
    };
  });
  return () => page.evaluate(() => window.__projected);
}

async function setGridLayout(page, on) {
  await page.evaluate(async (on) => {
    const { default: userData } = await import("/src/helpers/UserData.ts");
    const { KEYS } = await import("/src/constants/UserDataKeys.ts");
    userData.set(KEYS.MODULES.BIBLE.GRID_LAYOUT, on);
  }, on);
}

test("layout em grade: livro, capítulo e versículo pelos botões; desligado volta às colunas", async ({
  page,
}) => {
  await start(page);
  const projected = await watchProjected(page);
  await expect(page.getByTestId("bible-grid")).toHaveCount(0);
  await setGridLayout(page, true);
  const grid = page.getByTestId("bible-grid");
  await expect(grid).toBeVisible();
  await expect(page.locator(".bible-col--books")).toHaveCount(0);
  // Antigo e Novo Testamento em blocos separados, lado a lado.
  await expect(grid.getByTestId("bible-grid-ot").locator("#listBook_1")).toBeVisible();
  await expect(grid.getByTestId("bible-grid-nt").locator("#listBook_43")).toBeVisible();
  await expect(grid.getByTestId("bible-grid-ot").locator("#listBook_43")).toHaveCount(0);

  // Livro e capítulo pela grade; o texto do capítulo continua à direita.
  await grid.locator("#listBook_43").click();
  await grid.locator("#listChapter_2").click();
  await expect(page.locator("#listVerse_1")).toContainText("A: João 2:1");

  // Versículo pelo número projeta (padrão), e Shift monta o roteiro como na lista.
  await page.getByTestId("bible-verse-num-4").click();
  await expect.poll(async () => (await projected()).at(-1)).toBe("João 2:4 (A)");
  await page.getByTestId("bible-verse-num-6").click({ modifiers: ["Shift"] });
  await expect(page.locator(".bible-verse--active")).toHaveCount(3);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("João 2:5 (A)");

  // Histórico vira painel por cima e começa fechado.
  await expect(page.locator(".bible-col--history")).toHaveCount(0);
  await page.getByText("Exibir Histórico").click();
  await expect(page.locator(".bible-col--history")).toBeVisible();

  await setGridLayout(page, false);
  await expect(page.getByTestId("bible-grid")).toHaveCount(0);
  await expect(page.locator(".bible-col--books")).toBeVisible();
});

test("prévia: com imagem de fundo, a faixa do texto fica por cima, como no telão", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(async () => {
    const { default: u } = await import("/src/helpers/UserData.ts");
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const g = c.getContext("2d");
    g.fillStyle = "#3366cc";
    g.fillRect(0, 0, 8, 8);
    u.set("modules.bible.image", c.toDataURL("image/png"));
    u.set("modules.bible.text_background_enabled", true);
    u.set("modules.bible.text_background_color", "#7a1010");
  });
  await page.locator("#listVerse_1").click();
  const box = page.locator(".bible-col__preview .bible-preview-box");
  await expect(box).toBeVisible();
  // O que está no centro da faixa é a própria faixa (ou o texto dela), não a imagem.
  const onTop = await box.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && el.contains(hit);
  });
  expect(onTop).toBe(true);
});

async function setProjectOnClick(page, on) {
  await page.evaluate(async (on) => {
    const { default: userData } = await import("/src/helpers/UserData.ts");
    const { KEYS } = await import("/src/constants/UserDataKeys.ts");
    userData.set(KEYS.MODULES.BIBLE.PROJECT_ON_CLICK, on);
  }, on);
}

test("padrão: clicar no versículo projeta, como sempre", async ({ page }) => {
  await start(page);
  const projected = await watchProjected(page);
  await expect(page.getByTestId("bible-select-bar")).toHaveCount(0);
  await page.locator("#listVerse_3").click();
  await expect.poll(projected).toEqual(["Gênesis 1:3 (A)"]);
  await expect(page.locator("#listVerse_3")).toHaveClass(/bible-verse--live/);

  // Parou a projeção: o versículo deixa de ficar azul.
  await page.getByTestId("ribbon-btn-bible_project").click();
  await expect(page.locator("#listVerse_3")).not.toHaveClass(/bible-verse--live/);
});

test("roteiro: Shift/Ctrl marcam sem projetar, Enter projeta o primeiro e as setas seguem os marcados", async ({
  page,
}) => {
  await start(page);
  const projected = await watchProjected(page);
  const bar = page.getByTestId("bible-select-bar");

  // Com "Projetar ao clicar" ligado (padrão): o clique simples projeta.
  await page.locator("#listVerse_1").click();
  await expect.poll(projected).toEqual(["Gênesis 1:1 (A)"]);
  // Ctrl soma ao roteiro sem trocar o telão.
  await page.locator("#listVerse_5").click({ modifiers: ["ControlOrMeta"] });
  await page.locator("#listVerse_10").click({ modifiers: ["ControlOrMeta"] });
  await page.waitForTimeout(300);
  expect(await projected()).toEqual(["Gênesis 1:1 (A)"]);
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("Gênesis 1:1, 5, 10");
  await expect(page.locator("#listVerse_1")).toHaveClass(/bible-verse--live/);
  await expect(page.locator("#listVerse_5")).toHaveClass(/bible-verse--marked/);

  // Avançar vai para o próximo marcado (5), não para o 2; depois o 10.
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:5 (A)");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:10 (A)");
  // Voltar também segue o roteiro.
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:5 (A)");
  // Um de cada vez: só um versículo azul.
  await expect(page.locator(".bible-verse--live")).toHaveCount(1);
  // Clique simples num marcado pula para ele sem desfazer o roteiro.
  await page.locator("#listVerse_10").click();
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:10 (A)");
  await expect(bar).toContainText("Gênesis 1:1, 5, 10");
  // No fim do roteiro, segue o versículo seguinte e o roteiro acaba.
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:11 (A)");
  await expect(bar).toHaveCount(0);

  // Shift monta intervalo. Com o clique projetando, o Enter também funciona:
  // passa para o próximo marcado, como a seta.
  await page.locator("#listVerse_3").click();
  await page.locator("#listVerse_4").click({ modifiers: ["Shift"] });
  await page.locator("#listVerse_8").click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("Gênesis 1:3-4, 8");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:4 (A)");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:8 (A)");

  // "Limpar seleção" desfaz o roteiro e deixa só o que está no telão.
  await page.getByTestId("bible-route-clear").click();
  await expect(bar).toHaveCount(0);
  await expect(page.locator(".bible-verse--active")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:9 (A)");
});

test("sem projetar ao clicar: clique marca, Enter e duplo clique projetam um de cada vez", async ({
  page,
}) => {
  await start(page);
  await setProjectOnClick(page, false);
  const projected = await watchProjected(page);
  const bar = page.getByTestId("bible-select-bar");
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveClass(/bible-selbar--pending/);

  await page.locator("#listVerse_5").click();
  await page.waitForTimeout(300);
  expect(await projected()).toEqual([]);
  await expect(page.locator("#listVerse_5")).toHaveClass(/bible-verse--marked/);
  await expect(bar).toHaveClass(/bible-selbar--pending/);
  // A prévia mostra o marcado antes de ir para o telão.
  const preview = page.locator(".bible-col__preview");
  await expect(preview).toContainText("Gênesis 1:5 (A)");
  await page.keyboard.press("Enter");
  await expect.poll(projected).toEqual(["Gênesis 1:5 (A)"]);
  await expect(page.locator("#listVerse_5")).toHaveClass(/bible-verse--live/);
  await expect(bar).not.toHaveClass(/bible-selbar--pending/);

  // Roteiro 2-3, 7: duplo clique num marcado projeta ele e mantém o roteiro.
  await page.locator("#listVerse_2").click();
  await page.locator("#listVerse_3").click({ modifiers: ["Shift"] });
  await page.locator("#listVerse_7").click({ modifiers: ["ControlOrMeta"] });
  await page.locator("#listVerse_3").dblclick();
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:3 (A)");
  await expect(bar).toContainText("Gênesis 1:2-3, 7");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:7 (A)");

  // Duplo clique fora do roteiro: ele vira a seleção e é projetado.
  await page.locator("#listVerse_15").dblclick();
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:15 (A)");
  await expect(page.locator(".bible-verse--active")).toHaveCount(1);

  // Ctrl+duplo clique soma ao roteiro e projeta o clicado.
  await page.locator("#listVerse_17").dblclick({ modifiers: ["ControlOrMeta"] });
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:17 (A)");
  await expect(bar).toContainText("Gênesis 1:15, 17");
});

test("Localizar: números e Enter montam o roteiro e projetam o primeiro; texto só filtra", async ({
  page,
}) => {
  await start(page);
  const projected = await watchProjected(page);
  const locate = page.getByPlaceholder("Localizar");
  await locate.fill("3-4, 7");
  await locate.press("Enter");
  await expect.poll(projected).toEqual(["Gênesis 1:3 (A)"]);
  await expect(page.locator(".bible-verse--active")).toHaveCount(3);
  // Sem clicar em nada: o Enter tira o foco do campo e as setas já andam no roteiro.
  await expect(locate).not.toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:4 (A)");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:7 (A)");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:4 (A)");

  await locate.fill("Gênesis 1:2 (A)");
  await locate.press("Enter");
  await page.waitForTimeout(300);
  expect((await projected()).at(-1)).toBe("Gênesis 1:4 (A)");
});

test("layout em grade sem projetar ao clicar: número marca em laranja e duplo clique projeta", async ({
  page,
}) => {
  await start(page);
  await setGridLayout(page, true);
  await setProjectOnClick(page, false);
  const projected = await watchProjected(page);
  await page.getByTestId("bible-verse-num-2").click();
  await expect(page.getByTestId("bible-verse-num-2")).toHaveClass(/is-marked/);
  await page.waitForTimeout(300);
  expect(await projected()).toEqual([]);
  await page.getByTestId("bible-verse-num-8").dblclick();
  await expect.poll(projected).toEqual(["Gênesis 1:8 (A)"]);
  await expect(page.getByTestId("bible-verse-num-8")).toHaveClass(/is-filled/);
});

test("grade: marcar pelos números de baixo e apertar Enter projeta o primeiro e segue o roteiro", async ({
  page,
}) => {
  await start(page);
  const projected = await watchProjected(page);
  await setProjectOnClick(page, false);
  await setGridLayout(page, true);
  const grid = page.getByTestId("bible-grid");
  await grid.locator("#listBook_1").click();
  await grid.locator("#listChapter_1").click();
  await page.getByTestId("bible-verse-num-1").click();
  await page.getByTestId("bible-verse-num-3").click({ modifiers: ["ControlOrMeta"] });
  await page.getByTestId("bible-verse-num-5").click({ modifiers: ["ControlOrMeta"] });
  // O foco está no botão do 5: o Enter tem que projetar o roteiro, não "clicar" no 5.
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:1 (A)");
  await expect(page.getByTestId("bible-verse-num-3")).toHaveClass(/is-marked/);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:3 (A)");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await projected()).at(-1)).toBe("Gênesis 1:5 (A)");
});
