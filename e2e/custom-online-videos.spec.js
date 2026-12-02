import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function mockNetwork(context) {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("collections_online")) {
      return route.fulfill({
        json: {
          channels: [
            {
              channel_id: "ch-1",
              title: "Canal Teste",
              custom_url: "@canalteste",
              default_image: "",
            },
          ],
          playlists: [],
          videos: [],
        },
      });
    }
    if (url.pathname.includes("/json_db/") || url.origin === "http://e2e.mock") {
      return route.fulfill({ json: [] });
    }
    if (url.origin === "http://localhost:5002") return route.continue();
    if (url.hostname.includes("youtube.com") || url.hostname.includes("ytimg.com")) {
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ status: 204, body: "" });
  });
}

async function seedCustomVideos(page, countPerCat = 8) {
  await page.evaluate(async (perCat) => {
    const { default: $idb } = await import("/src/helpers/IndexedDB.ts");
    const { DB_TABLE } = await import("/src/constants/DbTables.ts");
    const cat1 = {
      id: "cat-louvores",
      name: "Louvores",
      icon: "mdi-music",
      iconType: "icon",
      color: "#1e88e5",
    };
    const cat2 = {
      id: "cat-adoracao",
      name: "Adoração",
      icon: "mdi-heart",
      iconType: "icon",
      color: "#8e24aa",
    };
    await $idb.put(DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES, cat1);
    await $idb.put(DB_TABLE.CUSTOM_ONLINE_VIDEOS_CATEGORIES, cat2);

    const sampleIds = [
      "dQw4w9WgXcQ",
      "M7lc1UVf-VE",
      "ysz5S6PUM-U",
      "aqz-KE-bpKQ",
      "jNQXAC9IVRw",
      "LXb3EKWsInQ",
      "9bZkp7q19f0",
      "3JZ_D3ELwOQ",
    ];
    for (let i = 0; i < perCat; i++) {
      const ytId = sampleIds[i % sampleIds.length];
      await $idb.put(DB_TABLE.CUSTOM_ONLINE_VIDEOS, {
        id: `v-l-${i + 1}`,
        name: `Louvor ${i + 1}`,
        url: `https://www.youtube.com/watch?v=${ytId}`,
        categoryId: cat1.id,
        createdAt: new Date().toISOString(),
      });
    }
    await $idb.put(DB_TABLE.CUSTOM_ONLINE_VIDEOS, {
      id: "v-a-1",
      name: "Adoração Inicial",
      url: "https://www.youtube.com/watch?v=kJQP7kiw5Fk",
      categoryId: cat2.id,
      createdAt: new Date().toISOString(),
    });
  }, countPerCat);
}

async function openCustomVideos(page) {
  const tipDialog = page.getByRole("dialog", { name: "Dica do LouvorJA" });
  if (await tipDialog.isVisible({ timeout: 1500 }).catch(() => false)) {
    await tipDialog.getByRole("button", { name: "Fechar" }).first().click();
  }
  await page.locator("#ribbon-tab-collections").click();
  await page.locator('[data-testid="ribbon-btn-custom_online_videos"]').click();
  await expect(page.locator(".cv-chips")).toBeVisible({ timeout: 15_000 });
}

