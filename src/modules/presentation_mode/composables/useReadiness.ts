import { computed, reactive } from "vue";
import $database from "@/helpers/Database";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import $path from "@/helpers/Path";
import Platform from "@/helpers/Platform";
import Telemetry from "@/helpers/Telemetry";
import { resolveMediaReference } from "@/helpers/MediaUrl";
import { i18nAtual } from "@/i18n";
import { useBackgroundTasks } from "@/composables/useBackgroundTasks";
import { useOnlineVideoDownloads } from "@/composables/useOnlineVideoDownloads";
import { downloadAvailable, videoIdFromUrl } from "@/helpers/OnlineVideo";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { Music } from "@/types/Music";
import type { Program, ProgramItem } from "@/types/Presentation";
import { isUrl, programFilePaths } from "../program/paths";
import { pendingItems } from "../program/models";
import { allPaths, isInside, isPortable } from "../program/portable";
import { readFolder } from "./useFileLibrary";
import { useChurchFolder } from "./useChurchFolder";
import { useCloudFiles } from "./useCloudFiles";

/**
 * "Pronto para o culto": o que falta neste computador para o programa rodar
 * sem susto — escolher o que ainda está pendente, hinos que não estão no
 * disco, arquivos só na nuvem, pastas vazias ou que não existem aqui, e o que
 * está fora da pasta da igreja (não vai existir no outro computador).
 * "Preparar tudo" baixa o que dá para baixar.
 */

interface SongNeed {
  item: ProgramItem;
  /** Caminho remoto (`/musics/pt/…`) e endereço para baixar. */
  remote: string;
  url: string;
  /** Qual arquivo da música falta: o cantado ou o playback. */
  mode: "sung" | "pb";
}

interface VideoNeed {
  item: ProgramItem;
  /** ID do YouTube; é a chave do arquivo no cache de vídeos. */
  videoId: string;
  /** URL original do programa. */
  url: string;
  /** Nome do vídeo para a tarefa de download. */
  title: string;
}

/** Textos da tarefa em segundo plano. */
function tm(key: string, params?: Record<string, unknown>): string {
  const t = i18nAtual()?.global?.t as ((..._args: unknown[]) => unknown) | undefined;
  const full = `modules.presentation_mode.${key}`;
  return t ? String(t(full, params)) : full;
}

const state = reactive({
  checking: false,
  preparing: false,
  checkedAt: 0,
  pending: [] as ProgramItem[],
  songs: [] as SongNeed[],
  videos: [] as VideoNeed[],
  cloud: [] as string[],
  /** Caminho na nuvem → título do item do programa que o usa. */
  cloudOwners: {} as Record<string, string>,
  missing: [] as string[],
  empty: [] as ProgramItem[],
  outside: [] as string[],
  /** Programa sem pasta da igreja configurada: tudo vale só neste computador. */
  noFolder: false,
});

/** Os arquivos de áudio que a versão escolhida usa; "escolher na hora" precisa dos dois. */
function songUrls(item: ProgramItem, music: Music): { mode: "sung" | "pb"; url: string }[] {
  const mode = item.liturgyItem?.subtipo ?? "";
  const sung = music.url_music ?? "";
  const pb = music.url_instrumental_music ?? "";
  if (mode === "lyric") return [];
  if (mode === "pb" || mode === "audio_pb") return [{ mode: "pb", url: pb }];
  if (mode === "sung" || mode === "audio") return [{ mode: "sung", url: sung }];
  return [
    { mode: "sung", url: sung },
    { mode: "pb", url: pb },
  ];
}

