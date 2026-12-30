<template>
  <LiturgyRibbonInfo
    :name="displayTitle"
    :color="color"
    :icon="ICON_MODULE"
    :items-label="itemsSummary"
    :duration-label="formattedDuration"
  />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ICONS } from "@/config/Icons";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { DEFAULT_COLOR } from "@/modules/liturgy/item";
import { useModuleI18n } from "@/composables/useModuleI18n";
import { useProgram } from "../composables/useProgram";
import { formatDuration, totalMinutes } from "../program/time";
import LiturgyRibbonInfo from "@components/liturgy/LiturgyRibbonInfo.vue";

const { tm } = useModuleI18n(ModuleEnum.PRESENTATION_MODE);
const { program, items } = useProgram();
const ICON_MODULE = ICONS.MODULES.PRESENTATION_MODE;

function dateLabel(date: string): string {
  const [y, m, d] = date.split("-");
  return d && m && y ? `${d}/${m}/${y}` : date;
}

const displayTitle = computed(() => {
  const name = (program.value.name || "").trim();
  if (name) return name;
  return tm("program.save_default_name", { date: dateLabel(program.value.date) });
});

const color = computed(() => program.value.color || DEFAULT_COLOR);

const itemsSummary = computed(() => {
  const count = items.value.length;
  if (count === 0) return tm("ribbon_info.empty");
  if (count === 1) return tm("ribbon_info.item_one");
  return tm("ribbon_info.item_many", { count });
});

const formattedDuration = computed(() => {
  const total = totalMinutes(program.value);
  return total > 0 ? formatDuration(total) : "";
});
</script>
