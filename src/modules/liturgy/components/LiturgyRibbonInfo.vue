<template>
  <LiturgyRibbonInfo
    v-if="info"
    :name="displayTitle"
    :color="info.color"
    :icon="info.name ? ICONS_MODULE_LITURGY : ICONS.LITURGY.SCRIPT"
    :items-label="itemsSummary"
    :time-range="timeRange"
    :duration-label="formattedDuration"
  />
</template>

<script setup lang="ts">
import { computed } from "vue";
import $appdata from "@/helpers/AppData";
import { ICONS } from "@/config/Icons";
import { formatarDuracao } from "../agenda";
import { useLiturgyI18n } from "../i18n";
import LiturgyRibbonInfo from "@components/liturgy/LiturgyRibbonInfo.vue";

const { t } = useLiturgyI18n();
const ICONS_MODULE_LITURGY = ICONS.MODULES.LITURGY;

interface LiturgyInfo {
  name: string;
  dayLabel?: string;
  color: string;
  itemCount?: number;
  doneCount?: number;
  startTime: string;
  endTime: string;
  duration: number;
}

const info = computed((): LiturgyInfo | null => {
  const active = $appdata.get("active_module");
  if (active !== "liturgy") return null;

  const raw = $appdata.get("liturgy_info");
  if (!raw) return null;

  return raw as LiturgyInfo;
});

const displayTitle = computed(() => {
  if (!info.value) return "";
  return info.value.name || info.value.dayLabel || t("title");
});

const itemsSummary = computed(() => {
  const count = info.value?.itemCount ?? 0;
  const done = info.value?.doneCount ?? 0;
  if (count === 0) return t("ribbon_info.empty");
  if (done > 0) return t("ribbon_info.done", { done, total: count });
  return count === 1 ? t("ribbon_info.item_one") : t("ribbon_info.item_many", { count });
});

const timeRange = computed(() => {
  const start = info.value?.startTime || "";
  const end = info.value?.endTime || "";
  if (!start) return "";
  return end && end !== start ? `${start} – ${end}` : start;
});

const formattedDuration = computed(() => {
  if (!info.value) return "";
  return formatarDuracao(info.value.duration);
});
</script>
