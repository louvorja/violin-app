/**
 * BroadcastTypes — contratos do canal BroadcastChannel("louvorja").
 *
 * Usar BROADCAST_TYPE.* em vez de strings literais em emissores e receptores.
 *
 * Categorias:
 *   - Cross-window: funcionam entre janelas/abas do mesmo origin. No Electron
 *     (>= 41) também cruzam BrowserWindows desde que sandbox: false e mesma
 *     origem (garantido em windowFactory.js). Ver docs/broadcast.md.
 *     Para sync de UserData usamos canal duplo (broadcast + IPC) por
 *     resiliência — alguns drivers podem ser flaky.
 *   - In-app: emitidos por hotkeys/HTTP e consumidos na mesma janela.
 *   - Planejado: definido mas ainda não emitido; reservado para uso futuro.
 * @category helper-puro — Só tipos e constantes; sem APIs Vue.
 */

import type { PlaybackClock } from "@/helpers/PlaybackClock";

export const BROADCAST_TYPE = Object.freeze({
  // ─── Cross-window ────────────────────────────────────────────────────────

  /** Slide de fontes não musicais (ex.: editor). Música usa o snapshot
   *  validado do Presentation Core abaixo; não publique música por aqui. */
  SLIDE_CHANGE: "slide_change",
  /** Snapshot canônico de música, validado nas fronteiras e relayado por SSE. */
  MUSIC_PRESENTATION_SNAPSHOT: "music_presentation_snapshot",
  REQUEST_MUSIC_PRESENTATION_SNAPSHOT: "request_music_presentation_snapshot",

  /** Relógio da faixa e trecho do slide atual, para as barras de progresso das
   *  janelas de projeção, retorno e operador andarem sozinhas. Emitido a cada
   *  troca de slide e quando o relógio muda (pausa, retomada, salto).
   *  Payload: SlideProgressPayload */
  SLIDE_PROGRESS: "slide_progress",

  /** Deck completo para Operator/controle remoto, correlacionado por
   *  presentation_session. O snapshot canônico só leva slide atual/próximo. */
  SLIDES_DATA: "slides_data",

  /** Solicitação de navegação para um slide específico. Emitido por Operator.
   *  Payload: { index, _command_ts? }; recebido por useSlides. */
  GO_TO_SLIDE: "go_to_slide",

  /** Estado canônico e versionado publicado pela janela principal. */
  BIBLE_VERSE: "bible_verse",
  /** Pedido transitório de troca de versículo. A janela principal valida e publica BIBLE_VERSE. */
  BIBLE_VERSE_INTENT: "bible_verse_intent",

  /** Formatação da Bíblia mudou (cor/fonte/tamanho/fundo). Emitido por
   *  bible/Index.vue ao alterar fmt.*. Recebido por: ProjectionBible. */
  BIBLE_FORMAT_CHANGED: "bible_format_changed",

  /** Fonte dos slides de música alterada nas Opções. Emitido por: AppMenuOpcoes.
   *  Recebido por: useSlideStyle (re-le options.slide.font). */
  SLIDE_FONT_CHANGED: "slide_font_changed",

  /** Ação da ribbon contextual da Bíblia (Limpar Texto, Verso Anterior, etc).
   *  Emitido por: RibbonBar. Recebido por: bible/Index.vue. */
  BIBLE_RIBBON_ACTION: "bible_ribbon_action",

  /** Solicita o último BIBLE_VERSE canônico à janela principal. */
  REQUEST_BIBLE_STATE: "request_bible_state",

  // ─── Libras ────────────────────────────────────────────────────────────────

  /** Ativa/desativa a tradução Libras na projeção.
   *  Payload: { enabled: boolean }
   *  Emitido por: ShellTools ou ribbon. Recebido por: Projection. */
  LIBRAS_TOGGLE: "libras_toggle",

  /** Texto traduzido para Libras (gloss) para exibição.
   *  Payload: { gloss: string, original: string }
   *  Emitido por: useLibras composable. Recebido por: Projection, Obs. */
  LIBRAS_TRANSLATE: "libras_translate",

  /** Solicita reemissão do estado atual do Libras. Emitido por
   *  LibrasOverlay ao montar. Recebido por: main.js — que reemite LIBRAS_TOGGLE. */
  REQUEST_LIBRAS_STATE: "request_libras_state",

  // ─── Pattern genérico de projeção de módulo ──────────────────────────────

  /** Estado canônico versionado do módulo, publicado pela janela principal. */
  MODULE_PROJECTION_VALUE: "module_projection_value",
  /** Pedido transitório de atualização do módulo; a janela principal atribui revisão. */
  MODULE_PROJECTION_INTENT: "module_projection_intent",

  /** Formatação de algum módulo mudou. Payload: { module, key, value }.
   *  Emitido por: useModuleFormat. Recebido por: ModuleProjection. */
  MODULE_FORMAT_CHANGED: "module_format_changed",

  /** Solicita snapshot do módulo à janela principal. Payload: { module: string }. */
  REQUEST_MODULE_STATE: "request_module_state",

  /** Ação ribbon contextual de qualquer módulo. Payload: { module, action }.
   *  Emitido por: RibbonBar. Recebido por: módulo correspondente. */
  MODULE_RIBBON_ACTION: "module_ribbon_action",

  /** Ordena o fechamento da janela de projeção de um módulo genérico.
   *  Payload: { module: string }
   *  Emitido por: main.js (tecla ESC). Recebido por: ModuleProjection — que
   *  fecha a própria janela. Necessário também no web/PWA, onde window.open
   *  com noopener não devolve referência para o Projection.close() fechar. */
  MODULE_PROJECTION_CLOSE: "module_projection_close",

  /** A projeção de um módulo foi LIGADA.
   *  Payload: { module: string }
   *  Emitido por: `Screen.vue`, quando o operador clica em "Projetar" e há
   *  Projeção de Fundo aberta — aí não há janela, e era a existência dela que
   *  dizia "isto está no ar". Emitido por: `BackgroundProjection.vue`.
   *  Sem isto, qualquer VALOR emitido pelo módulo (o contador andando, o relógio
   *  dando a hora) apareceria no telão sozinho: o fluxo de valor não é estado
   *  de projeção. */
  MODULE_PROJECTION_OPEN: "module_projection_open",

  /** Uma janela de projeção sumiu — por ESC, pelo X ou pelo sistema.
   *  Payload: { feature: string } (PROJECTION_TYPE.* ou id do módulo)
   *  Emitido por: as views de projeção (useProjectionCloseNotice). Recebido por:
   *  Shell — que desliga o estado que ficaria marcando projeção ligada. */
  PROJECTION_CLOSED: "projection_closed",

  /** "Limpar tela": cobre a tela principal e o retorno com o fundo configurado
   *  em Opções; o conteúdo segue rodando por baixo.
   *  Payload: { active: boolean }
   *  Emitido por: presentation_mode. Recebido por: as views de projeção e
   *  retorno (ProjectionClearScreen) e o espelho do módulo. */
  PROJECTION_CLEAR: "projection_clear",

  /** Janela de projeção recém-aberta pedindo o estado da tela limpa — o cache
   *  do Broadcast é por janela. Respondido pelo presentation_mode. */
  REQUEST_PROJECTION_CLEAR: "request_projection_clear",

  /** Imagem ou vídeo só no retorno de palco (letra para o louvor especial,
   *  recado para quem está no palco). Cobre o retorno; a tela principal não muda.
   *  `type: "blank"` esconde o conteúdo do retorno e mostra só o fundo.
   *  Payload: { active: boolean, type?: "image" | "video" | "blank", url?: string, title?: string, id?: string }
   *  Emitido por: presentation_mode e o Esc. Recebido por: views de retorno. */
  RETURN_OVERRIDE: "return_override",

  /** Relógio do vídeo só no retorno: o som sai do player da janela principal,
   *  e o retorno (mudo) acompanha. Payload: VideoMediaState + `id` do override.
   *  Emitido por: presentation_mode. Recebido por: ReturnOverride. */
  RETURN_OVERRIDE_STATE: "return_override_state",

  /** Retorno recém-aberto pedindo o conteúdo exclusivo dele. */
  REQUEST_RETURN_OVERRIDE: "request_return_override",

  /** O que o vídeo de uma tela real está fazendo de fato (não o que o player
   *  acha que mandou). Uma vez por segundo enquanto há vídeo na tela.
   *  Payload: { screen: "main" | "return", playback_id, isPaused, currentTime, sentAt }
   *  Emitido por: FileProjection e FileProjectionReturn. Recebido por:
   *  presentation_mode, que avisa nas miniaturas quando a tela diverge do player. */
  SCREEN_VIDEO_REPORT: "screen_video_report",

  /** Uma janela de projeção acabou de montar — a primeira vez ou depois de um F5.
   *  Payload: { feature: string }. Emitido por: as views de projeção
   *  (useProjectionCloseNotice). Recebido por: Shell, que cancela o desligamento
   *  pendente de uma janela que só recarregou. */
  PROJECTION_OPENED: "projection_opened",

  /** Texto do painel de recados. Emitido por message_board/Index.vue.
   *  Recebido por: (recepção futura). */
  MESSAGE_BOARD: "message_board",

  /** Barreira compartilhada de encerramento de mídia/projeção, emitida por
   *  Media.close e outros donos; limpa também caches de replay. */
  MEDIA_CLOSE: "media_close",

  /** Estado do player de mídia do desktop (o que estiver em reprodução).
   *  Payload: snapshot de `useMedia().snapshot()` — título, origem, posição,
   *  duração e capacidades. Relayado aos clientes SSE (`media_state`). */
  MEDIA_STATE: "media_state",

  /** Estado do cronômetro (tempo, modo, voltas).
   *  Payload: snapshot de `modules/stopwatch/state.ts`. Relayado aos clientes
   *  SSE (`stopwatch_state`). */
  STOPWATCH_STATE: "stopwatch_state",

  /** Projeção de arquivo (imagem/vídeo/PDF) vindo de liturgia ou outro módulo.
   *  Payload: { url, type, playback_id, title?, page?, totalPages? }
   *  Emitido por: liturgy (arquivo). Recebido por: Projection. */
  FILE_PROJECTION: "file_projection",

  /** Revisão nova do reparo virtual do vídeo em projeção (ver VideoRepairQueue).
   *  Payload: { playback_id, url }. A janela troca a fonte no mesmo elemento, sem
   *  transição, e retoma no tempo do som. */
  FILE_PROJECTION_SOURCE: "file_projection_source",

  /** Navegação de PDF e resposta de metadados.
   *  Payload: { playback_id, page, totalPages?, source: "operator" | "projection" }.
   *  O ID impede que um arquivo anterior altere a projeção ativa. */
  FILE_PROJECTION_PAGE: "file_projection_page",

  /** Zoom de imagem ou página de PDF nas telas: o recorte que o operador escolheu.
   *  Payload: { key: playback_id | url, page, scale, cx, cy } (centro em frações 0–1).
   *  Emitido por: presentation_mode. Recebido por: FileProjection, FileProjectionReturn,
   *  BackgroundProjection, BackgroundProjectionReturn e os espelhos do módulo. */
  FILE_PROJECTION_ZOOM: "file_projection_zoom",

  /** Tela recém-aberta pedindo o recorte atual. Respondido pelo presentation_mode. */
  REQUEST_FILE_PROJECTION_ZOOM: "request_file_projection_zoom",
  /** Snapshot versionado dos anúncios, emitido pela janela principal. */
  ANNOUNCEMENTS_STATE: "announcements_state",
  /** Atualização pequena de navegação dentro do deck ativo. */
  ANNOUNCEMENTS_POSITION: "announcements_position",
  /** Nova seleção do operador. A janela principal atribui a revisão. */
  ANNOUNCEMENTS_INTENT: "announcements_intent",
  /** Pede o snapshot corrente para uma janela aberta ou reaberta. */
  REQUEST_ANNOUNCEMENTS_STATE: "request_announcements_state",
  ANNOUNCEMENTS_CONTROL: "announcements_control",

  /** Projeção de fundo (imagem/vídeo) do módulo Projeção de Fundo.
   *  Payload: { url: string, type: "image" | "video", title?: string }
   *  Emitido por: background_projection. Recebido por: BackgroundProjection. */
  BACKGROUND_PROJECTION: "background_projection",

  /** Projeção de vídeo online (YouTube) via useMedia.openYouTube.
   *  Payload: { url: string, type: "youtube", title?: string }
   *  Emitido por: useMedia.ts (openYouTube). Recebido por: FileProjection.vue. */
  ONLINE_VIDEO_PROJECTION: "online_video_projection",

  /** Projeção de URL (item Site da liturgia ou design do Canva).
   *  Payload: { source: "liturgy" | "canva" }
   *  Emitido por: ProjectionWindows.openSiteWindow. Recebido por: Som de Fundo. */
  SITE_PROJECTION: "site_projection",

  /** Notifica que o wallpaper/background settings foi alterado.
   *  Payload: {} (vazio — as views recarregam do IndexedDB)
   *  Emitido por: RibbonWallpaperSettings.vue, AppMenuOpcoes.vue
   *  Recebido por: BackgroundProjection, FileProjection, etc. */
  WALLPAPER_UPDATE: "wallpaper_update",
  FILE_PROJECTION_BG_UPDATE: "file_projection_bg_update",

  /** Imagem de fundo da tela de retorno (topo/rodapé) foi alterada.
   *  Payload: {} (vazio — as views re-leem do IndexedDB via refreshReturnBg)
   *  Emitido por: AppMenuOpcoes (após pick/remove de imagem retorno).
   *  Recebido por: useSlideStyle (re-resolve blob URLs do IndexedDB). */
  RETURN_BG_CHANGED: "return_bg_changed",
  SLIDE_BG_CHANGED: "slide_bg_changed",

  /** Sincronização de vídeo entre o player principal e a projeção.
   *  Payload: { currentTime, isPaused, duration, sentAt, playback_id, revision,
   *             sampledAt, position, playing, rate, clockAnchor }
   *  Emitido por: useMedia.ts (onTimeUpdate + goToTime + pause/play ou
   *  resposta ao reopen do player YouTube).
   *  Recebido por: projeções de arquivo e retorno, inclusive YouTube. */
  VIDEO_STATE: "video_state",

  /** Solicita um VIDEO_STATE fresco para reabrir arquivo ou YouTube. */
  REQUEST_VIDEO_STATE: "request_video_state",

  /** Força a RibbonBar a selecionar uma página específica.
   *  Payload: { pageId: string } */
  RIBBON_SELECT_PAGE: "ribbon:select_page",

  /** Solicita reemissão do estado atual do slide. Emitido por janelas
   *  secundárias (Popup) ao montar para sincronizar com o estado da janela
   *  principal — sem isso, broadcasts são "fire-and-forget" e janelas que
   *  abrem depois ficam vazias até a próxima troca de slide.
   *  Recebido por: useSlides (re-emite SLIDE_CHANGE). */
  REQUEST_SLIDE_STATE: "request_slide_state",

  /** Solicita reemissão do estado atual dos overlays. Emitido por
   *  OverlayRenderer ao montar em janelas que abriram depois do overlay
   *  já estar ativo. Payload: {}
   *  Recebido por: useOverlayState (re-lê UserData). */
  REQUEST_OVERLAY_STATE: "request_overlay_state",

  /** Alteração na config do overlay (salva no IndexedDB).
   *  Recebido por: useOverlayState (re-lê do IndexedDB). */
  OVERLAY_CONFIG_CHANGED: "overlay_config_changed",

  /** Mensagem de chat entre dispositivos.
   *  Payload: { id, sender, deviceId?, text, timestamp }
   *  Emitido por: useChat (app local) e SSE bridge (devices remotos).
   *  Recebido por: useChat (atualiza UI). */
  CHAT_MESSAGE: "chat_message",

  // ─── Telemetria: replay de erros das janelas auxiliares ─────────────────

  /** Uma janela auxiliar pergunta qual é a sessão de gravação da janela
   *  principal. Payload: {}
   *  Emitido por: Telemetry (janelas auxiliares) ao iniciar.
   *  Recebido por: Telemetry (janela principal, responde com TELEMETRY_SESSION). */
  TELEMETRY_SESSION_REQUEST: "telemetry_session_request",

  /** Sessão de gravação atual da janela principal. Payload: TelemetrySessionPayload
   *  Emitido por: Telemetry (janela principal) ao iniciar, ao trocar de sessão
   *  e em resposta a TELEMETRY_SESSION_REQUEST.
   *  Recebido por: Telemetry (janelas auxiliares, que a gravam nos próprios erros). */
  TELEMETRY_SESSION: "telemetry_session",

  /** Uma janela auxiliar teve um erro real e o replay da principal precisa
   *  estar gravando quando o operador olhar. Payload: {}
   *  Emitido por: Telemetry (janelas auxiliares).
   *  Recebido por: Telemetry (janela principal, inicia a gravação). */
  TELEMETRY_ERROR_SEEN: "telemetry_error_seen",

  // ─── In-app (hotkeys / HTTP events → módulos) ────────────────────────────

  /** Texto sorteado via HTTP externo (número ou nome). Recebido por: módulo draw. */
  DRAWING_TEXT: "drawing_text",

  /** Solicita música anterior no álbum/liturgia. Emitido por ⌘← / Ctrl+←. */
  MEDIA_PREV_MUSIC: "media:prev_music",

  /** Solicita próxima música no álbum/liturgia. Emitido por ⌘→ / Ctrl+→. */
  MEDIA_NEXT_MUSIC: "media:next_music",

  /** Espaço ou Pause com o foco na projeção ou no retorno. Recebido por: main-shell (play/pausa). */
  MEDIA_PLAY_PAUSE: "media:play_pause",

  /** Abre diálogo de nova anotação na liturgia. Emitido por ⇧⌘N / Ctrl+Shift+N. */
  LITURGY_NEW_ANNOTATION: "liturgy:new_annotation",

  /** Ação contextual do Ribbon da Liturgia para itens, notas, bloqueio e biblioteca. */
  LITURGY_RIBBON_ACTION: "liturgy:ribbon_action",

  // ─── Sync de userdata cross-window ───────────────────────────────────────

  /** Mudança em UserData (options.*, theme, etc.) propagada de uma janela
   *  para todas as outras (Projection, Operator, ObsBible…). Sem isso, mexer
   *  em "Fundo personalizado" ou "Tamanho de fonte" nas Opções da janela
   *  principal não chega à janela de projeção, porque cada BrowserWindow
   *  tem seu próprio Pinia store.
   *  Payload: { path: string, value: unknown, _src?: string } */
  USERDATA_PATCH: "userdata:patch",

  /** Documentos do culto (`liturgy.library`) mudaram em outra janela.
   *  Payload: { from: string }. Emitido por `helpers/WorshipDocs`. */
  WORSHIP_DOCS_CHANGED: "worship_docs_changed",

  // ─── YouTube projection bidirectional sync ────────────────────────────────

  /** Estado atual do YouTube na projeção (broadcast da janela de projeção para
   *  o módulo). Payload: { currentTime: number, isPaused: boolean, duration: number } */
  YOUTUBE_STATE: "youtube_state",

  /** Comando de controle enviado do módulo para a janela de projeção.
   *  Payload: { action: "play" | "pause" | "seekTo" | "setVolume", value?: number } */
  YOUTUBE_CONTROL: "youtube_control",
} as const);

