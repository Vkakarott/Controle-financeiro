# Handoff da sessão

Redesenho do Controle-financeiro: painel financeiro pessoal conversacional (app web + MCP), com cadastro público e dados separados por usuário.
Branch local: `feat/redesign-phase-0`; publicada no `origin` até `a4dada0` (os commits seguintes são locais).

## Estado atual (22/11/2026)

- Concluídos: fase 0, domínio (1.1 a 1.9), banco e serviços (1.10 a 1.16), painel (1.17 a 1.22), MCP com token pessoal, limite de tentativas do login, painel no celular (cartões), as correções de quatro revisões e, em 22/11, as três rodadas da revisão do Codex sobre o limite do login (terminadas em GO) o banco de produção na Neon e o cadastro público com isolamento de dados por usuário. O chat interno, que chegou a ser implementado em 22/11, foi removido a pedido do dono e não é escopo.
- Último commit de código: `9ef76b1` (testes do `optionalMoney`). A branch foi publicada no `origin` em 22/11 até `a4dada0`; os commits seguintes são locais até nova revisão.
- 542 testes passando (Vitest, unitários e de integração), lint sem erros (1 aviso antigo em `src/components/ui/chart.tsx`), `tsc` e `npm run build` limpos.
- Migrações, estado conferido no banco (a pasta `prisma/migrations` tem 7):
  - **`finance` local:** as 7 aplicadas. A `multi_user` foi aplicada em 22/11 à noite com `prisma migrate deploy`, depois de backup em `~/Documents/backups/finance_pre-multi-user_20261122-213437.dump`. O banco tinha 1 usuário e nenhuma linha nas tabelas de domínio; depois dela, 11 tabelas têm `userId`, o índice `User_single_owner_key` não existe mais e `prisma migrate diff` contra o `schema.prisma` não mostra diferença.
  - **Neon (projeto `controle-financeiro`):** 6 aplicadas em 22/11; `multi_user` **não** foi aplicada (o dono ainda não autorizou). Não reconferido depois disso.
  - **`finance_test` local:** as 7 aplicadas (a suíte aplica sozinha).
  - As migrações do chat (`chat_usage`, `chat_enabled`, `chat_hold`) nunca foram aplicadas no `finance` nem na Neon, e não existem mais na pasta.
  - O código atual não funciona contra um banco sem a `multi_user`: funciona no `finance` local, não na Neon.
- Não feito, por depender do dono: aplicar `multi_user` na Neon, OAuth do MCP, publicação (domínio HTTPS) e provedor de e-mail (verificação e recuperação de senha).

## O que foi feito

**Fase 0 (0.1 a 0.8)**
- Código legado removido (rotas de API, `src/pages`, componentes antigos, nodemailer, yup e outros).
- Atualização para Next 16, React 19, Prisma 7 (`@prisma/adapter-pg`, client em `src/generated/prisma`), ESLint 9, TypeScript 5.9.
- Vitest configurado, com regra de lint que mantém `src/domain` puro (sem Prisma, Next, React nem relógio).
- Logger (pino) e validação de variáveis de ambiente (zod); `.env.example`.
- Schema reduzido a `User` com migração-base; helper de banco de teste (`DATABASE_URL_TEST`, nome deve terminar em `_test`).
- Auth sem log de credenciais, com `proxy.ts` protegendo tudo menos `/signin` e `/api/auth/*`. Na época era restrita a um único dono, com o script `seed:owner`; isso mudou em 22/11 (ver "Cadastro público e dados por usuário").

**Domínio puro (1.1 a 1.9), em `src/domain`**
- `money`, `date`, `invoice-period`, `types`, `validation`, `balance`, `invoice-summary`, `coverage`, `upcoming`, `recurrence`, `installments`, `projection`.
- 187 testes ao fim desta etapa.

**Banco e serviços (1.10 a 1.16), em `src/server`**
- **1.10** Schema completo (`Settings`, `Category`, `Invoice`, `Income`, `Expense`, `Reservation`, `RecurringTemplate`, `InstallmentPlan`, `BalanceAdjustment`, `LedgerEvent`) com constraints em SQL: valores > 0, coerência de pago/recebido, `availableFrom <= dueDate`, `invoiceStartDay` de 1 a 28, `Settings` com linha única.
- **1.11** `runCommand` (assinatura atual: `runCommand(db, { key, command, params }, fn)`): grava o evento do ledger e a mudança na mesma transação; falha de domínio desfaz tudo e volta como `Result`; a mesma chave devolve o resultado guardado (`replayed: true`). `runMaintenance` para trabalho do sistema, sem chave, que só registra evento quando algo mudou.
- **1.12** Despesas: criar, editar, excluir (lógico, libera reservas), pagar (consome reservas; liberação futura exige `force`). Mudar o vencimento não troca a fatura; só `invoiceId` explícito troca.
- **1.13** Entradas: criar, editar, excluir, receber.
- **1.14** Reservas (reservar e liberar), saldo inicial (`setOpeningBalance`), ajuste de saldo real (`adjustRealBalance`) e dia de início da fatura (`setInvoiceStartDay`).
- **1.15** `ensureInvoices(today)`: cria as faturas que faltam até a que contém hoje e materializa recorrentes e parcelas na fatura atual e nas criadas agora. Não há passo de "fechar": o status é derivado.
- **1.16** `getDashboard(today)`: saldos, visão "em trânsito", histórico de todas as faturas, opções do seletor, detalhe da fatura escolhida, próximos vencimentos e projeção. Só lê; chamar `ensureInvoices` antes.

**Após 1.16**
- Serviços de categorias (criar, renomear, excluir), modelos recorrentes e planos de parcelas (criar, editar, excluir), todos via `runCommand`.
- `today()` em `src/server/clock.ts`: data de hoje no fuso `America/Sao_Paulo`, independente do fuso do servidor. É o único ponto em que o servidor lê o relógio para o domínio.

**Correções da revisão do Codex (1.10 a 1.16 e serviços seguintes)**
- `ensureInvoices` que falha (ex.: `date_too_far`) desfaz todas as faturas criadas no caminho; `runMaintenance` agora recebe `Result` e faz rollback como `runCommand`.
- Editar o valor de uma despesa para abaixo do total das reservas ativas é recusado (`amount_below_reserved`).
- Ajuste de saldo com data anterior ao saldo inicial é recusado (`adjustment_before_opening`); antes era aceito e ignorado no cálculo.
- Lançamento gerado por recorrência ou parcela não muda de fatura (ver decisões).
- `getDashboard` lê tudo numa transação `REPEATABLE READ` (um único snapshot).
- `runCommand(db, { key, command, params }, fn)`: o evento guarda o comando e o hash SHA-256 dos parâmetros (JSON canônico). Mesma chave com outro comando ou outros parâmetros responde `idempotency_key_reused` e não grava nada.
- Nome de categoria único sem diferenciar maiúsculas também no banco: índice único em `lower(name)`, só no SQL da migração `category_name_ci` (o Prisma não expressa índice de expressão; o `@unique` saiu do schema).

