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
import Platform from "@/helpers/Platform";
import Telemetry from "@/helpers/Telemetry";
import { KEYS } from "@/constants/UserDataKeys";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { LiturgyItem } from "@/types/Liturgy";
import { gopAt, gopBounds, isGopDamaged, loadScanPlan } from "@/helpers/VideoDamageScan";
import { repairRun } from "@/helpers/VideoDamageRepair";
import { isLocalMediaUrl, repairedUrl } from "@/helpers/VideoResilience";

type VideoResilienceApi = NonNullable<Window["louvorjaApi"]>["videoResilience"];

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

function _api(): VideoResilienceApi | null {
  return (Platform.videoResilience as VideoResilienceApi | null) ?? null;
}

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
  const api = _api();
  if (!api) return;
  const url = job.key;
  const state = await api.state(url).catch(() => null);
  if (!state?.ok || state.complete) return;
  await _waitTurn(job);
  const loaded = await loadScanPlan(url).catch(() => null);
  const live = _isLive(job);
  if (!loaded) {
    Telemetry.track("video_damage_scan", { outcome: "unsupported", live });
    return;
  }
  const { plan } = loaded;
  const total = plan.sync.length;
  // Ao vivo, do GOP que toca (um antes, pela folga) até o fim, e depois o começo.
  const first = live ? Math.max(0, gopAt(plan, job.startAt()) - 1) : 0;
  const order = [...Array(total).keys()].map((i) => (first + i) % total);
  const runs = new Map<number, { a: number; b: number; samples: Uint8Array[] }>();
  const damaged: number[] = [];
  const started = performance.now();
  let repairs: Promise<void> = Promise.resolve();
  let lastRevision: number | null = null;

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
      const saved = await api
        .saveRepair(url, [...runs.values()].sort((x, y) => x.a - y.a), { complete: false })
        .catch(() => null);
      if (saved?.ok) {
        lastRevision = saved.revision;
        _publish(job, saved.revision);
      }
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
  if (!damaged.length) await api.markClean(url).catch(() => {});
  else if (lastRevision !== null) await api.completeRepair(url, lastRevision).catch(() => {});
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
  if (!_api() || !isLocalMediaUrl(url) || !REPAIRABLE.test(_baseUrl(url))) return Promise.resolve();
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
  const api = _api();
  if (!api || !isLocalMediaUrl(url)) return url;
  const key = _baseUrl(url);
  const running = _jobs.get(key)?.revision;
  if (running) return repairedUrl(url, running);
  const state = await api.state(key).catch(() => null);
  if (!state?.ok || state.verdict !== "repaired" || !state.complete || !state.revision) return url;
  return repairedUrl(url, state.revision);
}

function _liturgyVideos(): string[] {
  const days = $userdata.get<Record<string, LiturgyItem[]>>(KEYS.MODULES.LITURGY.DAYS, {}) || {};
  const urls = new Set<string>();
  for (const items of Object.values(days)) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const url = item && liturgyVideoUrl(item);
      if (url) urls.add(url);
    }
  }
  return [...urls];
}

/** Vigia a liturgia (todos os dias): vídeo local novo entra na fila de preparo. */
export function startVideoRepairWatcher(): void {
  if (_watching || !_api()) return;
  _watching = true;
  watch(
    _liturgyVideos,
    (urls) => {
      for (const url of urls) void prepareLocalVideo(url);
    },
    { immediate: true }
  );
}