test.describe("Meus Vídeos Online: categorias fixas (#51) e Tocar Todas (#67)", () => {
  test("mantém barra de categorias visível ao rolar e move vídeo pelo menu (#51)", async ({
    page,
    context,
  }) => {
    await mockNetwork(context);
    await page.goto("/");
    await page
      .locator('[data-testid="modules-ready"]')
      .waitFor({ state: "attached", timeout: 30_000 });
    await seedCustomVideos(page, 12);
    await openCustomVideos(page);

    // Muda para lista para garantir bastante rolagem vertical.
    await page.setViewportSize({ width: 1024, height: 640 });
    const chips = page.locator(".cv-chips");
    const scroll = page.locator(".cv-scroll");
    await expect(page.locator(".cv-grid-card, .cv-list-item").first()).toBeVisible();

    await scroll.evaluate((el) => {
      el.scrollTop = 500;
    });

    const [chipsBox, scrollBox] = await Promise.all([chips.boundingBox(), scroll.boundingBox()]);
    expect(chipsBox).toBeTruthy();
    expect(scrollBox).toBeTruthy();
    expect(chipsBox.y).toBeGreaterThanOrEqual(0);
    expect(chipsBox.y + chipsBox.height).toBeLessThanOrEqual(scrollBox.y + 4);

    // Move o primeiro vídeo para a categoria Adoração pelo menu ⋮.
    await page.locator('[aria-label="Mais opções"]').first().click();
    const moveToCategory = page.getByRole("menuitem", { name: "Mover para categoria" });
    await expect(moveToCategory).toBeVisible();
    // As categorias vivem num submenu: é preciso abri-lo antes de escolher.
    await moveToCategory.hover();
    const adoracao = page.getByRole("menuitemcheckbox", { name: "Adoração" });
    await expect(adoracao).toBeVisible();
    await adoracao.click();

    await chips.locator(".lj-category-chip", { hasText: "Adoração" }).click();
    await expect(page.locator(".cv-body")).toContainText("Louvor 1");
  });

  test("Tocar Todas inicia fila da categoria e oculta 00:00 / 00:00 no rodapé (#67)", async ({
    page,
    context,
  }) => {
    await mockNetwork(context);
    await page.goto("/");
    await page
      .locator('[data-testid="modules-ready"]')
      .waitFor({ state: "attached", timeout: 30_000 });
    await seedCustomVideos(page, 2);
    await openCustomVideos(page);

    // Todos os chips começam ativos: desmarca Adoração para filtrar apenas Louvores.
    await page.locator(".cv-chips .lj-category-chip", { hasText: "Adoração" }).click();
    await expect(page.locator(".cv-chips-play-all")).toContainText("(2)");
    await page.locator(".cv-chips-play-all").click();

    const player = page.locator(".player").first();
    await expect(player).toBeVisible({ timeout: 10_000 });
    await expect(player).toContainText(/Reproduzindo: Categoria Louvores 1\/2 - Louvor \d+/);
    const queueLabel = page.locator(".player__queue");
    await expect(queueLabel).toHaveAttribute("data-queue-index", "0");
    await expect(queueLabel).toHaveAttribute("data-queue-total", "2");

    // Vídeos online sem duração conhecida não devem exibir "00:00 / 00:00" no rodapé.
    await expect(page.locator(".footer")).not.toContainText("00:00 / 00:00");

    // Encerra a fila pelo botão de parar na barra da playlist.
    const mediaWindow = page.locator(".lj-window").filter({ has: page.locator(".media-body") });
    await expect(mediaWindow).toBeVisible({ timeout: 10_000 });
  });

  test("cabeçalho combina busca, Tocar Todas e Parar Projeção sem espaço vazio e Ribbon usa grade compacta de 2 linhas", async ({
    page,
    context,
  }) => {
    await mockNetwork(context);
    await page.goto("/");
    await page
      .locator('[data-testid="modules-ready"]')
      .waitFor({ state: "attached", timeout: 30_000 });
    await seedCustomVideos(page, 2);
    await openCustomVideos(page);

    // Ribbon contextual do módulo: remove Tocar Todas e Lista/Miniatura redundantes, e empilha URL + Parar.
    await expect(
      page.locator('[data-testid="ribbon-btn-custom_online_videos_play_all"]')
    ).toHaveCount(0);
    await expect(
      page.locator('[data-testid="ribbon-btn-custom_online_videos_toggle_view"]')
    ).toHaveCount(0);
    const settingsBtn = page.locator('[data-testid="ribbon-btn-custom_online_videos_settings"]');
    const settingsLabelMetrics = await settingsBtn.evaluate((btn) => {
      const label = btn.querySelector(".ribbon-btn-label");
      const range = document.createRange();
      range.selectNodeContents(label);
      const rects = [...range.getClientRects()];
      const btnRect = btn.getBoundingClientRect();
      const labelRect = label.getBoundingClientRect();
      return {
        lines: rects.length,
        fitsInsideBtn:
          labelRect.left >= btnRect.left - 0.5 && labelRect.right <= btnRect.right + 0.5,
      };
    });
    expect(settingsLabelMetrics).toEqual({ lines: 1, fitsInsideBtn: true });

    const stopRibbonTrack = page
      .locator('[data-testid="ribbon-btn-custom_online_videos_stop"]')
      .locator('xpath=ancestor::*[contains(@class, "ribbon-group-track--compact")]');
    await expect(stopRibbonTrack).toHaveCount(1);
    await expect(stopRibbonTrack).toHaveCSS("grid-template-rows", /\S+\s+\S+/);
    const gridRows = await stopRibbonTrack.evaluate((el) => el.style.gridTemplateRows);
    expect(gridRows).toBe("repeat(2, max-content)");

    // Parar Projeção no cabeçalho só aparece quando há projeção ativa.
    await expect(page.locator(".cv-header-stop")).toHaveCount(0);
    await expect(page.locator(".cv-header-actions .cv-chips-play-all")).toContainText("(3)");

    // Busca no cabeçalho filtra vídeos e atualiza a contagem de Tocar Todas.
    const searchInput = page.locator(".cv-search-input");
    await searchInput.fill("Adoração");
    await expect(page.locator(".cv-grid-card")).toHaveCount(1);
    await expect(page.locator(".cv-chips-play-all")).toContainText("(1)");
    await page.locator(".cv-search-clear").click();
    await expect(page.locator(".cv-grid-card")).toHaveCount(3);

    // Ao iniciar projeção de um vídeo, Parar Projeção aparece ao lado de Tocar Todas e encerra ao clicar.
    await page.locator(".cv-grid-card").first().click();
    const stopHeaderBtn = page.locator(".cv-header-actions .cv-header-stop");
    await expect(stopHeaderBtn).toBeVisible({ timeout: 10_000 });
    const [stopBox, playAllBox] = await Promise.all([
      stopHeaderBtn.boundingBox(),
      page.locator(".cv-header-actions .cv-chips-play-all").boundingBox(),
    ]);
    expect(stopBox).toBeTruthy();
    expect(playAllBox).toBeTruthy();
    expect(Math.abs(stopBox.y - playAllBox.y)).toBeLessThan(8);
    expect(playAllBox.x - (stopBox.x + stopBox.width)).toBeLessThan(24);

    // Em modo web o modal de mídia centraliza sobre a tela; aciona o clique do botão do cabeçalho diretamente.
    await stopHeaderBtn.evaluate((el) => el.click());
    await expect(page.locator(".cv-header-stop")).toHaveCount(0);

    // Tentar adicionar um vídeo com o mesmo ID do YouTube (ex.: youtu.be) não duplica a lista.
    await page.locator('[data-testid="ribbon-btn-custom_online_videos_add"]').click();
    const dialog = page.getByRole("dialog", { name: "Novo Vídeo" });
    await expect(dialog).toBeVisible();
    await dialog
      .getByPlaceholder("https://www.youtube.com/watch?v=...")
      .fill("https://youtu.be/kJQP7kiw5Fk");
    await dialog.getByRole("button", { name: "Salvar" }).click();

    await expect(page.getByText("Este vídeo já está na sua lista.")).toBeVisible();
    await page.locator(".alert-btn").click();
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.locator(".cv-grid-card")).toHaveCount(3);
  });

  test("modo Lista / Miniaturas em Configurações altera Meus Vídeos Online e Vídeos On-line", async ({
    page,
    context,
  }) => {
    await mockNetwork(context);
    await page.goto("/");
    await page
      .locator('[data-testid="modules-ready"]')
      .waitFor({ state: "attached", timeout: 30_000 });
    await seedCustomVideos(page, 2);
    await openCustomVideos(page);

    await expect(page.locator(".cv-grid")).toBeVisible();

    // Abre Configurações pelo botão do próprio módulo para ir direto à aba Vídeos On-line.
    await page.locator('[data-testid="ribbon-btn-custom_online_videos_settings"]').click();
    await expect(page.locator("#opt-sec-videos")).toBeVisible({ timeout: 10_000 });

    await page.locator("#opt-videos-view-mode").click();
    await page.locator(".lj-select__item").filter({ hasText: "Lista" }).click();
    await page.locator(".app-menu-back").click();

    await expect(page.locator(".cv-list")).toBeVisible();
    await expect(page.locator(".cv-list-item")).toHaveCount(3);

    // Vídeos On-line também passa a exibir cards em modo lista.
    await page.locator("#ribbon-tab-collections").click();
    await page.locator('[data-testid="ribbon-btn-online_videos"]').click();
    await expect(page.locator(".ov-list")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".ov-card--list")).toHaveCount(1);
  });
});

