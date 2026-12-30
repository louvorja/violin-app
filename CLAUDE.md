# LouvorJA — Vue.js

Sistema de apresentação de letras de músicas e conteúdo bíblico para uso em cultos e eventos religiosos. Versão web/desktop do sistema original em Delphi (`louvorja-desktop`).

> **Contexto para agentes:** comece por `AGENTS.md` e use `docs/architecture.md` como a visão arquitetural atual. Este arquivo conserva detalhes e contexto histórico; quando houver conflito, o código e esses dois documentos prevalecem.

## Fluxo de branches e releases (`dev` → `main`)

- **`dev` (pré-`main`):** é a branch padrão de integração contínua. Todo desenvolvimento diário, correções, funcionalidades, pull requests e pushes rotineiros devem ir para `dev` (ou a partir de branches abertas contra `dev`).
- **Betas ficam na `dev`:** uma versão com sufixo (`-beta.N`, `-preview.N`…) é cortada inteira na `dev` — commit de versão, tag anotada e release de prévia — e **não vai para a `main`**. A tag basta para o workflow de release gerar os instaladores, e o app desktop acha a beta pela release do GitHub, não pela `main`.
- **`main` (somente versões estáveis):** `main` é bloqueada para commits diretos do dia a dia e reservada **exclusivamente para a publicação de versões estáveis**. O workflow `.github/workflows/deploy.yaml` publica o site/PWA direto a partir de `main`, para todos os usuários e sem canal de prévia: qualquer push ali, inclusive o de uma beta, vira produção web em minutos.
- **Processo de release:** para uma versão estável, integre `dev` em `main` conforme `docs/releasing.md` (commit de versão + tag anotada `v<versão>`, publicando o rascunho no GitHub antes de expor a nova versão em `main`) e mantenha `dev` sincronizada após a release. Para uma beta, siga o mesmo roteiro parando antes do push na `main`.

## Stack

- **Vue 3** + Composition API
- **Reka UI** (headless) sob os primitivos próprios em `src/components/ui/` — o Vuetify saiu do projeto
- **Pinia 3** (estado global)
- **Vue Router 5**
- **Vue I18n 11** (PT/ES)
- **Vite 7** (build)
- **vuedraggable** (drag-and-drop)
- **vue-fullscreen** (projeção fullscreen)
- **vue3-shortkey** (atalhos de teclado)

## Estrutura

```
src/
├── App.vue
├── main.js
├── i18n.js
├── assets/
├── components/          # Componentes reutilizáveis globais
│   ├── Toolbar.vue
│   ├── ToolbarItem.vue
│   ├── Window.vue
│   ├── Player.vue
│   ├── FullscreenPlayer.vue
│   ├── Slide.vue
│   ├── DataTable.vue
│   ├── MusicMenuTable.vue
│   ├── ModuleContainer.vue
│   ├── CustomizationBar.vue
│   ├── CustomizationTools.vue
│   ├── LetterPagination.vue
│   ├── Search.vue
│   ├── Select.vue
│   ├── CheckBox.vue
│   └── StartupCheckDialog.vue  # Diálogo de verificação inicial + download de coletâneas/bíblia
├── composables/         # Composables Vue (singleton ou por componente)
│   ├── useBackgroundTasks.ts   # Singleton — tarefas em segundo plano (ShellTools)
│   ├── useSyncManager.ts       # Downloads de coletâneas/bíblia + scan de integridade
│   ├── useMedia.ts             # Player de áudio/vídeo/youtube
│   ├── useBroadcastListener.ts
│   ├── useBroadcastSender.ts
│   └── useFileProjection.ts
├── config/              # Configurações centrais
│   ├── Api.ts           # URLs, tokens e fallback da API (fonte única de verdade)
│   ├── Icons.ts         # Ícones MDI
│   ├── Fonts.ts         # Config de fontes
│   ├── Theme.ts         # Temas
│   ├── Libras.ts        # URLs da API VLibras
│   └── modules/         # Config de módulos
├── helpers/             # Utilitários e serviços
│   ├── ModuleManager.js # Instala e registra módulos
│   ├── Modules.js       # Abre/fecha/minimiza módulos
│   ├── AppData.js       # Estado global (get/set por notação de ponto)
│   ├── UserData.js      # Preferências do usuário (no desktop, gravadas pelo main)
│   ├── Storage.js       # Wrapper de localStorage/sessionStorage (web) e userStore (desktop)
│   ├── DocStore.ts      # Documentos do usuário em arquivos na pasta de dados
│   ├── Database.js      # Carrega JSONs do banco com cache de sessão
│   ├── Media.js         # Controla reprodução (áudio + slides + broadcast)
│   ├── Broadcast.js     # BroadcastChannel("louvorja") — multi-listener via addEventListener
│   ├── Favorites.js     # Lista de favoritos persistida → this.$favorites
│   ├── History.js       # Histórico de músicas (MAX=50) → this.$history
│   ├── Liturgy.js       # Helper de liturgia (addMusic, clear) → this.$liturgy
│   ├── Libras.ts        # Tradução PT-BR → Libras (API VLibras, cache IndexedDB)
│   ├── DateTime.js      # Formatação de tempo HH:MM:SS
│   ├── String.js        # Limpeza e ordenação de strings UTF-8
│   ├── Path.js          # Constrói URLs para banco e arquivos
│   ├── Theme.js         # Gerencia temas visuais
│   ├── Alert.js         # Diálogos e alertas
│   ├── Popup.js         # Gerencia janelas popup
│   ├── Window.js        # Utilitários de janela
│   └── Dev.js           # Logs de desenvolvimento
├── constants/           # Constantes e enums
│   ├── UserDataKeys.ts  # KEYS.* — chaves para $appdata/$userdata (sem hardcoded)
│   ├── DbTables.ts      # Nomes das tabelas IndexedDB
│   ├── FileTypes.ts     # IMAGE_EXT, AUDIO_EXT, VIDEO_EXT
│   ├── Projection.ts    # Constantes de projeção (BACKGROUND, etc.)
│   └── Bible.ts         # BOOKS[] — mapa de livros da Bíblia
├── lang/                # Traduções globais (pt.json, es.json)
├── layout/              # Componentes de layout da shell
│   ├── Header.vue
│   ├── Menu.vue
│   ├── Apps.vue
│   ├── AppsRibbon.vue
│   ├── Modules.vue      # Renderizador dinâmico de módulos abertos
│   ├── TrayArea.vue
│   ├── Alert.vue
│   ├── Loading.vue
│   ├── Footer.vue
│   ├── SystemBar.vue
│   └── shell/
│       ├── ShellTools.vue       # Botões do header: busca, favoritos, tema, projeção fundo, background tasks
│       ├── AppMenuSincronizar.vue  # Download de coletâneas/bíblia + gerenciamento de storage
│       ├── AppMenuAtualizacoes.vue # Verificação e download de atualizações do app
│       └── AppMenuAcessibilidade.vue # Configurações de Libras (avatar, velocidade, sotaque)
├── modules/             # Módulos do sistema (ver ADR 0003)
│   ├── album/
│   ├── background_projection/  # Projeção de fundo (imagens/vídeos)
│   ├── bible/
│   ├── clock/           # Relógio digital (12h/24h, fullscreen → /clock)
│   ├── collections/
│   ├── counter/         # Contador simples
│   ├── dev/
│   ├── draw/            # Sorteio de números (fullscreen dialog)
│   ├── favorites/       # Lista de músicas favoritas (drag/drop)
│   ├── history/         # Histórico de músicas abertas
│   ├── hymnal/
│   ├── libras/          # Tradução Libras — widget VLibras + avatar Unity WebGL
│   ├── liturgy/         # Planejador de culto (drag/drop, timer regressivo)
│   ├── lyric/
│   ├── media/
│   ├── message_board/   # Painel de recados dinâmico
│   ├── musics/          # Lista de músicas + sistema de playlists
│   │   ├── composables/
│   │   │   ├── usePlaylists.ts           # CRUD de playlists com persistência
│   │   │   └── usePlaylistPlayback.ts    # Reprodução sequencial de playlists
│   │   └── components/
│   │       ├── Index.vue                 # Layout two-columns (playlist panel + songs)
│   │       ├── PlaylistPanel.vue         # Painel esquerdo: criar/renomear/excluir playlists
│   │       └── PlaylistSongs.vue         # Painel direito: músicas da playlist + play
│   ├── remote_control/
│   ├── slide_editor/    # Editor de slides (autosave sessionStorage)
│   ├── stopwatch/       # Cronômetro (alarme sonoro via Web Audio API)
│   ├── timer/   # Temporizador (alarme sonoro via Web Audio API)
│   ├── theme/
│   └── transmission/    # Links para todas as views de projeção/OBS
├── plugins/             # Plugins Vue
├── router/              # Rotas
├── stores/              # Stores Pinia
└── views/
    ├── Main.vue             # Tela principal
    ├── Popup.vue            # Janela popup para módulos
    ├── Projection.vue       # /projection — projeção fullscreen (monitor 2)
    ├── ProjectionReturn.vue # /projection/return — stage display (atual + próximo)
    ├── Obs.vue              # /obs — captura transparente para OBS (slides)
    ├── ObsBible.vue         # /obs/bible — captura OBS de versículos da Bíblia
    ├── Operator.vue         # /operator — grade de slides com navegação por teclado
    ├── Clock.vue            # /clock — relógio digital em tela cheia
    ├── LibrasOverlay.vue    # Overlay de tradução Libras (widget VLibras + gloss)
    └── Shell.vue            # Shell principal — boot, updater, startup check, layout
```

