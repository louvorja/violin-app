# Item do culto: liturgia e programa sem duplicação

A **liturgia** (módulo `liturgy`) e o **programa** do Modo apresentação
(`presentation_mode`) descrevem a mesma coisa — os itens de um culto — com
propósitos diferentes. A liturgia é a lista do dia da semana, com o formato
herdado do Delphi (`.ja`). O programa é o culto de uma data, organizado em
**blocos** e itens soltos, com o que a operação ao vivo precisa a mais
(versículo, pasta, momento, "muda toda semana").

Este documento registra como os dois compartilham uma base em vez de manter
cópias paralelas, e o que continua sendo decisão de arquitetura.

## Ponto de partida

O programa já carrega o item da liturgia inteiro em `ProgramItem.liturgyItem`
e executa pelo `executeItem` da liturgia. (O campo já se chamou `source`;
documentos antigos são migrados na leitura por `program/normalize.ts`.) A
duplicação estava em volta disso:

| Repetido                                 | Onde                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Classificar o item (o que ele projeta)   | `kindFromLiturgy` no programa; `iconForItem` em `helpers/Liturgy.ts`                           |
| Tipo pela extensão do arquivo            | `kindFromPath` no programa                                                                     |
| Detectar link do YouTube                 | programa, `useLiturgyExecution`, `helpers/Liturgy.ts`                                          |
| Montar um item com os padrões do formato | `newItem` no programa, `DEFAULT_FORM` e `$liturgy.add` na liturgia                             |
| Lista de tipos                           | `ProgramItemKind` repetia os tipos da liturgia                                                 |
| Execução                                 | o programa monta itens novos para Canva, arquivo e PDF e toca música por fora do `executeItem` |
| Horários                                 | `liturgy/agenda.ts` (âncoras HH:MM) e `program/time.ts` (minutos, previsão de atraso)          |
| Armazenamento                            | liturgias salvas por dia × modelos de culto e programas por data                               |

## Decisão

**A liturgia é a fonte da verdade do item; o programa estende.** O
`LiturgyItem` continua sendo o formato gravado — UserData por dia da semana,
`liturgy.library` no DocStore e o `.ja` não mudam. O programa acrescenta o
que é dele (`bible`, `children`, `folder`, `fill`, `subtitle`, `plannedMinutes`)
sem uma segunda tabela de tipos, padrões, validação ou construtor de item.

Três formas de interface foram comparadas:

- **Mínima** — três entradas: descrever o item, montar a agenda e executar
  com um adaptador que o programa preenche antes do despacho padrão.
- **Extensível** — um registro de tipos: cada tipo declara ícone, caminhos e
  execução; o programa registra uma camada por cima e guarda extras num
  `ext` livre.
- **Caso comum** — montar o item e classificá-lo, movidos para a liturgia,
  sem mudar execução, agenda nem tipos.

Escolha: o **caso comum agora** e a **execução da mínima em seguida**. O
registro de tipos só se paga quando liturgia e programa forem um módulo só;
antes disso, ele obriga a mudar o formato gravado (o `.ja` descartaria o
`ext`) sem ganho imediato.

## Etapa 1 — o item

`src/modules/liturgy/item.ts`, puro, sem Vue nem Pinia:

```ts
newItem(tipo, campos?)  // item completo com os padrões do formato; id novo se faltar
kindOf(item)            // o que o item projeta: LiturgyItemKind
kindOfPath(path)        // o que um arquivo projeta, pela extensão
isYoutube(url)
KIND_ICONS              // tabela única de ícones (liturgia + programa)
DEFAULT_COLOR           // #00004F, usado por liturgia e programa
```

`LiturgyItemKind` fica em `src/types/Liturgy.ts`, e `ProgramItemKind` passa
a ser `LiturgyItemKind | "moment" | "folder"`. `program/kinds.ts` só reexporta
`KIND_ICONS` e mantém `FILE_KINDS`/`isFileKind`.