async function videosToDownload(program: Program): Promise<VideoNeed[]> {
  if (!downloadAvailable()) return [];

  const candidates = new Map<string, VideoNeed>();
  for (const item of program.sessions.flatMap((s) => s.items)) {
    if (item.liturgyItem?.tipo !== LiturgyItemTypeEnum.VIDEO_ONLINE) continue;
    const url = String(item.liturgyItem.url || item.liturgyItem.subitem || "");
    const videoId = videoIdFromUrl(url);
    if (!videoId || candidates.has(videoId)) continue;
    const subitem = String(item.liturgyItem.subitem || "")
      .replace(/^URL:\s*/i, "")
      .trim();
    // Na liturgia o `item` é o título do momento; o nome real do vídeo fica no
    // `subitem`. Nos itens da coletânea é o contrário.
    const title =
      (subitem && !isUrl(subitem) ? subitem : "") ||
      item.liturgyItem.item?.trim() ||
      item.title ||
      videoId;
    candidates.set(videoId, { item, videoId, url, title });
  }
  if (!candidates.size) return [];

  const downloads = useOnlineVideoDownloads();
  try {
    await downloads.refresh();
  } catch {
    /* segue com o estado em memória; o download confere o disco de novo */
  }
  return [...candidates.values()].filter(
    (need) => downloads.stateOf(need.videoId) !== "downloaded"
  );
}

async function songsToDownload(program: Program): Promise<SongNeed[]> {
  const checkLocal = Platform.storage?.checkLocal;
  if (!checkLocal) return [];
  const items = program.sessions
    .flatMap((s) => s.items)
    .filter(
      (i) =>
        i.liturgyItem?.tipo === LiturgyItemTypeEnum.MUSICA && Number(i.liturgyItem.id_music) > 0
    );
  const needs: SongNeed[] = [];
  for (const item of items) {
    const music = await $database
      .get<Music>(`music_${item.liturgyItem!.id_music}`)
      .catch(() => null);
    if (!music) continue;
    for (const { mode, url } of songUrls(item, music)) {
      const remote = resolveMediaReference(url)?.relativePath;
      if (remote) needs.push({ item, remote, url, mode });
    }
  }
  if (!needs.length) return [];
  const local = (await checkLocal(needs.map((n) => n.remote))) as Record<string, unknown>;
  return needs.filter((n) => !local[n.remote]);
}

/**
 * Existe aqui? Lê cada pasta-mãe uma vez. O nome é comparado em NFC: o macOS
 * devolve "Saúde" com o acento separado da letra (NFD), e o programa guarda
 * junto — sem normalizar, toda pasta com acento parecia não existir.
 */
export async function missingPaths(paths: string[]): Promise<string[]> {
  const parents = new Map<string, Set<string> | null>();
  const parentOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "");
  const nameOf = (p: string) => (p.split(/[\\/]/).pop() ?? p).normalize("NFC");
  for (const p of paths) {
    const dir = parentOf(p);
    if (!parents.has(dir)) {
      const res = await Platform.listDir(dir).catch(() => null);
      parents.set(dir, res?.ok ? new Set(res.entries.map((e) => e.name.normalize("NFC"))) : null);
    }
  }
  return paths.filter((p) => !parents.get(parentOf(p))?.has(nameOf(p)));
}

async function check(program: Program): Promise<void> {
  if (state.checking) return;
  state.checking = true;
  try {
    const folder = useChurchFolder();
    const root = folder.root.value;
    const files = programFilePaths(program);
    const folders = [
      ...new Set(
        program.sessions
          .flatMap((s) => s.items)
          .map((i) => i.folder)
          .filter((f): f is string => !!f)
      ),
    ];
    const local = [...files, ...folders].filter((p) => !isUrl(p) && !isPortable(p));

    const folderFiles = new Map<string, string[]>();
    for (const dir of folders) {
      const list = await readFolder(dir).catch(() => null);
      folderFiles.set(
        dir,
        (list ?? []).filter((e) => !e.isDir).map((e) => e.path)
      );
    }
    const cloud = useCloudFiles();
    const toCheck = [...files.filter((p) => !isUrl(p)), ...[...folderFiles.values()].flat()];
    await cloud.refresh(toCheck);

    state.pending = pendingItems(program);
    state.songs = await songsToDownload(program);
    state.videos = await videosToDownload(program);
    const owners = new Map<string, string>();
    for (const item of program.sessions.flatMap((s) => s.items)) {
      if (
        item.liturgyItem?.tipo === LiturgyItemTypeEnum.ARQUIVO &&
        item.liturgyItem.dir &&
        !isUrl(item.liturgyItem.dir)
      ) {
        owners.set(item.liturgyItem.dir, item.title);
      }
      for (const child of item.children ?? []) {
        if (child.path && !isUrl(child.path)) owners.set(child.path, item.title);
      }
      if (item.folder) {
        for (const path of folderFiles.get(item.folder) ?? []) owners.set(path, item.title);
      }
    }
    state.cloudOwners = Object.fromEntries(owners);
    state.cloud = toCheck.filter((p) => cloud.stateOf(p) === "cloud");
    state.missing = Platform.isDesktop ? await missingPaths(local) : [];
    state.empty = program.sessions
      .flatMap((s) => s.items)
      .filter(
        (i) => i.folder && !state.missing.includes(i.folder) && !folderFiles.get(i.folder)?.length
      );
    state.noFolder = !root;
    state.outside = root
      ? allPaths(program).filter((p) => !isUrl(p) && !isPortable(p) && !isInside(p, root))
      : [];
    state.checkedAt = Date.now();
  } catch (e) {
    Telemetry.captureException(e, { source: "presentation_readiness_check" });
  } finally {
    state.checking = false;
  }
}

