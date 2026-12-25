// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequire } from "module";
import os from "os";
import path from "path";
import fs from "fs";

const require = createRequire(import.meta.url);
const { createManager, MIN_FREE_BYTES, SESSION_IDLE_MS } = require("../onlineVideo/manager.js");
const { OnlineVideoError } = require("../onlineVideo/runner.js");
const fsExtra = require("fs-extra");

const A = "aaaaaaaaaaa";
const B = "bbbbbbbbbbb";
const C = "ccccccccccc";

let root;
let dir;
let workDir;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeTools(overrides = {}) {
  const paths = { ytdlp: "/fake/yt-dlp", ffmpeg: "/fake/ffmpeg" };
  return {
    supported: true,
    ready: vi.fn(() => true),
    paths: vi.fn(() => paths),
    ensure: vi.fn(async () => paths),
    refreshYtdlp: vi.fn(async () => "2099.01.01"),
    works: vi.fn(async () => true),
    ffmpegWorks: vi.fn(async () => true),
    reset: vi.fn(async () => {}),
    info: vi.fn(async () => ({ supported: true, ready: true, ytdlpVersion: "2026.01.02" })),
    ...overrides,
  };
}

/** run falso: grava o MP4 no outDir, como o runner de verdade. */
function okRun(size = 10) {
  return vi.fn(async ({ outDir, id, onProgress }) => {
    onProgress?.({ percent: 50, downloaded: 5, total: 10, speed: 1, eta: 1 });
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, `${id}.mp4`);
    fs.writeFileSync(file, Buffer.alloc(size, 1));
    return { file, size, meta: { height: 1080 } };
  });
}

/** Sem trilhas servidas direto (só formatos em fragmentos): o download cai no yt-dlp. */
const noDirectLinks = async () => {
  throw new OnlineVideoError("format", "Nenhum vídeo servido direto");
};

function make(overrides = {}) {
  const tools = overrides.tools ?? fakeTools();
  const run = overrides.run ?? okRun();
  const manager = createManager({
    dir,
    workDir,
    tools,
    run,
    resolve: noDirectLinks,
    freeBytes: async () => MIN_FREE_BYTES * 10,
    directPreflight: false,
    ...overrides,
  });
  return { manager, tools, run };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lj-mgr-"));
  dir = path.join(root, "videos");
  workDir = path.join(root, "private-work");
  fs.mkdirSync(dir);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("acervo compartilhado com trabalho privado", () => {
  it.skipIf(process.platform === "win32")("publica vídeos e marcas legíveis entre contas sem expor o trabalho privado", async () => {
    const run = vi.fn(async ({ outDir, id }) => {
      fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
      const file = path.join(outDir, `${id}.mp4`);
      fs.writeFileSync(file, "ready", { mode: 0o600 });
      return { file, size: 5, meta: {} };
    });
    const { manager } = make({ run, shared: true, canMaintain: () => false });
    expect(await manager.ensure(A, { keep: true })).toMatchObject({ ok: true });
    expect(fs.statSync(manager.store.pathFor(A)).mode & 0o777).toBe(0o644);
    expect(fs.statSync(path.join(dir, `${A}.keep`)).mode & 0o777).toBe(0o644);
    expect(fs.statSync(workDir).mode & 0o777).toBe(0o700);
    await manager.close();
  });

  it("downloads e cache do worker ficam privados até a publicação do MP4 pronto", async () => {
    const waiting = deferred();
    const complete = okRun();
    const run = vi.fn(async (options) => {
      fs.mkdirSync(options.outDir, { recursive: true });
      fs.writeFileSync(path.join(options.outDir, "download.part"), "incomplete");
      fs.mkdirSync(options.cacheDir, { recursive: true });
      fs.writeFileSync(path.join(options.cacheDir, "player.json"), "cache");
      await waiting.promise;
      return complete(options);
    });
    const { manager } = make({ run });
    const downloading = manager.ensure(A);
    await vi.waitFor(() => expect(run).toHaveBeenCalled());
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(run.mock.calls[0][0]).toMatchObject({
      outDir: path.join(workDir, ".partial", A),
      cacheDir: path.join(workDir, ".ytdlp-cache"),
    });
    waiting.resolve();
    expect((await downloading).ok).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([`${A}.mp4`]);
    await manager.close();
  });

  it("leitor reaproveita MP4 sem tocar mtime/marca e recusa persistência ou limpeza", async () => {
    const { manager, run } = make({ canWrite: () => false, canMaintain: () => false });
    fs.writeFileSync(manager.store.pathFor(A), "ready");
    const old = new Date(1_000);
    fs.utimesSync(manager.store.pathFor(A), old, old);
    expect(await manager.ensure(A, { keep: true })).toMatchObject({ ok: true, cached: true });
    expect(fs.statSync(manager.store.pathFor(A)).mtimeMs).toBe(1_000);
    expect(manager.keep(A)).toBe(false);
    expect(await manager.ensure(B)).toMatchObject({ ok: false, error: { kind: "disk" } });
    await expect(manager.remove(A)).rejects.toThrow("não permite");
    await expect(manager.clear()).rejects.toThrow("não permite");
    expect(run).not.toHaveBeenCalled();
    expect(manager.store.has(A)).toBe(true);
  });

  it("escritor de raiz compartilhada pode baixar mas não aplica a cota privada", async () => {
    const { manager } = make({ canWrite: () => true, canMaintain: () => false, maxBytes: 1 });
    fs.writeFileSync(manager.store.pathFor(A), "previous video");
    expect((await manager.ensure(B)).ok).toBe(true);
    expect(manager.store.has(A)).toBe(true);
    expect(manager.store.has(B)).toBe(true);
  });

  it("avisa falta de espaço no volume privado mesmo com vídeos em outro volume", async () => {
    const workDir = path.join(root, "work");
    const { manager, run } = make({ workDir, freeBytes: async (root) => root === workDir ? 0 : MIN_FREE_BYTES * 10 });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "disk" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("um gerenciador não limpa trilhas da outra conta e usa seu próprio cache do yt-dlp", async () => {
    const videos = path.join(dir, "videos");
    const firstWork = path.join(dir, "first");
    const secondWork = path.join(dir, "second");
    const first = make({ dir: videos, workDir: firstWork });
    const second = make({ dir: videos, workDir: secondWork });
    fs.mkdirSync(path.join(firstWork, ".stream", A), { recursive: true });
    fs.writeFileSync(path.join(firstWork, ".stream", A, "video.mp4"), "playing");
    await second.manager.init();
    expect(fs.readFileSync(path.join(firstWork, ".stream", A, "video.mp4"), "utf8")).toBe("playing");
    expect((await second.manager.ensure(B)).ok).toBe(true);
    expect(second.run.mock.calls[0][0]).toMatchObject({
      outDir: path.join(secondWork, ".partial", B),
      cacheDir: path.join(secondWork, ".ytdlp-cache"),
    });
    expect((await first.manager.ensure(B)).cached).toBe(true);
    expect(first.run).not.toHaveBeenCalled();
    await Promise.all([first.manager.close(), second.manager.close()]);
  });
});

describe("ensure — caminho feliz", () => {
  it("encerra um download e aguarda as ferramentas antes de soltar a pasta sem apagar vídeos offline", async () => {
    const idle = deferred();
    const tools = fakeTools({ waitForIdle: vi.fn(() => idle.promise) });
    const run = vi.fn(({ signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new OnlineVideoError("cancelled", "Cancelado")), { once: true });
    }));
    const { manager } = make({ tools, run });
    fs.writeFileSync(manager.store.pathFor(A), "offline video");
    manager.store.keep(A);
    const download = manager.ensure(B);
    await vi.waitFor(() => expect(run).toHaveBeenCalled());
    const closing = manager.close();
    expect(await download).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    await vi.waitFor(() => expect(tools.waitForIdle).toHaveBeenCalled());
    expect(manager.store.has(A)).toBe(true);
    expect(manager.store.isKept(A)).toBe(true);
    idle.resolve();
    await closing;
  });

  it("baixa, move para o cache e devolve a URL louvorja://", async () => {
    const { manager, run } = make();
    const res = await manager.ensure(A);
    expect(res).toMatchObject({
      ok: true,
      id: A,
      url: `louvorja://onlinevideo/${A}.mp4`,
      size: 10,
      cached: false,
      meta: { height: 1080 },
    });
    expect(fs.existsSync(path.join(dir, `${A}.mp4`))).toBe(true);
    expect(fs.existsSync(path.join(workDir, ".partial", A))).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].id).toBe(A);
  });

  it("na segunda vez vem do cache, sem baixar", async () => {
    const { manager, run } = make();
    await manager.ensure(A);
    const again = await manager.ensure(A);
    expect(again).toMatchObject({ ok: true, cached: true, url: `louvorja://onlinevideo/${A}.mp4` });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("acerta o vídeo do cache como usado agora", async () => {
    const { manager } = make();
    await manager.ensure(A);
    const old = new Date(Date.now() - 3600_000);
    fs.utimesSync(path.join(dir, `${A}.mp4`), old, old);
    await manager.ensure(A);
    const st = fs.statSync(path.join(dir, `${A}.mp4`));
    expect(Date.now() - st.mtimeMs).toBeLessThan(5000);
  });

  it("passa a altura máxima ao runner, limitada aos valores permitidos", async () => {
    const { manager, run } = make();
    await manager.ensure(A, { maxHeight: 720 });
    expect(run.mock.calls[0][0].maxHeight).toBe(720);
    await manager.ensure(B, { maxHeight: 99999 });
    expect(run.mock.calls[1][0].maxHeight).toBe(1080);
  });

  it("reporta as fases na ordem: fila → download → finalização → pronto", async () => {
    const { manager } = make();
    const phases = [];
    await manager.ensure(A, {}, (e) => phases.push(e.phase));
    expect(phases[0]).toBe("queued");
    expect(phases).toContain("downloading");
    expect(phases.indexOf("finalizing")).toBeGreaterThan(phases.indexOf("downloading"));
    expect(phases.at(-1)).toBe("done");
  });

  it("todo evento leva o id do vídeo", async () => {
    const { manager } = make();
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));
    expect(events.length).toBeGreaterThan(2);
    expect(events.every((e) => e.id === A)).toBe(true);
  });
});

