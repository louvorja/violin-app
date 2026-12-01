/**
 * O reparo no navegador fica no OPFS, na pasta do próprio arquivo, com as mesmas
 * regras do main (módulo compartilhado). Uma revisão gravada fora do fim do anexo
 * estragaria a que um `<video>` ainda toca; um veredito que sobrevivesse à troca
 * do arquivo serviria o anexo de outro vídeo. O OPFS aqui é falso, mas grava e
 * trunca como o de verdade.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/helpers/Platform", () => ({ default: { videoResilience: null } }));
const fetchWithTimeout = vi.fn();
vi.mock("@/helpers/Http", () => ({
  NET_TIMEOUT: { MEDIA: 30000 },
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeout(...args),
}));

import { opfsPartsOf, repairStoreFor } from "@/helpers/VideoRepairStore";
import { openMp4 } from "@/helpers/Mp4Source";

class FakeFile {
  data = new Uint8Array();
  lastModified = 1_000;
}

class FakeFileHandle {
  constructor(public file: FakeFile) {}
  async getFile() {
    const { data, lastModified } = this.file;
    return Object.assign(new Blob([data as BlobPart]), { lastModified });
  }
  async createWritable({ keepExistingData = false } = {}) {
    let buf = keepExistingData ? this.file.data.slice() : new Uint8Array();
    const file = this.file;
    return {
      async write({ position, data }: { position: number; data: Uint8Array }) {
        const next = new Uint8Array(Math.max(buf.length, position + data.length));
        next.set(buf);
        next.set(data, position);
        buf = next;
      },
      async truncate(size: number) {
        const next = new Uint8Array(size);
        next.set(buf.subarray(0, size));
        buf = next;
      },
      async close() {
        file.data = buf;
      },
    };
  }
}

class FakeDir {
  dirs = new Map<string, FakeDir>();
  files = new Map<string, FakeFile>();
  async getDirectoryHandle(name: string) {
    const dir = this.dirs.get(name);
    if (!dir) throw new Error("NotFoundError");
    return dir;
  }
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    let file = this.files.get(name);
    if (!file && opts?.create) this.files.set(name, (file = new FakeFile()));
    if (!file) throw new Error("NotFoundError");
    return new FakeFileHandle(file);
  }
}

const URL_ = "/__opfs/liturgy-files/rec_1/culto%20de%20s%C3%A1bado.mp4";
let video: FakeFile;
let record: FakeDir;

beforeEach(() => {
  const root = new FakeDir();
  const louvorja = new FakeDir();
  const kind = new FakeDir();
  record = new FakeDir();
  video = new FakeFile();
  video.data = new Uint8Array(100);
  record.files.set("culto de sábado.mp4", video);
  kind.dirs.set("rec_1", record);
  louvorja.dirs.set("liturgy-files", kind);
  root.dirs.set("louvorja", louvorja);
  vi.stubGlobal("navigator", { storage: { getDirectory: async () => root } });
});

afterEach(() => vi.unstubAllGlobals());

const entry = (rev: number, end: number, free: number[]) => ({ rev, end, free, moovTypeOffset: 100 + end - 6, videoTrakTypeOffset: 100 + end - 2 });

describe("repairStoreFor (OPFS)", () => {
  it("separa pasta, registro e nome da URL como o service worker", () => {
    expect(opfsPartsOf(URL_)).toEqual(["liturgy-files", "rec_1", "culto de sábado.mp4"]);
    expect(opfsPartsOf("https://app.test/app/__opfs/media-library/x/v.mp4?lj_fix=2")).toEqual(["media-library", "x", "v.mp4"]);
    expect(opfsPartsOf("/__opfs/a/b")).toBeNull();
    expect(repairStoreFor("blob:https://app.test/1")).toBeNull();
  });

  it("revisões acrescentadas no fim do anexo, conferidas contra o arquivo, ao lado dele", async () => {
    const store = repairStoreFor(URL_)!;
    expect(await store.state(URL_)).toMatchObject({ verdict: null, complete: false, fileSize: 100, sidecarSize: 0 });
    const first = { fileSize: 100, start: 0, chunk: new Uint8Array([1, 2, 3, 4]), entry: entry(1, 4, [10]) };
    expect(await store.saveRevision(URL_, first)).toBe(1);
    // Fora do fim do anexo: recusada, nada muda.
    expect(await store.saveRevision(URL_, { ...first, start: 2, entry: entry(2, 6, [10]) })).toBeNull();
    expect(await store.saveRevision(URL_, { fileSize: 100, start: 4, chunk: new Uint8Array([5, 6]), entry: entry(2, 6, [10, 98]) })).toBe(2);
    expect([...record.files.get(".lj-video.bin")!.data]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await store.state(URL_)).toMatchObject({ verdict: "repaired", revision: 2, complete: false, sidecarSize: 6 });
    expect(await store.completeRepair(URL_, 1)).toBe(false);
    expect(await store.completeRepair(URL_, 2)).toBe(true);
    expect(await store.state(URL_)).toMatchObject({ revision: 2, complete: true });

    // O arquivo mudou: o reparo antigo não vale mais.
    video.lastModified = 2_000;
    expect(await store.state(URL_)).toMatchObject({ verdict: null, complete: false });
    expect(await store.markClean(URL_, 99)).toBe(false);
    expect(await store.markClean(URL_, 100)).toBe(true);
    expect(await store.state(URL_)).toMatchObject({ verdict: "clean", complete: true });
  });
});

describe("openMp4", () => {
  it("o tamanho vem do Content-Range e as leituras são faixas da própria URL", async () => {
    const file = Uint8Array.from({ length: 64 }, (_, i) => i);
    fetchWithTimeout.mockImplementation(async (_url: string, init: { headers: { Range: string } }) => {
      const [, a, b] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range)!;
      const slice = file.slice(Number(a), Number(b) + 1);
      return {
        status: 206,
        headers: new Headers({ "content-range": `bytes ${a}-${b}/${file.length}` }),
        arrayBuffer: async () => slice.buffer,
      };
    });
    const reader = await openMp4(URL_);
    expect(reader.size).toBe(64);
    expect([...(await reader.read(0, 4))]).toEqual([0, 1, 2, 3]);
    expect([...(await reader.read(60, 10))]).toEqual([60, 61, 62, 63]);
    expect(fetchWithTimeout).toHaveBeenCalledTimes(2);
  });
});
