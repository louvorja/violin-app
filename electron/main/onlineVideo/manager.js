"use strict";

const fs = require("fs-extra");
const nodeFs = require("fs");
const path = require("path");
const { performance } = require("node:perf_hooks");
const { createStore } = require("./store.js");
const runner = require("./runner.js");
const collections = require("./collections.js");
const { createLinkCache } = require("./linkCache.js");
const progressive = require("./progressive.js");
const { isVideoId } = require("./ids.js");
const { TOOL_FAILURES } = require("./tools.js");
const { WorkPriority, canStartWork } = require("../presentationAdmission.js");
const { ensureCollectionDirectory } = require("../sharedCollectionDirs.js");
const { publishCollectionFile } = require("../collectionPublication.js");

const { OnlineVideoError, clampHeight, needsFreshTool } = runner;

const URL_PREFIX = "louvorja://onlinevideo/";
/** O vídeo que ainda está sendo baixado, servido do arquivo que vai crescendo. */
const STREAM_PREFIX = "louvorja://onlinestream/";
/** Uma sessão pronta guarda as trilhas por este tempo: o <video> pausado pode voltar a pedir dados. */
const SESSION_IDLE_MS = 30 * 60 * 1000;
const DEFAULT_MAX_BYTES = 6 * 1024 ** 3;
/** Abaixo disso um vídeo de 1080p pode encher o disco no meio do culto. */
const MIN_FREE_BYTES = 1024 ** 3;
const REFRESH_COOLDOWN_MS = 60 * 60 * 1000;
const PROGRESS_INTERVAL_MS = 250;
/** Não prenda o diálogo de apagar cache se um processo externo ignorar o abort. */
const CANCEL_SETTLE_MS = 10_000;
/** O CDN pode recusar uma URL específica; depois disso o próximo play tenta o direto de novo. */
const DIRECT_BLOCK_TTL_MS = 5 * 60 * 1000;
/** Tempo para o primeiro pedaço das duas trilhas confirmar que a URL direta vale. */
const DIRECT_PREFLIGHT_TIMEOUT_MS = 15_000;
const STREAM_FAILURE_TTL_MS = 5 * 60 * 1000;
const STREAM_FAILURE_KINDS = new Set([
  "age", "bot", "disk", "forbidden", "format", "geo", "live", "network", "private", "tool", "unavailable", "unknown",
]);
/**
 * A barra é uma só para o operador, mas o trabalho tem fases que recomeçam do
 * zero (cada ferramenta baixada, depois o vídeo). Na primeira vez as ferramentas
 * ocupam os primeiros 25% — 12 para o yt-dlp, o resto para o ffmpeg — e o vídeo
 * o restante; com as ferramentas já instaladas, o vídeo usa a barra inteira.
 */