describe("ensure — validação e limites", () => {
  it("recusa ID inválido sem tocar em nada", async () => {
    const { manager, run, tools } = make();
    for (const bad of ["../../x", "", null, undefined, 42, "--exec=calc"]) {
      expect(await manager.ensure(bad)).toMatchObject({ ok: false, error: { kind: "invalid" } });
    }
    expect(run).not.toHaveBeenCalled();
    expect(tools.ensure).not.toHaveBeenCalled();
  });

  it("recusa plataforma sem suporte", async () => {
    const { manager, run } = make({ tools: fakeTools({ supported: false }) });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "unsupported" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("recusa baixar com pouco espaço em disco", async () => {
    const { manager, run } = make({ freeBytes: async () => MIN_FREE_BYTES - 1 });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "disk" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("segue em frente quando não consegue medir o disco", async () => {
    const { manager } = make({ freeBytes: async () => null });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
  });
});

describe("ensure — ferramentas", () => {
  it("instala as ferramentas na primeira vez e diz isso no resultado", async () => {
    const tools = fakeTools({ ready: vi.fn(() => false) });
    const { manager } = make({ tools });
    const phases = [];
    const res = await manager.ensure(A, {}, (e) => phases.push(e.phase));
    expect(tools.ensure).toHaveBeenCalledTimes(1);
    expect(res.installedTools).toBe(true);
    expect(phases).toContain("tools");
    expect(phases.indexOf("tools")).toBeLessThan(phases.indexOf("downloading"));
  });

  it("com as ferramentas já instaladas não passa pela instalação", async () => {
    const { manager, tools } = make();
    const res = await manager.ensure(A);
    expect(tools.ensure).not.toHaveBeenCalled();
    expect(res.installedTools).toBe(false);
  });

  it("falha ao instalar as ferramentas vira erro tratável, não exceção", async () => {
    const tools = fakeTools({
      ready: vi.fn(() => false),
      ensure: vi.fn(async () => {
        throw new OnlineVideoError("network", "sem GitHub");
      }),
    });
    const { manager, run } = make({ tools });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "network" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("binário corrompido: reinstala e tenta de novo uma vez", async () => {
    const good = okRun();
    let n = 0;
    const run = vi.fn((opts) => {
      if (n++ === 0) return Promise.reject(new OnlineVideoError("tool", "EACCES"));
      return good(opts);
    });
    const { manager, tools } = make({ run });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(tools.reset).toHaveBeenCalledTimes(1);
    expect(tools.ensure).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("binário que continua quebrado não entra em laço", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("tool", "EACCES");
    });
    const { manager, tools } = make({ run });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "tool" } });
    expect(tools.reset).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("ensure — provedor ausente não confunde o core com instalação nova", () => {
  it("core pronto sem provedor instala só o provedor e ainda permite renovar o yt-dlp", async () => {
    const tools = fakeTools({
      needsPot: vi.fn(() => true),
      potSupported: true,
    });
    const good = okRun();
    const run = vi
      .fn()
      .mockRejectedValueOnce(new OnlineVideoError("unknown", "Postprocessing: ffmpeg"))
      .mockImplementation(good);
    const { manager } = make({ tools, run });

    const res = await manager.ensure(A);

    expect(res).toMatchObject({ ok: true, installedTools: true });
    expect(tools.ensure).toHaveBeenCalledTimes(1);
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
    expect(tools.reset).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("ensure — ffmpeg conferido antes de baixar", () => {
  it("ffmpeg instalado mas quebrado: reinstala ANTES do download (senão o yt-dlp cai em 360p sem avisar)", async () => {
    const tools = fakeTools({ ffmpegWorks: vi.fn(async () => false) });
    const { manager, run } = make({ tools });
    const res = await manager.ensure(A);
    expect(res).toMatchObject({ ok: true, installedTools: true });
    expect(tools.reset).toHaveBeenCalledTimes(1);
    // Só o ffmpeg: o yt-dlp e o provedor de PO token ficam, sem rebaixar ~60 MB.
    expect(tools.reset).toHaveBeenCalledWith({ only: "ffmpeg" });
    expect(tools.ensure).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(tools.reset.mock.invocationCallOrder[0]).toBeLessThan(run.mock.invocationCallOrder[0]);
    expect(tools.ensure.mock.invocationCallOrder[0]).toBeLessThan(run.mock.invocationCallOrder[0]);
  });

  it("ffmpeg saudável: só a verificação, sem reinstalar nada", async () => {
    const { manager, tools } = make();
    const res = await manager.ensure(A);
    expect(tools.ffmpegWorks).toHaveBeenCalledTimes(1);
    expect(tools.reset).not.toHaveBeenCalled();
    expect(tools.ensure).not.toHaveBeenCalled();
    expect(res.installedTools).toBe(false);
  });

  it("vídeo já em cache não gasta nem a verificação", async () => {
    const { manager, tools } = make();
    await manager.ensure(A);
    tools.ffmpegWorks.mockClear();
    await manager.ensure(A);
    expect(tools.ffmpegWorks).not.toHaveBeenCalled();
  });

  it("na primeira instalação não confere de novo: o instalador já testou o binário", async () => {
    const tools = fakeTools({ ready: vi.fn(() => false) });
    const { manager } = make({ tools });
    await manager.ensure(A);
    expect(tools.ffmpegWorks).not.toHaveBeenCalled();
    expect(tools.reset).not.toHaveBeenCalled();
  });

  it("a reinstalação que falha por rede vira erro tratável e nada é baixado", async () => {
    const tools = fakeTools({
      ffmpegWorks: vi.fn(async () => false),
      ensure: vi.fn(async () => {
        throw new OnlineVideoError("network", "sem GitHub");
      }),
    });
    const { manager, run } = make({ tools });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "network" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("depois do reparo prévio, uma falha 'tool' não reinstala outra vez", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("tool", "EACCES");
    });
    const tools = fakeTools({ ffmpegWorks: vi.fn(async () => false) });
    const { manager } = make({ run, tools });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "tool" } });
    expect(tools.reset).toHaveBeenCalledTimes(1); // só o reparo prévio
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("ferramenta que falha na instalação devolve qual e por quê, em código fechado", async () => {
    const error = Object.assign(new OnlineVideoError("tool", "C:\\Users\\x\\ffmpeg.exe não respondeu"), {
      tool: "ffmpeg",
      toolFailure: "probe_timeout",
    });
    const tools = fakeTools({
      ready: vi.fn(() => false),
      ensure: vi.fn(async () => {
        throw error;
      }),
    });
    const { manager, run } = make({ tools });
    const res = await manager.ensure(A);
    expect(res).toMatchObject({
      ok: false,
      error: { kind: "tool" },
      diagnostic: { failure_phase: "tools", tool_failure: "probe_timeout", failed_tool: "ffmpeg" },
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("código de falha fora da lista não vai para o diagnóstico", async () => {
    const error = Object.assign(new OnlineVideoError("tool", "x"), { tool: "/bin/sh", toolFailure: "livre" });
    const tools = fakeTools({
      ready: vi.fn(() => false),
      ensure: vi.fn(async () => {
        throw error;
      }),
    });
    const { manager } = make({ tools });
    const res = await manager.ensure(A);
    expect(res.diagnostic).not.toHaveProperty("tool_failure");
    expect(res.diagnostic).not.toHaveProperty("failed_tool");
  });

  it("a barra reserva o começo para as ferramentas também no reparo prévio", async () => {
    const tools = fakeTools({ ffmpegWorks: vi.fn(async () => false) });
    const run = vi.fn(async (opts) => {
      opts.onProgress({ percent: 0 });
      return okRun()(opts);
    });
    const { manager } = make({ tools, run });
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));
    const firstDownload = events.find((e) => e.phase === "downloading");
    expect(firstDownload.percent).toBeGreaterThanOrEqual(25);
  });
});

describe("ensure — ffmpeg quebrado chega como erro genérico", () => {
  it("erro genérico com binário que não executa: reinstala em vez de renovar o yt-dlp", async () => {
    const good = okRun();
    let n = 0;
    const run = vi.fn((opts) => {
      if (n++ === 0) return Promise.reject(new OnlineVideoError("unknown", "Postprocessing: ffmpeg"));
      return good(opts);
    });
    const tools = fakeTools({ works: vi.fn(async () => false) });
    const { manager } = make({ run, tools });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(tools.works).toHaveBeenCalledTimes(1);
    expect(tools.reset).toHaveBeenCalledTimes(1);
    expect(tools.ensure).toHaveBeenCalledTimes(1);
    expect(tools.refreshYtdlp).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("erro genérico com os binários saudáveis: segue para a renovação do yt-dlp", async () => {
    const good = okRun();
    let n = 0;
    const run = vi.fn((opts) => {
      if (n++ === 0) return Promise.reject(new OnlineVideoError("unknown", "algo novo"));
      return good(opts);
    });
    const tools = fakeTools({ works: vi.fn(async () => true) });
    const { manager } = make({ run, tools });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(tools.reset).not.toHaveBeenCalled();
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
  });

  it("binário que continua quebrado depois do reparo não entra em laço", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("unknown", "Postprocessing: ffmpeg");
    });
    const tools = fakeTools({ works: vi.fn(async () => false) });
    const { manager } = make({ run, tools });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "unknown" } });
    expect(tools.reset).toHaveBeenCalledTimes(1);
    expect(run.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it.each(["private", "age", "geo", "unavailable", "network", "disk"])(
    "erro '%s' não gasta nem a verificação dos binários",
    async (kind) => {
      const run = vi.fn(async () => {
        throw new OnlineVideoError(kind, "x");
      });
      const tools = fakeTools();
      const { manager } = make({ run, tools });
      await manager.ensure(A);
      expect(tools.works).not.toHaveBeenCalled();
    }
  );
});

describe("ensure — yt-dlp desatualizado", () => {
  it.each(["bot", "format", "forbidden"])(
    "yt-dlp recém-instalado com erro '%s': não baixa a mesma versão outra vez",
    async (kind) => {
      const tools = fakeTools({ ready: vi.fn(() => false) });
      const run = vi.fn(async () => {
        throw new OnlineVideoError(kind, "falha no vídeo");
      });
      const { manager } = make({ tools, run });

      expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind } });
      expect(tools.ensure).toHaveBeenCalledTimes(1);
      expect(tools.refreshYtdlp).not.toHaveBeenCalled();
      expect(run).toHaveBeenCalledTimes(1);
    }
  );

  it("falha que uma versão nova resolve: renova o yt-dlp e repete uma vez", async () => {
    const good = okRun();
    let n = 0;
    const run = vi.fn((opts) => {
      if (n++ === 0) return Promise.reject(new OnlineVideoError("forbidden", "HTTP Error 403"));
      return good(opts);
    });
    const { manager, tools } = make({ run });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("se a renovação não adianta, devolve o erro (uma renovação só)", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("forbidden", "HTTP Error 403");
    });
    const { manager, tools } = make({ run });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "forbidden" } });
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("não baixa 37 MB de novo a cada clique: há um intervalo mínimo entre renovações", async () => {
    let t = 1_000_000;
    const run = vi.fn(async () => {
      throw new OnlineVideoError("unknown", "algo");
    });
    const { manager, tools } = make({ run, now: () => t });
    await manager.ensure(A);
    t += 60_000; // um minuto depois
    await manager.ensure(B);
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
    t += 2 * 3600_000; // duas horas depois
    await manager.ensure(C);
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(2);
  });

  it("o intervalo entre renovações é configurável: com 0, uma renovação recente não bloqueia a seguinte", async () => {
    let t = 1_000_000;
    const run = vi.fn(async () => {
      throw new OnlineVideoError("unknown", "algo");
    });
    const { manager, tools } = make({ run, now: () => t, refreshCooldownMs: 0 });
    await manager.ensure(A);
    t += 1; // um instante depois
    await manager.ensure(B);
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(2);
  });

  it.each(["private", "age", "geo", "live", "unavailable", "network", "disk"])(
    "erro '%s' é do vídeo ou da rede: não renova o yt-dlp",
    async (kind) => {
      const run = vi.fn(async () => {
        throw new OnlineVideoError(kind, "x");
      });
      const { manager, tools } = make({ run });
      expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind } });
      expect(tools.refreshYtdlp).not.toHaveBeenCalled();
      expect(run).toHaveBeenCalledTimes(1);
    }
  );

  it("exceção que não é OnlineVideoError vira 'unknown'", async () => {
    const run = vi.fn(async () => {
      throw new TypeError("bug");
    });
    const { manager } = make({ run });
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "unknown", message: "bug" } });
  });

  it("depois de falhar, o vídeo não fica marcado como em cache", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("private", "x");
    });
    const { manager } = make({ run });
    await manager.ensure(A);
    expect(fs.existsSync(path.join(dir, `${A}.mp4`))).toBe(false);
    expect((await manager.status()).count).toBe(0);
  });
});

