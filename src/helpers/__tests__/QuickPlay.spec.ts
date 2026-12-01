import { beforeEach, describe, expect, it, vi } from "vitest";

const open = vi.fn();
const openAudio = vi.fn();
const prefs: Record<string, unknown> = {};
const openCustomMusic = vi.fn(async () => true);
const warning = vi.fn();
vi.mock("@/composables/useMedia", () => ({
  default: {
    open: (...a: unknown[]) => open(...a),
    openAudio: (...a: unknown[]) => openAudio(...a),
  },
}));
vi.mock("@/helpers/UserData", () => ({
  default: { get: (key: string, fallback: unknown) => prefs[key] ?? fallback },
}));
vi.mock("@/helpers/CustomMusicCatalog", () => ({
  openCustomMusic: (...a: unknown[]) => openCustomMusic(...(a as [])),
}));
vi.mock("@/helpers/Snackbar", () => ({ default: { warning: (...a: unknown[]) => warning(...a) } }));
vi.mock("@/i18n", () => ({ i18nAtual: () => null }));

const { quickPlay, isQuickPlayEnter, quickPlayFromRow } = await import("../QuickPlay");
const { KEYS } = await import("@/constants/UserDataKeys");

beforeEach(() => {
  open.mockClear();
  openAudio.mockClear();
  for (const key of Object.keys(prefs)) delete prefs[key];
  openCustomMusic.mockClear();
  warning.mockClear();
});

