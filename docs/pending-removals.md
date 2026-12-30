# Tarefas pendentes de remoção

Registro das compatibilidades e artefatos temporários que já podem ter data
para sair. Cada item guarda **quando entrou**, **quando revisar/remover** e o
que precisa ser apagado junto. Ao concluir um item, apague a seção e os
comentários `TODO` que apontam para ela.

| ID | Tarefa | Introduzida em | Previsão de remoção | Estado |
| --- | --- | --- | --- | --- |
| `LITURGY_LIBRARY_V1` | Backup da biblioteca anterior aos documentos unificados | `2.0.2-beta.1` (2026-12-29) | `2.0.4` — revisar em 2027-06-29; nunca antes de dois releases estáveis após `2.0.2` | Ativa |

## `LITURGY_LIBRARY_V1` — backup da biblioteca legada

### O que é

A tabela/coleção `liturgy.library.v1` recebe uma cópia dos documentos antigos
de `liturgy.library` (`LiturgyLibraryItem` com `items` e sem `kind`) antes de a
migração reescrevê-los no formato unificado. Ela **não é lida em runtime**:
existe só como rede de rollback da primeira migração para os documentos
unificados. Depois que a migração de versões antigas não for mais necessária,
ela também não é mais necessária.

### Onde aparece

- `src/constants/DbTables.ts` — constante `LITURGY_LIBRARY_V1` (com `TODO`).
- `src/helpers/WorshipDocs.ts` — `BACKUP_TABLE` e o `putMany(BACKUP_TABLE, ...)`
  da migração (com `TODO`).
- `src/helpers/__tests__/WorshipDocs.spec.ts` — asserção do backup em
  `liturgy.library.v1` / `DB_TABLE.LITURGY_LIBRARY_V1`.
- `docs/item-do-culto.md` — seção "Armazenamento unificado" cita o backup.
- `docs/architecture.md` — árvore de tabelas cita `liturgy.library.v1`.

### Pré-requisito

Só remover junto com (ou depois de) a saída da migração legada de
`liturgy.library.items` / dias no UserData / `presentation_mode.programs` /
`presentation_mode.models`. Enquanto uma instalação antiga ainda puder rodar
essa migração, o backup precisa existir.

### Para remover

1. Apagar `LITURGY_LIBRARY_V1` de `DB_TABLE`.
2. Apagar `BACKUP_TABLE` e o bloco que grava o backup em `WorshipDocs.initWorshipDocs`.
3. Remover os testes e referências ao backup em `WorshipDocs.spec.ts`.
4. Atualizar `docs/item-do-culto.md` e `docs/architecture.md`.
5. Opcionalmente limpar os resíduos já gravados nos perfis existentes:
   arquivo `<perfil>/library/liturgy.library.v1.json` no desktop e a object
   store `liturgy.library.v1` no IndexedDB (remover from `DB_TABLE` impede
   novos bancos de criá-la, mas não apaga a store de bancos existentes).
6. Apagar os `TODO` que apontam para esta seção e remover a linha/esta seção
   de `docs/pending-removals.md` quando não houver mais itens.

## Modelo para novas entradas

```md
| `ID_DA_TAREFA` | Descrição curta | `versão` (data) | `versão` — revisar em AAAA-MM-DD | Ativa |
```
