import type { LiturgyItem } from "@/types/Liturgy";
/**
 * Vídeo local com trechos danificados: varre com o decodificador do player e
 * regrava os trechos que ele recusa só com o WebCodecs (ver VideoDamageRepair).
 * Cada trecho regravado vira uma revisão do reparo virtual, que o protocolo
 * serve com `lj_fix=<revisão>`; o arquivo do usuário não muda.
 *
 * Dois modos, a mesma implementação:
 * - antes do culto: os vídeos da liturgia entram numa fila, um por vez, e nada
 *   roda enquanto houver mídia tocando;
 * - ao vivo: o vídeo projetado sem preparo é varrido na hora, a partir do ponto
 *   que toca, e cada revisão nova chega às janelas, que trocam a fonte no lugar
 *   (um quadro de recarga, medido em 33–49 ms).
 *
 * @category deve-virar-composable
 */
import { watch } from "vue";
import $appdata from "@/helpers/AppData";
import $userdata from "@/helpers/UserData";
import Path from "@/helpers/Path";
import $idb from "@/helpers/IndexedDB";
import { DB_TABLE } from "@/constants/DbTables";
import Telemetry from "@/helpers/Telemetry";
import { KEYS } from "@/constants/UserDataKeys";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";

import { gopAt, gopBounds, isGopDamaged, loadScanPlan, readSamples } from "@/helpers/VideoDamageScan";
import { repairRun } from "@/helpers/VideoDamageRepair";
import { isLocalMediaUrl, repairedUrl } from "@/helpers/VideoResilience";
import { repairStoreFor, type RevisionEntry } from "@/helpers/VideoRepairStore";
import { buildRevision } from "@root/electron/shared/mp4Video.mjs";

export interface LiveRepairOptions {
  /** Onde a reprodução está (s): a varredura começa ali. */
  startAt: () => number;
  /** Uma revisão nova do reparo está pronta (ver `repairedUrl`). */
  onRevision: (revision: number) => void;
}

interface Job {
  key: string;
  started: boolean;
  live: boolean;
  startAt: () => number;
  listeners: Set<(revision: number) => void>;
  revision: number | null;
  /** Acorda a espera da mídia (o vídeo virou o projetado). */
  wake: (() => void) | null;
  done: Promise<void>;
  start: () => void;
}

/** Formatos em que o índice do MP4 existe (o reparo regrava amostras do `moov`). */
const REPAIRABLE = /\.(mp4|m4v|mov)$/i;
const PLAYING_POLL_MS = 5000;

const _jobs = new Map<string, Job>();
let _chain: Promise<void> = Promise.resolve();
let _liveKey: string | null = null;
let _watching = false;

function _baseUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return cut < 0 ? url : url.slice(0, cut);
}

/** A URL local de um item de arquivo da liturgia que vale preparar. */
export function liturgyVideoUrl(item: Pick<LiturgyItem, "tipo" | "dir" | "ref_id">): string | null {
  if (item.tipo !== LiturgyItemTypeEnum.ARQUIVO || item.ref_id || !item.dir) return null;
  const dir = item.dir.split(/[?#]/)[0];
  if (!REPAIRABLE.test(dir)) return null;
  const url = isLocalMediaUrl(item.dir) ? item.dir : Path.media(item.dir);
  return isLocalMediaUrl(url) ? _baseUrl(url) : null;
}

/** O vídeo projetado agora não espera; qualquer outro espera a mídia parar. */
function _isLive(job: Job): boolean {
  return job.live && _liveKey === job.key;
}

async function _waitTurn(job: Job): Promise<void> {
  while (!_isLive(job) && $appdata.get<boolean>(KEYS.MODULES.MEDIA.IS_PLAYING, false) === true) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        job.wake = null;
        resolve();
      };
      const timer = setTimeout(done, PLAYING_POLL_MS);
      job.wake = done;
    });
  }
}

function _publish(job: Job, revision: number): void {
  job.revision = revision;
  for (const listener of job.listeners) listener(revision);
}

