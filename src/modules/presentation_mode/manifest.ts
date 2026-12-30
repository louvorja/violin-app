import { defineAsyncComponent } from "vue";
import type { Module } from "@/types/Module";
import type { RibbonPage } from "@/types/Ribbon";
import { ModuleCategoryEnum } from "@/enums/ModuleCategoryEnum";
import { ModuleGroupEnum } from "@/enums/ModuleGroupEnum";
import { ICONS } from "@/config/Icons";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { getModulePath } from "@/helpers/ModulePath";
import { KEYS } from "@/constants/UserDataKeys";

const ProgramRibbonInfo = defineAsyncComponent(() => import("./components/ProgramRibbonInfo.vue"));

const moduleId = ModuleEnum.PRESENTATION_MODE;
const modulePath = getModulePath(moduleId);
const moduleCtxId = "ctx_" + moduleId;
const btn = `${modulePath}.ribbon.btn`;

export const module: Module = {
  id: moduleId,
  name: "Modo apresentação",
  title: `${modulePath}.title`,
  description: `${modulePath}.description`,
  icon: ICONS.MODULES.PRESENTATION_MODE,
  color: "#00897b",
  showInMainMenu: true,
  shell: {
    expandedKey: KEYS.MODULES.PRESENTATION_MODE.EXPANDED,
    hidesLiturgySidebar: true,
    hidesFooterPlayer: true,
    immediateEscape: true,
  },
  category: ModuleCategoryEnum.WORSHIP,
  group: ModuleGroupEnum.CHURCH,
  order: 3,
};

