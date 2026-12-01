import $snackbar from "@/helpers/Snackbar";
import { executeMusic } from "@/helpers/MusicExecution";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import { i18nAtual } from "@/i18n";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";

/**
 * Tocar a música achada na busca pelo teclado — o "digita o número e dá Enter"
 * do LouvorJA clássico. Enter faz o mesmo que o primeiro botão da linha (o
 * cantado; na personalizada que só tem playback, o playback); Shift+Enter, o
 * playback. Sem playback, avisa e não toca: no culto, a voz entrando no lugar
 * do playback que o operador pediu seria pior que nada.
 *
 * @category deve-virar-composable (usa Media e o snackbar do renderer)
 */

export interface QuickPlayItem {
  id_music?: number | string | null;
  custom_song_id?: string | null;
  has_instrumental_music?: boolean | number | null;
  name?: string;
}

function t(key: string, params?: Record<string, unknown>): string {
  const translate = i18nAtual()?.global?.t as
    | ((k: string, p?: Record<string, unknown>) => unknown)
    | undefined;
  const full = `components.quick_play.${key}`;
  return translate ? String(translate(full, params ?? {})) : full;
}

/** Devolve `true` se mandou tocar. */
export function quickPlay(item: QuickPlayItem | null | undefined, playback = false): boolean {
  if (!item) return false;
  const id = Number(item.id_music);
  if (!item.custom_song_id && !(Number.isFinite(id) && id > 0)) return false;
  if (playback && !item.has_instrumental_music) {
    $snackbar.warning(t("no_playback", { name: item.name ?? "" }));
    return false;
  }
  void executeMusic(
    { id_music: id, custom_song_id: item.custom_song_id },
    playback ? MusicActionEnum.INSTRUMENTAL : undefined
  );
  return true;
}

/**
 * Enter de um campo de busca: Shift pede o playback. Ignora a composição de
 * acentos (IME) e a tecla segurada, que repetiria o pedido.
 */
export function isQuickPlayEnter(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    !event.isComposing &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  );
}

/**
 * Duplo clique numa linha de música: o mesmo que o Enter da busca (cantado;
 * Shift+duplo clique, o playback). Ignora o duplo clique que nasce em botões,
 * links e campos da própria linha — ali o clique já tem dono (menu de versões,
 * adicionar à lista...) e tocar junto seria uma ação a mais não pedida.
 * Devolve `true` se mandou tocar.
 */
export function quickPlayFromRow(
  event: MouseEvent,
  item: QuickPlayItem | null | undefined
): boolean {
  const target = event.target as Element | null;
  if (target?.closest?.("button, a, input, select, textarea, [role='button'], [role='menuitem']")) {
    return false;
  }
  // O duplo clique seleciona a palavra sob o cursor; numa linha de tabela isso
  // só deixa o título "pintado" depois de tocar.
  window.getSelection?.()?.removeAllRanges();
  // Shift + duplo clique tem a sua própria escolha (padrão: playback, como no
  // Shift+Enter).
  return playAs(item, event.shiftKey ? shiftDoubleClickAction() : doubleClickAction());
}

/** O que o duplo clique toca, escolhido em Opções → Slides. */
export type DoubleClickAction = "sung" | "playback" | "lyrics" | "audio";

const DOUBLE_CLICK_ACTIONS: DoubleClickAction[] = ["sung", "playback", "lyrics", "audio"];

function savedAction(key: string, fallback: DoubleClickAction): DoubleClickAction {
  const saved = $userdata.get<string>(key, fallback);
  return DOUBLE_CLICK_ACTIONS.includes(saved as DoubleClickAction)
    ? (saved as DoubleClickAction)
    : fallback;
}

export function doubleClickAction(): DoubleClickAction {
  return savedAction(KEYS.OPTIONS.SLIDE.DOUBLE_CLICK_ACTION, "sung");
}

/** O que o Shift + duplo clique toca; o padrão segue sendo o playback. */
export function shiftDoubleClickAction(): DoubleClickAction {
  return savedAction(KEYS.OPTIONS.SLIDE.SHIFT_DOUBLE_CLICK_ACTION, "playback");
}

/**
 * Toca a música do jeito escolhido. Sem playback na música, o "Playback" cai
 * na cantada em silêncio: o duplo clique é um atalho, e tocar algo é melhor
 * que não tocar nada.
 */
function playAs(item: QuickPlayItem | null | undefined, action: DoubleClickAction): boolean {
  if (!item) return false;
  const id = Number(item.id_music);
  if (!item.custom_song_id && !(Number.isFinite(id) && id > 0)) return false;
  const mode =
    action === "playback" && item.has_instrumental_music
      ? MusicActionEnum.INSTRUMENTAL
      : action === "lyrics"
        ? MusicActionEnum.NO_AUDIO
        : action === "audio"
          ? MusicActionEnum.AUDIO_ONLY
          : undefined;
  void executeMusic({ id_music: id, custom_song_id: item.custom_song_id }, mode);
  return true;
}
