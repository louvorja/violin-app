import {
  OVERLAY_ANCHORS,
  OVERLAY_ANIMATIONS,
  OVERLAY_SLOT_VERSION,
  OVERLAY_STYLE_DEFAULTS,
  normalizeOverlaySlot,
  type OverlayAnchor,
  type OverlayAnimation,
  type OverlaySlot,
  type OverlayStyle,
} from "@/types/Overlay";

export interface OverlayVisibilityState {
  enabled: boolean;
  overlay_epoch: number;
  slots?: OverlaySlot[];
}

export interface OverlayBroadcastSnapshot {
  enabled: boolean;
  overlay_epoch: number;
  slots: OverlaySlot[];
}

const MAX_BROADCAST_SLOTS = 200;
const ANCHOR_SET = new Set<string>(OVERLAY_ANCHORS);
const ANIMATION_SET = new Set<string>(OVERLAY_ANIMATIONS);
const TEXT_ALIGN_SET = new Set<string>(["left", "center", "right"]);
const OBJECT_FIT_SET = new Set<string>(["contain", "cover", "fill", "none", "scale-down"]);

let lastEpoch = 0;

export function nextOverlayEpoch(): number {
  lastEpoch = Math.max(Date.now(), lastEpoch + 1);
  return lastEpoch;
}

function asString(value: unknown, fallback: string, maxLength: number): string {
  return typeof value === "string" ? value.slice(0, maxLength) : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function sanitizeOverlayStyle(raw: unknown): OverlayStyle {
  const s = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const d = OVERLAY_STYLE_DEFAULTS;
  const animation = asString(s.animation, d.animation, 32);
  const animationExit = asString(s.animation_exit, d.animation_exit, 32);
  const textAlign = asString(s.text_align, d.text_align, 16);
  const objectFit = asString(s.object_fit, d.object_fit, 16);
  return {
    font: asString(s.font, d.font, 256),
    font_size: asNumber(s.font_size, d.font_size),
    color: asString(s.color, d.color, 64),
    background: asString(s.background, d.background, 64),
    background_opacity: asNumber(s.background_opacity, d.background_opacity),
    opacity: asNumber(s.opacity, d.opacity),
    padding: asString(s.padding, d.padding, 64),
    border_radius: asString(s.border_radius, d.border_radius, 64),
    border: asString(s.border, d.border, 128),
    text_shadow: asBoolean(s.text_shadow, d.text_shadow),
    box_shadow: asBoolean(s.box_shadow, d.box_shadow),
    text_align: (TEXT_ALIGN_SET.has(textAlign) ? textAlign : d.text_align) as OverlayStyle["text_align"],
    animation: (ANIMATION_SET.has(animation) ? animation : d.animation) as OverlayAnimation,
    animation_exit: (ANIMATION_SET.has(animationExit) ? animationExit : d.animation_exit) as OverlayAnimation,
    animation_duration: asNumber(s.animation_duration, d.animation_duration),
    width: asString(s.width, d.width, 64),
    height: asString(s.height, d.height, 64),
    max_width: asString(s.max_width, d.max_width, 64),
    max_height: asString(s.max_height, d.max_height, 64),
    object_fit: (OBJECT_FIT_SET.has(objectFit) ? objectFit : d.object_fit) as OverlayStyle["object_fit"],
    image_scale: asNumber(s.image_scale, d.image_scale),
  };
}

/**
 * Converte um slot lido do IndexedDB ou vindo da rede em um objeto plano,
 * normalizado e limitado, seguro para atravessar IPC e SSE.
 */
export function sanitizeOverlaySlot(raw: unknown): OverlaySlot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const id = typeof input.id === "string" ? input.id.trim().slice(0, 256) : "";
  if (!id) return null;

  const normalized = normalizeOverlaySlot(input as unknown as OverlaySlot);
  const pos = normalized.position && typeof normalized.position === "object"
    ? (normalized.position as unknown as Record<string, unknown>)
    : {};
  const rawAnchor = typeof pos.anchor === "string" ? pos.anchor : "";
  const anchor = (ANCHOR_SET.has(rawAnchor) ? rawAnchor : "bottom-center") as OverlayAnchor;

  const type =
    normalized.type === "image" || normalized.type === "module_mirror" ? normalized.type : "text";

  return {
    id,
    name: asString(normalized.name, "", 500),
    enabled: normalized.enabled !== false,
    type,
    content: asString(normalized.content, "", 32_768),
    file_id: asString(normalized.file_id, "", 256),
    source_module:
      typeof normalized.source_module === "string"
        ? normalized.source_module.slice(0, 64)
        : null,
    position: {
      anchor,
      offset_x: asNumber(pos.offset_x, 0),
      offset_y: asNumber(pos.offset_y, 0),
    },
    style: sanitizeOverlayStyle(normalized.style),
    show_on_projection: normalized.show_on_projection !== false,
    show_on_return: normalized.show_on_return !== false,
    show_on_obs: normalized.show_on_obs === true,
    order: asNumber(normalized.order, 0),
    version: OVERLAY_SLOT_VERSION,
  };
}

export function serializeOverlayState(
  enabled: boolean,
  overlay_epoch: number,
  slots: readonly OverlaySlot[]
): OverlayBroadcastSnapshot {
  const clean: OverlaySlot[] = [];
  for (const slot of slots) {
    if (clean.length >= MAX_BROADCAST_SLOTS) break;
    const sanitized = sanitizeOverlaySlot(slot);
    if (sanitized) clean.push(sanitized);
  }
  clean.sort((a, b) => a.order - b.order);
  return {
    enabled: enabled === true,
    overlay_epoch,
    slots: clean,
  };
}

export function isCanonicalOverlayPayload(value: unknown): value is OverlayBroadcastSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const raw = value as Record<string, unknown>;
  return (
    typeof raw.enabled === "boolean" &&
    Number.isSafeInteger(raw.overlay_epoch) &&
    (raw.overlay_epoch as number) > 0 &&
    Array.isArray(raw.slots)
  );
}

export class OverlayVisibilityGate {
  private epoch = 0;

  accept(value: unknown): OverlayVisibilityState | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    if (
      typeof raw.enabled !== "boolean" ||
      !Number.isSafeInteger(raw.overlay_epoch) ||
      (raw.overlay_epoch as number) <= this.epoch
    ) {
      return null;
    }
    if (raw.slots !== undefined && !Array.isArray(raw.slots)) return null;
    this.epoch = raw.overlay_epoch as number;
    if (raw.slots === undefined) {
      return { enabled: raw.enabled, overlay_epoch: this.epoch };
    }
    const slots: OverlaySlot[] = [];
    for (const item of raw.slots) {
      if (slots.length >= MAX_BROADCAST_SLOTS) break;
      const sanitized = sanitizeOverlaySlot(item);
      if (sanitized) slots.push(sanitized);
    }
    slots.sort((a, b) => a.order - b.order);
    return { enabled: raw.enabled, overlay_epoch: this.epoch, slots };
  }
}