## Convenções de Módulos

Cada módulo em `src/modules/<id>/` é descrito por TypeScript. Use `src/modules/clock/` como exemplo completo e `src/types/Module.ts` como contrato.

```
<id>/
├── manifest.ts          # Exporta module e, opcionalmente, contextualPages
├── index.ts             # Registra o runtime do módulo
├── components/          # Componentes Vue do módulo
│   └── Index.vue        # Componente principal
└── lang/                # Traduções do módulo
    ├── pt.json
    └── es.json
```

**manifest.ts mínimo:**

```ts
import type { Module } from "@/types/Module"
import { ModuleEnum } from "@/enums/ModuleEnum"
import { ModuleCategoryEnum } from "@/enums/ModuleCategoryEnum"
import { ModuleGroupEnum } from "@/enums/ModuleGroupEnum"
import { ICONS } from "@/config/Icons"

export const module: Module = {
  id: ModuleEnum.CLOCK,
  title: "modules.clock.title",
  icon: ICONS.MODULES.CLOCK,
  category: ModuleCategoryEnum.UTILITIES,
  group: ModuleGroupEnum.TIME,
  order: 2,
  showInMainMenu: true,
}
```

O registry em `src/config/modules/index.ts` descobre todos os `manifest.ts`. Para um módulo novo, adicione antes seu identificador em `ModuleEnum` e use enums/grupos existentes ou crie os contratos correspondentes. As **chaves de tradução** ficam em `modules.<id>.<key>` no i18n global.

## Convenção i18n: `t()` e `tm()`

| Função | Escopo | Exemplo |
|--------|--------|---------|
| `t()` | Traduções **GLOBAIS** (`useI18n().t()`) | `t("actions.save")`, `t("shell.title")` |
| `tm()` | Traduções do **MÓDULO** (`modules.<id>.xxx`) | `tm("title")` → `modules.bible.title` |

**Dentro de um componente que usa `ModuleContainer`:**
```ts
const moduleContainer = ref(null);
const tm = (key) => moduleContainer.value?.tm(key) || key;
```

**Dentro de um componente filhado (sem ModuleContainer):**
```ts
import { useModuleI18n } from "@/composables/useModuleI18n";
const { t, tm, locale } = useModuleI18n("bible");
```

**No template:**
```vue
<LjButton>{{ tm("entry_title") }}</LjButton>       <!-- módulo -->
<LjButton>{{ t("actions.save") }}</LjButton>        <!-- global -->
<LjField :label="$t('components.ui.clear')" />      <!-- global via $t -->
```

Detalhes completos em `docs/i18n.md`.

## Estado Global

O estado global usa Pinia e é acessado pelos helpers de estado:

```js
import $appdata from "@/helpers/AppData";
import $userdata from "@/helpers/UserData";

// Dados da sessão (voláteis)
$appdata.get("user_data.theme");
$appdata.set("user_data.theme", "dark");

// Preferências do usuário (persistidas automaticamente — ver "Onde moram os dados")
$userdata.get("theme");
$userdata.set("theme", "dark");
```

**Estrutura de `user_data` no store:**

```js
{
  theme: string,
  language: "pt" | "es",
  layout: "apps" | "ribbon",
  remote: { is_connected, url, token },
  modules: { [moduleId]: { search, filter, ...customization } },
  options: {
    // Auto-update — chaves em KEYS.OPTIONS.*:
    use_beta_updates: boolean,          // considera pre-releases (default true em preview)
    check_updates_on_start: boolean,    // verifica ao iniciar
    auto_download_updates: boolean,     // baixa automaticamente
    last_app_check: string | null,      // última verificação de versão (ISO)
  }
}
```

## Onde moram os dados

O programa é instalado separadamente do **perfil privado**, do **acervo** e dos
**vídeos**. O perfil não tem seletor de local: `paths.dataDir()` retorna
`<appData>/LouvorJA Violin/profile`, com o endereço de `appData` fornecido pelo Electron:

| Sistema | Perfil privado |
| --- | --- |
| Windows | `%APPDATA%/LouvorJA Violin/profile` |
| macOS | `~/Library/Application Support/LouvorJA Violin/profile` |
| Linux | `$XDG_CONFIG_HOME/LouvorJA Violin/profile` ou `~/.config/LouvorJA Violin/profile` |

```
<perfil>/
├── storage/           preferências e configurações por conta do sistema
├── library/           documentos pessoais em JSON
├── attachments/media/ anexos privados enviados pelo controle remoto
├── canva/             cache dos exports do Canva (PDF/imagem) — da conta, fora do acervo
├── pptx/              PDFs gerados de PowerPoint e as fontes deles (docs/pptx.md) — fora do acervo
├── json_db/           cache de respostas JSON
├── bin/               yt-dlp e ffmpeg
├── temp/videos/       downloads parciais e streaming temporário
├── temp/downloads/    downloads HTTP e retomadas
├── temp/migrations/   cópias em preparação no mesmo volume
└── .electron/         IndexedDB, cookies, caches e logs internos
```

`paths.mediaDir()` e `paths.videosDir()` são independentes e alteráveis no setup e
em Sincronizar Arquivos → Armazenamento. O acervo padrão é compartilhado:
`%PUBLIC%/Documents/LouvorJA Violin/Acervo` no Windows,
`/Users/Shared/LouvorJA Violin/Acervo` no macOS e
`/var/lib/louvorja-violin/acervo` no Linux DEB/RPM. Windows individual e AppImage
usam o mesmo acervo quando configurado e acessível, sem fallback silencioso para
Documentos particulares. Sem acesso, o setup permite escolher outra pasta.
Vídeos usam `<pasta de vídeos do sistema>/LouvorJA Violin` da conta atual
(`Videos` no Windows, `Movies` no macOS, diretório XDG no Linux).
Os instaladores Windows para todos e DEB/RPM provisionam o local comum; no macOS
o app cria o padrão em `/Users/Shared`. Só pastas novas compartilhadas recebem
permissão pública de escrita; pastas existentes e perfil nunca são ampliados.

Mudanças são agendadas para o próximo boot e oferecem reutilizar uma coleção,
copiar a atual com verificação ou mover. Copiar e reutilizar não apagam a origem;
"mover" copia e confere pelo hash e só então apaga da origem os arquivos que o app
gerencia (vídeos só pelo ID do YouTube), e só é oferecido quando a pasta atual não é
compartilhada com outras contas. Nenhuma sobrescreve conflitos (com conflito nada é
apagado) nem transfere arquivos pessoais junto ao acervo. "Usar a pasta padrão" em
Armazenamento propõe as pastas de uma instalação nova. A seção Recuperação pede, para a
próxima abertura (`storageRecovery.applyRequest`, antes de o Chromium abrir o perfil):
reparar (caches regeneráveis e ferramentas de vídeo), começar do zero (perfil guardado em
`recovery/`) ou reset total (sem cópia; acervo e vídeos só se marcados e não compartilhados). A migração do perfil antigo
também conserva a origem, incluindo todos os bancos IndexedDB. Quem já usava o
app fica com acervo e vídeos onde estavam (`<dados>/files` e `<dados>/Videos`),
como se os tivesse escolhido ali: só o perfil é copiado, e os padrões comuns valem
para instalações novas. Instalação nova não consulta Documentos. Se a pasta antiga
estiver sem acesso (TCC do macOS, disco desconectado) ou a cópia falhar, o app abre
num perfil provisório em `<appData>/LouvorJA Violin/fallback`, avisa e não publica
nada; a próxima abertura tenta de novo. A cópia mostra progresso em um processo auxiliar com perfil
temporário; conflitos mantêm as pastas anteriores e aparecem em Armazenamento.
Downloads ficam privados; a publicação atômica entre volumes e a herança de
permissões no Windows usam staging oculto transitório no destino.

No desktop, preferências e documentos JSON são escritos pelo main, via
`userStore`/`DocStore`, com gravação atômica em lote (300 ms). IndexedDB continua
no Chromium e mistura catálogos com favoritos, histórico e coleções que contêm
Blob/ArrayBuffer: deve permanecer privado até uma futura separação lógica por
coleção. A migração ajusta caminhos de anexos privados sem serializar os binários
em JSON. Não trate o ZIP de exportação como cópia integral do perfil.