describe("concorrência", () => {
  it("dois pedidos do mesmo vídeo viram um download, e os dois recebem o progresso", async () => {
    const gate = deferred();
    const run = vi.fn(async (opts) => {
      await gate.promise;
      return okRun()(opts);
    });
    const { manager } = make({ run });
    const e1 = [];
    const e2 = [];
    const p1 = manager.ensure(A, {}, (e) => e1.push(e.phase));
    const p2 = manager.ensure(A, {}, (e) => e2.push(e.phase));
    gate.resolve();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(r1).toBe(r2);
    expect(e2).toContain("done");
    expect(e1).toContain("done");
  });

  it("um download por vez: o segundo espera o primeiro terminar", async () => {
    const gate = deferred();
    const order = [];
    const run = vi.fn(async (opts) => {
      order.push(`start ${opts.id}`);
      if (opts.id === A) await gate.promise;
      const r = await okRun()(opts);
      order.push(`end ${opts.id}`);
      return r;
    });
    const { manager } = make({ run });
    const pA = manager.ensure(A);
    const pB = manager.ensure(B);
    await new Promise((r) => setTimeout(r, 30));
    expect(order).toEqual([`start ${A}`]);
    gate.resolve();
    await Promise.all([pA, pB]);
    expect(order).toEqual([`start ${A}`, `end ${A}`, `start ${B}`, `end ${B}`]);
  });

  it("uma falha não trava a fila: o próximo vídeo baixa normalmente", async () => {
    const good = okRun();
    const run = vi.fn(async (opts) => {
      if (opts.id === A) throw new OnlineVideoError("private", "x");
      return good(opts);
    });
    const { manager } = make({ run });
    const [rA, rB] = await Promise.all([manager.ensure(A), manager.ensure(B)]);
    expect(rA.ok).toBe(false);
    expect(rB.ok).toBe(true);
  });

  it("pedir de novo depois de terminar refaz o job (não fica preso no antigo)", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("network", "x");
    });
    const { manager } = make({ run });
    await manager.ensure(A);
    await manager.ensure(A);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("raias: o que é urgente não espera pré-download", () => {
  /** run que só termina quando o teste manda, por vídeo. */
  function gated() {
    const gates = { [A]: deferred(), [B]: deferred(), [C]: deferred() };
    const order = [];
    const good = okRun();
    const run = vi.fn(async (opts) => {
      order.push(`start ${opts.id}`);
      await gates[opts.id].promise;
      const r = await good(opts);
      order.push(`end ${opts.id}`);
      return r;
    });
    return { gates, order, run };
  }
  const tick = () => new Promise((r) => setTimeout(r, 30));

  it("projetar agora começa na hora, mesmo com um pré-download em andamento", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const bg = manager.ensure(A, { priority: "background" });
    await tick();
    const fg = manager.ensure(B);
    await tick();
    expect(order).toEqual([`start ${A}`, `start ${B}`]);
    gates[B].resolve();
    expect(await fg).toMatchObject({ ok: true, id: B });
    gates[A].resolve();
    expect(await bg).toMatchObject({ ok: true, id: A });
  });

  it("expõe somente o retrato agregado das raias para um incidente", async () => {
    const { gates, run } = gated();
    let clock = 10_000;
    const { manager, tools } = make({ run, now: () => clock });
    const bg = manager.ensure(A, { priority: "background" });
    const fg = manager.ensure(B);
    const queued = manager.ensure(C, { priority: "background" });
    await tick();

    clock += 2_500;
    const infoCalls = tools.info.mock.calls.length;
    const snapshot = manager.diagnosticSnapshot();
    expect(snapshot).toMatchObject({
      online_video_manager_initialized: true,
      online_video_active_count: 3,
      online_video_foreground_running: 1,
      online_video_background_running: 1,
      online_video_foreground_queued: 0,
      online_video_background_queued: 1,
    });
    expect(snapshot.online_video_jobs).toHaveLength(3);
    expect(snapshot.online_video_jobs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ priority: "foreground", lane: "foreground", phase: "downloading", age_bucket: "lt_10s" }),
        expect.objectContaining({ priority: "background", lane: "background", phase: "downloading", age_bucket: "lt_10s" }),
        expect.objectContaining({ priority: "background", lane: "queued", phase: "queued", age_bucket: "lt_10s" }),
      ])
    );
    expect(tools.info.mock.calls.length).toBe(infoCalls);
    expect(JSON.stringify(snapshot)).not.toContain(A);
    expect(JSON.stringify(snapshot)).not.toContain(B);
    expect(JSON.stringify(snapshot)).not.toContain(C);

    gates[A].resolve();
    gates[B].resolve();
    gates[C].resolve();
    await Promise.all([bg, fg, queued]);
  });

  it("pré-downloads entre si seguem em fila: um por vez", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const p1 = manager.ensure(A, { priority: "background" });
    const p2 = manager.ensure(B, { priority: "background" });
    await tick();
    expect(order).toEqual([`start ${A}`]);
    gates[A].resolve();
    await p1;
    await tick();
    expect(order).toContain(`start ${B}`);
    gates[B].resolve();
    await p2;
  });

  it("adia cache automático durante apresentação e retoma depois, sem atrasar pedido do operador", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run, presentationActive: true });
    const background = manager.ensure(A, { priority: "background" });
    await tick();
    expect(order).toEqual([]);

    const interactive = manager.ensure(B);
    await tick();
    expect(order).toEqual([`start ${B}`]);
    gates[B].resolve();
    expect(await interactive).toMatchObject({ ok: true, id: B });

    manager.setPresentationActive(false);
    await tick();
    expect(order).toContain(`start ${A}`);
    gates[A].resolve();
    expect(await background).toMatchObject({ ok: true, id: A });
    expect(order.filter((entry) => entry === `start ${A}`)).toHaveLength(1);
  });

  it("dois pedidos urgentes seguem em fila entre si", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const p1 = manager.ensure(A);
    const p2 = manager.ensure(B);
    await tick();
    expect(order).toEqual([`start ${A}`]);
    gates[A].resolve();
    await p1;
    await tick();
    gates[B].resolve();
    await p2;
    expect(order).toEqual([`start ${A}`, `end ${A}`, `start ${B}`, `end ${B}`]);
  });

  it("projetar um vídeo que esperava na fila de pré-download o passa para a frente", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const first = manager.ensure(A, { priority: "background" });
    const queued = manager.ensure(B, { priority: "background" });
    await tick();
    expect(order).toEqual([`start ${A}`]); // B espera atrás de A
    const urgent = manager.ensure(B); // o operador clicou em projetar B
    await tick();
    expect(order).toEqual([`start ${A}`, `start ${B}`]);
    expect(urgent).toBe(queued); // é o mesmo trabalho, só que agora com pressa
    gates[B].resolve();
    expect(await urgent).toMatchObject({ ok: true, id: B });
    gates[A].resolve();
    await first;
  });

  it("promover um pré-download que já baixa não o reinicia nem ocupa a raia urgente", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const bg = manager.ensure(A, { priority: "background" });
    await tick();
    const same = manager.ensure(A); // projetar o vídeo que já está baixando
    expect(same).toBe(bg);
    const other = manager.ensure(B); // e outro pedido urgente ainda começa na hora
    await tick();
    expect(order).toEqual([`start ${A}`, `start ${B}`]);
    expect(run).toHaveBeenCalledTimes(2);
    gates[A].resolve();
    gates[B].resolve();
    await Promise.all([bg, other]);
  });

  it("cancelar um pré-download na fila não trava a raia: o próximo baixa", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const p1 = manager.ensure(A, { priority: "background" });
    const p2 = manager.ensure(B, { priority: "background" });
    const p3 = manager.ensure(C, { priority: "background" });
    await tick();
    manager.cancel(B);
    expect(await p2).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    gates[A].resolve();
    await p1;
    await tick();
    expect(order).toContain(`start ${C}`);
    expect(order).not.toContain(`start ${B}`);
    gates[C].resolve();
    await p3;
  });

  it("cancelar um pedido promovido, ainda na fila, também o tira dela", async () => {
    const { gates, order, run } = gated();
    const { manager } = make({ run });
    const urgent = manager.ensure(C); // raia urgente ocupada
    const bg = manager.ensure(A, { priority: "background" }); // raia de pré-download ocupada
    const queued = manager.ensure(B, { priority: "background" }); // espera atrás de A
    await tick();
    manager.ensure(B); // promovido: passa a esperar atrás de C, na raia urgente
    manager.cancel(B);
    expect(await queued).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    gates[C].resolve();
    await urgent;
    await tick();
    expect(order).not.toContain(`start ${B}`); // a vaga de C não foi para um pedido cancelado
    gates[A].resolve();
    await bg;
  });

  it("não troca as ferramentas com outro download usando-as: falha normal, sem renovar o yt-dlp", async () => {
    const gate = deferred();
    const good = okRun();
    const run = vi.fn(async (opts) => {
      if (opts.id === A) {
        await gate.promise;
        return good(opts);
      }
      throw new OnlineVideoError("format", "extrator desatualizado");
    });
    const { manager, tools } = make({ run });
    const bg = manager.ensure(A, { priority: "background" });
    await new Promise((r) => setTimeout(r, 30));
    const res = await manager.ensure(B);
    expect(res).toMatchObject({ ok: false, error: { kind: "format" } });
    expect(tools.refreshYtdlp).not.toHaveBeenCalled();
    expect(tools.reset).not.toHaveBeenCalled();
    gate.resolve();
    await bg;
  });

  it("sozinho, o mesmo erro ainda renova o yt-dlp e tenta de novo", async () => {
    const good = okRun();
    let calls = 0;
    const run = vi.fn(async (opts) => {
      if (++calls === 1) throw new OnlineVideoError("format", "extrator desatualizado");
      return good(opts);
    });
    const { manager, tools } = make({ run });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
  });
});

describe("prepare (ferramentas de antemão)", () => {
  it("instala as ferramentas em silêncio quando faltam", async () => {
    const tools = fakeTools({ ready: vi.fn(() => false) });
    const { manager } = make({ tools });
    expect(await manager.prepare()).toMatchObject({ ok: true, ready: true });
    expect(tools.ensure).toHaveBeenCalledTimes(1);
  });

  it("já instaladas: não faz nada", async () => {
    const tools = fakeTools();
    const { manager } = make({ tools });
    expect(await manager.prepare()).toMatchObject({ ok: true, ready: true });
    expect(tools.ensure).not.toHaveBeenCalled();
  });

  it("falha vira resultado tratável, nunca exceção", async () => {
    const tools = fakeTools({
      ready: vi.fn(() => false),
      ensure: vi.fn(async () => {
        throw new OnlineVideoError("network", "sem rede");
      }),
    });
    const { manager } = make({ tools });
    expect(await manager.prepare()).toMatchObject({ ok: false, error: { kind: "network" } });
  });

  it("plataforma sem suporte: recusa sem tentar", async () => {
    const tools = fakeTools({ supported: false });
    const { manager } = make({ tools });
    expect(await manager.prepare()).toMatchObject({ ok: false, error: { kind: "unsupported" } });
    expect(tools.ensure).not.toHaveBeenCalled();
  });

  it("prepara também o provedor de PO token quando ele falta", async () => {
    let instalado = false;
    const tools = fakeTools({
      ready: () => true,
      potSupported: true,
      needsPot: () => !instalado,
      potReady: () => instalado,
      ensure: vi.fn(async ({ onProgress }) => {
        onProgress?.({ tool: "pot", received: 50, total: 100 });
        instalado = true;
        return { ytdlp: "/y", ffmpeg: "/f", pot: "/p", pluginDir: "/pl", potCacheDir: "/pc" };
      }),
    });
    const { manager } = make({ tools });
    const events = [];
    expect(await manager.prepare((e) => events.push(e))).toMatchObject({
      ok: true,
      pot: true,
      potSupported: true,
    });
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ phase: "tools", tool: "pot", phasePercent: 50 }),
      ])
    );
  });

  it("um vídeo pedido durante o preparo usa a mesma instalação (as ferramentas não são instaladas duas vezes)", async () => {
    let installed = false;
    const gate = deferred();
    const tools = fakeTools({
      ready: vi.fn(() => installed),
      ensure: vi.fn(async () => {
        await gate.promise;
        installed = true;
        return { ytdlp: "/fake/yt-dlp", ffmpeg: "/fake/ffmpeg" };
      }),
    });
    const { manager } = make({ tools });
    const preparing = manager.prepare();
    const playing = manager.ensure(A);
    gate.resolve();
    await preparing;
    expect(await playing).toMatchObject({ ok: true, installedTools: true });
    expect(tools.ensure).toHaveBeenCalledTimes(2); // dois pedidos, e é o tools que os une numa instalação só
  });
});

describe("PO token nos argumentos do yt-dlp", () => {
  it("passa plugin, CLI, cache e cliente para resolver e para o download completo", async () => {
    const resolve = vi.fn(async () => {
      throw new OnlineVideoError("format", "sem links diretos");
    });
    const run = okRun();
    const tools = fakeTools({
      ready: () => true,
      potSupported: true,
      potReady: () => true,
      paths: () => ({
        ytdlp: "/y",
        ffmpeg: "/f",
        pot: "/p",
        pluginDir: "/pl",
        potCacheDir: "/pc",
      }),
    });
    const { manager } = make({ tools, resolve, run });

    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    const esperado = {
      pluginDir: "/pl",
      potCli: "/p",
      potCacheDir: "/pc",
    };
    expect(resolve.mock.calls[0][0]).toMatchObject(esperado);
    expect(run.mock.calls[0][0]).toMatchObject(esperado);
  });
});

