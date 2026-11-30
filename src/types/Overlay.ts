import { ModuleEnum } from "@/enums/ModuleEnum";

export type OverlaySlotType = "text" | "image" | "module_mirror";

/**
 * Telas em que uma sobreposição pode aparecer: a projeção que a igreja vê, o
 * retorno (palco/operador) e a captura do OBS. Cada janela que desenha
 * sobreposições declara qual delas ela é, e cada slot diz em quais aparece.
 */
export type OverlaySurface = "projection" | "return" | "obs";

export type OverlayAnchor =
  | "top-left" | "top-center" | "top-right"
  | "center-left" | "center" | "center-right"
  | "bottom-left" | "bottom-center" | "bottom-right";

export type OverlayAnimation = "fade" | "slide-up" | "slide-down" | "slide-left" | "slide-right" | "zoom-in" | "zoom-out" | "bounce" | "flip" | "none";

export const OVERLAY_ANCHORS: OverlayAnchor[] = [
  "top-left", "top-center", "top-right",
  "center-left", "center", "center-right",
  "bottom-left", "bottom-center", "bottom-right",
];

export const OVERLAY_MODULE_SOURCES = [
  ModuleEnum.TIMER,
  ModuleEnum.COUNTER,
  ModuleEnum.CLOCK,
  ModuleEnum.STOPWATCH,
  ModuleEnum.TIMER_WORSHIP
];

export const OVERLAY_ANIMATIONS: OverlayAnimation[] = [
  "fade", "slide-up", "slide-down", "slide-left", "slide-right",
  "zoom-in", "zoom-out", "bounce", "flip", "none",
];

export interface OverlayPosition {
  anchor: OverlayAnchor;
  offset_x: number;
  offset_y: number;
}

export interface OverlayImageRecord {
  id: string;
  name: string;
  path: string;
  data?: ArrayBuffer;
  mime: string;
  size: number;
  addedAt: number;
}

export interface OverlayStyle {
  font: string;
  font_size: number;
  color: string;
  background: string;
  background_opacity: number;
  opacity: number;
  padding: string;
  border_radius: string;
  border: string;
  text_shadow: boolean;
  box_shadow: boolean;
  text_align: "left" | "center" | "right";
  animation: OverlayAnimation;
  animation_exit: OverlayAnimation;
  animation_duration: number;
  width: string;
  height: string;
  max_width: string;
  max_height: string;
  object_fit: "contain" | "cover" | "fill" | "none" | "scale-down";
  image_scale: number;
}

export interface OverlaySlot {
  id: string;
  name: string;
  enabled: boolean;
  type: OverlaySlotType;
  content: string;
  file_id: string;
  source_module: string | null;
  position: OverlayPosition;
  style: OverlayStyle;
  show_on_projection: boolean;
  show_on_return: boolean;
  show_on_obs: boolean;
  order: number;
  /** Versão do formato do slot; ver `OVERLAY_SLOT_VERSION`. */
  version: number;
}

/**
 * Versão atual do formato do slot.
 *
 * 1 (sem o campo): as caixas de retorno e OBS eram gravadas, mas nenhuma tela as
 * lia — todo slot ligado aparecia na projeção, no retorno e no OBS.
 * 2: cada tela obedece à sua caixa, e existe `show_on_projection`.
 */
export const OVERLAY_SLOT_VERSION = 2;

export const OVERLAY_STYLE_DEFAULTS: OverlayStyle = {
  font: "DINCondensedBold",
  font_size: 5,
  color: "#FFFFFF",
  background: "transparent",
  background_opacity: 100,
  opacity: 100,
  padding: "8px 16px",
  border_radius: "4px",
  border: "",
  text_shadow: true,
  box_shadow: false,
  text_align: "center",
  animation: "fade",
  animation_exit: "fade",
  animation_duration: 300,
  width: "auto",
  height: "auto",
  max_width: "40vw",
  max_height: "30vh",
  object_fit: "contain",
  image_scale: 100,
};