**Painel (1.17 a 1.22), em `src/app/(app)`, `src/components` e `src/server/forms`**
- **1.17** Layout autenticado com navegação e "Sair"; `loadPanel(db, today)` (`ensureInvoices` e depois `getDashboard`; se `ensureInvoices` falhar, mostra o que existe com um aviso); primeiro acesso pede o saldo inicial; cartões de saldo real, reservado e livre.
- **1.18** "Em trânsito" (aberta + fechadas com pendências), seletor de fatura (`/?fatura=<id>`), detalhe com despesas e entradas, e `/faturas` com o histórico de todas as faturas.
- **1.19** Despesas e entradas: criar, editar, excluir, pagar (com "pagar antes da liberação") e receber.
- **1.20** Reservar e liberar por despesa, "Ajustar saldo real" e "Próximos vencimentos" (10 primeiros).
- **1.21** `/categorias`, `/recorrentes` e `/parcelamentos` (criar, editar, excluir).
- **1.22** Projeção do saldo (gráfico de barras e tabela) e `/configuracoes` (dia de início da fatura; saldo inicial só para leitura).
- Cada formulário é uma Server Action: `act()` (sessão + `revalidatePath`) chama `perform()` (chave, parser, serviço, mensagem). Parsers puros e testados em `src/server/forms`.
- Verificado no navegador contra o `finance_test` (dono de teste, `next start`): criar despesa, reserva recusada por saldo livre, reservar, pagar (reserva consumida), tema claro e escuro, gráfico com tooltip.
- 351 testes passando.

**MCP com token pessoal, em `src/mcp`, `src/app/api/mcp` e `src/server/auth/access-tokens.ts`**
- Endpoint `POST /api/mcp` (Streamable HTTP, sem sessão, respostas JSON), autenticado por `Authorization: Bearer <token>`. O `proxy` deixa a rota passar sem sessão; o token não abre as páginas.
- Tokens pessoais na tabela `AccessToken`: só o SHA-256 é guardado; o segredo (`cfp_…`) aparece uma vez. Desde 22/11 cada token pertence a um usuário: `npm run token -- create <e-mail> "<nome>"`, `list <e-mail>` e `revoke <e-mail> <id>`.
- 29 ferramentas. Leitura: `get_summary`, `list_invoices`, `get_invoice`, `get_upcoming`, `get_projection`, `search_entries` e `list_registry`. Escrita: criar, editar, excluir, pagar e receber lançamentos; reservar e liberar; saldo inicial, ajuste de saldo e dia de início; categorias, recorrências e parcelamentos.
- Resolução de nomes (`src/domain/name-match.ts`, `src/server/services/lookup.ts`): sem acentos, maiúsculas, espaços ou hífens ("wifi" acha "Wi-Fi"). Nome exato vence; senão todas as palavras precisam aparecer. Ambiguidade devolve candidatos com id e não grava nada.
- Verificado ponta a ponta com `next start` contra o `finance_test`: 401 sem token, `initialize`, `tools/list` e `get_summary` com token.
- 384 testes passando.

Conectar no Claude Code (com o app publicado em HTTPS ou rodando localmente):

```bash
npm run token -- create <e-mail> "Claude Code"      # copie o token mostrado
claude mcp add --transport http financeiro https://<host>/api/mcp --header "Authorization: Bearer <token>"
```

**Correções da segunda revisão do Codex (até `a17e7b7`)**
- Pagamento e recebimento com data depois de hoje são recusados (`future_paid_at`, `future_received_at`); os campos de data do painel têm `max` = hoje.
- Cada ação e cada página do painel exigem a sessão de um usuário que existe agora, não só uma sessão qualquer (hoje em `sessionUser`; na época, `isOwnerSession`).
- Ajuste de saldo com data passada mede a diferença contra o saldo **naquele dia** (`realBalanceOn`), não contra o saldo atual. Data futura é recusada (`future_adjustment_date`).
- Recorrência: o formulário esconde prioridade e liberação quando o tipo é Entrada; tipo ausente ou desconhecido é recusado (`invalid_kind`).
- Menus "Ações" têm rótulo acessível com o nome do item ("Ações de Wi-Fi", texto só para leitor de tela).
- Regra de renovação da chave do formulário extraída para `nextOperation` e testada; envio duplo testado ponta a ponta no servidor (o mesmo envio em paralelo grava uma vez).
- O Vitest passou a aceitar `*.test.tsx`.
- 402 testes passando.

**Correções da revisão do Codex do MCP (`deeadbf` a `9c95137`, registradas em `605c122`)**
- Erro inesperado numa ferramenta MCP vai completo para o log e chega ao cliente como mensagem genérica (`internal_error`); antes o SDK repassava a mensagem do Prisma, com caminho de arquivo e trecho de código. O guarda vale para toda ferramenta registrada (`src/mcp/guard.ts`).
- Valores limitados ao `Int` do banco (até R$ 21.474.836,47, `amount_too_large`), na leitura do texto e no domínio; parcelas e meses até 999, dias de liberação até 365.
- Na época, um único dono garantido pelo banco (migração `single_owner`). Substituído em 22/11 pelo isolamento por usuário.
- Serviços separados em corpo de comando (`xxxCommand`) e envoltório (`xxx`). As ferramentas MCP abrem uma só transação que pega o lock, confere replay, resolve nomes e executa o corpo. Nada muda entre achar "Wi-Fi" e pagá-lo (teste de corrida em `serialized-resolution.int.test.ts`).
- `release_reservations` numa transação só (tudo ou nada), com replay.
- Mesmo `operationId` com outros argumentos é recusado.
- Referência com id e nome que não batem é recusada (`reference_conflict`); filtros de fatura e de pendência valem também para busca por id.
- Saldo inicial com data futura é recusado (`future_opening_date`).
- 416 testes passando.

**Limite de tentativas do login (`4dbfb0a`), em `src/server/auth`**
- Tabela `LoginThrottle` (migração `login_throttle`), uma linha por chave: `account:<e-mail normalizado>` ou `ip:<endereço>`. Fica no Postgres, então vale para todas as instâncias.
- Cada tentativa é contada **antes** de conferir a senha, num único `INSERT … ON CONFLICT DO UPDATE` atômico: requisições em paralelo, em qualquer instância, não passam do limite (teste com 10 em paralelo).
- Conta: 5 tentativas em 15 min, depois 15 min bloqueada. Endereço: 20 em 15 min, depois 1 h. Bloqueio não é estendido por novas tentativas; ao expirar, a contagem recomeça.
- Login certo zera os dois contadores e apaga linhas paradas há mais de um dia.
- Resposta do bloqueio e origem do IP foram alteradas em 22/11; ver o bloco seguinte.