describe("manter o vídeo baixado", () => {
  it("baixar com keep marca o vídeo como mantido", async () => {
    const { manager } = make();
    await manager.ensure(A, { keep: true });
    expect(manager.store.isKept(A)).toBe(true);
    expect((await manager.list()).find((v) => v.id === A)).toMatchObject({ kept: true });
  });

  it("sem keep, o vídeo é só cache", async () => {
    const { manager } = make();
    await manager.ensure(A);
    expect(manager.store.isKept(A)).toBe(false);
  });

  it("pedir keep de um vídeo já em cache o marca sem baixar de novo", async () => {
    const { manager, run } = make();
    await manager.ensure(A);
    expect(manager.store.isKept(A)).toBe(false);
    const res = await manager.ensure(A, { keep: true });
    expect(res).toMatchObject({ ok: true, cached: true });
    expect(manager.store.isKept(A)).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keep pedido no meio de um download em curso vale ao terminar", async () => {
    const gate = deferred();
    const good = okRun();
    const run = vi.fn(async (opts) => {
      await gate.promise;
      return good(opts);
    });
    const { manager } = make({ run });
    const first = manager.ensure(A); // projeção, sem keep
    manager.ensure(A, { keep: true }); // o operador também mandou baixar e manter
    gate.resolve();
    await first;
    expect(manager.store.isKept(A)).toBe(true);
  });

  it("manter sobrevive ao despejo por cota, que leva só o automático", async () => {
    const t0 = Date.now() - 100_000;
    for (const [id, offset] of [[A, 0], [B, 1000]]) {
      fs.writeFileSync(path.join(dir, `${id}.mp4`), Buffer.alloc(100, 1));
      const t = new Date(t0 + offset);
      fs.utimesSync(path.join(dir, `${id}.mp4`), t, t);
    }
    const { manager } = make({ run: okRun(100), maxBytes: 150 });
    expect(manager.keep(A)).toBe(true); // o mais antigo, mas o operador o quer
    await manager.ensure(C);
    expect(fs.existsSync(path.join(dir, `${A}.mp4`))).toBe(true);
    expect(fs.existsSync(path.join(dir, `${B}.mp4`))).toBe(false);
    expect(fs.existsSync(path.join(dir, `${C}.mp4`))).toBe(true);
  });

  it("keep recusa ID inválido e vídeo que não está no disco", () => {
    const { manager } = make();
    expect(manager.keep("../x")).toBe(false);
    expect(manager.keep(A)).toBe(false);
  });

  it("remove tira também a marca", async () => {
    const { manager } = make();
    await manager.ensure(A, { keep: true });
    await manager.remove(A);
    expect(manager.store.isKept(A)).toBe(false);
    expect(await manager.list()).toEqual([]);
  });
});

describe("cancelamento", () => {
  it("cancela o download em andamento e o runner recebe o sinal", async () => {
    let signal;
    const run = vi.fn(
      (opts) =>
        new Promise((_res, rej) => {
          signal = opts.signal;
          opts.signal.addEventListener("abort", () => rej(new OnlineVideoError("cancelled", "c")));
        })
    );
    const { manager } = make({ run });
    const p = manager.ensure(A);
    await new Promise((r) => setTimeout(r, 20));
    expect(manager.cancel(A)).toBe(true);
    expect(await p).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(signal.aborted).toBe(true);
  });

  it("cancelar um vídeo que estava na fila o tira dela sem nunca baixá-lo", async () => {
    const gate = deferred();
    const run = vi.fn(async (opts) => {
      if (opts.id === A) await gate.promise;
      return okRun()(opts);
    });
    const { manager } = make({ run });
    const pA = manager.ensure(A);
    const pB = manager.ensure(B);
    await new Promise((r) => setTimeout(r, 20));
    expect(manager.cancel(B)).toBe(true);
    expect(await pB).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    gate.resolve();
    expect(await pA).toMatchObject({ ok: true });
    expect(run.mock.calls.map((c) => c[0].id)).toEqual([A]);
  });

  it("cancelar e pedir o mesmo vídeo na hora baixa de verdade, sem pegar carona no job que ainda está morrendo", async () => {
    const good = okRun();
    const events = [];
    let calls = 0;
    const run = vi.fn(async (opts) => {
      const n = ++calls;
      events.push(`start ${n}`);
      if (n === 1) {
        // O yt-dlp leva um instante para sair depois do sinal.
        return new Promise((_, reject) =>
          opts.signal.addEventListener("abort", () =>
            setTimeout(() => {
              events.push("end 1 (cancelado)");
              reject(new OnlineVideoError("cancelled", "Download cancelado"));
            }, 40)
          )
        );
      }
      const r = await good(opts);
      events.push(`end ${n}`);
      return r;
    });
    const { manager } = make({ run });

    const first = manager.ensure(A);
    await new Promise((r) => setTimeout(r, 20));
    manager.cancel(A);
    const second = manager.ensure(A); // o operador clicou de novo, com o job antigo ainda saindo

    expect(await first).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(await second).toMatchObject({ ok: true, id: A, cached: false });
    expect(run).toHaveBeenCalledTimes(2);
    // Um de cada vez na mesma pasta de parciais: o novo só começa depois que o antigo saiu.
    expect(events).toEqual(["start 1", "end 1 (cancelado)", "start 2", "end 2"]);
  });

  it("pedir de novo um vídeo cancelado que já saiu também baixa normalmente", async () => {
    const { manager, run } = make();
    const first = manager.ensure(A);
    manager.cancel(A);
    await first;
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("cancelar o que não está em andamento devolve false", () => {
    const { manager } = make();
    expect(manager.cancel(A)).toBe(false);
    expect(manager.cancel("../x")).toBe(false);
  });

  it("cancelAll derruba o que roda e o que espera", async () => {
    const run = vi.fn(
      (opts) =>
        new Promise((_res, rej) => {
          opts.signal.addEventListener("abort", () => rej(new OnlineVideoError("cancelled", "c")));
        })
    );
    const { manager } = make({ run });
    const ps = [manager.ensure(A), manager.ensure(B), manager.ensure(C)];
    await new Promise((r) => setTimeout(r, 20));
    manager.cancelAll();
    const results = await Promise.all(ps);
    expect(results.every((r) => r.ok === false && r.error.kind === "cancelled")).toBe(true);
    expect((await manager.status()).active).toEqual([]);
  });

  it("depois de cancelar, dá para baixar o mesmo vídeo de novo", async () => {
    let first = true;
    const good = okRun();
    const run = vi.fn((opts) => {
      if (first) {
        first = false;
        return new Promise((_res, rej) => {
          opts.signal.addEventListener("abort", () => rej(new OnlineVideoError("cancelled", "c")));
        });
      }
      return good(opts);
    });
    const { manager } = make({ run });
    const p = manager.ensure(A);
    await new Promise((r) => setTimeout(r, 20));
    manager.cancel(A);
    await p;
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
  });
});

describe("cache", () => {
  it("despeja os menos usados quando passa da cota, poupando o recém-baixado", async () => {
    const t0 = Date.now() - 100_000;
    for (const [id, offset] of [[A, 0], [B, 1000]]) {
      fs.writeFileSync(path.join(dir, `${id}.mp4`), Buffer.alloc(100, 1));
      const t = new Date(t0 + offset);
      fs.utimesSync(path.join(dir, `${id}.mp4`), t, t);
    }
    const { manager } = make({ run: okRun(100), maxBytes: 250 });
    await manager.ensure(C);
    expect(fs.existsSync(path.join(dir, `${A}.mp4`))).toBe(false); // o mais antigo saiu
    expect(fs.existsSync(path.join(dir, `${B}.mp4`))).toBe(true);
    expect(fs.existsSync(path.join(dir, `${C}.mp4`))).toBe(true);
  });

  it("cota menor que o próprio vídeo não apaga o vídeo que acabou de baixar", async () => {
    const { manager } = make({ run: okRun(500), maxBytes: 10 });
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(fs.existsSync(path.join(dir, `${A}.mp4`))).toBe(true);
  });

  it("falha ao despejar nunca invalida o download que deu certo", async () => {
    const { manager } = make({ maxBytes: 5 });
    manager.store.evict = async () => {
      throw new Error("EBUSY");
    };
    expect(await manager.ensure(A)).toMatchObject({ ok: true });
  });

  it("status conta vídeos e bytes, e lista o que está baixando", async () => {
    const gate = deferred();
    const run = vi.fn(async (opts) => {
      if (opts.id === B) await gate.promise;
      return okRun(40)(opts);
    });
    const { manager } = make({ run });
    await manager.ensure(A);
    const pB = manager.ensure(B);
    await new Promise((r) => setTimeout(r, 20));
    const during = await manager.status();
    expect(during).toMatchObject({ supported: true, count: 1, size: 40, active: [B], cacheDir: dir });
    gate.resolve();
    await pB;
    expect(await manager.status()).toMatchObject({ count: 2, size: 80, active: [] });
  });

  it("remove apaga o vídeo e cancela o download dele", async () => {
    const { manager } = make();
    await manager.ensure(A);
    expect(await manager.remove(A)).toBe(true);
    expect(manager.store.has(A)).toBe(false);
    expect(await manager.remove("../x")).toBe(false);
  });

  it("remove espera o job cancelado e não deixa ele republicar o MP4", async () => {
    const gate = deferred();
    const run = vi.fn(async ({ outDir, id }) => {
      // Simula um processo externo que só devolve depois de receber o abort.
      await gate.promise;
      fs.mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `${id}.mp4`);
      fs.writeFileSync(file, Buffer.alloc(10, 1));
      return { file, size: 10, meta: { height: 1080 } };
    });
    const { manager } = make({ run });
    const downloading = manager.ensure(A);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    const removing = manager.remove(A);
    gate.resolve();

    expect(await downloading).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(await removing).toBe(true);
    expect(await manager.list()).toEqual([]);
  });

  it("remove apaga o MP4 se o abort chegar durante a publicação final", async () => {
    const moved = deferred();
    const releaseMove = deferred();
    const originalMove = fsExtra.rename;
    const move = vi.spyOn(fsExtra, "rename").mockImplementation(async (...args) => {
      await originalMove(...args);
      moved.resolve();
      await releaseMove.promise;
    });
    try {
      const { manager } = make();
      const downloading = manager.ensure(A);
      await moved.promise;

      const removing = manager.remove(A);
      releaseMove.resolve();

      expect(await downloading).toMatchObject({ ok: false, error: { kind: "cancelled" } });
      expect(await removing).toBe(true);
      expect(await manager.list()).toEqual([]);
    } finally {
      move.mockRestore();
    }
  });

  it("clear esvazia o cache e devolve quantos eram", async () => {
    const { manager } = make();
    await manager.ensure(A);
    await manager.ensure(B);
    expect(await manager.clear()).toBe(2);
    expect(await manager.list()).toEqual([]);
  });

  it("clear espera o job cancelado e não deixa ele republicar o MP4", async () => {
    const gate = deferred();
    const run = vi.fn(async ({ outDir, id }) => {
      // Simula um processo externo que só devolve depois de receber o abort.
      await gate.promise;
      fs.mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `${id}.mp4`);
      fs.writeFileSync(file, Buffer.alloc(10, 1));
      return { file, size: 10, meta: { height: 1080 } };
    });
    const { manager } = make({ run });
    const downloading = manager.ensure(A);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    const clearing = manager.clear();
    gate.resolve();

    expect(await downloading).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(await clearing).toBe(0);
    expect(await manager.list()).toEqual([]);
  });

  it("clear cancela stream já resolvido que ainda não registrou job", async () => {
    const entered = deferred();
    const release = deferred();
    const fetchRange = vi.fn();
    const { manager } = make({
      resolve: async () => ({
        video: { url: "https://example.test/video", size: 10 },
        audio: { url: "https://example.test/audio", size: 10 },
        muxed: false,
        duration: 1,
      }),
      fetchRange,
      freeBytes: async () => {
        entered.resolve();
        await release.promise;
        return MIN_FREE_BYTES * 10;
      },
    });
    const opening = manager.stream(A);
    await entered.promise;

    await manager.clear();
    release.resolve();

    expect(await opening).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(fetchRange).not.toHaveBeenCalled();
    expect((await manager.status()).active).toEqual([]);
  });

  it("remove cancela stream já resolvido que ainda não registrou job", async () => {
    const entered = deferred();
    const release = deferred();
    const fetchRange = vi.fn();
    const { manager } = make({
      resolve: async () => ({
        video: { url: "https://example.test/video", size: 10 },
        audio: { url: "https://example.test/audio", size: 10 },
        muxed: false,
        duration: 1,
      }),
      fetchRange,
      freeBytes: async () => {
        entered.resolve();
        await release.promise;
        return MIN_FREE_BYTES * 10;
      },
    });
    const opening = manager.stream(A);
    await entered.promise;

    expect(await manager.remove(A)).toBe(true);
    release.resolve();

    expect(await opening).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(fetchRange).not.toHaveBeenCalled();
  });

  it("remove cancela se o abort chegar durante o despejo final", async () => {
    const entered = deferred();
    const release = deferred();
    const { manager } = make();
    manager.store.evict = async () => {
      entered.resolve();
      await release.promise;
    };
    const downloading = manager.ensure(A);
    await entered.promise;

    const removing = manager.remove(A);
    release.resolve();

    expect(await downloading).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(await removing).toBe(true);
    expect(await manager.list()).toEqual([]);
  });

  it("init varre parciais velhos", async () => {
    const { manager } = make();
    const velho = manager.store.partialDirFor(A);
    fs.mkdirSync(velho, { recursive: true });
    const old = new Date(Date.now() - 3 * 24 * 3600_000);
    fs.utimesSync(velho, old, old);
    expect(await manager.init()).toBe(1);
  });
});