export function createOverlaySlot(overrides: Partial<OverlaySlot> = {}): OverlaySlot {
  const slot: OverlaySlot = {
    id: crypto.randomUUID(),
    name: "Nova sobreposição",
    enabled: true,
    type: "text",
    content: "Texto",
    file_id: "",
    source_module: null,
    position: { anchor: "bottom-center", offset_x: 0, offset_y: 0 },
    style: { ...OVERLAY_STYLE_DEFAULTS },
    show_on_projection: true,
    show_on_return: true,
    show_on_obs: false,
    order: 0,
    version: OVERLAY_SLOT_VERSION,
    ...overrides,
  };
  // `id: undefined` nos overrides (é como o duplicar pede um id novo) apagaria o
  // id gerado acima, e o slot chegaria ao IndexedDB sem chave.
  if (!slot.id) slot.id = crypto.randomUUID();
  return slot;
}

/**
 * Completa um slot lido do disco e o traz para o formato atual.
 *
 * Slot da versão 1 continua aparecendo onde sempre apareceu: na projeção e no
 * OBS, além do retorno que já estava gravado. A caixa do OBS nascia desmarcada
 * e não valia nada; passar a obedecê-la tiraria do OBS o que estava lá. Depois
 * da migração o slot é versão 2, então uma caixa desmarcada pelo operador fica
 * desmarcada — mesmo que o slot só seja gravado de novo muito depois.
 */
export function normalizeOverlaySlot(raw: OverlaySlot): OverlaySlot {
  const style = { ...OVERLAY_STYLE_DEFAULTS, ...(raw.style || {}) };
  const version = Number(raw.version) || 1;
  if (version < OVERLAY_SLOT_VERSION) {
    return {
      ...raw,
      style,
      show_on_projection: true,
      show_on_return: raw.show_on_return !== false,
      show_on_obs: true,
      version: OVERLAY_SLOT_VERSION,
    };
  }
  return {
    ...raw,
    style,
    show_on_projection: raw.show_on_projection !== false,
    show_on_return: raw.show_on_return !== false,
    show_on_obs: raw.show_on_obs === true,
  };
}

/**
 * O slot aparece nesta tela? Um campo ausente vale o padrão de
 * `normalizeOverlaySlot`, para um slot que chegue por outro caminho sem passar
 * pela leitura do disco não sumir nem vazar para onde não devia.
 */
export function isOverlayVisibleOn(slot: OverlaySlot, surface: OverlaySurface): boolean {
  if (surface === "projection") return slot.show_on_projection !== false;
  if (surface === "return") return slot.show_on_return !== false;
  return slot.show_on_obs === true;
}

export const OVERLAY_ANCHOR_CSS: Record<OverlayAnchor, Record<string, string>> = {
  "top-left":      { top: "0", left: "0" },
  "top-center":    { top: "0", left: "50%", transform: "translateX(-50%)" },
  "top-right":     { top: "0", right: "0" },
  "center-left":   { top: "50%", left: "0", transform: "translateY(-50%)" },
  center:          { top: "50%", left: "50%", transform: "translate(-50%,-50%)" },
  "center-right":  { top: "50%", right: "0", transform: "translateY(-50%)" },
  "bottom-left":   { bottom: "0", left: "0" },
  "bottom-center": { bottom: "0", left: "50%", transform: "translateX(-50%)" },
  "bottom-right":  { bottom: "0", right: "0" },
};

export function buildAnchorStyle(position: OverlayPosition): Record<string, string> {
  const base = { ...(OVERLAY_ANCHOR_CSS[position.anchor] || OVERLAY_ANCHOR_CSS["bottom-center"]) };
  const ox = position.offset_x || 0;
  const oy = position.offset_y || 0;
  if (ox || oy) {
    const parts: string[] = [];
    if (ox) parts.push(`translateX(${ox}px)`);
    if (oy) parts.push(`translateY(${oy}px)`);
    const offsetTransform = parts.join(" ");
    base.transform = base.transform ? `${base.transform} ${offsetTransform}` : offsetTransform;
  }
  return base;
}