**Correções da revisão do Codex sobre o limite do login (22/11)**
- `08e189b` — bloqueio indistinguível de senha errada: o `authorize` devolve `null` nos dois casos (`clientVisibleUser`), então o cliente recebe sempre `error=CredentialsSignin&code=credentials` e a tela mostra só "E-mail ou senha incorretos.". A classe `TooManyAttempts`, o código `too_many_attempts` e `src/lib/sign-in-codes.ts` foram removidos.
- `a753afd` — `TRUSTED_PROXY_HOPS` (validada em `src/server/env.ts`, inteiro de 0 a 10, padrão 0) diz quantos proxies na frente do app escrevem o `x-forwarded-for`. Com 0 o cabeçalho é ignorado e todos os clientes usam a chave `ip:unknown`. Com N, vale a N-ésima entrada contando da direita, e só se for um IP válido (`node:net`); senão, `unknown`. O `x-real-ip` deixou de ser lido.
- Verificado ponta a ponta com `next start` contra o `finance_test`, sem `TRUSTED_PROXY_HOPS` (antes da rodada 2): 5 senhas erradas com `x-forwarded-for` forjado e diferente a cada vez criaram só as chaves `ip:unknown` e `account:…`; a 6ª tentativa foi recusada e o corpo da resposta foi idêntico, byte a byte, ao da senha errada.

**Rodada 2 da revisão do Codex sobre o limite do login (22/11)**
- `4589eec` — custo igual: a tentativa bloqueada (por conta ou por endereço) agora faz a mesma consulta do usuário e o mesmo `bcrypt.compare` de uma senha errada, e descarta o resultado; continua recusada. Teste com spy no `bcrypt.compare`.
- `7ab32f6` — log único: toda recusa (senha errada, entrada malformada, limite por conta ou por endereço) grava só `Sign-in refused`, sem campos. O `verifyCredentials` não registra mais nada. Não há contador de bloqueios.

**Rodada 3 da revisão do Codex sobre o limite do login (22/11)**
- GO, informado pelo dono, sobre o HEAD `1f37dfe`. Cobre os commits da rodada 2: `4589eec` (custo igual no bloqueio), `7ab32f6` (log único) e `1f37dfe` (este arquivo).
- Histórico: a rodada 1 apontou os dois achados médios corrigidos em `08e189b` e `a753afd`; a rodada 2 deu NO-GO em `67c8ff1` pelos achados de timing e de logs.

**Banco de produção na Neon (22/11)**
- Projeto Neon novo `controle-financeiro`, id `wild-dew-63561159`: organização "Vitor", região `aws-us-east-1`, Postgres 17, plano free. Criado pelo MCP da Neon.
- Conferido vazio antes de aplicar. `npx prisma migrate deploy` aplicou as 6 migrações; `migrate status` responde "Database schema is up to date!". Não houve reset, `db push` nem seed. A tabela `User` está vazia.
- **O outro projeto Neon da conta é do app de transcrição e não deve ser usado por este projeto.** Em 22/11 o `.env.neon` apontava para ele por engano; só houve leitura (status e contagem de tabelas) e nada foi aplicado lá.
- A URL de conexão fica só em `.env.neon`, na raiz, coberto pelo `.gitignore` (`.env*`). Não registrar URL, host nem senha neste arquivo.
- O `prisma migrate` deve usar a conexão direta (sem `-pooler` no host), via `DIRECT_URL`; a `DATABASE_URL` do app pode ser a pooled. No `.env.neon` está só a pooled; o deploy de 22/11 derivou a direta na hora.
- No `finance` local, as 4 migrações que faltavam **naquele momento** (`category_name_ci`, `access_tokens`, `single_owner` e `login_throttle`) foram aplicadas em 22/11, com backup prévio em `~/Documents/backups/finance_pre-migrate_20261122-180149.dump`. Com isso ele ficou com 6 migrações. A `multi_user`, criada depois, não está entre elas; foi aplicada nesse banco mais tarde, em 22/11 à noite.

**Cadastro público e dados por usuário (22/11)**
- `cd62c99` — desenho (seção "Desenho: cadastro público e vários usuários").
- `80a6b87` — isolamento e migração, juntos porque um não passa nos testes sem o outro:
  - Migração `20261122000000_multi_user`: `userId` nas 11 tabelas de domínio, preenchido com o único usuário existente; remove `User_single_owner_key`; `Settings` passa a ter uma linha por usuário; unicidades e a regra de faturas sem sobreposição passam a ser por usuário (esta usa a extensão `btree_gist`); as ligações entre tabelas viram chaves compostas (`userId`, id). Nada é apagado. Com dados e um número de usuários diferente de 1, ela para com erro e não altera nada.
  - `src/server/db/user-db.ts`: `forUser(prisma, userId)`. Todos os serviços, o painel e as ferramentas do MCP recebem esse cliente (`UserDb`); o cliente comum não é aceito pelo compilador.
  - `src/app/current-user.ts`: páginas e ações obtêm o usuário da sessão e o cliente dele num lugar só. O MCP usa o usuário dono do token (`verifyAccessToken` devolve `userId`). O cabeçalho do app mostra o nome do usuário.
  - `prisma migrate diff` entre o banco de teste migrado e o `schema.prisma` não mostra diferença.
- `88b28ee` — `proxy`: `/signup` liberado para visitante sem sessão, como `/signin`; com sessão, redireciona para o painel.
- `6e943b2` — cadastro: página `/signup`, ação `src/app/actions/sign-up.ts` e serviço `src/server/auth/sign-up.ts`. Limites: 5 cadastros por endereço e 3 tentativas por e-mail a cada hora, com bloqueio de 1 hora, em chaves `signup-ip:` e `signup-account:` do `LoginThrottle`. A conta é criada por um único `INSERT … ON CONFLICT DO NOTHING`, então uma conta existente nunca é tocada. O cadastro não inicia sessão.
- `47a740d` — testes de isolamento com dois usuários: serviços (14 comandos com ids alheios, todos recusados como não encontrado e sem alterar nada do outro), leitura, painel, configurações, ajustes, chaves de idempotência, faturas, fila de comandos, ferramentas do MCP e endpoint do MCP com um token por usuário.
- Outros testes novos: o cliente com escopo (`user-db.test.ts`, `user-db.int.test.ts`, que também confere que a lista de tabelas com escopo é exatamente a das tabelas com coluna `userId`), a migração aplicada a um banco descartável com os dados de hoje (`multi-user-migration.int.test.ts`), cadastro e tokens por usuário.
- Verificado com `next start` contra o `finance_test`: cadastro de duas contas pela página; cadastro repetido do mesmo e-mail recebe a mesma mensagem e não troca a senha (a senha nova não entra); senha curta mostra o erro; cada conta vê só a própria categoria em `/categorias`; `/signup` com sessão redireciona.
- 542 testes passando.