export type BroadcastTypeValue = (typeof BROADCAST_TYPE)[keyof typeof BROADCAST_TYPE];

// ─── Interfaces de payload ──────────────────────────────────────────────────

export interface SlideChangePayload {
  slide_index: number;
  slide: Record<string, unknown> | null;
  next_slide: Record<string, unknown> | null;
  title?: string;
  progress: number;
  total_slides: number;
  playback_id?: string;
  presentation_revision?: number;
  presentation_session?: string;
  /** Timestamp de emissão (Date.now()) para medir latência cross-window. */
  _ts?: number;
}

export interface SlideProgressPayload {
  slide_index: number;
  /** 0-100, no instante do envio. */
  slide_progress: number;
  playback_id?: string;
  /** Revision of the slide selection this progress belongs to. */
  presentation_revision?: number;
  clock?: PlaybackClock;
  /** Duração da faixa, em segundos. */
  duration?: number;
  /** Trecho da faixa ocupado pelo slide, em segundos; ausente sem marcações. */
  slide_start?: number;
  slide_end?: number;
}

export interface SlidesDataPayload {
  slides: Record<string, unknown>[];
  title: string;
  slide_index: number;
  /** ID correlacionável da tentativa de reprodução que originou os slides. */
  playback_id?: string;
}

export interface GoToSlidePayload {
  index: number;
}

export interface TelemetrySessionPayload {
  session_id: string;
}

export interface BibleVersePayload {
  text: string;
  reference: string;
  book?: string;
  book_id?: number;
  chapter?: number | string;
  verses?: number[];
  version?: string;
  version_id?: number;
  active: boolean;
}

export interface MessageBoardPayload {
  text: string;
  active: boolean;
}

export interface DrawingTextPayload {
  text: string;
}

export interface BroadcastMessage {
  type: string;
  payload: unknown;
}
