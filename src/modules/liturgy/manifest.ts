import { defineAsyncComponent } from "vue";
import type { Module } from "@/types/Module";
import type { RibbonPage } from "@/types/Ribbon";
import { ModuleCategoryEnum } from "@/enums/ModuleCategoryEnum";
import { ModuleGroupEnum } from "@/enums/ModuleGroupEnum";
import { ICONS } from "@/config/Icons";
import { ModuleEnum } from "@/enums/ModuleEnum";
import { getModulePath } from "@/helpers/ModulePath";
import { KEYS } from "@/constants/UserDataKeys";
import { HOTKEY } from "@/constants/HotkeyCombos";
import { COLORS } from "@constants/Colors";
import { liturgySidebarDefault } from "@/helpers/LiturgySidebar";

const LiturgyRibbonInfo = defineAsyncComponent(() => import("./components/LiturgyRibbonInfo.vue"));

const moduleId = ModuleEnum.LITURGY;
const modulePath = getModulePath(moduleId);
const moduleCtxId = "ctx_" + moduleId;

export const module: Module = {
  id: moduleId,
  name: "Liturgia",
  title: `${modulePath}.title`,
  description: `${modulePath}.description`,
  icon: ICONS.MODULES.LITURGY,
  color: "#27ae60",
  showInMainMenu: true,
  category: ModuleCategoryEnum.WORSHIP,
  group: ModuleGroupEnum.CHURCH,
  order: 0,
};

export const contextualPages: RibbonPage[] = [
  {
    id: `${moduleCtxId}`,
    title: `${modulePath}.ribbon.title_ctx`,
    contextual: true,
    activeOnModules: [`${moduleId}`],
    defaultModule: null,
    groups: [
      {
        id: `${moduleCtxId}_add`,
        title: "ribbon.groups.add",
        buttons: [
          {
            id: "add_item",
            icon: ICONS.ACTIONS.ADD,
            label: "ribbon.btn.add_item",
            action: "lit_add_item",
            shortcut: HOTKEY.LITURGY_NEW_ITEM,
          },
          {
            id: "add_block",
            icon: ICONS.ACTIONS.ADD_BOX,
            label: "ribbon.btn.add_block",
            action: "lit_add_block",
          },
        ],
      },
      {
        id: `${moduleCtxId}_items`,
        title: "ribbon.groups.items",
        buttons: [
          {
            id: "check_all",
            icon: ICONS.UI.CHECKED,
            label: "ribbon.btn.check_all",
            action: "lit_check_all",
            size: "small",
          },
          {
            id: "uncheck_all",
            icon: ICONS.ACTIONS.UNCHECKED,
            label: "ribbon.btn.uncheck_all",
            action: "lit_uncheck_all",
            size: "small",
          },
          {
            id: "invert_selection",
            icon: ICONS.ACTIONS.SORT,
            label: "ribbon.btn.invert_selection",
            action: "lit_invert",
            size: "small",
          },
        ],
      },
      {
        id: `${moduleCtxId}_delete`,
        title: "ribbon.groups.delete",
        buttons: [
          {
            id: "delete_selected",
            icon: ICONS.ACTIONS.DELETE,
            label: "ribbon.btn.delete_selected",
            action: "lit_delete",
            color: COLORS.DANGER,
          },
        ],
      },
      {
        id: `${moduleCtxId}_options`,
        title: "ribbon.groups.options",
        compactRows: 2,
        buttons: [
          {
            id: "show_notes",
            icon: ICONS.UI.NOTE_TEXT,
            label: "ribbon.btn.show_notes",
            action: "lit_show_notes",
            size: "small",
          },
          {
            id: "lock_items",
            label: "ribbon.btn.lock_liturgy",
            action: "lit_lock",
            size: "small",
            stateBinding: {
              watchPath: KEYS.MODULES.LITURGY.LOCKED,
              iconOn: ICONS.ACTIONS.LOCK,
              iconOff: ICONS.ACTIONS.LOCK_OPEN,
              colorOn: COLORS.DANGER,
              labelOn: "ribbon.btn.unlock_liturgy",
              labelOff: "ribbon.btn.lock_liturgy",
            },
          },
          {
            id: "show_liturgy_sidebar",
            type: "switch",
            label: `${modulePath}.ribbon.show_sidebar`,
            optionKey: KEYS.SHELL.LITURGY_VISIBLE,
            get defaultValue() {
              return liturgySidebarDefault();
            },
          },
          {
            id: "mark_done",
            type: "switch",
            label: `${modulePath}.ribbon.mark_on_access`,
            optionKey: KEYS.MODULES.LITURGY.MARK_ON_ACCESS,
            defaultValue: false,
          },
        ],
      },
      {
        id: `${moduleCtxId}_library`,
        title: "ribbon.groups.library",
        buttons: [
          {
            id: "save_liturgy",
            icon: ICONS.ACTIONS.SAVE,
            label: modulePath + ".library.save_title",
            action: "lit_save",
            size: "small",
          },
          {
            id: "load_liturgy",
            icon: ICONS.ACTIONS.FOLDER_OPEN,
            label: modulePath + ".library.load_title",
            action: "lit_load",
            size: "small",
          },
          {
            id: "copy_liturgy",
            icon: ICONS.ACTIONS.COPY,
            label: "ribbon.btn.copy_liturgy",
            action: "lit_copy",
            size: "small",
          },
          {
            id: "clear_liturgy",
            icon: ICONS.ACTIONS.CLEAN,
            label: "ribbon.btn.clear_liturgy",
            action: "lit_clear",
            size: "small",
            color: COLORS.DANGER,
          },
          {
            id: "export_liturgy",
            icon: ICONS.ACTIONS.EXPORT,
            label: modulePath + ".library.export_title",
            action: "lit_export",
            size: "small",
          },
          {
            id: "import_liturgy",
            icon: ICONS.ACTIONS.IMPORT,
            label: modulePath + ".library.import_title",
            action: "lit_import",
            size: "small",
          },
          {
            id: "manage_liturgy",
            icon: ICONS.ACTIONS.FILE_SETTINGS,
            label: modulePath + ".library.manage_title",
            action: "lit_manage",
            size: "small",
          },
        ],
      },
      {
        id: `${moduleCtxId}_info`,
        title: "ribbon.groups.info",
        buttons: [{ id: "liturgy_info", customButton: LiturgyRibbonInfo, label: "" }],
      },
    ],
  },
];
