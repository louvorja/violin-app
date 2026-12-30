# 🏗 Arquitetura do Sistema

## 📌 Visão Geral

O LouvorJA é uma SPA baseada em Vue 3 + TypeScript com arquitetura modular dinâmica.
Versão web/desktop do sistema original em Delphi (`louvorja-desktop`).

**Plataformas:**

- **Web/PWA** — build Vite publicado na branch `dist`, servida pelo GitHub Pages
- **Desktop** — Electron 41 (empacotamento NSIS/DMG/AppImage)

A aplicação é composta por:

- Core (App, Router, Pinia Store, Plugins)
- Layout System (Shell com Ribbon / Módulos)
- Module Loader automático via `import.meta.glob`
- Pinia Global Store (migrado de Vuex)
- Sistema de Internacionalização (Vue I18n 11)
- IndexedDB unificado (`louvorja`) para dados offline

Para slides normais de música, o Presentation Core puro é a fonte canônica da
seleção projetada, com transporte validado por Broadcast e SSE, recuperação por
snapshot e comandos entre janelas correlacionados por sessão. Contrato e limites em
[`presentation-core.md`](presentation-core.md).

Outras superfícies live mantêm autoridades menores: Bíblia, projeções de módulo,
anúncios e visibilidade de overlay respondem a pedidos de estado na Shell.
Vídeo, arquivo/PDF, fundo e Libras conservam seus contratos específicos, com
identidade e versão para rejeitar mensagens antigas. Janelas de arquivo e fundo
reabertas leem a seleção transitória validada; o retorno do fundo também recupera
o arquivo ativo. `PdfPageRenderQueue` serializa páginas no mesmo canvas. A matriz
completa e os limites testados estão em
[`architecture-refactor-final-report.md`](architecture-refactor-final-report.md).

O **Modo apresentação** (`src/modules/presentation_mode`) é a mesa de operação do
culto: programa por data à esquerda (documento unificado em `liturgy.library`, com cópia opcional na pasta da igreja), palco com prévia e
controles no centro, biblioteca embaixo (Arquivos, Mídia com o Online, Áudio,
Músicas, Bíblia e Sobreposições) e as saídas à direita — liga/desliga por tela, miniaturas que
refletem as telas reais, "Tirar do ar" e "Limpar tela" (`projection_clear`). Ele
não tem projeção própria: manda cada conteúdo pelos contratos existentes (música,
Bíblia, `file_projection`, vídeo on-line, anúncios). O que é exclusivo do retorno
de palco vai por `return_override`, com o som tocado na janela principal. Reproduzir
não é apresentar: sem a apresentação ligada, o conteúdo fica na prévia e o som
toca com aviso. Uma camada visual e uma de áudio; um vídeo por vez.

Com uma **pasta da igreja** configurada (preferência de cada computador, em geral
uma pasta do OneDrive), o programa de cada data e os modelos de culto ficam em
`<pasta>/LouvorJA/programas/AAAA-MM-DD.json` e `<pasta>/LouvorJA/modelos/`, gravados
pelo main (`electron/main/churchFolder.js`) com escrita atômica e `expectMtime` — uma
gravação nunca passa por cima do que outro computador salvou depois da leitura.
Caminhos dentro da pasta viajam como `igreja:<relativo>`, porque o mesmo OneDrive
mora em endereços diferentes no Mac e no Windows. Cópias em conflito do
sincronizador e edições simultâneas viram uma escolha de versão para o operador.
Sem a pasta, o programa continua no armazenamento unificado deste computador.
No Modo apresentação, carregar uma liturgia ou programa edita o próprio
documento (mesmo UUID; sem cópia de trabalho): um programa novo é rascunho até
o primeiro **Salvar programa**, que cria o `ProgramDoc` da data; os diálogos de
carregar (liturgias e programas com ícone de tipo), metadados (nome/cor/vínculo)
e exportação `.llja` são compartilhados com o módulo Liturgia.

---

## Atualização web/PWA

O build injeta `config/pwaRecovery.cjs` diretamente no HTML, autorizado por hash
na CSP e independente dos módulos, Vue e IndexedDB. Ele registra o SW, compara
o build ativo e aplica código já pronto antes do bootstrap (espera máxima de
2,5 segundos). Se o bootstrap falhar, continua tentando na retomada, ao voltar
a rede e a cada minuto visível. Uma trava por build evita ciclos de recarga;
a recuperação nunca remove dados. Ao montar a interface, entrega o controle
ao monitor de `src/helpers/PwaUpdates.ts`. O SW ativa automaticamente para
permitir a migração de clientes antigos. O monitor verifica na
abertura, no retorno à rede/primeiro plano e a cada 15 minutos em primeiro plano,
com `updateViaCache: none`. A identidade de cada build está no HTML e em
`app-build.json` precacheado: a comparação detecta um controlador mais recente
mesmo após a ativação, sem depender da versão SemVer.
Uma segunda leitura de `app-build.json?network=1` consulta a publicação fora do
precache. O registro usa `sw.js?build=<id publicado>`: a URL muda por publicação,
contornando respostas antigas da CDN mesmo quando ela ignora revalidação HTTP.
Sem rede, a recuperação conserva o registro existente e pode aplicar código já
guardado; não registra o HTML antigo sobre uma instalação mais recente.
Antes da interface montar, também acompanha registros tardios e o fim da
instalação para ativar um SW em espera; só recarrega após terminar a ativação.
O `sw.js` importa `public/sw-skip-waiting.js`, que atende o `SKIP_WAITING` enviado
pela página. No Chrome, só esse pedido feito depois da instalação encerra o SW antigo
assim que ele fica livre. Sem ele, os pedidos da própria página mantinham o antigo
ativo, e a versão nova esperava até 5 minutos (o limite do Chrome), com a aplicação
falhando por timeout nesse meio-tempo.
Falhas de registro, verificação e instalação têm novas tentativas automáticas
com espera crescente de 15 segundos até 5 minutos, somente online e visível.
O timeout de 30 segundos limita a espera sem descartar um registro nativo que
termine depois. O diagnóstico mantém a etapa e distingue `TimeoutError`;
`pwa_update_recovered` registra as tentativas e o tempo até recuperar, enquanto
`update_status` preserva o estado textual no PostHog.

A Shell e a seção Aplicativo em Atualizações avisam quando é preciso recarregar.
A atualização pronta é aplicada automaticamente assim que a janela estiver visível
e sem trabalho ativo, inclusive se o download terminar após o boot ou numa verificação
periódica. A aplicação manual e a recuperação de imports de código/CSS que falharam
usam a mesma guarda: aguardam as escritas de liturgia e finalizam o save web pendente
das preferências; fica bloqueada durante apresentação, reprodução, tarefas e
enquanto o editor de slides está aberto ou há um campo/modal em edição. A recuperação
solicitada fica pendente até o código novo estar pronto e o trabalho terminar;
falhas de gravação impedem a recarga e são retentadas no máximo uma vez por minuto. Não limpa
IndexedDB nem os caches do acervo. Clientes publicados antes dessa rotina recebem
a proteção ao carregar o HTML novo; o SW ativado entrega esse HTML na próxima
navegação/abertura real, mas não substitui o JavaScript de uma aba antiga em execução.

O deploy é serializado e, depois de gerar o precache atual, retém somente assets
imutáveis validados de até cinco builds no total, por até 14 dias e 128 MiB no
total. O build atual nunca é removido pelo orçamento; builds antigos excedentes
são descartados inteiros. HTML, SW e dados do usuário não entram na retenção.
Isso mantém imports de abas antigas durante essa janela; não garante uso offline
de uma aba antiga após a troca do SW nem retenção indefinida.

O banco segue outra regra: os JSONs de `json_db` passam por stale-while-revalidate
no SW (`louvorja-db`), exceto o `config` e pedidos `fresh=1`, que vão
sempre à rede (`config/swDbRoute.cjs`). "Atualizar agora" instala o pacote do
catálogo no web como no desktop, e `Database.invalidate*` também apaga a cópia do
SW — sem isso o próximo `get` regravava o JSON antigo. Nenhuma dessas ações limpa o
`sessionStorage`, onde fica o rascunho do editor de slides.

## Armazenamento desktop

No desktop, o perfil privado do usuário fica separado do acervo e dos vídeos configuráveis:

- **Perfil privado (`paths.dataDir()`):** fixo em `<appData>/LouvorJA Violin/profile`. Guarda preferências (`storage/`), cache do banco (`json_db/`), cache de export do Canva (`canva/`, da conta e nunca no acervo compartilhado), anexos privados (`attachments/media/`), temporários (`temp/videos/`) e dados internos do Electron — IndexedDB, cookies, caches e logs — em `.electron/`.
- **Acervo (`paths.mediaDir()` / `paths.filesDir()`):** pasta configurável independente. Padrões compartilhados: `%PUBLIC%/Documents/LouvorJA Violin/Acervo` (Windows), `/Users/Shared/LouvorJA Violin/Acervo` (macOS) e `/var/lib/louvorja-violin/acervo` (Linux), sem fallback silencioso para `Documentos` particulares.
- **Vídeos (`paths.videosDir()`):** pasta configurável independente, por padrão `<pasta de vídeos do sistema>/LouvorJA Violin`.

As bibliotecas do app guardam os arquivos em pastas próprias do acervo, uma
subpasta por registro: `files/media-library/<id>/`, `files/background-projection/<id>/`,
`files/background-sound/<id>/` e `files/liturgy-files/<id>/` (esta última só para
pacote importado). O IndexedDB guarda metadados e o caminho **relativo** — assim
mover o acervo não quebra referência. No navegador os bytes vão para o OPFS
(5 GB quando OPFS + Service Worker estão ativos) ou, sem eles, para o
IndexedDB como `Blob` (500 MB). As pastas ficam fora de `musics/images/covers`,
então não entram em "Limpar mídia" nem na limpeza automática. A tela de
Armazenamento tem **Arquivos sem registro → Limpar** para remover cópias
antigas; a restauração de backup também limpa o que não ficou referenciado.

O cache de export do Canva (`<perfil>/canva/`, obtido por `paths.canvaDir()`) fica no
perfil privado da conta (migrado de endereços antigos `<dados>/canva` e
`<dados>/files/canva` pelo `storageLayout.js`), nunca no acervo compartilhado: tem
contagem própria na tela de Armazenamento, sobrevive ao "Limpar mídia" e fica fora do
limite de espaço e da remoção de arquivos não referenciados — apagá-lo por idade
forçaria uma reexportação, que gasta a cota do Canva. Ele só sai pelos selos da aba Canva
ou pelo botão "Limpar exportações do Canva".

## 🧠 Stack

| Tecnologia | Versão | Uso                 |
| ---------- | ------ | ------------------- |
| Vue        | 3.5    | Framework           |
| Reka UI    | ^2.x   | Base dos primitivos |
| Pinia      | 3      | Estado global       |
| Vue Router | 5.0.6  | Rotas               |
| Vue I18n   | 11     | Traduções PT/ES     |
| TypeScript | 6      | Tipagem             |
| Vite       | 7      | Build               |
| Electron   | 41     | Desktop nativo      |
| idb        | —      | IndexedDB wrapper   |
| pdfjs-dist | 6      | Renderização de PDF |

---

## 🔗 Configuração Central de API (`config/Api.ts`)

Todas as URLs e tokens da API são derivados de um conjunto mínimo de variáveis
de ambiente. Qualquer arquivo no renderer que precise de uma URL da API deve
importar de `config/Api.ts` em vez de ler `import.meta.env` diretamente.

### Fonte única de verdade

```ts
import { API_URL, API_URL_DB, API_URL_FILES, API_TOKEN, API_URL_FALLBACK } from "@/config/Api";
```

| Export             | Derivação                                       | Exemplo                                    |
| ------------------ | ----------------------------------------------- | ------------------------------------------ |
| `API_URL`          | `VITE_URL_API`                                  | `https://api.louvorja.workers.dev`         |
| `API_URL_DB`       | `API_URL + VITE_PATH_JSON_DB`                   | `https://api.louvorja.workers.dev/json_db` |
| `API_URL_FILES`    | `API_URL + VITE_PATH_FILES`                     | `https://api.louvorja.workers.dev/file`    |
| `API_TOKEN`        | `VITE_API_TOKEN`                                | `02@v2nFB2Dc`                              |
| `API_URL_FALLBACK` | `VITE_URL_API_FALLBACK`                         | `https://api.louvorja.com.br`              |
| `apiOrigin()`      | `API_URL`                                       | Usado por `Database.ts` para rotas REST    |
| `getFallbackUrl()` | Substitui origem da API principal pela fallback |                                            |

### Main process (`electron/main/apiConfig.js`)

O main process não tem acesso a `import.meta.env`. As variáveis são recebidas
do renderer via IPC `setRemoteConfig()` no boot (`main.js`).

```js
const apiConfig = require("./apiConfig.js");
const cfg = apiConfig.getConfig();
// cfg.apiUrl, cfg.apiUrlDb, cfg.apiUrlFiles, cfg.apiToken, cfg.apiUrlFallback
```

### Fallback automático

Quando a API principal falha (erro de rede ou HTTP), as chamadas são repetidas
automaticamente na API de fallback. Implementado em:

- `src/helpers/Database.ts` — fetch com retry
- `src/helpers/BundleInstaller.ts` — fetchRemoteConfig com retry
- `src/helpers/BibleBundleInstaller.ts` — bundle só da Bíblia (`/db/bible-bundle`), sob demanda
- `electron/main/download/api.js` — getParams com retry

---

## 🧩 Arquitetura Modular

Cada módulo em `src/modules/<id>/` segue esta estrutura:

```text
<id>/
├── manifest.ts          # Metadados + Ribbon pages
├── index.ts             # Registra o módulo — importa `./manifest`
├── components/          # Componentes Vue do módulo
│   └── Index.vue        # Componente principal
└── lang/                # Traduções do módulo
    ├── pt.json
    └── es.json
```

### manifest.ts

```ts
import { ModuleEnum } from "@/enums/ModuleEnum";
import { ICONS } from "@/config/Icons";
import $modules from "@/helpers/Modules";

const moduleId = ModuleEnum.BIBLE;
const modulePath = $modules.getPath(moduleId);
const moduleCtxId = "ctx_" + moduleId;

export const module: Module = {
  id: moduleId,
  title: `${modulePath}.title`,
  description: `${modulePath}.description`,
  showInMainMenu: true,
  icon: ICONS.MODULES.BIBLE,
  color: "#c0392b",
  category: ModuleCategoryEnum.BIBLE,
  group: ModuleGroupEnum.BIBLE_GENERAL,
  order: 0,
  dependencies: [],
};
```

### Menu contextual (RibbonPage)

```ts
export const contextualPages: RibbonPage[] = [
  {
    id: moduleCtxId,
    title: `${modulePath}.ribbon.title_ctx`,
    contextual: true,
    activeOnModules: [moduleId],
    groups: [
      {
        id: `${moduleCtxId}_actions`,
        title: "ribbon.groups.actions",
        buttons: [
          { id: `${moduleId}_play`, icon: ICONS.PLAYER.PLAY, ... },
        ],
      },
      {
        id: `${moduleCtxId}_wallpaper`,
        title: `${modulePath}.ribbon.wallpaper`,
        customCategory: RibbonWallpaper,  // ← componente Vue importado diretamente
      },
    ],
  },
]
```

### Tipos de botão na ribbon

| Tipo             | Descrição                                       |
| ---------------- | ----------------------------------------------- |
| `action`         | Botão padrão que dispara `MODULE_RIBBON_ACTION` |
| `checkbox`       | Checkbox ligado a `optionKey` no UserData       |
| `switch`         | `LjSwitch`                                      |
| `select`         | `<select>` com opções de `optionKey`            |
| `slider`         | `LjSlider` com `min`/`max`/`step`               |
| `screen`         | Botão de projeção com seletor de monitores      |
| `customCategory` | Grupo inteiro substituído por componente Vue    |

O seletor do botão `screen` salva o monitor apenas para a feature daquele
utilitário. No Electron, `options.displays.feature_displays` guarda a identidade
do monitor escolhido sem alterar os papéis globais de Opções → Monitores.
“Usar padrão” remove a escolha individual e volta ao papel do módulo; “Mesma
janela” desativa somente aquela feature. Se o monitor escolhido estiver ausente,
a resolução não deve cair em outro monitor por herança.

### Ciclo de vida e desempenho das abas

`src/layout/Modules.vue` importa o componente de cada módulo sob demanda. Para
módulos embedded, somente a aba ativa fica no DOM; um `KeepAlive` limitado
conserva as últimas telas comuns dentro de um limite adaptado a `deviceMemory` e
`hardwareConcurrency` (`src/helpers/RuntimePerformance.ts`). Relógio,
cronômetros e liturgia ficam em uma faixa persistente separada porque podem
continuar alimentando uma projeção enquanto outra aba está ativa. Popups como
mídia, letra e álbum continuam coexistindo fora desse limite.

Listeners registrados por `useBroadcastListener` são removidos durante a
desativação de uma aba KeepAlive e registrados novamente na ativação. Assim,
trocar de aba preserva o estado visual sem manter callbacks de módulos inativos
processando cada evento cross-window.

**Regra: lógica que depende de um evento enquanto OUTRA aba está ativa não pode
morar na aba.** Quem prova isso é a **pausa automática do som de fundo**: os
gatilhos — dois `watch` de `modules.media.*` e quatro tipos de broadcast —
ficavam no `Index.vue` do módulo, e o operador só abre outra mídia estando
**noutra** aba. Os broadcast paravam no `onDeactivated`, os `watch` morriam na
desmontagem (a faixa de consultas guarda só `moduleCacheMax: 4`), e o
`autoPause` em si era lido de um cache local nunca atualizado pela ribbon, que é
onde a opção é ligada.

Os cinco gatilhos, e por quê cada um existe:

| Gatilho                           | Cobre                                                         |
| --------------------------------- | ------------------------------------------------------------- |
| `watch(modules.media.show)`       | vídeo/YouTube (minimizar, abrir)                              |
| `watch(modules.media.is_playing)` | arquivo de áudio e vídeo direto (`openAudio` escreve o sinal) |
| `FILE_PROJECTION`                 | vídeo da Biblioteca e da Liturgia                             |
| `ONLINE_VIDEO_PROJECTION`         | vídeo on-line                                                 |
| **`SLIDES_DATA`**                 | **música**                                                    |
| **`SITE_PROJECTION`**             | **projeção de Site (liturgia e Canva)**                       |

`SITE_PROJECTION` é o da projeção de URL: `ProjectionWindows.openSiteWindow`
abre janela externa, não escreve `modules.media.*` nem manda `FILE_PROJECTION` —
o broadcast é o único sinal. Sai com `{ source }` (`"liturgy"`/`"canva"`) e
**sem a URL**, que é conteúdo do terceiro.

`SLIDES_DATA` é o ponto não óbvio: o caminho de música
(`useMedia._launchProjection`) **nunca** escreve `modules.media.is_playing` — o
áudio passa por `_loadAudioSrc`, não por `openAudio` —, e `modules.media.show`
só dispara o `watch` quando o valor MUDA, o que não acontece na segunda música
da sessão. Então, sem o broadcast, tocar música não pausava nada. Ele é enviado
incondicionalmente, inclusive em modo áudio (sem slides).

Hoje gatilhos e `autoPause` vivem em `src/composables/useBackgroundSound.ts` —
o dono do player, chamado pelo `Footer`, que é sempre montado:

- `armarAutoPause()` roda **uma vez**, dentro de `effectScope(true)`: um scope
  destacado não é parado quando o componente da chamada desmonta;
- `$broadcast.listen` direto, **não** `useBroadcastListener`, porque este
  pausa o listener na troca de aba — que é exatamente onde o vídeo está;
- `carregarConfig()` (chamado pelo `Footer`) aplica o registro persistido, para
  a opção valer depois de reiniciar o app sem abrir a aba do módulo;
- a ribbon empurra `bg.autoPause` ao salvar, como já fazia com `repeat` e fades;
- o fader usado é `fadeOutMs` (o compartilho), não o cache local da tela.

Tabelas grandes usam paginação incremental. O tamanho inicial também segue o
perfil de recursos, para evitar montar centenas de linhas e componentes antes do
primeiro paint; o scroll continua carregando as páginas seguintes.
Em listas de músicas, o menu de cada linha permanece disponível, mas as ações
rápidas só montam seus botões quando a linha recebe mouse ou foco; isso evita
criar centenas de botões e ícones a cada troca de aba.

O registro usa os manifests compactos; os wrappers `src/modules/*/index.ts` não
entram no caminho crítico. Os textos completos de cada módulo são carregados
quando a aba é aberta, enquanto os títulos curtos permanecem disponíveis no
boot para a Ribbon.

No Electron, a janela principal usa o throttling normal do Chromium quando não
há projeção visível. O `windowFactory` desliga esse throttling somente enquanto
uma janela auxiliar de projeção está visível, preservando relógios e timers no
telão sem manter CPU alta quando o operador minimiza o app.

No Windows, a janela principal abre maximizada no primeiro uso e depois restaura
o modo, o tamanho e a posição escolhidos em `options.windows.main`. A geometria
é ajustada à área útil dos monitores disponíveis, e minimizar ou usar tela cheia
temporariamente não altera essa preferência. A maximização espera a exibição
da interface para não antecipar o fechamento do splash.

A reconciliação dos monitores mantém a projeção local quando nenhum monitor foi
atribuído ou a escolha é "Mesma janela". Um monitor configurado que ficou ausente
ou ambíguo continua ocultando sua projeção até que o destino volte a estar disponível.

---

## 🔄 Gerenciamento de Estado

### UserData (preferências persistidas)

```ts
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";

// Sempre usar KEYS.* — NUNCA strings hardcoded
$userdata.get(KEYS.OPTIONS.THEME);
$userdata.set(KEYS.OPTIONS.THEME, "dark");
```

Todas as chaves de `$userdata.get/set` **devem** ser referenciadas via `KEYS.*` de
`src/constants/UserDataKeys.ts`. Nunca use strings literais como `"theme"` ou
`"options.auto_cache_media"` — isso quebra a rastreabilidade e dificulta refatorações.

### Fundo do texto dos módulos utilitários

Timer, timer_worship, cronômetro e relógio têm uma "caixa de texto" com o mesmo
contrato dos slides (`useSlideStyle.textBoxStyle`), com uma diferença: aqui a
**cor também é configurável** — o `<input type="color">` do painel só devolve
`#RRGGBB`, então a transparência vem no controle ao lado.

| Chave                     | Papel                          | Padrão        |
| ------------------------- | ------------------------------ | ------------- |
| `text_background_enabled` | liga o fundo                   | `false`       |
| `text_background_color`   | cor do fundo                   | `transparent` |
| `text_background_opacity` | transparência do fundo (0–100) | `100`         |
| `text_border_enabled`     | liga a borda                   | `false`       |
| `text_border_color`       | cor da borda                   | `#FFFFFF`     |
| `text_border_opacity`     | transparência da borda (0–100) | `100`         |
| `text_border_radius`      | cantos arredondados (px, 0–50) | `0`           |
| `text_border_width`       | espessura (px, 0–20)           | `2`           |

Os padrões são neutros: quem já usava o fundo continua vendo igual. As chaves são
declaradas no manifesto de cada módulo — é isso que faz programa, projeção e
camada da tela de fundo lerem o mesmo contrato, inclusive em instalações antigas
sem essas chaves salvas.

O estilo é montado **uma vez**, em `textBoxStyle()`
(`src/helpers/ModuleFormatting.ts`), e consumido nos dois lugares que desenham o
módulo: `useModuleBodyStyle` (tela do programa) e `ModuleProjectionLayer` (janela
de projeção e camada da tela de fundo). Se os dois calculassem sozinhos, o mesmo
módulo sairia diferente no telão.

A caixa **acompanha o texto** (`width: fit-content` + `padding: 0.2em 0.4em`),
como nos slides — era `width: 100%`, e o fundo preenchia a linha inteira.

Isso obriga a diretiva `v-fit-clock-line` (que encolhe a fonte do relógio para a
linha caber) a medir o **palco**, não a própria caixa: medindo a caixa — que
agora encolhe junto com o texto — ela diria sempre "cabe" e a redução nunca
dispararia, quebrando a linha em vez de encolher. Por isso ela aceita
`{ size, widthFrom }`, e quem entrega o palco são os três call sites (camada de
projeção, módulo clock e `Clock.vue`).

Estrutura do `user_data` no Pinia store:

```js
{
  theme: string, // id de tema ou "auto" (acompanha o sistema); padrão: "auto"
  language: "pt" | "es",
  layout: "apps" | "ribbon",
  remote: { is_connected, url, token },
  modules: {
    [moduleId]: { search, filter, ...customization },
    musics: {
      playlists: Playlist[],              // Array de playlists do usuário
      selected_playlist: string | null,   // ID da playlist selecionada
    },
  },
  options: {
    /* slides, player, projeção */
    // Auto-update (KEYS.OPTIONS.*):
    use_beta_updates: boolean,          // considera pré-releases
    check_updates_on_start: boolean,    // verifica ao iniciar
    auto_download_updates: boolean,     // baixa automaticamente
    last_app_check: string | null,      // última verificação (ISO)
  }
}
```

Estado volátil da shell (AppData, não persistido):

```js
// appdata (KEYS.SHELL.*)
{
  is_dark: boolean,
  app_update_available: boolean,
  app_update_version: string,
}
```

Se precisar de uma nova chave, adicione o entry em `KEYS.*` em
`src/constants/UserDataKeys.ts` antes de usar no código.

### IndexedDB unificado (`louvorja`)

Gerenciado via `src/helpers/IndexedDB.ts`. Tabelas definidas em `src/constants/DbTables.ts`.

```
louvorja/
├── settings                                  ← wallpaper, preferências diversas
├── cache                                     ← datasets não roteados + blobs legados
│
│   ─── Catálogos normalizados (1 registro por entidade) ───
├── musics                                    ← resumos {locale}_musics + detalhes music_<id>
├── hymnal / hymnal_1996                      ← hinos item a item (referenciam id_music)
├── albums                                    ← álbum por álbum (referenciam musics[])
├── music_categories                          ← categoria por categoria (referenciam albums[])
├── online_videos_channels / online_videos_playlists / online_videos
│                                             ← catálogo online normalizado; playlist → channel_id,
│                                                video → playlist_id
├── bible_versions / bible_books              ← versão/livro por registro
├── bible_chapters                            ← 1 capítulo por chave (bible_<v>_<livro>_<cap>)
│
│   ─── Bibliotecas dos módulos ───
├── background_projection.library / .category
├── background_sound.category / .library
├── overlay.image / .slots
├── custom_online_videos.videos / .thumbnails ← Meus Vídeos Online
├── custom_collections.songs / .collections   ← Coletâneas personalizadas
├── media_library.library                     ← Biblioteca de mídia
├── audio_library / image_library             ← bibliotecas legadas de mídia
├── liturgy.library                           ← documentos do culto: liturgias, dias, programas e modelos (kind)
└── liturgy.library.v1                        ← backup da biblioteca anterior à migração
```