**Correções da revisão do Codex no multiusuário (22/11)**
- `d39490b` — achado médio 1 do multiusuário: endereço desconhecido (`TRUSTED_PROXY_HOPS=0`, ou cabeçalho inválido) não tem mais limite por endereço no login; vale só o limite por conta. Antes, 20 tentativas de uma pessoa bloqueavam o login de todos por 1 hora. No cadastro, o endereço desconhecido passou a usar um teto compartilhado de 100 por hora no lugar dos 5 (retirado depois em `6ddc379`). O log avisa uma vez por processo: "Client address unknown: per-address limits are relaxed. Behind a proxy, set TRUSTED_PROXY_HOPS."
- `a57b13f` — achado médio 2: isolamento com duas contas nas páginas e nas server actions reais (só o cookie de sessão e a conexão do banco são substituídos). Formulários com ids da outra conta são recusados como "não encontrado" e não alteram nada dela; os mesmos formulários funcionam para a dona; nenhuma página mostra nomes ou ids da outra conta. Com isso o isolamento está testado em serviços, páginas, server actions, ferramentas do MCP e endpoint do MCP com tokens.
- `2255cc3` — o banco descartável do teste de migração passa a ter o nome derivado do banco de teste.

**Revisão completa do Codex (NO-GO em `1c5add8`): cadastro com endereço desconhecido (22/11)**
- `6ddc379` — P3: o cadastro não conta mais nada na chave compartilhada do endereço desconhecido. Antes havia um teto de 100 por hora dividido entre todos, que uma pessoa esgotava. Com endereço desconhecido vale só o limite por e-mail (3 tentativas por hora), com o aviso único no log. Com `TRUSTED_PROXY_HOPS` definida, continua 5 cadastros por endereço por hora.

**Chat interno removido a pedido do dono (22/11)**
- Um chat dentro do app (página `/chat`, conversa com o Claude pela API da Anthropic) foi implementado em 22/11 a partir de um pedido repassado ao agente e do item "Chat integrado" que constava em "Próxima etapa" deste arquivo. O dono informou depois que nunca pediu esse chat. **Ele foi removido e não é escopo do projeto.** Não reimplementar sem pedido explícito do dono.
- A remoção é um commit novo, sem `git revert` e sem reescrever o histórico. Os commits do chat continuam no histórico da branch: `d94a3ec`, `bff1bb3`, `09fab6c`, `edcb6d9`, `15d3ae3`, `a46c279`, `2f3cc80`, `4ee015e`, `18fb750`, `941504c`, `8f44f69`, `6f3abf1`, `726845b`, `43cf057`, `400d68c`, `05cfd04` e `f60d5fb`.
- Saiu: `src/chat/`, a página `/chat` e o link no menu, `src/app/actions/chat.ts`, `src/components/chat/`, `src/server/auth/chat-access.ts`, `scripts/chat-access.ts` e os scripts `chat:*`, os modelos `ChatUsage` e `ChatHold` e o campo `User.chatEnabled`, as variáveis `ANTHROPIC_API_KEY` e `CHAT_*`, a dependência `@anthropic-ai/sdk` e as migrações `chat_usage`, `chat_enabled` e `chat_hold`.
- As três migrações do chat só tinham sido aplicadas em bancos de teste (`finance_test` e um banco de teste temporário), nunca no `finance` nem na Neon (conferido no `finance` em 22/11: nenhuma delas consta em `_prisma_migrations`); por isso foram apagadas da pasta em vez de desfeitas por outra migração. **Um banco de teste que as tenha recebido precisa ser recriado** (as tabelas do chat ficariam nele e os testes falham).
- Ficou: o cadastro multiusuário, a migração `multi_user`, o isolamento por usuário e `src/mcp/in-memory.ts` (usado pelos testes do MCP). O MCP externo com token pessoal não mudou.
- Nenhuma chamada paga à API da Anthropic chegou a ser feita: o chat nunca rodou com chave válida.
- `ee991dd` — correção à parte, encontrada ao rodar a suíte à noite: o teste de isolamento das páginas e ações usava a data em UTC, e o app usa a data de São Paulo; depois das 21h as duas diferem.
- 539 testes passando.

**`optionalMoney`: achado baixo do Antigravity encerrado (23/11)**
- O achado dizia que `optionalMoney` (`src/server/forms/fields.ts`) trocava `amount_too_large` por `invalid_amount` nos campos de valor pago e recebido. Conferido: não troca. Ela delega a `money`, que preserva `amount_too_large` desde `deeadbf`; o código não precisou mudar.
- Faltava só o teste. Acrescentados em `fields.test.ts` (campo opcional preenchido se comporta como o obrigatório, inclusive no limite de R$ 21.474.836,47) e em `entries.test.ts` (formulários de pagamento e de recebimento).

**Painel no celular (`d783e4b`)**
- Abaixo de `md` (768 px), as tabelas de despesas e entradas da fatura viram um cartão por lançamento, com o nome da coluna acima de cada valor (`data-label`). É a mesma marcação da tabela, só com CSS: o menu "Ações" existe uma vez por linha.
- No cartão, o painel de "Ações" abre dentro do fluxo, em largura total (`Disclosure` com `inlineOnNarrow`); no desktop continua flutuante. Só as ações de lançamento usam a opção.
- Verificado no navegador contra o `finance_test`, com 390 px: cartões, menu aberto dentro do cartão e nenhuma rolagem horizontal. A 1100 px a tabela continua igual.

**Correções da revisão do Codex dos 9 commits do MCP**
- (a) `eb7515d`: id enviado com nome exige o mesmo nome após normalização (`sameName`). Antes, a busca parcial aceitava `{id de "Internet Casa", name: "Internet"}`.
- (b) `6e240ae`: a mensagem genérica de erro do MCP não promete mais "Nada foi alterado" (uma leitura pode ter concluído a manutenção das faturas e falhado depois). Testado com falha na leitura do painel depois da manutenção gravada.
- (c) `920b874`: teste de escrita que falha dentro da transação: nada gravado (nem despesa nem evento do ledger), erro no log e resposta sem detalhe interno.
- O Codex ficou sem tokens no começo da revisão; ela caiu para o Antigravity (só leitura), que confirmou a solidez geral e apontou quatro achados baixos. Dois eram deste arquivo e foram corrigidos aqui (cabeçalho da seção do MCP e `setOpeningBalance` na decisão sobre `today`). Os outros dois estão nas pendências (`optionalMoney`).

