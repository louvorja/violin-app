import { ModuleEnum } from "@/enums/ModuleEnum";

/**
 * Seção da tela de Opções que configura cada módulo.
 *
 * O fallback é `general` para módulos sem seção dedicada. Os IDs abaixo são as
 * mesmas âncoras `opt-sec-*` lidas pelo `AppMenuOpcoes.vue` via `initialTab`.
 */
const OPTIONS_TAB_BY_MODULE: Partial<Record<ModuleEnum, string>> = {
  [ModuleEnum.BIBLE]: "bible",
  [ModuleEnum.BIBLE_SEARCH]: "bible",

  [ModuleEnum.MUSICS]: "slides",
  [ModuleEnum.HYMNAL]: "slides",
  [ModuleEnum.HYMNAL_1996]: "slides",
  [ModuleEnum.COLLECTIONS]: "slides",
  [ModuleEnum.CUSTOM_COLLECTIONS]: "slides",
  [ModuleEnum.CHILDREN]: "slides",
  [ModuleEnum.DOXOLOGY]: "slides",
  [ModuleEnum.FAVORITES]: "slides",
  [ModuleEnum.HISTORY]: "slides",
  [ModuleEnum.LITURGY]: "slides",
  [ModuleEnum.SCHEDULED_ITEMS]: "slides",
  [ModuleEnum.SLIDE_EDITOR]: "slides",
  [ModuleEnum.PRESENTATION_MODE]: "slides",

  [ModuleEnum.ONLINE_VIDEOS]: "videos",
  [ModuleEnum.CUSTOM_ONLINE_VIDEOS]: "videos",

  [ModuleEnum.MEDIA]: "player",
  [ModuleEnum.MEDIA_LIBRARY]: "player",
  [ModuleEnum.LYRIC]: "player",

  [ModuleEnum.ANNOUNCEMENTS]: "utilities",
  [ModuleEnum.MESSAGE_BOARD]: "utilities",
  [ModuleEnum.COUNTER]: "utilities",
  [ModuleEnum.DRAW]: "utilities",
  [ModuleEnum.CLOCK]: "utilities",
  [ModuleEnum.STOPWATCH]: "utilities",
  [ModuleEnum.TIMER]: "utilities",
  [ModuleEnum.TIMER_WORSHIP]: "utilities",
  [ModuleEnum.ANIMATION]: "utilities",
};

export function optionsTabForModule(moduleId: string): string {
  return OPTIONS_TAB_BY_MODULE[moduleId as ModuleEnum] ?? "general";
}