let _prepareId = 0;

/**
 * Prepara o programa: nuvem, hinos e vídeos online. Tudo acompanha em
 * "Processos em segundo plano" — inclusive quando a janela é fechada — e o
 * cancelamento da tarefa para o laço.
 */
function _startPrepare(program: Program, label: string): boolean {
  if (state.preparing) return false;
  state.preparing = true;

  const songs = [...state.songs];
  const videos = [...state.videos];
  const cloudPaths = [...state.cloud];
  const total = cloudPaths.length + songs.length + videos.length;
  const taskId = `pm-readiness-${++_prepareId}`;
  const tasks = useBackgroundTasks();
  let done = 0;
  let cancelled = false;
  const stop = () => {
    cancelled = true;
  };

  tasks.registerTask(taskId, label, stop);
  const step = (text: string) => {
    if (cancelled) return;
    tasks.updateTask(taskId, {
      progress: total ? Math.round((done / total) * 100) : 0,
      detail: total ? `${text} · ${tm("readiness.step_progress", { done, total })}` : text,
    });
  };

  void (async () => {
    try {
      const cloud = useCloudFiles();
      if (cloudPaths.length) step(tm("readiness.step_cloud"));
      for (const path of cloudPaths) {
        if (cancelled) break;
        await cloud.download(path);
        done++;
        step(tm("readiness.step_cloud"));
      }
      if (!cancelled && songs.length) step(tm("readiness.step_songs"));
      for (const need of songs) {
        if (cancelled) break;
        try {
          const res = await fetchWithTimeout($path.file(need.url), {
            timeout: NET_TIMEOUT.MEDIA,
            source: "presentation_readiness",
          });
          await res.arrayBuffer();
        } catch (e) {
          Telemetry.captureException(e, { source: "presentation_readiness_song" });
        }
        done++;
        step(tm("readiness.step_songs"));
      }
      if (!cancelled && videos.length) step(tm("readiness.step_videos"));
      const videoDownloads = useOnlineVideoDownloads();
      for (const need of videos) {
        if (cancelled) break;
        try {
          await videoDownloads.download(need.videoId, need.title, {
            keep: true,
            quiet: true,
          });
        } catch (e) {
          Telemetry.captureException(e, { source: "presentation_readiness_video" });
        }
        done++;
        step(tm("readiness.step_videos"));
      }
      if (cancelled) {
        tasks.cancelTask(taskId);
        return;
      }
      tasks.completeTask(taskId);
      Telemetry.track("presentation_readiness_prepared", {
        songs: songs.length,
        cloud: cloudPaths.length,
        videos: videos.length,
      });
    } finally {
      state.preparing = false;
      await check(program);
    }
  })();

  return true;
}

/** `true` quando o trabalho começou (e segue em segundo plano). */
function prepare(program: Program, label: string): boolean {
  return _startPrepare(program, label);
}

const problems = computed(
  () =>
    state.pending.length +
    state.songs.length +
    state.videos.length +
    state.cloud.length +
    state.missing.length +
    state.empty.length +
    state.outside.length
);

export function useReadiness() {
  return { state, problems, check, prepare };
}