### Ajustes de paridade entre os dois

- **O item de origem é preservado.** Editar arquivo, Bíblia, vídeo on-line ou
  anotação no diálogo do programa mantém o `liturgyItem` inteiro (cor, overlay
  vinculado, `ref_id`, seleção de anúncios…), atualizando só o que o formulário
  mudou. Imagem, vídeo, áudio e apresentação usam o mesmo seletor de arquivo do
  tipo `file`; o tipo continua sendo derivado da extensão.
- **Anúncios.** Os sub-itens do programa são a seleção/ordem de projeção: a
  importação segue `anuncios_ids` (e sincroniza a lista), reordenar/remover
  filhos no programa atualiza `anuncios_ids`, e `executeAnnouncements` respeita
  a ordem do array. O sub-item clicado define o índice inicial.
- **Agenda.** `ProgramBlock` e `ProgramItem` aceitam `time`/`time_mode`
  opcionais, equivalentes às âncoras do bloco/item da liturgia. O primeiro
  horário manual vindo da liturgia vira o `plannedStart` do programa; os
  demais ficam como âncora do bloco/item. O relógio do programa respeita as
  âncoras (inclusive a previsão de término), e salvar o programa como liturgia
  devolve o horário do bloco e a âncora manual do item. A agenda e o `checked`
  da liturgia não são copiados para dentro do `liturgyItem` do programa.
- **Escolher depois = pendência.** Música da liturgia com `escolha` (ou sem
  `id_music`) não tem conteúdo: vira `fill` na importação, conta como pendência
  no programa e o modelo de culto a guarda vazia para a próxima semana.
- **Concluído.** `doneIds` é estado ao vivo da sessão do programa (item no ar,
  pulados, previsão) e não é gravado no documento; `checked` é a marcação por
  dia do módulo Liturgia. São coisas diferentes de propósito: importar descarta
  o `checked` da liturgia e exportar não grava `doneIds`.
- **Salvar programa como liturgia.** Momento vira seus arquivos (e anúncios
  referenciados) como itens executáveis; pasta vira `ARQUIVO` com `subtipo:
  "dir"`; pendência vazia vira anotação; os demais tipos saem com o
  `liturgyItem` preservado.

## Etapa 2 — a execução

```ts
useItemExecution(adapter?).execute(item, { musicMode?, startAt? })
  → "projected" | "skipped" | "failed"
```

A ordem fica fixa num lugar só, em `src/modules/liturgy/itemExecution.ts`
(`executeWithAdapter`, puro) e exposta por
`src/modules/liturgy/composables/useItemExecution.ts`:

1. recolhe o overlay vinculado do item anterior se este assume o telão;
2. pergunta ao adaptador, que pode reescrever o item, dizer que já tratou
   (`{ handled: resultado }`) ou abortar (`null`);
3. despacha pelo `tipo` no motor da liturgia;
4. se projetou, ativa o overlay vinculado deste item.

A liturgia usa sem adaptador (`useLiturgyExecution.executeItem` continua como
atalho, agora devolvendo o resultado); `executeAnnouncements` também continua.
O programa (`useProgramExecution`) vira um adaptador:

- música no palco com a versão escolhida (minimizada; versão em aberto usa a
  escolhida na hora ou o override do topo);
- Canva com o `view_url` renovado antes de abrir o site;
- arquivo local na nuvem baixado antes e PowerPoint convertido para PDF;
- Bíblia criada no programa vira item `BIBLIA` e segue pelo mesmo motor.

Nesses caminhos o item original — com `linked_overlay_id`, `ref_id`, cor —
agora chega ao despacho em vez de virar um item novo sem vínculo. Assim o
**overlay vinculado a um item de Canva, arquivo ou música passa a ser ativado**
quando o item vai pelo programa, e o resultado de `execute` informa se o item
foi projetado, pulado ou falhou.

