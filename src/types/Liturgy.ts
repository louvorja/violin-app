import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import type { AlbumItem } from "@/types/Album";
import type { ModuleLaunchConfig } from "@/helpers/ModuleLaunch";

import type { BiblePassage } from "./Bible";
import type { WorshipBlock, WorshipEntry } from "./WorshipBlock";

export interface LiturgyItem {
  id: string;
  tipo: LiturgyItemTypeEnum;
  subtipo: string;
  id_music?: number;
  musica: number;
  item: string;
  subitem: string;
  cor: string;
  duration: number;
  time?: string;
  /** Distingue a hora escolhida pelo operador da continuação calculada da agenda. */
  time_mode?: "manual" | "auto";
  dir: string;
  dir_info: string;
  url: string;
  escolha: boolean;
  has_instrumental_music: boolean;
  checked?: string;
  blocoId?: string;
  /** Id de origem em módulos externos ou do arquivo web em liturgy.files (tipo arquivo). */
  ref_id?: string;
  /** Sub-itens (momento) ou anúncios selecionados (tipo anuncios), na ordem de projeção. */
  children?: LiturgySubItem[];
  /** Slot do overlay a ativar/desativar (tipo overlay). */
  overlay_id?: string;
  /** Ação do overlay: ativar ou desativar (tipo overlay). */
  overlay_action?: "activate" | "deactivate";
  /** Overlay vinculado — ativado automaticamente ao executar o item. */
  linked_overlay_id?: string;
  /** Trecho bíblico do item (tipo Bíblia). */
  bible?: BiblePassage;
  /** Módulo que o item abre (tipo utilitario). */
  util_module?: string;
  /** Configuração aplicada ao abrir (tipo utilitario). */
  util_config?: ModuleLaunchConfig;
  /** Começa a contar sozinho ao clicar no item (tipo utilitario). */
  util_autostart?: boolean;
  /** Legenda de apresentação (o programa do culto usa como linha secundária). */
  subtitle?: string;
  /** Muda toda semana (hinos, música especial): no modelo fica vazio, no programa pendente. */
  fill?: boolean;
}

/** Sub-item de um momento ou de um item de anúncios (arquivo, anúncio ou texto). */
export interface LiturgySubItem {
  id: string;
  title: string;
  kind: LiturgyItemKind;
  seconds?: number;
  /** Id do anúncio (announcements) que este sub-item projeta. */
  ref?: string;
  /** Arquivo da biblioteca (foto, vídeo, PDF) que este sub-item projeta. */
  path?: string;
}

/**
 * O que um item da liturgia projeta: a classificação que a tela da liturgia e
 * o programa do Modo apresentação compartilham. Sai de `kindOf` em
 * `@/modules/liturgy/item`.
 */
export type LiturgyItemKind =
  | "music"
  | "video"
  | "online_video"
  | "image"
  | "audio"
  | "file"
  | "presentation"
  | "announcements"
  | "note"
  | "site"
  | "overlay"
  | "scheduled"
  | "bible"
  /** Módulo já configurado que o item abre (temporizador, cronômetro…). */
  | "utility"
  /** Momento do culto com uma lista de fotos, vídeos e PDFs. */
  | "moment"
  /** Pasta da biblioteca: o conteúdo é o que estiver nela na hora. */
  | "folder";

export type LiturgyBlock = WorshipBlock<LiturgyItem>;
export type LiturgyEntry = WorshipEntry<LiturgyItem>;

export interface LiturgyMusicItem {
  id_music: number | string;
  name: string;
  /** UUID de música personalizada (custom_collections). Presente apenas para músicas fora do catálogo principal. */
  custom_song_id?: string;
  albums?: AlbumItem[];
  albums_names?: string;
  [key: string]: unknown;
}

export interface ScheduledCategory {
  id: string | number;
  nome: string;
  cor?: string;
  auto_folder?: string;
  [key: string]: unknown;
}

export interface ScheduledItem {
  id: string | number;
  duracao?: number;
  arquivo_jpeg?: ArrayBuffer;
  [key: string]: unknown;
}

export interface ChooseLaterItem {
  id: string;
}