Helper genérico para a tabela `settings`:

```ts
import { getSetting, saveSetting } from "@/helpers/SettingsStorage";

await saveSetting({
  id: "main",
  image: arrayBuffer,
  mime: "image/png",
  color: "#000",
  position: "cover",
});
const wp = await getSetting("main");
```

#### Cache do banco em camadas (`Database.ts`)

`$database.get(chave)` resolve o JSON em três camadas:

1. **Memória** — instantânea, vale na sessão.
2. **IndexedDB** — tabela roteada pela chave (ver abaixo), com registros item a item.
3. **Rede** — `API_URL_DB` (derivada de `VITE_URL_API`) com header `Api-Token`; grava nas duas camadas acima.

**Roteamento** (`routeFor` em `Database.ts`) — a leitura reconstrói exatamente as
formas antigas, então consumidores continuam usando `$database.get("pt_musics")`
sem alteração:

| Chave                                                   | Tabela                                  | Estratégia                     |
| ------------------------------------------------------- | --------------------------------------- | ------------------------------ |
| `{locale}_musics` · `_hymnal` · `_hymnal_1996`          | respectiva                              | itens (1 linha/música)         |
| `music_<id>`                                            | musics                                  | registro individual (`m:<id>`) |
| `album_<id>`                                            | albums                                  | registro individual            |
| `{locale}_categories`                                   | music_categories                        | itens                          |
| `{locale}_bible_version` / `_bible_book`                | bible_versions / bible_books            | itens                          |
| `bible_<v>_<livro>_<cap>`                               | bible_chapters                          | registro individual            |
| `{locale}_collections_online`                           | online_videos_channels/playlists/videos | composto (3 tabelas)           |
| `{locale}_doxology_albums` · `{locale}_children_albums` | doxology_albums / children_albums       | itens (1 linha/álbum)          |
| demais                                                  | cache                                   | registro único                 |

**URLs de rede por chave** (`fetchUrlFor`): todas vêm do json_db (`Path.db`),
inclusive `_collections_online`, `_doxology_albums` e `_children_albums`. Essas
três eram rotas REST da API (`/{lang}/collections/online` e
`/{lang}/albums/category/{doxology,children}`, hoje descontinuadas) e agora são
chaves `/json_db/{lang}_collections_online`, `_doxology_albums` e `_children_albums`.
Toda resposta 200 é injetada automaticamente no IDB via `writeRouted`.

- **Registro de item**: `{ id: "{chave}:{id}", file, dataId, seq, data, ts, v }` —
  `seq` preserva a ordem do servidor na reconstrução; `v` (versão do app,
  `VITE_DB_VERSION`) invalida o dataset inteiro quando muda.
- **Escrita incremental (diff)**: no refresh compara com as linhas existentes e
  grava apenas itens **novos/alterados**, remove os ausentes — músicas novas
  entram na tabela sem reescrever tudo.
- **Migração legada**: blobs antigos na tabela `cache` sob a mesma chave são
  lidos uma última vez, migrados para as tabelas novas e apagados da `cache`.
- **Stale-if-error** — sem rede, qualquer entrada existente é usada em vez de falhar.
- **`opts.fresh`** — ignora memória/IDB e usa cache-buster por timestamp
  (botão "Atualizar coletâneas"). O protocolo desktop também ignora seu TTL de
  24 horas nesses pedidos; sem rede, conserva a cópia anterior. Atualizar o app
  expira os JSONs do disco sem apagá-los. Falha de leitura do IndexedDB permite
  tentar a rede e falhas de persistência são diagnosticadas no PostHog.
- **Invalidação**: `$database.invalidate()` limpa todas as tabelas gerenciadas;
  `invalidate("pt_musics")` apaga só as linhas daquele dataset (pt não afeta es).
  A tela **Opções → Atualizações** expõe os dois botões de limpeza.
  Em **Sincronizar → Armazenamento** fica o botão **Restaurar banco de dados**
  (`BundleInstaller.install({ force: true })`: baixa ZIP da API, extrai JSONs,
  publica os datasets e o marcador em uma transação IndexedDB).

#### Pacotes de catálogo e Bíblia

`BundleInstaller.ts` usa `/db/catalog-bundle` para instalação inicial e atualização
do catálogo (~4 MB, sem capítulos) e mantém `/db/bundle` para restauração completa.
O pacote completo contém as tabelas de catálogo e os capítulos bíblicos.
`BibleBundleInstaller.ts` usa `/db/bible-bundle` sob demanda nas telas bíblicas.
As três rotas são distintas; o nome interno do objeto R2 não é um contrato do app.

Cada ZIP contém `_bundle_manifest.json` com `schema_version: 1`, `kind`
(`catalog`, `full` ou `bible`) e a lista exata de arquivos com tamanho em bytes e
SHA-256. O gerador da API valida referências e todos os capítulos esperados a
partir das versões e livros antes de publicar. O Worker do app verifica CRC,
manifesto, nomes, arquivos faltantes/extras, tipo do pacote e SHA-256 antes de
entregar cada JSON. O manifesto não é um dataset e nunca vai para o IndexedDB.
`Sha256.ts` usa WebCrypto quando disponível e SHA-256 em JavaScript nos demais
ambientes, preservando a validação dos pacotes e os hashes da biblioteca de mídia.

`BundleInstaller.install({ catalogOnly: true })` baixa o catálogo com `no-store`,
usa fallback da API quando necessário e publica os datasets e o marcador na mesma
transação IndexedDB. A versão vem do `config` validado dentro do ZIP; versão
ausente ou diferente da solicitada rejeita a instalação. Erro ou cancelamento
preserva o catálogo anterior. A restauração manual usa o pacote completo.

O marcador registra o tipo e a revisão de validação. Um catálogo instalado não
significa Bíblia instalada; apenas um marcador completo validado pode satisfazer
as duas verificações. Marcadores anteriores à validação deixam os dados salvos
legíveis, mas exigem nova instalação verificada na próxima solicitação do pacote.
O marcador bíblico usa revisão 2 e só é gravado após todos os capítulos.

**Pontos de uso:**

- PWA instalado: pode garantir o catálogo após oito segundos, online, sem economia
  de dados e fora de redes 2G. Aba comum não faz esse download automático.
- Desktop: baixa o catálogo automaticamente assim que o armazenamento estiver
  pronto, sem confirmação, mesmo quando a Verificação Inicial está oculta. Se
  estiver offline, tenta ao reconectar. O diálogo acompanha a mesma instalação
  e oferece nova tentativa em caso de falha; a varredura detalhada é opcional.
  Sincronizar também garante o catálogo antes de leituras em massa. O catálogo
  já instalado é reaproveitado, e esse download não traz áudios nem capítulos.
- Aplicar atualização do catálogo usa o pacote menor. Reinstalar/restaurar o banco
  explicitamente usa o pacote completo.
- Catálogos instalados são conferidos no boot/retomada/reconexão, com intervalo
  mínimo de 15 minutos e recuo após falha. A versão publicada pode mudar sem
  mudar o app. O marcador de instalação, não uma consulta recente ao `config`,
  determina a versão instalada. A checagem remota não solicita versões anteriores.
  A instalação aguarda escritas de rede em curso e descarta respostas iniciadas
  antes da troca, para que elas não sobrescrevam o catálogo recém-instalado.
- Bíblia e Busca Bíblica compartilham um download do pacote bíblico quando faltam
  seus capítulos. O catálogo menor não satisfaz essa solicitação.

Os downloads são serializados e solicitações iguais compartilham a promessa.
Um pacote completo em andamento pode atender catálogo e Bíblia; qualquer outro
par diferente espera e depois baixa seu pacote. Falhas automáticas têm cooldown
local de cinco minutos. Cancelamento não inicia uma tentativa no fallback.

A Bíblia é escrita capítulo a capítulo para limitar memória; uma interrupção
mantém os capítulos já escritos e não grava o marcador. A próxima solicitação
recomeça. Falta do ZIP preserva o fallback de capítulos via `Database.get()`.
`bibleRevision` é incrementada quando capítulos mudam, sem confundir instalação
do catálogo com instalação de Bíblia. Busca por palavra usa somente o IndexedDB.

**Versões da Bíblia "baixadas"** (`helpers/BibleDownloads.ts`): detecção
unificada por união — capítulos completos no IDB (`bible_chapters`) ∪ cache
em disco (`<dados>/json_db`) ∪ flag manual
(`BIBLE_DOWNLOADED_VERSIONS`). Usada pelo select do módulo Bíblia, Controle
Remoto, Sincronizar e StartupCheck.

---

## Download de coletâneas no web/PWA

`Platform.download` e `Platform.storage` têm o mesmo contrato nas duas plataformas:
no Electron são o downloader do main process e a pasta de dados; no web/PWA são o
adaptador `helpers/WebFileStore.ts`, que grava no Cache Storage (`louvorja-audio` e
`louvorja-images`). `useSyncManager` e a tela **Sincronizar** não distinguem a
plataforma: o PWA mostra só a aba Coletâneas (Bíblia, pasta de dados e versão
clássica seguem exclusivos do desktop).

- **Disponibilidade por música.** Os indicadores das coletâneas contam IDs de
  músicas com todos os áudios declarados disponíveis (cantado/playback), sem
  incluir imagens nem músicas sem áudio. Capas e fundos são cache compartilhado:
  remover uma coletânea apaga seus áudios e preserva as imagens.
  A limpeza geral de mídia continua removendo ambos apenas em acervo privado.
  Em pasta compartilhada, o escritor ativo pode excluir manualmente os downloads
  selecionados após confirmação; a limpeza geral e automática permanece bloqueada.
  Cada conta assina o acervo ao abrir (`electron/main/collectionAccounts.js`, pasta
  `.louvorja-contas/`), e a confirmação nomeia as outras contas que abriram nos
  últimos 90 dias. Só esta conta, com assinatura de 30 dias ou mais, é tratada
  como pasta privada; antes disso, o aviso é genérico.
- **URL é a chave.** O arquivo é guardado sob a mesma URL que o player pede
  (`Path.file`), então o service worker o serve sem nenhuma mudança nos consumidores.
- **Service worker** (`vite.config.js`): as rotas de áudio e imagem não têm
  `expiration`, nem por data nem por quantidade. O fetch do download passa pelo
  service worker, que registra cada URL no plugin de expiração: com `maxEntries` ele
  apagava o que acabara de ser baixado acima do limite, e o acervo voltava a "não
  baixado". Pelo mesmo motivo só resposta 200 legível entra no cache (a opaca de um
  `<img>` custa ~7MB de cota cada). A de áudio usa `rangeRequests`, sem o qual o
  Chrome Android não toca nem pula dentro do áudio em cache. O padrão de áudio inclui `.opus`, formato do catálogo atual; manter
  igual a `AUDIO_RE` em `WebFileStore.ts`.
- **Identidade das mídias.** `WebFileStore` reconhece a URL pública e os prefixos
  antigos de `/file` para o mesmo caminho. Download, conferência, contagem e
  remoção usam essa equivalência; arquivos existentes não precisam ser baixados
  novamente após trocar o domínio do catálogo. A fila confere as chaves gravadas
  e registra falhas e contagens no PostHog. Falta de espaço interrompe novas
  tentativas sem apagar o acervo. O diagnóstico de armazenamento registra uso,
  cota, persistência e contagens, sem enviar URLs ou conteúdo dos arquivos.
- **Catálogo local.** O scan de álbuns baixados lê só o IndexedDB. O app instalado
  chama `ensureCatalogBundle()` sozinho alguns segundos depois do boot, com internet
  (`helpers/CatalogAutoInstall.ts`: é um ZIP de ~4MB, então a aba comum do navegador,
  a economia de dados e o 2G ficam de fora); nos demais casos ele desce ao abrir
  Sincronizar. É o equivalente da Verificação Inicial do desktop.
- Só respostas 200 completas são gravadas; um 206 contaria como arquivo inteiro.

---

## Recursos do desktop no web/PWA

Recurso novo entra pela **capacidade do navegador**, não pelo sistema operacional:
o PWA no Mac/Windows/Linux segue o mesmo caminho do Android, e só fica de fora o
que o navegador de fato não oferece.

- **Tela acesa** (`helpers/WakeLock.ts`): equivalente web do `powerBlocker` do
  Electron. Vários motivos podem pedir a trava (projeção, tela cheia, mídia em
  cena) e ela só cai quando o último sai. A janela principal liga em
  `main-shell.js`; as janelas de projeção e o relógio em `main-auxiliary.js`.
  Esses dois bootstraps são independentes: o que vale para "todas as janelas"
  precisa entrar nos dois.
- **Abrir `.slja`**: botão em Importar/Exportar (funciona em qualquer navegador,
  inclusive Android) e `file_handlers` + `launchQueue` no Chrome/ChromeOS. O
  Android não oferece `file_handlers`.
- **Armazenamento**: aba própria em Sincronizar mostra uso, limite e se o
  navegador prometeu não apagar os dados (`navigator.storage.persist()`); o PWA
  instalado pede essa proteção no boot e o download também. O botão "Limpar
  mídia" apaga só os caches de áudio e imagem; o catálogo (IndexedDB) fica.
- **Só no desktop, sem equivalente web**: baixar vídeo online (yt-dlp), servidor
  HTTP local (chat, controle remoto, dispositivos, OBS), atalhos globais do SO,
  iniciar com o sistema e pasta de dados escolhida pelo usuário.

## 🖥️ Versão clássica (Delphi)

A detecção da versão clássica é feita em `electron/main/classicLibrary.js`,
usando os palpites de `electron/main/mediaRoots.js`. O app aceita tanto a raiz
da instalação quanto a própria pasta `config/`; mídia em `capas/`, `imagens/`
ou `musicas/` basta para validar, assim como um `config/database.db` não vazio.
No Windows, os dois `Program Files` e as pastas expostas por
`ProgramFiles`/`ProgramFiles(x86)` são consultados — a unidade não é fixada em
`C:`.

### Fluxo de login

- A configuração é explícita na seção **Armazenamento** de
  `AppMenuSincronizar.vue`; o app não ativa uma pasta de outro programa sem a
  confirmação do operador.
- `storage.classicDir`, `storage.classicLang` e `storage.classicEnabled` são
  aplicados pelo processo principal sem reiniciar a aplicação.
- O idioma é lido primeiro do arquivo `.translate` junto à instalação Delphi;
  os marcadores `%APPDATA%/LouvorJA/configPT.ja` e `configES.ja` são fallback.
  Se ambos existem e não há `.translate`, não se adivinha o idioma.

### Sincronização e importação

- Em `AppMenuSincronizar.vue`, o botão de versão clássica aparece em todo o
  desktop, não apenas no Windows.
- Quando a instalação padrão não é encontrada, o usuário pode apontar
  manualmente o diretório raiz ou `config` da instalação clássica.
- O modo clássico é **somente leitura**: o catálogo JSON/bundle atual continua
  sendo a fonte de verdade; a resolução de mídia consulta primeiro `files/` do
  Violin e depois o acervo Delphi. O `database.db` antigo não é sobrescrito nem
  importado automaticamente.
- Quando o modo clássico está ativo, a origem em runtime é atualizada sem
  reiniciar a aplicação e o cache de disponibilidade é refeito.
- Ao trocar a pasta, o alerta oferece `Copiar` / `Mover` / `Cancelar`.
- A importação clássica copia apenas as pastas de mídia:
  - `capas` → `covers`
  - `imagens` → `images`
  - `musicas` → `musics/<lang>`
- Em `Mover`, só essas pastas são removidas da origem.

---

## 🌎 Internacionalização

- Tradução global em `src/lang/pt.json` e `src/lang/es.json`
- Tradução por módulo em `src/modules/<id>/lang/`
- Traduções completas de módulo são carregadas sob demanda na primeira abertura;
  títulos curtos de todos os módulos ficam no metadata de boot para a Ribbon.
- Chave de tradução: `modules.<id>.<key>` no i18n global
- Helper `tt(key)` prefixa `modules.<id>.` automaticamente — usar para chaves do módulo
- Helper `t(key)` acessa chaves globais (ex.: `t("actions.save")`) — usar para chaves compartilhadas
- Regra: `modules.<id>.*` é exclusiva do módulo; global define apenas chaves compartilhadas (`actions.*`, `components.*`, etc.)
- Detalhes completos em `docs/i18n.md`

---

## ⌨️ Atalhos de Teclado

| Tipo                  | Implementação                | Quando funciona                  |
| --------------------- | ---------------------------- | -------------------------------- |
| **In-window**         | `src/helpers/Hotkeys.js`     | Apenas com janela do app em foco |
| **Global (OS-level)** | `electron/main/shortcuts.js` | System-wide                      |

Atalhos in-window registrados em `src/bootstrap/main-shell.js` via `Hotkeys.register()`.

O Play/Pause multimídia nativo passa por `src/helpers/PlayerMediaSession.ts`
(`navigator.mediaSession`) e chama o mesmo `useMedia` do Space e dos botões, respeitando
o fade. Só a janela principal instala esses controles, enquanto há mídia carregada.
Durante o fade, cada toque inverte o pedido atual: o sistema pode enviar `pause`
novamente porque o elemento ainda toca durante o fade-out. Os atalhos globais opcionais
do Electron também enviam sempre à principal, mesmo com projeção ou retorno em foco.

### Command no Mac

As combinações com modificador moram em `src/constants/HotkeyCombos.ts` (`HOTKEY.*`),
e o registro, as dicas (`LjTooltip :shortcut`, `RibbonButton.shortcut`) e a lista do F1
leem dali. `Mod` é o Command no Mac e o Ctrl nos outros sistemas; o rótulo sai de
`formatShortcut()` (`⇧⌘N` no Mac, `Ctrl+Shift+N` fora dele) — não escreva "Ctrl+X" em
texto traduzido.

`Ctrl` explícito fica só onde o Mac já usa o Command: ⌃M (⌘M minimiza), ⌃Tab (⌘Tab troca
de app), ⌃Espaço (⌘Espaço é o Spotlight) e ⌃⌥D (⌥⌘D é o Dock). No Mac o Ctrl continua
valendo por baixo do Command, sem aparecer na lista: o controle remoto manda Ctrl seja qual
for o sistema. No navegador do Mac, ⌘N, ⇧⌘N e ⌘W ficam com o Chrome, então ali a interface
mostra o Ctrl.

⌘W / Ctrl+W fecha a aba à vista, como no Chrome; sem aba, a janela — pelo mesmo
`window:close` do botão de fechar, que com projeção no ar só tira a janela da frente. O
app não define menu, e o "Fechar" do menu padrão do Electron usa essa tecla: no Mac ele a
pega antes da página, e no Windows e no Linux age sempre que a página não a cancela — o
que acontece com o foco num diálogo, num menu aberto ou com um alerta na tela, onde o
Hotkeys não age. Por isso o `before-input-event` da janela principal
(`electron/main/closeTabKey.js`) cancela a tecla nos três sistemas e a entrega ao Hotkeys
pelo mesmo evento sintético do `/api/keyboard`; onde ele não age, nada fecha.

A barra de abas, o Ctrl+Tab e o Ctrl+W leem as abas de `Modules.tabs()`, na ordem da
barra (a que o operador arrasta). A ordem de registro dos módulos é alfabética por pasta,
e usada por engano fazia o Ctrl+Tab saltar e o Ctrl+W fechar a aba errada. Fechar a aba
ativa passa para a da direita; fechando a última, para a da esquerda.

Tecla que só age com mídia aberta passa por `_ifMedia` com `preventDefault: false`: é ele
que cancela quando age. Com o cancelamento automático do Hotkeys, PageUp não rolava lista
nenhuma e Ctrl+← não pulava palavra em campo nenhum, com ou sem música.

Atalho com `when` só age quando a condição vale; senão é pulado sem cancelar a tecla, e
ela segue para o próximo registrado com a mesma combinação — como acontece com o campo de
texto sem `allowInForm`.

### O teclado é do player ou da tela

Setas (também com Ctrl), PageUp/PageDown, Home/End e espaço passam o slide só quando o player tem o teclado
(`src/helpers/PlayerKeyboard.ts`), como no Delphi, onde só agiam com a janela da música
ou a do operador ativa. Antes, com uma música aberta, a seta passava o slide de qualquer
lugar, até com o cursor num campo; uma seta para rolar uma lista em outro módulo avançou
o slide no meio do culto.

- **O player tem o teclado** com a janela da mídia na tela (ela é modal), depois de um
  clique numa área `[data-lj-player]` (o rodapé, a barra da Biblioteca) e quando o
  operador põe algo no ar — `PlayerKeyboard.claim()` nos métodos
  de abertura do `useMedia` e no início da projeção de anúncios. Só conta a ativação
  recente do usuário na própria janela: o que entra no ar sozinho (fim da música,
  playlist, temporizador, controle remoto) não tira as teclas de onde ele está.
- **A tela retoma as teclas** com um clique fora do player, com a troca de aba
  (`lj:module-open`) e ao minimizar a janela da mídia (pelo botão ou pelo clique fora,
  que devolve o cursor à busca). O foco movido pelo próprio app não conta: ele
  acompanha o clique, e a ordem entre os dois não é garantida.
- **Campo de texto fica com as setas** da tecla real; só o controle remoto passa o slide
  com o cursor num campo do desktop.
- **Valem em qualquer foco:** o controle remoto (evento sintético, `isTrusted: false`),
  o ESC e a tecla Pause.
- **As janelas de projeção e de retorno** passam o slide pelas mesmas teclas
  (`useProjectionSlideKeys`), pedindo à principal.
- **A Bíblia** só anda no versículo pela seta com ela à vista e o teclado fora do player.
- **Exceção:** a página da web projetada (`takeSiteKey`) ainda recebe as teclas de
  qualquer tela, porque não há na janela principal um controle dela para clicar e
  devolver as teclas.

### Cartão da biblioteca: projetar ou enfileirar

O card da grade tem **duas** ações que uma vez eram a mesma coisa:

| Ação               | O que faz                                                                 |
| ------------------ | ------------------------------------------------------------------------- |
| **clicar no card** | Projeta o arquivo **avulso** — não entra na playlist                      |
| **ícone "+"**      | Enfileira sem projetar, com snackbar de confirmação (`added_to_playlist`) |

O clique projeta porque é o que o operador faz na maioria dos casos: mostrar o
anúncio agora. O `+` é o que monta a sequência para percorrer com as setas, e ele
precisa existir porque o clique deixou de enfileirar.

As duas ações sePARAM no `@click.stop` do ícone — sem ele o clique subia para o
card e o item era enfileirado **e** projetado.

Consequência assumida da projeção avulsa: com um item de biblioteca no telão sem
estar na playlist, **não há lista para as setas percorrerem** (a barra do player
é da playlist e também não aparece). No PDF as setas continuam virando página —
`_pdfPageStep` lê o `playback_id` do que está no palco, e a projeção avulsa o
declara. O corpo de projetar (`projetarItem`) é compartilhado entre a playlist e
o clique; o que muda é o estado de lista em volta.

### Quem responde às setas

`←`/`→` da mídia são registrados **uma única vez**, em `main-shell.js`, e chegam em
`Media.nextSlide()`/`prevSlide()`. Quem responde depende do que está no telão, e a
ordem é o contrato:

1. **Lista de módulo** — o dono registrado por `Media.registerNavigationDelegate()`.
2. **PDF no telão** — `_pdfPageStep` vira a página.
3. **Deck de música** — `_slides`.

A Biblioteca de Mídia registra o dono em `playIndex()` e devolve em `stop()`, no
`onBeforeUnmount` e nos dois caminhos em que a projeção não entra. Sem isso a seta
caía no deck de música — que não conhece a playlist — e a tecla era consumida sem
efeito: os botões da barra funcionavam (chamam o `next`/`prev` do próprio módulo) e
o teclado não.

Dois detalhes que sustentam isso:

- **A música sempre tem a palavra.** A Biblioteca projeta com
  `stopExistingAudio: true`, e `projectFile` zera `IS_PLAYING` nesse caminho — lista
  e música tocando nunca coexistem. A guarda é autocorreção: se algum módulo
  esquecer de devolver as setas, a música as retoma quando assume o palco.
- **Seta e botão obedecem à mesma regra** porque o dono é o próprio
  `next`/`prev` do módulo, e não uma cópia. No PDF da lista, a seta pagina antes
  de trocar de item — igual ao botão.

---

## 🔌 Helpers vs Composables

| Tipo                 | Descrição                                           |
| -------------------- | --------------------------------------------------- |
| **Helper puro**      | JS/TS sem APIs Vue. Seguro no Electron main process |
| **Acoplado a Pinia** | Acessa o store. Funciona apenas no renderer         |
| **Composable**       | Usa APIs Vue, chamado dentro de `setup()`           |

Helpers principais:

| Helper                    | Função                                                                           |
| ------------------------- | -------------------------------------------------------------------------------- |
| `Path.ts`                 | Constrói URLs (`db`, `file`, `local` — `louvorja://`)                            |
| `Broadcast.ts`            | BroadcastChannel("louvorja") — multi-listener                                    |
| `BroadcastTypes.ts`       | Constantes de broadcast (50+ tipos)                                              |
| `Projection.ts`           | Abertura unificada de janelas de projeção                                        |
| `ProjectionWindows.ts`    | Abre/fecha janelas por feature (monitor-aware)                                   |
| `IndexedDB.ts`            | CRUD unificado no IndexedDB                                                      |
| `Database.ts`             | JSONs do banco com cache em camadas (memória → IDB → rede) e stale-if-error      |
| `BundleInstaller.ts`      | Download/extract/inject de bundle ZIP do banco (14 tabelas de catálogo)          |
| `BibleBundleInstaller.ts` | Bundle ZIP só dos capítulos bíblicos; marcador local, sem requisição na checagem |
| `ImageConvert.ts`         | HEIC/HEIF → JPEG (`heic2any`) na importação                                      |
| `SljaConverter.js`        | Import/export `.slja` do editor legado Delphi (JSZip + INI)                      |
| `SljaPlayer.ts`           | `openSlja()` — apresenta um `.slja` na projeção do app, sem gravar nada          |
| `CustomSongPackage.ts`    | Música personalizada ↔ arquivos `.slja`, com o par cantado/playback (`-PB`)      |
| `SettingsStorage.ts`      | CRUD na tabela `settings` do IDB                                                 |
| `FilePicker.ts`           | `pickImage()` e `pickImageData()` — seletor de imagens                           |
| `UserData.ts`             | Preferências do usuário (Pinia + persistência)                                   |
| `Hotkeys.js`              | Atalhos de teclado in-window                                                     |
| `Snackbar.ts`             | Snackbar global; aceita `action?: () => void` opcional (executada no clique)     |
| `Platform.js`             | Adapter web/desktop                                                              |

Composables principais:

| Composable             | Função                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `useMedia`             | Player de áudio/vídeo/youtube — sincronização de slides, crossfade, broadcast                                    |
| `useBackgroundTasks`   | Singleton — gerencia tarefas de download em segundo plano (progresso, cancel, dismiss)                           |
| `useSyncManager`       | Downloads de coletâneas (FTP → HttpQueue), bíblia (HTTP sequencial), bundle do banco (ZIP) + scan de integridade |
| `useBroadcastListener` | Listener de BroadcastChannel com cleanup automático via `onUnmounted`                                            |
| `useBroadcastSender`   | Envio de mensagens via BroadcastChannel                                                                          |
| `useFileProjection`    | Barra de controle de projeção de arquivos (mini-player no footer)                                                |
| `useProjectionState`   | Estado reativo da projeção (slides atuais, transições)                                                           |
| `useSlideStyle`        | Estilos dinâmicos de slides (cores, fontes, fundo)                                                               |
| `usePlaylists`         | CRUD de playlists com persistência em UserData (módulo músicas)                                                  |
| `usePlaylistPlayback`  | Controle de reprodução sequencial de playlists (avanço automático, progresso)                                    |

---

## 📡 Comunicação Entre Janelas

Canal único `BroadcastChannel("louvorja")`. Duas finalidades:

| Categoria        | Descrição                                        | Escopo                      |
| ---------------- | ------------------------------------------------ | --------------------------- |
| **cross-window** | Sincronizam estado entre janelas (Projeção, OBS) | Multi-janela (mesmo origin) |
| **in-app**       | Hotkeys e eventos HTTP → módulos Vue             | Mesma janela                |

> ✅ **Electron**: `BroadcastChannel` funciona entre `BrowserWindow` (sandbox: false, mesma origem).

### Principais tipos cross-window

| Tipo                          | Emissor                                                | Receptor                                          |
| ----------------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| `music_presentation_snapshot` | useSlides                                              | Projection, Return, OBS, Operator, Remote, Libras |
| `slide_change`                | slide_editor                                           | Projection, ProjectionReturn, Obs, Operator       |
| `slides_data`                 | useMedia/useSlides                                     | Operator, RemoteControl                           |
| `bible_verse`                 | BiblePresentationAuthority na Shell                    | ProjectionBible, Return, OBS Bible, fundo         |
| `media_close`                 | useMedia.close()                                       | Projection, Obs, FileProjection                   |
| `file_projection`             | useMedia                                               | FileProjection, Return, fundo e retorno           |
| `background_projection`       | background_projection                                  | BackgroundProjection e Return                     |
| `wallpaper_update`            | RibbonWallpaper, Opções                                | BackgroundProjection, FileProjection              |
| `module_ribbon_action`        | RibbonBar                                              | Módulo alvo                                       |
| `userdata:patch`              | UserData.set()                                         | Todas as janelas                                  |
| `announcements_state`         | AnnouncementsPresentationAuthority                     | AnnouncementsProjection                           |
| `announcements_control`       | AnnouncementsProjection/operador                       | Authority na Shell                                |
| `bible_ribbon_action`         | RibbonBar                                              | Módulo bíblia                                     |
| `liturgy_ribbon_action`       | RibbonBar                                              | Módulo liturgia                                   |
| `module_projection_close`     | módulos de projeção                                    | Janela de projeção                                |
| `ribbon:select_page`          | Módulos                                                | RibbonBar                                         |
| `libras_toggle`               | ShellTools/Opções                                      | Projeções e OBS (epoch monotônico)                |
| `libras_translate`            | useLibras                                              | Projection, Obs                                   |
| `request_libras_state`        | LibrasOverlay                                          | main.js                                           |
| `overlay_config_changed`      | Shell (estado canônico); módulo (invalidação de slots) | OverlayRenderer                                   |
| `request_overlay_state`       | OverlayRenderer                                        | Shell (visibilidade) e leitura local dos slots    |
| `projection_clear`            | presentation_mode                                      | Views de projeção e retorno (cobre com o fundo)   |
| `return_override`             | presentation_mode, Esc                                 | Views de retorno (conteúdo só no retorno)         |

---

## 🔄 Auto-update do app (D8)

O auto-update é gerenciado por `electron/main/updater.js` e exposto ao renderer
via `Platform.updater`. O comportamento varia conforme a plataforma:

| Instalação          | Check                              | Download / Instalação                                                                                                                       |
| ------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Windows (NSIS)**  | electron-updater (provider GitHub) | Instalação por usuário em `%LOCALAPPDATA%\Programs`; `.exe` + blockmap (diferencial). Cópias legadas em `Program Files` pedem UAC explícito |
| **macOS (DMG/zip)** | electron-updater                   | electron-updater — `.zip` (substitui o `.app`)                                                                                              |
| **Linux AppImage**  | electron-updater                   | electron-updater — substitui o AppImage                                                                                                     |
| **Linux deb/rpm**   | electron-updater                   | electron-updater — via `dpkg`/`apt`/`rpm` (exige sudo)                                                                                      |

**Windows on ARM** usa um canal próprio. No Windows o electron-builder grava
sempre `latest.yml` (o sufixo de arquitetura só existe no Linux), então o job
ARM da release renomeia o metadata dele para `latest-arm64.yml`, e o updater
procura por esse nome quando `process.arch === "arm64"`. Sem isso, a máquina ARM
leria o `latest.yml` do x64 e trocaria a instalação nativa pela emulada.

**macOS** publica um único `.dmg`/`.zip` **universal** (Intel + Apple Silicon) —
o check e o download não dependem da arquitetura. O `.dmg` leva `_universal` no
nome a partir da 2.0.0-beta.19, e o link do site acompanha
(`src/helpers/DesktopDownload.ts`).

O **fallback para GitHub API** (`checkGithubAndSetState`) é usado apenas quando o
electron-updater está inativo (ex: dev, app não empacotado) ou falha. O flag
`_checkedViaGithub` garante que o download use o mesmo mecanismo do check —
evita o erro "Please check update first" quando o check caiu para a API.

O `_state` do updater também carrega métricas de download (`bytesPerSecond`,
`transferred`, `total`) usadas pelo diálogo de progresso.

**Erro cru não vira texto de tela.** Com a API fora, Opções → Procurar
atualizações mostrava `getaddrinfo ENOTFOUND api.github.com`: o `Error` do Node
entrava direto em `_state.error` e a tela o exibia. Hoje o main **classifica** e
devolve categoria, e o texto é do renderer:

| Estado  | Categoria (`errorKind`) | Texto na tela                 |
| ------- | ----------------------- | ----------------------------- |
| `error` | `network`               | `options.updates.app_offline` |
| `error` | `http`                  | `options.updates.app_error`   |
| `error` | `unknown`               | `options.updates.app_error`   |

O detalhe técnico fica em `errorDetail` e no console — diagnóstico, nunca
interface. A classificação reaproveita o padrão de rede de
`onlineVideo/runner.js`; o de `Http.ts` não alcança o main e nem cobre
`ENOTFOUND`. A tabela de texto é a função pura `src/helpers/UpdaterStatus.ts`
(fora do componente de ~900 linhas, cujo spec monta com `isDesktop: false` e
nunca exercitou este caminho).

A verificação também **reporta ao `netHealth`**: falha de rede conta como
`report(false)`; resposta HTTP conta como `report(true)`, porque o servidor
respondeu. Uma falha isolada não vira "offline" — o `netHealth` tem carência de
duas falhas. E `v-requires-network` no botão só bloqueia quando o app **já sabe**
que está sem rede, que é por isso que uma falha nova de DNS chegava à tela.

### Opções da tela de Atualizações

Persistidas em `user_data.options` e aplicadas em runtime via `Platform.updater.setOptions()`:

| Opção                               | Chave (`KEYS.OPTIONS`)   | Efeito                                                                                                                                 |
| ----------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Usar versões beta                   | `USE_BETA_UPDATES`       | `autoUpdater.allowPrerelease` (GitHub provider). Default `true` durante preview — **TODO: remover default ao publicar versão estável** |
| Verificar novas versões ao iniciar  | `CHECK_UPDATES_ON_START` | Check no boot (disparado pelo renderer em `Shell.vue`)                                                                                 |
| Baixar atualizações automaticamente | `AUTO_DOWNLOAD_UPDATES`  | Baixa em background quando encontra versão nova                                                                                        |
| Última verificação                  | `LAST_APP_CHECK`         | Timestamp do último check bem-sucedido (não grava em erro)                                                                             |

### Fluxo no boot

1. `Shell.vue` (renderer) dispara o check ao iniciar (`Platform.updater.check()`).
2. Em **dev** (app não empacotado) o check cai para a **GitHub API**
   (`checkGithubAndSetState`), que funciona em qualquer ambiente.
3. Se houver versão nova: abre o **`UpdateAvailableDialog`** (em vez da antiga
   snackbar) com o changelog da versão nova, checkbox "não mostrar novamente"
   (persistido em `SKIP_UPDATE_NOTIFICATION_VERSION`) e botão "Atualizar" que
   inicia o download em segundo plano — exibindo taxa, tamanho e tempo restante.
4. Se houver versão nova e **auto-download ligado**: baixa em background e acende o
   badge de atualização na `ShellTools`. O download automático novo espera o fim
   de uma apresentação ativa; um download já iniciado não é pausado e o pedido
   manual do operador continua permitido. Cancelamento explícito impede que a
   mesma versão seja retomada automaticamente.
5. Estado propagado ao renderer via IPC `updater:state` (`Platform.updater.onStateChange`).

No Windows, o instalador assistido fixa o modo por usuário (`perMachine: false`,
sem elevação no caminho normal) e grava o protocolo `louvorja://` em
`HKCU\Software\Classes`. Uma instalação antiga que tenha sido registrada por
usuário dentro de `Program Files` é reconhecida pelo script NSIS e atualizada
no mesmo diretório somente depois da confirmação do UAC; o updater não tenta
fazê-lo silenciosamente ao fechar o app (`installRequiresElevation`). Isso evita
o estado anterior, em que a atualização falhava sem aviso e deixava uma segunda
cópia concorrente. Se o Windows iniciar diretamente o instalador com um token
elevado — por compatibilidade `RUNASADMIN`, shell elevado, UAC desativado ou a
conta Administrator interna — o NSIS compara o SID desse token com o SID do
processo do Explorer. A instalação por usuário pode continuar quando ambos
pertencem à mesma conta; credenciais de outro administrador continuam
bloqueadas para não direcionar HKCU e `LocalAppData` ao perfil errado. A
instância interna do UAC permanece reservada à recuperação do legado em
`Program Files`.

A ordem do fluxo de boot é: **atualização → release notes → startup check**.
Cada etapa encadeia na próxima apenas quando concluída (ou dispensada), e há um
timeout de segurança para o check não travar o boot.

No Electron, a migração única de liturgia termina ainda atrás do splash antes
do renderer enviar `app:ready`. Assim o overlay global de migração não aparece
por um único frame entre o splash e a Shell — especialmente em instalações
Windows que ainda carregam o formato legado.

### Diálogos e dispensa

| Item                               | Comportamento                                                                                                                                                                |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UpdateAvailableDialog`            | Mostra release notes da **versão nova** (via `getReleaseNotes(version)`); download em background com progresso; erro → botão "Baixar manualmente" (abre a release no GitHub) |
| `ReleaseNotesDialog`               | Changelog da **versão instalada** (novidades do app atual)                                                                                                                   |
| `SKIP_UPDATE_NOTIFICATION_VERSION` | "Não mostrar novamente" do diálogo de atualização                                                                                                                            |
| `SKIP_RELEASE_NOTES_VERSION`       | "Não mostrar novamente" das release notes                                                                                                                                    |

### Badge da ShellTools

`ShellTools.vue` mostra dois indicadores no header:

1. **Badge de atualização** — ícone amarelo pulsante de download quando
   `appdata app_update_available` é verdadeiro. O clique abre a tela de Atualizações via
   evento `louvorja:open-updates` (escutado por `AppMenu.vue`).

2. **Badge de processos em segundo plano** — ícone de download em progresso com
   `v-badge` (contagem de tarefas ativas) quando `useBackgroundTasks.hasActiveTasks`
   é true. O clique abre um `v-menu` com a lista de tarefas, barras de progresso,
   detalhe (arquivo atual) e botões de cancelamento/dismiss.

### IPC handlers principais

| Canal                     | Função                                                                       |
| ------------------------- | ---------------------------------------------------------------------------- |
| `updater:check`           | Check (electron-updater com fallback GitHub API)                             |
| `updater:download`        | Download (electron-updater ou manual conforme `_checkedViaGithub`)           |
| `updater:downloadPackage` | Download manual do asset com progresso (fallback)                            |
| `updater:openPackage`     | Abre o pacote baixado e fecha o app após lançá-lo                            |
| `updater:openReleasePage` | Abre a release no browser (fallback)                                         |
| `updater:getReleaseNotes` | Release notes de uma versão (`version` opcional — default: versão instalada) |
| `updater:getInstallType`  | Retorna `"appimage"` \| `"deb"` \| `"rpm"`                                   |
| `updater:setOptions`      | Aplica `{ useBeta, autoCheck, autoDownload }` em runtime                     |
| `updater:install`         | Fecha o app e instala a atualização baixada                                  |
| `updater:status`          | Snapshot do estado atual                                                     |

---

## 📦 Processos em Segundo Plano

O sistema de background tasks gerencia downloads que continuam mesmo após o
fechamento do diálogo de origem. É composto por:

- **`useBackgroundTasks.ts`** — singleton com `reactive Map<BackgroundTask>`. Estado reativo
  (`tasks`, `hasActiveTasks`, `activeCount`) consumido pelo `ShellTools.vue`.
  Mantém listeners IPC próprios para downloads de coletâneas que persistem
  independentemente do lifecycle dos componentes.
- **`ShellTools.vue`** — botão de download com contagem
  e `v-menu` com lista de tarefas, barras de progresso e botões de cancelamento/dismiss.
- **`useSyncManager.ts`** — registra tarefas (`sync-collections`, `sync-bible`, `db-bundle`) no singleton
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

## 🗂 Visibilidade de módulos e álbuns

### Visibilidade de módulos no menu (`modules.<id>.show_in_main_menu`)

Cada módulo pode ser mostrado/ocultado dinamicamente no menu (Ribbon) sem
desinstalar. A chave persistida é `modules.<id>.show_in_main_menu`
(helper `moduleShowInMainMenu(id)` em `UserDataKeys.ts`), distinta do
`manifest.active` (instalação no boot).

- **Fallback**: o valor do manifest — `defaultShowInMainMenu ?? showInMainMenu`
  (campo `defaultShowInMainMenu` permite começar oculto mesmo instalado).
- **Leitura**: `isModuleVisible(id)` em `config/modules/index.ts` (reativo via
  Pinia — alterna em runtime).
- **Ribbon**: `RibbonBar.vue` filtra botões por `isModuleVisible` no computed
  `activeGroups`.
- **Persistência no boot**: `ModuleManager` faz `setIfNull` da chave para todos
  os módulos.

Exemplo — `hymnal_1996` começa oculto (`defaultShowInMainMenu: false`); o toggle
"Hinário 1996" na página de opções de álbuns controla a exibição na Ribbon.

### Álbuns desativados (`options.disabled_albums`)

A página **Álbuns** (`AppMenuAlbums.vue`, aberta via item "Álbuns" do AppMenu)
permite desativar álbuns por checkbox. Álbuns desativados são persistidos em
`KEYS.OPTIONS.DISABLED_ALBUMS` e:

- **Ocultados** das listas de músicas (`musics`, `music_search`, `MusicSpotlight`,
  `collections`) e da galeria — regra: a música é oculta se **não** pertencer a
  nenhum álbum ativo.
- **Não baixados** na sincronização (`useSyncManager.collectFiles` filtra
  `DISABLED_ALBUMS`).
- O `DataTable` recebe `disabled_albums` como prop e aplica o filtro.

A página de álbuns também tem:

- **Campo de pesquisa** para filtrar álbuns por nome.
- **Expansion panels** por categoria (painel "Hinário" é o primeiro, com o
  checkbox do Hinário 1996).
- **Auto-expandir** os panels com resultados ao pesquisar.

O **Hinário 1996** (álbum `id 629`) é sincronizado bidirecionalmente com o toggle
"Hinário 1996": desativar o módulo adiciona `629` a `DISABLED_ALBUMS` (e vice-versa),
fazendo as músicas dele sumirem de todas as listas e da sincronização.

---

## 🎵 Sistema de Playlists

O módulo Músicas possui um sistema completo de playlists implementado via composables.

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

Playlists são salvas em `UserData` via chaves:

- `KEYS.MODULES.MUSICS.PLAYLISTS` — array de `Playlist[]`
- `KEYS.MODULES.MUSICS.SELECTED_PLAYLIST` — ID da playlist selecionada

### Fluxo de Dados

```
PlaylistPanel → usePlaylists.createPlaylist() → UserData persist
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

## 🎞 Vídeo local com trecho danificado

O Chromium encerra o `<video>` inteiro no primeiro pacote que o decodificador
recusa. Os arquivos distribuídos às igrejas chegam com trechos estragados (o dano
é do arquivo, igual em todas as máquinas), e o elemento de som da janela principal
— que também decodificava a imagem — morria junto.

**Uma lógica só, no desktop e no navegador.** Quem decide é o renderer, com o mesmo
código nas duas plataformas: `electron/shared/mp4Video.mjs` (leitor do `moov`,
montador do anexo e regras do veredito — carregado pelo main com `require` e pelo
navegador por `@root/`) + `src/helpers/Mp4Source.ts` (lê o MP4 pela própria URL, com
`Range`) + `src/helpers/Video*.ts`. Quem entrega só guarda e aplica:

| | Desktop | Navegador |
| --- | --- | --- |
| URL da mídia | `louvorja://local/...` | `/__opfs/<pasta>/<id>/<arquivo>` |
| Entrega | `protocol.js` + `videoResilience.view` | service worker `public/opfs-sw.js` |
| Veredito e anexo | `<perfil>/temp/video-repair/` (IPC) | OPFS, na pasta do arquivo (`.lj-video.json`/`.bin`) |

O contrato da entrega é o mesmo: `?lj_free=<posições>` vira `free` o tipo dessas
caixas — só onde os bytes forem `trak`/`moov` — e `?lj_fix=<revisão>` serve o arquivo
seguido do anexo até o fim daquela revisão, com os `moov` anteriores virados `free`.
`src/helpers/VideoRepairStore.ts` escolhe onde guardar pela URL. Arquivo do navegador
sem OPFS (`blob:`, sem service worker) fica sem as duas peças.

- **Som que não decodifica imagem.** O `openAudio` de um vídeo local toca a visão
  só de áudio (`?lj_free=` com as posições dos `trak` de vídeo): 4 bytes trocados,
  sem mudar tamanho nem posição, e o player vê um MP4 só de áudio. Só existe quando
  a trilha de áudio é uma que o Chromium toca. O reparo de áudio (`audioRepair`,
  só desktop) continua valendo no mesmo corpo.
- **Imagem que espera no próximo quadro-chave.** Quando um `<video>` de imagem
  (prévia da Mídia, projeção, retorno, operador) morre com erro de decodificação,
  `recoverVideo` o recarrega e `holdVideoAtResume` o mantém parado no primeiro
  quadro-chave depois do erro até o relógio do som chegar lá; daí a sincronia
  normal (`applyVideoState`) assume. O índice (`stss`, `stts`, `ctts`, lista de
  edição — os mesmos tempos do `pts_time` do ffprobe) vem da própria URL. Sem
  índice, saltos crescentes; no máximo `MAX_RECOVERIES` por fonte a cada dois
  minutos. O último salto só conta quando o erro novo vem logo depois dele: voltar a
  um trecho já passado retoma logo depois daquele trecho. Telemetria:
  `*_video_recovered`.

O trecho em que a imagem fica parada é o que o arquivo tem estragado (1–2,4 s por
trecho no arquivo medido). Para não haver nem isso, os trechos são regravados —
só com o WebCodecs, sem ffmpeg:

- **Varredura** (`src/helpers/VideoDamageScan.ts`): o WebCodecs decodifica GOP por
  GOP — cada um esvaziado antes do próximo — com o mesmo decodificador do
  `<video>`, e aponta os GOPs que ele recusa (~50× o tempo real).
- **Regravação** (`src/helpers/VideoDamageRepair.ts`): o decodificador por software
  do Chromium (libavcodec) oculta o dano de conteúdo que o de hardware recusa; o que
  nem ele aceita é pulado — os quadros entregues antes do erro são o piso exato do
  pacote culpado. Quadro-chave estragado: a decodificação começa no GOP anterior e o
  pula, e os quadros seguintes se apoiam na última imagem boa (como o mpv); o do
  primeiro GOP não tem de onde partir e fica com a rede de segurança. Os quadros
  vão, em ordem de exibição, para o `VideoEncoder` (hardware; OpenH264 sem ele), sem
  B-frames, com o mesmo número de quadros. Medido no arquivo do PR #102 (M5): 0,4–0,9
  s por trecho; o arquivo inteiro fica pronto em 4,5–6 s, contra 6–7 s com o ffmpeg
  de antes, com a mesma CPU e sem baixar nada.
- **Anexo**: o arquivo do usuário não muda. Cada revisão (`buildRevision`) vai no
  FIM do anexo: o `<video>` que ainda toca uma revisão antiga lê os mesmos bytes de
  sempre. O quadro-chave depois de cada trecho recebe de volta o SPS/PPS original.
- **Quando** (`src/helpers/VideoRepairQueue.ts`), uma implementação para os dois
  modos:
  - antes do culto: a liturgia é vigiada (todos os dias; no navegador, o arquivo
    guardado é achado pelo registro) e cada vídeo MP4/MOV local entra numa fila de
    um por vez, que espera enquanto houver mídia tocando;
  - ao vivo: o `projectFile` de um vídeo ainda não conferido inteiro começa a
    varredura na hora, a partir de onde o som está (sem esperar a mídia; um vídeo da
    fila é promovido). Cada trecho regravado vira uma revisão, avisada pela mensagem
    `FILE_PROJECTION_SOURCE`: projeção, retorno e operador trocam a fonte no mesmo
    elemento (a identidade da cena ignora `lj_fix`, sem transição) e a sincronia os
    devolve ao tempo do som — 50–67 ms medidos por troca (um a dois quadros).
  O veredito (`limpo` ou `reparado` + revisões + `complete`, por tamanho + carimbo de
  modificação) evita varrer de novo; reparo ao vivo interrompido (`complete: false`)
  continua o anexo. `repairedUrlFor` dá a revisão final a quem abre depois.

Telemetria: `video_damage_scan`, `video_repair` (`live`, `encoder`,
`skipped_packets`, `from_previous_gop`). Testes opt-in com a medida da imagem parada
(`e2e/helpers/damagedVideoPlayback.mjs`): `e2e/damaged-video.electron.spec.js` (rede de
segurança, saltos, ao vivo, preparado antes) e `e2e/damaged-video.web.spec.js` (Chrome
real, arquivo no OPFS: rede de segurança e ao vivo).

---

## 🎬 Vídeos Online

Duas fontes de vídeos YouTube projetáveis, mescladas na liturgia:

### Módulo `online_videos` (catálogo da API)

- Fonte: `GET <API>/json_db/{locale}_collections_online`
  → `{ channels[], playlists[], videos[] }`; cada vídeo:
  `{ video_id, playlist_id, title, sequence, default_image }`.
- **Cache**: resposta inteira gravada no IDB sob a chave
  `${locale}_collections_online` na tabela `cache` — compartilhada com a liturgia.
- **Navegação hierárquica**: canais → playlists do canal → vídeos da playlist.
- **Busca com escopo pelo nível**: nível 1 = todos os vídeos; nível 2 =
  playlists do canal aberto; nível 3 = playlist aberta. Filtro por título.
- **Deduplicação por `video_id`** — a API retorna uma entrada por
  `(playlist, vídeo)`; o mesmo vídeo pode repetir entre playlists, então os
  resultados agregados são deduplicados mantendo a primeira ocorrência.
- **Thumbnails** com cadeia de fallback: `maxresdefault` → `hqdefault` →
  `default_image` da API (`onerror` avança o passo).
- Botão _play all_ no canal/playlist projeta o primeiro vídeo da sequência.

### Módulo `custom_online_videos` (Meus Vídeos)

- CRUD do usuário em `custom_online_videos.videos`; thumbnails baixadas
  (maxres/hq) e cacheadas em `custom_online_videos.thumbnails`.
- **Adicionar**: sem campo nome — o título é buscado via oEmbed do YouTube
  (`youtube.com/oembed`, timeout 5s); fallback = ID do vídeo.
- **Editar**: campo nome disponível para alteração manual.
- Registros são salvos como cópia plana (`{ ...v }`) — Proxy reativo do Vue não
  é clonável pelo IndexedDB (`DataCloneError`).
- Ribbon: Adicionar, alternar Lista/Miniatura, URL direta, Parar projeção.

### Integração na Liturgia (item "Vídeo On-line")

- `LiturgyVideoSearch.vue` — dialog de busca no padrão do `LiturgyMusicSearch`:
  filtro sem acentos, navegação ↑↓/Enter, colunas Origem | Vídeo.
- Mescla **Meus Vídeos + catálogo da API** (precedência dos customs; dedupe por
  URL), ordenado alfabeticamente. Os 3 defaults hardcoded sobrevivem apenas como
  fallback offline total (sem cache e sem rede).
- Ícone da origem: imagem do canal (`default_image` do canal, resolvido via
  vídeo → playlist → canal) para a API; ícone do módulo
  (`ICONS.MODULES.CUSTOM_ONLINE_VIDEOS`) para Meus Vídeos.
- Execução: `$media.openYouTube` (ver "Reprodução" abaixo).

### Reprodução: uma cópia baixada pelo app, tocada já (desktop)

O player embutido do YouTube tem três defeitos para uso em culto: **anúncios** no telão,
**um player independente em cada janela** (projeção e retorno tocavam duas cópias fora de
sincronia, e o operador não mostrava nada) e **dependência de internet durante a
projeção**. No desktop o vídeo agora é **baixado uma vez pelo app e projetado como um arquivo
local** — e começa a tocar em segundos, sem esperar o download acabar:

```
Media.openYouTube(embedUrl, título)          ← único ponto de entrada (5 chamadores)
  ├─ arquivo já baixado? ── sim ──→ toca dele (mesmo com o download automático desligado)
  └─ OnlineVideo.downloadEnabled()? ── não ──→ openEmbeddedYouTube (caminho antigo, com anúncios)
       │ sim
       ▼
  onlineVideo:stream(id)                     ← IPC; main: manager.js
       │   já baixando (pré-download da lista)? → entra nesse download, sem esperar e sem baixar
       │   de novo; senão o yt-dlp só descobre os links das trilhas (~6 s) e o main baixa UMA vez
       ▼
  { video: louvorja://onlinestream/<id>/video, audio: …/audio }   ← arquivos que vão crescendo
       │      (se não der: player do YouTube, com aviso, e o download segue ao fundo)
       ▼   mesmo caminho de um vídeo local da liturgia
  FILE_PROJECTION { type: "video" }  +  Media.openAudio({ mediaType: "video" })
       ├─ /projection/file        <video> mudo, sincronizado por VIDEO_STATE
       ├─ /projection/file/return <video> mudo, sincronizado por VIDEO_STATE
       ├─ /operator               prévia do vídeo (abre se "Abrir operador" estiver ligado)
       └─ janela principal        único que toca o áudio; controla play/pausa/busca/volume

  Quando as trilhas terminam: ffmpeg junta sem recodificar → <dados>/Videos/<id>.mp4
  (a próxima vez toca do arquivo: `louvorja://onlinevideo/<id>.mp4`, os dois endereços iguais)