describe("barra de progresso única", () => {
  const collect = (events) => events.map((e) => e.percent);
  const nonDecreasing = (xs) => xs.every((x, i) => i === 0 || x >= xs[i - 1]);

  it("na primeira vez: ferramentas ocupam o começo, o vídeo o resto, e a barra só sobe", async () => {
    const tools = fakeTools({
      ready: vi.fn(() => false),
      ensure: vi.fn(async ({ onProgress }) => {
        for (const p of [0, 50, 100]) onProgress({ tool: "yt-dlp", received: p, total: 100 });
        for (const p of [0, 50, 100]) onProgress({ tool: "ffmpeg", received: p, total: 100 });
        return { ytdlp: "/y", ffmpeg: "/f" };
      }),
    });
    const run = vi.fn(async (opts) => {
      for (const p of [0, 40, 80, 99]) opts.onProgress({ percent: p, downloaded: p, total: 99 });
      return okRun()(opts);
    });
    const { manager } = make({ tools, run, now: (() => { let t = 0; return () => (t += 1000); })() });
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));

    const percents = collect(events);
    expect(nonDecreasing(percents)).toBe(true);
    const toolsPhase = events.filter((e) => e.phase === "tools").map((e) => e.percent);
    const downloading = events.filter((e) => e.phase === "downloading");
    expect(Math.max(...toolsPhase)).toBeLessThanOrEqual(25);
    expect(Math.min(...downloading.map((e) => e.percent))).toBeGreaterThanOrEqual(25);
    expect(Math.max(...downloading.map((e) => e.percent))).toBeLessThanOrEqual(99);
    expect(events.at(-1)).toMatchObject({ phase: "done", percent: 100 });
    // o texto "Baixando N%" deve falar do vídeo, não da barra geral
    expect(downloading.map((e) => e.phasePercent)).toEqual(expect.arrayContaining([0, 40, 80, 99]));
  });

  it("com as ferramentas prontas o vídeo usa a barra inteira, de 0 a 99", async () => {
    const run = vi.fn(async (opts) => {
      for (const p of [0, 50, 99]) opts.onProgress({ percent: p });
      return okRun()(opts);
    });
    const { manager } = make({ run, now: (() => { let t = 0; return () => (t += 1000); })() });
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));
    const downloading = events.filter((e) => e.phase === "downloading").map((e) => e.percent);
    expect(downloading[0]).toBe(0);
    expect(Math.max(...downloading)).toBe(99);
    expect(nonDecreasing(collect(events))).toBe(true);
  });

  it("uma nova tentativa (yt-dlp renovado) não faz a barra voltar atrás", async () => {
    let attempt = 0;
    const good = okRun();
    const run = vi.fn(async (opts) => {
      if (attempt++ === 0) {
        opts.onProgress({ percent: 70 });
        throw new OnlineVideoError("forbidden", "HTTP Error 403");
      }
      opts.onProgress({ percent: 5 });
      return good(opts);
    });
    const { manager } = make({ run, now: (() => { let t = 0; return () => (t += 1000); })() });
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));
    const percents = collect(events);
    expect(nonDecreasing(percents)).toBe(true);
    expect(Math.max(...percents.slice(0, -1))).toBeLessThan(100);
    expect(events.filter((e) => e.phase === "downloading").every((e) => e.percent >= 0)).toBe(true);
    expect(percents.filter((p) => p >= 69 && p < 100).length).toBeGreaterThan(0);
  });

  it("o erro não carrega percentual enganoso", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("private", "x");
    });
    const { manager } = make({ run });
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));
    expect(events.at(-1)).toMatchObject({ phase: "error", percent: 0, kind: "private" });
  });
});

describe("progresso", () => {
  it("não inunda o renderer: eventos de progresso são espaçados", async () => {
    let t = 0;
    const run = vi.fn(async (opts) => {
      for (let i = 1; i <= 100; i++) {
        t += 10; // 10 ms entre eventos
        opts.onProgress({ percent: i / 2, downloaded: i, total: 100, speed: 1, eta: 1 });
      }
      return okRun()(opts);
    });
    const { manager } = make({ run, now: () => t });
    const downloading = [];
    await manager.ensure(A, {}, (e) => {
      if (e.phase === "downloading" && e.percent > 0) downloading.push(e);
    });
    // 100 eventos em 1 s, com 250 ms de intervalo mínimo: cerca de 4 chegam ao renderer
    expect(downloading.length).toBeGreaterThanOrEqual(3);
    expect(downloading.length).toBeLessThanOrEqual(6);
  });

  it("ouvinte que lança não derruba o download", async () => {
    const { manager } = make();
    const res = await manager.ensure(A, {}, () => {
      throw new Error("janela fechada");
    });
    expect(res.ok).toBe(true);
  });

  it("emite a fase 'error' com o tipo quando falha", async () => {
    const run = vi.fn(async () => {
      throw new OnlineVideoError("geo", "x");
    });
    const { manager } = make({ run });
    const events = [];
    await manager.ensure(A, {}, (e) => events.push(e));
    expect(events.at(-1)).toMatchObject({ phase: "error", kind: "geo" });
  });
});

