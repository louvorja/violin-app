"use strict";

/**
 * Validadores dos payloads do Player/Cronômetro compartilhados entre a rota
 * HTTP (`remoteRoutes/player.js`) e o relay SSE (`events.js`).
 *
 * Antes cada arquivo tinha a própria cópia de `isMediaState`,
 * `isStopwatchState` e da validação de voltas. Uma mudança em um lado (ex.: o
 * campo `subtitle`) podia fazer HTTP e SSE aceitarem contratos diferentes.
 */

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isMediaState(state) {
  if (!isPlainObject(state)) return false;
  for (const key of [
    "active",
    "playing",
    "loading",
    "minimized",
    "canPlay",
    "canPause",
    "canSeek",
    "canNext",
    "canPrevious",
  ]) {
    if (typeof state[key] !== "boolean") return false;
  }
  if (state.source !== "file" && state.source !== "youtube") return false;
  if (typeof state.title !== "string" || state.title.length > 4_096) return false;
  if (typeof state.subtitle !== "string" || state.subtitle.length > 4_096) return false;
  if (typeof state.fileName !== "string" || state.fileName.length > 4_096) return false;
  if (!isFiniteNumber(state.position) || state.position < 0) return false;
  if (!isFiniteNumber(state.duration) || state.duration < 0) return false;
  return Number.isSafeInteger(state.seq) && state.seq >= 0;
}

function isStopwatchLap(lap) {
  return (
    isPlainObject(lap) &&
    Number.isInteger(lap.index) &&
    lap.index > 0 &&
    isFiniteNumber(lap.elapsed) &&
    lap.elapsed >= 0 &&
    isFiniteNumber(lap.shown)
  );
}

function isStopwatchState(state) {
  if (!isPlainObject(state)) return false;
  if (typeof state.running !== "boolean") return false;
  if (state.mode !== "countup" && state.mode !== "countdown") return false;
  if (!isFiniteNumber(state.elapsed) || state.elapsed < 0) return false;
  if (state.target !== null && (!isFiniteNumber(state.target) || state.target < 0)) return false;
  if (state.remaining !== null && !isFiniteNumber(state.remaining)) return false;
  if (!["", "warning", "danger"].includes(state.alert)) return false;
  if (typeof state.overtime !== "boolean" || typeof state.showSeconds !== "boolean") {
    return false;
  }
  if (!isFiniteNumber(state.warningSeconds) || state.warningSeconds < 0) return false;
  if (!Array.isArray(state.laps) || state.laps.length > 1_000) return false;
  if (!state.laps.every(isStopwatchLap)) return false;
  if (typeof state.projecting !== "boolean") return false;
  return Number.isSafeInteger(state.seq) && state.seq >= 0;
}

const OVERLAY_ANCHORS = new Set([
  "top-left", "top-center", "top-right",
  "center-left", "center", "center-right",
  "bottom-left", "bottom-center", "bottom-right",
]);

const OVERLAY_TYPES = new Set(["text", "image", "module_mirror"]);
const OVERLAY_MAX_SLOTS = 200;
const OVERLAY_MAX_CONTENT_TOTAL = 256_000;

function isOverlayStyle(style) {
  if (!isPlainObject(style)) return false;
  const entries = Object.entries(style);
  if (entries.length > 40) return false;
  for (const [, value] of entries) {
    if (typeof value === "boolean") continue;
    if (typeof value === "number" && Number.isFinite(value)) continue;
    if (typeof value === "string" && value.length <= 512) continue;
    return false;
  }
  return true;
}

function isOverlaySlot(slot) {
  if (!isPlainObject(slot)) return false;
  if (typeof slot.id !== "string" || !slot.id.length || slot.id.length > 256) return false;
  if (typeof slot.name !== "string" || slot.name.length > 500) return false;
  if (typeof slot.enabled !== "boolean") return false;
  if (!OVERLAY_TYPES.has(slot.type)) return false;
  if (typeof slot.content !== "string" || slot.content.length > 32_768) return false;
  if (typeof slot.file_id !== "string" || slot.file_id.length > 256) return false;
  if (
    slot.source_module !== null &&
    (typeof slot.source_module !== "string" || slot.source_module.length > 64)
  ) {
    return false;
  }
  if (
    !isPlainObject(slot.position) ||
    !OVERLAY_ANCHORS.has(slot.position.anchor) ||
    !isFiniteNumber(slot.position.offset_x) ||
    !isFiniteNumber(slot.position.offset_y)
  ) {
    return false;
  }
  if (!isOverlayStyle(slot.style)) return false;
  if (typeof slot.show_on_projection !== "boolean") return false;
  if (typeof slot.show_on_return !== "boolean") return false;
  if (typeof slot.show_on_obs !== "boolean") return false;
  if (!isFiniteNumber(slot.order)) return false;
  if (
    slot.version !== undefined &&
    (!Number.isInteger(slot.version) || slot.version < 1 || slot.version > 100)
  ) {
    return false;
  }
  return true;
}

function isOverlayConfigState(state) {
  if (!isPlainObject(state)) return false;
  if (typeof state.enabled !== "boolean") return false;
  if (!Number.isSafeInteger(state.overlay_epoch) || state.overlay_epoch <= 0) return false;
  if (!Array.isArray(state.slots) || state.slots.length > OVERLAY_MAX_SLOTS) return false;
  let totalContent = 0;
  for (const slot of state.slots) {
    if (!isOverlaySlot(slot)) return false;
    totalContent += slot.content.length;
    if (totalContent > OVERLAY_MAX_CONTENT_TOTAL) return false;
  }
  return true;
}

module.exports = {
  isPlainObject,
  isFiniteNumber,
  isStopwatchLap,
  isMediaState,
  isStopwatchState,
  isOverlayConfigState,
};