```

**Toda transferência é a mesma coisa**: tocar (`stream`), o botão de baixar e o **link novo na
lista** (o download já começa ao salvar, e o vídeo fica guardado) usam o mesmo downloader
(`progressive.js`). Quem manda tocar no meio de um pré-download entra nele: sai da fila, lê das
mesmas trilhas e não abre uma segunda conexão. Só um vídeo sem trilhas servidas por HTTP
(formatos em fragmentos) cai no yt-dlp, e então o play acompanha o download (`busy`).

- **Sem anúncio por construção**: o yt-dlp baixa o arquivo, não passa pelo player.
- **Qualidade**: H.264 + AAC em MP4 até a altura escolhida (480/720/**1080**, em Opções →
  Vídeos On-line). O ffmpeg só junta as trilhas (`-c copy`), nunca recodifica. H.264 é o que
  o Chromium decodifica em hardware nos PCs modestos; VP9/AV1 só entram se o vídeo não tiver
  H.264. O `moov` já vem no início do arquivo, então o streaming com `Range` começa na hora.
- **Streaming do disco**: `_loadAudioSrc` não passa pelo XHR/blob para `louvorja://onlinevideo/`
  (traria o arquivo inteiro para a memória, e é o caminho que o modo offline usaria).
- **Duas raias, uma transferência por vez em cada**, deduplicado por vídeo: o que o operador
  manda projetar agora (`foreground`) nunca espera atrás de um pré-download (`background`).
  Tocar um vídeo que só esperava na fila de pré-download o tira da fila (`runNow`, sem ocupar
  raia: nada segura o play, nem o fim de outro download); pedir outro vídeo cancela o que a
  projeção esperava — menos o download que o operador pediu de propósito (botão, link novo),
  que só deixa de ser esperado; cancelar mata a árvore de processos (yt-dlp → python → ffmpeg). O reparo
  das ferramentas (apagar e reinstalar) só acontece com um único download em curso. A barra é
  única e monótona: na primeira vez as ferramentas ocupam os primeiros 25%.
- **Cancelar e pedir de novo** funciona na hora: um job já abortado, mas ainda saindo, não é
  reaproveitado por quem pede em seguida (`manager.ensure` espera o antigo largar a pasta de
  parciais e recomeça), e no renderer `_dropPendingDownload` também descarta o preparo
  cancelado. O yt-dlp retoma o `.part`, então cancelar não joga fora o que já chegou.
- **Ferramentas (yt-dlp + ffmpeg)** são instaladas uma vez, por todos: pedidos simultâneos
  compartilham a instalação e todos recebem o andamento (quem chega no meio parte do estado
  atual). Cancelar só faz quem cancelou parar de esperar — a instalação segue, porque o
  operador que trocou de vídeo no primeiro uso a aproveita em vez de recomeçar do zero. O
  main as instala sozinho 3 min depois do boot (`maintainTools` em `index.js`: opção "Baixar"
  ligada, sem projeção aberta nem download em curso), e abrir "Vídeos On-line" ou "Meus
  Vídeos Online" dispara a mesma instalação (`onlineVideo:prepare`).
- **yt-dlp em pasta, não em arquivo único**: o arquivo único (PyInstaller onefile) se
  descompacta numa pasta temporária a cada execução — 3,5 s medidos no macOS só para o
  `--version`, contra 0,35 s da versão em pasta; a resolução de um vídeo caiu de 6,6 s para
  2,95 s. O zip é extraído em fluxo (`unzip.js`, ~0,5 s) para `bin/ytdlp/<sha256[0:16]>/`, e o
  `tools.json` aponta a pasta atual: trocar de versão não mexe na que está rodando (no Windows o
  `.exe` em uso nem seria sobrescrito), e as antigas saem na abertura seguinte (`cleanup`).
- **Progresso** aparece em "Processos em segundo plano" (`useBackgroundTasks`, com botão de
  cancelar). Vídeo já em cache não pisca tarefa nenhuma.
- **Vídeos baixados** em `<dados>/Videos/` (por padrão, `Documents/LouvorJA Violin/Videos`).
  Downloads de versões anteriores em `userData/online_videos/` são movidos na inicialização,
  preservando marcas de manter e parciais, sem sobrescrever o destino. A pasta acompanha a
  mudança da raiz de dados. O cache automático mantém a cota de 6 GB,
  despeja o menos usado; "Apagar vídeos baixados" em Opções. Parciais com mais de 1 dia são
  varridos na abertura do app.
- **Vídeos mantidos** (`<id>.keep` ao lado do arquivo): o que o operador baixou de propósito,
  em "Meus Vídeos Online", e o que projetou a partir da própria lista. O despejo por espaço
  nunca os leva e eles não contam na cota (que é do cache automático). Sair só pelo botão de
  remover, por "Remover downloads" ou ao excluir o vídeo da lista — sem outro item da lista
  que use o mesmo vídeo, para não deixar arquivo órfão de centenas de MB que a tela não
  alcança.
- **Baixar de antemão** (`useOnlineVideoDownloads`): estado único por janela (arquivos no
  disco + downloads em curso), compartilhado pelo módulo, pelo `useMedia` (o download que a
  projeção inicia também aparece no cartão, com barra e "✕") e pela lista de processos. Só no
  desktop; no navegador os controles não aparecem. **Link novo na lista** (`startForNewLink`)
  já começa o download e guarda o vídeo, salvo com o download desligado nas opções.
- **A cópia única** (`onlineVideo:stream`, `progressive.js`): o yt-dlp pede só os **links** das
  duas trilhas (`-J`, sem baixar) e o main as baixa **uma vez**, em pedaços de 2 MB, para
  arquivos do tamanho final em `Videos/.stream/<id>/` que vão sendo preenchidos. Os links dos
  clientes de TV só valem alguns segundos depois de emitidos (`available_at` no JSON, ~4 s):
  pedir antes dá 403, então `resolveStreams` só os devolve nessa hora.
  Projeção, retorno, operador e o player do app leem desses arquivos por `Range`, em
  `louvorja://onlinestream/<id>/video|audio` — o handler espera o trecho que ainda não chegou
  e, num salto, o baixador pula para lá. Começa em ~7 s. Ao terminar, o ffmpeg junta as trilhas
  sem recodificar (`muxCopy`) e o MP4 entra no cache. O renderer só precisa chamar `ensure`
  em segundo plano, que se junta ao mesmo job (barra, cancelar e "manter" iguais).
  - **Por que não dar o link do YouTube direto ao `<video>`** (foi o primeiro protótipo): cada
    janela abriria a própria conexão (3 a 4 cópias) e o YouTube limita cada conexão aberta a
    ~2× o tempo real (0,6 MB/s para um vídeo de 0,3 MB/s; medido também com 3 em paralelo,
    cada uma com o seu limite). Pedaços de 4–10 MB chegam a ~10 MB/s (~40× o tempo real), e
    as imagens travavam com `readyState 1`. Uma cópia só, lida do disco, resolve.
  - **A cópia em trilhas** só fica depois de o MP4 estar pronto se alguém tocou dela (as janelas
    seguem lendo); a de um pré-download que ninguém tocou some na hora (`session.everRead`).
    As de um vídeo anterior saem quando outro começa, ou 30 min depois de o último leitor sair
    (o `<video>` pausado pode voltar a pedir dados); ao abrir o app, `.stream` é apagada.
  - **Contam como transferência** para a troca das ferramentas, que espera o fim.
  - **Player do app**: o elemento de som toca a trilha de áudio, então a prévia de imagem do
    módulo Mídia lê a trilha de vídeo (`MEDIA.CONFIG.VIDEO_SRC`), muda e sincronizada.
  - **Cancelar o download do vídeo que está tocando** (✕ no cartão) o leva junto: as trilhas de
    onde ele toca somem, então o módulo para a projeção.
  - **Falhas**: yt-dlp que não responde, ferramentas ainda sem instalar (1º uso), som que não fica
    pronto em 20 s ou erro no elemento → player do YouTube (com aviso, exceto no 1º uso) e o
    download ao fundo; vídeo só com formatos em fragmentos (`busy`) → acompanha o download do
    yt-dlp com barra; vídeo privado/removido → só avisa. Fechar a mídia com o download em curso
    não o cancela.
- **Falhas** (`OnlineVideo.actionForFailure`): vídeo privado, removido, com restrição de idade
  ou de país → só avisa o operador e **nada vai para o telão**; cancelamento → silencioso;
  qualquer outra (sem GitHub, ferramenta quebrada, `bot`, disco cheio, transmissão ao vivo) →
  aviso e cai no player do YouTube (`openEmbeddedYouTube`).
- **yt-dlp desatualizado** (o YouTube muda o player a cada poucas semanas): o canal é o
  nightly, que o próprio yt-dlp recomenda e onde as correções saem primeiro (o estável ficou
  dois meses parado em 2026). Falha que uma versão nova resolve (`unknown`, `forbidden`,
  `format`, `bot`) renova e repete uma vez, no máximo uma renovação por hora; sem release
  nova, a renovação custa só o `SHA2-256SUMS` (~1,5 KB). Além disso, `checkForUpdate` olha uma
  vez por dia, para quem usou vídeo on-line no último mês, e troca a versão que já tem uma
  semana; o arquivo único de versões anteriores do app migra para a pasta na primeira checagem.
- **Web/PWA** não baixa: continua só com o player do YouTube.

Arquivos: `electron/main/onlineVideo/{ids,store,runner,rangeSet,progressive,tools,unzip,manager,index}.js`,
`src/helpers/OnlineVideo.ts`, `src/composables/useMedia.ts` (`openYouTube`),
`src/composables/useOnlineVideoDownloads.ts` e os componentes
`src/components/OnlineVideoDownload{,Badge,sBar}.vue`.
Testes: `electron/main/__tests__/onlineVideo*.spec.js` (unidade; `LJ_NET_TESTS=1` liga o
ponta a ponta com a internet real) e `e2e/online-video.electron.spec.js`
(`LJ_RUN_ELECTRON_ONLINE_VIDEO=1`, Electron de verdade).

---

## 🌐 Projeção de URL (item Site da liturgia)

O item de liturgia do tipo Site deixa de abrir o navegador do sistema e ocupa
uma janela de projeção como as outras — monitor preferido, tela cheia e as
preferências de "projeção de arquivo".

### Como é carregada

- A `route` da janela **é a URL** (`PROJECTION_TYPE.SITE`), não uma rota da
  SPA: `electron/main/windowRoute.js` a reconhece (`isExternalRoute`) e o
  `windowFactory` carrega direto. Encaminhar a URL para o router daria a tela
  de 404, e no dev viraria `localhost:5002https://…`.
- A janela **não recebe o preload** e sai da sessão do app
  (`webPreferencesFor` → `sandbox: true`, `partition: "persist:lj-site"`).
  Dois motivos, os dois reais: `louvorjaApi` não tem gate de origem
  (`preload.cjs`), então um site arbitrário abriria com `userStore`, `windows`
  e `httpServer`; e o CSP que `main.cjs` injeta via `webRequest` na
  `defaultSession` caía nas respostas do site e bloqueava o script e o
  stylesheet dele (a partição tira a janela de alcance daquele interceptor).
- A navegação é limitada: popup novo é negado e só http(s) avança
  (`will-navigate`).
- Os dois caminhos de execução (módulo da liturgia e controle remoto) passam
  por `ProjectionWindows.openSiteWindow`, e a opção "Link no navegador"
  (`YOUTUBE_ACTION`) continua abrindo no navegador nos dois.

### Tela de retorno

Opção em **Opções → Projeção de Sites** (`KEYS.OPTIONS.SITE_PROJECTION.SHOW_RETURN`,
padrão desligado). Com ela ligada, `openSiteWindow` abre a **mesma URL** uma
segunda vez no monitor de retorno (`PROJECTION_TYPE.SITE_RETURN`) — o espelho que
o arquivo já faz com o arquivo, para o operador enxergar o que está no telão sem
desviar a vista do palco.

- Monitor: o do papel do próprio site, senão o da tela de retorno de música,
  mesma cadeia das outras telas de retorno. Sem nenhum dos dois, a projeção
  segue sem retorno em vez de não abrir.
- Tela cheia e "sempre no topo" continuam saindo das preferências de projeção
  de arquivo, como antes desta seção existir.
- Fecha junto: `_closeSite` encerra as duas, e quem assume o palco (mídia)
  fecha as duas — deixar uma órfã manteria a URL na tela depois de
  "Encerrar projeção".
- **Cada projeção decide o PRÓPRIO retorno.** `options.open_return` (Opções →
  Slides de Músicas) só manda na de música; arquivo usa
  `file_projection.show_return`, vídeo usa `online_video_projection.show_return`
  e este site usa `site_projection.show_return`. Quem está abrindo com a
  própria opção **desligada** e encontra um retorno já na tela o **fecha** —
  reutilizá-lo deixaria "PRÓX 1/0" (ou a URL antiga) no telão de uma projeção
  que não está no ar. Ele volta na próxima abertura da projeção dona dele,
  que é quem liga a própria opção.

**As teclas vão para as duas.** São duas instâncias independentes da mesma URL
(`KEYS_BY_FEATURE` em `windowKeys.mjs` traz `site` e `site_return` com as
mesmas teclas), então sem receber o evento o espelho ficaria parado no slide
inicial enquanto a de projeção passa. `forwardSiteKey` manda para as duas sem
esperar o espelho — o resultado dele nunca manda a bandeira de baixo, porque só
a de projeção existe quando a opção está desligada.

**Nasce mudo**: `webContents.setAudioMuted(true)` na criação da janela. As duas
mostram a MESMA URL, e o som tem que sair do telão, onde a congregação está.

**Por que não espelhar os pixels.** Não existe `webContents.mirror()` no
Electron: o espelho exigiria capturar quadros, codificar e transmitir
(`capturePage`/`beginFrameSubscription` → JPEG → IPC → canvas), com rota e view
novos, laço com throttle, degradação quando a janela não pinta, ~8-20% de CPU a
15 fps e ~100-250 ms de latência no monitor que o operador olha justamente
para conferir o slide. As teclas custam um IPC por tecla e não atrasam nada.

**Limites que ficam do espelho por teclas** — as duas são instâncias
independentes (compartilham a partição, então cookies e consentimento são os
mesmos):

- um site com autoplay/timer pode divergir com o tempo — a partir daí a única
  solução é o espelho por captura, cujo custo fixo é o pipeline, não o gatilho;
- sites responsivos renderizam diferente nos dois tamanhos (uma captura seria
  pixel a pixel);
- **interagir na janela de retorno quebra a simetria**: ela não tem preload e
  não escuta nada, então o que o operador digita/clica lá não chega à de
  projeção. O fluxo é operar pela janela principal.

### Fade do telão (`modules.background_projection.fade_duration`)

Um relógio só para tudo que entra e sai na frente da congregação: **música**,
**bíblia**, **arquivo/vídeo**, **avisos (Utilitários)** e **site**.

Com a **Projeção de Fundo** aberta, `isBackgroundOpen()` faz a música, a bíblia,
o arquivo e os avisos renderizarem **dentro** dela
(`src/views/BackgroundProjection.vue` e o espelho
`BackgroundProjectionReturn.vue`), em vez de abrir janelas próprias. Três
detalhes sustentam o fade dessas camadas:

- **Cada camada é uma `Transition` própria**, com `:duration="fadeDurationMs"` e
  `--fade-ms` no elemento. A duração vai explícita porque é ela — e não o CSS
  lido de volta pelo navegador — que diz ao Vue quando a camada pode ser
  removida; as duas concordam, então a animação nunca é cortada.
- **O arquivo e o fundo se cruzam**: o arquivo entra enquanto o conjunto do
  fundo (`.bg-stack`: fundo, fallback e camada de slides) sai, em vez de o
  fundo sumir primeiro e deixar o vídeo aparecer sobre uma tela vazia. Por isso
  `.file-projection` tem `z-index` acima das camadas do fundo.
- **A tela tem UMA raiz** (`div.projection-root`). Um `<Transition>` que é filho
  direto de um template com **vários irmãos** não recebe os ganchos de saída —
  a camada é removida sem animar. Foi o que escondeu o bug nos testes; sem a raiz
  única, a entrada funciona e a saída não.

- **Utilitários (timer, contador, relógio, cronômetro, quadro, painel) entram
  como mais uma camada** (`.layer-utilitario`, `z-index: 4`). Eles entravam por
  `/projection/module`, uma **janela fullscreen própria**: aparecia por cima do
  telão como um retângulo preto, sem fade nenhum — o mesmo defeito que a
  transparência da janela resolveria, mas que aqui tem solução melhor. O
  conteúdo saiu para `src/components/ModuleProjectionLayer.vue`, montado tanto
  pela janela quanto pela janela de fundo (o `moduleId` vem por prop; a janela
  lia da query string).
  Três peças — e elas moram em `src/composables/useScreenProjection.ts`, não no
  botão: não abre janela quando o fundo está no ar, o botão passa a refletir a
  **camada** em vez da existência da janela, e fechar **desliga a camada** em vez
  de tentar fechar uma janela que não existe.

  **O botão "Projetar" tem DOIS componentes, e o óbvio não é o que os módulos
  usam.** `Screen.vue` (em `PlayerActions.vue`) serve o player; o "Projetar" dos
  módulos vem do manifest (`type: "screen"`) e é renderizado pela ribbon em
  `src/layout/shell/RibbonScreenButton.vue`. A regra precisa nos dois — e a
  armadilha é maior do que parece: com a regra só no `Screen.vue`, os testes
  passavam, a documentação batia, e o timer continuava abrindo janela fullscreen
  por cima do telão. Por isso a regra é um composable, e `RibbonScreenButton`
  tem spec própria (`src/layout/shell/__tests__/RibbonScreenButton.spec.ts`).

  **Quem liga a camada é o clique em "Projetar", nunca o valor emitido.**
  `MODULE_PROJECTION_VALUE` é FLUXO, não estado: contador, relógio e timer
  emitem `active: true` desde que o módulo abre (o `watch` é `immediate`), muito
  antes de alguém pedir para projetar. Com janela própria isso não importava —
  não havia onde aparecer; na janela de fundo faria o telão pintar sozinho.
  Como não há mais janela, o estado de projeção ganhou sinal próprio:
  `MODULE_PROJECTION_OPEN` (o clique liga) e `MODULE_PROJECTION_CLOSE` (fecha —
  o mesmo aviso que o ESC da janela emite). Fechar pelo botão **não** pode mandar
  `MODULE_PROJECTION_INTENT`: quem consome aquele é a autoridade, que publica o
  **valor** do módulo, e valor não é visibilidade — o utilitário ficaria preso no
  telão, com o botão marcado como ligado.

- **Os avisos entram como mais uma camada** (`.layer-avisos`, `z-index: 3` — a
  janela própria cobria o telão inteiro). O conteúdo deles foi extraído para
  `src/modules/announcements/components/ProjectionLayer.vue`, que é montado
  tanto pela janela própria quanto pela janela de fundo;
  `openAnnouncementsWindow()` sai cedo quando há fundo aberto e **devolve
  `true`** mesmo assim, porque a projeção está no ar — devolver `false` faria a
  liturgia achar que não projetou. O `active: false` do estado dos avisos é que
  tira a camada, e por isso `ProjectionLayer` **não limpa os slides ao parar**:
  limpando, o fade de saída mostraria um retângulo preto sumindo em vez do
  aviso.

Sem a Projeção de Fundo, `FileProjection.vue`, `Projection.vue` e
`AnnouncementsProjection.vue` continuam intactos — elas já têm o seu próprio
sistema de transição (`lj-t-*`) e as suas janelas próprias.

### Uma coisa por vez

Site, música e arquivo não dividem a tela:

- **Quem abre o site** chama `Media.close(true)` e depois espera
  `Media.closeProjectionStage()` (`useLiturgyExecution.ts`, `main-shell.js`).
  O `close(true)` faz o trabalho síncrono — para o áudio, zera `IS_PLAYING`,
  emite `MEDIA_CLOSE` — mas só **enfileira** o fechamento de janelas na fila
  interna de `_stageWindowTransition`. A espera tem que ser da MESMA fila:
  chamar `closeProjectionWindows` diretamente criaria uma espera paralela, e a
  ação enfileirada sobreviveria para rodar **depois** da URL já ter aberto — aí
  ela fecharia a janela que acabou de entrar e as teclas voltariam a não sair.
  Efeito colateral do mesmo caminho: a bíblia também sai, porque só um item fica
  no telão.
- **Quem abre janela de mídia** passa por `openMediaWindow`
  (`ProjectionWindows.ts`), que fecha o site antes — é o portão de todas as
  janelas de música, arquivo e vídeo online. Anúncios e bíblia não passam por
  ali e continuam fora da regra.

**O site NÃO entra na janela de fundo.** Não é uma escolha de layout: a CSP do
app tem `frame-src` de lista fixa (`config/cspDomains.cjs` → só YouTube e
VLibras), sites externos recusam ser emoldurados (`X-Frame-Options` /
`frame-ancestors`), e a projeção de Site precisa de uma `BrowserWindow` real —
gesto de apresentação do Canva, envio de teclado, guarda de navegação, tela de
retorno e isolamento (`preload: undefined`). O que dá o mesmo efeito é o
**loader**: ele pinta o mesmo fundo e entra e sai com o mesmo `fade_duration`
(ver **Loader de projeção de Site**).

### Controlando a projeção

**Setas, PageUp/PageDown, Home e End** enquanto a URL estiver no ar vão para a
janela da página:

- A decisão é **síncrona**: `takeSiteKey` lê a bandeira de "site aberto" de
  `ProjectionWindows.ts`. O `Hotkeys` escuta em `capture` e consome a tecla no
  mesmo turno de eventos, então um IPC assíncrono responderia tarde demais e a
  tecla já teria caído na mídia.
- O listener é `capture`, registrado **antes de `Hotkeys.init()`**, e faz
  `stopImmediatePropagation` — senão mídia e bíblia navegariam junto. Combinações
  com Ctrl/Alt/Meta continuam sendo atalho do app, e sem a API de envio
  (web/PWA) a tecla segue intacta.
- A entrega é `windows:sendKey` → **`sendInputEvent`** no `webContents`. É o
  único caminho que atravessa partição, ausência de preload e origem
  diferente: `BroadcastChannel` é por origem e `broadcast:relay` exige listener
  no preload.
- `sendInputEvent` e não `executeJavaScript` com `dispatchEvent(new
KeyboardEvent)`: o sintético nasce **com alvo em `window`**, então
  escutadores em `document` ou no elemento focado não recebem (eventos só
  sobem, não descem), e nasce com `isTrusted: false` — o Chromium não executa
  ação padrão de evento não confiável, ou seja, a página não rola nem move o
  cursor. Medido ao vivo: o main registrava `tecla despachada` sem erro e a
  página não reagia. O `sendInputEvent` entra na fila de entrada real.
- O `keyCode` é nome de Accelerator, não DOM: `ArrowRight` vira `Right`
  (`toInputKeyCode` em `windowKeys.mjs`).
  (`/api/keyboard` continua sintético de propósito: lá o alvo é o `Hotkeys` do
  próprio app, que escuta em `window`.)
- A janela do site **não** é focada antes de enviar: focar uma janela
  fullscreen de outro monitor pode trocar de Espaço no macOS. Se algum site
  exigir foco, a linha é uma só a adicionar.
- A fronteira é allow-list fechada em `electron/main/windowKeys.mjs`, lido pelo
  renderer e pelo main — duas cópias divergiriam em silêncio e a tecla sumiria
  sem ninguém ver.
- Entrega falhou? `forwardSiteKey` repergunta ao main se a janela ainda existe
  em vez de assumir: macOS fecha a janela em fullscreen com ESC sem avisar
  ninguém, e uma bandeira presa passaria a engolir tecla de janela morta.

- **Ponteiro empurrado uma vez, ao carregar.** O site esconde os controles da
  apresentação por inatividade de ponteiro, e esse timer só começa quando o site
  vê um evento de ponteiro — nenhum chega do nosso lado: o app não injeta mouse
  em lugar nenhum (o único input injetado é teclado, e só quando o operador
  aperta) e no macOS o cursor do kiosk está escondido. Sem o empurrão os
  controles ficavam visíveis para sempre até alguém mexer o mouse dentro da
  janela e retirar — só aí o ciclo rodava e eles sumiam sozinhos.
  `windowFactory.js` manda um `mouseMove` **real** (`sendInputEvent`) no centro,
  1,2s após `did-finish-load`, só em janela externa. O sintético não serviria
  pelo mesmo motivo do `keyDown` acima; o centro porque os controles ficam nas
  bordas; e `once` porque é um empurrão, não um ciclo — o timer continua sendo
  do site.

**ESC** na janela principal pergunta `Deseja encerrar a projeção?` e fecha
(quando Sim), pelo mesmo `$alert.yesno` da projeção de slides — é o primeiro
ramo do handler de `Escape` em `main-shell.js`. Com o foco na janela da URL o
ESC fecha direto, que é exatamente como os slides se comportam.

## 🖼 Suporte a imagens HEIC/HEIF

Fotos de iPhone (`.heic/.heif`) não são decodificadas pelo Chromium. O helper
`src/helpers/ImageConvert.ts` resolve com `heic2any` (libheif WASM, import
estático — funciona offline):

| Função                              | Uso                                               |
| ----------------------------------- | ------------------------------------------------- |
| `isHeic(name?, mime?)`              | Detecção por extensão ou MIME                     |
| `heicToJpeg(blob)`                  | Conversão para JPEG quality 0.92                  |
| `ensureRenderableImage(name, blob)` | Converte se preciso e ajusta extensão para `.jpg` |

Pontos de conversão **na entrada** (antes de gravar no IDB): Biblioteca de
Mídia (drag-and-drop, file picker e import em lote), Editor de Slides,
Projeção de Fundo, picker de imagens das Sobreposições e imagem da ação final do
Timer/Timer Worship. A projeção da Biblioteca de Mídia tem ainda **fallback
preguiçoso**: HEIC já registrado sem conversão é convertido on-demand e
cacheado por item (`heicProjectionCache`).