## Etapa 3 — blocos unificados e diálogo compartilhado

- **Um array misto, a ordem é a verdade.** Em liturgia e programa o documento
  guarda `entries: Array<CultoBloco<T> | T>` (`src/types/Worship.ts`): blocos são
  objetos próprios (`kind: "block"`, `label`, `time`/`time_mode`, `cor` e
  `items`) e itens soltos ficam diretamente no array. A liturgia deixou de ter
  `BLOCO` como tipo de item; os dois módulos aceitam item sem bloco.
- **Agenda e relógio percorrem `entries` na ordem**: âncora do bloco, itens do
  bloco em continuação automática, itens soltos no ponto do array
  (`agendaEntriesParaPersistir`/`prepararAgendaEntries` na liturgia e
  `program/time.ts` no programa).
- **Legado continua legível**: liturgias antigas com itens `tipo: "bloco"` +
  `blocoId` são normalizadas por `liturgy/entries.ts`; `.ja` agrupa os itens
  seguintes de cada categoria no bloco; JSON da biblioteca, `.llja`, semana do
  Classic, DocStore/UserData e programas antigos com `sessions` são aceitos na
  leitura e gravados no formato novo. `normalizeProgram` também aceita
  `sessions` e migra para `entries`.
- **Um só diálogo de item**: `WorshipItemDialog.vue` é usado pela liturgia e
  pelo Modo apresentação (`ProgramItemDialog.vue` vira um wrapper). O select de
  bloco oferece os blocos + “Sem bloco”; o programa oferece todos os tipos da
  liturgia (menos o antigo `BLOCO`) mais `moment` e `folder`. `ARQUIVO`
  continua guardando o caminho em `dir`; `MEDIA_LIBRARY` continua referenciando
  a Biblioteca de Mídia por `ref_id`. Música usa o mesmo `escolha` de
  “escolher na hora do culto” nos dois. Campos próprios do programa
  (`subtitle`, `fill`, filhos de momento, pasta) entram pelo slot
  `#program-fields` do mesmo diálogo.
- **Bloco editado pelo mesmo diálogo**: `WorshipBlockDialog.vue` cuida de
  nome, horário e cor nos dois módulos, substituindo o antigo formulário de
  item `BLOCO` e o diálogo de sessão do programa. No modelo, UI e textos o
  programa fala em **bloco** (`ProgramBlock`, `blockStarts`, `blockDialogOpen`…);
  os documentos antigos com `sessions` continuam legíveis na leitura.
- **Vídeo on-line no programa**: o wrapper do diálogo carrega a mesma lista de
  Meus Vídeos Online + coletânea usada pela liturgia, então o seletor de vídeo
  on-line e o salvamento em Meus Vídeos funcionam igual nos dois.

## Etapa 4 — formulário, validação e paridade

- **Um só controlador de formulário e salvamento.** O estado e as regras do
  item vivem em `src/modules/liturgy/composables/useWorshipItemForm.ts` e em
  `src/modules/liturgy/itemForm.ts` (puro). A liturgia (`useLiturgyItems`) e o
  programa (`ProgramItemDialog.vue` + `program/itemForm.ts`) usam o mesmo
  `setFormField`, `onTypeChange`, `onMusicChange`, `onScheduledCategoryChange`,
  `setMusicChoice`, `resetForm`, `validate` e `buildItem`. O programa só
  mapeia os campos próprios (`moment`, `folder`, `subtitle`, `fill`, `children`,
  pasta) e guarda o resultado em `ProgramItem.liturgyItem`. O catálogo de
  músicas (catálogo + personalizadas) também é carregado pelo mesmo
  `loadWorshipMusics` (`src/modules/liturgy/musics.ts`).
