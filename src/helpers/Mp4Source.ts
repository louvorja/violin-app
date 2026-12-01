/**
 * Um MP4 lido pela própria URL da mídia, com pedidos `Range` — `louvorja://` no
 * desktop, `/__opfs/` no navegador (o service worker do OPFS também responde
 * faixas). Um `blob:` (arquivo guardado no IndexedDB, sem service worker) é lido
 * em fatias do próprio `Blob`. É a ponte entre a URL e o leitor compartilhado com
 * o main (`electron/shared/mp4Video.mjs`).
 *
 * @category helper-puro
 */
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import { readVideoIndex, readVideoLayout } from "@root/electron/shared/mp4Video.mjs";

export type VideoIndex = Awaited<ReturnType<typeof readVideoIndex>>;
export type VideoLayout = Awaited<ReturnType<typeof readVideoLayout>>;

export interface Mp4Reader {
  size: number;
  read: (pos: number, len: number) => Promise<Uint8Array>;
}

async function _range(url: string, start: number, end: number, signal?: AbortSignal) {
  const res = await fetchWithTimeout(url, {
    headers: { Range: `bytes=${start}-${end}` },
    signal,
    timeout: NET_TIMEOUT.MEDIA,
    source: "file",
  });
  if (res.status !== 206) throw new Error(`range_${res.status}`);
  const total = Number(/\/(\d+)\s*$/.exec(res.headers.get("content-range") || "")?.[1]);
  return { bytes: new Uint8Array(await res.arrayBuffer()), total };
}

const _blobs = new Map<string, Promise<Blob>>();

/** O `Blob` por trás de uma URL `blob:` desta janela — um `fetch` dela, uma vez por URL (~30–50 ms com 115 MB). */
export function blobOf(url: string): Promise<Blob> {
  let known = _blobs.get(url);
  if (!known) {
    known = fetchWithTimeout(url, { timeout: NET_TIMEOUT.MEDIA, source: "file" }).then((res) => res.blob());
    known.catch(() => _blobs.delete(url));
    _blobs.set(url, known);
    // Só as últimas: a URL de um arquivo trocado não segura o `Blob` antigo.
    if (_blobs.size > 4) _blobs.delete(_blobs.keys().next().value as string);
  }
  return known;
}

/** Leitor por faixas; o tamanho vem do `Content-Range` do primeiro pedido. */
export async function openMp4(url: string, signal?: AbortSignal): Promise<Mp4Reader> {
  if (url.startsWith("blob:")) {
    const blob = await blobOf(url);
    return {
      size: blob.size,
      read: async (pos, len) => new Uint8Array(await blob.slice(pos, pos + len).arrayBuffer()),
    };
  }
  const first = await _range(url, 0, 15, signal);
  if (!Number.isFinite(first.total) || first.total <= 0) throw new Error("range_size");
  const size = first.total;
  return {
    size,
    async read(pos, len) {
      if (len <= 0 || pos >= size) return new Uint8Array(0);
      if (pos === 0 && len <= first.bytes.length) return first.bytes.subarray(0, len);
      return (await _range(url, pos, Math.min(size, pos + len) - 1, signal)).bytes;
    },
  };
}

export async function readIndexAt(url: string, signal?: AbortSignal): Promise<VideoIndex> {
  const { read, size } = await openMp4(url, signal);
  return readVideoIndex(read, size);
}

export async function readLayoutAt(url: string, signal?: AbortSignal): Promise<VideoLayout> {
  const { read, size } = await openMp4(url, signal);
  return readVideoLayout(read, size);
}