`storageAccess` concede uma única escrita por raiz de mídia: a trava é a pasta
`.louvorja-writer.lock`, renovada a cada 10 s e abandonada depois de 120 s sem
renovação (contrato compartilhado com versões anteriores — não mude os números).
Outras contas leem os arquivos prontos, e a sessão que abriu somente leitura tenta
de novo a cada 15 s: passa a gravar sozinha quando a outra conta sai, sem
reiniciar. A renovação é assíncrona de propósito — I/O síncrono periódico no main
parava a projeção em disco lento. `.louvorja-writer.json` registra o dono para que
a trava de um processo morto neste computador seja retomada na hora, e perder a
trava deixa a sessão somente leitura em vez de encerrar o app. Limpeza de coleções
compartilhadas fica desativada. Vídeos em streaming
podem usar o diretório temporário privado mesmo com a coleção somente leitura.
O acervo Classic é uma fonte opcional separada, somente leitura, com cópia
explícita para o acervo próprio sem remover os originais.

No navegador, `Storage` usa localStorage e `DocStore` delega ao IndexedDB.
Não há escolha de pastas nativas nem mudança nesse contrato do web/PWA.

## Helpers vs Composables

`src/helpers/` contém dois tipos de artefatos — mantenha a distinção ao criar novos arquivos.

**Helper puro** — módulo JS sem APIs Vue (`ref`, `computed`, lifecycle hooks). Exporta funções ou objetos. Importável de qualquer contexto: componentes, composables, Electron main process, testes Node puro.

**Acoplado a Pinia** (`deve-virar-composable`) — helper que acessa o store via `AppData`/`UserData`. Funciona apenas no renderer (onde o Pinia está inicializado). Candidato à migração para composable quando a camada de estado for estabilizada. Cada arquivo tem `@category deve-virar-composable` no JSDoc.

**Composable** — função em `src/composables/` que usa APIs Vue e deve ser chamada apenas dentro de `setup()`. Retorna estado reativo com cleanup automático via `onUnmounted`.

| Arquivo                      | Tipo                  | Observação                                                                  |
| ---------------------------- | --------------------- | --------------------------------------------------------------------------- |
| `helpers/Path.ts`            | helper-puro           | Seguro no Electron main process                                             |
| `helpers/Strings.js`         | helper-puro           |                                                                             |
| `helpers/DateTime.js`        | helper-puro           |                                                                             |
| `helpers/Database.ts`        | helper-puro           | Memória → IndexedDB → rede; devolve cache anterior em erro                  |
| `helpers/Storage.ts`         | helper-puro           | Seguro no Electron main process                                             |
| `helpers/DocStore.ts`        | helper-puro           | Documentos do usuário; mesma API do IndexedDB.ts, grava em arquivo          |
| `helpers/Platform.js`        | helper-puro           | Seguro no Electron main process                                             |
| `helpers/Broadcast.ts`       | helper-puro           | Baixo nível; use `useBroadcastListener`/`useBroadcastSender` em componentes |
| `helpers/BroadcastTypes.ts`  | helper-puro           | Só tipos e constantes                                                       |
| `helpers/AudioBeep.js`       | helper-puro           | Web Audio API, sem Vue                                                      |
| `helpers/Hotkeys.js`         | helper-puro           | Event listeners in-window, sem reatividade Vue                              |
| `helpers/Shortcuts.js`       | helper-puro           | Atalhos globais OS-level (Electron)                                         |
| `helpers/SljaConverter.js`   | helper-puro           | Conversão de slides `.slja`                                                 |
| `types/Module.ts` + `scripts/validate-manifests.ts` | contrato/validador | Tipos e validação dos `manifest.ts`                         |
| `helpers/Libras.ts`          | helper-puro           | Tradução PT-BR → Libras (API VLibras, cache IndexedDB)                      |
| `helpers/MotionOrigin.ts`    | helper-puro           | Ponto do último toque, para a camada modal crescer a partir dele            |
| `helpers/AppData.ts`         | deve-virar-composable | Camada de acesso ao Pinia (dot-notation); candidato a `useAppState`         |
| `helpers/UserData.ts`        | deve-virar-composable | Preferências persistidas via AppData                                        |
| `helpers/Modules.js`         | deve-virar-composable | Runtime open/close de módulos                                               |
| `helpers/Favorites.js`       | deve-virar-composable |                                                                             |
| `helpers/History.js`         | deve-virar-composable |                                                                             |
| `helpers/Liturgy.js`         | deve-virar-composable |                                                                             |
| `helpers/Dev.js`             | deve-virar-composable |                                                                             |
| `helpers/Alert.js`           | deve-virar-composable | Já usa `watch()` Vue internamente                                           |
| `helpers/Snackbar.ts`        | deve-virar-composable | Snackbar global; aceita `action?: () => void` opcional                      |
| `helpers/Popup.js`           | deve-virar-composable |                                                                             |
| `helpers/ModuleManager.js`   | deve-virar-composable | Boot-time; chamado 1× em `main.js`                                          |
| `helpers/CommandRegistry.js` | deve-virar-composable | Usa `Modules` + `useMedia` composable                                       |

---

## Sistema de Playlists

O módulo Músicas possui um sistema completo de playlists implementado via composables:

### Estrutura

```
src/modules/musics/
├── composables/
│   ├── usePlaylists.ts           # CRUD de playlists + persistência em UserData
│   └── usePlaylistPlayback.ts    # Controle de reprodução sequencial
└── components/
    ├── Index.vue                 # Layout two-columns (playlist panel + songs)
    ├── PlaylistPanel.vue         # Painel esquerdo: criar/renomear/excluir playlists
    └── PlaylistSongs.vue         # Painel direito: músicas da playlist + play
```

### Tipos (`src/types/Music.ts`)

```ts
interface PlaylistSong {
  id_music: number;
  name: string;
  duration: number; // segundos
  has_instrumental_music: boolean;
}

interface Playlist {
  id: string; // UUID
  name: string;
  songs: PlaylistSong[];
  createdAt: string; // ISO date
  updatedAt: string; // ISO date
}
```

### Persistência

As playlists são documentos: ficam em `<dados>/library/musics.playlists.json`, via
`DocStore` (ver "Onde moram os dados"). Só a seleção atual — que é preferência, não
documento — continua em `UserData`, na chave `KEYS.MODULES.MUSICS.SELECTED_PLAYLIST`.

### Fluxo de Dados

```
PlaylistPanel → usePlaylists.createPlaylist() → DocStore → arquivo
PlaylistSongs → usePlaylistPlayback.playPlaylist() → Media.open()
Footer.vue    → usePlaylistPlayback (barra de playlist)
MusicMenuTable → usePlaylists.addSong() → playlist song
```

### Funcionalidades

**PlaylistPanel (painel esquerdo):**

- Criar/renomear/excluir playlists
- Importar playlist de arquivo `.json`
- Exportar playlist como `.json`
- Selecionar playlist (mostra PlaylistSongs)

**PlaylistSongs (painel direito):**

- Lista de músicas com play individual
- Botão "Reproduzir" para tocar playlist completa
- Remover músicas da playlist

**Footer.vue (barra de playlist):**

- Nome da playlist + progresso (tocadas/total)
- Controles prev/next/stop
- Aparece acima do player principal

**MusicMenuTable (context menu):**

- Submenu "Adicionar à playlist" com todas as playlists
- Aparece em toda lista de músicas do acervo (Músicas, Hinário, Ctrl+M…); não na música personalizada
- Marca músicas já existentes na playlist

---

## Convenções de Código

### `ICONS.*` — ícones sempre por constante

Nunca escreva o nome do ícone direto. Componentes, manifestos e botões da
ribbon usam `ICONS.*` de `src/config/Icons.ts`:

```ts
import { ICONS } from "@/config/Icons";

// ✅ Correto
icon: ICONS.PLAYER.PLAY;

// ❌ Errado — nome solto
icon: "player-play-filled";
```

O acervo é o **Tabler**, e vem do pacote `@tabler/icons-vue` — não de
arquivo copiado para dentro do repositório, que congelaria na versão do dia da
cópia. `src/components/ui/tablerIcons.ts` é o registro, com um import nomeado
por ícone usado: resolver o nome a partir de `import * as` arrastaria os 6250
do pacote para o bundle. `LjIcon` resolve contra esse registro.

A razão da regra do `ICONS.*` é a troca de acervo: quando o app saiu do MDI, os
354 nomes do `Icons.ts` mudaram de uma vez, e qualquer nome escrito direto num
template teria sobrevivido como ícone órfão — sem erro no console, só um buraco
na tela. `Icons.spec.ts` trava isso, e também que todo nome resolva e todo
registro tenha dono.

