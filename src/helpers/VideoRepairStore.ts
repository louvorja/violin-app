/**
 * Onde o reparo de um vídeo local fica guardado: o veredito (limpo, ou reparado +
 * revisões) e o anexo. O mesmo contrato nas duas plataformas, com as mesmas regras
 * (`electron/shared/mp4Video.mjs`):
 *
 * - desktop (`louvorja://`): o main guarda em `<perfil>/temp/video-repair/` e o
 *   protocolo entrega;
 * - navegador (`/__opfs/`): os dois arquivos ficam no OPFS, na pasta do próprio
 *   arquivo (`.lj-video.json` e `.lj-video.bin`), e o service worker do OPFS
 *   entrega (`public/opfs-sw.js`).
 *
 * @category helper-puro
 */
import Platform from "@/helpers/Platform";
import {
  appendRepairRevision,
  cleanRepairMeta,
  completeRepairMeta,
  currentRepairMeta,
  repairState,
} from "@root/electron/shared/mp4Video.mjs";

export interface RevisionEntry {
  rev: number;
  /** Onde o anexo termina nesta revisão. */
  end: number;
  /** Caixas a entregar como `free` nesta revisão (o `moov` original e os das anteriores). */
  free: number[];
  moovTypeOffset: number;
  videoTrakTypeOffset: number;
}

export interface RepairState {
  ok: true;
  verdict: "clean" | "repaired" | null;
  revision: number | null;
  complete: boolean;
  fileSize: number;
  sidecarSize: number;
  revs: RevisionEntry[];
}

export interface RevisionToSave {
  fileSize: number;
  /** Onde o pedaço novo começa no anexo (o fim atual). */
  start: number;
  chunk: Uint8Array;
  complete?: boolean;
  entry: RevisionEntry;
}

export interface RepairStore {
  state(url: string): Promise<RepairState | null>;
  markClean(url: string, fileSize: number): Promise<boolean>;
  saveRevision(url: string, revision: RevisionToSave): Promise<number | null>;
  completeRepair(url: string, revision: number): Promise<boolean>;
}

type VideoResilienceApi = NonNullable<Window["louvorjaApi"]>["videoResilience"];

