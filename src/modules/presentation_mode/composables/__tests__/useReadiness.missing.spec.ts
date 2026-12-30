import type { LiturgyItem } from "@/types/Liturgy";
import type { Program } from "@/types/Presentation";
import { describe, expect, it, vi } from "vitest";


import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { newItem } from "@/modules/liturgy/item";

/**
 * O modal "Pronto para o culto" mostra o item e, junto, o arquivo de fato que
 * falta baixar: as versões da música (cantado/playback) e, na nuvem, o título
 * do item que usa o arquivo.
 */

const music = (id: number, url: string, instrumental = "") => ({
  id_music: id,
  name: `Música ${id}`,
  url_music: url,
  url_instrumental_music: instrumental,
});

vi.mock("@/helpers/Database", () => ({
  default: {
    get: async (key: string) =>
      key === "music_70" ? music(70, "/musics/pt/sung.mp3", "/musics/pt/pb.mp3") : null,
  },
}));
vi.mock("@/helpers/Platform", () => ({
  default: {
    isDesktop: true,
    listDir: vi.fn(async () => ({ ok: true, entries: [] })),
    storage: { checkLocal: vi.fn(async () => ({})) },
  },
}));
vi.mock("@/helpers/MediaUrl", () => ({
  resolveMediaReference: (url: string) => (url ? { relativePath: url, url } : null),
}));
vi.mock("@/helpers/Telemetry", () => ({
  default: { track: vi.fn(), captureException: vi.fn() },
}));
vi.mock("@/composables/useBackgroundTasks", () => ({
  useBackgroundTasks: () => ({
    registerTask: vi.fn(),
    updateTask: vi.fn(),
    completeTask: vi.fn(),
    cancelTask: vi.fn(),
  }),
}));
vi.mock("../useCloudFiles", () => ({
  useCloudFiles: () => ({ refresh: vi.fn(async () => {}), stateOf: () => "cloud" }),
}));
vi.mock("../useChurchFolder", () => ({ useChurchFolder: () => ({ root: { value: null } }) }));
vi.mock("../useFileLibrary", () => ({
  readFolder: vi.fn(async (dir: string) =>
    dir === "/igreja/Fotos" ? [{ path: "/igreja/Fotos/a.jpg", isDir: false, ext: "jpg" }] : []
  ),
}));

const { useReadiness } = await import("../useReadiness");

const liturgy = (patch: Partial<LiturgyItem>): LiturgyItem =>
  ({
    id: "l",
    tipo: LiturgyItemTypeEnum.ARQUIVO,
    subtipo: "",
    musica: 0,
    item: "",
    subitem: "",
    cor: "",
    duration: 0,
    dir: "",
    dir_info: "",
    url: "",
    escolha: false,
    has_instrumental_music: false,
    ...patch,
  }) as LiturgyItem;

const item = (patch: Partial<LiturgyItem>): LiturgyItem =>
  newItem(LiturgyItemTypeEnum.ARQUIVO, { id: "i", item: "", duration: 5, ...patch });

const program: Program = {
  id: "22222222-2222-4222-8222-222222222222",
  kind: "program",
  name: "Programa 2026-01-01",
  color: "#00004F",
  binding: null,
  date: "2026-01-01",
  plannedStart: "09:00",
  createdAt: "",
  updatedAt: "",
  entries: [
    {
      kind: "block",
      id: "s",
      label: "Culto",
      items: [
        newItem(LiturgyItemTypeEnum.MUSICA, {
          id: "m1",
          item: "Hino inicial",
          duration: 5,
          id_music: 70,
          musica: 70,
          subtipo: "",
        }),
        newItem(LiturgyItemTypeEnum.ARQUIVO, {
          id: "f1",
          item: "Abertura",
          duration: 5,
          dir: "/igreja/video.mp4",
        }),
        newItem(LiturgyItemTypeEnum.ARQUIVO, {
          id: "p1",
          item: "Fotos do culto",
          duration: 5,
          subtipo: "dir",
          dir: "/igreja/Fotos",
        }),
      ],
    },
  ],
};

describe("useReadiness — o que falta, de fato", () => {
  it("a música lista as versões e o arquivo que serão baixados", async () => {
    const readiness = useReadiness();
    await readiness.check(program);

    expect(readiness.state.songs.map((s) => [s.mode, s.remote])).toEqual([
      ["sung", "/musics/pt/sung.mp3"],
      ["pb", "/musics/pt/pb.mp3"],
    ]);
  });

  it("na nuvem, guarda o título do item que usa cada arquivo", async () => {
    const readiness = useReadiness();
    await readiness.check(program);

    expect(readiness.state.cloud).toEqual(["/igreja/video.mp4", "/igreja/Fotos/a.jpg"]);
    expect(readiness.state.cloudOwners).toEqual({
      "/igreja/video.mp4": "Abertura",
      "/igreja/Fotos/a.jpg": "Fotos do culto",
    });
  });
});