- **Validação única e mais rigorosa na liturgia.** Antes o programa tinha
  `validateProgramForm` exigindo o que a liturgia deixava passar; agora
  `validateWorshipItemForm` é a regra dos dois e `validateProgramForm` delega
  para ela. Todo item precisa apontar para algo executável:
  - nome, salvo itens agendados, Bíblia e pasta (o título pode ser derivado);
  - `ARQUIVO`: caminho em `dir`; `folder`: pasta em `dir`;
  - `VIDEO_ONLINE`: URL `http(s)://`;
  - `MUSICA`: música selecionada ou “escolher na hora” marcado;
  - `BIBLIA`: trecho escolhido; `ITENS_AGENDADOS`: categoria; `UTILITY`: módulo.

  O programa já era mais rigoroso porque o item precisa chegar à execução e à
  verificação de prontidão (`useReadiness`): arquivo sem caminho, vídeo sem URL
  ou música sem seleção não têm como ir ao ar. Ao unificar usando a liturgia
  como base, essas mesmas regras passaram a valer também na liturgia, em vez
  de o programa afrouxar. O título automático do tipo, a inferência de Hora
  pelo título e a limpeza de campos por tipo agora também são os mesmos nos
  dois formulários.
- **Cor padrão única.** `DEFAULT_COLOR = "#00004F"` vive em
  `src/modules/liturgy/item.ts`; `newItem`, `DEFAULT_FORM`, `$liturgy.add` e o
  diálogo do programa usam o mesmo valor (antes `newItem` usava `#4F0000`).
- **Uma tabela de ícones.** `KIND_ICONS` em `item.ts` é a única tabela;
  `iconForItem` (liturgia, painel lateral e controle remoto) e o programa
  (`program/kinds.ts`) leem dela. `CREATABLE_KINDS`, obsoleto, foi removido.
- **Cor do bloco no programa.** `WorshipBlockDialog.vue` oferece a cor também
  no programa; `useProgramEditing.onSaveBlock` grava `cor` no `ProgramBlock`.
  `ProgramPanel.vue` aplica a cor em tom claro como a liturgia: cabeçalho com
  `color-mix` 10% sobre a superfície, bordas 22% e itens do bloco com 7% de
  fundo (com ajuste para o tema escuro). A importação/roundtrip já preservava
  `cor`; agora ela é editável e visível.
- **Arraste bidirecional na liturgia.** Raiz e itens de blocos usam o mesmo
  grupo (`liturgy-items`); o grupo dos blocos rejeita um bloco arrastado
  (`data-liturgy-block="true"`), então um bloco não entra em outro, mas pode
  ser reordenado na raiz. Itens podem ir da raiz para qualquer bloco, de um
  bloco para outro e de um bloco para a raiz. `src/modules/liturgy/reorder.ts`
  reconcilia os eventos do `vuedraggable` (`applyLiturgyRootDrag` e
  `applyLiturgyBlockDrag`) sem duplicar nem perder itens, e a timeline mantém
  a versão já reconciliada entre os dois eventos do mesmo arraste. O painel
  do programa segue o mesmo desenho (`program/reorder.ts`).

## Para decidir junto (fase 2)

1. **Um módulo só.** Liturgia e programa como um módulo profundo: o bloco e os
   extras do programa viram campos opcionais do item. As etapas 1 a 4 já
   recebem `LiturgyItem`, então nenhum chamador delas muda.
2. **Agenda.** Âncoras HH:MM da liturgia e minutos com previsão de atraso do
   programa são modelos diferentes. Unificar antes do item 1 daria um módulo
   raso.
3. **Armazenamento e a pasta da igreja.** O programa grava no DocStore e,
   com uma pasta da igreja escolhida (uma pasta sincronizada pela nuvem, como o
   OneDrive), também lá, conferindo se outro computador alterou o arquivo. Para
   a liturgia ganhar o mesmo, a lista do dia precisa sair das preferências
   (UserData) para um documento próprio — uma migração de dados, que não volta
   atrás. O modo nativo continua o padrão; a pasta seria opcional.