As marcas do projeto (`ja`, `hasd`, `dbv`…) não existem no Tabler e seguem como
arquivo em `src/assets/icons/` — é o único conteúdo que o diretório aceita, e o
teste falha se aparecer ali um SVG que o pacote já tem. Elas têm cor fixa no
arquivo, e é por isso que `LjIcon` só repinta o SVG que **não** usa
`currentColor`: repintar um desenho de contorno o encheria de sólido.

Ícone novo entra em três passos: a constante em `Icons.ts`, o import e a entrada
em `tablerIcons.ts`.

### Primitivos — o catálogo é fechado

A interface usa exclusivamente `src/components/ui/` (veja `/ui` e
`docs/design-system.md`). Precisou de um controle que não existe? Ele entra no
catálogo primeiro, com página no `/ui` — não como variação local dentro de uma
tela.

```ts
import { LjButton, LjSelect, LjDialog } from "@/components/ui";
```

Medidas de controle vêm de `ui.css` (`--lj-ui-h-md`, `--lj-ui-border`,
`--lj-ui-radius`, `--lj-ui-focus`). Para cor de estado use `--lj-ui-accent*`,
nunca `--lj-navy` direto — a marca é acromática nos temas escuros.

Componente com portal (menu, select, diálogo) usa `<style>` **sem** `scoped`:
o Vue carimba o atributo de escopo só nos elementos do próprio template, e o
conteúdo flutuante é emitido lá dentro pela Reka. Pelo mesmo motivo, para
estilizar o gatilho de um primitivo a partir do consumidor, envolva-o num
elemento seu e use `:deep()`.

#### A base do documento é nossa, e é frágil

`src/assets/styles/main.css` abre declarando `box-sizing: border-box`,
`line-height: 1.5` e `font: inherit` nos controles nativos. **Não são
preferências de estilo** — são o piso que o app assumia sem declarar, porque
vinha do reset dentro de `vuetify/styles`. Cada medida do projeto foi calibrada
com eles em vigor: sem `box-sizing`, `width: 100%` mais padding estoura o
container; sem `line-height`, toda caixa de linha encolhe de 1,5 para o `normal`
do navegador; sem `font: inherit`, os `<button>` nativos de setenta arquivos
caem na fonte de sistema do Chrome a 13,33px. Nada disso dá erro no console.

Mexer nesse bloco muda a geometria do app inteiro de uma vez. Trate-o como
contrato, não como folha de estilo comum.

#### Camada teleportada precisa retomar o ponteiro

Um diálogo modal da Reka — a janela de módulo, um `LjDialog`, um `LjDrawer`
temporário — carimba `pointer-events: none` no `<body>` para tornar inerte tudo
que está fora dele. Todo painel que o app teleporta para o `<body>` por conta
própria está, por definição, fora: continua visível, continua acima na pilha de
`--lj-z-*`, e não responde a clique nenhum.

Foi assim que o alerta "Deseja fechar este slide?" ficou preso na tela com a
janela do Mídia aberta — o operador via a pergunta, clicava, e nada acontecia,
sem nada no console. Quem teleporta e recebe clique declara `pointer-events:
auto`; `src/__tests__/CamadasTeleportadas.spec.ts` lista essas camadas e falha
se alguma perder a linha. Os portais da própria Reka (`LjSelect`, `LjMenu`,
`LjPopover`) não precisam: ela empilha as camadas dela sozinha.

O outro lado do mesmo problema: para a Reka, um clique nessa camada é um clique
_fora_ do diálogo. `Window.vue` minimizava a janela quando o usuário respondia à
confirmação — o handler de `pointer-down-outside` precisa ignorar o que vem de
dentro do alerta.

#### O Vuetify saiu — e não volta sem alguém notar

`src/__tests__/SemVuetify.spec.ts` trava as quatro portas de volta: tag `<v-*>`,
classe utilitária que o projeto não declara, import do pacote e a dependência no
`package.json`. Vale a pena saber por que o teste existe: das quatro, só a
primeira aparece numa busca por `<v-`. As classes (`d-flex`, `pa-4`,
`text-caption`) funcionavam enquanto a folha estava importada e teriam desmontado
juntas no dia em que ela saiu; e uma classe montada em tempo de execução
(``:class="`align-${x}`"``) nem aparece numa busca por texto — falharia nas telas
de projeção, ao vivo. Para esse caso existem `lj-u-align-*` e `lj-u-justify-*`,
cujos sufixos são os mesmos valores já salvos em UserData.

Espaçamento não tem utilitário de propósito: a escala do Material é 4px×n e a
daqui é a do Delphi (`--lj-space-1..8` = 2, 4, 6, 8, 12, 16, 20, 24px). Margem
entre irmãos é `gap` no container; padding de bloco é CSS `scoped` com token.

### Nomes em inglês, prosa em português

Identificadores e nomes de arquivo novos são em inglês: variáveis, funções,
props, composables, classes CSS, tokens, scripts e specs (`useModuleSwap`,
`heldModuleId`, `Motion.spec.ts`). Comentários, descrições de teste (`describe`
/ `it`), documentação e mensagens de commit seguem em português. O repositório
ainda tem nomes antigos em português (`useSobreposicaoGlobal`,
`CamadasTeleportadas.spec.ts`); não os renomeie de passagem, mas não crie novos.

### Movimento — quatro famílias de tokens

Uma pergunta escolhe o token: **o que está mudando?** Detalhes e tempos em
`docs/design-system.md`, "Animações e Transições".

| O que muda                                    | Token                 |
| --------------------------------------------- | --------------------- |
| Cor, opacidade, sombra                        | `--lj-transition-*`   |
| Lugar ou tamanho, ao entrar (`transform`)     | `--lj-motion-*` (mola) |
| Qualquer coisa, ao sair                       | `--lj-exit-*`         |
| Layout, e `transform` que anda junto com ele  | `--lj-reflow-*`       |

```css
/* ✅ entra com mola, sai seco */
.painel-enter-active {
  transition: transform var(--lj-motion-normal);
}
.painel-leave-active {
  transition: transform var(--lj-exit-panel);
}

/* ✅ mesmo elemento muda de lugar e esmaece: duas transições */
transition:
  opacity var(--lj-transition-normal),
  transform var(--lj-motion-fast);

/* ❌ mola em layout — refaz a tela a cada quadro */
transition: height var(--lj-motion-normal);

/* ❌ tempo e curva escritos à mão — o próximo ajuste não chega aqui */
transition: transform 170ms cubic-bezier(0.16, 1, 0.3, 1);
```

| Token                | Quando                                                            |
| -------------------- | ----------------------------------------------------------------- |
| `--lj-motion-fast`   | Filho de `<Transition>` (alerta, paleta, loading); seta e marca de select |
| `--lj-motion-normal` | Menu, select, combobox, diálogo, janela, painel, troca de página  |
| `--lj-motion-bounce` | Só peça pequena e solta: pino do switch, toast                    |
| `--lj-exit-fast`     | Saída de camada pequena                                           |
| `--lj-exit-panel`    | Saída de painel que cruza a própria largura                       |
| `--lj-reflow-enter` / `-exit` | `width`, `height`, `margin`, `padding`                   |

O que **não** se faz, e por quê:

- **Mola em layout, cor ou opacidade.** Layout refaz a tela a cada quadro — o
  app roda em PC de igreja. A mola de quique faria a opacidade "passar" de 1.
- **Mola na saída, ou `bounce` no que está encostado numa borda.** Passar do
  alvo abre uma fresta atrás do painel.
- **Reajustar `--lj-ease`.** O sorteio usa essa curva no telão. Curva nova de
  interface ganha nome próprio.
- **Mexer na projeção** (`/projection`, `/obs`, `transitions.css`,
  `OverlayRenderer`): a transição ali é escolha do operador.
- **Fade sobre o vazio.** Quem entra transparente mostra o que está atrás. Na
  troca de módulo isso já foi a cor do tema piscando (12 de 18 trocas, medido)
  e um clarão branco ao sair do Relógio. `Modules.vue` segura o módulo que saiu
  desenhado por baixo enquanto o próximo entra (`composables/useModuleSwap.ts`).
- **Amplitude à mão.** `4px` e `scale(0.97)` passam sem o olho registrar: a
  tela fica "animada" e parece cortar seco. Use `--lj-enter-*`.
- **Lista em cascata.** Bonita com dez linhas, pesada com o hinário inteiro.
- **Animar o que o operador repete sob pressão** — troca de slide, navegação
  por seta. Ali só a cor do realce muda.