async function _run(job: Job): Promise<void> {
  const url = job.key;
  const store = repairStoreFor(url);
  if (!store) return;
  const state = await store.state(url);
  if (!state || state.complete) return;
  await _waitTurn(job);
  const loaded = await loadScanPlan(url).catch(() => null);
  const live = _isLive(job);
  if (!loaded) {
    Telemetry.track("video_damage_scan", { outcome: "unsupported", live });
    return;
  }
  const { plan, layout } = loaded;
  const total = plan.sync.length;
  // Ao vivo, do GOP que toca (um antes, pela folga) até o fim, e depois o começo.
  const first = live ? Math.max(0, gopAt(plan, job.startAt()) - 1) : 0;
  const order = [...Array(total).keys()].map((i) => (first + i) % total);
  const runs = new Map<number, { a: number; b: number; samples: Uint8Array[] }>();
  const afterRuns = new Map<number, Uint8Array>();
  const damaged: number[] = [];
  const started = performance.now();
  // O anexo como está: cada revisão nova vai no fim e vira `free` os `moov` anteriores.
  let sidecarSize = state.sidecarSize;
  let revs: RevisionEntry[] = state.revs;
  let repairs: Promise<void> = Promise.resolve();
  let lastRevision: number | null = null;

  /** Revisão com todos os trechos regravados até aqui; montada aqui, guardada pelo store. */
  const saveRevision = async () => {
    const all = [...runs.values()].sort((x, y) => x.a - y.a);
    const starts = new Set(all.map((r) => r.a));
    for (const { b } of all) {
      if (b < layout.count && !starts.has(b) && !afterRuns.has(b)) {
        afterRuns.set(b, (await readSamples(url, plan, b, b + 1))[0]);
      }
    }
    const built = buildRevision(layout, all, afterRuns, layout.fileSize + sidecarSize);
    const entry: RevisionEntry = {
      rev: (revs[revs.length - 1]?.rev ?? 0) + 1,
      end: sidecarSize + built.sidecar.length,
      free: [layout.moovPos + 4, ...revs.map((r) => r.moovTypeOffset)],
      moovTypeOffset: built.moovTypeOffset,
      videoTrakTypeOffset: built.videoTrakTypeOffset,
    };
    const saved = await store.saveRevision(url, {
      fileSize: layout.fileSize,
      start: sidecarSize,
      chunk: built.sidecar,
      entry,
      complete: false,
    });
    if (saved === null) return;
    sidecarSize = entry.end;
    revs = [...revs, entry];
    lastRevision = saved;
    _publish(job, saved);
  };

  const closeRun = (ga: number, gb: number) => {
    const a = gopBounds(plan, ga)[0];
    const b = gb < total ? plan.sync[gb] : plan.sizes.length;
    repairs = repairs.then(async () => {
      await _waitTurn(job);
      const t0 = performance.now();
      const result = await repairRun(url, loaded, a, b).catch((error: unknown) => ({
        ok: false as const,
        reason: String((error as Error)?.message || error).slice(0, 60),
      }));
      Telemetry.track("video_repair", {
        outcome: result.ok ? "repaired" : "failed",
        live: _isLive(job),
        frames: b - a,
        duration_ms: Math.round(performance.now() - t0),
        ...(result.ok
          ? {
              skipped_packets: result.skippedPackets,
              from_previous_gop: result.fromPreviousGop,
              passes: result.passes,
              encoder: result.encoder,
            }
          : { reason: result.reason }),
      });
      if (!result.ok) return;
      runs.set(a, { a, b, samples: result.samples });
      await saveRevision().catch(() => {});
    });
  };

  let runStart = -1;
  for (let i = 0; i < order.length; i++) {
    const g = order[i];
    // Deu a volta no fim do arquivo: o trecho aberto termina ali.
    if (i > 0 && g === 0 && runStart >= 0) {
      closeRun(runStart, total);
      runStart = -1;
    }
    await _waitTurn(job);
    if (await isGopDamaged(url, loaded, g).catch(() => false)) {
      damaged.push(g);
      if (runStart < 0) runStart = g;
    } else if (runStart >= 0) {
      closeRun(runStart, g);
      runStart = -1;
    }
  }
  if (runStart >= 0) closeRun(runStart, order[order.length - 1] + 1);
  const scanMs = Math.round(performance.now() - started);
  await repairs;
  Telemetry.track("video_damage_scan", {
    outcome: damaged.length ? "damaged" : "clean",
    live,
    damaged_gops: damaged.length,
    checked_gops: total,
    duration_ms: scanMs,
    ready_ms: Math.round(performance.now() - started),
  });
  if (!damaged.length) await store.markClean(url, layout.fileSize);
  else if (lastRevision !== null) await store.completeRepair(url, lastRevision);
}

