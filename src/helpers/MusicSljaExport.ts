/**
 * Exportação de uma música como `.slja` (pacote de slides do LouvorJA).
 *
 * Dois mundos, um caminho só:
 *  - **acervo**: o registro da música (`music_<id>`) tem a letra e os caminhos
 *    das faixas; os slides saem do mesmo construtor que alimenta o telão
 *    (`buildSlidesFrom`), com as imagens baixadas para dentro do pacote;
 *  - **personalizada** (`custom_song_id`): os slides e as faixas moram no
 *    documento — quem monta o pacote é o `buildSongPackages` que o editor já usa.
 *
 * O áudio escolhido muda o pacote: cantado, playback, só letra (sem áudio) ou
 * as duas faixas no mesmo `.slja` (o modo "unificado", `faixa=ambos`).
 *
 * @category deve-virar-composable — usa Database e o protocolo de arquivos.
 */
import $database from "@/helpers/Database";
import $datetime from "@/helpers/DateTime";
import $path from "@/helpers/Path";
import CustomSongs, { hasPlayback, hasSung, type CustomSong } from "@/helpers/CustomSongs";
import { downloadSongPackages } from "@/helpers/CustomSongPackage";
import { buildSlidesFrom } from "@/composables/useMedia";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import { readDownloadedMedia } from "@/helpers/WebFileStore";
import { safeFileName } from "@/helpers/FileName";
import SljaConverter from "@/helpers/SljaConverter";
import type { Music } from "@/types/Music";

/** Qual áudio entra no pacote. `lyrics` sai sem áudio; `both` leva as duas faixas. */
export type SljaAudioKind = "sung" | "playback" | "lyrics" | "both";

export interface SljaExportTarget {
  id_music?: number | string | null;
  customSongId?: string | null;
  /** Nome do registro, usado quando o documento não tem nome. */
  name?: string;
}

interface PackageSlide {
  tipo: string;
  letra: string;
  letra_aux?: string;
  imagem?: string;
  imagem_posicao?: string;
  tempo_seconds: number;
  tempo_seconds_pb?: number;
}

interface TrackFile {
  blob: Blob;
  name: string;
}

/** URL tocável de um caminho guardado no registro (relativo, absoluto ou URL). */
function mediaUrl(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return "";
  if (/^(blob|data):/i.test(value)) return value;
  // O telão resolve a imagem e a faixa por `Path.file`, inclusive quando o
  // catálogo guarda a URL absoluta: no desktop isso vira `louvorja://files/...`,
  // servido do disco (o protocolo baixa e guarda o que faltar, sem CORS).
  // Buscar a URL remota direto tornava o export dependente da rede e do
  // cabeçalho de CORS: a capa já exibida estava salva, mas o pacote saía sem ela.
  try {
    return $path.file(value);
  } catch {
    try {
      return $path.media(value);
    } catch {
      return value;
    }
  }
}

/** Nome do arquivo da faixa, decodificado (o protocolo codifica a URL). */
function trackName(url: string): string {
  const raw = cleanPath(url).split("/").pop() || "";
  try {
    return decodeURIComponent(raw) || "audio.opus";
  } catch {
    return raw || "audio.opus";
  }
}

/** Extensões que o acervo já usou para o mesmo arquivo (espelha mediaVariants do main). */
const AUDIO_VARIANTS = [".opus", ".mp3"];
const IMAGE_VARIANTS = [".jpg", ".jpeg", ".bmp"];

/** URL remota embutida em `louvorja://files/...?source=...` (desktop). */
function remoteSource(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "louvorja:" && parsed.host === "files") {
      const source = parsed.searchParams.get("source");
      if (source && /^https?:\/\//i.test(source)) return source;
    }
  } catch {
    /* não é uma URL absoluta */
  }
  return "";
}

/**
 * Endereços equivalentes pela extensão, preservando a query.
 *
 * O servidor já trocou `.mp3` por `.opus` em faixas antigas e o registro em
 * cache pode continuar apontando o nome velho. Sem esta segunda chance, o
 * pacote "cantado + playback" falha mesmo com o arquivo disponível.
 */