**Corpo de `Range` cancelado** — `_responderArquivo` monta o corpo da faixa à mão
(`fs.createReadStream` → `ReadableStream`). O consumidor cancela o tempo todo: seek
de vídeo, troca de slide, projeção fechada no meio. Cada cancelamento deixa o
controller fechado, e o stream do disco continua disparando `data`/`end`/`error`
depois disso — fechar (ou errar, ou enfileirar) um controller já fechado lança
`ERR_INVALID_STATE`, e a exceção sai num tick, fora do `try/catch` de quem pediu o
arquivo: chega na tela como "ReadableStream is already closed" **sem um quadro do
nosso código no stack**. Por isso o corpo tem uma bandeira (`encerrado`) e cada
operação acontece no máximo uma vez — em vez de `try/catch` vazio em cada evento,
que só escondia o local.

**Miniatura: imagem usa o arquivo, vídeo tem a dele** — `buildThumbPath` não gera
miniatura: devolve `louvorja://local/<arquivo>`. Isso serve para **imagem** (o
arquivo é a própria imagem, e evita embutir a imagem inteira no IndexedDB) e é
proibido para **vídeo**: um MP4 no `src` de um `<img>` dá ícone quebrado — e, como
o campo ficava preenchido, o vídeo nunca entrava na fila que gera a miniatura de
verdade. Como o **importo** gera essa miniatura (canvas → data URL) e a guarda,
o defeito só aparecia ao **reabrir** o módulo: a miniatura boa era sobrescrita em
memória pelo caminho do arquivo. Por isso o mount só aplica `buildThumbPath` a
imagem, e vídeo sem `thumb` vai para a fila.

Quem ainda assim tiver um `thumb` envenenado — o caminho do MP4 pode ter sido
gravado no banco por um renomear, já que `confirmRename` salva o objeto em memória
— se conserta sozinho: o `@error` do `<img>` limpa o campo e enfileira a
regeneração. Imagem que não carrega (arquivo movido) vira o ícone do tipo, sem
retentativa: não há miniatura a fazer de um arquivo que não existe.

**Miniaturas de vídeo são fila, não rajada** — abrir a Biblioteca não dispara um
`<video>` por arquivo: cada um é um `Range` em `louvorja://local` que o próprio seek
cancela pela metade, e uma biblioteca grande viraria dezenas de carregamentos e
decodificadores ao mesmo tempo. `_enfileirarMiniaturas` drena um por vez, para no
`onBeforeUnmount` e tem prazo por item (`MINIATURA_TIMEOUT_MS`) para um vídeo que
nunca carrega não travar a fila.

O protocolo `louvorja://local` registra os MIME `.heic/.heif`, e a constante
compartilhada `IMAGE_EXT` (`src/constants/FileTypes.ts`) inclui
`heic/heif` em todos os accepts/filtros.

---

## 📂 Arquivos `.slja` (apresentação de slides)

Um `.slja` é um pacote ZIP do LouvorJA clássico (slides, áudio, imagens).
**Abrir** um `.slja` significa apresentá-lo dentro do app, como uma música
personalizada — nunca entregá-lo ao sistema (`shell.openPath`), que abriria o
programa associado (no Windows, o aplicativo antigo). `openSlja()`
(`src/helpers/SljaPlayer.ts`) é o único caminho: lê o pacote, cria `blob:` URLs
para áudio e imagens e chama `Media.openCustomSong()`. Nada é gravado; as URLs
da apresentação anterior são liberadas quando a próxima assume. Importar para
as Coletâneas continua sendo do módulo `custom_collections`.

Quem chama `openSlja()`:

| Origem                                               | Onde                                      |
| ---------------------------------------------------- | ----------------------------------------- |
| Item de liturgia / item agendado com arquivo `.slja` | `useLiturgyExecution.openFile()`          |
| Liturgia executada pelo controle remoto (HTTP)       | `projectByExt()` em `src/main.js`         |
| Duplo clique / "Abrir com" no sistema operacional    | `Platform.onOpenFiles()` em `src/main.js` |

**Cantado e playback.** Um `.slja` comporta uma faixa de áudio só. A música
personalizada guarda as duas na mesma ficha (`audio_token` e `playback_token`,
com `tempo_seconds_pb` por slide onde o playback diverge do cantado), e na
fronteira de arquivo segue a convenção do clássico 26.11: `Música.slja` e
`Música -PB.slja` na mesma pasta. O sufixo é reconhecido como lá
(`playbackBaseName`, porte do `ehNomePlayback`): "-PB", " -PB", "- PB", em
qualquer caixa. `CustomSongPackage.ts` é o único lugar que exporta e importa —
o módulo de coletâneas e o editor passam por ele. Na importação o par só vira
uma música quando os slides são os mesmos; se diferem, o playback entra como
música à parte, sem perder nada. Uma chave nova dentro do `.slja` não serviria:
o clássico ignoraria a segunda faixa e a descartaria ao salvar.

Tocar passa por `playCustomSong()` / `openCustomMusic()`
(`src/helpers/CustomMusicCatalog.ts`), com os mesmos modos do acervo
(`MUSIC_EXECUTIONS` em `src/config/MusicAction.ts`); listas, cartões, busca,
paleta, liturgia e controle remoto não chamam o player direto. No ar, a troca de
modo é a mesma `Media.switchMode()` das músicas do acervo.

**Associação com o sistema.** `fileAssociations` em `electron-builder.yml`
declara a extensão: NSIS grava a classe em HKCU (ou HKLM no upgrade legado por
máquina), o macOS recebe `CFBundleDocumentTypes` e o Linux, o `MimeType` no
`.desktop` mais o tipo em `/usr/share/mime` (deb/rpm; o AppImage só declara o
`MimeType`). O arquivo chega ao main de três jeitos, tratados em
`electron/main/fileOpen.js`: argv do processo (Windows/Linux, app fechado),
argv do `second-instance` (app aberto) e o evento `open-file` (macOS). No
Linux o `%U` do `.desktop` entrega `file://…`, por isso a extração converte
URLs. Como o renderer só escuta depois de subir, uma fila segura o que chegou:
o renderer chama `app:open-files-ready`, recebe o que estava esperando e passa
a receber os seguintes por `app:open-files`. Vários arquivos numa entrega
apresentam só o último — cada um substituiria o anterior na projeção.

---

## ♿ Acessibilidade — Libras

O módulo `libras` integra o **VLibras** (API pública do governo federal) para
tradução de texto para Língua Brasileira de Sinais, exibindo um avatar 3D na
janela de projeção.

### Arquitetura

| Componente                  | Caminho                                       | Função                                             |
| --------------------------- | --------------------------------------------- | -------------------------------------------------- |
| `Libras.ts`                 | `src/helpers/Libras.ts`                       | Helper puro — tradução, cache, extração de texto   |
| `LibrasOverlay.vue`         | `src/views/LibrasOverlay.vue`                 | Overlay de tradução (widget VLibras + texto gloss) |
| `useLibras.ts`              | `src/modules/libras/composables/useLibras.ts` | Composable do módulo                               |
| `AppMenuAcessibilidade.vue` | `src/layout/shell/AppMenuAcessibilidade.vue`  | Tela de configuração completa                      |
| `config/Libras.ts`          | `src/config/Libras.ts`                        | URLs da API, timeouts                              |

### Fluxo

```
ShellTools (toggle) → Broadcast.LIBRAS_TOGGLE → Projection
  → LibrasOverlay monta widget VLibras (CDN)
  → slideLyric muda → Libras.stripHtml() → Libras.translateText()
    → POST traducao2.vlibras.gov.br/translate → gloss
    → Cache IndexedDB (libras_cache)
    → window.vlibras.translateAndPlay(gloss) → avatar Unity WebGL anima
```

### IndexedDB

| Tabela           | Conteúdo                                  |
| ---------------- | ----------------------------------------- |
| `libras_cache`   | Gloss traduzido (texto → gloss)           |
| `libras_bundles` | Bundles de animação VLibras (~30 KB cada) |

### Configurações do usuário

Salvas via `$userdata` com chaves `KEYS.MODULES.LIBRAS.*`:

| Chave                   | Default        | Descrição                              |
| ----------------------- | -------------- | -------------------------------------- |
| `anchor`                | `bottom-right` | Posição do overlay na tela             |
| `offset_x` / `offset_y` | 20             | Deslocamento da âncora                 |
| `width` / `height`      | —              | Dimensões do overlay                   |
| `show_text`             | —              | Mostrar texto gloss abaixo do avatar   |
| `show_border`           | —              | Mostrar borda no overlay               |
| `speed`                 | 1              | Velocidade do avatar (0.5, 1, 1.5, 2)  |
| `emotion`               | `default`      | Emoção (default, happy, sad, surprise) |
| `region`                | `BR`           | Sotaque regional (BR, PE, RJ, SC)      |
| `animation`             | —              | Tipo de animação                       |

Toggle de ativação: `localStorage("libras_enabled")`.

### CSP (Content Security Policy)

A CSP é gerenciada centralmente em `electron/main/csp.js` para o desktop e em
`vite.config.js` para o web/PWA. Domínios de terceiros estão definidos uma única
vez no objeto `DOMAINS` e compartilhados entre todos os contextos.

**Contextos:**

| Contexto     | Arquivo                     | Método                                  |
| ------------ | --------------------------- | --------------------------------------- |
| Prod desktop | `electron/main/protocol.js` | `buildCsp("prod-desktop")` via `csp.js` |
| Dev desktop  | `electron/main.cjs`         | `buildCsp("dev-desktop")` via `csp.js`  |
| Prod web/PWA | `vite.config.js`            | `buildCspMeta()` com `DOMAINS` local    |

**Domínios base (csp.js / vite.config.js):**

```js
DOMAINS = {
  youtube: [
    "www.youtube.com",
    "www.youtube-nocookie.com",
    "*.youtube.com",
    "*.ytimg.com",
    "*.googlevideo.com",
  ],
  google: [
    "*.doubleclick.net",
    "www.google.com",
    "*.google.com",
    "*.googleapis.com",
    "fonts.gstatic.com",
    "www.gstatic.com",
  ],
  vlibras: [
    "traducao2.vlibras.gov.br",
    "dicionario2.vlibras.gov.br",
    "repositorio.vlibras.gov.br",
    "vlibras.gov.br",
  ],
  cdn: ["cdn.jsdelivr.net", "static.cloudflareinsights.com"],
  fonts: ["fonts.googleapis.com"],
};
```

**Variações por contexto:**

- **Dev desktop**: adiciona `http://localhost:* ws://localhost:*` em todas as diretivas + `unsafe-inline unsafe-eval`
- **Prod desktop**: adiciona `file: louvorja:` schemes
- **Prod web/PWA**: sem localhost, sem schemes customizados

**API origins**: `connect-src` inclui dinamicamente as URLs de API (principal + fallback)
via `apiConfig.getConfig()` (runtime) ou `process.env.VITE_URL_API` (build).

### Broadcast

| Tipo                   | Payload                | Emissor       | Receptor        |
| ---------------------- | ---------------------- | ------------- | --------------- |
| `libras_toggle`        | `{ enabled: boolean }` | ShellTools    | Projection      |
| `libras_translate`     | `{ gloss, original }`  | useLibras     | Projection, Obs |
| `request_libras_state` | —                      | LibrasOverlay | main.js         |

---

## 🎨 Formatação de texto dos slides

Além das cores e tamanhos de fonte (formatação personalizada), os slides de
música suportam **sombra personalizada**, **fundo borrado** e **borda** na
caixa de texto.

Em **Opções → Slides**, `SHOW_PROJECTION_PROGRESS_BAR` ativa a linha de progresso
da música na projeção. O padrão é `false`; a preferência é persistida e
sincronizada entre janelas por UserData, sem alterar o progresso da tela de retorno.

### Configurações (Opções → Slides → Formatação de texto)

| Opção           | Chave (`KEYS.OPTIONS.SLIDE`) | Default   | Descrição                             |
| --------------- | ---------------------------- | --------- | ------------------------------------- |
| Sombra no Texto | `SHADOW_ENABLED`             | `false`   | Ativa/desativa a sombra custom        |
| Cor Sombra      | `SHADOW_COLOR`               | `#000000` | Cor da sombra (color picker)          |
| Desfoque        | `SHADOW_BLUR`                | 12        | Raio de desfoque (0–30 px)            |
| Desloc. X       | `SHADOW_OFFSET_X`            | 0         | Deslocamento horizontal (-20 a 20 px) |
| Desloc. Y       | `SHADOW_OFFSET_Y`            | 2         | Deslocamento vertical (-20 a 20 px)   |
| Fundo borrado   | `TEXT_BG_BLUR_ENABLED`       | `false`   | Borra somente o fundo atrás do texto  |
| Intensidade     | `TEXT_BG_BLUR`               | 12        | Intensidade do blur (0–30 px)         |
| Borda da caixa  | `TEXT_BORDER_ENABLED`        | `false`   | Ativa a borda da caixa de texto       |
| Cor da borda    | `TEXT_BORDER_COLOR`          | `#FFFFFF` | Cor da borda                          |
| Espessura       | `TEXT_BORDER_WIDTH`          | 2         | Espessura da borda (1–10 px)          |

### Implementação

- `useSlideStyle.ts` — lê as chaves e constrói `text-shadow` via `_buildTextShadow()`
- Aplica-se a `coverStyle()`, `lyricStyle()`, `auxStyle()` e `nextStyle()`
- O fundo borrado usa `backdrop-filter`, portanto o texto permanece nítido
- O blur pode ser ativado pelo atalho acima da formatação personalizada; intensidade e borda ficam no card
- A borda só é aplicada enquanto `CUSTOM_TEXT_FORMAT` estiver ativo
- Blur e borda são aplicados às caixas de capa, letra principal e texto auxiliar
- Quando desativada, usa a sombra padrão hardcoded (preta, desfocada)
- Botão "Restaurar" reseta todas as formatações, incluindo sombra, blur e borda

---

## 🔤 Sistema de Fontes

### Visão Geral

O programa suporta seleção de fontes para a interface (UI) e para projeções
(slides, bíblia, utilitários). Fontes customizadas (não-nativas) são armazenadas
em `src/assets/fonts/` e carregadas via `@font-face`.

### Arquitetura

```
src/assets/fonts/           ← Arquivos .ttf / .otf
  ↓
src/assets/styles/fonts.css ← Declarações @font-face
  ↓
src/config/fonts.ts         ← Lista Fonts + namespace FONT + resolveFont()
  ↓
src/components/inputs/SelectFont.vue  ← Componente reutilizável (v-menu com preview)
  ↓
UserData                     ← options.font / options.projection_font / modules.*.font
  ↓
Projection views             ← fontFamily via resolveFont() + inline style
```

### Arquivos principais

| Arquivo                                      | Função                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/config/fonts.ts`                        | Config de fontes: `FontOption`, `Fonts`, namespace `FONT`, `resolveFont()`                        |
| `src/assets/styles/fonts.css`                | Declarações `@font-face` para fontes customizadas                                                 |
| `src/assets/fonts/`                          | Arquivos de fonte (.ttf, .otf)                                                                    |
| `src/components/inputs/SelectFont.vue`       | Componente reutilizável de seleção de fonte (v-menu com preview visual)                           |
| `src/components/format-fields/FieldFont.vue` | Campo de fonte no FormatPanel (usado por módulos)                                                 |
| `src/constants/UserDataKeys.ts`              | Chaves: `OPTIONS.FONT`, `OPTIONS.PROJECTION_FONT`, `OPTIONS.SLIDE.FONT`, `OPTIONS.UTILITIES_FONT` |

### Chaves UserData

| Chave                     | Escopo            | Onde é salva                             |
| ------------------------- | ----------------- | ---------------------------------------- |
| `options.font`            | Global (UI)       | Opções → Geral → Fonte da Interface      |
| `options.projection_font` | Global (Projeção) | Opções → Geral → Fonte de Projeção       |
| `options.slide.font`      | Slides            | Opções → Slides → Fonte de projeção      |
| `options.utilities_font`  | Utilitários       | Opções → Utilitários → Fonte de projeção |
| `modules.bible.font`      | Bíblia            | Opções → Bíblia → Fonte de projeção      |
| `modules.<id>.font`       | Por módulo        | FormatPanel do módulo                    |

### Opções especiais de family

| Family key                      | Nome                | Resolve para                                         |
| ------------------------------- | ------------------- | ---------------------------------------------------- |
| `"__FONT_DEFAULT_UI__"`         | Padrão da Interface | `options.font` via `--lj-font-shell`                 |
| `"__FONT_DEFAULT_PROJECTION__"` | Padrão da Projecão  | `options.projection_font` via `--lj-font-projection` |
| `"__DEFAULT__"`                 | Padrão              | Fallback interno usado nos selects de Geral          |

`main.js` aguarda a hidratação do UserData e aplica as duas variáveis em todos
os renderers. Assim, Shell, projeção, retorno e operador iniciam com as mesmas
fontes configuradas. O valor legado `"__UI_FONT__"` continua sendo aceito como
alias de `"__FONT_DEFAULT_UI__"`.

Na inicialização, preferências vazias de fonte são seedadas automaticamente com
defaults concretos para evitar selects vazios (`—`) em instalações novas:
`options.font` → `FONT.UI.FALLBACK`, `options.projection_font` →
`FONT.PROJECTION.FALLBACK`, `options.utilities_font`/
`modules.bible.font`/`options.slide.font` → `FONT.PROJECTION.INHERIT`.

Defaults e marcadores ficam no namespace `FONT`: `FONT.UI.FALLBACK`,
`FONT.UI.INHERIT`, `FONT.PROJECTION.FALLBACK`, `FONT.PROJECTION.INHERIT` e
`FONT.DEFAULT`. Os primitivos herdam a fonte da shell pela cascata, inclusive
o conteúdo que a Reka teleporta para o `<body>` — dialogs, menus, selects e
tooltips.

### SelectFont.vue — Props

| Prop                    | Tipo             | Default | Descrição                             |
| ----------------------- | ---------------- | ------- | ------------------------------------- |
| `modelValue`            | `string \| null` | `""`    | Valor salvo (family key)              |
| `disabled`              | `boolean`        | `false` | Desabilita o select                   |
| `showInterfaceDefault`  | `boolean`        | `true`  | Mostra "Padrão da Interface"          |
| `showProjectionDefault` | `boolean`        | `true`  | Mostra "Padrão da Projecão"           |
| `defaultFont`           | `string`         | `""`    | CSS font-family para a opção "Padrão" |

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
3. **Adicionar ao array** em `src/config/fonts.ts`:
   ```ts
   { name: "Nome Exibido", family: "NomeDaFamilia", file: "arquivo.otf" }
   ```
4. A fonte aparece automaticamente nos selects (SelectFont) e pode ser usada em projeções.

### Fontes disponíveis

| Nome                 | Family                        | Arquivo                           |
| -------------------- | ----------------------------- | --------------------------------- |
| Padrão da Interface  | `__FONT_DEFAULT_UI__`         | (herda Geral)                     |
| Padrão da Projecão   | `__FONT_DEFAULT_PROJECTION__` | (herda Geral)                     |
| Advent Sans          | `AdventSansLogo`              | AdventSans-Logo.otf               |
| Arial                | `Arial, sans-serif`           | (nativa)                          |
| Aventureiros         | `InterVariable`               | Inter-VariableFont_opsz,wght.ttf  |
| Betânia Patmos       | `BetaniaPatmos`               | BetaniaPatmos-Regular.ttf         |
| Calibri Bold         | `CalibriBold`                 | calibri-bold.ttf                  |
| Desbravadores        | `ImpactRegular`               | impact-regular-6_ufonts.com.ttf   |
| DIN Condensed Bold   | `DINCondensedBold`            | din-condensed-bold.ttf            |
| Fjalla One           | `FjallaOne`                   | FjallaOne-Regular.ttf             |
| Georgia              | `Georgia, serif`              | (nativa)                          |
| Helvetica            | `Helvetica, sans-serif`       | (nativa)                          |
| Ministério Jovem     | `FjallaOne`                   | FjallaOne-Regular.ttf             |
| Open Sans            | `OpenSans`                    | OpenSans-Regular.ttf              |
| Open Sans Extra Bold | `OpenSansExtraBold`           | OpenSans-ExtraBold.ttf            |
| Open Sans Light      | `OpenSansLight`               | OpenSans-Light.ttf                |
| Open Sans Semi Bold  | `OpenSansSemiBold`            | OpenSans-Semibold.ttf             |
| Roboto               | `RobotoVariable`              | Roboto-VariableFont_wdth,wght.ttf |
| Tahoma               | `Tahoma, sans-serif`          | (nativa)                          |
| Times New Roman      | `'Times New Roman', serif`    | (nativa)                          |
| Verdana              | `Verdana, sans-serif`         | (nativa)                          |

### Broadcasts de atualização

Quando a fonte é alterada nas Opções, broadcasts são enviados para atualizar
janelas de projeção em tempo real:

| Chave alterada            | Broadcast enviado      | Recebido por                           |
| ------------------------- | ---------------------- | -------------------------------------- |
| `options.font`            | `SLIDE_FONT_CHANGED`   | useSlideStyle, ModuleProjection        |
| `options.projection_font` | `SLIDE_FONT_CHANGED`   | useSlideStyle                          |
| `options.slide.font`      | `SLIDE_FONT_CHANGED`   | useSlideStyle                          |
| `modules.bible.font`      | `BIBLE_FORMAT_CHANGED` | ProjectionBible, ProjectionBibleReturn |
| `options.utilities_font`  | `SLIDE_FONT_CHANGED`   | ModuleProjection                       |

---

## 📁 Constantes de tipos de arquivo (FileTypes.ts)

Todas as listas de extensões de arquivo usadas no programa estão centralizadas
em `src/constants/FileTypes.ts`:

| Constante   | Extensões                                       |
| ----------- | ----------------------------------------------- |
| `IMAGE_EXT` | jpg, jpeg, png, webp, gif, bmp, svg, heic, heif |
| `AUDIO_EXT` | mp3, wav, ogg, flac, aac, m4a, wma, opus        |
| `VIDEO_EXT` | mp4, webm, mkv, mov, avi, m4v                   |

**Uso:**

```ts
import { IMAGE_EXT, AUDIO_EXT, VIDEO_EXT } from "@/constants/FileTypes";

