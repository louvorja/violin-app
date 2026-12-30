# Contrato de trabalho para agentes

Leia este arquivo antes de alterar o LouvorJA. Ele é o contexto operacional curto e atual para humanos e agentes com pouca janela de contexto.

## Fonte de verdade

Em caso de conflito, siga esta ordem:

1. Código, tipos e `package.json` atuais.
2. `docs/architecture.md`.
3. A documentação específica da tarefa em `docs/`.
4. `CLAUDE.md`, que preserva detalhes e histórico, mas não prevalece sobre os itens acima.

## Mapa atual

- Renderer: Vue 3, TypeScript progressivo e **Pinia 3**. O Pinia é instalado em `src/main.js`; os stores ficam em `src/stores/`.
- Produtos: web/PWA e desktop Electron já implementado. Não trate Electron como uma migração futura.
- Módulos: `src/modules/<id>/manifest.ts` exporta `module` e, opcionalmente, `contextualPages`; `index.ts` registra o runtime. `src/types/Module.ts` é o contrato e `src/config/modules/index.ts` descobre manifests.
- Dados remotos: use `src/helpers/Http.ts` e `src/helpers/Database.ts`; eles concentram timeout, cache e fallback. Não introduza `fetch` avulso para dados do produto. Vale para o renderer: no processo main não existe `Http.ts`, e lá o `fetch` do Node é aceito com timeout e validação de fronteira no próprio módulo (ex.: `electron/main/canva/`).
- Documentos do culto: liturgias salvas (`kind: "liturgy"`), dias da semana (`kind: "day"`), programas (`kind: "program"`) e modelos (`kind: "model"`) moram todos na mesma coleção `liturgy.library`, com o mesmo item único (`WorshipItem`/`LiturgyItem`) e `entries: CultoEntry[]`. O dia ativo e `current_liturgy_id` continuam no UserData; `checked` só vive em `DayDoc`. Origens antigas (`liturgy.library.items`, dias no UserData, `presentation_mode.programs`/`models`) são migradas uma vez na inicialização (`src/helpers/WorshipDocs.ts`), com backup em `liturgy.library.v1`. A pasta da igreja (`programas/AAAA-MM-DD.json`, `modelos/<slug>.json`) continua no formato `version: 1`; a conversão fica na fronteira (`program/legacyFile.ts`).
- Estado e preferências: use `AppData`/`UserData` e as chaves de `src/constants/UserDataKeys.ts`; não crie chaves literais novas. Exceção: segredo de terceiro não entra no `user_data` (que é sincronizado entre janelas) — vai para um arquivo próprio do `userStore`, cifrado.
- Janelas: envie eventos semânticos por `Broadcast`; não acople componentes a `BroadcastChannel` diretamente.
- Armazenamento desktop: `paths.dataDir()` é o perfil privado fixo em `<appData>/LouvorJA Violin/profile`, com IndexedDB em `.electron/`. Acervo em `paths.mediaDir()` e vídeos em `paths.videosDir()` têm pastas configuráveis independentes; mudanças são aplicadas no próximo boot por cópia verificada, preservando a origem. `storageAccess` permite um escritor por pasta e desativa a limpeza geral e automática de acervo compartilhado; a exclusão manual de downloads selecionados continua disponível ao escritor ativo, com confirmação. Padrões de acervo comum: `%PUBLIC%/Documents/LouvorJA Violin/Acervo` no Windows, `/Users/Shared/LouvorJA Violin/Acervo` no macOS e `/var/lib/louvorja-violin/acervo` no Linux (Windows individual/AppImage quando configurado e acessível). Sem fallback silencioso para Documentos particulares. Vídeos em `<pasta de vídeos do sistema>/LouvorJA Violin` e temporários em `<perfil>/temp/`. Quem já usava o app mantém acervo e vídeos em `<dados>/files` e `<dados>/Videos`, como escolha própria; só o perfil é copiado. Pasta antiga sem acesso ou cópia com falha abre um perfil provisório (`<appData>/LouvorJA Violin/fallback`) com aviso, sem publicar nada. Classic é fonte opcional somente de leitura. As bibliotecas do app guardam os arquivos em `<acervo>/media-library/<id>/`, `background-projection/<id>/`, `background-sound/<id>/` e `liturgy-files/<id>/`, com metadados e caminho relativo no IndexedDB; no web os bytes ficam no OPFS com `path: "opfs:..."` (5 GB quando OPFS + Service Worker estão ativos; sem eles, IDB com 500 MB) e o desktop aceita até 5 GB por arquivo/pacote. A migração dos Blobs web antigos para o OPFS é automática. O backup inclui os arquivos OPFS em streaming. Não grave dados pessoais no acervo.

## Guardrails de alteração

- Preserve mudanças não relacionadas já presentes no worktree.
- Valide entradas e respostas de fronteira antes de usá-las. Para novos formatos de dados, defina um tipo, valide em runtime quando vier de rede/IPC/arquivo e mantenha um fallback seguro.
- No Electron, exponha uma operação IPC específica e tipada. Não amplie APIs genéricas de canal/argumentos nem passe dados não confiáveis ao processo principal.
- Variáveis `VITE_*` chegam ao renderer: nunca ponha segredos de provedor, tokens de IA ou credenciais nelas.
- Movimento: quatro famílias de tokens — `--lj-transition-*` (cor, opacidade), `--lj-motion-*` (mola, só em `transform`, na entrada), `--lj-exit-*` (saída) e `--lj-reflow-*` (layout). Amplitude de entrada em `--lj-enter-*`; conteúdo que troca no mesmo lugar usa a classe `lj-page-in`, com a direção do contexto (`useNavDirection`); camada modal cresce a partir do clique (`applyMotionOrigin`). Sem tempo, curva ou amplitude escritos à mão, sem fade sobre o vazio, sem reajustar `--lj-ease`, sem mola na projeção. Antes de animar uma tela nova, veja a tabela "Onde cada animação fica". Regras e armadilhas em `docs/design-system.md` ("Animações e Transições"); `src/__tests__/Motion.spec.ts` trava o contrato.
- Não entregue conteúdo externo ou gerado por modelo a `v-html`. Uma futura integração de IA deve ter gateway no servidor, saída estruturada validada, ferramentas mínimas e confirmação humana para ações destrutivas.

## Verificação mínima

Execute, conforme o escopo:

```bash
npm run validate:agent-context
npm run validate:manifests
npm run typecheck
npm test
npm run lint
```

`validate:agent-context` protege este contrato contra documentação obsoleta. Atualize-o no mesmo change quando uma decisão arquitetural aqui mudar de fato.