Conteúdo que troca **no mesmo lugar** (módulo, painel de aba, tela do AppMenu,
painel do controle remoto) recebe a classe `lj-page-in`: desliza com mola e
esmaece, e reinicia sozinha em `v-if`, `v-show` e KeepAlive. **A direção é
sempre a do contexto**: quem navega publica de que lado se veio com
`useNavDirection()` — `--lj-nav-x` para abas lado a lado, `--lj-nav-y` para itens
empilhados — e zera o outro eixo. Sem ordem conhecida o painel só esmaece; um
deslize igual em todo lugar é enfeite. Entre dois módulos a página entra opaca
(semitransparente, uma tela aparece atravessada na outra), e a que sai deixa de
ser desenhada na hora, para não sobrar um pedaço dela na borda. **Fechar
não é trocar**: a página fechada recua e esmaece por cima, e a vizinha é
revelada parada. Dentro de um container que rola na horizontal use
`lj-fade-in`.

Checkbox novo é `LjCheckbox`. Um `<input type="checkbox">` que ainda exista
solto leva a classe `lj-native-check`, para ter a mesma caixa e o mesmo tique
desenhado — nunca a caixa do sistema nem uma marca que só aparece e some.

Diálogo, janela, alerta e paleta **crescem a partir do clique que os abriu**
(`applyMotionOrigin()` de `helpers/MotionOrigin.ts`, no `open-auto-focus`), sem
deslocamento fixo. Camada modal nova chama a mesma função.

A tabela completa de qual animação fica em cada lugar está em
`docs/design-system.md`, "Onde cada animação fica" — consulte antes de animar
uma tela nova, para ela não destoar das outras.

Dez armadilhas que não dão erro no console:

1. **Filho de `<Transition>`.** O Vue encerra pelo elemento raiz. Se a mola de
   um filho durar mais que a transição da raiz, ela é cortada no meio e o
   elemento salta. Por isso `--lj-motion-fast` e `--lj-transition-normal` têm
   os mesmos 0,18s — é o par do alerta, da paleta de comandos e do loading.
2. **Aperto mexe na área de clique.** `transform` no `:active` faz quem solta
   o ponteiro na borda acertar o elemento pai: o botão afunda e o `click` não
   chega. `LjButton` tem um `::after` de guarda; qualquer outro controle que
   ganhe aperto precisa do mesmo. E escala só em alvo de tamanho fixo e pequeno
   (o botão só-ícone) — num botão esticado pelo layout, 3% são dezenas de
   pixels; com texto, o botão afunda `--lj-press-shift`.
3. **O que anda junto usa o mesmo token.** O rodapé do player sobe enquanto o
   conteúdo ganha `padding-bottom`; o chat pinado desliza enquanto o conteúdo
   ganha `margin-left`. Os dois lados de cada dupla usam `--lj-reflow-enter`
   nas duas direções — tempos diferentes abrem uma faixa vazia no meio do
   caminho.
4. **`transform` inline da Reka vence o seu.** O pino do `LjSlider` é
   posicionado com `transform` inline; para escalar no hover use a propriedade
   `scale`, que é independente.
5. **Saída sem `both` pisca.** Entre o fim da animação de `data-state="closed"`
   e a Reka desmontar a camada, ela volta um quadro ao estado visível.
6. **Entrada com `both`/`forwards` em `transform` prende os filhos.** A
   animação continua em vigor depois de acabar, e o elemento vira bloco de
   referência de todo `position: fixed` dentro dele. `.lj-page-in` não usa
   preenchimento por isso.
7. **Deslize dentro de container que rola.** Um elemento deslocado para baixo ou
   para a direita aumenta a área de rolagem enquanto anima, e a barra de
   rolagem pisca. O pai do painel animado precisa de `overflow: clip`.
8. **Trocar a lista de animações no meio.** Uma regra que acrescenta uma
   animação quando um atributo muda faz ela começar do zero ali. O que varia
   entre os casos vai numa variável lida pelo keyframe
   (`--lj-page-from-opacity`).
9. **Variável de direção herdada.** `--lj-nav-x`/`--lj-nav-y` descem pela
   cascata: quem publica um eixo zera o outro, ou o painel de dentro desliza na
   diagonal com a direção do container de fora.
10. **`<TransitionGroup>` em volta do vuedraggable.** O Vue clona os filhos com
    chave e o vuedraggable 4.1 nunca cria o Sortable: a lista para de aceitar
    arrasto, sem erro (o `errorHandler` da telemetria engole). A faixa de abas
    anima à mão por isso (`OpenModulesTabs.vue`).

`src/__tests__/Motion.spec.ts` trava o contrato, e a seção "Movimento" do
catálogo (`/ui`) mostra os tokens lado a lado. As curvas de mola são geradas por
`scripts/spring-curves.mjs` — não edite os números do `linear()` à mão.

### `KEYS.*` — UserData sempre por constante

Toda leitura/escrita em `$userdata.get/set` e `$appdata.get/set` deve usar
`KEYS.*` de `src/constants/UserDataKeys.ts`:

```ts
import $userdata from "@/helpers/UserData";
import $appdata from "@/helpers/AppData";
import { KEYS } from "@/constants/UserDataKeys";

// ✅ Correto
$userdata.get(KEYS.OPTIONS.THEME);
$appdata.get(KEYS.MODULES.MEDIA.IS_PLAYING);

// ❌ Errado — string hardcoded
$userdata.get("theme");
$appdata.get("modules.media.is_playing");
```

Para adicionar nova chave: edite `src/constants/UserDataKeys.ts` e referencie
via `KEYS.<GROUP>.<KEY>`.

---

## Comunicação Entre Janelas

Janelas popup e janelas de projeção se comunicam via `BroadcastChannel`:

```js
const channel = new BroadcastChannel("louvorja");
channel.postMessage({ type: "slide_change", payload: { ... } });
channel.onmessage = (e) => { ... };
```

A janela de projeção (`/projection`) e stage display (`/projection/return`) recebem estado do player via este canal.

**Electron**: `BroadcastChannel` **funciona entre `BrowserWindow`s distintas** no Electron 41+. Requisitos
já garantidos no código: `sandbox: false` em todas as janelas (main, windowFactory, setWindowOpenHandler),
mesma origem em dev (`http://localhost:5002`) e prod (`file://`), mesma partition padrão.
Bridge IPC **não é necessária**. Ver `docs/broadcast.md` e task #116.

## Banco de Dados

Os dados são arquivos JSON servidos pelo backend configurado em `.env`:

```
VITE_URL_DATABASE=https://...
VITE_URL_FILES=https://...
```

**Padrão de carregamento** (com cache de sessão via `Database.js`):

```js
import $database from "@/helpers/Database";
const musics = await $database.get("pt_musics");
const song = await $database.get(`music_${id}`);
```

## Rotas

| Rota                 | Componente             | Uso                                                            |
| -------------------- | ---------------------- | -------------------------------------------------------------- |
| `/`                  | `Main.vue`             | Shell principal                                                |
| `/popup`             | `Popup.vue`            | Módulo em janela popup                                         |
| `/projection`        | `Projection.vue`       | Tela de projeção fullscreen (monitor 2) com transições CSS     |
| `/projection/return` | `ProjectionReturn.vue` | Stage display horizontal (atual + próximo)                     |
| `/obs`               | `Obs.vue`              | Captura transparente de slides para OBS Studio                 |
| `/obs/bible`         | `ObsBible.vue`         | Captura transparente de versículos para OBS Studio             |
| `/operator`          | `Operator.vue`         | Grade de todos os slides, navegação por teclado (← → Home End) |
| `/clock`             | `Clock.vue`            | Relógio digital fullscreen (responsive via clamp)              |

### Comunicação entre janelas (BroadcastChannel "louvorja")

| Tipo de mensagem       | Emitido por                     | Recebido por                                |
| ---------------------- | ------------------------------- | ------------------------------------------- |
| `slide_change`         | `Media.js` timeUpdate/goToSlide | Projection, ProjectionReturn, Obs, Operator |
| `slides_data`          | `Media.js` open()               | Operator                                    |
| `go_to_slide`          | `Operator.vue`                  | `Media.js` (via listener em getElement)     |
| `bible_verse`          | `bible/Index.vue` selVerse      | ObsBible                                    |
| `message_board`        | `message_board/index.vue`       | (recepção futura)                           |
| `libras_toggle`        | ShellTools / ribbon             | Projection                                  |
| `libras_translate`     | useLibras composable            | Projection, Obs                             |
| `request_libras_state` | LibrasOverlay                   | main.js (re-emite LIBRAS_TOGGLE)            |
| `projection_clear`     | presentation_mode               | Views de projeção e retorno (cobre a tela)   |
| `return_override`      | presentation_mode, Esc          | Views de retorno (conteúdo só no retorno)    |
| `return_override_state`| presentation_mode               | ReturnOverride (relógio do vídeo no retorno) |

Tabela completa, com os pedidos de estado (`request_*`), em `docs/broadcast.md`.

---

## Processos em Segundo Plano

O sistema de background tasks gerencia downloads que continuam mesmo após o
fechamento do diálogo de origem. É composto por:

- **`useBackgroundTasks.ts`** — singleton com `reactive Map<BackgroundTask>`. Estado reativo
  (`tasks`, `hasActiveTasks`, `activeCount`) consumido pelo `ShellTools.vue`.
  Mantém listeners IPC próprios para downloads de coletâneas que persistem
  independentemente do lifecycle dos componentes.
- **`ShellTools.vue`** — botão de download com contagem e menu com a lista de
  tarefas, barras de progresso e botões de cancelamento/dispensa.
- **`useSyncManager.ts`** — registra tarefas (`sync-collections`, `sync-bible`) no singleton
  ao iniciar downloads. Atualiza progresso via callbacks IPC e refs.
- **`Shell.vue`** — registra tarefa `app-update` quando o updater entra em `status: "downloading"`.

**Fluxo de dados:**

```
StartupCheckDialog / AppMenuSincronizar
  → useSyncManager.startDownloads() / downloadBibleVersions()
    → useBackgroundTasks.registerTask(id, label, cancelFn)
    → useBackgroundTasks.updateTask(id, { progress, detail })
    → useBackgroundTasks.completeTask(id) / cancelTask(id)
Shell.vue (updater)
  → useBackgroundTasks.registerTask("app-update")
  → useBackgroundTasks.updateTask / completeTask
ShellTools.vue
  ← useBackgroundTasks.tasks (computed)
  ← useBackgroundTasks.hasActiveTasks, activeCount
```

---

## Sistema de Fontes

### Estrutura

| Arquivo                                | Função                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/config/fonts.ts`                  | Config de fontes: `FontOption`, `Fonts`, namespace `FONT`, `resolveFont()`                        |
| `src/assets/styles/fonts.css`          | Declarações `@font-face` para fontes customizadas                                                 |
| `src/assets/fonts/`                    | Arquivos de fonte (.ttf, .otf)                                                                    |
| `src/components/inputs/SelectFont.vue` | Componente reutilizável de seleção de fonte (v-menu com preview)                                  |
| `src/constants/UserDataKeys.ts`        | Chaves: `OPTIONS.FONT`, `OPTIONS.PROJECTION_FONT`, `OPTIONS.SLIDE.FONT`, `OPTIONS.UTILITIES_FONT` |

### Como adicionar uma nova fonte

1. **Copiar o arquivo** para `src/assets/fonts/` (ex: `AdventSans-Logo.otf`)

2. **Adicionar `@font-face`** em `src/assets/styles/fonts.css`:

   ```css
   @font-face {
     font-family: "NomeDaFamilia";
     src: url("../fonts/arquivo.otf") format("opentype");
     font-weight: normal;
     font-style: normal;
   }
   ```

   - Formatos suportados: `format("truetype")` para .ttf, `format("opentype")` para .otf

3. **Adicionar ao array** em `src/config/fonts.ts`:

   ```ts
   { name: "Nome Exibido", family: "NomeDaFamilia", file: "arquivo.otf" }
   ```

   - `family` deve ser o mesmo valor usado no `font-family` do `@font-face`
   - `file` é opcional (usado para referência/documentação)

4. **Pronto!** A fonte aparece automaticamente:
   - No SelectFont (Opções > Geral/Bíblia/Slides/Utilitários)
   - No FormatPanel (formatação de módulos)
   - Em projeções de slides, bíblia e utilitários

### Fluxo de dados

```
src/assets/fonts/arquivo.otf
  ↓
src/assets/styles/fonts.css (@font-face)
  ↓
src/config/fonts.ts (Fonts array)
  ↓
SelectFont.vue (UI de seleção com preview visual)
  ↓
UserData (options.font / options.projection_font / modules.*.font)
  ↓