function variantUrls(url: string): string[] {
  const base = remoteSource(url) || url;
  if (!/^https?:\/\//i.test(base)) return [];

  const cut = Math.min(
    ...[base.indexOf("?"), base.indexOf("#")].filter((index) => index >= 0),
    base.length
  );
  const path = base.slice(0, cut);
  const suffix = base.slice(cut);
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  if (dot <= slash) return [];

  const ext = path.slice(dot).toLowerCase();
  const group = AUDIO_VARIANTS.includes(ext)
    ? AUDIO_VARIANTS
    : IMAGE_VARIANTS.includes(ext)
      ? IMAGE_VARIANTS
      : [];
  const stem = path.slice(0, dot);
  return group.filter((alt) => alt !== ext).map((alt) => `${stem}${alt}${suffix}`);
}

/** Baixa direto da URL, com uma nova tentativa quando pedido. */
async function fetchBlobUrl(url: string, attempts: number): Promise<Blob | null> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchWithTimeout(url, {
        timeout: NET_TIMEOUT.MEDIA,
        source: "file",
        // `cache: "no-store"` é essencial: a imagem já vista em `<img>` fica no
        // cache HTTP sem os cabeçalhos de CORS (o armazenamento só os manda
        // quando o pedido leva `Origin`), e reaproveitá-la derruba o fetch.
        cache: "no-store",
      });
      if (!response.ok) continue;
      return await response.blob();
    } catch {
      /* próxima tentativa */
    }
  }
  return null;
}

async function fetchBlob(url: string): Promise<Blob | null> {
  if (!url) return null;
  // 1. Cópia baixada pelo app (acervo web): não depende de rede nem de CORS.
  try {
    const local = await readDownloadedMedia(url);
    if (local) return local;
  } catch {
    /* cache indisponível: segue para a rede */
  }

  // 2. A URL pedida. Uma falha isolada não pode deixar o pacote sem a faixa:
  // tenta de novo uma vez antes de desistir.
  const direct = await fetchBlobUrl(url, 2);
  if (direct) return direct;

  // 3. Extensão equivalente. No desktop o `louvorja://files/...` só conhece o
  // nome antigo, então a variante é buscada direto da origem remota.
  for (const candidate of variantUrls(url)) {
    const blob = await fetchBlobUrl(candidate, 1);
    if (blob) return blob;
  }

  console.warn(`[MusicSljaExport] não foi possível baixar: ${url}`);
  return null;
}

