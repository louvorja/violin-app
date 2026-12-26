import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {};
const prefs = {};
vi.mock("@/helpers/AppData", () => ({
  default: {
    get: (key, fallback) => {
      const value = key.split(".").reduce((node, part) => node?.[part], state);
      return value === undefined ? fallback : value;
    },
    set: (key, value) => {
      const parts = key.split(".");
      const last = parts.pop();
      const node = parts.reduce((acc, part) => (acc[part] ??= {}), state);
      node[last] = value;
    },
    exists: (key) => key.split(".").reduce((node, part) => node?.[part], state) !== undefined,
  },
}));
vi.mock("@/helpers/UserData", () => ({
  default: {
    get: (key, fallback) =>
      key in prefs ? (Array.isArray(prefs[key]) ? [...prefs[key]] : prefs[key]) : fallback,
    set: (key, value) => {
      prefs[key] = [...value];
    },
  },
}));
vi.mock("@/helpers/Dev", () => ({ default: { write: () => {} } }));
vi.mock("@/helpers/Telemetry", () => ({
  default: { track: () => {}, markStart: () => {}, markCancel: () => {} },
}));

const { KEYS } = await import("@/constants/UserDataKeys");
const Modules = (await import("../Modules.js")).default;
const { setModuleCloseGuard } = await import("../Modules.js");

const tabIds = () => Modules.tabs().map((m) => m.id);

beforeEach(() => {
  // Ordem de registro alfabética, como a do import.meta.glob dos manifestos.
  state.modules = {
    album: { id: "album", show: true, popup: true },
    bible: { id: "bible", show: true },
    collections: { id: "collections", show: false },
    hymnal: { id: "hymnal", show: true },
    musics: { id: "musics", show: true },
  };
  // Ordem da barra, já reordenada pelo operador.
  prefs[KEYS.MODULES.OPEN_ORDER] = ["hymnal", "musics", "bible"];
  state.active_module = "musics";
});

describe("abas na ordem da barra", () => {
  it("seguem a ordem arrastada, não a de registro, e deixam de fora os diálogos", () => {
    expect(tabIds()).toEqual(["hymnal", "musics", "bible"]);
  });
});

describe("⌘W / Ctrl+W fecha abas como no Chrome", () => {
  it("fecha a aba à vista, e não a última registrada", () => {
    expect(Modules.closeActiveTab()).toBe(true);
    expect(state.modules.musics.show).toBe(false);
    expect(state.modules.bible.show).toBe(true);
    expect(state.modules.hymnal.show).toBe(true);
  });

  it("passa para a aba da direita; fechando a última, para a da esquerda", () => {
    Modules.closeActiveTab();
    expect(state.active_module).toBe("bible");
    Modules.closeActiveTab();
    expect(state.active_module).toBe("hymnal");
  });

  it("vai fechando até não sobrar aba; aí devolve false para fechar a janela", () => {
    expect(Modules.closeActiveTab()).toBe(true);
    expect(Modules.closeActiveTab()).toBe(true);
    expect(Modules.closeActiveTab()).toBe(true);
    expect(tabIds()).toEqual([]);
    // O álbum é diálogo (popup), não aba: não conta.
    expect(Modules.closeActiveTab()).toBe(false);
    expect(state.modules.album.show).toBe(true);
  });

  it.each([
    ["música aberta no player", () => (state.modules.media = { id: "media", is_playing: true })],
    ["player visível", () => (state.modules.media = { id: "media", show: true })],
    ["som de fundo tocando", () => (prefs["modules.background_sound.is_playing"] = true)],
  ])("sem aba e com %s, não pede para fechar a janela", (_caso, noAr) => {
    state.modules = { media: { id: "media", show: false } };
    state.active_module = null;
    noAr();
    expect(Modules.closeActiveTab()).toBe(true);
    delete prefs["modules.background_sound.is_playing"];
  });

  it("na tela inicial, com abas na barra e nenhuma à vista, não fecha nenhuma", () => {
    state.active_module = null;
    expect(Modules.closeActiveTab()).toBe(true);
    expect(tabIds()).toEqual(["hymnal", "musics", "bible"]);
  });
});

describe("guarda de fechamento (apresentação no ar)", () => {
  it("pede confirmação e não fecha quando o operador cancela", async () => {
    const guard = vi.fn(async () => false);
    const off = setModuleCloseGuard("musics", guard);
    try {
      expect(await Modules.requestClose("musics")).toBe(false);
      expect(guard).toHaveBeenCalledOnce();
      expect(state.modules.musics.show).toBe(true);
    } finally {
      off();
    }
  });

  it("fecha quando o operador confirma", async () => {
    const off = setModuleCloseGuard("musics", async () => true);
    try {
      expect(await Modules.requestClose("musics")).toBe(true);
      expect(state.modules.musics.show).toBe(false);
    } finally {
      off();
    }
  });

  it("o Ctrl+W respeita a guarda da aba ativa", async () => {
    const off = setModuleCloseGuard("musics", async () => false);
    try {
      expect(await Modules.requestCloseActiveTab()).toBe(true);
      expect(state.modules.musics.show).toBe(true);
    } finally {
      off();
    }
    expect(await Modules.requestCloseActiveTab()).toBe(true);
    expect(state.modules.musics.show).toBe(false);
  });

  it("depois de cancelada, a guarda antiga não vale mais", async () => {
    const off = setModuleCloseGuard("musics", async () => false);
    off();
    expect(await Modules.requestClose("musics")).toBe(true);
  });
});

describe("fechamento em lote respeita as guardas", () => {
  it("fecha as abas pedidas", async () => {
    expect(await Modules.requestCloseMany(["hymnal", "bible"])).toBe(true);
    expect(state.modules.hymnal.show).toBe(false);
    expect(state.modules.bible.show).toBe(false);
    expect(state.modules.musics.show).toBe(true);
  });

  it("não fecha nenhuma quando uma guarda cancela", async () => {
    const off = setModuleCloseGuard("bible", async () => false);
    try {
      expect(await Modules.requestCloseMany(["hymnal", "bible"])).toBe(false);
      expect(state.modules.hymnal.show).toBe(true);
      expect(state.modules.bible.show).toBe(true);
    } finally {
      off();
    }
  });

  it("consulta todas as guardas antes de fechar qualquer aba", async () => {
    const offHymnal = setModuleCloseGuard("hymnal", async () => true);
    const offBible = setModuleCloseGuard("bible", async () => false);
    try {
      expect(await Modules.requestCloseMany(["hymnal", "bible"])).toBe(false);
      expect(state.modules.hymnal.show).toBe(true);
      expect(state.modules.bible.show).toBe(true);
    } finally {
      offHymnal();
      offBible();
    }
  });
});

describe("Ctrl+Tab percorre a barra", () => {
  it("avança e volta na ordem da barra, dando a volta nas pontas", () => {
    Modules.cycleTab(1);
    expect(state.active_module).toBe("bible");
    Modules.cycleTab(1);
    expect(state.active_module).toBe("hymnal");
    Modules.cycleTab(-1);
    expect(state.active_module).toBe("bible");
  });

  it("acompanha a barra depois de reordenada", () => {
    prefs[KEYS.MODULES.OPEN_ORDER] = ["musics", "bible", "hymnal"];
    Modules.cycleTab(1);
    expect(state.active_module).toBe("bible");
  });
});