resolveFont() em projection views (inline style fontFamily)
```

### Chaves UserData

| Chave                     | Escopo      | Uso                                    |
| ------------------------- | ----------- | -------------------------------------- |
| `options.font`            | Global      | Fonte da interface (UI)                |
| `options.projection_font` | Global      | Fonte padrão de projeção               |
| `options.slide.font`      | Slides      | Fonte de projeção de slides            |
| `options.utilities_font`  | Utilitários | Fonte de projeção de utilitários       |
| `modules.bible.font`      | Bíblia      | Fonte de projeção da bíblia            |
| `modules.<id>.font`       | Por módulo  | Fonte de projeção específica do módulo |

### Opções especiais de family

| Family key                      | Nome                | Resolve para                                         |
| ------------------------------- | ------------------- | ---------------------------------------------------- |
| `"__FONT_DEFAULT_UI__"`         | Padrão da Interface | `options.font` via `--lj-font-shell`                 |
| `"__FONT_DEFAULT_PROJECTION__"` | Padrão da Projecão  | `options.projection_font` via `--lj-font-projection` |
| `"__DEFAULT__"`                 | Padrão              | Fallback interno usado nos selects de Geral          |

As variáveis globais são aplicadas em `main.js`, depois da hidratação do
UserData, para funcionarem em todas as janelas. O legado `"__UI_FONT__"` é
aceito como alias de `"__FONT_DEFAULT_UI__"`.

Os defaults e marcadores ficam unificados em `FONT`: `FONT.UI.FALLBACK`,
`FONT.UI.INHERIT`, `FONT.PROJECTION.FALLBACK`, `FONT.PROJECTION.INHERIT` e
`FONT.DEFAULT`. Os primitivos herdam a fonte da shell pela cascata, inclusive
o conteúdo que a Reka teleporta para o `<body>`.

### SelectFont — Props

| Prop                    | Tipo             | Default | Descrição                             |
| ----------------------- | ---------------- | ------- | ------------------------------------- |
| `modelValue`            | `string \| null` | `""`    | Valor salvo (family key)              |
| `disabled`              | `boolean`        | `false` | Desabilita o select                   |
| `showInterfaceDefault`  | `boolean`        | `true`  | Mostra "Padrão da Interface"          |
| `showProjectionDefault` | `boolean`        | `true`  | Mostra "Padrão da Projecão"           |
| `defaultFont`           | `string`         | `""`    | CSS font-family para a opção "Padrão" |

---

## Registro histórico de migração (Delphi → Vue)

> Este é um retrato histórico de funcionalidades e não um plano executável. Antes de retomar qualquer item marcado como roadmap, confirme a necessidade no código, nas issues atuais e em `docs/architecture.md`.

O sistema original em Delphi (`louvorja-desktop`) possui 33 módulos, banco SQLite com 74+ queries, servidor HTTP embarcado, sincronismo de áudio BASS24 e suporte a múltiplos monitores. A migração está organizada em 7 fases.

### FASE 1 — Core de Músicas ✅ concluída

_Prioridade máxima — desbloqueia Fase 2 e 3_

| Feature                         | Origem Delphi                       | Status                                                  |
| ------------------------------- | ----------------------------------- | ------------------------------------------------------- |
| Favoritos (lista + reordenação) | `fmFavoritos.pas` + `favoritos.xml` | ✅ módulo `favorites`                                   |
| Histórico de músicas abertas    | `cdsBIBLIA_HISTORICO` / uso         | ✅ módulo `history`                                     |
| Busca por trecho de letra       | `fmBuscaMusica.pas` full-text       | ✅ já existia                                           |
| Coletâneas personalizadas       | `cdsColETANEAS_PERSO`               | ✅ já existia (module `collections`)                    |
| Bíblia completa                 | `fmMonitorBiblia` + versões PT/ES   | ✅ já existia (module `bible`)                          |
| Playlists de músicas            | —                                   | ✅ módulo `musics` (usePlaylists + usePlaylistPlayback) |

**Implementação:**

- Módulo `favorites` — store com persistência, lista reordenável via `vuedraggable`
- Histórico — array circular em `UserData`, UI na sidebar
- Bíblia — completar carregamento, busca por livro/capítulo/versículo, múltiplas versões
- Coletâneas personalizadas — CRUD leve com persistência local
- Busca aprimorada — filtro por trecho de letra no `DataTable`
- **Playlists** — CRUD de playlists com persistência em UserData, reprodução sequencial, barra de playlist no Footer, import/export JSON, submenu "Adicionar à playlist" no MusicMenuTable

---

### FASE 2 — Liturgia / Gerenciamento de Culto

_Alta prioridade para uso em ambiente de culto_

| Feature                                         | Origem Delphi                  | Status                             |
| ----------------------------------------------- | ------------------------------ | ---------------------------------- |
| Planejador de culto com itens                   | `fmLiturgia.pas`               | ✅ módulo `liturgy`                |
| Tipos de item (música, anotação, site, arquivo) | `fmItensAgendados.pas`         | ✅ 6 tipos + drag/drop             |
| Salvar/carregar liturgia                        | Formato `.ja` proprietário     | ✅ export/import JSON              |
| Cronômetro por item da liturgia                 | `fmMonitorCronometro.pas`      | ✅ integrado no `liturgy`          |
| Cronômetro Escola Sabatina                      | `fmMonitorCronometroCulto.pas` | ✅ módulo `stopwatch` (regressivo) |

**Implementação:**

- Módulo `liturgy` — lista drag/drop de itens, tipos, cores por categoria
- Exportar/importar como JSON (substitui `.ja`)
- Expandir módulo `stopwatch` para vincular com itens da liturgia

---

### FASE 3 — Sistema de Projeção Multi-Janela

_Core do produto_

| Feature                                   | Origem Delphi                        | Status                                  |
| ----------------------------------------- | ------------------------------------ | --------------------------------------- |
| Stage display (slide atual + próximo)     | `fmMusicaRetorno.pas`                | ✅ `/projection/return`                 |
| Visão do operador (grade de slides)       | `fmMusicaOperador.pas`               | ⚠️ roadmap                              |
| Janela de projeção fullscreen (monitor 2) | `fmMusica.pas` em monitor secundário | ✅ `/projection`                        |
| Sincronização entre janelas               | Eventos internos Delphi              | ✅ `BroadcastChannel` em `Broadcast.js` |
| Identificação de monitores                | `fmIdentificaMonitores.pas`          | ⚠️ roadmap                              |

**Implementação:**

- Rota `/projection` — `window.open()` para segunda tela, `BroadcastChannel` para sincronização
- Rota `/projection/return` — stage display (slide atual + preview do próximo)
- Módulo `operator` — grade de thumbnails dos slides com navegação por teclado
- UI para configurar qual janela vai para qual monitor (`Window.screen` API)

---

### FASE 4 — Transmissão para OBS/Vmix

_Muito solicitado por usuários de live_

| Feature                           | Origem Delphi                                     | Status                       |
| --------------------------------- | ------------------------------------------------- | ---------------------------- |
| Captura do slide atual para OBS   | `fmTransmitir.pas` endpoint `/musica?transmissao` | ✅ rota `/obs`               |
| Captura do stage display para OBS | endpoint `/musica?retorno`                        | ✅ rota `/projection/return` |
| Captura do versículo para OBS     | endpoint `/biblia?transmissao`                    | ⚠️ roadmap                   |

**Implementação:**

- Rota `/obs` — página sem chrome, recebe estado via `BroadcastChannel`, styled para captura
- Rota `/obs/return` — versão stage display
- Rota `/obs/bible` — versículo atual
- Módulo `transmission` — UI para copiar URLs, configurar estilo visual da captura

---

### FASE 5 — Sorteios e Utilitários Avançados

| Feature                    | Origem Delphi                  | Status                |
| -------------------------- | ------------------------------ | --------------------- |
| Sorteador de números       | `fmMonitorSorteio.pas`         | ✅ módulo `draw`      |
| Sorteador de nomes         | `fmMonitorSorteioNomes.pas`    | ✅ módulo `draw` (modo Nomes) |
| Painel de recados dinâmico | `fmMonitorPainelDinamico.pas`  | ⚠️ roadmap            |
| Texto interativo em tela   | `fmMonitorTextoInterativo.pas` | ⚠️ roadmap            |
| Contador                   | módulo `counter`               | ✅ módulo `counter`   |
| Relógio                    | `fmMonitorRelogio.pas`         | ✅ módulo `clock`     |
| Doxologia por categorias   | `fmMenu` seção doxologia       | ⚠️ roadmap            |

**Implementação:**

- Módulo `draw` — sorteador de números com animação e exibição fullscreen
- Módulo `name-draw` — sorteador de nomes com lista editável
- Completar módulo `counter`
- Módulo `message-board` — painel de texto livre com formatação

---

### FASE 6 — Editor de Slides

_Feature mais complexa — equivalente a 52K linhas de código Delphi_

| Feature                                 | Origem Delphi               | Status                             |
| --------------------------------------- | --------------------------- | ---------------------------------- |
| Criar/editar slides customizados        | `fmEditorSlides.pas`        | ✅ módulo `slide_editor`           |
| Sincronismo de slides com áudio         | Marcação de tempo por slide | ⚠️ roadmap                         |
| Formatação (fontes, cores, alinhamento) | `fmFormatacao.pas`          | ✅ cores, tamanho, imagem de fundo |
| Importar/exportar slides                | Formato proprietário `.ja`  | ✅ export/import JSON              |
| Divisão e mesclagem de slides           | Operações sobre blocos      | ⚠️ roadmap                         |

**Implementação:**

- Canvas de edição com texto + imagem de fundo
- Toolbar de formatação
- Timeline com marcação de tempo por slide (playback + click)
- Export/import em JSON
- Integração com módulo `media`

---

### FASE 7 — Atualização e Download de Coletâneas

| Feature                                | Origem Delphi                 | Status                                        |
| -------------------------------------- | ----------------------------- | --------------------------------------------- |
| Verificação de versão do banco         | API `louvorja.com.br/params`  | ✅ módulo `update`                            |
| Download de coletâneas via HTTPS       | `fmAtualiza.pas`              | ✅ `useSyncManager` + Electron `download/`    |
| Verificação de integridade de arquivos | `fmArquivosFalta/Excesso.pas` | ✅ `StartupCheckDialog`                       |
| Processos em segundo plano             | —                             | ✅ `useBackgroundTasks` + `ShellTools` v-menu |

**Implementação:**

- Módulo `update` — verifica versão, mostra changelog, botão de atualizar
- `useSyncManager` composable — download de coletâneas (HttpQueue) e bíblia (HTTP sequencial)
- `StartupCheckDialog` — verificação inicial com botão "Minimizar" para background
- `useBackgroundTasks` singleton — gerencia tarefas de download em segundo plano
- `ShellTools.vue` — v-menu com badges de progresso, cancelamento com confirmação

---

### Dependências entre fases

```
FASE 1 (core músicas)
    ├── FASE 2 (liturgia)      ← depende de favoritos
    └── FASE 3 (multi-janela)  ← depende de player completo
            └── FASE 4 (OBS)   ← depende de multi-janela
FASE 5 (utilitários)           ← independente
FASE 6 (editor)                ← independente, mais longa
FASE 7 (atualização)           ← independente
```

---

## Comandos

```bash
npm run dev                     # Servidor de desenvolvimento web/PWA → http://localhost:5002
npm run electron:dev            # Desenvolvimento desktop (Electron + Vite)
npm run build                   # Build de produção web/PWA
npm run electron:build          # Empacota a versão desktop
npm run validate:agent-context  # Confere se o contexto curto ainda corresponde ao código
npm run validate:manifests      # Valida contratos de módulos
npm run typecheck               # Verifica TypeScript e SFCs
npm test                        # Testes unitários
npm run lint                    # Lint
```

> **Porta 5002**: preferida, não exclusiva. `npm run electron:dev` (`scripts/electron-dev.mjs`)
> sobe o Vite na 5002 se ela estiver livre; ocupada (outra worktree, outro agente), usa a
> próxima porta livre com `--strictPort` e passa o endereço ao Electron por `LJ_DEV_URL`,
> lido só em `electron/main/devUrl.js` (aceita apenas `http://localhost:<porta>`). Na porta
> alternativa o IndexedDB e o localStorage do dev começam separados — a origem muda. Sem a
> variável (E2E, Electron lançado à mão) vale a 5002. O script também reinstala o binário do
> Electron quando `node_modules/electron/dist` está incompleto.

> **`npm run files`**: servidor HTTP simples (Node.js puro, sem deps) que serve a pasta `./files/`
> na porta 7070 com CORS aberto. Use quando precisar desenvolver offline — aponte `VITE_URL_DATABASE`
> e `VITE_URL_FILES` para `http://localhost:7070/database` e `http://localhost:7070` respectivamente.
> A pasta `./files/` não está no repositório; popule-a com uma cópia local do banco JSON + MP3.
> No Electron, o servidor Express embarcado já é usado pela aplicação desktop.

---

## Registro histórico do Electron

> O Electron já é parte do produto. Esta seção preserva decisões e referências antigas; confirme qualquer estado de implementação no diretório `electron/` e em `docs/architecture.md`.

A aplicação mantém web/PWA e desktop Electron em paralelo, usando o mesmo renderer Vue.

### Decisões fundamentais