if (IMAGE_EXT.includes(ext)) kind = "image";
else if (VIDEO_EXT.includes(ext)) kind = "video";
else if (AUDIO_EXT.includes(ext)) kind = "audio";
```

**Regras:**

- Nunca defina listas inline — importe de `FileTypes.ts`.
- Para adicionar nova extensão, edite `FileTypes.ts` e todos os consumidores
  usam automaticamente.

---

## ♾ Scroll infinito e busca incremental (DataTable)

Listas longas (músicas, hinários, coletâneas) paginam incrementalmente:

- `ModuleContainer` repassa ao corpo o payload de scroll/hasScroll da janela —
  necessário no modo embedded, onde a janela não rola internamente.
- `DataTable` pagina de 100 em 100 registros quando o scroll chega a ~150px do fim.
- Durante busca ativa, resultados são limitados a 100 itens (evita renderizar
  milhares de nós por digitação); limpeza da busca restaura a paginação.
- Prop `search_min_length`: só dispara a busca a partir de N caracteres
  (hinários/músicas/coletâneas usam 3; coletâneas personalizadas, 4).

---

## 🌐 Servidor HTTP embarcado (D5)

Express servindo a SPA Vue + API `/api/*` + SSE `/events` (OBS/celular),
com aliases Delphi (`/musica`, `/biblia`). Roda sempre — sobe no boot para
que Controle Remoto, transmissão OBS/vMix e dispositivos autorizados já
estejam disponíveis sem ação do usuário. As janelas do Electron **não**
dependem dele: em produção carregam por `louvorja://app`, origem fixa que
já resolve BroadcastChannel e a IFrame API do YouTube por conta própria
(a hipótese de que o YouTube exigia origem HTTP não se confirmou em teste).

### Fallback de porta

A porta base é **7070** (ou a salva no `userStore`). Se estiver em uso:

1. **Probe de porta** (`_probePort`) — testa TCP em `127.0.0.1` e `[::1]`
   antes de escolher. Detecta qualquer listener na porta, incluindo o
   servidor da versão Delphi do LouvorJA (que pode escutar em IPv6 e não
   geraria `EADDRINUSE` no bind IPv4 do Express).
2. Se ocupada, sorteia uma **porta aleatória no range 7000–9000**
   (até 100 tentativas), com `EADDRINUSE` como rede de segurança.
3. A porta efetiva é persistida e propagada ao renderer (`httpServer.status()`),
   `HTTP_BASE_URL` do main e tela Transmitir.
4. Se **todas** as tentativas falharem: o app exibe um dialog de erro
   ("Não foi possível iniciar o aplicativo — não foi possível reservar uma
   porta") e fecha ao clicar OK.

### Autenticação

O middleware de auth (`auth.js`) protege `/api/*` e `/events` para requests
remotos. Localhost sempre bypassa.

**Três caminhos de autenticação:**

1. **Token global** (5 chars A-Z0-9) — query `?token=`, body `token`, ou header `X-Token`
2. **Device com par** — headers `X-Device-Id` + `X-Device-Token` (novo)
3. **Device com token only** — busca por token sem id (legado/retrocompatível)

**Modo restrito (`only_authorized_devices`):**

Quando ativado (via Transmissão → Dispositivos → checkbox), apenas devices
cadastrados com permissões são aceitos. Token global legado é bloqueado.
Persistido em `device_settings.json` via `devices.js`.

### Pareamento de dispositivos

O QR da tela **Transmissão → Dispositivos** carrega só o token que o desktop
gerou, mais host e porta: `violin-remote://register?token=<uuid>&host=<host>&port=<porta>`.

O app do celular então chama `POST /api/register-device` — rota pública, antes do
auth — com:

| Campo         | Obrigatório | O que é                                                       |
| ------------- | ----------- | ------------------------------------------------------------- |
| `token`       | sim         | O UUID do QR; vira a credencial HTTP do aparelho              |
| `fingerprint` | **sim**     | Identidade do aparelho — **vira o `id` do registro**          |
| `name`        | não         | Nome exibido na lista (`"Dispositivo"` quando ausente)        |
| `model`       | não         | Modelo, só informativo                                        |
| `platform`    | não         | `android`, `ios` ou `web` (qualquer outro valor cai em `web`) |

**Contrato do `fingerprint`:** tem de ser um identificador **estável e único por
aparelho** — um UUID gerado uma vez e persistido pelo próprio app, ou o
equivalente da plataforma (`ANDROID_ID` no Android, `identifierForVendor` no
iOS). Ele é duas coisas ao mesmo tempo:

1. a **chave** do registro (a linha no IndexedDB e o device na lista em memória
   do main são indexados por ele); e
2. a chave de **reencontro** do pareamento — `addPending` (`devices.js`) procura
   o fingerprint na lista e, achando, reusa a linha (mantendo as permissões e o
   `status` já concedidos) em vez de criar outra.

Depois de aprovado, o aparelho manda `X-Device-Id` + `X-Device-Token` em cada
request, com o id sendo esse mesmo fingerprint.

Dois erros já vistos na prática, e o que cada um custa:

- **Identificador de build/ROM** (ex.: `Build.FINGERPRINT`, no formato
  `Ulefone/Armor_8_Pro_8GB/Armor_8_Pro:11/RP1A.200720.011/1730442460:user/release-keys`):
  **não é único por aparelho**. Dois aparelhos iguais com a mesma ROM mandam o
  mesmo valor e o segundo registro reusa a linha do primeiro — herda as
  permissões dele e o primeiro ainda perde o token. No modo restrito, isso é
  autorização indevida.
- **Valor que muda** (o próprio `Build.FINGERPRINT` muda a cada atualização de
  SO): o aparelho parece novo a cada update, perde as permissões, volta para a
  fila de aprovação e deixa a linha antiga órfã na lista.

O desktop **não confere o formato** — exige apenas que `fingerprint` seja uma
string não vazia (`httpServer/index.js`) —, então a qualidade desse valor é
responsabilidade do cliente. Trocar o `fingerprint` depois de pareado é
pareamento novo: a linha antiga precisa ser removida em Transmissão →
Dispositivos.

### Organização dos arquivos do httpServer

`electron/main/httpServer/` ficou em três famílias de arquivo (era um `routes.js`
de ~2.000 linhas), com as rotas do controle remoto em `remoteRoutes/`:

| Arquivo                 | Papel                                                                                                                                                                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes.js`             | **Principal**: infra do servidor (`ping`, `settings/devices`), os validadores/payloads (contratos exportados para os specs) e o motor de renderer (`requestRenderer`/`sendRendererError`/`getValidMainWindow`); o `setupRoutes` orquestra as outras famílias.                                                |
| `transmissionRoutes.js` | **Transmissão**: as URLs/janelas da tela Opções → Transmissão — relógio (`/clock`), música (`/obs`), bíblia (`/obs/bible`), pipeline de projeção (`open-song` → `song-slides` → `projections/close`), anúncios, sorteio, libras e os dados que os displays carregam (`user-data`, `db`, versões baixadas). |
| `remoteRoutes/`         | **Controle remoto**: um arquivo por domínio — `keyboard`, `liturgy`, `music`, `onlineVideos`, `backgroundSound`, `draw`, `volume`, `chat`, `mediaLibrary`, `player`, `stopwatch`; o `index.js` registra todos e reexporta `normalizeKeyName`/`extractYoutubeVideoId`. `rendererState.js` é fiação interna (não registra rotas). |

As famílias recebem motor, validadores e deps por **`ctx`** no
`register(app, ctx)` — nenhuma delas requer `routes.js` (sem require circular)
— e o `module.exports` de `routes.js` mantém o contrato de antes, com **chaves
literais** (`resolveSongMode: transmissionRoutes.resolveSongMode`, …) para os
`import { … }` ESM dos specs continuarem resolvendo (o cjs-module-lexer não
enxerga spread). O `validatePayload` roda **no `RendererRequestRegistry`
real** (o `requestRenderer` o repassa) — os specs de rota usam um registry
falso e nunca o invocam; por isso um predicate órfo (`isPlainObject` no
validador do `play-default`) passou por toda a suíte e só estourou em
produção (popup de `ReferenceError` + POST pendurado). O contrato ponta a
ponta fica coberto por `validatePayloadContract.spec.js`, que monta o registry
real e responde pela `RENDERER_RESPONSE_CHANNEL`.

### Endpoints da API

| Método          | Endpoint                                                  | Body / Query                                                                                                                                                           | Descrição                                                                                |
| --------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| GET             | `/api/ping`                                               | —                                                                                                                                                                      | Health check                                                                             |
| GET             | `/api/clock`                                              | —                                                                                                                                                                      | Hora do servidor                                                                         |
| `/api/keyboard` | `{ key, modifiers? }`                                     | Simula tecla (`KeyboardEvent` sintético) — permission `keyboard`                                                                                                       |
| POST            | `/api/song-slides`                                        | `{ action, index? }`                                                                                                                                                   | Controle de slides (next/prev/close/go-to)                                               |
| GET             | `/api/song-slides`                                        | `?action=playing-check`                                                                                                                                                | Estado da apresentação de música                                                         |
| POST            | `/api/bible`                                              | `{ action?, text?, reference?, bookId?... }`                                                                                                                           | Projeta versículo ou navega bíblia                                                       |
| POST            | `/api/liturgy-execute`                                    | `{ id, tag?, day? }`                                                                                                                                                   | Executa item da liturgia (day = dia exibido)                                             |
| POST            | `/api/open-song`                                          | `{ id, tag?, id_liturgy? }`                                                                                                                                            | Abre música para projeção                                                                |
| POST            | `/api/projections/close`                                  | `{}`                                                                                                                                                                   | Encerra todas as projeções ativas                                                        |
| POST            | `/api/announcements`                                      | `{ action, ids? }`                                                                                                                                                     | Projeta/anuncia (next/prev/stop/project)                                                 |
| POST            | `/api/settings/devices`                                   | `{ only_authorized_devices }`                                                                                                                                          | Lê/grava flag de modo restrito                                                           |
| GET             | `/api/music-search`                                       | `?q=...&lang=pt`                                                                                                                                                       | Busca músicas (oficial + acervo pessoal)                                                 |
| GET             | `/api/music-library`                                      | `action=albums\|songs`, `lang`, `album`                                                                                                                                | Álbuns/faixas p/ navegar (hinários pinados + oficiais + coletâneas + "Sem álbum")        |
| GET             | `/api/music-library/image`                                | `path=<url_image>`                                                                                                                                                     | Capa de álbum em `<dados>/files/`                                                        |
| GET             | `/api/bible-downloaded`                                   | `?lang=pt`                                                                                                                                                             | Versões da bíblia baixadas                                                               |
| GET             | `/api/liturgy`                                            | —                                                                                                                                                                      | Itens da liturgia atual                                                                  |
| GET             | `/api/announcements?action=list`                          | —                                                                                                                                                                      | Lista de anúncios                                                                        |
| GET             | `/api/online-videos`                                      | `?action=albums\|videos\|search`, `lang`, `q`, `album`                                                                                                                 | Álbuns/busca dos **dois** acervos de vídeo online (permission `online_videos`)           |
| GET             | `/api/online-videos/image`                                | `?kind=video\|category`, `id`                                                                                                                                          | Miniatura em binário dos Meus Vídeos (permission `online_videos`)                        |
| POST            | `/api/online-videos`                                      | `{ action: play\|close, url?, title? }`                                                                                                                                | Projeta/encerra vídeo do YouTube (permission `online_videos`)                            |
| GET             | `/api/background-sound`                                   | —                                                                                                                                                                      | Estado + biblioteca de som de fundo (permission `background_sound`)                      |
| POST            | `/api/background-sound`                                   | `{ action: play\|pause\|resume\|stop\|play-default, id? }`                                                                                                             | Controla o player; `play-default` inicia o som padrão (permission `background_sound`)    |
| POST            | `/api/volume`                                             | `{ action: up\|down, step? } \| { action: set, value }`                                                                                                                | Volume dos players 0..100 (permission `volume`, só app)                                  |
| GET             | `/api/media`                                              | —                                                                                                                                                                      | Estado do player de mídia (permission `player`)                                          |
| POST            | `/api/media`                                              | `{ action: play\|pause\|seek\|close, position? }`                                                                                                                    | Controla o que estiver em reprodução (permission `player`)                               |
| GET             | `/api/stopwatch`                                          | —                                                                                                                                                                      | Estado do cronômetro: tempo, modo, meta, voltas (permission `stopwatch`)                 |
| POST            | `/api/stopwatch`                                          | `{ action: start\|pause\|reset\|lap\|clear-laps\|set-mode\|set-target\|extend-target, ... }`                                                                       | Controla o cronômetro (permission `stopwatch`)                                           |
| GET             | `/api/media-library`                                      | `?action=library\|canva\|image`, `lang`, `folderId`, `continuation`, `url`                                                                                             | Acervo/Canva do módulo Biblioteca de Mídia (permission `media_library`)                  |
| POST            | `/api/media-library`                                      | `{ action: project, id } \| { action: canva-project, designId?\|url? } \| { action: playlist, command: add\|remove\|clear\|goto\|play\|next\|prev\|stop, id?/index? }` | Projeta item/design, controla a playlist (permission `media_library`)                    |
| GET             | `/api/media-library?action=playlist`                      | —                                                                                                                                                                      | Itens da playlist (`modules.media_library.playlist` do userData, servido pelo main)      |
| POST            | `/api/media-library` (`canva-export`/`canva-clear-cache`) | `{ designId, format? }`                                                                                                                                                | Exporta JPG/PDF sem projetar / elimina o cache do design (round-trip 30 s)               |
| POST            | `/api/media-library/upload`                               | bytes crus + `X-File-Name`/`X-Mime-Type`/`X-Category-Id`                                                                                                               | Recebe arquivo do celular em `<dados>/files/library/media/` (permission `media_library`) |
| GET             | `/api/user-data`                                          | `?path=...`                                                                                                                                                            | Lê valor do user_data                                                                    |
| GET             | `/api/db/:path`                                           | —                                                                                                                                                                      | JSON do banco (cache local ou remoto)                                                    |
| GET             | `/libras/:token`                                          | —                                                                                                                                                                      | Bundle de animação VLibras                                                               |
| POST            | `/api/register-device`                                    | `{ token, name, model, platform, fingerprint }`                                                                                                                        | Cadastro de device (antes do auth)                                                       |

Todos os endpoints POST exigem `Content-Type: application/json`.

### Player e Cronômetro (mídia em reprodução + voltas)

O `/api/ping` anuncia em `features` **todos os módulos do controle remoto**
implementados por esta versão (fonte única em
`../electron/main/httpServer/remoteRoutes/remoteFeatures.js`):

```
announcements, presenter, bible, media_library, stopwatch, liturgy, music,
player, projection, slides, background_sound, draw, online_videos, chat
```

São os mesmos ids do catálogo do app (`RemoteTab.feature` /
`RemoteModule.feature`). `chat` é a única entrada que **não** é um card da tela
Módulos: é a aba Chat (só existe no modo Violin), e o app continua decidindo a
aba pela permissão `chat` + modo — o id fica na lista para o contrato de
funcionalidades ficar completo. A aba **Atalhos** (teclado) não entra: é
exclusivamente uma permissão. O app usa a lista para decidir os cards: **sem a
lista** (desktop antigo ou sem pareamento) mostra todos; **com a lista**, mostra
só os anunciados — assim um desktop futuro que não implemente um módulo pode
simplesmente omiti-lo. O `RemoteControl.vue` (web servido pelo próprio desktop)
não filtra por `features`: a página e o servidor são da mesma versão. Quem
consome `features` é o app remoto (KMP/iOS).

- **Player** (`/api/media`, permission `player`): estado do painel de mídia do
  desktop (arquivo, música, Biblioteca ou YouTube), em segundos, com título,
  `source` (`file`/`youtube`) e `canPlay/canPause/canSeek`. `fileName` é o
  basename de arquivos avulsos/vídeos; fica **vazio** para músicas do acervo
  (álbum oficial ou coletânea personalizada), que se identificam por
  `title`/`subtitle`.
  O estado traz `title` e `subtitle` — álbum quando é música, canal/categoria
  quando é vídeo. `play`/`pause`/`seek`/`seek-relative`/`next`/`previous`/`close`
  devolvem o snapshot novo; `seek-relative` usa `seconds` (10 s avança/volta), e
  `next`/`previous` avançam a fila de músicas quando ela está ativa; sem fila,
  avançam o slide (como o botão do player do desktop). `canPrevious`/`canNext`
  refletem a fila ou o slide atual. `close` também
  encerra a projeção da mídia e responde 200 com `active:false`.
  O `seek` publica o alvo **na hora** (`useAudioPlayback.seekTo` atualiza
  `currentTime`/`progress`): o elemento de mídia só reporta a posição nova no
  próximo `timeupdate`, e sem isso o snapshot devolvido pelo próprio comando (e
  o SSE logo depois) carregava a posição antiga — a barra do app "voltava e
  depois pulava". O app ainda segura o valor solto pelo dedo até o comando
  voltar e a barra interpola a posição entre snapshots de 1 s por um relógio de
  frames (Compose/SwiftUI).
- **Cronômetro** (`/api/stopwatch`, permission `stopwatch`): o estado saiu do
  componente e virou o singleton `src/modules/stopwatch/state.ts`, então o
  cronômetro continua rodando com a janela fechada e o telão segue atualizando.
  `mode` usa `countup`/`countdown`; `laps` traz `{index, elapsed, shown}`
  (`shown` é o que estava no display — restante no regressivo). `reset` limpa
  tempo **e** voltas; `clear-laps` só as voltas; `set-mode`/`set-target` zeram
  o tempo; `extend-target` soma sem zerar (+1 min). `project`/`unproject`
  abrem/fecham a projeção do cronômetro (janela ou camada da Projeção de
  Fundo) e `projecting` reflete o estado; o mesmo botão existe no app e no web.
- A janela do cronômetro ganhou a lista de voltas no slot `left` do
  `ModuleContainer` (com “Zerar voltas” no topo) e o botão **+ Volta** na ribbon,
  ao lado de Iniciar/Pausar. Reiniciar e zerar voltas pedem confirmação.
- O estado é relayado no SSE (`media_state`/`stopwatch_state`, com `seq`
  monotônico) e replicado no app (`/api` + SSE, polling de segurança) e nas abas
  Player/Cronômetro do controle web.

### Biblioteca de Mídia (acervo + Canva + upload)

A aba **Biblioteca de Mídia** (`src/views/remote_control/RemoteMediaLibrary.vue`,
`MediaLibraryModulo.kt`/`.swift`) é o primeiro módulo do remoto que **escreve**:

- **Consulta** (`action=library|canva`) pelo mesmo _renderer round-trip_ dos
  vídeos online — a biblioteca vive no IndexedDB do renderer e o Canva na API
  `window.louvorjaApi.canva` (pastas com paginação por `continuation`); só
  metadados voltam ao cliente. O Canva abre na vista **de pastas** (`folderId:
"root"`), igual ao `CanvaTab`; `view=designs` pede a listagem de designs
  (`/designs`, que exige escopo próprio — sem ele o renderer devolve o erro e a
  UI mostra o motivo em vez do estado vazio).
- **Projeção** (`project`, por `id`) responde pelo registry (o renderer resolve
  `louvorja://local` ou reidrata `blob:` do IDB — igual ao executor de
  liturgia) e devolve ok/erro. `canva-project` é _fire-and-forget_: export de
  PDF leva minutos e o desktop mostra o progresso na própria UI.
- **Canva → playlist** (`add-canva`): no modo PDF o shell **exporta** o arquivo
  (JPG para imagem do Canva, PDF para design — a API do Canva não serve o
  binário do design, só thumbnail ~595 px e export) e anexa o path; no modo site
  guarda a URL de visualização (que expira). Item de URL toca por
  `openSiteWindow` (tipo `site`); `libRef` só para itens da biblioteca.
- **Playlist**: leitura (`action=playlist`) servida pelo **main** direto do
  userData — sem round-trip, funciona com o módulo do desktop fechado. Os
  comandos (`add` por id, `remove`/`goto` por índice, `clear`,
  `play/next/prev/stop`) passam pelo renderer, que grava o userData e avisa o
  módulo (`module_ribbon_action → playlist-changed`) para recarregar a lista
  em memória; o shell mantém o ponteiro do "tocando a partir dali".
- **Upload** (`POST /api/media-library/upload`) é a parte nova: **bytes crus**
  (`express.json` global tem limite de 100 kb e não consome stream de outro
  content-type, então o pipe chega inteiro na rota). O main valida a extensão
  pelo `X-File-Name` (imagem/vídeo/pdf), grava `.tmp` + `rename` em
  `<dados>/files/library/media/<id>.<ext>` (guarda de path pelo `joinDentroDe`)
  e avisa o renderer (`action: "saved"`), que registra no IndexedDB com o
  thumb `louvorja://local`. Teto: 300 MB no servidor (413), 250 MB no cliente.
- **Miniaturas**: `?action=image&url=` busca os bytes no renderer pelo protocolo
  `louvorja://` (URLs http(s) — thumbs do Canva — são redirecionadas). Thumbs
  em dataURL/blob ficam fora do payload: passariam do orçamento e o card
  mostra o ícone do tipo.
- **Permission**: `media_library` (403 sem ela nem `root`), no mesmo
  `Device.ts`/`DEVICE_PERMISSIONS` das demais.

### Roles dos comandos remotos

Todo comando de ação manda na sua role (`root` passa em todas; token global e
localhost não têm lista e passam): `bible` (projetar versículo), `music`
(buscar música, abrir música e passar slides — `song-slides`), `keyboard`
(teclas de atalho do módulo Atalhos), `online_videos`, `background_sound`,
`volume` e `media_library`. A lista completa é `DEVICE_PERMISSIONS` em
`src/types/Device.ts`.

O app confere a MESMA role no cliente antes de chamar
(`moduloPermitido(role)` nos módulos; `ViolinApiClient.keyboard` tem o gate
embutido): sem a role ele avisa na hora e não gasta a ida e volta que viraria 403.

### Busca de músicas com o acervo pessoal

`GET /api/music-search` continua com o acervo **oficial** no main (jsonCache +
`musicSearchCatalog`) e **acrescenta** as músicas das **coletâneas
personalizadas**, que moram no IndexedDB e só o renderer lê — o main as busca
pelo evento `http:custom-music` (`loadCustomMusicCatalog()`), filtra com o
**mesmo `normalize`** da busca oficial e devolve `[...oficial, ...pessoal]`
(mesma ordem do `MusicSpotlight`). A consulta numérica (hinário) não consulta o
pessoal, e se o renderer falhar a busca oficial volta inteira: a parte pessoal é
**adição**, nunca pré-requisito.

A navegação por álbuns (lista → faixas → projetar) passa por
`GET /api/music-library`: `action=albums` **pinada os hinários no topo**
(`album:712` "Hinário Adventista" + `album:629` "Hinário 1996" quando o toggle
`modules.hymnal_1996.show_in_main_menu` está ligado — fora de
`{lang}_categories`; o pin some com o arquivo em disco ou em
`disabled_albums`, e os ids são removidos do meio dos oficiais para não
duplicar em catálogos antigos), achata `{lang}_categories}` em álbuns
(aplicando `disabled_albums`), anexa as coletâneas do `docStore` e, se
houver, o álbum virtual **"Sem álbum"** (`orphans:none`, `source: "custom"`, no
fim) com as músicas pessoais que não estão em **nenhuma** coletânea — o título
segue o `lang` (PT "Sem álbum" / ES "Sin álbum") e o `count` vem da mesma
função que serve `action=songs`, para o badge nunca divergir das faixas;
`action=songs` lê `album_<id>` (oficial), as faixas dos hinários direto de
`{lang}_hymnal[_1996].json` (rótulo "Hino nº N - Nome", mesma fonte do sync e
do `HymnalBrowser`), as `song_ids` da coletânea ou o `orphans:none`; os pins do
hinário trazem `module_id` (`hymnal`/`hymnal_1996`) — e o `image` do pin aponta para a
**própria rota de capas** — `GET /api/music-library/image?path=icons/<módulo>.png`
(a rota ganhou uma branch `icons/`: arquivos em
`electron/main/httpServer/icons/`, fora do acervo de mídia do usuário; a
regex `icons/[a-z0-9_-]+.png` não aceita `/` nem `..` — sem traversal e, fora
do diretório, 404). Os PNGs são quadrados (384×384) com o glifo pré-tintado na
cor do manifesto (`#c0392b`/`#7d3c98`, espelhada em `HYMNAL_MODULE_COLORS`) —
SVG não serviria: Coil (sem `coil-svg`) e `UIImage`/Assets.car não decodificam,
então raster é o único formato que os **três clientes** consomem pelo mesmo
caminho de capa (web `<img>`, KMP/iOS `AsyncImage`) — **nenhum asset da marca
embarcado no app** (evita o case-sensitivity do asset catalog do iOS e o
arquivo extra no Android), e o quadrado evita o crop do `object-fit: cover`.
`module_id` continua no payload para o fundo neutro dos
pins (glifo colorido em fundo neutro, como as subtabs do desktop — o `color`
não vira fundo cheio; isso continua sendo só das coletâneas) e como fallback
quando o endpoint não existe (desktop antigo → capa ausente → ícone
genérico). O `count` dos álbuns
oficiais agora vem das faixas reais do `album_<id>.json` (arquivos de 1–2 KB
lidos em paralelo; detalhe ausente → `count: 0` e o badge some, como antes) —
badge e lista de faixas passam a se bater; e a capa
sai por `/api/music-library/image` (arquivo de `<dados>/files/` com o mesmo
guard de path traversal do protocolo `louvorja://files`). Tudo lido no main — sem
ida ao renderer, diferente de Vídeos Online.

Os resultados pessoais trazem `custom_song_id` (o UUID) — o `id_music` deles é
um **negativo sintético**, só para listar. A execução manda os dois no
`POST /api/open-song` e o renderer abre com `openCustomMusic(...)`, o caminho
único do desktop; e os modos seguem a mesma régua do `MusicMenuTable`: sem
faixa cantada não se oferece **Cantado**/**Somente áudio** (`has_audio`), sem
instrumental não se oferece **Playback** (`has_instrumental_music`).

### Executar item da liturgia sem abrir o módulo

O `GET /api/liturgy` (sem `day`) devolve a lista de **hoje** (do `DayDoc` em
`liturgy.library`, com fallback ao UserData antigo antes da migração) e só cai
no dia ativo se hoje estiver vazio. Já o `ACTIVE_DAY` — que o renderer usava para achar
o item — só é sincronizado para hoje quando o módulo de liturgia **abre** na
sessão (`useLiturgyPersistence`), então antes disso ele apontava para o dia da
última sessão e o `liturgy-execute` respondia 200 sem executar nada
(`item não encontrado`).

Por isso o cliente (app e controle web) guarda o `day` da resposta do GET e
devolve no execute, e o renderer resolve com `Liturgy.getFromCommand(id, day)`:
**dia do cliente → hoje → dia ativo** (o par da rota). Sem `day`, o fallback já
cobre; com `day`, o caso em que hoje e o dia ativo estavam errados também — e um
`day` fora de 0..6 é descartado na rota.

### Vídeos Online no controle remoto

A aba **Vídeos Online** (`src/views/remote_control/RemoteVideos.vue`) espelha a de
músicas: busca com debounce de 300 ms, campo de URL do YouTube para projetar direto
e a navegação pelos álbuns dos **dois** acervos — as playlists do catálogo remoto
(`{lang}_collections_online`, cacheado em camadas pelo desktop) e as categorias dos
**Meus Vídeos** (IndexedDB). A busca varre os dois e deduplica por URL (o vídeo do
usuário vence), ordenando por título.

- **Consulta** (`albums` / `videos` / `search`) vai ao renderer por `requestRenderer`
  no evento `http:online-videos` (só o renderer tem o IndexedDB e o catálogo);
  `main-shell.js` compõe a resposta com `Platform.httpServer.respond` e o **main**
  valida o payload antes de devolver (`isOnlineVideosAlbumsResponse` /
  `isOnlineVideosVideosResponse`), com teto de 10.000 itens e 8 MB.
- **Projeção** (`play`) só aceita **id** de vídeo: a rota extrai o id com
  `extractYoutubeVideoId` (id de 11 caracteres — nunca uma URL crua), o renderer
  monta o embed e chama `Media.openYouTube` (mesmo caminho da liturgia);
  `close` chama `Media.close(true)` e zera o `IS_PROJECTING` da ribbon.
- **Permission**: as duas rotas respondem **403** quando o device pareado não tem
  `online_videos` (nem `root`). A permissão aparece no diálogo de permissões dos
  dispositivos (`DEVICE_PERMISSIONS` em `src/types/Device.ts`, chave
  `options.transmission.permission_online_videos`) e não mexe nas demais rotas.
- **Miniaturas**: cada álbum/vídeo leva um campo `image`. No catálogo remoto é
  **URL pública** (o `default_image` da API ou a thumb derivada do `video_id` no
  ytimg) — o cliente carrega direto. Nos **Meus Vídeos** é um caminho relativo
  (`/api/online-videos/image?kind=video|category&id=…`) que a rota resolve lendo o
  **IndexedDB** no renderer e devolvendo os bytes com o `mime`
  (`requestRenderer` + `ArrayBuffer`, mesmo caminho do bundle do Libras);
  `data: null` vira 404 e o card fica sem thumb. Nada de base64 dentro das listas.
  - **Vídeo**: o blob do thumbnail cacheado (`custom_online_videos.thumbnails`).
  - **Categoria**: o renderer **rasteriza o tile** (`helpers/CategoryTile.ts`) —
    fundo com a cor da categoria + ícone branco centralizado, igual ao chip do
    desktop. O ícone é resolvido **pelo nome** em `TABLER_ICONS` (os componentes
    já estão no bundle) e serializado com `renderToString` de
    `vue/server-renderer` — um caminho só para qualquer nome de
    `ICONS.CATEGORY`, sem importar um SVG por ícone e sem problema para nomes
    que nem têm arquivo SVG (`alert-triangle-filled`). O **branco vem da prop
    `color`**: dentro de um `<img>`, `currentColor` resolveria para preto. As
    marcas do projeto (`ja`) vêm do glob de `src/assets/icons/*.svg` (mesmo
    padrão do `LjIcon`). Imagem enviada pelo usuário tem prioridade sobre o ícone.

### Som de fundo e volume no controle remoto

A aba **Som de fundo** (`src/views/remote_control/RemoteBackgroundSound.vue`)
mostra a biblioteca de sons agrupada por categoria e os botões
pausar/retomar/parar, com o "tocando agora" e o volume atual. O player é o
**single** do desktop (`useBackgroundSound()`), então funciona **sem o módulo
aberto** e sem mexer na projeção.

- **Consulta** (`GET /api/background-sound`) vai ao renderer por
  `requestRenderer` no evento `http:background-sound`: só ele lê o IndexedDB
  (`background_sound.library` / `background_sound.category`) e só os
  **metadados** voltam — id, nome, arquivo, categoria — nunca os bytes do som.
  O `main` valida o payload (`isBackgroundSoundStateResponse`, tetos de
  5.000 arquivos / 2.000 categorias) antes de devolver.
- **Comando** (`POST /api/background-sound`, `play`/`pause`/`resume`/`stop`) é
  `safeSend` direto: o renderer resolve o arquivo (refazendo a blob URL de
  `data`+`mime`, com cache por sessão — o `path` gravado pode vencer) e toca
  com o mesmo `playFile` do módulo. `play` exige `id`; os demais não.