describe("stream (tocar já, enquanto baixa uma vez só)", () => {
  const GV = "https://rr1---sn-x.googlevideo.com/videoplayback";
  const VURL = `${GV}?kind=video`;
  const AURL = `${GV}?kind=audio`;
  const bytes = (n, seed) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 7 + seed) % 251));

  /** Um YouTube falso (só os pedaços em memória) e um ffmpeg falso, ligados a um gerenciador de verdade. */
  function makeStream(overrides = {}) {
    const video = bytes(6000, 1);
    const audio = bytes(2000, 2);
    const log = [];
    const gate = overrides.gate; // {promise}: segura os pedaços até o teste soltar
    const fetchRange = vi.fn(async (url, start, end, { signal } = {}) => {
      log.push({ kind: url === VURL ? "video" : "audio", start, end });
      if (gate) {
        // como o HTTP de verdade: cancelar interrompe o pedido em voo
        await Promise.race([
          gate.promise,
          new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new OnlineVideoError("cancelled", "Cancelado")))),
        ]);
      }
      if (overrides.fetchFails) throw overrides.fetchFails;
      const src = url === VURL ? video : audio;
      return { data: Buffer.from(src.subarray(start, end + 1)), total: src.length };
    });
    const resolve = overrides.resolve ?? vi.fn(async ({ id }) => {
      if (overrides.failFor?.includes(id)) return noDirectLinks();
      return {
        video: { url: VURL, size: video.length, height: 1080, vcodec: "avc1.640028", ext: "mp4" },
        audio: { url: AURL, size: audio.length, acodec: "mp4a.40.2", ext: "m4a" },
        muxed: false,
        duration: 60,
        expiresAt: 1789960552000,
      };
    });
    const mux = overrides.mux ?? vi.fn(async ({ video: v, audio: a, out }) => {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.concat([fs.readFileSync(v), fs.readFileSync(a)]));
      return { file: out, size: fs.statSync(out).size };
    });
    const made = make({ resolve, fetchRange, mux, ...overrides.cfg });
    return { ...made, resolve, fetchRange, mux, log, video, audio };
  }

  const read = async (served) => Buffer.from(await new Response(served.body).arrayBuffer());

  it("leitor continua streaming privado sem publicar MP4 na pasta compartilhada", async () => {
    const shared = path.join(dir, "shared");
    const workDir = path.join(dir, "private");
    const { manager, mux, video } = makeStream({ cfg: {
      dir: shared, workDir, canWrite: () => false, canMaintain: () => false,
    } });
    expect(await manager.stream(A)).toMatchObject({ ok: true, cached: false });
    const response = manager.serveStream(A, "video", null);
    expect(await read(response)).toEqual(video);
    await vi.waitFor(() => expect(manager.diagnosticSnapshot().online_video_active_count).toBe(0));
    expect(fs.existsSync(shared)).toBe(false);
    expect(mux).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(true);
    await manager.close();
  });

  it("mede resolução e abertura separadamente, sem confundir cache com rede", async () => {
    let clock = 0;
    const { openSession } = require("../onlineVideo/progressive.js");
    const { manager, resolve } = makeStream({ cfg: {
      monotonicNow: () => clock,
      openSession: async (options) => { clock += 40; return openSession(options); },
    } });
    const resolveLinks = resolve.getMockImplementation();
    resolve.mockImplementation(async (options) => { clock += 120; return resolveLinks(options); });
    const first = await manager.stream(A);
    expect(first.timings).toEqual({ resolve_ms: 120, session_open_ms: 40, join_wait_ms: 0, total_ms: 160 });
    await manager.ensure(A);
    const cached = await manager.stream(A);
    expect(cached.cached).toBe(true);
    expect(cached.timings).toEqual({ resolve_ms: 0, session_open_ms: 0, join_wait_ms: 0, total_ms: 0 });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  describe("prefetch", () => {
    /** Um pouco antes do `expiresAt` dos links falsos, com folga maior que a margem. */
    const BEFORE_EXPIRY = 1789960552000 - 2 * 60 * 60 * 1000;

    it("resolve antes do play e o stream seguinte não consulta o YouTube de novo", async () => {
      const { manager, resolve } = makeStream({ cfg: { now: () => BEFORE_EXPIRY } });
      expect(await manager.prefetch(A)).toEqual({ ok: true });
      expect(await manager.prefetch(A)).toEqual({ ok: true, cached: true });
      const played = await manager.stream(A);
      expect(played.ok).toBe(true);
      expect(resolve).toHaveBeenCalledTimes(1);
      await manager.ensure(A);
    });

    it("links perto de vencer são resolvidos de novo no play", async () => {
      let clock = BEFORE_EXPIRY;
      const { manager, resolve } = makeStream({ cfg: { now: () => clock } });
      await manager.prefetch(A);
      clock = 1789960552000 - 60 * 1000;
      expect((await manager.stream(A)).ok).toBe(true);
      expect(resolve).toHaveBeenCalledTimes(2);
      await manager.ensure(A);
    });

    it("depois de um bloqueio \"não é um robô\", para de adiantar consultas", async () => {
      const { manager, resolve } = makeStream({ cfg: { now: () => BEFORE_EXPIRY } });
      manager.noteBlocked();
      expect(await manager.prefetch(A)).toEqual({ ok: true, skipped: "blocked" });
      expect(resolve).not.toHaveBeenCalled();
    });

    it("não resolve o que já está baixado nem aceita ID inválido", async () => {
      const { manager, resolve } = makeStream({ cfg: { now: () => BEFORE_EXPIRY } });
      await manager.stream(A);
      await manager.ensure(A);
      resolve.mockClear();
      expect(await manager.prefetch(A)).toEqual({ ok: true, skipped: "ready" });
      expect(resolve).not.toHaveBeenCalled();
      expect((await manager.prefetch("../x")).ok).toBe(false);
    });
  });

  it("join mede somente sua espera pelo job existente sem repetir resolução/probe", async () => {
    let clock = 0;
    const entering = deferred();
    const gate = deferred();
    const { openSession } = require("../onlineVideo/progressive.js");
    const open = vi.fn(async (options) => {
      entering.resolve();
      await gate.promise;
      return openSession(options);
    });
    const { manager, resolve } = makeStream({ cfg: { monotonicNow: () => clock, openSession: open } });
    const first = manager.stream(A);
    await entering.promise;
    const second = manager.stream(A);
    clock += 75;
    gate.resolve();
    const [owner, joined] = await Promise.all([first, second]);
    expect(owner.timings.session_open_ms).toBe(75);
    expect(joined.timings).toEqual({ resolve_ms: 0, session_open_ms: 0, join_wait_ms: 75, total_ms: 75 });
    expect(open).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledTimes(1);
    await manager.ensure(A);
  });

  it("cancelar durante a abertura da sessão não devolve stream pronto", async () => {
    const entering = deferred();
    const release = deferred();
    const { openSession } = require("../onlineVideo/progressive.js");
    const open = vi.fn(async (options) => {
      entering.resolve();
      await release.promise;
      return openSession(options);
    });
    const { manager } = makeStream({ cfg: { openSession: open } });
    const opening = manager.stream(A);
    await entering.promise;

    const removing = manager.remove(A);
    release.resolve();

    expect(await opening).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(await removing).toBe(true);
    expect((await manager.status()).active).toEqual([]);
  });

  it("stream que esperou remoção também espera clear iniciado nesse intervalo", async () => {
    const downloadGate = deferred();
    const clearEntered = deferred();
    const releaseClear = deferred();
    const { manager, resolve } = makeStream({ gate: downloadGate });
    expect((await manager.stream(A)).ok).toBe(true);
    const removing = manager.remove(A);
    const restarting = manager.stream(A);
    manager.store.clear = async () => {
      clearEntered.resolve();
      await releaseClear.promise;
      return 0;
    };
    const clearing = manager.clear();

    downloadGate.resolve();
    await clearEntered.promise;
    await Promise.resolve();
    expect(resolve).toHaveBeenCalledTimes(1);

    releaseClear.resolve();
    await Promise.all([removing, clearing]);
    expect(await restarting).toMatchObject({ ok: true });
  });

  it("nova sessão espera o descarte assíncrono da sessão anterior do mesmo vídeo", async () => {
    const disposeEntered = deferred();
    const releaseDispose = deferred();
    const { openSession } = require("../onlineVideo/progressive.js");
    let opened = 0;
    const open = vi.fn(async (options) => {
      const session = await openSession(options);
      if (opened++ === 0) {
        const dispose = session.dispose.bind(session);
        session.dispose = async () => {
          disposeEntered.resolve();
          await releaseDispose.promise;
          return dispose();
        };
      }
      return session;
    });
    const { manager } = makeStream({ cfg: { openSession: open } });
    expect((await manager.ensure(A)).ok).toBe(true);
    await disposeEntered.promise;

    const removing = manager.remove(A);
    const restarting = manager.stream(A);
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);

    releaseDispose.resolve();
    expect(await removing).toBe(true);
    expect(await restarting).toMatchObject({ ok: true });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("sweep não deixa descarte antigo apagar a nova sessão do mesmo vídeo", async () => {
    const disposeEntered = deferred();
    const releaseDispose = deferred();
    const { openSession } = require("../onlineVideo/progressive.js");
    let now = 1;
    let opened = 0;
    const open = vi.fn(async (options) => {
      const session = await openSession(options);
      if (opened++ === 0) {
        const dispose = session.dispose.bind(session);
        session.dispose = async () => {
          disposeEntered.resolve();
          await releaseDispose.promise;
          return dispose();
        };
      }
      return session;
    });
    const { manager } = makeStream({ cfg: { now: () => now, openSession: open } });
    expect((await manager.stream(A)).ok).toBe(true);
    expect((await manager.ensure(A)).ok).toBe(true);
    now = SESSION_IDLE_MS + 2;

    const sweeping = manager.stream(B);
    await disposeEntered.promise;
    const removing = manager.remove(A);
    const restarting = manager.stream(A);
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);

    releaseDispose.resolve();
    expect(await removing).toBe(true);
    expect(await restarting).toMatchObject({ ok: true });
    expect(await sweeping).toMatchObject({ ok: true });
    expect(open).toHaveBeenCalledTimes(3);
  });

  it("limita durações no resultado IPC mesmo com relógio injetado extremo", async () => {
    let clock = 0;
    const { manager, resolve } = makeStream({ cfg: { monotonicNow: () => clock } });
    const resolveLinks = resolve.getMockImplementation();
    resolve.mockImplementation(async (options) => { clock = 999_999_999; return resolveLinks(options); });
    const result = await manager.stream(A);
    expect(result.timings.resolve_ms).toBe(600_000);
    expect(result.timings.total_ms).toBe(600_000);
    expect(Object.values(result.timings).every((value) => Number.isFinite(value) && value >= 0 && value <= 600_000)).toBe(true);
    await manager.ensure(A);
  });

  it("marca stream ativo apenas no retrato local de incidente", async () => {
    const gate = deferred();
    const { manager } = makeStream({ gate });
    await manager.stream(A);

    const snapshot = manager.diagnosticSnapshot();
    expect(snapshot).toMatchObject({
      online_video_active_count: 1,
      online_video_session_count: 1,
      online_video_streaming: 1,
      online_video_foreground_running: 0,
      online_video_background_running: 0,
    });
    expect(snapshot.online_video_jobs).toEqual([
      expect.objectContaining({ priority: "foreground", lane: "streaming", phase: "downloading", played: true, age_bucket: "lt_10s" }),
    ]);

    gate.resolve();
    await manager.ensure(A);
  });

  it("guarda só o tipo, trilha e tempo aproximado da última falha progressiva", async () => {
    const videoGate = deferred();
    let clock = 1_000;
    const fetchRange = vi.fn(async (url, start, end) => {
      if (url === VURL) {
        await videoGate.promise;
        throw new OnlineVideoError("forbidden", "https://secret.example/path?token=private");
      }
      return { data: Buffer.alloc(end - start + 1), total: 2000 };
    });
    const { manager } = makeStream({ cfg: { fetchRange, now: () => clock } });
    expect((await manager.status()).last_stream_failure).toBeNull();
    expect((await manager.stream(A)).ok).toBe(true);
    const finishing = manager.ensure(A);
    videoGate.resolve();
    expect(await finishing).toMatchObject({ ok: false, error: { kind: "forbidden" } });

    const expected = {
      kind: "forbidden",
      track: "video",
      phase: "downloading",
      elapsed_bucket: "lt_10s",
      age_bucket: "lt_10s",
    };
    expect(manager.diagnosticSnapshot().last_stream_failure).toEqual(expected);
    expect((await manager.status()).last_stream_failure).toEqual(expected);
    expect(JSON.stringify(expected)).not.toContain("secret.example");
    expect(JSON.stringify(expected)).not.toContain(A);
    clock += 5 * 60 * 1000;
    expect(manager.diagnosticSnapshot().last_stream_failure).toBeNull();
    expect((await manager.status()).last_stream_failure).toBeNull();
  });

  it("emite uma vez a falha da trilha depois que stream entregou a sessão a dois pedidos", async () => {
    const gate = deferred();
    const onStreamFailure = vi.fn();
    const { manager } = makeStream({
      gate,
      fetchFails: new OnlineVideoError("forbidden", "https://secret.example/video?token=private"),
      cfg: { onStreamFailure },
    });
    const [first, joined] = await Promise.all([manager.stream(A), manager.stream(A)]);
    expect(first.ok).toBe(true);
    expect(joined.ok).toBe(true);
    expect(onStreamFailure).not.toHaveBeenCalled();

    gate.resolve();
    expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "forbidden" } });
    expect(onStreamFailure).toHaveBeenCalledTimes(1);
    expect(onStreamFailure).toHaveBeenCalledWith({
      kind: "forbidden", track: "video", phase: "downloading", elapsed_bucket: "lt_10s", age_bucket: "lt_10s",
    });
    expect(JSON.stringify(onStreamFailure.mock.calls)).not.toMatch(/secret|private|https|aaaaaaaaaaa/);
  });

  it("não emite incidente ao cancelar nem para pré-download sem stream entregue", async () => {
    const gate = deferred();
    const onStreamFailure = vi.fn();
    const { manager } = makeStream({ gate, cfg: { onStreamFailure } });
    expect((await manager.stream(A)).ok).toBe(true);
    manager.cancel(A);
    gate.resolve();
    await vi.waitFor(() => expect(manager.diagnosticSnapshot().online_video_active_count).toBe(0));
    expect(onStreamFailure).not.toHaveBeenCalled();

    const background = makeStream({
      fetchFails: new OnlineVideoError("network", "Falha no pré-download"),
      cfg: { onStreamFailure },
    });
    // O pré-download não chegou a entregar stream; ao falhar nas trilhas diretas
    // ele agora tenta o download completo e conclui sem incidente de tela.
    expect(await background.manager.ensure(B, { priority: "background" })).toMatchObject({ ok: true });
    expect(onStreamFailure).not.toHaveBeenCalled();

    const opening = makeStream({ cfg: {
      onStreamFailure,
      openSession: async () => { throw new OnlineVideoError("network", "Falha antes do retorno"); },
    } });
    expect(await opening.manager.stream(C)).toMatchObject({ ok: false, error: { kind: "network" } });
    expect(onStreamFailure).not.toHaveBeenCalled();
  });

  it("não registra cancelamento intencional como falha progressiva", async () => {
    const gate = deferred();
    const { manager } = makeStream({ gate });
    await manager.stream(A);
    expect(manager.cancel(A)).toBe(true);
    gate.resolve();
    await vi.waitFor(() => expect(manager.diagnosticSnapshot().online_video_active_count).toBe(0));
    expect(manager.diagnosticSnapshot().last_stream_failure).toBeNull();
  });

  it("não confunde erro de pré-download não reproduzido com falha do stream em tela", async () => {
    const fetchRange = vi.fn(async () => {
      throw new OnlineVideoError("network", "Falha no pré-download");
    });
    const { manager } = makeStream({ cfg: { fetchRange } });
    // Sem stream entregue, a falha das trilhas diretas cai no download completo.
    expect(await manager.ensure(A, { priority: "background" })).toMatchObject({ ok: true });
    expect(manager.diagnosticSnapshot().last_stream_failure).toBeNull();
  });

  it("devolve endereços do próprio app (nunca o link do YouTube) e a janela já lê o vídeo por eles", async () => {
    const { manager, video, audio } = makeStream();
    const res = await manager.stream(A);
    expect(res).toMatchObject({
      ok: true,
      id: A,
      cached: false,
      muxed: false,
      duration: 60,
      video: { url: `louvorja://onlinestream/${A}/video`, height: 1080 },
      audio: { url: `louvorja://onlinestream/${A}/audio` },
    });
    expect(JSON.stringify(res)).not.toContain("googlevideo");
    expect((await read(manager.serveStream(A, "video", "bytes=0-99"))).equals(video.subarray(0, 100))).toBe(true);
    expect((await read(manager.serveStream(A, "audio", "bytes=100-199"))).equals(audio.subarray(100, 200))).toBe(true);
  });

  it("baixa cada trilha uma vez só, por mais janelas que leiam", async () => {
    const { manager, log, video } = makeStream();
    await manager.stream(A);
    const readers = await Promise.all(
      [1, 2, 3, 4].map(() => read(manager.serveStream(A, "video", "bytes=0-5999")))
    );
    for (const r of readers) expect(r.equals(video)).toBe(true);
    await manager.ensure(A); // espera o job
    expect(log.filter((r) => r.kind === "video")).toHaveLength(1);
    expect(log.filter((r) => r.kind === "audio")).toHaveLength(1);
  });

  it("quando as trilhas terminam, o ffmpeg só as junta e o MP4 entra no cache como um download normal", async () => {
    const { manager, mux, run, tools } = makeStream();
    await manager.stream(A);
    const done = await manager.ensure(A, {}, () => {}); // quem já pede o download se junta ao job
    expect(done).toMatchObject({ ok: true, id: A, url: `louvorja://onlinevideo/${A}.mp4`, cached: false });
    expect(mux).toHaveBeenCalledTimes(1);
    expect(mux.mock.calls[0][0]).toMatchObject({ ffmpeg: "/fake/ffmpeg" });
    expect(manager.store.has(A)).toBe(true);
    expect(fs.existsSync(path.join(workDir, ".partial", A))).toBe(false);
    expect(run).not.toHaveBeenCalled(); // o yt-dlp nem entrou no download
    expect(tools.refreshYtdlp).not.toHaveBeenCalled();
  });

  it("o download em segundo plano de quem já toca se junta ao job, sem abrir outro nem baixar de novo", async () => {
    const { manager, run, log } = makeStream();
    await manager.stream(A);
    const events = [];
    const res = await manager.ensure(A, { priority: "background" }, (e) => events.push(e));
    expect(res.ok).toBe(true);
    expect(run).not.toHaveBeenCalled();
    expect(log.filter((r) => r.kind === "video")).toHaveLength(1);
    expect(events.map((e) => e.phase)).toContain("done");
  });

  it("o progresso segue as fases de sempre e só sobe", async () => {
    const { manager } = makeStream();
    const events = [];
    await manager.stream(A);
    await manager.ensure(A, {}, (e) => events.push(e));
    const phases = events.map((e) => e.phase);
    expect(phases.indexOf("finalizing")).toBeGreaterThan(-1);
    expect(phases.at(-1)).toBe("done");
    const percents = events.filter((e) => typeof e.percent === "number").map((e) => e.percent);
    for (let i = 1; i < percents.length; i++) expect(percents[i]).toBeGreaterThanOrEqual(percents[i - 1]);
  });

  it("dois pedidos do mesmo vídeo viram uma sessão só", async () => {
    const { manager, resolve, log } = makeStream();
    const [one, two] = await Promise.all([manager.stream(A), manager.stream(A)]);
    expect(one).toMatchObject({ ok: true });
    expect(two).toMatchObject({ ok: true });
    await manager.ensure(A);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(log.filter((r) => r.kind === "video")).toHaveLength(1);
  });

  it("pedir de novo com 'manter' marca o job para guardar o vídeo", async () => {
    const { manager } = makeStream();
    await manager.stream(A);
    await manager.stream(A, { keep: true });
    await manager.ensure(A);
    expect(manager.store.isKept(A)).toBe(true);
  });

  it("manter um vídeo que ainda baixa (tocar já) o guarda quando terminar", async () => {
    const { manager } = makeStream();
    await manager.stream(A);
    expect(manager.store.isKept(A)).toBe(false); // ainda não há arquivo
    expect(manager.keep(A)).toBe(true);
    await manager.ensure(A);
    expect(manager.store.isKept(A)).toBe(true);
  });

  it("vídeo que já está no disco: devolve o arquivo (os dois endereços iguais), sem procurar links", async () => {
    const { manager, resolve } = makeStream();
    await manager.ensure(A); // baixa e deixa no cache
    resolve.mockClear();
    const res = await manager.stream(A);
    expect(res).toMatchObject({
      ok: true,
      cached: true,
      muxed: true,
      video: { url: `louvorja://onlinevideo/${A}.mp4` },
      audio: { url: `louvorja://onlinevideo/${A}.mp4` },
    });
    expect(resolve).not.toHaveBeenCalled();
  });

  it("vídeo formato único (com o som junto): uma trilha só, sem ffmpeg", async () => {
    const single = bytes(5000, 3);
    const resolve = vi.fn(async () => ({
      video: { url: VURL, size: single.length, height: 720 },
      audio: { url: VURL, size: single.length },
      muxed: true,
      duration: 30,
    }));
    const fetchRange = vi.fn(async (url, start, end) => ({ data: Buffer.from(single.subarray(start, end + 1)), total: single.length }));
    const mux = vi.fn();
    const { manager } = make({ resolve, fetchRange, mux });
    const res = await manager.stream(B);
    expect(res).toMatchObject({ ok: true, muxed: true });
    expect((await read(manager.serveStream(B, "audio", "bytes=0-99"))).equals(single.subarray(0, 100))).toBe(true);
    expect(await manager.ensure(B)).toMatchObject({ ok: true });
    expect(mux).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(dir, `${B}.mp4`)).equals(single)).toBe(true);
  });

  describe("recusas", () => {
    it("ID inválido não chega a lugar nenhum", async () => {
      const { manager, resolve, fetchRange } = makeStream();
      for (const bad of ["../x", "--exec=calc", "", null]) {
        expect(await manager.stream(bad)).toMatchObject({ ok: false, error: { kind: "invalid" } });
      }
      expect(resolve).not.toHaveBeenCalled();
      expect(fetchRange).not.toHaveBeenCalled();
    });

    it("plataforma sem suporte", async () => {
      const { manager, resolve } = makeStream({ cfg: { tools: fakeTools({ supported: false }) } });
      expect(await manager.stream(A)).toMatchObject({ ok: false, error: { kind: "unsupported" } });
      expect(resolve).not.toHaveBeenCalled();
    });

    it("sem as ferramentas instaladas: não instala por conta própria, quem pede cai no caminho normal", async () => {
      const tools = fakeTools({ ready: vi.fn(() => false) });
      const { manager, resolve } = makeStream({ cfg: { tools } });
      expect(await manager.stream(A)).toMatchObject({ ok: false, error: { kind: "tools" } });
      expect(resolve).not.toHaveBeenCalled();
      expect(tools.ensure).not.toHaveBeenCalled();
    });

    it("pouco espaço em disco: recusa antes de baixar qualquer byte", async () => {
      const { manager, fetchRange } = makeStream({ cfg: { freeBytes: async () => MIN_FREE_BYTES - 1 } });
      expect(await manager.stream(A)).toMatchObject({ ok: false, error: { kind: "disk" } });
      expect(fetchRange).not.toHaveBeenCalled();
    });

    it("vídeo removido, privado…: o erro do yt-dlp chega como resultado, sem renovar o yt-dlp", async () => {
      const resolve = vi.fn(async () => {
        throw new OnlineVideoError("private", "Private video");
      });
      const { manager, tools } = makeStream({ resolve });
      expect(await manager.stream(A)).toMatchObject({ ok: false, error: { kind: "private", message: "Private video" } });
      expect(tools.refreshYtdlp).not.toHaveBeenCalled();
    });

    it("erro inesperado do yt-dlp também vira resultado, nunca exceção", async () => {
      const resolve = vi.fn(async () => {
        throw new TypeError("boom");
      });
      const { manager } = makeStream({ resolve });
      expect(await manager.stream(A)).toMatchObject({ ok: false, error: { kind: "unknown", message: "boom" } });
    });

    it("serveStream só atende ID válido e as duas trilhas conhecidas", async () => {
      const { manager } = makeStream();
      await manager.stream(A);
      for (const [id, kind] of [["../x", "video"], [A, "other"], [A, "../../etc/passwd"], [B, "video"], [null, "video"]]) {
        expect(manager.serveStream(id, kind, "bytes=0-9")).toBeNull();
      }
    });
  });

  describe("o download (botão ou link novo) usa o mesmo caminho: uma cópia só, que o play já pode ler", () => {
    it("baixa pelas trilhas e entrega o MP4, sem o yt-dlp baixar nada", async () => {
      const { manager, run, resolve, video, audio } = makeStream();
      const res = await manager.ensure(A, { keep: true });
      expect(res).toMatchObject({ ok: true, id: A, url: `louvorja://onlinevideo/${A}.mp4`, cached: false });
      expect(run).not.toHaveBeenCalled();
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(fs.readFileSync(path.join(dir, `${A}.mp4`)).equals(Buffer.concat([video, audio]))).toBe(true);
      expect(manager.store.isKept(A)).toBe(true);
    });

    it("vídeo só com formatos em fragmentos: o yt-dlp baixa, como antes", async () => {
      const { manager, run } = makeStream({ failFor: [A] });
      expect(await manager.ensure(A)).toMatchObject({ ok: true });
      expect(run).toHaveBeenCalledTimes(1);
    });

    it("o que é do próprio vídeo (privado, restrito…) falha sem tentar o yt-dlp por baixo", async () => {
      const resolve = vi.fn(async () => {
        throw new OnlineVideoError("private", "Vídeo privado");
      });
      const { manager, run } = makeStream({ resolve });
      expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "private" } });
      expect(run).not.toHaveBeenCalled();
    });

    it("mandar tocar no meio do download começa já, das trilhas que estão sendo baixadas", async () => {
      const gate = deferred();
      const { manager, resolve, video } = makeStream({ gate });
      const download = manager.ensure(A, { priority: "background", keep: true });
      const res = await manager.stream(A); // o download ainda nem recebeu o primeiro pedaço
      expect(res).toMatchObject({ ok: true, video: { url: `louvorja://onlinestream/${A}/video` } });
      expect(resolve).toHaveBeenCalledTimes(1); // os links foram descobertos uma vez só
      gate.resolve();
      const served = manager.serveStream(A, "video", "bytes=0-99");
      expect(served.status).toBe(206);
      expect(await read(served)).toEqual(video.subarray(0, 100));
      expect(await download).toMatchObject({ ok: true });
      expect(manager.store.isKept(A)).toBe(true);
    });

    it("mandar tocar um vídeo que ainda espera na fila de pré-downloads o tira da fila", async () => {
      const gate = deferred();
      const run = vi.fn(async (opts) => {
        await gate.promise;
        return okRun()(opts);
      });
      // B (só em fragmentos) segura a raia de pré-download; A espera na fila atrás dele.
      const { manager } = makeStream({ cfg: { run }, failFor: [B] });
      const first = manager.ensure(B, { priority: "background" });
      const queued = manager.ensure(A, { priority: "background" });
      const res = await Promise.race([manager.stream(A), new Promise((r) => setTimeout(() => r("preso"), 400))]);
      expect(res).toMatchObject({ ok: true, video: { url: `louvorja://onlinestream/${A}/video` } });
      gate.resolve();
      await Promise.all([first, queued]);
    });

    it("a cópia em trilhas de um pré-download que ninguém tocou some quando o MP4 fica pronto", async () => {
      const { manager } = makeStream();
      await manager.ensure(A);
      await new Promise((r) => setTimeout(r, 50));
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
      expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(false);
      expect(manager.store.has(A)).toBe(true);
    });

    it("mas se o operador mandou tocar, as janelas seguem lendo dela depois de o MP4 ficar pronto", async () => {
      const gate = deferred();
      const { manager, video } = makeStream({ gate });
      const download = manager.ensure(A);
      await manager.stream(A);
      gate.resolve();
      await download;
      expect(manager.store.has(A)).toBe(true);
      expect(await read(manager.serveStream(A, "video", "bytes=0-9"))).toEqual(video.subarray(0, 10));
    });

    it("o progresso só sobe e traz o andamento das trilhas", async () => {
      let t = 0;
      const { manager } = makeStream({ cfg: { now: () => (t += 300) } });
      const events = [];
      await manager.ensure(A, {}, (e) => events.push(e));
      const phases = events.map((e) => e.phase);
      expect(phases[0]).toBe("queued");
      expect(phases).toContain("downloading");
      expect(phases.at(-1)).toBe("done");
      const percents = events.map((e) => e.percent);
      for (let i = 1; i < percents.length; i++) expect(percents[i]).toBeGreaterThanOrEqual(percents[i - 1]);
      expect(events.some((e) => e.downloaded > 0 && e.total > 0)).toBe(true);
    });

    it("na primeira vez, o vídeo usa a parte da barra que sobra depois das ferramentas", async () => {
      let ready = false;
      const paths = { ytdlp: "/fake/yt-dlp", ffmpeg: "/fake/ffmpeg" };
      const tools = fakeTools({
        ready: vi.fn(() => ready),
        paths: vi.fn(() => paths),
        ensure: vi.fn(async () => {
          ready = true;
          return paths;
        }),
      });
      let t = 0;
      const { manager } = makeStream({ cfg: { tools, now: () => (t += 300) } });
      const events = [];
      const res = await manager.ensure(A, {}, (e) => events.push(e));
      expect(res).toMatchObject({ ok: true, installedTools: true });
      const downloading = events.filter((e) => e.phase === "downloading");
      expect(downloading.length).toBeGreaterThan(1);
      expect(downloading.every((e) => e.percent >= 25)).toBe(true);
      // Trilhas completas = 95% do vídeo, na parte que sobra da barra: 25 + 95 × 74 ÷ 99 ≈ 96.
      expect(Math.max(...downloading.map((e) => e.percent))).toBe(96);
    });

    it("cancelar no meio: termina como cancelado e as trilhas pela metade somem", async () => {
      const gate = deferred();
      const { manager } = makeStream({ gate });
      const download = manager.ensure(A);
      await manager.stream(A); // abre a sessão
      manager.cancel(A);
      expect(await download).toMatchObject({ ok: false, error: { kind: "cancelled" } });
      await new Promise((r) => setTimeout(r, 50));
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
      expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(false);
      expect(manager.store.has(A)).toBe(false);
    });

    it("quem manda tocar um download que falha antes de abrir as trilhas recebe o motivo", async () => {
      const resolve = vi.fn(async () => {
        throw new OnlineVideoError("private", "Vídeo privado");
      });
      const { manager } = makeStream({ resolve });
      const download = manager.ensure(A);
      expect(await manager.stream(A)).toMatchObject({ ok: false, error: { kind: "private" } });
      await download;
    });
  });

  describe("já havia um download pelo yt-dlp (vídeo só com formatos em fragmentos)", () => {
    it("não há trilha para ler antes do fim: avisa 'busy' e o torna o urgente", async () => {
      const gate = deferred();
      const run = vi.fn(async (opts) => {
        await gate.promise;
        return okRun()(opts);
      });
      const resolve = vi.fn(noDirectLinks);
      const { manager } = makeStream({ cfg: { run }, resolve });
      const background = manager.ensure(A, { priority: "background" });
      await Promise.resolve();
      const res = await manager.stream(A);
      expect(res).toMatchObject({ ok: false, error: { kind: "busy" } });
      expect(resolve).toHaveBeenCalledTimes(1); // só a do próprio download: o play não procura de novo
      gate.resolve();
      expect(await background).toMatchObject({ ok: true });
    });
  });

  describe("quando algo dá errado no meio", () => {
    it("403 nas trilhas diretas cai no download completo do yt-dlp", async () => {
      const { manager, run } = makeStream({
        fetchFails: new OnlineVideoError("forbidden", "HTTP 403"),
      });
      expect(await manager.ensure(A)).toMatchObject({ ok: true });
      expect(run).toHaveBeenCalledTimes(1);
      expect(manager.store.has(A)).toBe(true);
      expect(fs.existsSync(path.join(dir, ".stream", A))).toBe(false);
    });

    it("link vencido (403): quem espera o download recebe o erro, e a sessão some (nada pela metade)", async () => {
      const { manager } = makeStream({ fetchFails: new OnlineVideoError("forbidden", "HTTP 403") });
      await manager.stream(A);
      const res = await manager.ensure(A);
      expect(res).toMatchObject({ ok: false, error: { kind: "forbidden" } });
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
      expect(manager.store.has(A)).toBe(false);
      expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(false);
    });

    it("o ffmpeg falha ao juntar: nada entra no cache, e o erro chega", async () => {
      const mux = vi.fn(async () => {
        throw new OnlineVideoError("format", "ffmpeg: Invalid data");
      });
      const { manager } = makeStream({ mux });
      await manager.stream(A);
      expect(await manager.ensure(A)).toMatchObject({ ok: false, error: { kind: "format" } });
      expect(manager.store.has(A)).toBe(false);
      expect(fs.existsSync(path.join(workDir, ".partial", A)) && fs.readdirSync(path.join(workDir, ".partial", A)).length).toBeFalsy();
    });

    it("cancelar para o download, acorda quem lê e não deixa trilhas em disco", async () => {
      const gate = deferred();
      const { manager } = makeStream({ gate });
      await manager.stream(A);
      const reading = read(manager.serveStream(A, "video", "bytes=0-99")).then(() => null, (e) => e);
      const job = manager.ensure(A);
      expect(manager.cancel(A)).toBe(true);
      expect(await job).toMatchObject({ ok: false, error: { kind: "cancelled" } });
      expect(await reading).toBeTruthy();
      gate.resolve();
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
      expect((await manager.status()).active).toEqual([]);
    });

    it("cancelar enquanto os links ainda chegam: 'cancelled', sem sessão nem arquivo", async () => {
      const resolve = vi.fn(
        ({ signal }) =>
          new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(new OnlineVideoError("cancelled", "Cancelado")))
          )
      );
      const { manager, fetchRange } = makeStream({ resolve });
      const pending = manager.stream(A);
      await Promise.resolve();
      expect(manager.cancel(A)).toBe(true);
      expect(await pending).toMatchObject({ ok: false, error: { kind: "cancelled" } });
      expect(fetchRange).not.toHaveBeenCalled();
    });

    it("cancelar no instante em que os links chegam vale: nada é aberto nem baixado", async () => {
      const { manager, fetchRange } = makeStream(); // este yt-dlp falso nem olha o sinal de cancelamento
      const opening = manager.stream(A);
      await Promise.resolve();
      manager.cancel(A);
      expect(await opening).toMatchObject({ ok: false, error: { kind: "cancelled" } });
      expect(fetchRange).not.toHaveBeenCalled();
      expect((await manager.status()).active).toEqual([]);
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
      expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(false);
    });

    it("remover o vídeo no meio do download cancela, apaga as trilhas e não deixa cache", async () => {
      const gate = deferred();
      const { manager } = makeStream({ gate });
      await manager.stream(A);
      const job = manager.ensure(A);
      await manager.remove(A);
      expect(await job).toMatchObject({ ok: false, error: { kind: "cancelled" } });
      gate.resolve();
      expect(manager.store.has(A)).toBe(false);
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
    });

    it("cancelar depois de cancelado, ou de um vídeo que não baixa, não quebra nada", async () => {
      const { manager } = makeStream();
      expect(manager.cancel(A)).toBe(false);
    });
  });

  describe("limpeza das trilhas em disco", () => {
    it("começar outro vídeo NÃO apaga na hora as trilhas do que já terminou: a troca ainda não chegou às janelas", async () => {
      // O aviso para as janelas trocarem de vídeo só sai DEPOIS que os links do novo resolvem
      // (stream() ainda está resolvendo B aqui) — apagar o arquivo de A agora rasga o vídeo
      // debaixo de quem ainda está vendo, e é isto que o operador sentiu como "aperto em outro
      // vídeo e buga".
      const { manager } = makeStream();
      await manager.stream(A);
      await manager.ensure(A); // A terminou e virou MP4
      expect(manager.serveStream(A, "video", "bytes=0-9")).not.toBeNull(); // ainda serve: a janela pode estar pausada
      await manager.stream(B);
      expect(manager.serveStream(A, "video", "bytes=0-9")).not.toBeNull();
      expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(true);
    });

    it("as trilhas do vídeo anterior só saem sozinhas depois de ficarem ociosas", async () => {
      // Começa em 1 (não 0): `finishedAt` vira falsy com o relógio parado em zero e o sweep
      // trataria a sessão como "ainda não terminou", mascarando o teste.
      let clock = 1;
      const { manager } = makeStream({ cfg: { now: () => clock } });
      await manager.stream(A);
      await manager.ensure(A); // A terminou e virou MP4
      clock += SESSION_IDLE_MS + 1;
      await manager.stream(B); // a varredura roda aqui; A já está ocioso há tempo suficiente
      expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();
      expect(fs.existsSync(path.join(workDir, ".stream", A))).toBe(false);
    });

    it("ao abrir o app, o que sobrou de uma sessão anterior é apagado", async () => {
      fs.mkdirSync(path.join(workDir, ".stream", A), { recursive: true });
      fs.writeFileSync(path.join(workDir, ".stream", A, "video.mp4"), "x");
      const { manager } = makeStream();
      await manager.init();
      expect(fs.existsSync(path.join(workDir, ".stream"))).toBe(false);
    });

    it("as trilhas não aparecem na lista de vídeos baixados nem contam na cota", async () => {
      const gate = deferred();
      const { manager } = makeStream({ gate });
      await manager.stream(A);
      expect(await manager.list()).toEqual([]);
      gate.resolve();
      await manager.ensure(A);
      expect((await manager.list()).map((v) => v.id)).toEqual([A]);
    });
  });

  it("conta como transferência (a manutenção das ferramentas espera) mas não ocupa a fila de download", async () => {
    const gate = deferred();
    const { manager } = makeStream({ gate });
    await manager.stream(A);
    // um download de OUTRO vídeo, na raia urgente, não fica esperando atrás do "tocar já"
    const phases = [];
    const other = manager.ensure(B, { priority: "foreground" }, (e) => phases.push(e.phase));
    await new Promise((r) => setTimeout(r, 300));
    expect(phases).toContain("downloading");
    gate.resolve();
    expect(await other).toMatchObject({ ok: true });
    await manager.ensure(A);
  });

  it("403 no preflight não entrega sessão, bloqueia o direto e baixa em 720p", async () => {
    const fetchRange = vi.fn(async () => {
      throw new OnlineVideoError("forbidden", "HTTP 403");
    });
    const run = okRun();
    const { manager, resolve } = makeStream({
      cfg: { directPreflight: true, fetchRange, run },
    });

    expect(await manager.stream(A)).toMatchObject({
      ok: false,
      error: { kind: "forbidden" },
    });
    expect(manager.serveStream(A, "video", "bytes=0-9")).toBeNull();

    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].maxHeight).toBe(720);
  });

  it("preflight 403 re-resolve uma vez antes de desistir do caminho direto", async () => {
    let fail = true;
    const fetchRange = vi.fn(async (url, start, end) => {
      if (fail) {
        fail = false;
        throw new OnlineVideoError("forbidden", "HTTP 403");
      }
      return { data: Buffer.alloc(end - start + 1), total: url === VURL ? 6000 : 2000 };
    });
    const { manager, resolve, run } = makeStream({
      cfg: { directPreflight: true, fetchRange },
    });

    expect(await manager.ensure(A)).toMatchObject({ ok: true });
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
  });
});


