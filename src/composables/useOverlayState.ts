import {
  ref,
  computed,
  onActivated,
  onMounted,
  onUnmounted,
  toValue,
  type Ref,
  type ComputedRef,
  type MaybeRefOrGetter,
} from "vue";
import { useBroadcastListener } from "@/composables/useBroadcastListener";
import { useModuleMirror } from "@/composables/useModuleMirror";
import $broadcast from "@/helpers/Broadcast";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { readAllSlots, getImage, resolveImageUrl } from "@/helpers/Overlay";
import $userdata from "@/helpers/UserData";
import {
  OVERLAY_STYLE_DEFAULTS,
  isOverlayVisibleOn,
  type OverlaySlot,
  type OverlaySurface,
} from "@/types/Overlay";
import { KEYS } from "@/constants/UserDataKeys";
import {
  VIEWPORT_UNITS,
  overlaySlotStyle,
  overlayImageStyle,
  overlayTextStyle,
  type OverlayMirrorColor,
} from "@/helpers/OverlayStyle";
import { OverlayVisibilityGate } from "@/presentation/OverlayVisibilityState";

interface OverlayStateReturn {
  enabled: Ref<boolean>;
  slots: Ref<OverlaySlot[]>;
  activeSlots: ComputedRef<OverlaySlot[]>;
  mirrorText: (_source: string | null | undefined) => string;
  mirrorColor: OverlayMirrorColor;
  slotImage: (_slot: OverlaySlot) => Promise<string>;
  slotStyle: (_slot: OverlaySlot) => Record<string, string>;
  imageStyle: (_slot: OverlaySlot) => Record<string, string>;
  textStyle: (_slot: OverlaySlot) => Record<string, string>;
  animationClass: (_slot: OverlaySlot) => string;
  animationExitClass: (_slot: OverlaySlot) => string;
}

function isRemoteClient(): boolean {
  return (
    typeof window !== "undefined" &&
    (window as { LJ_REMOTE_CLIENT?: boolean }).LJ_REMOTE_CLIENT === true
  );
}

function remoteClientToken(): string {
  if (typeof window === "undefined") return "";
  try {
    const fromQuery = new URLSearchParams(window.location.search).get("token");
    if (fromQuery) return fromQuery;
  } catch {
    /* noop */
  }
  const fromBridge = (window as { LJ_REMOTE_TOKEN?: unknown }).LJ_REMOTE_TOKEN;
  return typeof fromBridge === "string" ? fromBridge : "";
}

function remoteOverlayImageUrl(fileId: string): string {
  const base = `/api/overlay/image?id=${encodeURIComponent(fileId)}`;
  const token = remoteClientToken();
  return token ? `${base}&token=${encodeURIComponent(token)}` : base;
}

/**
 * Estado das sobreposições para uma janela que as desenha.
 *
 * `surface` é a tela que esta janela é (projeção, retorno ou OBS): só entram os
 * slots marcados para ela. `null` quer dizer "ainda não sei" — a janela de um
 * utilitário descobre em que monitor está depois de montar — e nada aparece até
 * a resposta, para a sobreposição não piscar na tela errada.
 *
 * A prévia dentro do módulo de apresentação reusa o mesmo estado: ela passa
 * uma superfície fixa e desenha em unidades do palco, não da viewport.
 */
