/**
 * Ponte do renderer com as pastas de arquivos das bibliotecas no acervo.
 *
 * No desktop os bytes vão para o disco pelo main (`libraryFiles:*`), em
 * streaming, e o registro guarda só o caminho relativo. No navegador não há
 * acervo: os bytes ficam no IndexedDB como `Blob`, limitados a 500 MB.
 *
 * Quem chama não precisa saber a diferença: recebe `mode: "path"` ou
 * `mode: "blob"` e grava o que vier no registro.
 *
 * @category helper-puro — sem Vue; usa IPC só no desktop.
 */
import Platform from "@/helpers/Platform";
import { assertFileFits, assertWebQuota, MAX_WEB_FILE_BYTES } from "@/helpers/StorageLimits";
import { blobFromStream, blobOf } from "@/helpers/Bytes";
import { mimeForName } from "@/helpers/Mime";
import { safeFileName } from "@/helpers/FileName";
import { createHashTap, hashBlob } from "@/helpers/Hash";
import {
  isOpfsPath,
  isOpfsRel,
  isOpfsSupported,
  listOpfs,
  opfsActive,
  opfsInfo,
  opfsPathOf,
  readOpfsFile,
  relOf,
  removeOpfs,
  safeStorageName,
  writeOpfsStream,
} from "@/helpers/OpfsStore";

/**
 * Até esse tamanho o hash é calculado junto com a escrita (sem leitura extra).
 * Acima, o OPFS é lido de novo em um Web Worker para não travar a UI.
 */
const HASH_MAX_BYTES = 512 * 1024 ** 2;

const MANAGED_RE =
  /^(media-library|background-projection|background-sound|liturgy-files)\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\/[^/\\]+$/;
const MANAGED_TAIL_RE =
  /(?:^|\/)((?:media-library|background-projection|background-sound|liturgy-files)\/[^/]+\/[^/]+)$/;

export interface StoredPath {
  mode: "path";
  path: string;
  name: string;
  size: number;
  sha256?: string;
}

export type StoredFile = StoredPath | { mode: "blob"; data: Blob; name: string; size: number };

/** Caminho relativo que pertence a uma das pastas gerenciadas do acervo. */
export function isManagedLibraryPath(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const raw = value.startsWith("opfs:") ? value.slice(5) : value;
  return MANAGED_RE.test(raw.replace(/\\/g, "/"));
}

/**
 * Extrai o caminho relativo mesmo de um valor absoluto/URL antigo
 * (`.../media-library/<id>/<nome>`). Registros antigos podem ter guardado o
 * caminho completo; o prune precisa reconhecê-los para não apagar o arquivo.
 */
export function managedLibraryRel(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.includes("\0")) return null;
  const raw = (value.startsWith("opfs:") ? value.slice(5) : value).replace(/\\/g, "/");
  if (MANAGED_RE.test(raw)) return raw;
  const tail = raw.match(MANAGED_TAIL_RE);
  return tail ? tail[1] : null;
}

/**
 * Extrai o caminho relativo apenas de referências locais de biblioteca
 * (`<kind>/<id>/<nome>`, `opfs:...`, `louvorja://files/...` ou `/__opfs/...`),
 * ignorando URLs HTTP/HTTPS externas.
 */