| Item                | Escolha                                                  | Razão                                                                                                                                       |
| ------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack desktop       | **Electron** (não Tauri)                                 | Reaproveita `archiver`, `fs-extra` já no `package.json`. Sem curva de Rust.                                                                 |
| Fonte de dados      | **JSON pronto do servidor** (não SQLite local)           | Mantém `<api>/json_db/*` como fonte; sem precisar lidar com senha SQLite (`bddbuscacdja`). Cache local em `userData/json_db/` para offline. |
| PWA web em paralelo | **Sim, ambos**                                           | Mesmo código Vue, dois targets (web + desktop). Adapter `Platform.js` detecta `window.louvorjaApi`.                                         |
| Layout              | **Manter Ribbon** (evolução do `AppsRibbon.vue`)         | Familiaridade com usuários do Delphi. Sem reescrever UI.                                                                                    |
| Servidor LouvorJA   | **`api.louvorja.workers.dev`** (Cloudflare Workers + R2) | Réplica somente leitura, sem autenticação. O domínio `api.louvorja.com.br` é atendido pelo mesmo Worker (catálogo com endereços no domínio antigo, para o Delphi e o app web antigo) e serve de reserva via `.env`; mídia vem de subdomínios de `louvorja.com.br` (`files.`).      |

### Arquitetura

```
ELECTRON MAIN (Node.js)
  ├── BrowserWindow factory + screen.getAllDisplays()
  ├── Cache JSON em userData/json_db/ (proxy da API)
  ├── Downloader HTTPS com fila + progresso
  ├── HTTP server embarcado (Express, porta 7070)
  ├── globalShortcut, electron-updater
  └── IPC: ipcMain.handle("louvorja:*", ...)
       ↕ contextBridge (preload.cjs)
Vue Renderer (BrowserWindow)
  ├── Main Window  ─┐
  ├── Projection   ─┤── BroadcastChannel("louvorja")
  ├── Operator     ─┤   (já funciona inter-janela no mesmo processo)
  ├── ObsBible     ─┤
  └── ...          ─┘
```

### Marco histórico desktop (D0–D10)

| Fase    | Objetivo                                                                                                                                | Duração  | Status          |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------- |
| **D0**  | Bootstrap Electron — empacota Vue atual em janela nativa, mantém PWA                                                                    | 1-2 dias | ⏳ próximo      |
| **D1**  | UserData persistente em arquivo (substitui localStorage no desktop) — hoje em `<dados>/storage`                                         | 1 dia    | ✅ implementado |
| **D2**  | Cache de JSON do banco em `userData/json_db/` via custom protocol `louvorja://`                                                         | 1-2 dias | —               |
| **D3**  | **Download HTTPS de mídia** ⭐ — `HttpQueue` baixa áudio/imagens de `VITE_URL_FILES`                                                    | 3-4 dias | ✅ implementado |
| **D4**  | **Multi-monitor real** ⭐ — `BrowserWindow` por monitor, "Identificar Monitores" 5s overlay                                             | 2-3 dias | —               |
| **D5**  | Servidor HTTP embarcado — Express porta 7070, 16+ endpoints, auth por device, modo restrito | 2 dias   | ✅ implementado |
| **D6**  | Atalhos globais OS-level — `globalShortcut` + roteamento contextual (substitui `FormKeyUp`)                                             | 1 dia    | —               |
| **D7**  | Player polish — `requestAnimationFrame` para sincronia ±50ms, conversor `.slja` legado                                                  | 2-3 dias | —               |
| **D8**  | Auto-update + distribuição — `electron-updater` (win/mac/AppImage) + GitHub API p/ deb/rpm, opções de beta/check-on-start/auto-download | 1-2 dias | ✅ implementado |
| **D9**  | Polir layout Ribbon — AppMenu hambúrguer, ContextToolbar                                                                                | 2-3 dias | —               |
| **D10** | Funcionalidades restantes (paralelizável) — painel D, texto interativo, vídeos online, editor `.slja` completo                          | —        | —               |

**Caminho crítico para MVP** (instalável + baixa músicas + multi-monitor): D0→D1→D2→D3→D4 + D8 ≈ **2-3 semanas**.

### Estrutura Electron de referência

```
electron/
├── main.cjs              # Entry point do main process
├── preload.cjs           # contextBridge → window.louvorjaApi
└── main/
    ├── apiConfig.js      # Config central de URLs/tokens da API (shared)
    ├── csp.js            # Config central de Content-Security-Policy
    ├── paths.js          # perfil privado fixo, acervo e vídeos independentes
    ├── windows.js        # BrowserWindow factory
    ├── userStore.js      # preferências em <dados>/storage (D1)
    ├── docStore.js       # documentos do usuário em <dados>/library
    ├── jsonCache.js      # Cache de <api>/json_db (D2)
    ├── protocol.js       # louvorja:// custom protocol (D2)
    ├── mediaVariants.js  # extensões intercambiáveis (.opus/.mp3, .jpg/.bmp)
    ├── displays.js       # screen.getAllDisplays + persist por feature (D4)
    ├── windowFactory.js  # openProjection(monitorId, ...), openOperator (D4)
    ├── identifyMonitors.js # Overlay 5s "Monitor N" (D4)
    ├── shortcuts.js      # globalShortcut (D6)
    ├── updater.js        # Auto-update: electron-updater + GitHub API (deb/rpm) (D8)
    ├── devices.js        # Device auth: CRUD + only_authorized_devices flag
    ├── download/
    │   ├── api.js        # <api>/params (D3)
    │   ├── httpQueue.js  # fila HTTPS + pool de workers (D3)
    │   └── integrity.js  # existência + tamanho, aceitando variantes (D3)
    └── httpServer/
        ├── index.js      # Express (D5)
        ├── auth.js       # token + device auth + only_authorized_devices (D5)
        ├── routes.js     # /api/ping, /api/keyboard, /api/song-slides, etc. (D5)
        ├── events.js     # SSE /events (D5)
        └── spa.js        # SPA + aliases Delphi (D5)

electron-builder.yml      # Config NSIS Win (D0)
build/installer.nsh       # NSIS custom (D8)
src/helpers/Platform.js   # Adapter web/desktop (D0)
src/config/Api.ts         # Config central de URLs/tokens (renderer)
```

### Formatos de mídia — Opus e JPEG

A API serve áudio em **Opus** e capas em **JPEG**; o acervo antigo tem os mesmos
arquivos em MP3 e BMP — quem baixou pelas versões anteriores continua com eles no
disco. `electron/main/mediaVariants.js` define os grupos de extensões
intercambiáveis e exporta `variantsOf(caminho)`, que devolve os candidatos
equivalentes na ordem de preferência — sem tocar no disco.

Três pontos consultam essas variantes antes de concluir que um arquivo falta:

| Local                             | Efeito                                                  |
| --------------------------------- | ------------------------------------------------------- |
| `protocol.js` host `files`        | Serve o `.mp3` local quando o banco pede `.opus`        |
| `main.cjs` → `storage:checkLocal` | Indicador "✓ baixado" reconhece o formato antigo        |
| `download/integrity.js`           | Não rebaixa mídia que já está no disco em outro formato |

Ao adicionar um formato novo, basta incluí-lo no grupo correspondente em
`VARIANT_GROUPS` — e no `_MIME_TYPES` do `protocol.js` se o host `local`
também precisar servi-lo.

### Adapter Platform.js

```js
// src/helpers/Platform.js
export default {
  isDesktop: typeof window !== "undefined" && !!window.louvorjaApi,
  api: typeof window !== "undefined" ? window.louvorjaApi : null,
};
```

Helpers atuais (`Storage`, `Path`, `Popup`, `Window`) detectam `Platform.isDesktop` e delegam para `window.louvorjaApi.*` quando rodando em Electron, ou usam fallback web.

### Compatibilidade com Servidor LouvorJA Delphi

Mantida 100%. Endpoints usados:

- `GET <api>/params?type=env` — descobre todos os outros endpoints. O header `Api-Token` só é exigido pelo servidor legado; a API em Workers é pública.
- `GET <files_url>/musics/<lang>/<Album>/<faixa>.opus` — mídia por HTTPS (o endpoint `/ftp` foi descontinuado)
- Cache TTL diário em `userData/configweb.json` (substitui `configweb.ja` do Delphi)

Planos externos antigos não são fonte de verdade para implementação; consulte o código e a documentação atual antes de agir.

### Spec dos forms Delphi (read-only references)

| Arquivo Delphi                                                         | Função                                                            | Usado em |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------- | -------- |
| `/Users/juanaleixo/Repo/louvorja-desktop/fmIniciando.pas`              | Paths, URL fixa, token, idioma                                    | D0/D2    |
| `/Users/juanaleixo/Repo/louvorja-desktop/fmAtualiza.pas`               | Algoritmo de sincronização (referência histórica; hoje via HTTPS) | D3       |
| `/Users/juanaleixo/Repo/louvorja-desktop/fmTransmitir.pas`             | Spec do servidor HTTP (TIdHTTPServer → Express)                   | D5       |
| `/Users/juanaleixo/Repo/louvorja-desktop/fmEditorSlides.pas:1503-1566` | Parser `.slja` (TZipFile + INI)                                   | D10      |
| `/Users/juanaleixo/Repo/louvorja-desktop/fmMenu.pas:13566-14163`       | Escrita `.slja`                                                   | D10      |
