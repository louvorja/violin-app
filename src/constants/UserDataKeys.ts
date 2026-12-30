/**
 * Chaves para armazenamento no storage
 * Caso alterar o local desse arquivo, alterar também o import no electron em
 * electron/main/httpServer/routes.js
 */
import { ModuleEnum } from "@/enums/ModuleEnum";

//Variáveis Locais
const OPTIONS = "options";
const MODULES = "modules";
const STORAGE = "storage";
const OPTIONS_DISPLAYS = `${OPTIONS}.displays`;
const OPTIONS_SLIDE = `${OPTIONS}.slide`;
const OPTIONS_FILE_PROJECTION = `${OPTIONS}.file_projection`;
const OPTIONS_ONLINE_VIDEO_PROJECTION = `${OPTIONS}.online_video_projection`;
const OPTIONS_SITE_PROJECTION = `${OPTIONS}.site_projection`;
const OPTIONS_INTEGRATIONS = `${OPTIONS}.integrations`;
const MODULES_BIBLE = `${MODULES}.${ModuleEnum.BIBLE}`;
const MODULES_BIBLE_DATA = `${MODULES}.${ModuleEnum.BIBLE}.data`;
const MODULES_LIBRAS = `${MODULES}.${ModuleEnum.LIBRAS}`;
const MODULES_LITURGY = `${MODULES}.${ModuleEnum.LITURGY}`;
const MODULES_MEDIA = `${MODULES}.${ModuleEnum.MEDIA}`;
const MODULES_MEDIA_CONFIG = `${MODULES}.${ModuleEnum.MEDIA}.config`;
const MODULES_PRESENTATION_MODE = `${MODULES}.${ModuleEnum.PRESENTATION_MODE}`;
const MODULES_STOPWATCH = `${MODULES}.${ModuleEnum.STOPWATCH}`;
const MODULES_TIMER = `${MODULES}.${ModuleEnum.TIMER}`;
const MODULES_TIMER_WORSHIP = `${MODULES}.${ModuleEnum.TIMER_WORSHIP}`;

//LITURGIA
/**
 * Keys Compartilhada com o Electron em electron/main/httpServer/routes.js
 * Caso alterar aqui alterar manualmente lá
 */
export const KEY_LITURGY_DAYS = `${MODULES_LITURGY}.days`;
export const KEY_LITURGY_ACTIVE_DAY = `${MODULES_LITURGY}.active_day`;

/**
 * Chave dinâmica de visibilidade de um módulo no menu principal.
 * `modules.<id>.show_in_main_menu` — distinta de `manifest.active` (instalação no boot).
 */
export function moduleShowInMainMenu(id: string): string {
  return `${MODULES}.${id}.show_in_main_menu`;
}