describe("proveniência das falhas de YouTube", () => {
  it.each([403, 429])("preserva HTTP %s, versão instalada e tentativa após atualização", async (status) => {
    let version = "2026.10.14";
    const tools = fakeTools({
      info: vi.fn(async () => ({ ytdlpVersion: version, potReady: true, potVersion: "1.3.0" })),
      refreshYtdlp: vi.fn(async () => { version = "2026.11.01"; return version; }),
    });
    const run = vi.fn(async () => { throw new OnlineVideoError("forbidden", `HTTP Error ${status}: refused`); });
    const { manager } = make({ tools, run });
    expect(await manager.ensure(A)).toMatchObject({
      ok: false, error: { kind: "forbidden", http_status: status },
      diagnostic: { ytdlp_version: "2026.11.01", tool_version_source: "installed_metadata", tool_refreshed: true, pot_ready: true, delivery_path: "ytdlp_fallback", failure_phase: "ytdlp_download" },
    });
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("cache não atribui o sucesso à ferramenta e ferramentas ausentes têm fase explícita", async () => {
    const { manager, tools } = make();
    await manager.ensure(A);
    const calls = tools.info.mock.calls.length;
    expect(await manager.ensure(A)).toMatchObject({ cached: true, diagnostic: { delivery_path: "cache", tool_version_source: "not_used" } });
    expect(tools.info).toHaveBeenCalledTimes(calls);
    tools.ready.mockReturnValue(false);
    expect(await manager.stream(B)).toMatchObject({ ok: false, error: { kind: "tools" }, diagnostic: { tools_ready: false, failure_phase: "tools" } });
  });
});

describe("barreira de robô do YouTube no gerenciador", () => {
  const { BOT_FALLBACK_PLAYER_CLIENT, BOT_FALLBACK_TTL_MS } = require("../onlineVideo/runner.js");

  it("quando a extração direta é barrada como robô, cai no yt-dlp com clientes alternativos em 1080p sem renovar yt-dlp", async () => {
    let clock = 1_000_000;
    const resolve = vi.fn(async () => {
      throw new OnlineVideoError("bot", "Sign in to confirm you're not a bot");
    });
    const run = okRun();
    const { manager, tools } = make({ resolve, run, now: () => clock });

    const first = await manager.ensure(A);
    expect(first).toMatchObject({ ok: true, id: A });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toMatchObject({
      playerClient: BOT_FALLBACK_PLAYER_CLIENT,
      maxHeight: 1080,
    });
    expect(tools.refreshYtdlp).not.toHaveBeenCalled();

    // Segundo vídeo dentro da janela vai direto aos clientes alternativos sem bater na barreira de novo
    clock += 60_000;
    const second = await manager.ensure(B);
    expect(second).toMatchObject({ ok: true, id: B });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][0]).toMatchObject({
      playerClient: BOT_FALLBACK_PLAYER_CLIENT,
      maxHeight: 1080,
    });

    // Depois da janela expirar, volta a tentar o caminho direto rápido
    clock += BOT_FALLBACK_TTL_MS;
    const third = await manager.ensure(C);
    expect(third).toMatchObject({ ok: true, id: C });
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("se o fallback também falhar como robô, limpa a janela e segue para o refresh de yt-dlp normal", async () => {
    let clock = 1_000_000;
    const resolve = vi.fn(async () => {
      throw new OnlineVideoError("bot", "Sign in to confirm you're not a bot");
    });
    const run = vi.fn(async () => {
      throw new OnlineVideoError("bot", "Sign in to confirm you're not a bot");
    });
    const { manager, tools } = make({ resolve, run, now: () => clock });

    const res = await manager.ensure(A);
    expect(res).toMatchObject({ ok: false, error: { kind: "bot" } });
    expect(tools.refreshYtdlp).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