## Desenho: cadastro público e vários usuários (pedido do dono em 22/11)

Substitui a premissa de dono único. Esta seção é o desenho, já ajustado ao que foi construído; os commits estão em "O que foi feito".

**Cadastro (`/signup`)**
- Campos: nome, e-mail e senha de 12 a 72 caracteres (72 bytes é o limite do bcrypt). Mesmo hash do login (bcrypt, custo 12) e mesma normalização de e-mail (sem espaços, minúsculas); e-mail único.
- Sem enumeração no cadastro: e-mail novo e e-mail já cadastrado recebem a mesma resposta ("Pedido recebido. Se este e-mail ainda não tinha conta, ela foi criada: entre com seu e-mail e senha. Se já tinha, nada mudou.") e pagam o mesmo bcrypt. O cadastro não inicia sessão.
- Limites reutilizando `LoginThrottle` e `TRUSTED_PROXY_HOPS`, com chaves próprias (`signup-ip:<endereço>` e `signup-account:<e-mail>`), para não misturar com as do login. Cadastro recusado pelo limite responde igual ao aceito.
- **Limite conhecido:** sem verificação de e-mail, quem cadastra um e-mail e depois tenta entrar com a senha escolhida descobre se o e-mail já existia (entra, ou não entra). Só a verificação de e-mail fecha isso.
- **Verificação de e-mail e recuperação de senha: não entram.** Nenhum provedor de e-mail está documentado no projeto. Ficam como pendência explícita.

**Isolamento de dados (ponto crítico)**
- Toda tabela de domínio ganha `userId` (obrigatório, com chave estrangeira para `User`): `Settings`, `Category`, `Invoice`, `RecurringTemplate`, `InstallmentPlan`, `Expense`, `Income`, `Reservation`, `BalanceAdjustment`, `LedgerEvent` e `AccessToken`. `LoginThrottle` não é dado de usuário.
- Três camadas, da mais próxima do código para a mais próxima do banco:
  1. **Cliente com escopo** (`forUser(prisma, userId)`): uma extensão do Prisma acrescenta `userId` a toda leitura, alteração e exclusão dessas tabelas e grava `userId` em toda criação. Os serviços só aceitam esse cliente (o tipo é diferente do cliente comum), então não dá para chamar um serviço sem usuário.
  2. **Sem valor padrão útil:** `userId` tem padrão `""` só para os tipos do Prisma não exigirem o campo; uma criação feita fora do cliente com escopo grava `""`, viola a chave estrangeira para `User` e falha.
  3. **Chaves estrangeiras compostas** (`userId` + id) entre as tabelas de domínio, declaradas no `schema.prisma` (substituem as de uma coluna): o banco recusa uma despesa de um usuário apontando para categoria, fatura, recorrência ou parcelamento de outro, e uma reserva apontando para despesa de outro.
- Unicidades passam a ser por usuário: nome de categoria (`userId`, `lower(name)`), início de fatura (`userId`, `periodStart`), chave de idempotência (`userId`, `idempotencyKey`) e `Settings` (uma linha por usuário).
- A fila de comandos (advisory lock) passa a ser por usuário: um usuário não espera o outro.
- Páginas e ações usam o usuário da sessão; o MCP usa o usuário dono do token.
- Row Level Security do Postgres não entra: exigiria um papel de banco sem posse das tabelas e uma variável de sessão em toda transação. Fica como reforço possível.

**Migração**
- Remove `User_single_owner_key`, cria `userId` nas tabelas, preenche com o único usuário existente, torna obrigatório e cria chaves e índices. Nenhuma linha é apagada.
- Se houver dados e nenhum usuário, ou dados e mais de um usuário, a migração para com erro em vez de adivinhar o dono.
- A `multi_user` foi aplicada no banco de teste local (`finance_test`) e, em 22/11 à noite, no `finance` local do dono; **não** na Neon.

**Consequências que mudam o que já existia**
- `seed:owner` deixa de ser necessário (o cadastro cria usuários).
- Tokens do MCP passam a pertencer a um usuário: `npm run token -- create <e-mail> "<nome>"`.

## Decisões aprovadas

- **Faturas sobrepostas:** toda entrada, despesa e reserva tem `invoiceId` explícito; a atribuição não depende só da data. Saldo por fatura usa esse campo.
- **Fatura anterior** fica na tela "em trânsito" só enquanto não estiver quitada; o **histórico de todas as faturas** (abertas, fechadas, quitadas) fica sempre acessível, com seletor de fatura e os mesmos totais.
- **Dia de início da fatura** configurável, de 1 a 28 (`Settings.invoiceStartDay`, padrão 1). Mudar o dia só vale para faturas novas.
- **Reserva (padrão):** reduz o saldo livre desde a criação até liberar ou pagar; pagar consome; reservar acima do saldo livre é rejeitado.
- **Saldo inicial:** o sistema pede o saldo real no primeiro acesso.
- **financeiro-app** é só referência: não migrar dados; tarefa 1.23 opcional e por último.
- Valores em centavos (`Int`), exclusão lógica, idempotência por `idempotencyKey` no ledger.
- **Pagamento e recebimento são imutáveis, sem estorno:** despesa paga ou entrada recebida não pode ser editada nem excluída. Correções de saldo passam por ajuste.
- **Saldo inicial uma vez só:** `Settings.openingBalanceCents` e `Settings.openingDate` são gravados juntos (constraint) e não mudam depois. Correções viram `BalanceAdjustment` com a diferença datada (`deltaCents <> 0`), e o histórico continua explicável.
- **Data anterior à primeira fatura exige `invoiceId`:** o sistema não adivinha nem cria faturas para trás; responde `date_before_first_invoice`.
- **Lançamento gerado não muda de fatura:** despesa ou entrada criada por modelo recorrente ou plano de parcelas é recusada (`generated_entry_move`) se pedir outro `invoiceId`. A materialização confere "este modelo/parcela já está nesta fatura?"; mover faria o sistema recriá-lo (duplicando) ou colidir com o próximo. A data pode mudar dentro da mesma fatura; para mover, excluir e criar um avulso.
- **Comandos serializados por advisory lock** (`pg_advisory_xact_lock`): um comando por vez **por usuário** (desde 22/11), o que torna "conferir saldo e gravar" seguro.

## Decisões minhas e custo se estiverem erradas