const OPFS_ROUTE = /\/__opfs\/([^?#]+)/;
const OPFS_ROOT = "louvorja";
export const OPFS_REPAIR_META = ".lj-video.json";
export const OPFS_REPAIR_SIDECAR = ".lj-video.bin";

const desktopStore = (api: VideoResilienceApi): RepairStore => ({
  async state(url) {
    const s = await api.state(url).catch(() => null);
    return s?.ok ? s : null;
  },
  async markClean(url, fileSize) {
    return (await api.markClean(url, fileSize).catch(() => null))?.ok === true;
  },
  async saveRevision(url, revision) {
    const saved = await api.saveRevision(url, revision).catch(() => null);
    return saved?.ok ? saved.revision : null;
  },
  async completeRepair(url, revision) {
    return (await api.completeRepair(url, revision).catch(() => null))?.ok === true;
  },
});

// ---------------------------------------------------------------------------
// OPFS
// ---------------------------------------------------------------------------

/** `[pasta, id, arquivo]` de uma URL `/__opfs/`, como o service worker valida. */
export function opfsPartsOf(url: string): [string, string, string] | null {
  const m = OPFS_ROUTE.exec(url);
  if (!m) return null;
  let parts: string[];
  try {
    parts = m[1].split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.length !== 3 || !parts[2] || parts[2] === "." || parts[2] === "..") return null;
  return parts as [string, string, string];
}

async function _opfsDir(parts: [string, string, string]): Promise<FileSystemDirectoryHandle> {
  let dir = await navigator.storage.getDirectory();
  for (const name of [OPFS_ROOT, parts[0], parts[1]]) dir = await dir.getDirectoryHandle(name);
  return dir;
}

async function _fileOrNull(dir: FileSystemDirectoryHandle, name: string): Promise<File | null> {
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

async function _writeAt(dir: FileSystemDirectoryHandle, name: string, data: Uint8Array, at: number, end: number) {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable({ keepExistingData: at > 0 });
  try {
    await writable.write({ type: "write", position: at, data: data as BufferSource });
    await writable.truncate(end);
  } finally {
    await writable.close();
  }
}

const _opfsWrites = new Map<string, Promise<unknown>>();

/** Uma gravação por vez por arquivo, como no main. */
function _serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const job = (_opfsWrites.get(key) || Promise.resolve()).then(fn);
  _opfsWrites.set(
    key,
    job.catch(() => {})
  );
  return job;
}

async function _opfsCurrent(parts: [string, string, string]) {
  const dir = await _opfsDir(parts);
  const file = await _fileOrNull(dir, parts[2]);
  if (!file) return null;
  const identity = { size: file.size, stamp: file.lastModified };
  let meta: unknown = null;
  try {
    meta = JSON.parse((await (await _fileOrNull(dir, OPFS_REPAIR_META))?.text()) || "null");
  } catch {
    meta = null;
  }
  const sidecar = await _fileOrNull(dir, OPFS_REPAIR_SIDECAR);
  return { dir, identity, meta: currentRepairMeta(meta, identity, sidecar?.size ?? 0) };
}

const opfsStore: RepairStore = {
  async state(url) {
    const parts = opfsPartsOf(url);
    const cur = parts ? await _opfsCurrent(parts).catch(() => null) : null;
    return cur ? (repairState(cur.meta, cur.identity) as RepairState) : null;
  },
  async markClean(url, fileSize) {
    const parts = opfsPartsOf(url);
    if (!parts) return false;
    return _serial(parts.join("/"), async () => {
      const cur = await _opfsCurrent(parts);
      if (!cur || cur.identity.size !== fileSize) return false;
      const json = new TextEncoder().encode(JSON.stringify(cleanRepairMeta(cur.identity)));
      await _writeAt(cur.dir, OPFS_REPAIR_META, json, 0, json.length);
      return true;
    }).catch(() => false);
  },
  async saveRevision(url, revision) {
    const parts = opfsPartsOf(url);
    if (!parts) return null;
    return _serial(parts.join("/"), async () => {
      const cur = await _opfsCurrent(parts);
      if (!cur) return null;
      const next = appendRepairRevision(cur.meta, revision, cur.identity);
      if (!next.ok) return null;
      await _writeAt(cur.dir, OPFS_REPAIR_SIDECAR, revision.chunk, revision.start, next.meta.sidecarSize);
      const json = new TextEncoder().encode(JSON.stringify(next.meta));
      await _writeAt(cur.dir, OPFS_REPAIR_META, json, 0, json.length);
      return next.rev;
    }).catch(() => null);
  },
  async completeRepair(url, revision) {
    const parts = opfsPartsOf(url);
    if (!parts) return false;
    return _serial(parts.join("/"), async () => {
      const cur = await _opfsCurrent(parts);
      const done = cur && completeRepairMeta(cur.meta, revision);
      if (!cur || !done?.ok) return false;
      if (done.meta !== cur.meta) {
        const json = new TextEncoder().encode(JSON.stringify(done.meta));
        await _writeAt(cur.dir, OPFS_REPAIR_META, json, 0, json.length);
      }
      return true;
    }).catch(() => false);
  },
};

/** Onde guardar o reparo desta mídia; `null` quando não há onde (ex.: `blob:`). */
export function repairStoreFor(url: string): RepairStore | null {
  if (/^louvorja:\/\//i.test(url)) {
    const api = Platform.videoResilience as VideoResilienceApi | null;
    return api ? desktopStore(api) : null;
  }
  if (opfsPartsOf(url) && typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function") {
    return opfsStore;
  }
  return null;
}