- **Volume** (`POST /api/volume`): `{ action: up|down, step? }` com passo
  **1% por padrão** (clamp 0..100) ou `{ action: set, value }` para nível
  absoluto — é o que o **iOS** manda ao espelhar o botão físico do iPhone
  (`KVO` em `AVAudioSession.outputVolume`). O renderer aplica nos **dois**
  players (`Media.setVolume` + `useBackgroundSound().setVolume`), que é o
  "volume geral" da tela, e devolve `{ status: "ok", value }` (validado por
  `isVolumeResponse`). Sem `step`/`value` válidos a rota responde 400. O
  valor alimenta o StateFlow `ViolinApiClient.volumeLevel` (ponte
  `ViolinState.watchVolume` para o Swift): a tela **Som de fundo** exibe o
  nível com ícone de volume + número (sem `%`) e reage **ao vivo** às teclas
  do celular — antes só a carga de um novo áudio atualizava o número. O
  feedback do Android virou `Volume: N` (o `%%` da string duplicava o símbolo
  depois do `.replace`).
- **Permissions**: as três rotas respondem **403** sem `background_sound`
  (respectivamente `volume`), nem `root`. São as permissions novas em
  `DEVICE_PERMISSIONS` (`src/types/Device.ts`), com rótulo em
  `options.transmission.permission_background_sound` / `permission_volume`.
  No app elas vêm no `ping` e são guardadas por device: a aba fica visível no
  modo Violin (como a de Vídeos Online — sem a permission o módulo mostra o
  aviso amigável de permissão), e a tecla de volume só é **interceptada** com
  `volume`; fora disso ela segue mexendo no volume do próprio aparelho.
- **Blob URLs**: o toque remoto cria a URL do áudio **a cada vez**
  (`helpers/BackgroundSoundPath.ts`, mesma régua do resolver da liturgia) —
  o player revoga a URL ativa em `playFile`/`stop`/`cleanup` (fechar o módulo
  no desktop), então reaproveitar uma cache dava replay de URL **revogada**:
  `play()` rejeitava em silêncio e o som "não funcionava mais" na segunda vez.
- **Som padrão**: o ponteiro é `modules.background_sound.default_id` em
  `user_data` (um por vez) — marcado pelo **checkbox "Som de fundo padrão"**
  no edit do áudio no desktop e exibido como linha "Som padrão: <nome>" no
  painel **Configurações** da ribbon do módulo (reativa ao checkbox). O
  remoto inicia tudo com `POST { action: "play-default" }` — este action é o
  único com resposta (via `requestRenderer`): **idempotente** (padrão já
  tocando → `200` sem reiniciar; pausado no próprio padrão → retoma) e `404`
  com `"Nenhum som padrão configurado"` quando não há ponteiro. O botão
  **Tocar** da guia do módulo, sem faixa carregada, chama a mesma função
  (`playDefaultBackgroundSound`, em `helpers/BackgroundSoundPlayback.ts`) e
  avisa por snackbar quando não há padrão.
- **Fade e ações da guia**: "Parar" e "Tocar/Pausar" do operador são
  `stopWithFade`/`toggleWithFade` do player, que leem a duração configurada
  (`fadeInMs`/`fadeOutMs`) — rodapé e módulo chamam os mesmos; o corte seco é
  `stop(0)`. Os nomes das ações da guia vivem em
  `modules/background_sound/ribbonActions.ts`, usados pelo manifesto e pela tela.
- **Limitações**: o web não tem sinal de "modo clássico" (a aba fica visível;
  no Delphi o player de som de fundo não é o da projeção) e no Android cada
  pressão vale **1 ponto** (tecla é consumida no `dispatchKeyEvent`, uma vez
  por `down`, sem repetição acelerada).

### Apresentador — setas grandes e som padrão

Módulo do controle remoto (web: aba **Apresentador**; app: card em Módulos,
`RemoteTab.Presenter`) pensado para quem está apresentando:

- **Duas teclas grandes em linhas separadas** (setas ‹ ›, ~112 px de altura)
  mandando o **mesmo `POST /api/keyboard` da tela de Atalhos** — o web mantém
  o cooldown de 200 ms da tela de Atalhos; o app espelha o comportamento do
  `AtalhosScreen` (sem cooldown).
- **Rodapé ancorado: "Iniciar som de fundo"** → `POST play-default`
  (idempotente; erro404 com o motivo vira snackbar/toast pelo cliente).

### A aba de slides não é só escuta

A aba Slides do controle remoto é a única tela que dependia **exclusivamente**
do push por SSE. Como o desktop só publica o snapshot canônico quando o
**índice** do slide muda (`useSlides.ts`), uma música parada num slide longo
não republicava nada, e uma página com o stream morto não se recuperava sozinha.

São duas proteções:

1. **Consulta no lugar de espera.** Ao abrir a aba, ao trocar para ela e no
   botão de sincronizar, a tela pergunta `GET /api/song-slides?action=playing-check`
   e hidrata o deck, o slide atual e a sessão. A resposta é validada em runtime
   antes de entrar na tela (é rede) e o deck é limpo quando o desktop diz
   `playing: false`.
2. **A sessão observada é estado separado de `canonicalSelection`.** Aquele
   guarda revisões para ordenar snapshots; o endpoint de consulta não devolve
   `revision` nem `selectionRevision`, e inventar `0/0` faria o cliente
   descartar o próximo snapshot verdadeiro. A sessão da consulta serve só para
   anexar `presentation_session` aos comandos — que é o que o guard do desktop
   exige para não descartá-los.

Com isso, a aba volta a funcionar mesmo com o SSE fora, e voltar a funcionar é
também o caminho de recuperação.

### O bridge SSE do celular se reconecta

O script injetado em `spa.js` abre o `EventSource` que alimenta o
BroadcastChannel da página. O `EventSource` só se refaz sozinho em erro de
**rede**: em erro de **HTTP** (401 de token trocado, 403 de device sem
permissão, 404 do gate de rotas externas) a especificação manda falhar a
conexão em **permanente** — `readyState` CLOSED, sem nova tentativa. Como o
resto do controle remoto é `fetch` avulso, a página continuava "funcionando"
com a aba de slides muda e sem um único aviso.

Por isso o bridge tem `onerror`: em `CLOSED` ele recria a conexão com folga
(1s → 2s → 4s → 8s, teto 15s) e publica o estado em `window.__ljSSEState`
(`connecting` | `open` | `closed`) para uma interface poder avisar o operador.

---

## 🔌 Integração Canva

Dois pontos de entrada, os mesmos dados: **Opções → Integrações** (`AppMenuIntegracoes.vue`,
item novo do menu, acima de Acessibilidade) guarda credenciais e conecta a conta; a
**aba Canva da Biblioteca de Mídia** (`CanvaTab.vue`) navega o conteúdo e projeta.

### OAuth2 + PKCE, tudo no main

Fluxo Authorization Code com PKCE — sem `client_secret` no renderer, sem `fetch`
de terceiros no renderer, sem `connect-src` para a API.

- `electron/main/canva/` — `crypto` (cofre), `store` (arquivo do cofre),
  `auth` (PKCE + troca + refresh + revoke), `callbackServer` (retorno local),
  `api` (REST + validação), `index` (fachada `{ ok, code, message }`).
- **Porta fixa 5530**, rota `/auth/canva` → `http://127.0.0.1:5530/auth/canva`,
  que é a string registrada em _Outside Canva → Redirect URLs_. O servidor só
  existe durante o consentimento e é derrubado em todos os caminhos (sucesso,
  `error`, `timeout`, porta ocupada) — uma porta presa mataria a próxima
  tentativa. O `openExternal` roda **depois do bind**: o redirect tem que cair
  num servidor que já responde.
- `state` (96 bytes, base64url) liga o retorno à tentativa; `code_verifier`
  igual, com `code_challenge = base64url(sha256(verifier))`. Divergiu o
  `state`, o código **não** é trocado.
- Escopos mínimos e leitura: `folder:read design:meta:read profile:read`. O
  portal exige marcar cada um à mão.
- `getAccessToken()` renova 10 min antes de expirar; `disconnect()` revoga a
  **linhagem** do refresh no Canva (é isso que cancela o consentimento) e limpa
  o cofre — falha de rede na revogação não deixa o app preso.

### Cofre (AES-256-GCM)

Client Secret e token nunca passam pelo `contextBridge` e nunca ficam em texto
claro no disco.

- Chave de 32 bytes, gerada na primeira gravação, em `<dados>/storage/canva.key`
  com permissão `0600`. Ciphertext em `<dados>/storage/canva_secrets.json` —
  arquivo **fora** do `user_data`, que é sincronizado entre janelas.
- Formato `v1:<iv>:<tag>:<dados>` (base64). O GCM autentica: payload alterado ou
  chave trocada vira `null`, nunca texto corrompido.
- O main descriptografa **só em memória** para montar o `Authorization: Basic` e
  o `refresh_token`. O renderer só vê `hasCredentials`/`connected`/`profile`.
- `KEYS.OPTIONS.INTEGRATIONS.CANVA.PROFILE` (`options.integrations.canva.profile`)
  é o único pedaço exibível no `user_data`; espelho em `PROFILE_PATH`.

### IPC

`canva:status`, `canva:setCredentials`, `canva:connect`, `canva:disconnect`,
`canva:webLogin`, `canva:webLogout`, `canva:items`, `canva:designUrl`,
`canva:exportPdf` — canal específico, payload validado na fronteira e
**retorno em vez de throw**: o Electron repassa ao renderer só `message`/`stack`,
e aí o código (`EADDRINUSE`, `no_credentials`, `state_mismatch`,
`export_timeout`) sumiria da tela. `canva:exportPdf` fica pendente durante o
job do Canva (até ~1 min) — é a barra de "Exportando…" da aba.

**Prazo cancelável (`canva/http.js`)** — todas as chamadas ao Canva passam por
`comPrazo`, e nunca por `AbortSignal.timeout()`: o timer desse não pode ser
cancelado, ele sobrevive à resposta e dispara depois dela. O poll de exportação
(uma requisição por segundo, até 60) empilharia timers de 15 s que abortam corpos
já lidos — e o undici, fechando um stream que já estava fechado, lança
`ERR_INVALID_STATE` num tick fora do `try/catch` de quem chamou. No helper o prazo
cobre a operação inteira (cabeçalhos e corpo), o timer só morre quando o corpo
acabou de ser lido, e um corpo que o consumidor não leu (status de erro, arquivo
grande demais) é **cancelado** em vez de prender a conexão. O padrão é o mesmo que
`Http.ts` já usa no renderer — `AbortSignal.any` no renderer é outro assunto: lá o
`fetch` é do Chromium.

O único evento é `site:login-wall` (`canva.onLoginWall` no preload) — main →
renderer, quando a projeção pára numa tela de login. Ele é o inverso do invoke
de sempre: não tem payload vindo do operador, só uma URL que o main já
classificou.

### Projetar como: PDF (o default)

`Opções → Integrações → Projetar como` escolhe entre duas rotas. **PDF é o
default** — é a única que não depende de gesto nenhum do Canva.

O caminho é o do FreeShow, adaptado: ele exporta PNG por página e monta um show
próprio; nós exportamos **um PDF** e projetamos pelo `FileProjection` que já
existe — tela cheia, setas, operador e tela de retorno vêm de graça, sem sessão
web do Canva e sem janela nova.

`electron/main/canva/export.js`:

1. `GET /v1/designs/{id}` → `updated_at` (chave do cache);
2. se `<dados>/files/canva/<id>.<ext>` e o `<id>.<ext>.json` ao lado batem → **cache, nenhum job**;
3. `POST /v1/exports {design_id, format:{type:"pdf", export_quality}}` → job;
4. `GET /v1/exports/{jobId}` a cada 1 s, teto de 60 tentativas;
5. baixa para `<dados>/files/canva/<id>.<ext>` e grava o `.json` com `updated_at` e
   a qualidade pedida.

Dois guards de fronteira, porque errar aqui é um canvas em branco na frente da
congregação:

- **`%PDF-`** no começo do arquivo — se o Canva responder uma página de erro,
  nada é gravado (`download_not_pdf`);
- **uma URL só** — PDF é um arquivo; se a API devolver mais (`export_shape`),
  falhamos em vez de projetar só a primeira página em silêncio;

e mais dois, para o download em si:

- **teto de 200 MB** (`download_too_big`), checado no `Content-Length` antes de
  buffer — a URL vem da API, mas ninguém garante o tamanho;
- **timeout de 120 s** no download (o das chamadas de API continua em 30 s):
  30 s derrubavam um deck grande em conexão lenta no meio do culto.

**Escopo:** o export exige `design:content:read` — e ele precisa estar na
lista que a URL de consentimento pede, não só marcada no portal (o portal
define o que o app PODE pedir; o token recebe o que a URL pede). `SCOPES`
carrega os quatro: `folder:read`, `design:content:read`, `design:meta:read`,
`profile:read`. O refresh não amplia escopo, então token emitido **antes** do
fix continua sem ele — e aí:

- `status().requiresReconnect` (`temEscopo(...) === false`) faz a tela
  mostrar `canva.scope_missing` antes do clique, no modo PDF;
- `export.js` devolve `missing_scope` **antes** de criar o job (depois do
  passo do cache — PDF já baixado não gasta escopo);
- token sem campo `scope` → `temEscopo` é `null` e o aviso **não** aparece:
  não sabemos o que o Canva concedeu, o 403 na hora manda.

**Rate limit** do Canva: 75 exports / 5 min e 500 / 24 h por usuário. Com cache
por `updated_at`, um design projetado toda semana gasta um job por edição real.

**Preço:** animação, vídeo e transição do design viram página parada — por isso
é uma opção, não o único caminho. Quem precisa do Canva ao vivo escolhe
"Projeção do canva" na mesma tela; a linha de sessão (login/logout) só aparece
nesse modo, porque o modo PDF não usa cookie nenhum.

#### Qualidade do export

`Opções → Integrações → Qualidade do export (PDF)` escolhe entre `regular`
(**default**) e `pro`. Sem o campo a API assume `regular` em silêncio, então ele
é sempre mandado de propósito (`api.criarExportPdf`).

`pro` pode ser recusado quando o design tem elemento premium que a conta não
pagou — `error.code: license_required`, exatamente o caso que a documentação do
Canva aponta. Aí o `export.js` **refaz o job em `regular`** e devolve
`qualityFallback: true`; a aba Canva avisa por snackbar. Preferimos entregar um
PDF em algo em nada, mas avisamos, porque o operador pediu `pro` e recebeu
outra coisa. Falha que não é de licença (`internal_failure`, …) **não** gera
segunda tentativa: seria só queimar rate limit.

A qualidade pedida entra na **validade do cache** (`meta.exportQuality`):
trocar de `regular` para `pro` não pode continuar servindo o PDF velho. Na meta
fica `qualityUsed` à parte — a pedida decide o cache, a usada explica o que o
operador está vendo.

#### Todas as páginas, e a prova disso