/** Caminho sem query/hash, para tirar nome e extensão reais. */
function cleanPath(url: string): string {
  return url.split(/[?#]/)[0] || "";
}

function fileStem(url: string): string {
  return (cleanPath(url).split("/").pop() || "arquivo").replace(/\.[^.]+$/, "") || "arquivo";
}

function fileExt(url: string, fallback: string): string {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(cleanPath(url))?.[1];
  if (!ext) return fallback;
  const lower = ext.toLowerCase();
  return lower === "jpeg" ? "jpg" : lower;
}

/**
 * Texto de slide no formato do pacote.
 *
 * O player monta os slides com `<br>`; o INI do `.slja` guarda quebras como `|`
 * (o `encodeLetra` do conversor faz isso) — então as tags viram quebra de linha
 * de verdade antes de entrar no pacote.
 */
function iniText(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  return text.replace(/<br\s*\/?>/gi, "\n");
}

/** Caminho único dentro do ZIP: imagens diferentes com o mesmo nome não se sobrescrevem. */
function uniqueImagePath(url: string, index: number, taken: Set<string>): string {
  const clean = cleanPath(url);
  const ext = fileExt(url, "jpg");
  const stem = /^(data|blob):/i.test(url) || !clean ? `imagem-${index + 1}` : fileStem(url);
  let candidate = `imagens/${stem}.${ext}`;
  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `imagens/${stem}-${suffix}.${ext}`;
  }
  taken.add(candidate);
  return candidate;
}

/** Slides do acervo no formato do pacote, com as imagens já baixadas. */
async function catalogSlides(data: Music): Promise<{
  slides: PackageSlide[];
  images: Map<string, Blob>;
  nome: string;
  missingImages: string[];
}> {
  const source = buildSlidesFrom(data);
  const images = new Map<string, Blob>();
  const slides: PackageSlide[] = [];
  const missingImages: string[] = [];

  // A mesma imagem (capa herdada por todos os slides) é baixada uma vez só, e
  // imagens diferentes são buscadas em paralelo — uma música com fundo em cada
  // slide não pode virar 40 buscas em fila.
  const urls = [
    ...new Set(
      source.map((slide) => mediaUrl((slide as unknown as Record<string, unknown>).url_image))
    ),
  ].filter(Boolean);
  const taken = new Set<string>();
  const fetched = new Map<string, string | null>();
  await Promise.all(
    urls.map(async (url, index) => {
      const blob = await fetchBlob(url);
      if (!blob) {
        fetched.set(url, null);
        missingImages.push(url);
        return;
      }
      const path = uniqueImagePath(url, index, taken);
      images.set(path, blob);
      fetched.set(url, path);
    })
  );

  for (const [index, slide] of source.entries()) {
    const raw = slide as unknown as Record<string, unknown>;
    const image = fetched.get(mediaUrl(raw.url_image)) || "";
    const chosen: PackageSlide = {
      tipo: index === 0 ? "CAPA" : "LETRA",
      letra: iniText(raw.lyric),
      tempo_seconds: $datetime.toNumber(raw.time as string | undefined),
      ...(raw.aux_lyric ? { letra_aux: iniText(raw.aux_lyric) } : {}),
      ...(image ? { imagem: image } : {}),
      ...(raw.image_position != null ? { imagem_posicao: String(raw.image_position) } : {}),
      ...(typeof raw.instrumental_time === "string"
        ? { tempo_seconds_pb: $datetime.toNumber(raw.instrumental_time) }
        : {}),
    };
    slides.push(chosen);
  }

  return { slides, images, nome: data.name || "musica", missingImages };
}

async function trackFile(raw: unknown): Promise<TrackFile | null> {
  const url = mediaUrl(raw);
  const blob = await fetchBlob(url);
  if (!blob) return null;
  return { blob, name: trackName(url) };
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // O navegador pode demorar a consumir o Blob; revogar cedo demais o corta.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function exportError(kind: SljaAudioKind): Error {
  const code = kind === "playback" || kind === "both" ? "no_playback" : "no_audio";
  return new Error(code);
}

/** Slide sem o tempo de playback: pacote de uma faixa só não precisa dele. */
function withoutPlaybackTime(slide: PackageSlide): PackageSlide {
  const rest = { ...slide };
  delete rest.tempo_seconds_pb;
  return rest;
}

/** Exporta a partir do registro já carregado. */
async function exportCatalogData(
  data: Music,
  kind: SljaAudioKind,
  nameHint?: string
): Promise<{ files: string[]; missingImages: string[] }> {
  const { slides, images, nome, missingImages } = await catalogSlides(data);
  const base = safeFileName((nameHint || nome).trim(), "musica", 120);
  const playbackSlides = slides.map((slide) => ({
    ...slide,
    tempo_seconds: slide.tempo_seconds_pb ?? slide.tempo_seconds,
  }));

  const files: { fileName: string; blob: Blob }[] = [];
  if (kind === "lyrics") {
    files.push({
      fileName: `${base}.slja`,
      blob: await SljaConverter.writeSlja({
        slides: slides.map(withoutPlaybackTime),
        audio: null,
        images,
        nome,
      }),
    });
  } else if (kind === "playback") {
    const playback = await trackFile(data.url_instrumental_music);
    if (!playback) throw exportError(kind);
    files.push({
      fileName: `${base}${SljaConverter.PLAYBACK_SUFFIX}.slja`,
      blob: await SljaConverter.writeSlja({
        slides: playbackSlides.map(withoutPlaybackTime),
        audio: playback.blob,
        audioName: playback.name,
        images,
        nome,
        meta: { faixa: "playback" },
      }),
    });
  } else if (kind === "both") {
    const sung = await trackFile(data.url_music);
    const playback = await trackFile(data.url_instrumental_music);
    if (!sung) throw new Error("no_audio");
    if (!playback) throw exportError(kind);
    files.push({
      fileName: `${base}.slja`,
      blob: await SljaConverter.writeSlja({
        // Só ganha `tempo_seconds_pb` o slide cujo playback difere do cantado.
        slides: slides.map((slide, index) => {
          const playbackTime = playbackSlides[index].tempo_seconds;
          if (playbackTime === slide.tempo_seconds) return withoutPlaybackTime(slide);
          return { ...slide, tempo_seconds_pb: playbackTime };
        }),
        audio: sung.blob,
        audioName: sung.name,
        playbackAudio: playback.blob,
        playbackAudioName: playback.name,
        images,
        nome,
        meta: { faixa: "ambos" },
      }),
    });
  } else {
    const sung = await trackFile(data.url_music);
    if (!sung) throw exportError(kind);
    files.push({
      fileName: `${base}.slja`,
      blob: await SljaConverter.writeSlja({
        slides: slides.map(withoutPlaybackTime),
        audio: sung.blob,
        audioName: sung.name,
        images,
        nome,
        meta: { faixa: "cantado" },
      }),
    });
  }

  for (const file of files) download(file.blob, file.fileName);
  return { files: files.map((file) => file.fileName), missingImages };
}

/** Mesmas faixas? Se o registro fresco só mudou a letra, não vale repetir o download. */
function sameTrackUrls(a: Music, b: Music): boolean {
  return (
    a.url_music === b.url_music && a.url_instrumental_music === b.url_instrumental_music
  );
}

/** Falha de faixa ausente: o caso em que um registro velho pode ser a causa. */
function isMissingTrack(error: unknown): boolean {
  const code = error instanceof Error ? error.message : "";
  return code === "no_audio" || code === "no_playback";
}

/**
 * A busca fresca é uma segunda chance para o registro em cache, que não expira
 * por tempo. Offline ela só repetiria a falha depois de esperar o timeout.
 */
function canRetryFresh(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

/** Música do acervo: slides do telão + faixas do protocolo. */
async function exportCatalog(
  id: number | string,
  kind: SljaAudioKind,
  nameHint?: string
): Promise<{ files: string[]; missingImages: string[] }> {
  const data = await $database.get<Music>(`music_${id}`, { silent: true });
  if (!data) throw new Error("music_not_found");

  try {
    return await exportCatalogData(data, kind, nameHint);
  } catch (error) {
    // O catálogo pode ter mudado o caminho da faixa (ou o formato, coberto
    // pelas variantes de extensão). Antes de desistir, busca o registro atual
    // uma vez e tenta de novo com as URLs novas.
    if (!isMissingTrack(error) || !canRetryFresh()) throw error;
    const fresh = await $database.get<Music>(`music_${id}`, { silent: true, fresh: true });
    if (!fresh || sameTrackUrls(fresh, data)) throw error;
    return exportCatalogData(fresh, kind, nameHint);
  }
}

/** Variante do documento com só as faixas que o pacote pedido aceita. */
function customVariant(song: CustomSong, kind: SljaAudioKind): CustomSong {
  if (kind === "both") {
    if (!hasSung(song)) throw new Error("no_audio");
    if (!hasPlayback(song)) throw exportError(kind);
    return song;
  }
  const variant: CustomSong = { ...song, playback_token: undefined, playback_name: undefined };
  if (kind === "lyrics") return { ...variant, audio_token: "", audio_name: "" };
  if (kind === "playback") {
    if (!hasPlayback(song)) throw exportError(kind);
    return { ...song, audio_token: "", audio_name: "" };
  }
  if (!hasSung(song)) throw exportError(kind);
  return variant;
}

async function exportCustom(
  songId: string,
  kind: SljaAudioKind,
  nameHint?: string
): Promise<{ files: string[]; missingImages: string[] }> {
  const song = await CustomSongs.getSong(songId);
  if (!song) throw new Error("music_not_found");
  const variant = customVariant(song, kind);
  const files = await downloadSongPackages(
    variant,
    (nameHint || song.nome || "musica").trim(),
    { mode: kind === "both" ? "unified" : "classic" }
  );
  // No documento as imagens são locais (lib://); a ausência delas já é
  // avisada pelo próprio buildSongPackages.
  return { files: files.map((file) => file.fileName), missingImages: [] };
}

/**
 * Exporta a música e baixa o `.slja` (um arquivo, ou o par clássico).
 *
 * @returns nomes dos arquivos gerados e as imagens de fundo que não puderam
 *   ser baixadas (a tela avisa o operador nesse caso)
 */
export async function exportMusicSlja(
  target: SljaExportTarget,
  kind: SljaAudioKind
): Promise<{ files: string[]; missingImages: string[] }> {
  if (target.customSongId) return exportCustom(target.customSongId, kind, target.name);
  if (target.id_music == null || target.id_music === "") throw new Error("music_not_found");
  return exportCatalog(target.id_music, kind, target.name);
}