describe("quickPlay — Enter da busca", () => {
  it("Enter toca cantado (slides com a voz)", () => {
    expect(quickPlay({ id_music: 12, has_instrumental_music: true })).toBe(true);
    expect(open).toHaveBeenCalledWith({ id_music: 12, mode: "audio" });
  });

  it("Shift+Enter toca o playback", () => {
    expect(quickPlay({ id_music: "12", has_instrumental_music: true }, true)).toBe(true);
    expect(open).toHaveBeenCalledWith({ id_music: 12, mode: "instrumental" });
  });

  it("sem playback, avisa e não toca a voz no lugar", () => {
    expect(quickPlay({ id_music: 12, has_instrumental_music: false, name: "Hino" }, true)).toBe(
      false
    );
    expect(open).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledTimes(1);
  });

  it("música personalizada toca pelo UUID", () => {
    expect(
      quickPlay({ custom_song_id: "abc", id_music: -3, has_instrumental_music: true }, true)
    ).toBe(true);
    expect(openCustomMusic).toHaveBeenCalledWith("abc", "instrumental");
  });

  it("Enter na personalizada deixa o documento escolher, como o botão da linha", () => {
    // Só playback: o cantado da linha fica desabilitado e quem toca é o playback.
    expect(quickPlay({ custom_song_id: "abc", id_music: -3, has_instrumental_music: true })).toBe(
      true
    );
    expect(openCustomMusic).toHaveBeenCalledWith("abc", undefined);
  });

  it("Shift+Enter na personalizada sem playback avisa e não toca", () => {
    expect(quickPlay({ custom_song_id: "abc", id_music: -3, name: "Minha" }, true)).toBe(false);
    expect(openCustomMusic).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledTimes(1);
  });

  it("sem resultado, não faz nada", () => {
    expect(quickPlay(undefined)).toBe(false);
    expect(quickPlay({ id_music: null })).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it("Enter com Ctrl/Alt ou compondo acento não toca", () => {
    const ev = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { key: "Enter", ...init });
    expect(isQuickPlayEnter(ev({}))).toBe(true);
    expect(isQuickPlayEnter(ev({ shiftKey: true }))).toBe(true);
    expect(isQuickPlayEnter(ev({ ctrlKey: true }))).toBe(false);
    expect(isQuickPlayEnter(ev({ altKey: true }))).toBe(false);
    expect(isQuickPlayEnter(new KeyboardEvent("keydown", { key: "a" }))).toBe(false);
    expect(isQuickPlayEnter(ev({ isComposing: true }))).toBe(false);
    // Tecla segurada repetiria o pedido de tocar.
    expect(isQuickPlayEnter(ev({ repeat: true }))).toBe(false);
  });
});

describe("quickPlayFromRow — duplo clique na linha", () => {
  function dblclick(target: Element, shiftKey = false): MouseEvent {
    const ev = new MouseEvent("dblclick", { bubbles: true, shiftKey });
    Object.defineProperty(ev, "target", { value: target });
    return ev;
  }

  it("duplo clique no nome toca o cantado; com Shift, o playback", () => {
    const td = document.createElement("td");
    expect(quickPlayFromRow(dblclick(td), { id_music: 7, has_instrumental_music: true })).toBe(
      true
    );
    expect(open).toHaveBeenLastCalledWith({ id_music: 7, mode: "audio" });
    expect(
      quickPlayFromRow(dblclick(td, true), { id_music: 7, has_instrumental_music: true })
    ).toBe(true);
    expect(open).toHaveBeenLastCalledWith({ id_music: 7, mode: "instrumental" });
  });

  it("duplo clique num botão da linha (ou no ícone dentro dele) não toca de novo", () => {
    const btn = document.createElement("button");
    const icon = document.createElement("svg");
    btn.appendChild(icon);
    expect(quickPlayFromRow(dblclick(icon), { id_music: 7 })).toBe(false);
    const menu = document.createElement("div");
    menu.setAttribute("role", "menuitem");
    expect(quickPlayFromRow(dblclick(menu), { id_music: 7 })).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it("limpa a seleção de texto que o duplo clique deixa", () => {
    const td = document.createElement("td");
    td.textContent = "Aleluia";
    document.body.appendChild(td);
    window.getSelection()?.selectAllChildren(td);
    quickPlayFromRow(dblclick(td), { id_music: 7 });
    expect(window.getSelection()?.toString()).toBe("");
    td.remove();
  });
});

describe("duplo clique — o que tocar (Opções → Slides)", () => {
  const row = (shiftKey = false) =>
    ({ target: document.createElement("td"), shiftKey }) as unknown as MouseEvent;
  const setAction = (value: string) => {
    prefs[KEYS.OPTIONS.SLIDE.DOUBLE_CLICK_ACTION] = value;
  };

  it("padrão: cantada", () => {
    expect(quickPlayFromRow(row(), { id_music: 7, has_instrumental_music: true })).toBe(true);
    expect(open).toHaveBeenCalledWith({ id_music: 7, mode: "audio" });
  });

  it("playback quando a música tem", () => {
    setAction("playback");
    quickPlayFromRow(row(), { id_music: 7, has_instrumental_music: true });
    expect(open).toHaveBeenCalledWith({ id_music: 7, mode: "instrumental" });
  });

  it("playback sem playback na música: cai na cantada, sem aviso", () => {
    setAction("playback");
    expect(quickPlayFromRow(row(), { id_music: 7, has_instrumental_music: false })).toBe(true);
    expect(open).toHaveBeenCalledWith({ id_music: 7, mode: "audio" });
    expect(warning).not.toHaveBeenCalled();
  });

  it("só a letra abre os slides sem áudio", () => {
    setAction("lyrics");
    quickPlayFromRow(row(), { id_music: 7 });
    expect(open).toHaveBeenCalledWith(7);
  });

  it("só o áudio toca sem slides", () => {
    setAction("audio");
    quickPlayFromRow(row(), { id_music: 7 });
    expect(openAudio).toHaveBeenCalledWith(7);
    expect(open).not.toHaveBeenCalled();
  });

  it("Shift + duplo clique: padrão playback, independente do duplo clique", () => {
    setAction("lyrics");
    quickPlayFromRow(row(true), { id_music: 7, has_instrumental_music: true });
    expect(open).toHaveBeenCalledWith({ id_music: 7, mode: "instrumental" });
  });

  it("Shift + duplo clique tem a sua própria escolha", () => {
    prefs[KEYS.OPTIONS.SLIDE.SHIFT_DOUBLE_CLICK_ACTION] = "audio";
    quickPlayFromRow(row(true), { id_music: 7, has_instrumental_music: true });
    expect(openAudio).toHaveBeenCalledWith(7);
    expect(open).not.toHaveBeenCalled();
  });

  it("Shift + duplo clique em playback sem playback na música cai na cantada", () => {
    quickPlayFromRow(row(true), { id_music: 7, has_instrumental_music: false });
    expect(open).toHaveBeenCalledWith({ id_music: 7, mode: "audio" });
    expect(warning).not.toHaveBeenCalled();
  });

  it("valor salvo desconhecido volta para a cantada", () => {
    setAction("xyz");
    quickPlayFromRow(row(), { id_music: 7 });
    expect(open).toHaveBeenCalledWith({ id_music: 7, mode: "audio" });
  });
});