| Decisão | Custo se errada |
|---|---|
| Prisma 7 com adapter-pg | Voltar ao Prisma 6 custa meio dia; schema não muda |
| `next-auth@5.0.0-beta.32` (v5 ainda sem versão estável) | Auth tem ~40 linhas; trocar é barato |
| Recharts na 2.15 (a 3.x existe; `ui/chart.tsx` do shadcn é para a 2.x) | Reavaliar ao fazer o gráfico de projeção |
| Datas como string `YYYY-MM-DD`, sem fuso; "hoje" entra como parâmetro | Baixo; o servidor usa `today()` (`src/server/clock.ts`), no fuso de São Paulo |
| Início da fatura limitado a 1 a 28 | Baixo; permitir 29 a 31 mexe em `invoice-period.ts` e testes |
| Fatura identificada pelo mês em que começa | Baixo (só rótulo) |
| Mudança do dia de início: próxima fatura termina antes da primeira ocorrência do novo dia em mês posterior (pode gerar fatura longa ou curta, nunca lacuna ou sobreposição) | Se preferir corte brusco, trocar `periodAfter` e aceitar rótulos repetidos |
| Status da fatura derivado (`upcoming`, `open`, `closed`, `settled`) | Nenhum |
| "Quanto falta" por fatura = pendente − max(0, recebido − pago); reserva não entra | Ajuste de uma linha |
| Cobertura: reservado para as despesas escolhidas conta a favor delas | Pode divergir de "tenho R$ X e acabou"; ajustável |
| Despesa não liberada aparece sinalizada (`payable: false`), não omitida | Nenhum |
| `validatePayment` devolve `already_paid`; o serviço decide responder de forma idempotente | Nenhum |
| Projeção ignora reservas (dinheiro reservado não saiu da conta) | Nenhum |
| `AUTH_TRUST_HOST` só documentado no `.env.example` (necessário fora da Vercel) | Sem ele, `next start` local dá "UntrustedHost" |
| Editar modelo recorrente ou plano de parcelas vale só para o que for materializado depois; lançamentos já criados (mesmo pendentes) não mudam | Propagar para pendentes da fatura atual é uma consulta a mais no update |
| Excluir modelo ou plano só interrompe o futuro; lançamentos já criados ficam | Se preferir apagar os pendentes junto, acrescentar no delete |
| Tipo do modelo (entrada ou despesa) é fixo; prioridade e liberação são recusadas em modelo de entrada | Nenhum |
| `months` no modelo exige `startDate` (sem início, o limite não teria referência) | Baixo |
| Plano começa pela fatura que contém `firstDueDate` (ou `invoiceId` explícito); se a fatura não existe, o período é calculado sem criá-la | Baixo |
| Parcelas de faturas já passadas não são lançadas: contam como quitadas fora do app (mesma regra dos recorrentes) | Se quiser lançá-las, criar pendentes no create do plano |
| Total de parcelas pode diminuir, mas nunca abaixo da maior parcela já lançada; início do plano não muda (excluir e recriar) | Baixo |
| Nome de categoria único sem diferenciar maiúsculas; excluída continua reservando o nome, e criar com o mesmo nome a restaura | Se preferir nova categoria, liberar o nome na exclusão |
| Excluir categoria é lógico: lançamentos, modelos e planos mantêm o vínculo; ela só não pode ser escolhida de novo. Editar um lançamento sem mexer na categoria continua permitido | Nenhum |
| Painel dividido em 1.17 (estrutura e saldo inicial), 1.18 (faturas), 1.19 (despesas e entradas), 1.20 (reservas, ajuste e vencimentos), 1.21 (cadastros) e 1.22 (projeção e configurações) | Só organização |
| Chave de idempotência gerada no navegador por envio de formulário; reenvio do mesmo envio reaproveita a chave; após sucesso, chave nova | Nenhum |
| Sem `confirm()` do navegador: excluir fica dentro do menu "Ações" (`<details>`), que serve de passo de confirmação | Se quiser diálogo de confirmação, trocar por componente cliente |
| Nova despesa/entrada usa a fatura "Pela data" por padrão; escolher outra fatura é opcional | Nenhum |
| Na edição, categoria e fatura só são enviadas se mudaram (campos `original*` ocultos) | Nenhum |
| Toda página do painel roda `ensureInvoices(today())` ao carregar | Uma transação curta por página; mover para um cron se pesar |
| Projeção: uma série (saldo ao fim da fatura) em azul; barra abaixo de zero em vermelho de status, sempre com texto; eixo sempre inclui o zero; tabela equivalente | Nenhum |
| Mensagens do domínio mostram reais (`R$ 50,00`) e datas `dd/mm/aaaa` | Nenhum |
| `globals.css`: removidos o `body` centralizado com `min-width: 1000px` e a regra global de `li` (legado do calendário antigo) | Nenhum; o legado não existe mais |
| Tabelas da fatura sem contêiner de rolagem horizontal (ele cortava o menu "Ações"); abaixo de `md` viram cartões só com CSS, sem duplicar a marcação | Leitor de tela pode perder a associação com o cabeçalho no modo cartão (o `data-label` aparece como texto antes do valor) |
| MCP como rota do próprio app Next (`/api/mcp`), HTTP sem sessão, uma instância do servidor por requisição | Se precisar de notificações do servidor (SSE), ligar sessões no transporte |
| SDK oficial `@modelcontextprotocol/sdk` fixado em 1.32.2 (versão exata) | Atualizar à mão; trocar de SDK mexe só em `src/mcp` |
| Token pessoal com prefixo `cfp_` e 32 bytes aleatórios; guardado como SHA-256, sem bcrypt (o segredo é aleatório, não uma senha) | Nenhum |
| Sem limite de tentativas no endpoint: adivinhar 256 bits é inviável | Acrescentar se aparecer abuso nos logs |
| Nomes das ferramentas em inglês (são identificadores); títulos, descrições e mensagens em português | Renomear muda só o registro |
| Valores sempre como texto em reais, na entrada e na saída ("R$ 1.234,56"), nunca centavos crus, para o assistente não errar por 100 | Nenhum |
| `operationId` opcional. A chave é só `mcp:<operationId>`; o ledger guarda a ferramenta e o hash dos argumentos. Repetição idêntica é replay (respondida antes de resolver nomes de novo); o mesmo `operationId` com outros argumentos ou em outra ferramenta é recusado (`idempotency_key_reused`). Sem `operationId` não há deduplicação | Nenhum |
| Ferramentas de leitura que rodam a manutenção das faturas (`get_summary`, `list_invoices`, `get_invoice`, `get_upcoming`, `get_projection`) não são marcadas como só leitura: `readOnlyHint: false`, `idempotentHint: true`, `destructiveHint: false`. Só `search_entries` e `list_registry` são só leitura. Separar a manutenção deixaria as leituras desatualizadas na virada do mês | Um cliente MCP pode pedir confirmação nessas leituras; liberar por ferramenta no cliente |
| Pagar, receber e excluir marcados como destrutivos (sem estorno), para o cliente pedir confirmação | Nenhum |
| `release_reservations` libera todas as reservas ativas da despesa numa única transação, com um evento `reservations.released`; falha no meio não libera nenhuma | Se quiser liberar uma só, aceitar o id da reserva |
| `get_summary` sem saldo inicial pede o saldo ao dono (via `set_opening_balance`) em vez de falhar | Nenhum |
| Correção de histórico: o commit `a88ebee` levou o `package.json` com o SDK, mas o lockfile foi para o commit seguinte (`55afb7b`); não reescrevi o histórico | Nenhum depois de `55afb7b` |
| `payExpense`, `receiveIncome`, `adjustRealBalance` e `setOpeningBalance` recebem `today` como parâmetro separado, fora do `input`: assim "hoje" não entra no hash de idempotência, e repetir no dia seguinte continua sendo a mesma operação | Nenhum |
| Ajuste datado no passado: diferença calculada contra o saldo ao fim daquele dia; o ajuste desloca todos os saldos posteriores pela mesma diferença | Se preferir "só ajuste com o saldo de hoje", restringir a data a hoje |
| (Substituída em 22/11 pelo isolamento por usuário.) Sessão do dono: o banco aceitava no máximo um usuário (índice único em constante, migração `single_owner`), e a sessão precisa apontar para ele. Uma consulta a mais por ação e por página | Para ter mais de um usuário um dia, trocar o índice por um marcador de dono |
| Sem testes de componente renderizado no navegador (exigiria jsdom e Testing Library); a lógica do formulário e o envio duplo são testados sem DOM | Adicionar as dependências se a interface crescer |
| Deslize de processo: o commit `05dd96b` entrou com 2 erros de lint (só no teste novo); corrigido em `24cf9b9`, sem reescrever o histórico | Nenhum depois de `24cf9b9` |
| Login: conta com 5 tentativas/15 min e bloqueio de 15 min; endereço com 20/15 min e bloqueio de 1 h | Alguém que saiba o e-mail do dono pode bloquear o login dele por 15 min de cada vez (o MCP com token continua funcionando). Ajuste em `ACCOUNT_POLICY` e `IP_POLICY` |
| Tentativa contada antes da senha (e zerada no sucesso), em vez de contar só as falhas | Nenhum; é o que impede requisições paralelas de passar do limite |
| Tentativa vinda de endereço bloqueado não conta para a conta | Nenhum; um único cliente não bloqueia o dono mais rápido |
| IP só é lido do `x-forwarded-for` com `TRUSTED_PROXY_HOPS` ≥ 1; com o padrão 0 o endereço é desconhecido e o login fica só com o limite por conta (`d39490b`) | Sem proxy configurado, nada limita quantas contas diferentes uma pessoa tenta por hora, nem o bcrypt que isso custa; o limite por conta continua protegendo cada senha. Definir a variável na publicação |
| Não detectei a Vercel sozinho (`VERCEL=1`) para confiar no proxy dela: o pedido era não confiar por padrão | Se a variável for esquecida na publicação, vale o custo da linha acima |
| `x-real-ip` não é mais lido, nem com proxy confiável | Proxy que só define `x-real-ip` cai em `ip:unknown`; configurar o proxy para escrever `x-forwarded-for` |
| Entrada com porta (`1.2.3.4:5678`) ou que não seja IP é recusada e cai em `ip:unknown` | Proxy que anexa a porta precisaria de tratamento próprio |
| IPv6 conta por endereço inteiro, não por prefixo /64 | Quem tem um bloco IPv6 troca de endereço e escapa do limite por endereço; o limite por conta continua valendo |
| Horários do limite vêm do relógio da instância (`new Date()`), não do `now()` do banco, para os testes controlarem o tempo | Diferença de relógio entre instâncias muda o bloqueio em segundos; irrelevante |
| Bloqueio sem mensagem própria: o dono bloqueado vê "E-mail ou senha incorretos." mesmo com a senha certa | Ele não sabe que precisa esperar (15 min pela conta, 1 h pelo endereço); o motivo aparece só no log. Uma mensagem única que cite a espera nos dois casos resolveria sem voltar a distinguir |
| Tentativa bloqueada paga o mesmo bcrypt de uma senha errada (pedido da revisão), então o limite por endereço deixou de limitar o trabalho do servidor | Um cliente bloqueado ainda custa um bcrypt (custo 12) por requisição; conter isso passa a depender de limite de requisições na borda (proxy/Vercel) |
| Endereço bloqueado não conta a tentativa na conta, então esse caminho faz uma gravação a menos no banco | Diferença de uma consulta rápida, e só sobre o próprio endereço de quem chama. Igualar exigiria contar na conta, o que deixaria um cliente bloqueado travar o dono |
| Log único `Sign-in refused`, sem motivo e sem contador | Pelo log não dá para saber se houve bloqueio ou só senha errada; para investigar, consultar a tabela `LoginThrottle` |
| Entrada malformada passou a ser registrada como recusa (antes não gerava log) | Um pouco mais de volume de log sob ataque |
| Linhas antigas do `LoginThrottle` são apagadas só depois de um login certo | Ataque com muitos e-mails cria linhas até o próximo login do dono; o limite por endereço reduz isso |
| Mensagem genérica de erro do MCP: "Não foi possível concluir agora. Antes de repetir uma alteração, confira se ela já foi registrada (repetir com o mesmo operationId é seguro)." | Nenhum |
| Revisão caiu do Codex (sem tokens até 17/11 01:59) para o Antigravity, em modo plano e sandbox | A lista (a)(b)(c) veio depois de uma revisão do Codex trazida pelo dono |
| Isolamento por extensão do Prisma (`forUser`) em vez de acrescentar `userId` à mão em cada consulta | A extensão só age em operações de primeiro nível: um `include` ou escrita aninhada não é filtrado por ela (hoje não há nenhum no código de produção, e as chaves compostas garantem que o relacionado é do mesmo usuário). SQL cru também não é filtrado e precisa usar `$userId` |
| `userId` com padrão `""` no esquema, só para os tipos gerados não exigirem o campo | Parece um valor válido para quem lê o esquema; na prática toda criação sem usuário falha na chave estrangeira |
| Sem Row Level Security no Postgres | A última barreira é o código (cliente com escopo) mais as chaves compostas; quem usar o cliente comum para ler vê tudo. RLS exigiria um papel de banco sem posse das tabelas |
| Migração e código de isolamento no mesmo commit (`80a6b87`), embora o pedido listasse a migração como item separado | Um commit maior para revisar; separados, um deles não passaria nos testes |
| A migração dá todos os dados existentes ao único usuário e recusa qualquer outro caso | Um banco com dados e dois usuários (não deveria existir, por causa do índice antigo) precisaria de atribuição manual |
| Cadastro responde igual para e-mail novo, e-mail existente e pedido recusado pelo limite | Quem errar o próprio e-mail ou for barrado pelo limite não fica sabendo; e quem cadastra um e-mail e tenta entrar descobre se ele já existia (só verificação de e-mail fecha) |
| Sem verificação de e-mail: qualquer pessoa cria conta com qualquer e-mail que ainda não tenha conta | Alguém pode ocupar o e-mail de outra pessoa antes dela. A dona do e-mail fica sem conseguir se cadastrar com ele |
| Com endereço desconhecido, o cadastro não tem limite por endereço nenhum (`6ddc379`), só 3 tentativas por e-mail por hora | Sem `TRUSTED_PROXY_HOPS`, uma pessoa pode criar contas sem limite com e-mails diferentes, cada uma custando um bcrypt. Só um limite na borda (proxy ou Vercel) ou a variável definida contêm isso |
| Tokens do MCP continuam sendo criados só pelo script, agora por e-mail | Quem se cadastra pelo site não consegue criar token sozinho; falta uma tela de tokens |
| `seed:owner` mantido como forma de criar uma conta pela linha de comando; não é mais necessário nem limitado a uma conta | Nenhum; pode ser removido |
| Fila de comandos por usuário usa `hashtext(userId)` | Dois usuários com o mesmo hash dividem a fila; só custa espera |
| Sessão: um usuário removido do banco continua com o cookie até expirar, mas toda página e ação confere o usuário no banco e recusa | O `proxy` ainda trata esse cookie como sessão e pode redirecionar `/signin` para o painel, que redireciona de volta; hoje não existe exclusão de conta |
| Testes rodados num banco próprio (`finance_impl_test`) quando outro agente usa o `finance_test` ao mesmo tempo | Fica um banco a mais no Postgres local; pode ser apagado com `DROP DATABASE finance_impl_test` |
| Chat interno implementado sem confirmação direta do dono, a partir de um pedido repassado e de uma linha deste arquivo; removido depois a pedido dele | Trabalho descartado e 17 commits a mais no histórico. Para o próximo agente: uma linha em "Próxima etapa" não é pedido do dono; confirmar com ele antes de começar uma funcionalidade nova |