function _createJob(key: string): Job {
  let resolveDone!: () => void;
  const job: Job = {
    key,
    started: false,
    live: false,
    startAt: () => 0,
    listeners: new Set(),
    revision: null,
    wake: null,
    done: new Promise<void>((r) => (resolveDone = r)),
    start() {
      if (job.started) return;
      job.started = true;
      _run(job)
        .catch(() => {})
        .finally(() => {
          if (_jobs.get(key) === job) _jobs.delete(key);
          resolveDone();
        });
    },
  };
  return job;
}

/**
 * Varre um vídeo local e regrava o que o decodificador do player recusa. Sem `live`,
 * entra na fila de preparo; com `live`, começa agora, a partir do ponto que toca, e
 * avisa cada revisão nova.
 */
export function prepareLocalVideo(url: string, { live }: { live?: LiveRepairOptions } = {}): Promise<void> {
  if (!isLocalMediaUrl(url) || !REPAIRABLE.test(_baseUrl(url)) || !repairStoreFor(url)) return Promise.resolve();
  const key = _baseUrl(url);
  let job = _jobs.get(key);
  if (!job) {
    const created = _createJob(key);
    job = created;
    _jobs.set(key, created);
    if (!live) {
      _chain = _chain
        .then(() => {
          created.start();
          return created.done;
        })
        .catch(() => {});
    }
  }
  if (live) {
    _liveKey = key;
    job.live = true;
    job.startAt = live.startAt;
    job.listeners.add(live.onRevision);
    if (job.revision !== null) live.onRevision(job.revision);
    job.wake?.();
    job.start();
  }
  return job.done;
}

/**
 * A URL que a projeção deve usar: a revisão do reparo, quando o arquivo inteiro já foi
 * conferido (ou a mais nova do reparo ao vivo em andamento).
 */
export async function repairedUrlFor(url: string): Promise<string> {
  if (!isLocalMediaUrl(url)) return url;
  const key = _baseUrl(url);
  const store = repairStoreFor(key);
  if (!store) return url;
  const running = _jobs.get(key)?.revision;
  if (running) return repairedUrl(url, running);
  const state = await store.state(key).catch(() => null);
  if (!state || state.verdict !== "repaired" || !state.complete || !state.revision) return url;
  return repairedUrl(url, state.revision);
}

/** Tabela em que um item da liturgia guarda o arquivo (navegador: bytes no OPFS). */
const STORED_IN: Partial<Record<string, string>> = {
  [LiturgyItemTypeEnum.ARQUIVO]: DB_TABLE.LITURGY_FILES,
  [LiturgyItemTypeEnum.MEDIA_LIBRARY]: DB_TABLE.MEDIA_LIBRARY,
};

/**
 * A URL local de um item da liturgia que vale preparar, também quando o arquivo está
 * guardado num registro (`ref_id` → caminho no OPFS do navegador).
 */
export async function liturgyItemVideoUrl(item: LiturgyItem): Promise<string | null> {
  const direct = liturgyVideoUrl(item);
  if (direct) return direct;
  const table = item.ref_id ? STORED_IN[item.tipo] : undefined;
  if (!table) return null;
  const rec = await $idb.get<{ path?: unknown; name?: unknown }>(table, item.ref_id as string).catch(() => null);
  const path = typeof rec?.path === "string" ? rec.path : "";
  const name = typeof rec?.name === "string" ? rec.name : path;
  if (!path || !REPAIRABLE.test(name.split(/[?#]/)[0])) return null;
  const url = Path.media(path);
  return isLocalMediaUrl(url) ? _baseUrl(url) : null;
}

function _liturgyItems(): LiturgyItem[] {
  const days = $userdata.get<Record<string, LiturgyItem[]>>(KEYS.MODULES.LITURGY.DAYS, {}) || {};
  return Object.values(days).flatMap((items) => (Array.isArray(items) ? items.filter(Boolean) : []));
}

/** Vigia a liturgia (todos os dias): vídeo local novo entra na fila de preparo. */
export function startVideoRepairWatcher(): void {
  if (_watching) return;
  _watching = true;
  watch(
    () => _liturgyItems().map((item) => `${item.tipo}|${item.ref_id ?? ""}|${item.dir ?? ""}`).join("\n"),
    async () => {
      for (const item of _liturgyItems()) {
        const url = await liturgyItemVideoUrl(item);
        if (url) void prepareLocalVideo(url);
      }
    },
    { immediate: true }
  );
}
