import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
import posthogRollupPlugin from "@posthog/rollup-plugin";
import path from "path";
import { createRequire } from "module";
import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { KEYS_LS } from "./src/constants/LocalStorageKeys";
import { normalizeAppVersion } from "./src/helpers/AppVersion.js";

const require_ = createRequire(import.meta.url);
const { version: packageVersion } = require_("./package.json");
const { version: posthogSdkPackageVersion } = require_("posthog-js/package.json");

const { dbCachePattern, mediaCachePattern } = require_("./config/swDbRoute.cjs");
const { installPwaRecovery } = require_("./config/pwaRecovery.cjs");

// https://vitejs.dev/config/
export default async ({ mode }) => {
  // -----------------------------------------------------------------------
  // Domínios base compartilhados (fonte única: config/cspDomains.cjs)
  // -----------------------------------------------------------------------
  const { DOMAINS, DOMAINS_CSP } = require_("./config/cspDomains.cjs");

  // Load app-level env vars to node-level env vars. The package version is the
  // canonical fallback for web/PWA deploys, which do not have Electron's
  // updater API available at runtime.
  const loadedEnv = loadEnv(mode, process.cwd());
  const appVersion =
    normalizeAppVersion(process.env.VITE_APP_VERSION || loadedEnv.VITE_APP_VERSION) ||
    normalizeAppVersion(packageVersion);
  if (!appVersion) throw new Error("package.json precisa de uma versão SemVer válida.");
  // O singleton do posthog-js não expõe a versão da biblioteca em runtime.
  // Injeta a versão exata do pacote no bundle para que o diagnóstico e os
  // eventos identifiquem a combinação que realmente foi distribuída.
  const posthogSdkVersion = String(
    process.env.VITE_POSTHOG_SDK_VERSION ||
      loadedEnv.VITE_POSTHOG_SDK_VERSION ||
      posthogSdkPackageVersion ||
      "unknown"
  );
  // Variáveis explícitas de processo/CLI prevalecem sobre `.env` local.
  process.env = {
    ...loadedEnv,
    ...process.env,
    VITE_APP_VERSION: appVersion,
    VITE_POSTHOG_SDK_VERSION: posthogSdkVersion,
  };

  // Detectar target: "desktop" (Electron) ou "web" (padrão PWA)
  const isDesktop = process.env.VITE_TARGET === "desktop";
  const appBuildId = randomUUID();
  let appCommit = "unknown";
  try {
    appCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      timeout: 1000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    /* source archives have no Git metadata */
  }
  const webBuildId = appBuildId;
  const recoveryScript = `(${installPwaRecovery.toString()})(${JSON.stringify({
    scope: process.env.VITE_BASE_URL || "/",
    build: webBuildId,
    storageKey: KEYS_LS.PWA_RECOVERY_STATE,
    startupWaitMs: 2500,
  })});`;
  const recoveryHash = createHash("sha256").update(recoveryScript).digest("base64");
  const posthogApiKey = process.env.POSTHOG_API_KEY;
  const posthogProjectId = process.env.POSTHOG_PROJECT_ID;

  // URLs da API para CSP (derivadas de VITE_URL_API)
  const apiUrl = (process.env.VITE_URL_API || "").replace(/\/$/, "");
  const apiUrlFallback = (process.env.VITE_URL_API_FALLBACK || "").replace(/\/$/, "");
  const apiOrigins = [apiUrl, apiUrlFallback].filter(Boolean).join(" ");

  function buildCspMeta() {
    const api = DOMAINS.API.join(" ");
    // A origem vinda do ambiente vale para capa e áudio tanto quanto para o
    // banco: um deploy apontado para outro host serve os três do mesmo lugar.
    const cspApi = apiOrigins ? ` ${apiOrigins} ${api}` : api;

    return (
      `<meta http-equiv="Content-Security-Policy" content="` +
      `default-src 'self';` +
      ` script-src 'self' blob: ${DOMAINS_CSP.SCRIPT} 'wasm-unsafe-eval' 'sha256-${recoveryHash}';` +
      ` style-src 'self' 'unsafe-inline' ${DOMAINS_CSP.STYLE};` +
      ` font-src 'self' data: ${DOMAINS_CSP.FONT};` +
      ` img-src 'self' blob: data: ${cspApi} ${DOMAINS_CSP.IMG};` +
      ` media-src 'self' blob: ${cspApi} ${DOMAINS_CSP.MEDIA};` +
      ` connect-src 'self' blob: ${cspApi} http://localhost:* ws://localhost:* ${DOMAINS_CSP.CONNECT};` +
      ` worker-src 'self' blob: ${DOMAINS_CSP.WORKER};` +
      ` frame-src ${DOMAINS_CSP.FRAME};` +
      `">`
    );
  }

  const cspMeta = buildCspMeta();

  // Plugins base — sempre incluídos
  const plugins = [
    vue(),
    {
      name: "louvorja-build-identity",
      apply: "build",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "app-build.json",
          source: JSON.stringify({ version: 1, id: appBuildId, commit: appCommit }),
        });
      },
    },
    // No desktop (Electron), CSP é gerenciado via session.webRequest no
    // main process, com política relaxada para janelas de projeção de vídeo
    // (YouTube IFrame Player API precisa de 'unsafe-inline' no script-src).
    ...(isDesktop
      ? []
      : [
          {
            name: "louvorja-csp-prod",
            apply: "build",
            transformIndexHtml(html) {
              return html.replace(
                "<!--CSP_PROD-->",
                `${cspMeta}<meta name="louvorja-build" content="${webBuildId}"><script>${recoveryScript}</script>`
              );
            },
          },
        ]),
  ];

  // O plugin injeta a associação entre o bundle e seus source maps e os
  // envia ao PostHog. Sem as duas credenciais ele não é carregado: builds
  // locais, forks e PRs continuam sem depender da conta de observabilidade.
  if (posthogApiKey && posthogProjectId) {
    plugins.push(
      posthogRollupPlugin({
        personalApiKey: posthogApiKey,
        projectId: posthogProjectId,
        host: process.env.POSTHOG_HOST || process.env.VITE_POSTHOG_HOST,
        sourcemaps: {
          enabled: true,
          releaseName: "louvorja-violin",
          releaseVersion: appVersion || process.env.GITHUB_SHA || "local",
          deleteAfterUpload: true,
        },
      })
    );
  }

  // Bundle visualizer — só sob ANALYZE=1; o relatório pesa ~1 MB e iria no pacote
  if (process.env.ANALYZE) {
    const { visualizer } = await import("rollup-plugin-visualizer");
    plugins.push(
      visualizer({
        filename: "dist/stats.html",
        open: false,
        gzipSize: true,
        brotliSize: true,
      })
    );
  }

  // VitePWA só para target web — no Electron o protocolo file:// não suporta Service Workers
  if (!isDesktop) {
    const dbUrl = process.env.VITE_URL_API
      ? `${process.env.VITE_URL_API}${process.env.VITE_PATH_JSON_DB || "/json_db"}`
      : (process.env.VITE_URL_DATABASE ?? "");
    const filesUrl = process.env.VITE_URL_API
      ? `${process.env.VITE_URL_API}${process.env.VITE_PATH_FILES || "/file"}`
      : (process.env.VITE_URL_FILES ?? "");

    // O catálogo aponta a mídia para a API ou direto para o armazenamento: as
    // duas origens são o mesmo acervo e caem nas mesmas rotas de cache.
    const mediaOrigins = filesUrl ? [filesUrl, ...DOMAINS.FILES] : [];

    // Runtime caching: DB JSONs (stale-while-revalidate) + mídia (cache-first 30 dias).
    // Quando VITE_URL_* está definido, usa padrão preciso de URL; caso contrário, cai
    // em padrão por extensão (amplo mas seguro para este app de apresentação).
    const runtimeCaching = [
      // JSONs do banco — serve do cache enquanto atualiza em background (menos o `config`)
      ...(dbUrl
        ? [
            {
              urlPattern: dbCachePattern(dbUrl),
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "louvorja-db",
                expiration: { maxEntries: 100, maxAgeSeconds: 7 * 24 * 3600 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ]
        : []),
      // Áudio (mp3, ogg, opus, m4a, aac, wav, flac; o catálogo atual é .opus) — cache-first.
      // Este cache e o de imagens são o acervo baixado: "Baixar álbum" grava aqui
      // (helpers/WebFileStore.ts). Por isso NÃO têm `expiration`, nem por data nem
      // por quantidade. O fetch do download passa por esta rota, o plugin de
      // expiração registra cada URL e apaga as mais antigas acima do limite: com
      // `maxEntries` o acervo de milhares de arquivos nunca ficava completo e os
      // álbuns voltavam a "não baixado" sozinhos. Sem limite, resposta opaca
      // (status 0) também não entra: o Chrome cobra ~7MB de cota por cada uma, e
      // toda capa vista em <img> viraria uma. `rangeRequests` é obrigatório: o
      // <audio> pede `Range: bytes=0-`, e sem fatiar a resposta do cache o Chrome
      // Android não consegue tocar nem pular dentro do áudio offline.
      {
        urlPattern: mediaCachePattern(mediaOrigins, [
          "mp3",
          "ogg",
          "opus",
          "m4a",
          "aac",
          "wav",
          "flac",
        ]),
        handler: "CacheFirst",
        options: {
          cacheName: "louvorja-audio",
          cacheableResponse: { statuses: [200] },
          rangeRequests: true,
          matchOptions: { ignoreVary: true },
        },
      },
      // Imagens externas — cache-first (sem expiração, pelo mesmo motivo do áudio)
      {
        urlPattern: mediaCachePattern(mediaOrigins, ["jpg", "jpeg", "png", "webp", "gif"]),
        handler: "CacheFirst",
        options: {
          cacheName: "louvorja-images",
          cacheableResponse: { statuses: [200] },
          matchOptions: { ignoreVary: true },
        },
      },
      // Conversor de HEIC — guardado no primeiro uso, e não antes. Fica fora do
      // precache (ver `globIgnores`), então quem nunca importou foto de iPhone
      // não baixa os 3MB; quem importou uma vez continua conseguindo offline.
      {
        urlPattern: /\/assets\/heic-to-[^/]*\.js$/,
        handler: "CacheFirst",
        options: {
          cacheName: "louvorja-heic",
          expiration: { maxEntries: 2, maxAgeSeconds: 90 * 24 * 3600 },
          cacheableResponse: { statuses: [0, 200] },
        },
      },
      // Decodificador de Opus — mesmo raciocínio do HEIC: são 4MB que só o
      // Safari usa, e só ao tocar um .opus.
      {
        urlPattern: /\/assets\/opus-decoder-[^/]*\.js$/,
        handler: "CacheFirst",
        options: {
          cacheName: "louvorja-opus-decoder",
          expiration: { maxEntries: 2, maxAgeSeconds: 90 * 24 * 3600 },
          cacheableResponse: { statuses: [0, 200] },
        },
      },
    ];

    // Dev web: só a rota do OPFS, sem o cache do Workbox, para guardar e servir
    // arquivos como o PWA publicado. Fora do build, nada disso entra no pacote.
    const devSwPath = `${process.env.VITE_BASE_URL ?? "/"}opfs-dev-sw.js`;
    plugins.push({
      name: "louvorja-dev-opfs-sw",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.split("?")[0] !== devSwPath) return next();
          res.setHeader("Content-Type", "text/javascript");
          res.setHeader("Cache-Control", "no-cache");
          res.end(
            [
              'self.addEventListener("install", () => self.skipWaiting());',
              'self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));',
              'importScripts("opfs-sw.js");',
            ].join("\n")
          );
        });
      },
    });

    plugins.push(
      VitePWA({
        // Ativa o SW também para clientes legados. O documento só recarrega
        // após a guarda de atividade em usePwaUpdates; não importar o client virtual.
        registerType: "autoUpdate",
        injectRegister: false,
        devOptions: {
          enabled: true,
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          // O Workbox só escuta SKIP_WAITING sem `skipWaiting`; a página envia ao aplicar.
          importScripts: ["sw-skip-waiting.js", "opfs-sw.js"],
          globPatterns: ["**/*.{html,js,css,svg,png,woff,woff2}", "app-build.json"],
          // O conversor de HEIC passa dos 2MiB que o workbox aceita precachear,
          // e o build falha por isso em vez de apenas avisar. Subir o limite
          // seria a correção errada: ele empurraria 3MB para o primeiro acesso
          // de todo mundo, quando o arquivo só interessa a quem importa foto de
          // iPhone. Fora do precache, ele desce sob demanda e o
          // `runtimeCaching` acima o guarda a partir daí.
          globIgnores: ["**/heic-to-*.js", "**/opus-decoder-*.js"],
          runtimeCaching,
        },
        manifest: {
          name: "LouvorJA Violin",
          short_name: "LouvorJA Violin",
          description: "Software de músicas para Louvor e Adoração",
          start_url: process.env.VITE_BASE_URL ?? "/",
          display: "standalone",
          background_color: "#000000",
          theme_color: "#000000",
          // Chrome/ChromeOS desktop: "Abrir com" LouvorJA para músicas .slja e liturgias .llja.
          file_handlers: [
            {
              action: process.env.VITE_BASE_URL ?? "/",
              accept: { "application/zip": [".slja", ".llja"] },
            },
          ],
          icons: [
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-16x16.png",
              sizes: "16x16",
              type: "image/png",
            },
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-32x32.png",
              sizes: "32x32",
              type: "image/png",
            },
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-144x144.png",
              sizes: "144x144",
              type: "image/png",
            },
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-152x152.png",
              sizes: "152x152",
              type: "image/png",
            },
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-180x180.png",
              sizes: "180x180",
              type: "image/png",
            },
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-192x192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: (process.env.VITE_BASE_URL ?? "/") + "ico/favicon-512x512.png",
              sizes: "512x512",
              type: "image/png",
            },
          ],
        },
      })
    );
  }

  return defineConfig({
    // No Electron, base deve ser "./" para que assets relativos funcionem via file://
    // No web/PWA, usa VITE_BASE_URL ou "/" como padrão
    base: isDesktop ? "./" : (process.env.VITE_BASE_URL ?? "/"),

    // Os plugins entram no hash das dependências pré-empacotadas: com uma pasta só,
    // `npm run dev` e `electron:dev` se apagariam o cache a cada partida.
    cacheDir: isDesktop ? "node_modules/.vite" : "node_modules/.vite-web",

    plugins,

    define: {
      "process.env": {},
      "import.meta.env.VITE_APP_BUILD": JSON.stringify(appBuildId),
      "import.meta.env.VITE_APP_COMMIT": JSON.stringify(appCommit),
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
    },
    optimizeDeps: {
      include: ["jszip"],
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
        "@components": path.resolve(__dirname, "src/components"),
        "@constants": path.resolve(__dirname, "src/constants"),
        "@helpers": path.resolve(__dirname, "src/helpers"),
        "@lang": path.resolve(__dirname, "src/lang"),
        "@layout": path.resolve(__dirname, "src/layout"),
        "@modules": path.resolve(__dirname, "src/modules"),
        "@root": path.resolve(__dirname),
        "@store": path.resolve(__dirname, "src/store"),
        "@views": path.resolve(__dirname, "src/views"),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const emNodeModules = id.includes("node_modules");

            if (emNodeModules) {
              // O registro de ícones é usado pelo LjIcon, mas era arrastado para
              // `modules-manifests` por ele compartilhar o grafo do Shell. Em
              // máquinas lentas isso adicionava centenas de KB de parse/execução
              // ao carregamento de todos os metadados da Ribbon. Isolado, fica
              // cacheável e não bloqueia a avaliação dos manifests.
              if (/[\\/]node_modules[\\/]@tabler[\\/]icons-vue[\\/]/.test(id)) {
                return "vendor-tabler-icons";
              }
              // i18n antes de vue: "vue-i18n" também casaria a regra do core.
              // Muda só com novas traduções.
              if (/[\\/]node_modules[\\/]@?vue-i18n|[\\/]node_modules[\\/]vue-i18n[\\/]/.test(id)) {
                return "vendor-i18n";
              }
              // Framework core — raramente muda, longa vida no cache do browser
              if (/[\\/]node_modules[\\/](vue|vue-router|pinia)[\\/]/.test(id)) return "vendor-vue";
              // Busca full-text
              if (/[\\/]node_modules[\\/]fuse\.js[\\/]/.test(id)) return "vendor-fuse";
              // Decodificador de Opus em WASM (só o iOS precisa). O nome fixo é o
              // que deixa `globIgnores` e o `runtimeCaching` o reconhecerem.
              if (
                /[\\/]node_modules[\\/](ogg-opus-decoder|opus-decoder|codec-parser|@wasm-audio-decoders|@eshaz[\\/]web-worker|simple-yenc)[\\/]/.test(
                  id
                )
              ) {
                return "opus-decoder";
              }
              // Reka UI — o headless por trás dos primitivos
              if (/[\\/]node_modules[\\/]reka-ui[\\/]/.test(id)) return "vendor-reka";
              return;
            }

            // Manifestos são metadados do menu e são carregados juntos pelo
            // ModuleManager. Mantê-los em um chunk compartilhado evita 37
            // requisições no boot sem trazer as traduções dos módulos.
            if (/[\\/]src[\\/]modules[\\/][^\\/]+[\\/]manifest\.ts$/.test(id)) {
              return "modules-manifests";
            }
          },
        },
      },
    },
    server: {
      port: 5002,
    },
    /* remove the need to specify .vue files https://vitejs.dev/config/#resolve-extensions
  resolve: {
    extensions: [
      '.js',
      '.json',
      '.jsx',
      '.mjs',
      '.ts',
      '.tsx',
      '.vue',
    ]
  },
  */
  });
};