## Pendências

- **Aplicar a migração `multi_user` na Neon (depende do dono; ainda não autorizado):** `npx prisma migrate deploy` contra o projeto `controle-financeiro`, pela conexão direta. Em 22/11 esse banco estava sem usuários e sem dados, então ela só muda a estrutura; a primeira conta é criada depois em `/signup`. A Neon precisa permitir `CREATE EXTENSION btree_gist`. No `finance` local ela já foi aplicada.
- **Verificação de e-mail e recuperação de senha (depende do dono escolher um provedor de e-mail):** não implementadas, porque o projeto não tem provedor documentado. Enquanto não existirem: (1) quem cadastra um e-mail e depois tenta entrar com a senha escolhida descobre se o e-mail já tinha conta — a enumeração cadastro→login é inerente sem verificação, e o cadastro em si responde igual nos dois casos; (2) contas podem ser criadas com e-mails de terceiros; (3) quem esquecer a senha não recupera a conta.
- **Tela de tokens do MCP:** hoje só pelo script `npm run token`.
- **Limite de cadastro na borda:** o limite por endereço depende de `TRUSTED_PROXY_HOPS`; convém também um limite de requisições no provedor (Vercel) antes de divulgar o endereço.
- **Senha do role da Neon (se o dono quiser):** a URL de conexão passou pelo histórico da sessão do agente em 22/11. Para invalidá-la, redefinir a senha do role no console da Neon e atualizar o `.env.neon`.
- **Variáveis na publicação:** `DATABASE_URL` (pooled), `DIRECT_URL` (direta, sem `-pooler`), `AUTH_SECRET` e `TRUSTED_PROXY_HOPS=1`.
- **Revisão pendente (Codex):** cadastro e isolamento `cd62c99`, `80a6b87`, `88b28ee`, `6e943b2`, `47a740d`; correções `2255cc3`, `d39490b`, `a57b13f`, `6ddc379`, `ee991dd`; (todos já revisados, GO em `a4dada0`). Aguardando revisão: `9ef76b1` e o commit que registra a `multi_user` no `finance` local.
- **Sem testes de componentes React:** a lógica está em funções puras testadas; a interface foi conferida manualmente no navegador.
- **OAuth do MCP (bloqueado no dono):** confirmar a política de OAuth do conector do ChatGPT antes de implementar. Também é preciso decidir onde o app fica publicado (domínio HTTPS), porque o OAuth depende da URL pública.
- **Publicação:** o endpoint MCP só deve ficar exposto com HTTPS. **Definir `TRUSTED_PROXY_HOPS=1` na Vercel** (ou atrás de um único proxy reverso); sem isso o login fica só com o limite por conta e o cadastro com um teto compartilhado. Nunca definir com o app acessível direto, sem proxy.