export function extractManagedLibraryRel(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.includes("\0")) return null;
  const trimmed = value.trim();
  if (/^(https?|blob|data):/i.test(trimmed)) return null;

  let candidate = trimmed;
  if (candidate.startsWith("opfs:")) {
    candidate = candidate.slice(5);
  } else if (/^louvorja:\/\/files\//i.test(candidate)) {
    const pathPart = candidate.slice("louvorja://files/".length).split(/[?#]/)[0];
    try {
      candidate = decodeURIComponent(pathPart);
    } catch {
      candidate = pathPart;
    }
  } else {
    const opfsMarker = candidate.match(/(?:^|\/)__opfs\/([^?#]+)/);
    if (opfsMarker) {
      try {
        candidate = decodeURIComponent(opfsMarker[1]);
      } catch {
        candidate = opfsMarker[1];
      }
    }
  }
  const normalized = candidate.replace(/\\/g, "/");
  const rel = managedLibraryRel(normalized);
  return rel && isOpfsRel(rel) ? rel : null;
}

/** O registro guarda os bytes? (Blob/ArrayBuffer de modelo antigo, no IDB.) */
function _hasStoredBytes(data: unknown): boolean {
  if (!data) return false;
  if (typeof Blob !== "undefined" && data instanceof Blob) return data.size > 0;
  if (data instanceof ArrayBuffer) return data.byteLength > 0;
  if (ArrayBuffer.isView(data)) return data.byteLength > 0;
  return false;
}

/**
 * Caminho absoluto do arquivo quando o registro o guarda assim.
 *
 * Antes do acervo, as bibliotecas guardavam o caminho escolhido no seletor de
 * arquivos (absoluto) ou viravam `louvorja://local/...` na exibição. O export
 * copia do lugar onde o arquivo mora — o main valida extensão e arquivo.
 */
function _absolutePathOf(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.includes("\0")) return null;
  const local = /^louvorja:\/\/local\/(.*)$/i.exec(raw);
  if (local) {
    const pathPart = local[1].split(/[?#]/)[0];
    // `Path.local` codifica segmento a segmento; decodificar assim preserva um
    // `%2F` que faça parte do nome.
    const decoded = pathPart
      .split("/")
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
      .join("/");
    if (/^[A-Za-z]:\//.test(decoded)) return decoded;
    return decoded.startsWith("/") ? decoded : `/${decoded}`;
  }
  if (raw.startsWith("/") || raw.startsWith("\\\\") || /^[A-Za-z]:[\\/]/.test(raw)) return raw;
  return null;
}

/** De onde o export vai copiar. */
export type LibraryExportSource =
  | { kind: "blob"; data: Blob | ArrayBuffer }
  | { kind: "managed"; rel: string }
  | { kind: "absolute"; path: string };

/**
 * Resolve o registro para uma origem exportável.
 *
 * A ordem importa: bytes no próprio registro vêm primeiro (modelo antigo do
 * navegador); depois o caminho relativo do acervo (registros novos); por último
 * o caminho absoluto de registro antigo. Sem nenhum dos três, não há arquivo
 * para exportar.
 */
export function libraryExportSource(
  value: unknown,
  data?: Blob | ArrayBuffer | null
): LibraryExportSource | null {
  if (_hasStoredBytes(data)) return { kind: "blob", data: data as Blob | ArrayBuffer };
  const rel = extractManagedLibraryRel(value);
  if (rel) return { kind: "managed", rel };
  const absolute = _absolutePathOf(value);
  if (absolute) return { kind: "absolute", path: absolute };
  return null;
}

/** Há como exportar? Caminho gerenciado, caminho absoluto antigo ou bytes no registro. */
export function canExportLibraryFile(
  value: unknown,
  data?: Blob | ArrayBuffer | null
): boolean {
  return libraryExportSource(value, data) !== null;
}

/** Percorre registros de tabela e lista caminhos relativos das bibliotecas. */
export function collectManagedLibraryRels(rows: unknown[]): string[] {
  const out = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      const rel = extractManagedLibraryRel(value);
      if (rel) out.add(rel);
      return;
    }
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    for (const item of Object.values(value as Record<string, unknown>)) walk(item);
  };
  for (const row of rows) walk(row);
  return [...out];
}

function api() {
  return Platform.api as LouvorjaApi | null;
}

/** Copia um arquivo já existente no disco para o acervo (só desktop). */
export async function storeLibraryPath(
  kind: LibraryFileKind,
  recordId: string,
  sourcePath: string
): Promise<StoredPath> {
  const desktop = api()?.libraryFiles;
  if (!Platform.isDesktop || !desktop) throw new Error("unsupported_platform");
  const stored = await desktop.storePath({ kind, recordId, sourcePath });
  return { mode: "path", ...stored };
}

/**
 * Grava bytes de um stream no acervo (desktop) ou no IndexedDB (web).
 *
 * `size` é obrigatório: é o que permite recusar antes de começar e conferir
 * se o stream entregou tudo. O stream é consumido uma única vez.
 */
export async function storeLibraryStream(input: {
  kind: LibraryFileKind;
  recordId: string;
  name: string;
  size: number;
  open: () => Promise<ReadableStream<Uint8Array>>;
}): Promise<StoredFile> {
  assertFileFits(input.size);
  const stream = await input.open();
  if (!stream) throw new Error("missing_file");

  if (!Platform.isDesktop) {
    if (opfsActive()) {
      await assertWebQuota(input.size);
      const rel = `${input.kind}/${input.recordId}/${safeStorageName(input.name)}`;
      try {
        const tap = input.size <= HASH_MAX_BYTES ? createHashTap(stream) : null;
        const size = await writeOpfsStream(rel, tap?.stream ?? stream, input.size);
        let digest = tap?.digest();
        if (!tap) {
          const file = await readOpfsFile(rel).catch(() => null);
          digest = (file ? await hashBlob(file) : null) ?? undefined;
        }
        return {
          mode: "path",
          path: opfsPathOf(rel),
          name: input.name,
          size,
          ...(digest ? { sha256: digest } : {}),
        };
      } catch (error) {
        // OPFS pode falhar por cota/permissão. Até 500 MB ainda cabe no IDB;
        // acima disso não há fallback possível. O stream já foi consumido,
        // então o fallback abre outro (Blob/File e entradas do ZIP permitem).
        if (input.size > MAX_WEB_FILE_BYTES) throw error;
        console.warn("[OPFS] gravação falhou; usando IndexedDB:", error);
        const retry = await input.open();
        if (!retry) throw error;
        await assertWebQuota(input.size);
        const data = await blobFromStream(retry, {
          expectedSize: input.size,
          maxBytes: MAX_WEB_FILE_BYTES,
          mime: mimeForName(input.name),
        });
        return { mode: "blob", data, name: input.name, size: data.size };
      }
    }
    await assertWebQuota(input.size);
    if (input.size > MAX_WEB_FILE_BYTES) throw new Error("too_large");
    const data = await blobFromStream(stream, {
      expectedSize: input.size,
      maxBytes: MAX_WEB_FILE_BYTES,
      mime: mimeForName(input.name),
    });
    return { mode: "blob", data, name: input.name, size: data.size };
  }

  const desktop = api()?.libraryFiles;
  if (!desktop) throw new Error("unsupported_platform");
  const { token } = await desktop.begin({
    kind: input.kind,
    recordId: input.recordId,
    name: input.name,
    size: input.size,
  });
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      await desktop.write(token, value);
    }
    const stored = await desktop.end(token);
    return { mode: "path", ...stored };
  } catch (error) {
    await desktop.abort(token).catch(() => {});
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Apaga o arquivo físico de um registro. Ignora blob/URL e caminho legado. */
export async function removeLibraryFile(value: unknown): Promise<void> {
  if (typeof value !== "string") return;
  if (isOpfsPath(value)) {
    await removeOpfs(relOf(value)).catch(() => {});
    return;
  }
  if (!Platform.isDesktop || !isManagedLibraryPath(value)) return;
  await api()
    ?.libraryFiles?.remove(value)
    .catch(() => {});
}

/** Existe? `size` e `mtime` quando o arquivo é conhecido. */
export async function libraryFileInfo(
  value: unknown
): Promise<{ exists: boolean; size: number; mtimeMs?: number }> {
  if (isOpfsPath(value)) return opfsInfo(relOf(value));
  if (Platform.isDesktop && typeof value === "string" && isManagedLibraryPath(value)) {
    const info = await api()
      ?.libraryFiles?.info(value)
      .catch(() => null);
    return info ?? { exists: true, size: 0 };
  }
  // Blob/URL de sessão ou caminho legado: não dá para conferir sem abrir.
  return { exists: true, size: 0 };
}

/** Stream de um arquivo OPFS (para exportar/backup). */
export async function openOpfsLibraryFile(
  value: string
): Promise<{ size: number; open: () => Promise<ReadableStream<Uint8Array>> } | null> {
  if (!isOpfsPath(value)) return null;
  const file = await readOpfsFile(relOf(value));
  if (!file) return null;
  return {
    size: file.size,
    open: async () => file.stream() as ReadableStream<Uint8Array>,
  };
}

const READ_CHUNK_BYTES = 2 * 1024 * 1024;

/** Stream de um arquivo físico do acervo desktop via IPC sem carregar na RAM. */
export async function openDesktopLibraryFile(
  rel: string
): Promise<{ size: number; mime: string; open: () => Promise<ReadableStream<Uint8Array>> } | null> {
  const desktop = api()?.libraryFiles;
  if (!Platform.isDesktop || !desktop?.openRead || !isOpfsRel(rel)) return null;
  // Propaga erros reais de leitura/permissão; somente arquivo ausente (ENOENT -> null) retorna null.
  const opened = await desktop.openRead(rel);
  if (!opened) return null;
  let closed = false;
  const closeOnce = () => {
    if (closed) return;
    closed = true;
    void desktop.closeRead(opened.token).catch(() => {});
  };
  const open = async (): Promise<ReadableStream<Uint8Array>> => {
    let streamOpened = false;
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (!streamOpened) streamOpened = true;
        try {
          const chunk = await desktop.readChunk(opened.token, READ_CHUNK_BYTES);
          if (!chunk || chunk.byteLength === 0) {
            closeOnce();
            controller.close();
            return;
          }
          controller.enqueue(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
        } catch (error) {
          closeOnce();
          controller.error(error);
        }
      },
      cancel() {
        closeOnce();
      },
    });
  };
  return { size: opened.size, mime: mimeForName(rel), open };
}

/**
 * Remove arquivos de biblioteca sem registro correspondente.
 *
 * Desktop: o main faz a varredura e só apaga dentro das quatro pastas.
 * Web: compara o OPFS com os caminhos conhecidos. Arquivos com menos de 24 h
 * ficam, para não apagar uma importação em andamento.
 */
export async function pruneLibraryFiles(knownPaths: string[]): Promise<number> {
  const normalized = knownPaths
    .map((value) => managedLibraryRel(value))
    .filter((value): value is string => !!value && isOpfsRel(value));
  if (Platform.isDesktop) {
    const result = await api()
      ?.libraryFiles?.prune(normalized)
      .catch(() => null);
    return result?.removed ?? 0;
  }
  if (!isOpfsSupported()) return 0;
  const known = new Set(normalized);
  let removed = 0;
  for (const entry of await listOpfs()) {
    if (known.has(entry.rel)) continue;
    if (Date.now() - entry.mtimeMs < 24 * 60 * 60 * 1000) continue;
    if (await removeOpfs(entry.rel).catch(() => false)) removed += 1;
  }
  return removed;
}

export type LibraryExportError =
  | "unsupported"
  | "invalid"
  | "missing"
  | "cancelled"
  | "copy_failed"
  | "unknown";

export interface LibraryExportResult {
  ok: boolean;
  error?: LibraryExportError;
  /** Destino escolhido, quando `ok` no desktop. */
  path?: string;
}

const EXPORT_ERRORS = new Set<LibraryExportError>([
  "invalid",
  "missing",
  "cancelled",
  "copy_failed",
]);

/** Nome real do arquivo (com extensão) a partir do relativo ou do absoluto. */
function _baseNameOf(pathLike: string): string {
  return pathLike.split(/[\\/]/).pop() || "arquivo";
}

/** Nome sugerido no download, com a extensão real do arquivo de origem. */
function _exportNameFor(fallbackName: string, suggested: unknown): string {
  const fallback = _baseNameOf(fallbackName);
  const name = typeof suggested === "string" && suggested.trim() ? suggested.trim() : fallback;
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(fallback)?.[0] || "";
  if (!ext) return safeFileName(name, "arquivo");
  const base = name.toLowerCase().endsWith(ext.toLowerCase())
    ? name.slice(0, -ext.length)
    : name;
  return `${safeFileName(base, "arquivo")}${ext}`;
}

/**
 * Web/PWA: baixa o arquivo do OPFS pelo caminho do navegador.
 *
 * O arquivo grande é lido em streaming para um Blob (o OPFS não permite link
 * direto) e entregue ao download nativo; o "Salvar como" é o do navegador.
 */
async function _exportInBrowser(
  value: string,
  rel: string,
  suggested: unknown
): Promise<LibraryExportResult> {
  const opened = await openOpfsLibraryFile(isOpfsPath(value) ? value : `opfs:${rel}`);
  if (!opened) return { ok: false, error: "missing" };
  try {
    const blob = await blobFromStream(await opened.open(), { expectedSize: opened.size });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = _exportNameFor(rel, suggested);
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    // O download pode demorar a consumir o Blob; revogar cedo demais o corta.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true };
  } catch {
    return { ok: false, error: "copy_failed" };
  }
}

/** Nome seguro para o download de um arquivo guardado como blob. */
function _exportBlobName(name: unknown): string {
  const fallback = "arquivo";
  const raw = typeof name === "string" && name.trim() ? name.trim() : fallback;
  return safeFileName(raw, fallback);
}

/**
 * Exporta um arquivo que está no registro como Blob/ArrayBuffer (modelo antigo
 * do navegador, sem cópia gerenciada no acervo). No Electron o download usa o
 * mecanismo do Chromium.
 */
export function exportBlobFile(
  data: unknown,
  name?: unknown,
  mime = ""
): LibraryExportResult {
  const blob = blobOf(data, mime);
  if (!blob) return { ok: false, error: "invalid" };
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = _exportBlobName(name);
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    // O download pode demorar a consumir o Blob; revogar cedo demais o corta.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true };
  } catch {
    return { ok: false, error: "copy_failed" };
  }
}

/**
 * Copia um arquivo de biblioteca (Mídia, Projeção de Fundo, Som de Fundo,
 * arquivos de liturgia) para onde o operador escolher.
 *
 * Desktop: o main abre o "Salvar como" e copia do acervo. Web: o arquivo do
 * OPFS vira download do navegador. `name` é sugestão de nome — o caminho de
 * origem vem sempre do registro, nunca do renderer.
 *
 * `data` existe em registros antigos/sem OPFS: os bytes ficam no próprio
 * registro (IndexedDB) e são exportados como download.
 */
export async function exportLibraryFile(
  value: unknown,
  name?: unknown,
  data?: Blob | ArrayBuffer | null
): Promise<LibraryExportResult> {
  const source = libraryExportSource(value, data);
  if (!source) return { ok: false, error: "unsupported" };
  if (source.kind === "blob") return exportBlobFile(source.data, name);
  if (!Platform.isDesktop) {
    // No navegador só existe o caminho do OPFS: absoluto de registro antigo
    // não tem como ser lido.
    if (source.kind !== "managed") return { ok: false, error: "unsupported" };
    try {
      return await _exportInBrowser(String(value), source.rel, name);
    } catch {
      // OPFS indisponível (navegador sem suporte) ou leitura interrompida.
      return { ok: false, error: "missing" };
    }
  }
  const desktop = api()?.libraryFiles;
  if (!desktop?.export) return { ok: false, error: "unsupported" };
  // O main aceita o relativo do acervo ou o absoluto antigo; o nome é só
  // sugestão — ele normaliza e o caminho de origem nunca vem do renderer.
  const origin = source.kind === "managed" ? source.rel : source.path;
  try {
    const result = await desktop.export(origin, _exportNameFor(origin, name));
    if (result && result.ok === true) {
      return typeof result.path === "string" ? { ok: true, path: result.path } : { ok: true };
    }
    const error = result && typeof result.error === "string" ? result.error : "";
    return {
      ok: false,
      error: EXPORT_ERRORS.has(error as LibraryExportError)
        ? (error as LibraryExportError)
        : "unknown",
    };
  } catch {
    return { ok: false, error: "unknown" };
  }
}