test("Tocar todas desta categoria enfileira a categoria e mostra próximo/anterior", async ({
  page,
  context,
}) => {
  await mockNetwork(context);
  await page.goto("/");
  await page
    .locator('[data-testid="modules-ready"]')
    .waitFor({ state: "attached", timeout: 30_000 });
  await seedCustomVideos(page, 3);
  await openCustomVideos(page);

  const chip = page.locator(".cv-chips .lj-category-chip", { hasText: "Louvores" });
  await chip.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Tocar todas desta categoria" }).click();

  const player = page.locator(".player").first();
  await expect(player).toBeVisible({ timeout: 15_000 });
  await expect(player).toContainText(/Reproduzindo: Categoria Louvores 1\/3 - Louvor \d+/);

  await expect(page.locator(".playlist-bar")).toHaveCount(0);
  const queueLabel = page.locator(".player__queue");
  await expect(queueLabel).toContainText(/Reproduzindo: Categoria Louvores 1\/3 - Louvor \d+/);
  await expect(queueLabel).toHaveAttribute("data-queue-index", "0");
  await expect(queueLabel).toHaveAttribute("data-queue-total", "3");
  const next = page.locator('.player-controls button[aria-label="Próximo item"]').first();
  await expect(next).toBeVisible();
  await expect(next).toBeEnabled();
  await next.click();
  await expect(queueLabel).toHaveAttribute("data-queue-index", "1");

  // Minimiza a janela de mídia: a barra principal do rodapé assume a fila,
  // sem a barra extra de playlist acima.
  await page.evaluate(async () => {
    const { default: Media } = await import("/src/composables/useMedia.ts");
    Media.minimize();
  });
  const mainPlayer = page.locator(".footer .player");
  await expect(mainPlayer).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".playlist-bar")).toHaveCount(0);
  await expect(mainPlayer.locator(".player-title")).toContainText(
    /Reproduzindo: Categoria Louvores 2\/3 - Louvor \d+/
  );
  await expect(mainPlayer).toHaveAttribute("data-queue-index", "1");
  await expect(mainPlayer).toHaveAttribute("data-queue-total", "3");

  const mainNext = mainPlayer.getByRole("button", { name: "Próximo item" });
  await expect(mainNext).toBeVisible();
  await mainNext.click();
  await expect(page.locator(".player__queue")).toHaveAttribute("data-queue-index", "2");
});