## Próxima etapa

1. OAuth do MCP, depois da decisão do dono sobre a política do conector e o domínio.
2. (Removido.) O chat integrado que constava aqui não é escopo: o dono não pediu um chat interno. O uso conversacional é pelo MCP, com um cliente externo.
3. 1.23 (opcional, por último): referência ao financeiro-app.

## Subir o ambiente local

```bash
docker compose up -d          # Postgres 17 local (bancos finance e finance_test)
cp .env.example .env          # ajustar DATABASE_URL, DATABASE_URL_TEST e AUTH_SECRET
npx prisma migrate deploy     # aplica as migrações pendentes no banco de desenvolvimento (sem reset)
npm run dev                   # http://localhost:3000; crie a conta em /signup
```

Use `migrate deploy`, não `migrate dev`: algumas migrações têm SQL que o Prisma não expressa no schema (índices de expressão, a regra de faturas sem sobreposição, o gatilho do ledger), e o `deploy` só aplica o que falta, sem banco sombra nem reset.

Conectar o MCP localmente (com `npm run dev` no ar):

```bash
npm run token -- create <e-mail> "Claude Code"   # mostra o token uma única vez
claude mcp add --transport http financeiro http://localhost:3000/api/mcp --header "Authorization: Bearer <token>"
npm run token -- list <e-mail>                   # tokens da conta (sem segredo)
npm run token -- revoke <e-mail> <id>            # revoga um token da conta
```

Fora da máquina local, só com HTTPS (veja Pendências).

Verificações:

```bash
npm test                      # Vitest; os testes de integração precisam do Postgres no ar
npm run lint
npx tsc --noEmit
npm run build
```

Para encerrar: `docker compose stop` (preserva os dados; evite `down -v`).