export function useOverlayState(
  surface: MaybeRefOrGetter<OverlaySurface | null>
): OverlayStateReturn {
  const enabled = ref($userdata.get<boolean>(KEYS.MODULES.OVERLAY.ENABLED, false) === true);
  const slots = ref<OverlaySlot[]>([]);
  const visibilityGate = new OverlayVisibilityGate();
  let refreshGeneration = 0;
  let disposed = false;
  const imageCache = new Map<string, string>();

  function revokeImage(url: string): void {
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  }

  function pruneImages(list: OverlaySlot[]): void {
    const current = new Set(
      list.filter((slot) => slot.file_id).map((slot) => `${slot.id}:${slot.file_id}`)
    );
    for (const [key, url] of imageCache) {
      if (current.has(key)) continue;
      revokeImage(url);
      imageCache.delete(key);
    }
  }

  function applySlots(list: OverlaySlot[]): void {
    ++refreshGeneration;
    pruneImages(list);
    slots.value = list;
  }

  async function refresh() {
    if (isRemoteClient()) return;
    const generation = ++refreshGeneration;
    const list = await readAllSlots();
    if (disposed || generation !== refreshGeneration) return;
    pruneImages(list);
    // `readAllSlots` já completa estilo e visibilidade dos slots salvos.
    slots.value = list;
  }

  useBroadcastListener(BROADCAST_TYPE.OVERLAY_CONFIG_CHANGED, (payload: unknown) => {
    const state = visibilityGate.accept(payload);
    if (state) {
      enabled.value = state.enabled;
      if (state.slots) {
        applySlots(state.slots);
        return;
      }
    }
    if (!isRemoteClient()) void refresh();
  });

  useBroadcastListener(BROADCAST_TYPE.REQUEST_OVERLAY_STATE, () => {
    if (!isRemoteClient()) void refresh();
  });

  onMounted(() => {
    if (isRemoteClient()) return;
    void refresh();
    $broadcast.send(BROADCAST_TYPE.REQUEST_OVERLAY_STATE);
  });

  // A prévia vive dentro do módulo persistente: ao voltar, relê o que mudou
  // enquanto a tela estava parada. No primeiro mount o KeepAlive também
  // dispara `activated`, mas o `onMounted` acima já pediu o estado.
  let activatedOnce = false;
  onActivated(() => {
    if (!activatedOnce) {
      activatedOnce = true;
      return;
    }
    void refresh();
    $broadcast.send(BROADCAST_TYPE.REQUEST_OVERLAY_STATE);
  });

  onUnmounted(() => {
    disposed = true;
    ++refreshGeneration;
    pruneImages([]);
  });

  const activeSlots = computed(() => {
    const target = toValue(surface);
    if (!enabled.value || !target) return [];
    return slots.value
      .filter((s) => s.enabled && isOverlayVisibleOn(s, target))
      .sort((a, b) => a.order - b.order);
  });

  const { mirrorText, mirrorColor } = useModuleMirror(() =>
    activeSlots.value.filter((s) => s.type === "module_mirror").map((s) => s.source_module)
  );

  async function slotImage(slot: OverlaySlot): Promise<string> {
    if (!slot.file_id) return slot.content || "";
    if (isRemoteClient()) return remoteOverlayImageUrl(slot.file_id);
    const cacheKey = `${slot.id}:${slot.file_id}`;
    const cached = imageCache.get(cacheKey);
    if (cached) return cached;
    const record = await getImage(slot.file_id);
    if (
      disposed ||
      !slots.value.some((current) => current.id === slot.id && current.file_id === slot.file_id)
    ) {
      return "";
    }
    const existing = imageCache.get(cacheKey);
    if (existing) return existing;
    const url = resolveImageUrl(record);
    imageCache.set(cacheKey, url);
    return url;
  }

  const ANIM_CLASSES: Record<string, string> = {
    fade: "overlay-anim--fade",
    "slide-up": "overlay-anim--slide-up",
    "slide-down": "overlay-anim--slide-down",
    "slide-left": "overlay-anim--slide-left",
    "slide-right": "overlay-anim--slide-right",
    "zoom-in": "overlay-anim--zoom-in",
    "zoom-out": "overlay-anim--zoom-out",
    bounce: "overlay-anim--bounce",
    flip: "overlay-anim--flip",
    none: "",
  };

  function animationClass(slot: OverlaySlot): string {
    return (
      ANIM_CLASSES[slot.style.animation] || ANIM_CLASSES[OVERLAY_STYLE_DEFAULTS.animation] || ""
    );
  }

  function animationExitClass(slot: OverlaySlot): string {
    const anim = slot.style.animation_exit || OVERLAY_STYLE_DEFAULTS.animation_exit;
    return ANIM_CLASSES[anim] ? ANIM_CLASSES[anim] + "--exit" : "";
  }

  return {
    enabled: enabled,
    slots,
    activeSlots,
    mirrorText,
    mirrorColor,
    slotImage,
    slotStyle: overlaySlotStyle,
    imageStyle: (slot) => overlayImageStyle(slot),
    textStyle: (slot) => overlayTextStyle(slot, VIEWPORT_UNITS, mirrorColor),
    animationClass,
    animationExitClass,
  };
}