const TOOLS_SHARE = 25;
const YTDLP_SHARE = 8;
const FFMPEG_SHARE = 9;
const POT_SHARE = TOOLS_SHARE - YTDLP_SHARE - FFMPEG_SHARE;
async function defaultFreeBytes(dir) {
  try {
    await fs.ensureDir(dir);
    const s = await nodeFs.promises.statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

function urlFor(id) {
  return `${URL_PREFIX}${id}.mp4`;
}

function streamUrlFor(id, kind) {
  return `${STREAM_PREFIX}${id}/${kind}`;
}

function waitForFirstData(promise, timeoutMs, signal) {
  if (signal?.aborted) return Promise.reject(new OnlineVideoError("cancelled", "Cancelado"));
  return new Promise((resolve, reject) => {
    let done = false;
    let timer = null;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => finish(reject, new OnlineVideoError("cancelled", "Cancelado"));
    timer = setTimeout(
      () => finish(reject, new OnlineVideoError("network", "Primeiro pedaço do vídeo não chegou")),
      timeoutMs
    );
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then((value) => finish(resolve, value), (error) => finish(reject, error));
  });
}

const FAILED_TOOLS = ["yt-dlp", "ffmpeg", "pot"];

/** Qual ferramenta e por quê, em códigos fechados: a mensagem (com caminhos) não sai do main. */
function toolFailureDiagnostic(error) {
  if (!(error instanceof OnlineVideoError) || error.kind !== "tool") return null;
  const out = {};
  if (TOOL_FAILURES.includes(error.toolFailure)) out.tool_failure = error.toolFailure;
  if (FAILED_TOOLS.includes(error.tool)) out.failed_tool = error.tool;
  return Object.keys(out).length ? out : null;
}

function fail(error, diagnostic) {
  const kind = error instanceof OnlineVideoError ? error.kind : "unknown";
  const status = Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus <= 599 ? error.httpStatus : undefined;
  const toolInfo = toolFailureDiagnostic(error);
  const detail = toolInfo ? { ...(diagnostic || {}), ...toolInfo } : diagnostic;
  return { ok: false, error: { kind, message: error?.message || String(error), ...(status ? { http_status: status } : {}) },
    ...(detail ? { diagnostic: detail } : {}) };
}

async function settleCancelled(promises) {
  if (!promises.length) return;
  let timer;
  try {
    await Promise.race([
      Promise.allSettled(promises),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new OnlineVideoError("busy", "O download não encerrou a tempo de limpar o cache")),
          CANCEL_SETTLE_MS
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Coordena o download de vídeos do YouTube para o cache local.
 *
 * A projeção, o áudio e às vezes o OBS já disputam a CPU e a rede da máquina, e
 * dois vídeos de 1080p em paralelo demorariam o dobro cada um. Por isso cada raia
 * roda uma transferência por vez — mas são duas raias: o que o operador pede para
 * projetar agora (`foreground`) nunca espera atrás de um pré-download longo
 * (`background`), que só disputa a rede com ele pelo tempo que durar.
 *
 * @param {object} cfg
 * @param {string} cfg.dir             pasta do cache de vídeos
 * @param {string} cfg.workDir         pasta privada de downloads, trilhas e conversão
 * @param {ReturnType<typeof import("./tools.js").createTools>} cfg.tools
 * @param {number} [cfg.refreshCooldownMs]  intervalo mínimo entre renovações do yt-dlp (padrão: 1 h)
 */
function createManager(cfg) {
  const {
    dir,
    workDir,
    shared = false,
    canWrite = () => true,
    canMaintain = () => true,
    tools,
    run = runner.run,
    resolve = runner.resolveStreams,
    listCollection = collections.listCollection,
    mux = runner.muxCopy,
    openSession = progressive.openSession,
    fetchRange,
    maxBytes = DEFAULT_MAX_BYTES,
    freeBytes = defaultFreeBytes,
    jsRuntime = () => undefined,
    /** Arquivo de cookies da conta do YouTube, quando o operador entrou nela. */
    cookies = () => undefined,
    now = Date.now,
    monotonicNow = () => performance.now(),
    refreshCooldownMs = REFRESH_COOLDOWN_MS,
    directPreflight = true,
    onStreamFailure = () => {},
    presentationActive: initialPresentationActive = false,
  } = cfg;
  let presentationActive = initialPresentationActive === true;

  const store = createStore(dir, { workDir, shared, canWrite, canMaintain });
  const cacheDir = path.join(workDir, ".ytdlp-cache");
  /** IDs cujo caminho direto tomou 403 recentemente: o próximo pedido vai direto ao yt-dlp. */
  const directBlocks = new Map();
  /** Janela após o YouTube barrar o caminho direto como robô: evita repetir a falha em todo vídeo. */
  let botFallbackUntil = 0;
  /** @type {Map<string, any>} */
  const jobs = new Map();
  /** Pedidos de URL direta em andamento (tocar já, sem baixar). */
  const resolutions = new Map();
  /** Links resolvidos antes do play, e o bloqueio "não é um robô" (ver linkCache.js). */
  const prefetched = createLinkCache({ now });
  /** Vídeos tocando enquanto baixam, por ID: as trilhas em disco de que as janelas leem. */
  const sessions = new Map();
  /** Descartes já retirados de `sessions`, mas que ainda podem apagar a pasta compartilhada. */
  const disposingSessions = new Map();
  /** Limpeza em curso: novos pedidos esperam para não terem o arquivo recém-criado apagado. */
  let clearing = null;
  let clearGeneration = 0;
  /** Remoções em curso por vídeo: novo pedido do mesmo ID só começa após a fronteira destrutiva. */
  const removals = new Map();
  const removalGenerations = new Map();
  const streamDir = path.join(workDir, ".stream");
  async function availableBytes() {
    if (canWrite()) await ensureCollectionDirectory(dir, { shared });
    const roots = canWrite() ? [dir, workDir] : [workDir];
    const values = await Promise.all([...new Set(roots)].map((root) => freeBytes(root)));
    const known = values.filter((value) => value != null);
    return known.length ? Math.min(...known) : null;
  }
  let sessionSweep = null;
  const lanes = {
    foreground: { running: 0, waiters: [] },
    background: { running: 0, waiters: [] },
  };
  let lastRefreshAt = -Infinity;

  /** Argumentos do provedor de PO token, quando ele está instalado. */
  function potArgs(paths) {
    return paths?.pot
      ? {
          pluginDir: paths.pluginDir,
          potCli: paths.pot,
          potCacheDir: paths.potCacheDir,
        }
      : {};
  }

  /** Percentual dentro da fatia de ferramentas (0–25), para o cartão e o prepare. */
  function toolsPercent(tool, raw) {
    if (tool === "ffmpeg") return Math.round(YTDLP_SHARE + (raw * FFMPEG_SHARE) / 100);
    if (tool === "pot") {
      return Math.round(YTDLP_SHARE + FFMPEG_SHARE + (raw * POT_SHARE) / 100);
    }
    return Math.round((raw * YTDLP_SHARE) / 100);
  }

  /** Vídeos tocando enquanto baixam: não usam as raias, mas contam como transferência em curso. */
  let streaming = 0;
  /** Um único erro recente, sem ID, URL, mensagem ou caminho, para o diagnóstico de incidentes. */
  let lastStreamFailure = null;

  function isDirectBlocked(id) {
    const until = directBlocks.get(id);
    if (!until) return false;
    if (now() < until) return true;
    directBlocks.delete(id);
    return false;
  }

  function blockDirect(id) {
    directBlocks.set(id, now() + DIRECT_BLOCK_TTL_MS);
  }

  function isBotFallbackActive() {
    return now() < botFallbackUntil;
  }

  const timeBucket = (ms) => {
    if (!Number.isFinite(ms)) return "unknown";
    const age = Math.max(0, ms);
    if (age < 10_000) return "lt_10s";
    if (age < 60_000) return "10s_1m";
    if (age < 5 * 60_000) return "1m_5m";
    return "gte_5m";
  };

  function recordStreamFailure(job, error) {
    if (!job.links || !(job.played || job.streamingMode) || job.controller.signal.aborted || error?.kind === "cancelled") return;
    const tracks = job.session?.tracks;
    const track = tracks?.video?.error === error ? "video" : tracks?.audio?.error === error ? "audio" : "unknown";
    const phase = job.session
      ? (job.phase === "finalizing" ? "finalizing" : "downloading")
      : "opening";
    const kind = error instanceof OnlineVideoError && STREAM_FAILURE_KINDS.has(error.kind) ? error.kind : "unknown";
    lastStreamFailure = {
      kind,
      track,
      phase,
      elapsed_bucket: timeBucket(now() - job.startedAt),
      occurredAt: now(),
    };
    if (job.streamDelivered && !job.failureReported) {
      job.failureReported = true;
      try {
        onStreamFailure({ kind, track, phase, elapsed_bucket: lastStreamFailure.elapsed_bucket, age_bucket: "lt_10s" });
      } catch {
        // Observabilidade nunca altera o resultado do download.
      }
    }
  }

  function lastStreamFailureSnapshot() {
    if (!lastStreamFailure) return null;
    const { kind, track, phase, elapsed_bucket, occurredAt } = lastStreamFailure;
    if (now() - occurredAt >= STREAM_FAILURE_TTL_MS) {
      lastStreamFailure = null;
      return null;
    }
    return { kind, track, phase, elapsed_bucket, age_bucket: timeBucket(now() - occurredAt) };
  }

  const streamFence = (id) => ({ clear: clearGeneration, remove: removalGenerations.get(id) ?? 0 });
  const streamFenceCurrent = (id, fence) =>
    fence.clear === clearGeneration && fence.remove === (removalGenerations.get(id) ?? 0);
  const boundaryCancelled = () => fail(new OnlineVideoError("cancelled", "Cancelado"));

  const transfersRunning = () =>
    lanes.foreground.running + lanes.background.running + streaming + resolutions.size;

  function grant(waiter) {
    const { job } = waiter;
    job.waiter = null;
    job.holding = job.priority;
    lanes[job.holding].running++;
    waiter.resolve();
  }

  function drainLane(priority) {
    const lane = lanes[priority];
    if (!lane || lane.running >= 1) return;
    if (!canStartWork(priority === "background" ? WorkPriority.BACKGROUND : WorkPriority.INTERACTIVE,
      presentationActive)) return;
    const next = lane.waiters.shift();
    if (next) grant(next);
  }

  function acquire(job) {
    return new Promise((resolve, reject) => {
      const waiter = { job, resolve };
      if (lanes[job.priority].running < 1 &&
          canStartWork(job.priority === "background" ? WorkPriority.BACKGROUND : WorkPriority.INTERACTIVE,
            presentationActive)) {
        grant(waiter);
        return;
      }
      job.waiter = waiter;
      lanes[job.priority].waiters.push(waiter);
      job.controller.signal.addEventListener(
        "abort",
        () => {
          if (!job.waiter) return;
          for (const lane of Object.values(lanes)) {
            const i = lane.waiters.indexOf(waiter);
            if (i >= 0) lane.waiters.splice(i, 1);
          }
          job.waiter = null;
          reject(new OnlineVideoError("cancelled", "Download cancelado"));
        },
        { once: true }
      );
    });
  }

  function release(job) {
    if (job.bypass) {
      job.bypass = false;
      streaming--;
      return;
    }
    const lane = lanes[job.holding];
    lane.running--;
    drainLane(job.holding);
  }

  /**
   * O operador quer TOCAR um vídeo que só estava na fila de pré-download: ele sai da fila e
   * começa agora, sem ocupar raia (nada pode segurar o play, nem o fim de outro download).
   * Já contamos como transferência em curso, para a manutenção das ferramentas esperar.
   */
  function runNow(job) {
    const waiter = job.waiter;
    if (!waiter) return;
    for (const lane of Object.values(lanes)) {
      const i = lane.waiters.indexOf(waiter);
      if (i >= 0) lane.waiters.splice(i, 1);
    }
    job.waiter = null;
    job.priority = "foreground";
    job.bypass = true;
    job.streamingMode = true;
    streaming++;
    waiter.resolve();
  }

  /**
   * O operador pediu para projetar um vídeo que só estava numa fila de pré-download:
   * ele passa para a raia do que é urgente. Se já está baixando, segue como está.
   */
  function promote(job) {
    if (job.priority === "foreground") return;
    job.priority = "foreground";
    const waiter = job.waiter;
    if (!waiter) return;
    const queue = lanes.background.waiters;
    const i = queue.indexOf(waiter);
    if (i >= 0) queue.splice(i, 1);
    if (lanes.foreground.running < 1) grant(waiter);
    else lanes.foreground.waiters.push(waiter);
  }

  function setPresentationActive(active) {
    presentationActive = active === true;
    if (!presentationActive) drainLane("background");
  }

  function publish(job, payload, { force = false } = {}) {
    const t = now();
    // O retrato de incidente precisa da fase mais recente mesmo quando a UI
    // descarta uma amostra intermediária pelo throttle de progresso.
    if (typeof payload.phase === "string") job.phase = payload.phase;
    if (!force && t - job.lastEmit < PROGRESS_INTERVAL_MS) return;
    job.lastEmit = t;
    // A barra só sobe: uma nova tentativa ou a renovação do yt-dlp no meio do
    // caminho não a faz voltar atrás.
    if (typeof payload.percent === "number" && payload.phase !== "error") {
      job.best = Math.max(job.best, payload.percent);
      payload = { ...payload, percent: job.best };
    }
    // O retrato de diagnóstico é lido apenas quando o runtime-health já está
    // emitindo um incidente. Guardar a fase não cria IPC nem I/O.
    const evt = { id: job.id, ...payload };
    for (const listener of job.listeners) {
      try {
        listener(evt);
      } catch {
        /* ouvinte que já foi embora não derruba o download */
      }
    }
  }

  async function toolDiagnostic() {
    try {
      const info = await tools.info?.();
      return {
        ytdlp_version: typeof info?.ytdlpVersion === "string" && /^\d{4}\.\d{2}\.\d{2}[a-zA-Z0-9.+-]{0,30}$/.test(info.ytdlpVersion) ? info.ytdlpVersion : "unknown",
        tool_version_source: "installed_metadata",
        tools_ready: tools.ready(),
        pot_ready: info?.potReady === true,
        pot_version: typeof info?.potVersion === "string" && /^[\d.a-zA-Z+-]{1,40}$/.test(info.potVersion) ? info.potVersion : "unknown",
      };
    } catch { return { ytdlp_version: "unknown", tool_version_source: "unavailable" }; }
  }

  async function execute(job) {
    const { id, controller } = job;
    const signal = controller.signal;
    const startedAt = now();
    publish(job, { phase: "queued", percent: 0 }, { force: true });
    await acquire(job);
    try {
      job.diagnostic = { delivery_path: "download", failure_phase: "tools" };
      let toolPaths;
      const installedCore = !tools.ready();
      // O provedor de PO token também entra na instalação: sem ele os formatos
      // altos do YouTube respondem 403.
      let needsInstall = installedCore || tools.needsPot?.() === true;
      // Ferramentas de mídia (yt-dlp/ffmpeg) recém-instaladas ou pré-reparadas:
      // uma falha logo depois não se resolve reinstalando outra vez.
      let toolsFresh = installedCore;
      // Um ffmpeg corrompido ou barrado pelo antivírus depois de instalado passa
      // despercebido: sem ele o yt-dlp NÃO falha — cai para o melhor formato que já
      // vem inteiro (360p) e o telão sairia borrado sem nenhum aviso. Conferir custa
      // ~50 ms. (O yt-dlp quebrado, esse, falha alto e é tratado mais abaixo.)
      // Só o ffmpeg: apagar também o yt-dlp e o provedor por causa dele obrigava a
      // rebaixar tudo pela rede — num PC lento, minutos, e o pedido falhava no meio.
      if (!installedCore && !(await tools.ffmpegWorks())) {
        await tools.reset({ only: "ffmpeg" });
        needsInstall = true;
        toolsFresh = true;
      }
      const base = needsInstall ? TOOLS_SHARE : 0;
      /** Progresso do vídeo (0–99) na parte da barra que sobra depois das ferramentas. */
      const overall = (p) => Math.round(base + (p * (99 - base)) / 99);
      job.mapPercent = overall;

      if (needsInstall) {
        publish(job, { phase: "tools", percent: 0, phasePercent: 0 }, { force: true });
        toolPaths = await tools.ensure({
          signal,
          onProgress: (p) => {
            const raw = p.total ? Math.round((p.received / p.total) * 100) : 0;
            publish(job, {
              phase: "tools",
              tool: p.tool,
              percent: toolsPercent(p.tool, raw),
              phasePercent: raw,
            });
          },
        });
      } else {
        toolPaths = tools.paths();
      }

      const free = await availableBytes();
      if (free != null && free < MIN_FREE_BYTES) {
        throw new OnlineVideoError("disk", "Pouco espaço livre no disco");
      }

      const partial = store.partialDirFor(id);
      // Ferramentas recém-instaladas já passaram pela verificação do instalador:
      // uma falha logo depois não se resolve reinstalando de novo.
      let repaired = toolsFresh;
      let refreshed = false;
      let result;
      for (;;) {
        job.diagnostic = { ...job.diagnostic, ...await toolDiagnostic(), tool_refreshed: refreshed, tool_repaired: repaired && !toolsFresh };
        publish(job, { phase: "downloading", percent: overall(0), phasePercent: 0 }, { force: true });
        try {
          result = await fetchVideo(job, { toolPaths, partial, overall });
          break;
        } catch (error) {
          const kind = error instanceof OnlineVideoError ? error.kind : "unknown";
          // Binário corrompido ou barrado pelo antivírus. Um yt-dlp quebrado falha ao
          // subir (kind "tool"), mas um ffmpeg quebrado só aparece ao juntar as
          // trilhas, com o mesmo erro genérico de um yt-dlp desatualizado — daí a
          // conferência antes de gastar 37 MB renovando o que não era o problema.
          const brokenTools = kind === "tool" || (needsFreshTool(kind) && !(await tools.works()));
          // Trocar os binários com outro download usando-os quebraria os dois (no
          // Windows o .exe em uso nem é sobrescrito): a manutenção espera um momento
          // em que este seja o único, e este vídeo cai no aviso normal de falha.
          const alone = transfersRunning() === 1;
          if (brokenTools && !repaired && alone) {
            repaired = true;
            await tools.reset();
            publish(job, { phase: "tools", percent: 0, phasePercent: 0 }, { force: true });
            toolPaths = await tools.ensure({ signal });
            continue;
          }
          if (needsFreshTool(kind) && !installedCore && !refreshed && alone && now() - lastRefreshAt > refreshCooldownMs) {
            refreshed = true;
            lastRefreshAt = now();
            publish(job, { phase: "tools", tool: "yt-dlp", percent: 0, phasePercent: 0 }, { force: true });
            await tools.refreshYtdlp({ signal });
            continue;
          }
          throw error;
        }
      }

      publish(job, { phase: "finalizing", percent: 99 }, { force: true });
      // Alguns processos externos só percebem o abort depois de devolver o arquivo.
      // Nunca publique esse resultado depois de um cancelar/limpar o cache.
      if (signal.aborted) throw new OnlineVideoError("cancelled", "Download cancelado");
      return await deliver(job, partial, result, startedAt, needsInstall);
    } finally {
      release(job);
    }
  }

  /**
   * Traz o vídeo para `partial`. O caminho normal é o mesmo do "tocar já": o yt-dlp só descobre
   * os links diretos e o main baixa as trilhas UMA vez, para arquivos que as janelas já podem ler
   * enquanto o download segue — assim quem manda tocar no meio do pré-download não espera.
   * Só quando o vídeo não tem trilhas servidas direto (formatos em fragmentos) o yt-dlp baixa.
   */
  async function fetchVideo(job, { toolPaths, partial, overall }) {
    const { id, controller } = job;
    const signal = controller.signal;
    let directAttempt = 0;
    let botBlocked = isBotFallbackActive();

    // Uma URL assinada pode ser recusada por um edge mesmo com o vídeo válido.
    // Tenta o direto uma vez; se o CDN insistir no 403, bloqueia por um tempo e
    // vai direto ao yt-dlp completo (que re-resolve com o cliente dele).
    // Se o YouTube barrou a extração direta como robô, cai no yt-dlp completo com
    // clientes alternativos (web_embedded/mweb/web_safari/android_vr) que mantêm
    // 1080p via HLS/PO token em vez de cair para 360p ou rebaixar o yt-dlp.
    while (!isDirectBlocked(id) && !botBlocked) {
      job.diagnostic.failure_phase = "extraction";
      const links = await resolveLinks(id, { maxHeight: job.maxHeight });
      if (signal.aborted) throw new OnlineVideoError("cancelled", "Download cancelado");
      if (!links.ok) {
        if (links.error.kind === "forbidden") {
          if (directAttempt === 0) {
            directAttempt++;
            continue;
          }
          blockDirect(id);
          break;
        }
        if (links.error.kind === "bot") {
          botBlocked = true;
          break;
        }
        if (links.error.kind !== "format") {
          const error = new OnlineVideoError(links.error.kind, links.error.message);
          if (links.error.http_status) error.httpStatus = links.error.http_status;
          throw error;
        }
        break;
      }

      try {
        await assertRoomFor(links);
        await openJobSession(job, links);
        job.settleReady(true);
        return await assemble(job, partial);
      } catch (error) {
        const kind = error instanceof OnlineVideoError ? error.kind : "unknown";
        if (signal.aborted || kind === "cancelled" || kind === "disk") throw error;
        console.warn(
          "[onlineVideo] trilhas diretas falharam; tentando o download completo:",
          id,
          kind,
          error?.message
        );
        await disposeSession(id);
        job.session = null;
        job.links = null;
        job.settleReady(false);
        await fs.remove(partial);
        if (kind === "forbidden" && directAttempt === 0) {
          directAttempt++;
          continue;
        }
        if (kind === "forbidden") blockDirect(id);
        break;
      }
    }

    // Só formatos em fragmentos (ou trilhas diretas recusadas): o yt-dlp sabe
    // juntá-los e baixa com o cliente dele. Quem pedir para tocar enquanto ele
    // baixa acompanha o download (não há o que ler antes do fim).
    //
    // Quando o direto tomou 403, o 1080p de 116 MB é o pior dos mundos: o
    // operador já esperou por uma falha. O fallback cai para 720p; o próximo
    // play, se precisar, tenta o direto de novo depois da janela de bloqueio.
    const fallbackHeight =
      isDirectBlocked(id) && job.maxHeight > 720 ? 720 : job.maxHeight;
    job.settleReady(false);
    job.diagnostic.failure_phase = "ytdlp_download";
    job.diagnostic.delivery_path = "ytdlp_fallback";
    try {
      const downloaded = await run({
        tools: toolPaths,
        ...potArgs(toolPaths),
        ...(botBlocked ? { playerClient: runner.BOT_FALLBACK_PLAYER_CLIENT } : {}),
        id,
        outDir: partial,
        maxHeight: fallbackHeight,
        cacheDir,
        cookiesFile: cookies(),
        jsRuntime: jsRuntime(),
        signal,
        onProgress: (p) =>
          publish(job, {
            phase: "downloading",
            percent: overall(p.percent),
            phasePercent: p.percent,
            downloaded: p.downloaded,
            total: p.total,
            speed: p.speed,
            eta: p.eta,
          }),
      });
      if (botBlocked) botFallbackUntil = now() + runner.BOT_FALLBACK_TTL_MS;
      return downloaded;
    } catch (error) {
      if (botBlocked && error?.kind === "bot") botFallbackUntil = 0;
      throw error;
    }
  }

  /** Espaço para as duas trilhas mais a cópia juntada; sem os tamanhos, o mínimo de sempre. */
  async function assertRoomFor(links) {
    const sizes = [links.video.size, links.muxed ? 0 : links.audio.size];
    const needed = sizes.every((n) => n > 0) ? Math.max(MIN_FREE_BYTES, (sizes[0] + sizes[1]) * 2.2) : MIN_FREE_BYTES;
    const free = await availableBytes();
    if (free != null && free < needed) throw new OnlineVideoError("disk", "Pouco espaço livre no disco");
  }

  /** Abre as trilhas em disco de onde as janelas leem; o mesmo par de conexões serve a todas. */
  async function openJobSession(job, links) {
    job.diagnostic = { ...links.diagnostic, ...job.diagnostic, failure_phase: "cdn_download", delivery_path: "progressive" };
    const { id } = job;
    const disposing = disposingSessions.get(id);
    if (disposing) await disposing;
    if (job.controller.signal.aborted) throw new OnlineVideoError("cancelled", "Download cancelado");
    job.links = links;
    const session = await openSession({
      id,
      streams: links,
      dir: path.join(streamDir, id),
      fetchRange,
      now,
      onProgress: ({ have, total }) =>
        publish(job, {
          phase: "downloading",
          percent: job.mapPercent(total ? Math.round((have / total) * 95) : 0),
          phasePercent: total ? Math.round((have / total) * 100) : 0,
          downloaded: have,
          total,
        }),
    });
    job.session = session;
    sessions.set(id, session);
    if (job.controller.signal.aborted) session.abort();
    else job.controller.signal.addEventListener("abort", () => session.abort(), { once: true });
    // Não entregue uma sessão ao renderer antes de o CDN aceitar o primeiro
    // pedaço real de cada trilha. O 403 no meio virava "no supported source".
    if (directPreflight && session.firstData) {
      try {
        await waitForFirstData(
          session.firstData,
          DIRECT_PREFLIGHT_TIMEOUT_MS,
          job.controller.signal
        );
      } catch (error) {
        await disposeSession(id);
        throw error;
      }
    }
    return session;
  }

  /** As trilhas terminaram de chegar: junta num MP4 (só copia os pacotes) em `partial`. */
  async function assemble(job, partial) {
    const { id, session, controller } = job;
    await session.done;
    job.diagnostic.failure_phase = "mux";
    publish(job, { phase: "finalizing", percent: 97 }, { force: true });
    await fs.ensureDir(partial);
    const out = path.join(partial, `${id}.mp4`);
    // O yt-dlp que vai juntar o que baixamos já não entra: só o ffmpeg, que copia os pacotes.
    if (session.muxed) await fs.copyFile(session.files.video, out);
    else await mux({ ffmpeg: tools.paths().ffmpeg, video: session.files.video, audio: session.files.audio, out, signal: controller.signal });
    const size = (await fs.stat(out)).size;
    return { file: out, size, meta: { height: job.links.video.height ?? null, vcodec: job.links.video.vcodec ?? null } };
  }

  /** Entrega o MP4 pronto ao cache: guarda se o operador quis, libera espaço e avisa que acabou. */
  async function deliver(job, partial, result, startedAt, installedTools) {
    const { id } = job;
    if (job.controller.signal.aborted) throw new OnlineVideoError("cancelled", "Download cancelado");
    if (!canWrite()) throw new OnlineVideoError("disk", "A pasta de vídeos está em uso por outro perfil ou sem permissão de gravação.");
    // A publicação comum respeita ACL do Windows e leitura entre contas no
    // POSIX, sem expor um MP4 incompleto no nome definitivo.
    let published = false;
    if (await fs.pathExists(store.pathFor(id))) {
      if (!store.has(id)) throw new OnlineVideoError("disk", "Já existe um item incompatível no destino do vídeo.");
    } else {
      await ensureCollectionDirectory(dir, { shared });
      await publishCollectionFile(result.file, store.pathFor(id), {
        root: dir, shared, overwrite: false,
        assertCanPublish() {
          if (job.controller.signal.aborted) throw new OnlineVideoError("cancelled", "Download cancelado");
          if (!canWrite()) throw new OnlineVideoError("disk", "A pasta de vídeos perdeu a permissão de gravação.");
        },
      });
      published = true;
    }
    // O cancelamento pode chegar durante o rename. Só remova o arquivo que
    // este download publicou; nunca um MP4 já existente no acervo.
    if (job.controller.signal.aborted) {
      if (published) await store.remove(id, { downloadOwned: true });
      throw new OnlineVideoError("cancelled", "Download cancelado");
    }
    await fs.remove(partial);
    if (job.keep) store.keep(id);
    try {
      await store.evict({ maxBytes, inUse: [id, ...jobs.keys()] });
    } catch {
      /* falha ao liberar espaço nunca invalida o download que deu certo */
    }
    if (job.controller.signal.aborted) {
      if (published) await store.remove(id, { downloadOwned: true });
      throw new OnlineVideoError("cancelled", "Download cancelado");
    }

    publish(job, { phase: "done", percent: 100 }, { force: true });
    return {
      ok: true,
      id,
      url: urlFor(id),
      size: result.size,
      cached: false,
      meta: result.meta,
      durationMs: now() - startedAt,
      installedTools,
      diagnostic: job.diagnostic,
    };
  }

  /**
   * O trabalho acabou (deu certo, falhou ou foi cancelado). A cópia em trilhas só fica se alguém
   * toca dela — as janelas seguem lendo até fecharem —; a de um pré-download que ninguém tocou
   * já não serve, o MP4 basta.
   */
  function settleJob(job) {
    if (jobs.get(job.id) === job) jobs.delete(job.id);
    job.settleReady?.(false);
    const { session } = job;
    if (!session) return;
    session.finishedAt = now();
    if (!job.played && !session.everRead && sessions.get(job.id) === session) void disposeSession(job.id);
  }

  /**
   * Garante o vídeo em disco. Nunca rejeita: o chamador recebe `{ ok: false, error }`
   * e decide se cai no player do YouTube.
   */
  function ensure(id, opts = {}, onProgress) {
    // `clear()` é uma fronteira: não deixe um novo pedido terminar no intervalo
    // entre o cancelamento dos antigos e a remoção do cache anterior.
    if (clearing) return clearing.then(() => ensure(id, opts, onProgress), fail);
    const removing = removals.get(id);
    if (removing) return removing.then(() => ensure(id, opts, onProgress), fail);
    if (!isVideoId(id)) {
      return Promise.resolve(fail(new OnlineVideoError("invalid", "ID de vídeo inválido")));
    }
    if (!tools.supported) {
      return Promise.resolve(fail(new OnlineVideoError("unsupported", "Plataforma sem suporte")));
    }
    if (store.has(id)) {
      store.touch(id);
      if (opts.keep) store.keep(id);
      return Promise.resolve({ ok: true, id, url: urlFor(id), size: 0, cached: true, meta: null,
        diagnostic: { delivery_path: "cache", tool_version_source: "not_used" } });
    }
    if (!canWrite()) return Promise.resolve(fail(new OnlineVideoError("disk", "A pasta de vídeos está em uso por outro perfil ou sem permissão de gravação.")));

    const existing = jobs.get(id);
    if (existing && existing.controller.signal.aborted) {
      // Cancelado, mas ainda saindo (o yt-dlp leva um instante para morrer): quem pede
      // agora não herda o cancelamento. Espera o antigo largar a pasta de parciais e
      // recomeça, em vez de receber "cancelado" e não ver nada acontecer.
      return existing.promise.then(() => ensure(id, opts, onProgress));
    }
    if (existing) {
      if (onProgress) existing.listeners.add(onProgress);
      if (opts.keep) existing.keep = true;
      if (opts.priority !== "background") promote(existing);
      if (!existing.streamingMode) return existing.promise;
      return existing.promise.then((res) => {
        // Um job de "tocar já" que falhou já não serve ao download que chegou
        // depois (o renderer inicia o download ao cair no embed). Comece um
        // download de verdade em vez de devolver a falha do stream.
        if (
          res?.ok ||
          !existing.streamingMode ||
          existing.streamDelivered ||
          res?.error?.kind === "cancelled"
        ) {
          return res;
        }
        return ensure(id, opts, onProgress);
      });
    }

    const job = {
      id,
      maxHeight: clampHeight(opts.maxHeight),
      priority: opts.priority === "background" ? "background" : "foreground",
      keep: opts.keep === true,
      holding: null,
      waiter: null,
      controller: new AbortController(),
      listeners: new Set(onProgress ? [onProgress] : []),
      lastEmit: 0,
      startedAt: now(),
      phase: "queued",
      best: 0,
      mapPercent: (p) => p,
      links: null,
      session: null,
      played: false,
      streamingMode: false,
      openError: null,
      ready: null,
      settleReady: null,
      promise: null,
    };
    // Quem mandar tocar este vídeo no meio do download espera só até as trilhas abrirem (`ready`).
    job.ready = new Promise((resolve) => (job.settleReady = resolve));
    job.promise = execute(job)
      .catch(async (error) => {
        job.openError ??= error;
        recordStreamFailure(job, error);
        publish(job, { phase: "error", percent: 0, kind: error?.kind }, { force: true });
        // Falhou ou foi cancelado: as trilhas pela metade não servem a ninguém.
        await disposeSession(id);
        return fail(error, job.diagnostic);
      })
      .finally(() => settleJob(job));
    jobs.set(id, job);
    return job.promise;
  }

  function cancel(id) {
    const job = jobs.get(id);
    const resolution = resolutions.get(id);
    job?.controller.abort();
    resolution?.controller.abort();
    return !!(job || resolution);
  }

  function cancelAll() {
    for (const job of jobs.values()) job.controller.abort();
    for (const resolution of resolutions.values()) resolution.controller.abort();
  }

  /** Os links diretos do YouTube (vídeo e áudio) que o yt-dlp descobre em ~2 s; um pedido só por vídeo. */
  function resolveLinks(id, opts) {
    const ready = prefetched.take(id, clampHeight(opts.maxHeight));
    if (ready) return Promise.resolve({ ok: true, id, ...ready });
    const existing = resolutions.get(id);
    if (existing && !existing.controller.signal.aborted) return existing.promise;

    const entry = { controller: new AbortController(), promise: null, diagnostic: null };
    entry.promise = Promise.resolve()
      .then(() => {
        if (entry.controller.signal.aborted) throw new OnlineVideoError("cancelled", "Cancelado");
        entry.diagnostic = toolDiagnostic().then(info => ({ ...info, failure_phase: "extraction", delivery_path: "progressive" }));
        const toolPaths = tools.paths();
        return resolve({
          tools: toolPaths,
          ...potArgs(toolPaths),
          id,
          maxHeight: clampHeight(opts.maxHeight),
          cacheDir,
          cookiesFile: cookies(),
          jsRuntime: jsRuntime(),
          signal: entry.controller.signal,
        });
      })
      .then(
        // Cancelado no mesmo instante em que os links chegaram: o cancelamento vale.
        async (links) =>
          entry.controller.signal.aborted
            ? fail(new OnlineVideoError("cancelled", "Cancelado"))
            : { ok: true, id, ...links, diagnostic: await entry.diagnostic },
        async (error) => fail(error, await entry.diagnostic)
      )
      .finally(() => {
        if (resolutions.get(id) === entry) resolutions.delete(id);
      });
    resolutions.set(id, entry);
    return entry.promise;
  }

  function streamInfo(job) {
    const { links } = job;
    // Cabeçalhos ficam no main: o renderer só recebe os endereços louvorja://.
    const { headers: _videoHeaders, ...video } = links.video;
    const { headers: _audioHeaders, ...audio } = links.audio;
    return {
      ok: true,
      id: job.id,
      cached: false,
      video: { ...video, url: streamUrlFor(job.id, "video") },
      audio: { ...audio, url: streamUrlFor(job.id, "audio") },
      muxed: links.muxed,
      duration: links.duration,
      diagnostic: job.diagnostic,
    };
  }

  /** Apaga as sessões que não servem mais: o vídeo já terminou e ninguém lê há um bom tempo. */
  async function sweepSessions({ except } = {}) {
    const t = now();
    for (const [id, session] of sessions) {
      if (id === except || session.disposed || !session.finishedAt) continue;
      const idle = t - Math.max(session.lastReadAt, session.finishedAt) > SESSION_IDLE_MS;
      // `except` só livra a sessão do vídeo que está para começar de se apagar sozinha — não
      // força a saída das outras. Trocar de vídeo não fecha as janelas na hora: elas ainda podem
      // estar lendo o vídeo anterior quando este sweep roda, e apagar o arquivo debaixo de quem
      // lê é o que dá o "buga" (dispose() apaga o arquivo — "quem ainda lê recebe erro").
      if (idle) {
        // Passa pela mesma barreira de `remove`: o dispose apaga a pasta
        // compartilhada e uma nova sessão deste ID só pode abri-la depois.
        if (sessions.get(id) === session) await disposeSession(id);
      }
    }
  }

  /**
   * Toca já, sem esperar o download: baixa o vídeo UMA vez, aos pedaços, para arquivos
   * que vão crescendo, e devolve endereços `louvorja://onlinestream/…` de onde todas as
   * janelas leem (projeção, retorno, operador, player) — sem rede e sem anúncio. Quando
   * as trilhas terminam viram o MP4 do cache, como um download normal.
   *
   * Só com as ferramentas instaladas: quem pede antes disso cai no caminho normal, que
   * as instala. Nunca rejeita.
   */
  async function stream(id, opts = {}) {
    // Uma remoção pode terminar enquanto um `clear()` começa (e vice-versa).
    // Só continue quando a observação das duas fronteiras for estável.
    for (;;) {
      const activeClear = clearing;
      try {
        if (activeClear) await activeClear;
      } catch (error) {
        return fail(error);
      }
      if (activeClear) continue;
      const activeRemoval = removals.get(id);
      try {
        if (activeRemoval) await activeRemoval;
      } catch (error) {
        return fail(error);
      }
      if (activeRemoval) continue;
      break;
    }
    const requestStartedAt = monotonicNow();
    const timings = { resolve_ms: 0, session_open_ms: 0, join_wait_ms: 0, total_ms: 0 };
    const elapsed = (start) => {
      const value = monotonicNow() - start;
      return Number.isFinite(value) ? Math.round(Math.min(600_000, Math.max(0, value))) : 0;
    };
    const withTimings = (result) => ({
      ...result,
      timings: { ...timings, total_ms: elapsed(requestStartedAt) },
    });
    if (!isVideoId(id)) return fail(new OnlineVideoError("invalid", "ID de vídeo inválido"));
    if (!tools.supported) return fail(new OnlineVideoError("unsupported", "Plataforma sem suporte"));
    const fence = streamFence(id);

    const cached = () => {
      store.touch(id);
      if (opts.keep) store.keep(id);
      const url = urlFor(id);
      return withTimings({ ok: true, id, cached: true, video: { url }, audio: { url }, muxed: true, duration: null,
        diagnostic: { delivery_path: "cache", tool_version_source: "not_used" } });
    };
    if (store.has(id)) return cached();
    if (opts.keep && !canWrite()) return fail(new OnlineVideoError("disk", "A pasta de vídeos está em uso por outro perfil ou sem permissão de gravação."));
    if (!tools.ready()) return fail(new OnlineVideoError("tools", "Ferramentas ainda não instaladas"),
      { tools_ready: false, failure_phase: "tools", delivery_path: "progressive", tool_version_source: "not_used" });
    if (isDirectBlocked(id)) {
      return fail(new OnlineVideoError("forbidden", "Caminho direto bloqueado após 403"));
    }

    const join = async (job) => {
      if (job.controller.signal.aborted) {
        // Cancelado, mas ainda saindo: quem pede agora não herda o cancelamento.
        await job.promise;
        return stream(id, opts);
      }
      // Um pré-download em curso (ou na fila): o operador quer TOCAR. Ele sai da fila e o vídeo
      // toca das trilhas que já estão sendo baixadas, sem esperar o fim.
      runNow(job);
      job.played = true;
      if (opts.keep) job.keep = true;
      const joinStartedAt = monotonicNow();
      const opened = await job.ready;
      timings.join_wait_ms = elapsed(joinStartedAt);
      if (job.controller.signal.aborted || !streamFenceCurrent(id, fence)) return boundaryCancelled();
      if (opened) {
        job.streamDelivered = true;
        return withTimings(streamInfo(job));
      }
      if (job.openError) return fail(job.openError, job.diagnostic);
      // Só há formatos em fragmentos e o yt-dlp está baixando: não há trilha para ler antes do
      // fim. Ele passa a ser o urgente, e quem pediu decide se espera.
      promote(job);
      return fail(new OnlineVideoError("busy", "Este vídeo já está sendo baixado"));
    };

    const running = jobs.get(id);
    if (running) return join(running);

    const resolveStartedAt = monotonicNow();
    const links = await resolveLinks(id, opts);
    timings.resolve_ms = elapsed(resolveStartedAt);
    if (!links.ok) {
      if (links.error.kind === "forbidden") blockDirect(id);
      return links;
    }
    if (!streamFenceCurrent(id, fence)) return boundaryCancelled();
    // Enquanto os links chegavam, o mesmo vídeo pode ter sido baixado ou pedido de novo.
    if (store.has(id)) return cached();
    const raced = jobs.get(id);
    if (raced) return join(raced);

    try {
      await assertRoomFor(links);
    } catch (error) {
      return fail(error);
    }
    if (!streamFenceCurrent(id, fence)) return boundaryCancelled();
    await sweepSessions({ except: id });
    if (!streamFenceCurrent(id, fence)) return boundaryCancelled();
    // Última checagem antes do primeiro ponto sem `await`: a partir daqui o job já consta em `jobs`.
    const late = jobs.get(id);
    if (late) return join(late);
    if (store.has(id)) return cached();

    const job = {
      id,
      maxHeight: clampHeight(opts.maxHeight),
      priority: "foreground",
      keep: opts.keep === true,
      // O operador está esperando: não entra em fila nenhuma (são duas conexões curtas, e
      // nada pode segurar o "tocar já"), mas conta como transferência para a manutenção
      // das ferramentas — que não pode trocar o ffmpeg no meio de uma junção.
      holding: null,
      waiter: null,
      controller: new AbortController(),
      listeners: new Set(),
      lastEmit: 0,
      startedAt: now(),
      phase: "resolving",
      best: 0,
      mapPercent: (p) => p,
      links: null,
      session: null,
      played: true,
      streamingMode: true,
      openError: null,
      ready: null,
      settleReady: null,
      promise: null,
    };
    streaming++;
    const startedAt = now();
    const openStartedAt = monotonicNow();
    job.ready = openJobSession(job, links).then(
      () => true,
      (error) => {
        job.openError = error;
        return false;
      }
    );
    job.promise = job.ready
      .then(async (opened) => {
        if (!opened) throw job.openError;
        // Em uma pasta de leitura, o streaming continua no espaço privado.
        // Não publique um MP4 nem apague conteúdo compartilhado ao terminar.
        if (!canWrite()) {
          await job.session.done;
          return { ok: true, id, cached: false, streamOnly: true };
        }
        const partial = store.partialDirFor(id);
        const result = await assemble(job, partial);
        return deliver(job, partial, result, startedAt, false);
      })
      .catch(async (error) => {
        recordStreamFailure(job, error);
        publish(job, { phase: "error", percent: 0, kind: error?.kind }, { force: true });
        // Falhou ou foi cancelado: as trilhas pela metade não servem a ninguém.
        await disposeSession(id);
        return fail(error, job.diagnostic);
      })
      .finally(() => {
        streaming--;
        settleJob(job);
      });
    jobs.set(id, job);

    const opened = await job.ready;
    timings.session_open_ms = elapsed(openStartedAt);
    if (job.controller.signal.aborted || !streamFenceCurrent(id, fence)) return boundaryCancelled();
    if (!opened) {
      if (job.openError?.kind === "forbidden") blockDirect(id);
      return fail(job.openError, job.diagnostic);
    }
    job.streamDelivered = true;
    publish(job, { phase: "downloading", percent: 0 }, { force: true });
    return withTimings(streamInfo(job));
  }

  /**
   * Responde a um pedido `Range` das janelas com o que já está em disco do vídeo que
   * ainda baixa, esperando o que não chegou. null se não há sessão deste vídeo.
   */
  function serveStream(id, kind, rangeHeader, signal) {
    if (!isVideoId(id) || (kind !== "video" && kind !== "audio")) return null;
    const session = sessions.get(id);
    if (!session || session.disposed) return null;
    return session.serve(kind, rangeHeader, signal);
  }

  /**
   * Instala as ferramentas de antemão, em silêncio: quem abre os módulos de vídeo
   * vai querer tocar um, e o primeiro não deve pagar 20–40 s de instalação. Se o
   * operador pedir um vídeo no meio, o download aproveita a instalação em curso.
   */
  async function prepare(onProgress) {
    if (!tools.supported) return fail(new OnlineVideoError("unsupported", "Plataforma sem suporte"));
    const potSupported = tools.potSupported === true;
    const potOk = tools.potReady?.() === true;
    if (tools.ready() && (potOk || !potSupported || !tools.needsPot?.())) {
      return { ok: true, ready: true, pot: potOk, potSupported };
    }
    try {
      await tools.ensure({
        onProgress: (p) => {
          const raw = p.total ? Math.round((p.received / p.total) * 100) : 0;
          onProgress?.({
            phase: "tools",
            tool: p.tool,
            percent: toolsPercent(p.tool, raw),
            phasePercent: raw,
          });
        },
      });
      return { ok: true, ready: true, pot: tools.potReady?.() === true, potSupported };
    } catch (error) {
      return fail(error);
    }
  }

  /**
   * Manda manter o vídeo: o despejo por espaço não o leva. Se ele ainda está baixando (o
   * "tocar já" projeta antes de o arquivo existir), fica marcado e é guardado quando terminar.
   */
  function keep(id) {
    if (!isVideoId(id)) return false;
    if (!canWrite()) return false;
    const running = jobs.get(id);
    if (running) {
      running.keep = true;
      return true;
    }
    return store.keep(id);
  }

  async function disposeSession(id) {
    const existing = disposingSessions.get(id);
    if (existing) return existing;
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    const disposing = Promise.resolve().then(() => session.dispose());
    disposingSessions.set(id, disposing);
    try {
      await disposing;
    } finally {
      if (disposingSessions.get(id) === disposing) disposingSessions.delete(id);
    }
  }

  function remove(id) {
    if (!canMaintain()) return Promise.reject(new Error("Esta pasta de vídeos não permite remoção por este perfil."));
    prefetched.delete(id);
    if (clearing) return clearing.then(() => remove(id));
    if (!isVideoId(id)) return Promise.resolve(false);
    const existing = removals.get(id);
    if (existing) return existing;
    const jobsToSettle = [...jobs.values()].filter((job) => job.id === id).map((job) => job.promise);
    const resolution = resolutions.get(id);
    const resolutionsToSettle = resolution ? [resolution.promise] : [];
    let settleRemoving;
    let failRemoving;
    const removing = new Promise((resolve, reject) => {
      settleRemoving = resolve;
      failRemoving = reject;
    });
    removals.set(id, removing);
    removalGenerations.set(id, (removalGenerations.get(id) ?? 0) + 1);
    void (async () => {
      try {
        cancel(id);
        // O abort é cooperativo. Só remova o destino definitivo quando nenhum
        // `deliver()` antigo puder publicar esse ID de volta no cache.
        await settleCancelled([...jobsToSettle, ...resolutionsToSettle]);
        await disposeSession(id);
        await store.remove(id);
        settleRemoving(true);
      } catch (error) {
        failRemoving(error);
      }
    })();
    void removing.then(
      () => removals.delete(id),
      () => removals.delete(id)
    );
    return removing;
  }

  async function clear() {
    if (!canMaintain()) throw new Error("Esta pasta de vídeos não permite limpeza por este perfil.");
    if (clearing) return clearing;
    prefetched.clear();
    clearGeneration++;
    const jobsToSettle = [...jobs.values()].map((job) => job.promise);
    const resolutionsToSettle = [...resolutions.values()].map((resolution) => resolution.promise);
    let settleClear;
    let failClear;
    clearing = new Promise((resolve, reject) => {
      settleClear = resolve;
      failClear = reject;
    });
    void (async () => {
      try {
        cancelAll();
        // O abort é cooperativo. Só limpe o disco depois que nenhum `deliver()`
        // antigo puder publicar um MP4 de volta no cache.
        await settleCancelled([...jobsToSettle, ...resolutionsToSettle]);
        await Promise.all([...sessions.keys()].map(disposeSession));
        await Promise.all([...disposingSessions.values()]);
        settleClear(await store.clear());
      } catch (error) {
        failClear(error);
      } finally {
        clearing = null;
      }
    })();
    return clearing;
  }

  async function status() {
    const info = await tools.info();
    const items = await store.list();
    return {
      ...info,
      cacheDir: dir,
      count: items.length,
      size: items.reduce((s, v) => s + v.size, 0),
      active: [...jobs.keys()],
      last_stream_failure: lastStreamFailureSnapshot(),
    };
  }

  /**
   * Estado compacto e estritamente em memória para enriquecer um incidente
   * raro. Não expõe IDs, URLs, títulos ou caminhos; tampouco chama o store ou
   * ferramentas, porque o coletor de runtime-health não pode criar carga
   * durante um travamento.
   */
  function diagnosticSnapshot() {
    const ageBucket = (job) => {
      const age = Math.max(0, now() - job.startedAt);
      if (age < 10_000) return "lt_10s";
      if (age < 60_000) return "10s_1m";
      if (age < 5 * 60_000) return "1m_5m";
      return "gte_5m";
    };
    const compactJob = (job) => ({
      priority: job.priority === "background" ? "background" : "foreground",
      lane: job.streamingMode ? "streaming" : job.holding || (job.waiter ? "queued" : "resolving"),
      phase: typeof job.phase === "string" ? job.phase.slice(0, 40) : "unknown",
      played: job.played === true,
      age_bucket: ageBucket(job),
    });

    return {
      online_video_manager_initialized: true,
      online_video_active_count: jobs.size,
      online_video_resolving_count: resolutions.size,
      online_video_session_count: sessions.size,
      online_video_foreground_running: lanes.foreground.running,
      online_video_background_running: lanes.background.running,
      online_video_foreground_queued: lanes.foreground.waiters.length,
      online_video_background_queued: lanes.background.waiters.length,
      online_video_streaming: streaming,
      online_video_jobs: [...jobs.values()].slice(0, 8).map(compactJob),
      last_stream_failure: lastStreamFailureSnapshot(),
    };
  }

  async function list() {
    return store.list();
  }

  /**
   * Resolve os links de um vídeo antes do play, sem baixar nada: é o que o
   * operador está vendo na prévia ou o que vem a seguir. Quando ele mandar tocar,
   * o `stream` pula a consulta ao YouTube (~2 s). Pedido do operador, então
   * interativo — roda mesmo com a apresentação no ar; é só uma consulta curta.
   */
  async function prefetch(id, opts = {}) {
    if (!isVideoId(id)) return fail(new OnlineVideoError("invalid", "ID de vídeo inválido"));
    if (prefetched.blocked()) return { ok: true, skipped: "blocked" };
    if (!tools.supported || !tools.ready()) return { ok: true, skipped: "tools" };
    if (store.has(id) || jobs.has(id) || sessions.has(id)) return { ok: true, skipped: "ready" };
    const maxHeight = clampHeight(opts.maxHeight);
    if (prefetched.has(id, maxHeight)) return { ok: true, cached: true };
    const res = await resolveLinks(id, { maxHeight });
    if (!res.ok) return res;
    // Enquanto resolvia, o operador pode ter mandado tocar — aí a sessão já existe.
    if (sessions.has(id) || jobs.has(id)) return { ok: true, skipped: "ready" };
    const { ok: _ok, id: _id, ...links } = res;
    prefetched.put(id, links, maxHeight);
    return { ok: true };
  }

  /**
   * Os vídeos de um canal ou de uma playlist, uma página por vez. Instala as
   * ferramentas na primeira vez, como o tocar faria.
   */
  async function collection(source, range) {
    if (!tools.supported) return fail(new OnlineVideoError("unsupported", "Plataforma sem suporte"));
    try {
      if (!tools.ready()) await tools.ensure();
      const result = await listCollection({
        tools: tools.paths(),
        cacheDir,
        cookiesFile: cookies(),
        jsRuntime: jsRuntime(),
        source,
        range,
      });
      return { ok: true, ...result };
    } catch (error) {
      return fail(error);
    }
  }

  async function init() {
    // Recém-aberto o app, nada pode estar lendo as trilhas de um vídeo que baixava antes.
    await fs.remove(streamDir).catch(() => {});
    if (!sessionSweep) {
      sessionSweep = setInterval(() => void sweepSessions().catch(() => {}), 60_000);
      sessionSweep.unref?.();
    }
    return store.sweepPartials();
  }

  /** Encerra trabalho e leitores sem apagar os MP4 nem suas marcas de manter. */
  async function close() {
    const pending = [...jobs.values(), ...resolutions.values()].map((item) => item.promise);
    cancelAll();
    await settleCancelled(pending);
    await Promise.all([...sessions.keys()].map(disposeSession));
    await Promise.all([...disposingSessions.values()]);
    await tools.waitForIdle?.();
    clearInterval(sessionSweep);
    sessionSweep = null;
  }

  return {
    store,
    tools,
    ensure,
    stream,
    serveStream,
    cancel,
    cancelAll,
    prepare,
    keep,
    remove,
    clear,
    status,
    diagnosticSnapshot,
    list,
    prefetch,
    /** O YouTube recusou com "não é um robô": pausa as consultas adiantadas. */
    noteBlocked: () => prefetched.noteBlocked(),
    collection,
    init,
    close,
    setPresentationActive,
    urlFor,
  };
}

module.exports = {
  createManager,
  urlFor,
  streamUrlFor,
  URL_PREFIX,
  STREAM_PREFIX,
  DEFAULT_MAX_BYTES,
  MIN_FREE_BYTES,
  SESSION_IDLE_MS,
};