export const KEYS = {
  MODULES: {
    ANNOUNCEMENTS: {
      TRANSITION_TYPE: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_type`,
      TRANSITION_DURATION: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_duration`,
      /** Parâmetros da transição — folhas por efeito (via tabela) + `EASE` compartilhado. */
      TRANSITION_OPTIONS: {
        ROOT: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options`,
        EASE: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.ease`,
        FADE_STYLE: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.fade_style`,
        DIR: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.dir`,
        ZOOM: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.zoom`,
        ZOOM_ORIGIN: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.zoom_origin`,
        WIPE_DIR: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.wipe_dir`,
        SPLIT_DIR: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.split_dir`,
        FLIP_AXIS: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.flip_axis`,
        CIRCLE_ORIGIN: `${MODULES}.${ModuleEnum.ANNOUNCEMENTS}.transition_options.circle_origin`,
      },
    },
    BACKGROUND_PROJECTION: {
      SHOW_RETURN: `${MODULES}.${ModuleEnum.BACKGROUND_PROJECTION}.show_return`,
      SORT_MODE: `${MODULES}.${ModuleEnum.BACKGROUND_PROJECTION}.sort_mode`,
      FADE_DURATION: `${MODULES}.${ModuleEnum.BACKGROUND_PROJECTION}.fade_duration`,
      LOOP_FADE: `${MODULES}.${ModuleEnum.BACKGROUND_PROJECTION}.loop_fade`,
      IS_PLAYING: `${MODULES}.${ModuleEnum.BACKGROUND_PROJECTION}.is_playing`,
      /** Categorias na lateral esquerda do módulo (desligado = topo). */
      CATEGORIES_SIDEBAR: `${MODULES}.${ModuleEnum.BACKGROUND_PROJECTION}.categories_sidebar`,
    },
    BIBLE: {
      SHOW_RETURN: `${MODULES_BIBLE}.show_return`,
      IS_PLAYING: `${MODULES_BIBLE}.is_playing`,
      FONT: `${MODULES_BIBLE}.font`,
      ESC_CLOSES_PROJECTION: `${MODULES_BIBLE}.esc_closes_projection`,
      SHOW_REFERENCE: `${MODULES_BIBLE}.show_reference`,
      SHOW_VERSION: `${MODULES_BIBLE}.show_version`,
      REFERENCE_ONLY: `${MODULES_BIBLE}.reference_only`,
      /** Layout em grade: livros, capítulos e versículos em botões à esquerda; texto e prévia à direita. */
      GRID_LAYOUT: `${MODULES_BIBLE}.grid_layout`,
      /** Clicar no versículo já projeta (padrão). Desligado: o clique só marca e o duplo clique ou o Enter projetam. */
      PROJECT_ON_CLICK: `${MODULES_BIBLE}.project_on_click`,
      /** Versão escolhida no seletor do módulo — reabre nela ao iniciar. */
      SELECTED_VERSION: `${MODULES_BIBLE}.selected_version`,
      DATA: {
        ROOT: `${MODULES_BIBLE_DATA}`,
        ID_BIBLE_VERSION: `${MODULES_BIBLE_DATA}.id_bible_version`,
        ID_BIBLE_BOOK: `${MODULES_BIBLE_DATA}.id_bible_book`,
        CHAPTER: `${MODULES_BIBLE_DATA}.chapter`,
        VERSES: `${MODULES_BIBLE_DATA}.verses`,
        BOOK: `${MODULES_BIBLE_DATA}.book`,
        TEXT: `${MODULES_BIBLE_DATA}.text`,
        SCRIPTURAL_REFERENCE: `${MODULES_BIBLE_DATA}.scriptural_reference`,
      },
    },
    BACKGROUND_SOUND: {
      IS_PLAYING: `${MODULES}.${ModuleEnum.BACKGROUND_SOUND}.is_playing`,
      SORT_MODE: `${MODULES}.${ModuleEnum.BACKGROUND_SOUND}.sort_mode`,
      /** Som marcado como padrão (id do arquivo da biblioteca) — ponteiro único. */
      DEFAULT_ID: `${MODULES}.${ModuleEnum.BACKGROUND_SOUND}.default_id`,
      /** Categorias na lateral esquerda do módulo (desligado = topo). */
      CATEGORIES_SIDEBAR: `${MODULES}.${ModuleEnum.BACKGROUND_SOUND}.categories_sidebar`,
    },
    LITURGY: {
      ACTIVE_DAY: `${MODULES_LITURGY}.active_day`,
      DAYS: `${MODULES_LITURGY}.days`,
      DAY_NOTES: `${MODULES_LITURGY}.day_notes`,
      SCHEDULED_ITEMS: `${MODULES_LITURGY}.scheduled_items`,
      SCHEDULED_CATEGORIES: `${MODULES_LITURGY}.scheduled_categories`,
      SCHEDULED_MIGRATED: `${MODULES_LITURGY}.scheduled_migrated`,
      LEGACY_ITEMS: `${MODULES_LITURGY}.items`,
      LEGACY_WEEKS: `${MODULES_LITURGY}.weeks`,
      LEGACY_ACTIVE_WEEK: `${MODULES_LITURGY}.active_week`,
      LEGACY_WEEKDAY_NOTES: `${MODULES_LITURGY}.weekday_notes`,
      CURRENT_LITURGY_ID: `${MODULES_LITURGY}.current_liturgy_id`,
      DAY_LITURGIES: `${MODULES_LITURGY}.day_liturgies`,
      LOCKED: `${MODULES_LITURGY}.locked`,
      SHOW_NOTES: `${MODULES_LITURGY}.show_notes`,
      MARK_ON_ACCESS: `${MODULES_LITURGY}.mark_on_access`,
      SHOW: `${MODULES_LITURGY}.show`,
    },
    PRESENTATION_MODE: {
      /** AppData: módulo aberto em alguma aba. */
      SHOW: `${MODULES_PRESENTATION_MODE}.show`,
      /** UserData: esconde o corpo do ribbon e as abas de módulo enquanto a aba está ativa. */
      EXPANDED: `${MODULES_PRESENTATION_MODE}.expanded`,
      /** UserData: saída travada. Mora aqui porque o stateBinding do ribbon lê o UserData; o módulo zera ao abrir. */
      OUTPUT_LOCKED: `${MODULES_PRESENTATION_MODE}.output_locked`,
      /** AppData: há saída para abrir — alguma das duas (tela principal, retorno) está fechada. */
      CAN_START: `${MODULES_PRESENTATION_MODE}.can_start`,
      /** AppData: há saída aberta para fechar. */
      CAN_STOP: `${MODULES_PRESENTATION_MODE}.can_stop`,
      /** AppData: as telas de projeção estão abertas (indicador "no ar" do shell). */
      ON_AIR: `${MODULES_PRESENTATION_MODE}.on_air`,
      /** AppData: há saída aberta e a tela ainda não está limpa. */
      CAN_CLEAR: `${MODULES_PRESENTATION_MODE}.can_clear`,
      /** AppData: há conteúdo no ar para tirar (música, versículo, arquivo...). */
      CAN_TAKE_OFF: `${MODULES_PRESENTATION_MODE}.can_take_off`,
      /** UserData: pastas do navegador de arquivos — `{ path, label }[]`. */
      LIBRARY_FOLDERS: `${MODULES_PRESENTATION_MODE}.library_folders`,
      /** UserData: arquivos marcados com estrela no navegador de arquivos. */
      LIBRARY_FAVORITES: `${MODULES_PRESENTATION_MODE}.library_favorites`,
      /** UserData: versão de todas as músicas ("" = cada uma a sua; "lyric", "sung", "pb"). Vence a do item. */
      MUSIC_MODE_OVERRIDE: `${MODULES_PRESENTATION_MODE}.music_mode_override`,
      /** UserData: tipos de conteúdo escondidos no retorno de palco — `{ music?: true, file?: true, ... }`. */
      RETURN_HIDDEN: `${MODULES_PRESENTATION_MODE}.return_hidden`,
      /** UserData: biblioteca ocupando as duas colunas da esquerda. */
      LIBRARY_FULL_WIDTH: `${MODULES_PRESENTATION_MODE}.library_full_width`,
      /** UserData: altura da biblioteca em px, ajustada arrastando a borda. */
      LIBRARY_HEIGHT: `${MODULES_PRESENTATION_MODE}.library_height`,
      /** UserData: ordem das abas da biblioteca — array de ids. */
      LIBRARY_TAB_ORDER: `${MODULES_PRESENTATION_MODE}.library_tab_order`,
      /** UserData: largura (px) da coluna do programa, à esquerda. */
      PROGRAM_WIDTH: `${MODULES_PRESENTATION_MODE}.program_width`,
      /** UserData: largura (px) da coluna das saídas, à direita. */
      OUTPUTS_WIDTH: `${MODULES_PRESENTATION_MODE}.outputs_width`,
      /** UserData: coluna do programa escondida (ribbon → Exibição → Mostrar programa). */
      PROGRAM_HIDDEN: `${MODULES_PRESENTATION_MODE}.program_hidden`,
      /**
       * UserData: a pasta da igreja deste computador (OneDrive…), onde ficam os
       * programas e modelos compartilhados. Vazio: só neste computador.
       */
      CHURCH_FOLDER: `${MODULES_PRESENTATION_MODE}.church_folder`,
      /** UserData: onde a busca da aba Músicas procura — `{ name, lyric, album, track }`. */
      MUSIC_SEARCH: `${MODULES_PRESENTATION_MODE}.music_search`,
      /** UserData: aba Músicas mostra só as que têm playback. */
      MUSIC_INSTRUMENTAL: `${MODULES_PRESENTATION_MODE}.music_instrumental`,
    },
    MUSICS: {
      ROOT: `${MODULES}.${ModuleEnum.MUSICS}`,
      SELECTED_PLAYLIST: `${MODULES}.${ModuleEnum.MUSICS}.selected_playlist`,
      PLAYLIST_SHUFFLE: `${MODULES}.${ModuleEnum.MUSICS}.playlist_shuffle`,
      PLAYLIST_REPEAT: `${MODULES}.${ModuleEnum.MUSICS}.playlist_repeat`,
    },
    MEDIA: {
      IS_PLAYING: `${MODULES_MEDIA}.is_playing`,
      FADE_AUDIO: `${MODULES_MEDIA}.fade_audio`,
      MINIMIZED: `${MODULES_MEDIA}.minimized`,
      LOADING: `${MODULES_MEDIA}.loading`,
      SHOW: `${MODULES_MEDIA}.show`,
      DATA: `${MODULES_MEDIA}.data`,
      ID_MUSIC: `${MODULES_MEDIA}.id_music`,
      ID_ALBUM: `${MODULES_MEDIA}.id_album`,
      CONFIG: {
        ROOT: MODULES_MEDIA_CONFIG,
        AUDIO: `${MODULES_MEDIA_CONFIG}.audio`,
        /** Fonte da imagem, quando difere da do som (vídeo que ainda baixa). Vazio: usa `AUDIO`. */
        VIDEO_SRC: `${MODULES_MEDIA_CONFIG}.video_src`,
        AUDIO_ONLY: `${MODULES_MEDIA_CONFIG}.audio_only`,
        BUFFERED: `${MODULES_MEDIA_CONFIG}.buffered`,
        /** Relógio da reprodução (`PlaybackClock`), que move as barras de progresso. */
        CLOCK: `${MODULES_MEDIA_CONFIG}.clock`,
        CURRENT_TIME: `${MODULES_MEDIA_CONFIG}.current_time`,
        DURATION: `${MODULES_MEDIA_CONFIG}.duration`,
        FULLSCREEN: `${MODULES_MEDIA_CONFIG}.fullscreen`,
        IMAGE: `${MODULES_MEDIA_CONFIG}.image`,
        IS_FADING: `${MODULES_MEDIA_CONFIG}.is_fading`,
        IS_PAUSED: `${MODULES_MEDIA_CONFIG}.is_paused`,
        IS_YOUTUBE: `${MODULES_MEDIA_CONFIG}.is_youtube`,
        LAST_SLIDE: `${MODULES_MEDIA_CONFIG}.last_slide`,
        LAZY: `${MODULES_MEDIA_CONFIG}.lazy`,
        MODE: `${MODULES_MEDIA_CONFIG}.mode`,
        PROGRESS: `${MODULES_MEDIA_CONFIG}.progress`,
        SLIDE_INDEX: `${MODULES_MEDIA_CONFIG}.slide_index`,
        SLIDE_PROGRESS: `${MODULES_MEDIA_CONFIG}.slide_progress`,
        /** Trecho da faixa (`PlaybackSpan`) ocupado pelo slide atual. */
        SLIDE_SPAN: `${MODULES_MEDIA_CONFIG}.slide_span`,
        SUBTITLE: `${MODULES_MEDIA_CONFIG}.subtitle`,
        TITLE: `${MODULES_MEDIA_CONFIG}.title`,
        TRACK: `${MODULES_MEDIA_CONFIG}.track`,
        VIDEO_FILE: `${MODULES_MEDIA_CONFIG}.video_file`,
        VOLUME: `${MODULES_MEDIA_CONFIG}.volume`,
        YOUTUBE_URL: `${MODULES_MEDIA_CONFIG}.youtube_url`,
        YOUTUBE_PROJECTED: `${MODULES_MEDIA_CONFIG}.youtube_projected`,
        YOUTUBE_PLAYBACK_ID: `${MODULES_MEDIA_CONFIG}.youtube_playback_id`,
      },
    },
    LYRIC: {
      SHOW: `${MODULES}.${ModuleEnum.LYRIC}.show`,
    },
    MEDIA_LIBRARY: {
      IS_PLAYING: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.is_playing`,
      SORT_MODE: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.sort_mode`,
      /** Áudios litúrgicos já criados na biblioteca — apagado pelo usuário não volta. */
      LITURGICAL_SEEDED: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.liturgical_seeded`,
      /**
       * Fundo musical depois da locução da Oração Intercessória:
       * `{ source: "background_sound" | "media_library", id, name }` ou vazio.
       */
      INTERCESSORY_BACKGROUND: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.intercessory_background`,
      TRANSITION_TYPE: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_type`,
      TRANSITION_DURATION: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_duration`,
      /** Categorias na lateral esquerda do módulo (desligado = topo). */
      CATEGORIES_SIDEBAR: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.categories_sidebar`,
      /** Parâmetros da transição — folhas por efeito (via tabela) + `EASE` compartilhado. */
      TRANSITION_OPTIONS: {
        ROOT: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options`,
        EASE: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.ease`,
        FADE_STYLE: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.fade_style`,
        DIR: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.dir`,
        ZOOM: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.zoom`,
        ZOOM_ORIGIN: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.zoom_origin`,
        WIPE_DIR: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.wipe_dir`,
        SPLIT_DIR: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.split_dir`,
        FLIP_AXIS: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.flip_axis`,
        CIRCLE_ORIGIN: `${MODULES}.${ModuleEnum.MEDIA_LIBRARY}.transition_options.circle_origin`,
      },
    },
    DRAW: {
      MODE: `${MODULES}.${ModuleEnum.DRAW}.mode`,
      RANGE_MIN: `${MODULES}.${ModuleEnum.DRAW}.range_min`,
      RANGE_MAX: `${MODULES}.${ModuleEnum.DRAW}.range_max`,
      EFFECT_DURATION: `${MODULES}.${ModuleEnum.DRAW}.effect_duration`,
      ROULETTE_SOUND: `${MODULES}.${ModuleEnum.DRAW}.roulette_sound`,
      SHOW_DRAWN_HISTORY: `${MODULES}.${ModuleEnum.DRAW}.show_drawn_history`,
      RANDOM_FINISH: `${MODULES}.${ModuleEnum.DRAW}.random_finish`,
      NAMES: `${MODULES}.${ModuleEnum.DRAW}.names`,
      NAMES_RUNNING: `${MODULES}.${ModuleEnum.DRAW}.names_running`,
      LIST_OPEN: `${MODULES}.${ModuleEnum.DRAW}.list_open`,
    },
    /** Chaves antigas do módulo Sorteio de Nomes; lidas apenas na migração. */
    NAME_DRAW: {
      RUNNING: `${MODULES}.name_draw.running`,
      SHOW_DRAWN: `${MODULES}.name_draw.show_drawn`,
      EFFECT_DURATION: `${MODULES}.name_draw.effect_duration`,
      NAMES: `${MODULES}.name_draw.names`,
    },
    ONLINE_VIDEOS: {
      IS_PROJECTING: `${MODULES}.${ModuleEnum.ONLINE_VIDEOS}.is_projecting`,
    },
    CUSTOM_ONLINE_VIDEOS: {
      SORT_MODE: `${MODULES}.${ModuleEnum.CUSTOM_ONLINE_VIDEOS}.sort_mode`,
      /** Categorias na lateral esquerda do módulo (desligado = topo). */
      CATEGORIES_SIDEBAR: `${MODULES}.${ModuleEnum.CUSTOM_ONLINE_VIDEOS}.categories_sidebar`,
    },
    OVERLAY: {
      ENABLED: `${MODULES}.${ModuleEnum.OVERLAY}.enabled`,
    },
    LIBRAS: {
      ANCHOR: `${MODULES_LIBRAS}.anchor`,
      OFFSET_X: `${MODULES_LIBRAS}.offset_x`,
      OFFSET_Y: `${MODULES_LIBRAS}.offset_y`,
      WIDTH: `${MODULES_LIBRAS}.width`,
      HEIGHT: `${MODULES_LIBRAS}.height`,
      SHOW_TEXT: `${MODULES_LIBRAS}.show_text`,
      SHOW_BORDER: `${MODULES_LIBRAS}.show_border`,
      SPEED: `${MODULES_LIBRAS}.speed`,
      EMOTION: `${MODULES_LIBRAS}.emotion`,
      REGION: `${MODULES_LIBRAS}.region`,
      ANIMATION: `${MODULES_LIBRAS}.animation`,
      EXIT_ANIMATION: `${MODULES_LIBRAS}.exit_animation`,
      ANIMATION_DURATION: `${MODULES_LIBRAS}.animation_duration`,
      EXIT_ANIMATION_DURATION: `${MODULES_LIBRAS}.exit_animation_duration`,
      BACKGROUND_COLOR: `${MODULES_LIBRAS}.background_color`,
    },
    OPEN_ORDER: `${MODULES}._openOrder`,
    STOPWATCH: {
      RUNNING: `${MODULES_STOPWATCH}.running`,
      MODE: `${MODULES_STOPWATCH}.mode`,
      TARGET_SECONDS: `${MODULES_STOPWATCH}.target_seconds`,
      SHOW_SECONDS: `${MODULES_STOPWATCH}.show_seconds`,
      /** Regressivo continua depois do zero, mostrando "-mm:ss". */
      COUNT_OVERTIME: `${MODULES_STOPWATCH}.count_overtime`,
      /** Segundos antes do fim em que o aviso amarelo começa (0 desliga). */
      WARNING_SECONDS: `${MODULES_STOPWATCH}.warning_seconds`,
      /** Bordas pulsando na tela e no telão durante os avisos. */
      FLASH_BORDERS: `${MODULES_STOPWATCH}.flash_borders`,
    },
    SLIDE_EDITOR: {
      PROJECTING: `${MODULES}.${ModuleEnum.SLIDE_EDITOR}.projecting`,
      /** Faixa em edição no editor: `true` = playback. Só alimenta o botão da ribbon. */
      PLAYBACK_TRACK: `${MODULES}.${ModuleEnum.SLIDE_EDITOR}.playback_track`,
    },
    TIMER: {
      RUNNING: `${MODULES_TIMER}.running`,
      MODE: `${MODULES_TIMER}.mode`,
      TARGET_TIME: `${MODULES_TIMER}.target_time`,
      SHOW_TARGET_TIME: `${MODULES_TIMER}.show_target_time`,
      SHOW_ALERT: `${MODULES_TIMER}.show_alert`,
      ALERT_SECONDS: `${MODULES_TIMER}.alert_seconds`,
      /** Regressivo continua depois do zero, mostrando "-hh:mm:ss". */
      COUNT_OVERTIME: `${MODULES_TIMER}.count_overtime`,
      /** Bordas pulsando na tela e no telão durante os avisos. */
      FLASH_BORDERS: `${MODULES_TIMER}.flash_borders`,
      END_ACTION: `${MODULES_TIMER}.timer_end_action`,
      END_ACTION_AUDIO: `${MODULES_TIMER}.timer_end_data_audio`,
      END_ACTION_MUSIC: `${MODULES_TIMER}.timer_end_data_music`,
      END_ACTION_VIDEO: `${MODULES_TIMER}.timer_end_data_video`,
      END_ACTION_ONLINE_VIDEO: `${MODULES_TIMER}.timer_end_data_online_video`,
      /** "end" (hora de término, padrão) ou "duration" (duração em minutos). */
      DEFINE_BY: `${MODULES_TIMER}.define_by`,
      /** Duração usada em "duration", em minutos. */
      DURATION_MINUTES: `${MODULES_TIMER}.duration_minutes`,
      /** Abaixo da contagem: "target" (padrão), "clock", "both" ou "none". */
      SECOND_LINE: `${MODULES_TIMER}.second_line`,
      /** Avisos extras: `[{ id, seconds, libraryId, name }]` — tocam faltando `seconds`. */
      SOUND_EXTRAS: `${MODULES_TIMER}.sound_extras`,
    },
    TIMER_WORSHIP: {
      RUNNING: `${MODULES_TIMER_WORSHIP}.running`,
      MODE: `${MODULES_TIMER_WORSHIP}.mode`,
      SHOW_TARGET_TIME: `${MODULES_TIMER_WORSHIP}.show_target_time`,
      SHOW_ALERT: `${MODULES_TIMER_WORSHIP}.show_alert`,
      ALERT_SECONDS: `${MODULES_TIMER_WORSHIP}.alert_seconds`,
      /** Regressivo continua depois do zero, mostrando "-hh:mm:ss". */
      COUNT_OVERTIME: `${MODULES_TIMER_WORSHIP}.count_overtime`,
      /** Bordas pulsando na tela e no telão durante os avisos. */
      FLASH_BORDERS: `${MODULES_TIMER_WORSHIP}.flash_borders`,
      SOUND_START: `${MODULES_TIMER_WORSHIP}.sound_start`,
      SOUND_FIVE_MIN: `${MODULES_TIMER_WORSHIP}.sound_five_min`,
      SOUND_ONE_MIN: `${MODULES_TIMER_WORSHIP}.sound_one_min`,
      SELECTED_SOUND: `${MODULES_TIMER_WORSHIP}.selected_sound`,
      END_ACTION: `${MODULES_TIMER_WORSHIP}.timer_end_action`,
      END_ACTION_AUDIO: `${MODULES_TIMER_WORSHIP}.timer_end_data_audio`,
      END_ACTION_MUSIC: `${MODULES_TIMER_WORSHIP}.timer_end_data_music`,
      END_ACTION_VIDEO: `${MODULES_TIMER_WORSHIP}.timer_end_data_video`,
      END_ACTION_ONLINE_VIDEO: `${MODULES_TIMER_WORSHIP}.timer_end_data_online_video`,
      LAST_TARGET_TIME: `${MODULES_TIMER_WORSHIP}.last_target_time`,
      /** "end" (hora de término, padrão) ou "duration" (duração em minutos). */
      DEFINE_BY: `${MODULES_TIMER_WORSHIP}.define_by`,
      /** Duração usada em "duration", em minutos. */
      DURATION_MINUTES: `${MODULES_TIMER_WORSHIP}.duration_minutes`,
      /** Abaixo da contagem: "target" (padrão), "clock", "both" ou "none". */
      SECOND_LINE: `${MODULES_TIMER_WORSHIP}.second_line`,
      /**
       * Áudio de cada aviso: `{ libraryId, name }` de um áudio da Biblioteca de
       * Mídia, ou vazio para o som que vem com o programa.
       */
      SOUND_START_FILE: `${MODULES_TIMER_WORSHIP}.sound_start_file`,
      SOUND_FIVE_MIN_FILE: `${MODULES_TIMER_WORSHIP}.sound_five_min_file`,
      SOUND_ONE_MIN_FILE: `${MODULES_TIMER_WORSHIP}.sound_one_min_file`,
      /** Avisos extras: `[{ id, seconds, libraryId, name }]` — tocam faltando `seconds`. */
      SOUND_EXTRAS: `${MODULES_TIMER_WORSHIP}.sound_extras`,
    },
  },
  OPTIONS: {
    LANGUAGE: `${OPTIONS}.language`,
    THEME: `${OPTIONS}.theme`,
    /** Último tema claro em uso, para o botão de alternar saber ao que voltar. */
    THEME_LAST_LIGHT: "theme_last_light",
    MINIMIZE_ON_START: `${OPTIONS}.minimize_on_start`,
    FONT: `${OPTIONS}.font`,
    PROJECTION_FONT: `${OPTIONS}.projection_font`,
    UTILITIES_FONT: `${OPTIONS}.utilities_font`,
    UTILITIES_MONITOR: `${OPTIONS}.utilities_monitor`,
    UTILITIES_SHOW_RETURN: `${OPTIONS}.utilities_show_return`,
    SLIDE: {
      SLIDES: `${OPTIONS_SLIDE}.slides`,
      FONT: `${OPTIONS_SLIDE}.font`,
      CUSTOM_BACKGROUND: `${OPTIONS_SLIDE}.custom_background`,
      TEXT_ALIGN: `${OPTIONS_SLIDE}.text_align`,
      /** O que o duplo clique numa música toca: sung | playback | lyrics | audio. */
      DOUBLE_CLICK_ACTION: `${OPTIONS_SLIDE}.double_click_action`,
      /** O que o Shift + duplo clique toca; mesmos valores, padrão playback. */
      SHIFT_DOUBLE_CLICK_ACTION: `${OPTIONS_SLIDE}.shift_double_click_action`,
      SHOW_TITLE_FIRST_SLIDE: `${OPTIONS_SLIDE}.show_title_first_slide`,
      SHOW_PROJECTION_PROGRESS_BAR: `${OPTIONS_SLIDE}.show_projection_progress_bar`,
      CUSTOM_TEXT_FORMAT: `${OPTIONS_SLIDE}.custom_text_format`,
      TEXT_CASE: `${OPTIONS_SLIDE}.text_case`,
      TITLE_COLOR: `${OPTIONS_SLIDE}.title_color`,
      TEXT_COLOR: `${OPTIONS_SLIDE}.text_color`,
      REPEAT_COLOR: `${OPTIONS_SLIDE}.repeat_color`,
      TEXT_BG_OPACITY: `${OPTIONS_SLIDE}.text_bg_opacity`,
      TEXT_BG_BLUR_ENABLED: `${OPTIONS_SLIDE}.text_bg_blur_enabled`,
      TEXT_BG_BLUR: `${OPTIONS_SLIDE}.text_bg_blur`,
      TEXT_BORDER_ENABLED: `${OPTIONS_SLIDE}.text_border_enabled`,
      TEXT_BORDER_COLOR: `${OPTIONS_SLIDE}.text_border_color`,
      TEXT_BORDER_WIDTH: `${OPTIONS_SLIDE}.text_border_width`,
      TEXT_BORDER_RADIUS: `${OPTIONS_SLIDE}.text_border_radius`,
      TITLE_SIZE: `${OPTIONS_SLIDE}.title_size`,
      BODY_SIZE: `${OPTIONS_SLIDE}.body_size`,
      AUX_SIZE: `${OPTIONS_SLIDE}.aux_size`,
      AUX_COLOR: `${OPTIONS_SLIDE}.aux_color`,
      BG_TRANSPARENT: `${OPTIONS_SLIDE}.bg_transparent`,
      BG_COLOR: `${OPTIONS_SLIDE}.bg_color`,
      BG_IMAGE: `${OPTIONS_SLIDE}.bg_image`,
      BG_POSITION: `${OPTIONS_SLIDE}.bg_position`,

      SHADOW_ENABLED: `${OPTIONS_SLIDE}.shadow_enabled`,
      SHADOW_COLOR: `${OPTIONS_SLIDE}.shadow_color`,
      SHADOW_BLUR: `${OPTIONS_SLIDE}.shadow_blur`,
      SHADOW_OFFSET_X: `${OPTIONS_SLIDE}.shadow_offset_x`,
      SHADOW_OFFSET_Y: `${OPTIONS_SLIDE}.shadow_offset_y`,

      CUSTOM_RETURN_TEXT_FORMAT: `${OPTIONS_SLIDE}.custom_return_text_format`,
      RETURN_TEXT_CASE: `${OPTIONS_SLIDE}.return_text_case`,
      FONT_SIZE_NEXT: `${OPTIONS_SLIDE}.font_size_next`,
      /** Escala (%) do texto das músicas na tela principal, sobre o tamanho configurado. Padrão 100. */
      MAIN_TEXT_SCALE: `${OPTIONS_SLIDE}.main_text_scale`,
      /** Escala (%) do texto das músicas no retorno de palco (atual e próximo). Padrão 100. */
      RETURN_TEXT_SCALE: `${OPTIONS_SLIDE}.return_text_scale`,
      AFFECT_EXTERNAL_SLIDES: `${OPTIONS}.affect_external_slides`,

      // Fundo da tela de retorno (independente do fundo dos slides)
      CUSTOM_RETURN_BACKGROUND: `${OPTIONS_SLIDE}.custom_return_background`,
      RETURN_BG_TOP_COLOR: `${OPTIONS_SLIDE}.return_bg_top_color`,
      RETURN_BG_TOP_POSITION: `${OPTIONS_SLIDE}.return_bg_top_position`,
      RETURN_BG_BOTTOM_COLOR: `${OPTIONS_SLIDE}.return_bg_bottom_color`,
      RETURN_BG_BOTTOM_POSITION: `${OPTIONS_SLIDE}.return_bg_bottom_position`,

      // Formatação de texto do retorno — expandido
      RETURN_HEIGHT_BOTTOM: `${OPTIONS_SLIDE}.return_height_bottom`,
      RETURN_FONT_SIZE_COVER: `${OPTIONS_SLIDE}.return_font_size_cover`,
      RETURN_FONT_SIZE_LYRIC: `${OPTIONS_SLIDE}.return_font_size_lyric`,
      // Topo (slide atual)
      RETURN_TOP_TEXT_CASE: `${OPTIONS_SLIDE}.return_top_text_case`,
      RETURN_TOP_TEXT_ALIGN: `${OPTIONS_SLIDE}.return_top_text_align`,
      // Rodapé (próxima frase)
      RETURN_BOTTOM_TEXT_CASE: `${OPTIONS_SLIDE}.return_bottom_text_case`,
      RETURN_BOTTOM_TEXT_ALIGN: `${OPTIONS_SLIDE}.return_bottom_text_align`,
    },
    ALWAYS_ON_TOP: `${OPTIONS}.always_on_top`,
    SHOW_PROJECTIONS_IN_TASKBAR: `${OPTIONS}.show_projections_in_taskbar`,
    /** Efeito de exibição/fechamento de janelas auxiliares no desktop: `"fade"`, `"none"` ou `"system"`. */
    WINDOW_ANIMATION: `${OPTIONS}.window_animation`,
    /** Duração do fade de exibição de janelas auxiliares no desktop (ms). */
    WINDOW_ANIMATION_DURATION: `${OPTIONS}.window_animation_duration`,
    FILE_PROJECTION: {
      ALWAYS_ON_TOP: `${OPTIONS_FILE_PROJECTION}.always_on_top`,
      BACKGROUND_ENABLED: `${OPTIONS_FILE_PROJECTION}.background_enabled`,
      FADE: `${OPTIONS_FILE_PROJECTION}.fade`,
      FADE_DURATION: `${OPTIONS_FILE_PROJECTION}.fade_duration`,
      FULLSCREEN: `${OPTIONS_FILE_PROJECTION}.fullscreen`,
      SHOW_RETURN: `${OPTIONS_FILE_PROJECTION}.show_return`,
      /** Quem gera e apresenta PowerPoint: "auto" | "powerpoint" | "libreoffice". */
      PRESENTATION_ENGINE: `${OPTIONS_FILE_PROJECTION}.presentation_engine`,
    },
    // A projeção de URL não tem preferência própria além da tela de retorno:
    // tela cheia e "sempre no topo" seguem as de projeção de arquivo, como já
    // era antes desta seção existir.
    SITE_PROJECTION: {
      SHOW_RETURN: `${OPTIONS_SITE_PROJECTION}.show_return`,
    },
    FULLSCREEN: `${OPTIONS}.fullscreen`,
    LAST_DB_CHECK: `${OPTIONS}.last_db_check`,
    LAST_APP_CHECK: `${OPTIONS}.last_app_check`,
    LAST_RUN_VERSION: `${OPTIONS}.last_run_version`,
    DISABLED_ALBUMS: `${OPTIONS}.disabled_albums`,
    SKIP_RELEASE_NOTES_VERSION: `${OPTIONS}.skip_release_notes_version`,
    SKIP_UPDATE_NOTIFICATION_VERSION: `${OPTIONS}.skip_update_notification_version`,
    SKIP_STARTUP_CHECK: `${OPTIONS}.skip_startup_check`,
    /** A verificação inicial já foi apresentada uma vez; é de instalação nova. */
    STARTUP_CHECK_DONE: `${OPTIONS}.startup_check_done`,
    /** Exibe a dica de abertura na próxima inicialização. */
    SHOW_STARTUP_TIPS: `${OPTIONS}.show_startup_tips`,
    USE_BETA_UPDATES: `${OPTIONS}.use_beta_updates`,
    CHECK_UPDATES_ON_START: `${OPTIONS}.check_updates_on_start`,
    AUTO_DOWNLOAD_UPDATES: `${OPTIONS}.auto_download_updates`,
    AUTO_CACHE_MEDIA: `${OPTIONS}.auto_cache_media`,
    /** Abre arquivos de áudio/vídeo da liturgia no programa padrão do SO. */
    USE_SYSTEM_MEDIA_PLAYER: `${OPTIONS}.use_system_media_player`,
    STORAGE_QUOTA_GB: `${OPTIONS}.storage_quota_gb`,
    /**
     * Estado (modo, tamanho e posição) das janelas COMUNS, por feature —
     * gravado e lido só pelo processo principal: `operador` e `main` (janela
     * principal no Windows). Projeções são fullscreen e não entram aqui.
     */
    WINDOWS: `${OPTIONS}.windows`,
    OPEN_RETURN: `${OPTIONS}.open_return`,
    OPEN_OPERATOR: `${OPTIONS}.open_operator`,
    /** Abre a projeção independente do relógio ao iniciar o desktop. */
    CLOCK_PROJECTION_ON_BOOT: `${OPTIONS}.clock_projection_on_boot`,
    DISPLAYS: {
      PREFERRED: `${OPTIONS_DISPLAYS}.monitor_preferred`,
      /** Papel de monitor escolhido por módulo. */
      FEATURE_ROLES: `${OPTIONS_DISPLAYS}.features`,
      /** Identidade de monitor escolhida apenas para uma feature no desktop. */
      FEATURE_DISPLAYS: `${OPTIONS_DISPLAYS}.feature_displays`,
      /** Monitor atribuído a cada papel. */
      ROLES: `${OPTIONS_DISPLAYS}.roles`,
      PRIMARY: `${OPTIONS_DISPLAYS}.monitor_primary`,
      SECONDARY: `${OPTIONS_DISPLAYS}.monitor_secondary`,
      ONLINE_VIDEO: `${OPTIONS_DISPLAYS}.online_video`,
      ONLINE_VIDEO_RETURN: `${OPTIONS_DISPLAYS}.online_video_return`,
    },
    SELECTED_IP: `${OPTIONS}.selected_ip`,
    START_WITH_OS: `${OPTIONS}.start_with_os`,
    TELEMETRY: `${OPTIONS}.telemetry`,
    TELEMETRY_ID: `${OPTIONS}.telemetry_id`,
    YOUTUBE_ACTION: `${OPTIONS}.youtube_action`,
    /** Modo de exibição em Vídeos On-line e Meus Vídeos Online: `"grid"` (Miniaturas) ou `"list"` (Lista). */
    ONLINE_VIDEO_VIEW_MODE: `${OPTIONS}.online_video_view_mode`,
    DEV: {
      DEVTOOLS_MAIN_WINDOW: `${OPTIONS}.dev.devtools_main_window`,
      DEVTOOLS_PROJECTIONS: `${OPTIONS}.dev.devtools_projections`,
      LOGS_TERMINAL: `${OPTIONS}.dev.logs_terminal`,
      ALLOW_HTTP_ROOT: `${OPTIONS}.dev.allow_http_root`,
    },
    ONLINE_VIDEO_PROJECTION: {
      ALWAYS_ON_TOP: `${OPTIONS_ONLINE_VIDEO_PROJECTION}.always_on_top`,
      SHOW_RETURN: `${OPTIONS_ONLINE_VIDEO_PROJECTION}.show_return`,
      FULLSCREEN: `${OPTIONS_ONLINE_VIDEO_PROJECTION}.fullscreen`,
      /** Toca pelo app, sem anúncios, baixando o vídeo no computador; false volta ao player do YouTube. Só no desktop; default true. */
      DOWNLOAD: `${OPTIONS_ONLINE_VIDEO_PROJECTION}.download`,
      /** Altura máxima do download: 480, 720 ou 1080 (default). */
      MAX_HEIGHT: `${OPTIONS_ONLINE_VIDEO_PROJECTION}.max_height`,
    },
    /*
     * Integrações de terceiros. Aqui só cabe o que é EXIBÍVEL ao usuário
     * (nome do perfil conectado). Client Secret e token vivem fora do
     * `user_data`, em `storage/canva_secrets.json` cifrado pelo main —
     * `user_data` é sincronizado entre janelas e não pode carregar segredo.
     * Espelho de `PROFILE_PATH` em electron/main/canva/index.js.
     */
    INTEGRATIONS: {
      CANVA: {
        ROOT: `${OPTIONS_INTEGRATIONS}.canva`,
        PROFILE: `${OPTIONS_INTEGRATIONS}.canva.profile`,
        /**
         * A sessão do SITE (cookies) foi conferida e deu certo.
         *
         * Não é deduzido de cookie: o Canva grava `CDI`/`CL`/`_cfuvid` para
         * qualquer visitante, e contar isso premiava "sessão ativa" sem login.
         * O valor só é gravado pelo desafio de `webSession.verificar()` e é
         * limpo quando a projeção cai na tela de login.
         */
        WEB_SESSION: `${OPTIONS_INTEGRATIONS}.canva.web_session`,
        /**
         * Como um design do Canva é projetado: `"pdf"` (exporta e projeta pelo
         * leitor do app) ou `"site"` (a página do Canva ao vivo, que exige a
         * sessão web). Default `pdf` — é o que não depende de gesto nenhum
         * de terceiro.
         */
        PROJECT_AS: `${OPTIONS_INTEGRATIONS}.canva.project_as`,
        /**
         * Qualidade pedida ao export em PDF: `"regular"` ou `"pro"`.
         *
         * Default `regular`: é o que funciona em qualquer conta, inclusive sem
         * Canva Pro. `pro` pede a saída premium e pode falhar com
         * `license_required` quando o design tem elemento premium não pago —
         * nesse caso o export refaz em `regular` e a tela avisa. Ver
         * `electron/main/canva/export.js`.
         */
        EXPORT_QUALITY: `${OPTIONS_INTEGRATIONS}.canva.export_quality`,
      },
    },
  },
  STORAGE: {
    BIBLE_DOWNLOADED_VERSIONS: `${STORAGE}.bible_downloaded_versions`,
  },
  SHELL: {
    LITURGY_COLLAPSED: "shell.liturgy_collapsed",
    LITURGY_VISIBLE: "shell.liturgy_visible",
    IS_DARK: "is_dark",
    IS_DEV: "is_dev",
    IS_MOBILE: "is_mobile",
    IS_DESKTOP: "is_desktop",
    IS_ONLINE: "is_online",
    POPUP: "popup",
    APP_UPDATE_AVAILABLE: "app_update_available",
    APP_UPDATE_VERSION: "app_update_version",
    /** AppData: id do módulo da aba ativa (o que está à vista). */
    ACTIVE_MODULE: "active_module",
  },
  REMOTE: {
    IS_CONNECTED: "remote.is_connected",
    URL: "remote.url",
    TOKEN: "remote.token",
  },
  PROJECTION: {
    LJ_BACKGROUND_PROJECTION: "lj_background_projection",
    LJ_FILE_PROJECTION: "lj_file_projection",
    LJ_YOUTUBE_PROJECTION: "lj_youtube_projection",
  },
  CHAT: {
    AUTO_OPEN: "chat.auto_open",
    IS_PINNED: "chat.is_pinned",
  },
};
