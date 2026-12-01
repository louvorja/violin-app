/**
 * Prepara os vídeos locais da liturgia antes do culto: varre cada um com o
 * decodificador do player e, se houver trecho que ele recusa, pede ao main o
 * reparo virtual (só os GOPs danificados são regravados; o arquivo do usuário
 * não muda). Quem projeta depois recebe a URL com `lj_fix=1` e vê o vídeo
 * inteiro, sem salto nem imagem parada.
 *
 * Um vídeo por vez, e nada enquanto houver mídia tocando: a varredura usa o
 * mesmo decodificador da projeção.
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
import { findDamagedGops } from "@/helpers/VideoDamageScan";
import { isLocalMediaUrl } from "@/helpers/VideoResilience";

type VideoResilienceApi = NonNullable<Window["louvorjaApi"]>["videoResilience"];

const REPAIRED_PARAM = "lj_fix";
/** Formatos em que o índice do MP4 existe (o reparo regrava amostras do `moov`). */
const REPAIRABLE = /\.(mp4|m4v|mov)$/i;
const PLAYING_POLL_MS = 5000;

const _queued = new Set<string>();
let _chain: Promise<void> = Promise.resolve();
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

async function _waitWhilePlaying(): Promise<void> {
  while ($appdata.get<boolean>(KEYS.MODULES.MEDIA.IS_PLAYING, false) === true) {
    await new Promise((r) => setTimeout(r, PLAYING_POLL_MS));
  }
}

async function _prepare(url: string): Promise<void> {
  const api = _api();
  if (!api) return;
  const state = await api.state(url).catch(() => null);
  if (!state?.ok || state.verdict) return;
  await _waitWhilePlaying();
  const scan = await findDamagedGops(url, { waitTurn: _waitWhilePlaying }).catch(() => null);
  if (!scan) return;
  Telemetry.track("video_damage_scan", {
    outcome: scan.gops.length ? "damaged" : "clean",
    damaged_gops: scan.gops.length,
    checked_gops: scan.checked,
    duration_ms: scan.durationMs,
  });
  if (!scan.gops.length) {
    await api.markClean(url).catch(() => {});
    return;
  }
  const result = await api.repair(url, scan.gops).catch(() => ({ ok: false as const, reason: "ipc" }));
  Telemetry.track(
    "video_repair",
    result.ok
      ? {
          outcome: "repaired",
          damaged_gops: scan.gops.length,
          frames: result.frames,
          runs: result.runs,
          sidecar_bytes: result.sidecar_bytes,
          duration_ms: result.duration_ms,
        }
      : { outcome: "failed", damaged_gops: scan.gops.length, reason: result.reason }
  );
}

/** Põe um vídeo local na fila de preparo (varredura e, se preciso, reparo). */
export function prepareLocalVideo(url: string): Promise<void> {
  if (!_api() || !isLocalMediaUrl(url)) return Promise.resolve();
  const key = _baseUrl(url);
  if (_queued.has(key)) return _chain;
  _queued.add(key);
  _chain = _chain
    .then(() => _prepare(key))
    .catch(() => {})
    .finally(() => _queued.delete(key));
  return _chain;
}

/** A URL que a projeção deve usar: a do reparo, se ele já existe. */
export async function repairedUrlFor(url: string): Promise<string> {
  const api = _api();
  if (!api || !isLocalMediaUrl(url) || url.includes(`${REPAIRED_PARAM}=`)) return url;
  const state = await api.state(_baseUrl(url)).catch(() => null);
  if (!state?.ok || state.verdict !== "repaired") return url;
  const hash = url.indexOf("#");
  const head = hash < 0 ? url : url.slice(0, hash);
  const tail = hash < 0 ? "" : url.slice(hash);
  return `${head}${head.includes("?") ? "&" : "?"}${REPAIRED_PARAM}=1${tail}`;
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