// As ações seguem `presentation_mode_<acao>`: o RibbonBar só repassa ao módulo
// os prefixos que conhece, e o Index.vue despacha pelo sufixo.
export const contextualPages: RibbonPage[] = [
  {
    id: moduleCtxId,
    title: `${modulePath}.ribbon.title_ctx`,
    contextual: true,
    activeOnModules: [moduleId],
    defaultModule: null,
    groups: [
      {
        id: `${moduleCtxId}_presentation`,
        title: "ribbon.groups.presentation",
        buttons: [
          {
            id: `${moduleId}_start`,
            icon: ICONS.PROJECTION.START,
            label: `${btn}.start`,
            action: `${moduleId}_start`,
            color: "#27ae60",
            enabledWhen: KEYS.MODULES.PRESENTATION_MODE.CAN_START,
          },
          {
            id: `${moduleId}_stop`,
            icon: ICONS.PROJECTION.STOP,
            label: `${btn}.stop`,
            action: `${moduleId}_stop`,
            color: "#e74c3c",
            enabledWhen: KEYS.MODULES.PRESENTATION_MODE.CAN_STOP,
          },
          {
            id: `${moduleId}_take_off`,
            icon: ICONS.PLAYER.STOP_CIRCLE,
            label: `${btn}.take_off`,
            action: `${moduleId}_take_off`,
            color: "#e67e22",
            enabledWhen: KEYS.MODULES.PRESENTATION_MODE.CAN_TAKE_OFF,
          },
          {
            id: `${moduleId}_clear`,
            icon: ICONS.PROJECTION.CLEAN,
            label: `${btn}.clear`,
            action: `${moduleId}_clear`,
            color: "#f39c12",
            enabledWhen: KEYS.MODULES.PRESENTATION_MODE.CAN_CLEAR,
          },
        ],
      },
      {
        id: `${moduleCtxId}_program`,
        title: "ribbon.groups.program",
        buttons: [
          {
            id: `${moduleId}_new_program`,
            icon: ICONS.UI.FILE_PLUS,
            label: `${btn}.new_program`,
            action: `${moduleId}_new_program`,
            color: "#1b4f8a",
            size: "small",
          },
          {
            id: `${moduleId}_new_block`,
            icon: ICONS.ACTIONS.ADD_BOX,
            label: `${btn}.new_block`,
            action: `${moduleId}_new_block`,
            color: "#1b4f8a",
            size: "small",
          },
          {
            id: `${moduleId}_new_item`,
            icon: ICONS.ACTIONS.ADD,
            label: `${btn}.new_item`,
            action: `${moduleId}_new_item`,
            color: "#1b4f8a",
            size: "small",
          },
          {
            id: `${moduleId}_duplicate`,
            icon: ICONS.ACTIONS.DUPLICATE,
            label: "actions.clone",
            action: `${moduleId}_duplicate`,
            color: "#1b4f8a",
            size: "small",
          },
          {
            id: `${moduleId}_load_program`,
            icon: ICONS.ACTIONS.FOLDER_OPEN,
            label: `${btn}.load_program`,
            action: `${moduleId}_load_program`,
            color: "#27ae60",
            size: "small",
          },
          {
            id: `${moduleId}_save_program`,
            icon: ICONS.ACTIONS.SAVE,
            label: `${btn}.save_program`,
            action: `${moduleId}_save_program`,
            color: "#16a085",
            size: "small",
          },
          {
            id: `${moduleId}_manage_program`,
            icon: ICONS.ACTIONS.FILE_SETTINGS,
            label: `${btn}.manage_program`,
            action: `${moduleId}_manage_program`,
            color: "#2c3e50",
            size: "small",
          },
          {
            id: `${moduleId}_export_program`,
            icon: ICONS.ACTIONS.EXPORT,
            label: `${btn}.export_program`,
            action: `${moduleId}_export_program`,
            color: "#8e44ad",
            size: "small",
          },
          {
            id: `${moduleId}_delete_item`,
            icon: ICONS.ACTIONS.DELETE,
            label: `${btn}.delete_item`,
            action: `${moduleId}_delete_item`,
            color: "#e74c3c",
            size: "small",
          },
        ],
      },
      {
        id: `${moduleCtxId}_library`,
        title: "ribbon.groups.library",
        buttons: [
          {
            id: `${moduleId}_library_files`,
            icon: ICONS.UI.FOLDER_OPEN,
            label: `${modulePath}.library.files`,
            action: `${moduleId}_library_files`,
            color: "#f39c12",
            size: "small",
          },
          {
            id: `${moduleId}_library_media`,
            icon: ICONS.MEDIA.IMAGE_MULTIPLE,
            label: `${modulePath}.library.media`,
            action: `${moduleId}_library_media`,
            color: "#9b59b6",
            size: "small",
          },
          {
            id: `${moduleId}_library_online_videos`,
            icon: ICONS.MEDIA.YOUTUBE,
            label: `${modulePath}.library.online_videos`,
            action: `${moduleId}_library_online_videos`,
            color: "#e74c3c",
            size: "small",
          },
          {
            id: `${moduleId}_library_audio`,
            icon: ICONS.MEDIA.AUDIO_VIDEO,
            label: `${modulePath}.library.audio`,
            action: `${moduleId}_library_audio`,
            color: "#16a085",
            size: "small",
          },
          {
            id: `${moduleId}_library_background_sound`,
            icon: ICONS.MODULES.BACKGROUND_SOUND,
            label: `${modulePath}.library.background_sound`,
            action: `${moduleId}_library_background_sound`,
            color: "#607d8b",
            size: "small",
          },
          {
            id: `${moduleId}_library_background_projection`,
            icon: ICONS.MODULES.BACKGROUND_PROJECTION,
            label: `${modulePath}.library.background_projection`,
            action: `${moduleId}_library_background_projection`,
            color: "#34495e",
            size: "small",
          },
          {
            id: `${moduleId}_library_overlays`,
            icon: ICONS.MODULES.OVERLAY,
            label: `${modulePath}.library.overlays`,
            action: `${moduleId}_library_overlays`,
            color: "#7c3aed",
            size: "small",
          },
          {
            id: `${moduleId}_library_musics`,
            icon: ICONS.MUSIC.MUSIC,
            label: `${modulePath}.library.musics`,
            action: `${moduleId}_library_musics`,
            color: "#1b4f8a",
            size: "small",
          },
          {
            id: `${moduleId}_library_bible`,
            icon: ICONS.MODULES.BIBLE,
            label: `${modulePath}.library.bible`,
            action: `${moduleId}_library_bible`,
            color: "#8e5a2b",
            size: "small",
          },
        ],
      },
      {
        id: `${moduleCtxId}_display`,
        title: "ribbon.groups.display",
        buttons: [
          {
            id: `${moduleId}_toggle_expand`,
            label: `${btn}.expand`,
            action: `${moduleId}_toggle_expand`,
            color: "#1b4f8a",
            size: "small",
            stateBinding: {
              watchPath: KEYS.MODULES.PRESENTATION_MODE.EXPANDED,
              iconOn: ICONS.PLAYER.FULLSCREEN_EXIT,
              iconOff: ICONS.PLAYER.FULLSCREEN,
              labelOn: `${btn}.collapse`,
              labelOff: `${btn}.expand`,
            },
          },
          {
            id: `${moduleId}_toggle_program`,
            label: `${btn}.show_program`,
            action: `${moduleId}_toggle_program`,
            color: "#f39c12",
            size: "small",
            stateBinding: {
              watchPath: KEYS.MODULES.PRESENTATION_MODE.PROGRAM_HIDDEN,
              iconOn: ICONS.LITURGY.SCRIPT,
              iconOff: ICONS.LITURGY.SCRIPT,
              colorOn: "#7f8c8d",
              labelOn: `${btn}.show_program`,
              labelOff: `${btn}.hide_program`,
            },
          },
        ],
      },
      {
        id: `${moduleCtxId}_info`,
        title: "ribbon.groups.info",
        buttons: [{ id: `${moduleId}_program_info`, customButton: ProgramRibbonInfo, label: "" }],
      },
    ],
  },
];