A API exporta **o documento inteiro** quando `pages` não vem no pedido (_"If
`pages` isn't specified, all the pages are exported"_), e o PDF volta como
**um** arquivo — por isso o guardião `export_shape` exige exatamente 1 URL. O
tamanho declarado (`page_count` do `GET /v1/designs`) viaja no payload de
projeção (`pageCount`), e a janela compara com o `doc.numPages` que o pdf.js
abriu de fato: divergindo, o módulo mostra um snackbar (`canva.page_mismatch`).
É a prova em runtime de que o export veio inteiro — em vez de descobrir na hora
de virar a página no culto.

#### Navegação das páginas

O PDF projetado pela **aba Canva** não passa pela playlist da Biblioteca, e
sem isso não havia comando nenhum: a barra do player só aparecia com
`isPlaying && currentItem`, `next()` caía no ramo de playlist (e podia chegar a
`stop()`), e as setas iam parar em `Media.nextSlide()` — slides de música, que
um PDF não tem.

Três correções, todas apoiadas no mesmo `FILE_PROJECTION` que o
`projectFile` já publica:

1. **Adoção** — `adotarProjecaoExterna` (pura, em `FileProjectionPage.ts`)
   decide `limpar` / `ignorar` / `adotar`. Adotar faz o `playback_id` do telão
   virar o `currentPdfPlaybackId` de sempre, e aí barra, contagem e
   Próximo/Anterior valem para ele sem regra paralela. `limpar` distingue
   `action:"clear"` (projeção encerrada, desfaz o id) de "outra mídia assumiu"
   (só some a barra).
2. **Barra do player** — aparece também para o PDF adotado, com o índice em
   **"Página X / Y"** (o `"1 / 1"` da playlist não diz nada com 5 páginas), e o
   botão Próximo apaga na última página em vez de mandar o operador para um
   `stop()`.
3. **Setas** — `_pdfPageStep` (`useMedia.nextSlide/prevSlide`) lê
   `LJ_FILE_PROJECTION`, chama `moverPaginaPdf` (pura) e manda
   `FILE_PROJECTION_PAGE {source:"operator"}`; o clamp de verdade continua
   sendo da janela (`doc.numPages`). O gate em `main-shell.js` ganha
   `{ arquivo: true }`: `_fileProjectionIsActive()` cobre o caso em que
   `modules.media.show` está desligado (PDF projetado sem música).

#### Nitidez

`pdfPageFit` (pura, em `helpers/PdfPageFit.ts`) calcula escala e tamanho do
canvas: o **backing store** sai em `devicePixelRatio` (num telão 4K ou no
Windows com escala de 150 % o browser ampliaria a imagem e borraria a página) e
o **CSS** continua em px de layout (`/ dpr`), senão a página sairia dobrada.
Palco ainda não medido devolve `null` — sem tocar no canvas, porque viewport de
zero só faz o pdf.js reclamar.

#### Selo de cache na lista

O arquivo já fica guardado em `<perfil>/canva/<designId>.<ext>` + `.json` (`paths.canvaDir()`) — o que
faltava era o operador VER isso e conseguir apagar.

- **`canva:cachedPdfs`** devolve `designId → updated_at` de tudo que tem
  **`.pdf` E `.json`** (um download que morreu no meio deixa o meta órfão, e
  meta sem arquivo não é cache de nada). Um IPC por atualização da grade, não
  um por item.
- **O selo só acende se o PDF ainda vale**: `meta.updatedAt === item.updatedAt`
  — exatamente o que o `exportarPdf` checa antes de servir do disco. Editou no
  Canva, o selo some sozinho no próximo carregamento (o `updated_at` vem da
  própria lista desde ago/2024). Sem `updated_at` no item, confia no arquivo.
- **Selo é IRMÃO do card**, não filho: `<button>` dentro de `<button>` é HTML
  inválido, e como irmãos clicar nele não dispara `abrir`. Só no modo **PDF** —
  é o único que consome o cache.
- **Exclusão**: `canva:clearCachedPdf` → `yesno` → apaga `.pdf` + `.json`. O id
  é validado **na fronteira** (IPC) e **de novo** no `limparCachePdf`, porque
  ele vira caminho de arquivo; `nomeSeguro` neutraliza `..` e `/`, então o alvo
  sempre cai em `<perfil>/canva` (`paths.canvaDir()`).

### Conteúdo e projeção (modo "site")

- Listagem: `/v1/folders/{root|id}/items` (raiz, pastas) e `/v1/designs`
  (`ownership=any|owned|shared`) com `continuation` para "Carregar mais".
- **`view_url` é temporário** (JWT com `exp`): o clique em design chama
  `canva:designUrl` para buscar um novo, nunca usa o da lista.
- Design/imagem fecha a mídia antes (`$media.close(true)` +
  `closeProjectionStage()`, a MESMA fila) e abre em
  `ProjectionWindows.openSiteWindow` — mesmo caminho da liturgia. O design
  privado exige a sessão do site na partição; ver **Duas autenticações**.
- Imagem não tem `view_url` própria: abre pelo thumbnail.

#### Toda janela precisa de papel em `FEATURE_ROLE`

O `windowFactory.reconcile` resolve, **feature a feature**, cada janela aberta —
e sem papel o `monitorConfig.resolveFeature` devolve
`status=none, reason=unknown-feature` → `display: null` → a janela é **oculta**
e o Shell avisa "Monitor desconectado" com os três monitores ligados.

Foi o que apagou a tela de **retorno** da projeção de Site: `site_return` era o
único `PROJECTION_TYPE` fora da tabela. A abertura nunca falhava porque
`ProjectionWindows._target` caía no fallback de `retorno` — que é o mesmo papel
(STAGE), então o monitor era o certo; quem quebrava era só a resolução do main,
que é quem decide se a janela fica visível.

- `displayRoles.spec.js` tem um **teste de cobertura**: todo `PROJECTION_TYPE`
  precisa de `roleOfFeature(v) !== null`. Um `PROJECTION_TYPE` novo esquecido
  falha no CI, não no telão. (Quem quiser reproduzir o diagnóstico de campo,
  `monitorConfig.resolveFeature` é quem devolve `status`/`reason` — é ele que
  `displays.resolveFeature(feature)` chama.)

### Loader de projeção de Site

A janela de Site é **externa**: ela só aparece no `did-finish-load`, e no Canva
ainda falta o gesto de apresentação + a espera de os controles sumirem. Sem
cobertura, o operador via a página "chegando" no telão — tela branca, barra de
ferramentas, botão de apresentação — no meio da congregação.

`src/views/SiteLoader.vue` é uma tela da **SPA** (rota `/projection/site_loader`)
com o mesmo fundo da aba _Opções → Geral → Imagem de Fundo_
(`getSetting(MAIN_BACKGROUND_ID)` + `estiloDeFundo`). Vale para **toda**
projeção de Site, não só do Canva, e abre em **cada monitor** (telão e retorno).

**Sem texto.** No centro fica só a marca (`public/logo.png`) com um **anel
girando nas três cores da própria logo** — amarelo `#FBCF02`, azul `#00B8FD` e
preto `#060605`, os mesmos `fill` de `src/assets/img/logo.svg`. A tela vive
alguns segundos no telão e legenda ali seria ruído. O logo é resolvido contra o
**documento** (`new URL("logo.png", document.baseURI)`): um `/logo.png`
absoluto apontaria para a raiz do protocolo, e o handler de `louvorja://` só
serve o host `app`.

```
renderer abre site_loader → site → [site_loader_return → site_return]
renderer chama site-loader:aguardar   ← declara quais janelas existem
main espera cada uma ficar pronta     ← carregada; no Canva, apresentada e sem controles
main manda {pronto:true} para OS DOIS loaders ao mesmo tempo
loaders dão fade (CSS, fade_duration) → main fecha os dois depois do fade
```

- **Quem declara é o renderer**, porque só ele sabe o que abriu: a de retorno
  pode não existir (opção desligada, ou ligada sem monitor). Antes disso o main
  estaria adivinhando, e adivinha errado.
- **"Pronto" não é "carregado"** no Canva: o `setSiteReadyListener` só conta a
  janela depois que `tentarApresentar` resolve — apresentação confirmada **e**
  a espera dos controles decorrida (ver **Apresentação automática**).
- **`_siteProntas`** guarda a prontidão _desde que a janela nasceu_, separado do
  `esperando` do ciclo: o `did-finish-load` pode chegar antes do `aguardar`
  (site em cache) e janela **reutilizada** não recarrega.
- **Ordem de abertura**: a ordem de **criação** nunca foi o problema (o loader é
  aberto antes, com `await`); o de **aparecer** dependia de cada janela pintar, e
  a SPA do app pode pintar DEPOIS da página do Canva — que aí aparecia sozinha
  por alguns milissegundos, na projeção ou no retorno. Três travas:
  1. o loader chama `showOnce()` **dentro da criação**, antes do `loadURL` —
     quando a `windows:open` devolve ao renderer ele já está na tela, e só então
     a janela externa nasce;
  2. ele nasce em `setAlwaysOnTop(true, "screen-saver")` (nível mais alto, acima
     do empate das fullscreen) e a janela externa devolve os loaders ao topo no
     **mesmo turno** do `showInactive` (`_trazerLoadersAoTopo`) — nunca via
     evento, porque dava quadros do Canva por cima antes do empurrão chegar;
  3. **sem flash branco**: a janela nasce com `backgroundColor #000` e o
     `index.html` linka primeiro o `boot.css`, que faz `body { background:#000 }`.
- **Reuso com outra URL recarrega**: `_garantirRota` compara a `route` guardada
  em `_windowMeta` (não o `getURL()` — em hash routing a URL do documento não
  muda) e chama `loadURL`. Sem isso o telão seguia no design anterior. O main usa
  `willLoad(feature, route)` para **não** marcar a janela como pronta enquanto
  ela vai recarregar: marcar cedo fecharia o loader no instante em que ele mal
  apareceu.
- **Fade por CSS** (`transition: opacity`), não `win.setOpacity()`: essa API não
  existe no Linux. Quem fecha é o main, **depois** que o fade cabe inteiro: a
  espera é `max(550, fade_duration + 150)`, senão um fade configurado em 2 s
  seria cortado e o conteúdo de baixo apareceria no meio da animação.
- **Entrada e saída têm o mesmo relógio**: o tempo é o `fade_duration` da
  **Projeção de Fundo** (`modules.background_projection.fade_duration`), o mesmo
  que a música e o vídeo usam dentro da janela de fundo. O loader é a camada de
  transição da projeção de Site nos dois sentidos:
  - **entra**: nasce transparente e só acende depois que o navegador pintou o
    primeiro quadro (`acenderEntrada`, dois `requestAnimationFrame`, com um prazo
    de segurança porque o Chromium **pausa o rAF** de janela encoberta — e o
    loader fica encoberto pela janela de Site boa parte do ciclo; loader que
    nunca acende é pior do que loader que acende sem animar). Como a janela é
    **reaproveitada** entre ciclos, é o `pronto: false` do ciclo novo que religa
    a entrada — sem isso o segundo ciclo mostraria o loader já aceso;
  - **sai**: `_closeSite({ fade: true })` abre os loaders **antes** de fechar,
    fecha `site`/`site_return` **por trás** deles e só então chama
    `siteLoader.aguardar()`. Como não há janela de Site sobrando, o main não
    tem o que esperar: manda o `pronto: true` no mesmo turno. **A ordem é o
    mecanismo inteiro** — loader depois do fechamento viraria um clarão, e sem o
    `aguardar` o loader ficaria preso na frente da congregação.
- **Nem todo encerramento sai com fade**: o gate `if (_siteActive)` de
  `openMediaWindow` fecha na hora — quem entra com fade é a mídia, e ela não
  pode esperar. Sem site no ar, ou sem a porta do loader (web/PWA), também
  fecha direto: loader para fechar o que já não existe é só clarão.
- **Janela de Site que fecha no meio da espera** libera o loader
  (`_siteSumiu`, ligado por `_escutarFechamento`): sem isso ela ficaria presa
  esperando um sinal que não viria, até o timeout de 20 s. A mesma escuta tira a
  janela de `_siteProntas` — janela fechada não é "pronta" para o próximo ciclo.
  Ela troca o ouvinte anterior a cada ciclo: a janela é **reaproveitada** e dez
  projeções acumulariam dez `once("closed")` nela.
- **Um ciclo novo cancela o fechamento que o anterior agendou** (o
  `clearTimeout` fica ANTES do `return` do `pronto: false`): senão o timer do
  ciclo anterior fecharia o loader que acabou de subir, e a projeção apareceria
  sem cobertura nenhuma.
- **Sempre sai**: `LOADER_TIMEOUT_MS = 20000` revela mesmo sem resposta, e
  encerrar a projeção fecha os loaders junto. Se o `aguardar`
  falhar, o renderer fecha na hora — sem IPC não há timeout a acionar.
- Sem papel em `FEATURE_ROLE` o `roleOfFeature` devolve `null` e a janela é
  recusada fora da tela do operador: é por isso que `site_loader` /
  `site_loader_return` entraram na tabela (regra geral e teste de cobertura em
  **Toda janela precisa de papel**, acima).
- Só existe no desktop: no web/PWA não há essa porta, e um loader a mais seria
  um segundo popup na tela do operador.

### CSP

Só `IMG: https://document-export.canva.com https://*.canva.com`
(`config/cspDomains.cjs`). Sem `CONNECT` — a API inteira roda no main.

### Duas autenticações (a confusão de sempre)

O Canva tem **dois** mundos de autenticação e o app usa os dois, separados:

|                    | O que é                                | Onde vive                              | Serve para                                                |
| ------------------ | -------------------------------------- | -------------------------------------- | --------------------------------------------------------- |
| **Token da API**   | OAuth2 + PKCE, `Authorization: Bearer` | cofre `canva_secrets.json`, só no main | `api.canva.com/rest` — listar pastas, designs, `view_url` |
| **Sessão do site** | cookie em `www.canva.com`              | partição `persist:lj-site`             | abrir o design no navegador da projeção                   |

O `view_url` é _“only accessible to the user that made the API request”_: num
design privado, o site cobra a sessão web daquele usuário. **Não existe
endpoint do Canva que troque um access token por um cookie de sessão**, e o
OAuth aconteceu no navegador do sistema — os cookies de lá não são nossos. Por
isso clicar no design caía na tela de login.

**Como resolve:** `Opções → Integrações → Fazer login no Canva`
(`canva:webLogin` → `electron/main/canva/webSession.js`). Abre uma janela
**normal, fora da projeção**, apontando para `www.canva.com/login/`, com
`preload: undefined` e **a mesma `SITE_PARTITION` da janela de URL**. Os cookies
ficam no disco do perfil e valem para a projeção **e** para a tela de retorno
(as duas compartilham a partição).

**A janela não fecha sozinha** — o título manda: _"faça login e feche esta
janela"_. É só quando ela fecha que o app confere.

#### A conferência é por redirecionamento, não por cookie

Primeira versão — e o erro que ela causou:

> contava "cookies de sessão" na partição, descartando só os de analytics
> (`_ga`, `__cf_bm`…). A home **anônima** do Canva já grava **`CDI`, `CL` e
> `_cfuvid`**: o probe devolvia `true` logo na primeira visita, a janela fechou
> sozinha antes de o operador digitar qualquer coisa e o app anunciou
> "sessão ativada". A projeção foi pedir login como sempre.

Agora manda o Canva (`webSession.verificar()`): carregamos
`https://www.canva.com/login/` **oculto na mesma partição** e lemos onde ele
nos deixou depois da cadeia de redirecionamento assentar. Logado, ele **bota
para fora** do `/login/`; não logado, deixa a página de login em pé. Nada de
adivinhar por contagem.

`ehPaginaDeLogin(url)` (em `windowRoute.js`, puro) faz essa classificação — e
usá-la exige `includes`, não `startsWith`: o Canva serve `/<locale>/login`,
e um `startsWith("/login")` classificava aquilo como "já logado" (foi o que
fechou a janela cedo demais).

#### A parede de login na projeção é a verdade absoluta

O selo persistido pode envelhecer (a sessão expira depois). Para isso,
`windowFactory` reporta **cada navegação do frame principal das janelas
externas** ao main (`setSiteNavigationListener` — a factory não conhece o
Canva), e o main aplica `ehPaginaDeLogin`:

- zera `options.integrations.canva.web_session` **na hora**;
- emite `site:login-wall` para as janelas do app (a de projeção não tem
  preload para ouvir);
- `AppMenu.vue` abre `yesno("A projeção caiu na tela de login…")` com atalho
  para a tela de Integrações.

Só na **transição** (não-logado → logado) e só do principal (`site`): o
espelho carrega a MESMA URL, e dois avisos virariam dois alertas para o mesmo
fato.

#### Apresentação automática

O `view_url` abre a página **`VIEWER`** do Canva: o conteúdo aparece, mas o
operador ainda precisa clicar em **"Apresentar em tela cheia"**, no canto
inferior direito, para chegar no ponto da projeção.

O Canva não expõe isso por URL — testado contra a API:

```
/api/design/<jwt>/view     → 303  (existe)
/api/design/<jwt>/present  → 404  (NÃO existe)
/design/<id>/present       → 404
```

e a própria doc diz que os modos (Present full screen, Presenter view,
Autoplay) são escolhidos pelo botão "Present" da interface.

Então o gesto sai por `electron/main/canva/present.js`. Quando a janela externa
dispara `did-finish-load`, o main pergunta se o host é `canva.com` e chama
`canva.tentarApresentar(win)`.

##### Por que `sendInputEvent` e não `.click()`

A primeira versão fazia `executeJavaScript` + `botao.click()`. O log saiu:

```
[canva] modo de apresentação acionado na projeção   (×2 — projeção e retorno)
```

…e **nada mudou na tela**: o evento sintético nasce com `isTrusted: false` e o
Chromium não roda comportamento padrão com ele — a mesma conclusão que o
_pointer nudge_ do `windowFactory.js` documenta para esta janela. O
`requestFullscreen()` do Canva ainda exigiria ativação de usuário.

O desenho ficou: **`executeJavaScript` só LÊ** (estado e coordenadas
normalizadas 0..1) e quem age é o main, pela fila de entrada real.

##### Fluxo

1. **Já é?** `fullscreenElement` não nulo ou a barra já sumiu → sai na hora.
2. **Atalho do SO** — `sendInputEvent keyDown/keyUp 'P'` com os
   modificadores de `ATIVOS_POR_SO`:

   | SO          | modificadores         | atalho           |
   | ----------- | --------------------- | ---------------- |
   | `darwin`    | `alt` + `meta`        | `⌥⌘P`            |
   | `win32`     | `alt` + `control`     | `Ctrl+Alt+P`     |
   | **`linux`** | **`alt` + `control`** | **`Ctrl+Alt+P`** |

   Linux não tem ramo próprio: o bundle do Canva só distingue `"apple"` de
   `"other"` (`__c.Rb()`), então cai junto com o Windows. Fonte: atalho
   oficial (_"Presentation mode: Alt + Ctrl + P"_).

3. **Clique real** só se o estado não mudou — `mouseMove → mouseDown →
mouseUp` na posição lida, `x = round(nx * getContentBounds().width)` (a
   mesma conta do pointer nudge, imune à escala do monitor).
4. Repete de 1,2 s a 12 s enquanto a barra monta.

**Sucesso é estado, não intenção**: só confirma se `fullscreenElement` ficou
não-nulo **ou** o botão _sumiu depois de ter sido visto_ — `entrou()` exige a
transição, porque um primeiro `botao:false` também significa "a barra ainda não
montou". É isso que impede entrar **e sair** do modo duas vezes, e que trocou o
log falso de "acionado" por um log verdadeiro.

##### Depois de entrar: os controles somem ANTES de a tela ser revelada

A barra de apresentação do Canva some por **inatividade de ponteiro**, e o
relógio dessa inatividade só anda depois que o site vê um evento de ponteiro.
O gesto que acabou de entrar na apresentação **foi um ponteiro** (o clique no
botão), então o ciclo recomeça ali mesmo — e sem mexer de novo a tela seria
revelada com a barra ainda visível.

Por isso `tentarApresentar` só devolve `true` depois de:

1. um `mouseMove` para o **centro** (`getContentBounds()/2`; centro, porque a
   barra fica nas bordas e passar por ela abriria menu ou tooltip);
2. `ESPERA_CONTROLES_MS = 3000` de espera.

É o **segundo** empurrão desta janela. O de `windowFactory.js` roda no
`did-finish-load`, antes de qualquer apresentação, e serve só para o site
enxergar um ponteiro pela primeira vez; este roda **depois** do gesto. A espera
é fixa, sem detecção por DOM, e vira `opts.esperaControles` para os testes
ajustarem — `false` não espera nem empurra nada.

Foi essa espera que ligou o loader ao gesto: sem ela, o fade revelaria a barra
recém-aberta e o operador veria a tela "se arrumando" na frente da congregação.

**Filtros do candidato** (errar o clique é pior que não clicar):

1. **Rótulo** — `aria-label`, `title`, `data-testid`, `aria-labelledby`
   resolvido, texto ou o `[aria-label]` do filho, em PT ou EN;
2. **Posição** — metade de baixo **e** metade direita; entre os que sobram,
   vence o mais próximo do canto (o "?" da ponta não fala de apresentação);
3. **Recusa** — em `fullscreenElement` não se toca nada.

É melhor esforço e é honesto quando falha: o script devolve
`{fullscreen, botao, candidatos, x, y}` e o log sai como
`[canva] apresentação não confirmada — fullscreen=…, botao=…, candidatos=…`,
com o que a página realmente mostrou — nada aqui derruba a abertura.

As funções são puras e serializadas num IIFE (`SCRIPT` — `String(fn)` não
carrega as auxiliares), então os filtros são exercitados num DOM de teste com o
**HTML real do botão da Canva** como fixture, enquanto o main roda o mesmo
código no renderer. O gancho é o `setSiteReadyListener` da factory, então o
**espelho** (`site_return`) também recebe o gesto.

Detalhes:

- O selo mostra **"Sessão ativa como {nome}"**, com o nome do perfil do OAuth
  (gravado ao conectar — a mesma conta que a projeção usa). Sem nome, cai em
  "Sessão ativa" em vez de renderizar `"como "` vazio.
- Ao lado do login existe **"Sair do Canva"** (`canva:webLogout` →
  `webSession.sairDoSite`): apaga os cookies de `canva.com` na partição e zera
  o selo. É distinto do **"Desconectar"**, que revoga o token da API no Canva.
  O apagar é escopado em `canva.com` de propósito (em duas camadas,
  `clearStorageData({origin})` + remoção cookie a cookie): a partição é
  compartilhada com os Sites da liturgia, e uma limpeza genérica derrubaria um
  enquete que não tem nada a ver com o Canva.
- O login pode ser refeito quantas vezes precisar; a janela nunca é a de
  projeção, então ninguém digita senha no telão.
- A aba Canva mostra o aviso "Ative em Opções → Integrações" enquanto
  `webSession === false`, para o operador não descobrir o problema só no culto.
- Se a conferência responder `web_login_failed`, o login **não** pegou — a
  mensagem manda o operador logar de novo e fechar a janela.

### Telemetria do Site/Canva

Tudo sai por `Telemetry.track` (PostHog), que é **opt-out** (`Opções →
options.telemetry`) e **não roda em dev** — sem `VITE_POSTHOG_KEY` o `track` é
no-op, então a prova é o teste unitário, não o console.

| Grupo                | Eventos                                                                                                                                                                                                                            | Onde                               |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| **Site (universal)** | `site_projected {source, ok, has_loader, has_return, duration_ms, reason?}`                                                                                                                                                        | `ProjectionWindows.openSiteWindow` |
| **Integrações**      | `canva_credentials_saved/_failed`, `canva_connected/_failed`, `canva_disconnected`, `canva_web_login_succeeded/_failed`, `canva_web_logged_out`, `canva_project_as_changed`, `canva_export_quality_changed`, `canva_scope_missing` | `AppMenuIntegracoes.vue`           |
| **Aba Canva**        | `canva_tab_opened`, `canva_designs_loaded/_load_failed`, `canva_project_requested{mode, via?}`, `canva_export_completed`, `canva_site_link_failed`                                                                                 | `CanvaTab.vue`                     |
| **Apresentação**     | `canva_site_presented {presented, loader_ms}`                                                                                                                                                                                      | `SiteLoader.vue`                   |

Três decisões que o desenho inteiro carrega:

- **`source` é obrigatório.** `openSiteWindow(url, "liturgy" | "canva")` — um
  evento só para "quantos sites foram projetados", sem somar dois. A falha do
  `designUrl` (que nunca chega ao `openSiteWindow`) tem evento próprio:
  `canva_site_link_failed`.
- **`via: "url"` marca o único caminho sem API.** O link colado no topo da aba
  Canva pula `designUrl` e o export e vai direto ao `openSiteWindow`; só ele
  envia `via`, para separar do clique na lista. Nada de URL no payload — só o
  marcador.
- **`apresentou` vem do main pelo `site-loader:pronto`.** Abrir a janela não
  garante nada — o design pode ficar no `VIEWER` sem nunca virar apresentação.
  `null` (sem gesto a fazer, como um Site de liturgia) não vira evento de Canva.

**Privacidade — nada que identifique o arquivo:** sem `design_id`, sem título,
sem URL, sem JWT, sem cookie, sem credencial. `reason` é sempre **código**
(`missing_scope`, `export_failed`, `canva_401`), nunca `message`, porque a
mensagem do Canva pode carregar URL ou HTML — há teste afirmando isso.

E já havia um vazamento: `projection_window_opened` mandava `route` como a URL
inteira. O `view_url` do Canva é JWT, e o `SENSITIVE_QUERY` só redige
**query** (`?token=`), não o **path** (`/api/design/<jwt>/view`). Por isso
existe `Telemetry.routeForTelemetry()`: rota interna da SPA vai inteira, URL
externa vira **só o host**.

### Limites conhecidos

- Miniatura é ~595×335; imagem ampliada na tela cheia fica mole. Se o Canva
  passar a exigir autenticação na URL do thumbnail, entra um proxy
  (`canva:thumbnail`, main faz o fetch com o Bearer) — hoje não foi preciso.
- A porta 5530 precisa estar livre e registrada no portal; ocupada, o conectar
  falha com `EADDRINUSE` legível em vez de travar.
- Sem `client_secret` não existe fluxo: no portal é _Generate secret_.
- Web/PWA não conecta (não há processo main para o retorno) — a aba avisa.

---

## 🗂 Estrutura de Diretórios

```
src/
├── components/              # Componentes reutilizáveis globais
│   ├── CategoryManagerDialog.vue  # Diálogo de categorias (compartilhado)
│   ├── OverlayRenderer.vue        # Sobreposições sobre a projeção
│   ├── Slide.vue                  # Renderizador de slides
│   ├── StartupCheckDialog.vue     # Verificação inicial + download de coletâneas/bíblia
│   └── format-fields/             # Campos de formatação (FieldColor, FieldFont, etc.)
├── composables/             # Composables Vue reativos
│   ├── useBackgroundTasks.ts       # Singleton — tarefas em segundo plano (ShellTools)
│   ├── useSyncManager.ts           # Downloads de coletâneas/bíblia + scan de integridade
│   ├── useMedia.ts                 # Player de áudio/vídeo/youtube
│   ├── useProjectionState.ts       # Estado da projeção
│   ├── useSlideStyle.ts            # Estilos de slides
│   ├── useBroadcastListener.ts     # Listener BroadcastChannel c/ cleanup
│   ├── useBroadcastSender.ts       # Envio BroadcastChannel
│   └── useFileProjection.ts        # Barra de controle de projeção
├── constants/
│   ├── Bible.ts              # Constantes da Bíblia
│   ├── Colors.ts             # Paleta de cores
│   ├── DbTables.ts           # Nomes das tabelas do IndexedDB
│   ├── FileTypes.ts          # Constantes de extensões (IMAGE_EXT, AUDIO_EXT, VIDEO_EXT)
│   ├── ImageFileExts.ts      # Re-export de IMAGE_EXT (compatibilidade legada)
│   ├── Projection.ts         # Constantes de projeção
│   └── UserDataKeys.ts       # Chaves de user_data
├── types/
│   ├── Database.ts           # DbConfig, BundleProgress
│   └── Music.ts              # Playlist, PlaylistSong
├── helpers/                  # Utilitários
│   ├── Broadcast.ts / BroadcastTypes.ts
│   ├── IndexedDB.ts
│   ├── Database.ts
│   ├── BundleInstaller.ts
│   ├── BibleBundleInstaller.ts
│   ├── FilePicker.ts
│   ├── SettingsStorage.ts
│   ├── Snackbar.ts           # Snackbar global (suporta action opcional)
│   └── ...
├── modules/                  # 37 módulos do sistema
│   ├── announcements/        # Slides de anúncios para projeção
│   ├── background_projection/    # Projeção de fundo
│   ├── background_sound/         # Música de fundo
│   ├── libras/                   # Tradução Libras (VLibras)
│   ├── liturgy/                  # Planejador de culto
│   ├── media_library/            # Biblioteca de mídia
│   ├── musics/                   # Lista de músicas + sistema de playlists
│   │   ├── composables/
│   │   │   ├── usePlaylists.ts           # CRUD de playlists com persistência
│   │   │   └── usePlaylistPlayback.ts    # Controle de reprodução sequencial
│   │   └── components/
│   │       ├── Index.vue                 # Layout two-columns (playlist panel + songs)
│   │       ├── PlaylistPanel.vue         # Painel esquerdo: criar/renomear/excluir playlists
│   │       └── PlaylistSongs.vue         # Painel direito: músicas da playlist + play
│   ├── overlay/                  # Sobreposições customizáveis (id interno: overlay)
│   ├── scheduled_items/          # Itens agendados por categoria/data
│   └── ...
├── views/                    # Rotas de projeção / shell
│   ├── Main.vue              # Shell principal (/)
│   ├── Popup.vue             # Janela popup para módulos
│   ├── Projection.vue        # Projeção fullscreen (monitor 2)
│   ├── ProjectionReturn.vue  # Stage display
│   ├── AnnouncementsProjection.vue  # Projeção de anúncios
│   ├── Obs.vue               # Captura OBS (slides)
│   ├── ObsBible.vue          # Captura OBS (versículos)
│   ├── Operator.vue          # Grade de slides (operador)
│   ├── Clock.vue             # Relógio fullscreen
│   └── ...
└── router/                   # Vue Router (hash + history)
```

---

## 🔧 Comandos

```bash
npm run dev                  # Web/PWA → http://localhost:5002
npm run build                # Build produção
npm run electron:dev         # Desktop (Electron)
npm run electron:build       # Build instalável
npm run typecheck            # TypeScript
npm run validate:manifests   # Valida manifest.ts de módulos
npm run lint                 # ESLint
npm run test                 # Vitest
npm run test:e2e             # Playwright
```

---

## 📦 Dependências principais

- Vue 3.5 + Composition API
- Reka UI ^2.x
- Pinia 3
- Vue Router 5
- Vue I18n 11
- TypeScript 6
- Vite 7
- Electron 41
- idb (IndexedDB)
- pdfjs-dist
- jszip
- fuse.js
- basic-ftp
- vitest + Playwright

---

## 👷 Adaptador Web/Desktop

```js
// src/helpers/Platform.js
export default {
  isDesktop: typeof window !== "undefined" && !!window.louvorjaApi,
  api: typeof window !== "undefined" ? window.louvorjaApi : null,
};
```

`window.louvorjaApi` é exposto pelo `preload.cjs` via `contextBridge`. Helpers com comportamento diferente entre web e desktop verificam `Platform.isDesktop`.

---

## 🚀 Fluxo de Boot

```mermaid
sequenceDiagram
    participant main as main.js
    participant idb as IndexedDB.init()
    participant i18n as createI18nInstance
    participant mm as ModuleManager.init
    participant app as app.mount()
    participant hk as Hotkeys.init()

    main->>idb: cria tabelas se necessário
    main->>i18n: carrega traduções
    main->>mm: registra manifests compactos
    mm-->>main: traduções completas ficam lazy por módulo
    main->>app: monta Vue app
    app-->>main: montado
    main->>hk: registra atalhos
```

---

## 🔧 Build e Bundling

Vite 7 com `manualChunks` para separar vendor chunks:

- `vendor-vue`: Vue 3 + Vue Router + Pinia + Vue I18n
- `vendor-i18n`: vue-i18n
- `vendor-fuse`: fuse.js

**Empacotamento desktop** (`electron-builder.yml`): Windows NSIS; **macOS gera
dmg + zip para x64 e arm64 (Intel e Apple Silicon)** — os dois arquitetos são
anexados à release pelo workflow `.github/workflows/release.yml`; Linux
AppImage/deb/rpm.

Aliases em `vite.config.js`:

| Alias         | Resolve           |
| ------------- | ----------------- |
| `@`           | `src/`            |
| `@helpers`    | `src/helpers/`    |
| `@modules`    | `src/modules/`    |
| `@components` | `src/components/` |
| `@constants`  | `src/constants/`  |
| `@store`      | `src/store/`      |
| `@views`      | `src/views/`      |

---

## 📐 Convenções de Código

### `ICONS.*` — sempre, nunca o nome do ícone solto

Ícones de componentes e manifestos **devem** usar as constantes de `src/config/Icons.ts`:

```ts
import { ICONS } from "@/config/Icons";

// ✅ Correto
icon: ICONS.PLAYER.PLAY;

// ❌ Errado — nome solto
icon: "player-play-filled";
```

Sem exceção. Quando o app trocou o acervo MDI pelo Tabler, os 354 nomes do
`Icons.ts` mudaram de uma vez; um nome escrito direto num template teria
sobrevivido como ícone órfão, sem erro no console. `Icons.spec.ts` trava isso.

O desenho vem do pacote `@tabler/icons-vue`, registrado em
`src/components/ui/tablerIcons.ts` com um import nomeado por ícone usado — é o
que mantém os 6250 do pacote fora do bundle. Só as marcas do projeto, que o
Tabler não tem, seguem como arquivo em `src/assets/icons/`; o teste falha se
alguém largar ali um SVG que o pacote já oferece.

### `KEYS.*` — UserData/AppData nunca com string literal

Toda leitura/escrita em `$userdata.get/set` e `$appdata.get/set` **deve** usar
as constantes de `src/constants/UserDataKeys.ts`:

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
via `KEYS.<GROUP>.<KEY>` no código.

---

## 📚 Referências

- `src/helpers/BroadcastTypes.ts` — Contratos e payloads do BroadcastChannel
- `docs/adr/0002-vue-router-version.md` — Vue Router 5
- `docs/adr/0003-modules-core-flat.md` — Sem diretório `modules/core/`

## 📦 Pacote da liturgia (`.llja`)

Exportar Liturgia gera um ZIP com a liturgia que está **na tela** e os arquivos
que ela usa, para montar o culto num computador e abrir em outro:

```text
manifest.json   { format: "louvorja-liturgy-package", version: 1, exportedAt, appVersion, liturgy, files[] }
liturgy.json    { name, color?, items }
files/
  liturgy/<ref-ou-item>/<nome>               arquivos dos itens do tipo arquivo (sempre)
  media/<id>/<nome>                          Biblioteca de Mídia usada (opção, marcada)
  background-sound/<id>/<nome>               Som de Fundo usado (opção, marcada)
  background-projection/<id>/<nome>          Projeção de Fundo usada (opção, marcada)
```

Cada entrada de `files[]` diz a origem (`source`) e o registro de origem
(`sourceId`); os itens continuam com o `ref_id` antigo e a importação troca pelo
novo. Binários vão sem compressão, JSONs comprimidos. O ZIP é montado e lido em
streaming com `@zip.js/zip.js` (ZIP64 acima de 4 GB), então o limite é de
produto, não de memória: 5 GB por pacote no desktop e 500 MB no navegador, com
2000 arquivos no máximo. A importação confere o MIME compatível com a extensão
e conta os bytes reais de cada entrada (zip bomb).

| Parte                                                       | Arquivo                                  |
| ----------------------------------------------------------- | ---------------------------------------- |
| Montar e ler o ZIP, travas (caminho, tamanho, versão)       | `src/modules/liturgy/package/format.ts`  |
| Juntar os arquivos para exportar                            | `src/modules/liturgy/package/collect.ts` |
| Gravar nas bibliotecas ao importar, com `rollback()`        | `src/modules/liturgy/package/install.ts` |
| `.llja` do LouvorJA Classic (`liturgia.json` + `arquivos/`) | `src/modules/liturgy/package/classic.ts` |

Na importação, imagem/vídeo/áudio/PDF de item de arquivo vira **um** registro na
Biblioteca de Mídia e o item passa a ser da biblioteca; `.slja` continua item de
arquivo (`liturgy.files`). Tudo entra na categoria "Importados" (id fixo
`importados`, reaproveitada; importar o mesmo pacote de novo não duplica os
arquivos das bibliotecas, comparando o conteúdo). No desktop o arquivo é copiado
para o acervo e o registro guarda só o caminho relativo; no navegador os bytes
ficam no IndexedDB como `Blob`.
Referência que não veio e não existe aqui é limpa e avisada. Links do YouTube
entram em Vídeos Online sem duplicar e o download respeita a opção automática.
A liturgia é gravada por último; se falhar, o que entrou nas bibliotecas é
apagado. A importação aceita ainda o `.json` antigo, o `.json` da semana e o
`.ja` do Classic. `.llja` é registrado no sistema (duplo clique, arrastar).

### Bibliotecas no navegador: OPFS

Quando o navegador tem **OPFS** (Origin Private File System) e o Service Worker
está controlando a página, os bytes das bibliotecas web saem do IndexedDB e vão
para `louvorja/<pasta>/<id>/<arquivo>` no OPFS. O registro guarda metadados +
`path: "opfs:..."`, como o desktop guarda o caminho relativo do acervo. O limite
de produto passa a ser 5 GB (efetivo pela cota do navegador). Sem OPFS ou sem
Service Worker, o app mantém o modelo anterior (Blob no IndexedDB, 500 MB).

O Service Worker (`public/opfs-sw.js`) serve `<base>__opfs/<pasta>/<id>/<arquivo>`
com `Range`, `Content-Length` e MIME por extensão; é o que permite `<video>`
fazer seek e PDF paginar sem `objectURL`. `Path.media()` reconhece `opfs:`.

No `npm run dev`, que declara `VITE_TARGET=web`, o Vite serve `opfs-dev-sw.js`: um
worker só com essa rota, sem o cache do Workbox, para o desenvolvimento guardar e
servir arquivos como o PWA publicado (inclusive o reparo de vídeo). O Vite sem
`web` declarado — o dos testes E2E — continua sem worker, com `blob:`.

A migração dos Blobs antigos é automática depois do Service Worker assumir:
copia para o OPFS, confere o tamanho, troca o registro e apaga `data`. O
progresso aparece em **Processos em segundo plano**, com botão de cancelar;
cancelar preserva o que já foi migrado e a próxima abertura continua. Falhas
deixam o registro antigo e são tentadas de novo.

O backup usa streaming (`zip.js`) e inclui os arquivos OPFS em `opfs/<caminho>`
além das tabelas. A importação grava os arquivos em staging, preserva o antigo
em rollback, troca no fim e limpa o que não tem mais registro. Se falhar, devolve
tabelas e arquivos antigos. Backups v1/v2 continuam aceitos pelo caminho antigo
(JSZip).
