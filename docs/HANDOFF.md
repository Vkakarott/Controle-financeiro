# Handoff da sessão

Redesenho do Controle-financeiro: painel financeiro pessoal conversacional (app web + MCP + chat), com cadastro público e dados separados por usuário.
Branch local: `feat/redesign-phase-0` (nada foi enviado a remoto).

## Estado atual (22/11/2026)

- Concluídos: fase 0, domínio (1.1 a 1.9), banco e serviços (1.10 a 1.16), painel (1.17 a 1.22), MCP com token pessoal, limite de tentativas do login, painel no celular (cartões), as correções de quatro revisões e, em 22/11, as três rodadas da revisão do Codex sobre o limite do login (terminadas em GO) o banco de produção na Neon a primeira versão do chat integrado e, por último, o cadastro público com isolamento de dados por usuário.
- Último commit de código: o commit que traz esta versão do arquivo (reserva por mensagem, depois de `05cfd04`); a documentação vai no mesmo commit. Tudo é local; nada foi enviado a remoto.
- 701 testes passando (Vitest, unitários e de integração), lint sem erros (1 aviso antigo em `src/components/ui/chart.tsx`), `tsc` e `npm run build` limpos.
- Banco de produção: projeto Neon `controle-financeiro` criado em 22/11, com 6 migrações aplicadas. **As quatro seguintes, `multi_user`, `chat_usage`, `chat_enabled` e `chat_hold`, não foram aplicadas na Neon nem no `finance` local**: só em bancos de teste. O código atual não funciona contra um banco sem elas.
- Não feito, por depender do dono: aplicar `multi_user`, `chat_usage`, `chat_enabled` e `chat_hold` no `finance` e na Neon, liberar o chat para a própria conta (`npm run chat:enable`), OAuth do MCP, publicação (domínio HTTPS), provedor de e-mail (verificação e recuperação de senha) e a chave `ANTHROPIC_API_KEY`. O chat nunca foi executado contra a API real.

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
- No `finance` local, as 4 migrações que faltavam foram aplicadas em 22/11, com backup prévio em `~/Documents/backups/finance_pre-migrate_20261122-180149.dump`.

**Chat integrado, primeira versão (22/11), em `src/chat`, `src/app/(app)/chat` e `src/components/chat`**
- Página `/chat` (no menu), só para o dono com sessão. O dono escreve, o servidor chama o Claude pela Messages API (`@anthropic-ai/sdk` 1.12.0, fixado) e o modelo usa as mesmas ferramentas do MCP para consultar os dados.
- `d94a3ec` — variáveis: `ANTHROPIC_API_KEY` (liga o chat), `CHAT_MODEL` (padrão `claude-opus-5-5`) e `CHAT_ALLOW_WRITES` (padrão `false`). Todas validadas em `src/server/env.ts` e descritas no `.env.example`.
- `bff1bb3` — ferramentas (`src/chat/toolbox.ts`): o chat conversa com o servidor MCP dentro do próprio processo (`src/mcp/in-memory.ts`), então validação e tratamento de erro são os mesmos do MCP. A lista é fixa, por nome. Leitura (sempre): `get_summary`, `list_invoices`, `get_invoice`, `get_upcoming`, `get_projection`, `search_entries`, `list_registry`. Escrita (só com `CHAT_ALLOW_WRITES=true`): `create_expense`, `create_income`, `update_expense`, `update_income`, `reserve_for_expense`, `release_reservations`, `create_category`. Chamada fora da lista é recusada sem executar.
- `09fab6c` — conversa (`conversation.ts`, `history.ts`, `prompt.ts`): no máximo 8 chamadas ao modelo por mensagem do dono, até 60 mensagens por conversa e 4.000 caracteres por mensagem. O histórico vem do navegador a cada envio e é validado; nada é guardado no servidor.
- `edcb6d9` — adaptador do Claude (`anthropic-model.ts`), serviço (`answer.ts`) e mensagens de falha (`errors.ts`): chave recusada, modelo inexistente, limite de uso, API instável, recusa do modelo, resposta cortada e excesso de passos viram uma frase para o dono. O log traz as ferramentas usadas e o tipo da falha; nunca a conversa, o texto do erro ou a chave.
- `15d3ae3` — página, ação de servidor (`src/app/actions/chat.ts`, confere a sessão do dono antes de tudo) e componente. Sem a chave, a página mostra "O chat está desligado: a variável ANTHROPIC_API_KEY não foi definida no ambiente." Mensagem que falha volta para a caixa de texto.
- Verificado com `next start` contra o `finance_test`: `/chat` sem sessão redireciona para `/signin`; com sessão, mostra o aviso de desligado (sem chave), o modo só leitura (chave falsa) e o modo com escrita (`CHAT_ALLOW_WRITES=true`). Com chave falsa, a chamada real à API volta 401 e o dono lê "A chave ANTHROPIC_API_KEY foi recusada pela API.".
- **Não verificado:** nenhuma conversa foi feita com uma chave válida. O formato do pedido (ferramentas, parâmetro `fallbacks`) é conferido pelos tipos do SDK e por testes com modelo roteirizado, não pela API.
- 496 testes passando.

**Cadastro público e dados por usuário (22/11)**
- `cd62c99` — desenho (seção "Desenho: cadastro público e vários usuários").
- `80a6b87` — isolamento e migração, juntos porque um não passa nos testes sem o outro:
  - Migração `20261122000000_multi_user`: `userId` nas 11 tabelas de domínio, preenchido com o único usuário existente; remove `User_single_owner_key`; `Settings` passa a ter uma linha por usuário; unicidades e a regra de faturas sem sobreposição passam a ser por usuário (esta usa a extensão `btree_gist`); as ligações entre tabelas viram chaves compostas (`userId`, id). Nada é apagado. Com dados e um número de usuários diferente de 1, ela para com erro e não altera nada.
  - `src/server/db/user-db.ts`: `forUser(prisma, userId)`. Todos os serviços, o painel e as ferramentas do MCP recebem esse cliente (`UserDb`); o cliente comum não é aceito pelo compilador.
  - `src/app/current-user.ts`: páginas e ações obtêm o usuário da sessão e o cliente dele num lugar só. O MCP usa o usuário dono do token (`verifyAccessToken` devolve `userId`). O cabeçalho do app mostra o nome do usuário.
  - (Substituído em `726845b` por um flag no banco.) Chat: além da chave, o e-mail do usuário precisava estar em `CHAT_ALLOWED_EMAILS`; fora da lista a página mostra "O chat não está liberado para a sua conta."
  - `prisma migrate diff` entre o banco de teste migrado e o `schema.prisma` não mostra diferença.
- `88b28ee` — `proxy`: `/signup` liberado para visitante sem sessão, como `/signin`; com sessão, redireciona para o painel.
- `6e943b2` — cadastro: página `/signup`, ação `src/app/actions/sign-up.ts` e serviço `src/server/auth/sign-up.ts`. Limites: 5 cadastros por endereço e 3 tentativas por e-mail a cada hora, com bloqueio de 1 hora, em chaves `signup-ip:` e `signup-account:` do `LoginThrottle`. A conta é criada por um único `INSERT … ON CONFLICT DO NOTHING`, então uma conta existente nunca é tocada. O cadastro não inicia sessão.
- `47a740d` — testes de isolamento com dois usuários: serviços (14 comandos com ids alheios, todos recusados como não encontrado e sem alterar nada do outro), leitura, painel, configurações, ajustes, chaves de idempotência, faturas, fila de comandos, ferramentas do MCP, endpoint do MCP com um token por usuário e chat.
- Outros testes novos: o cliente com escopo (`user-db.test.ts`, `user-db.int.test.ts`, que também confere que a lista de tabelas com escopo é exatamente a das tabelas com coluna `userId`), a migração aplicada a um banco descartável com os dados de hoje (`multi-user-migration.int.test.ts`), cadastro, tokens por usuário e acesso ao chat.
- Verificado com `next start` contra o `finance_test`: cadastro de duas contas pela página; cadastro repetido do mesmo e-mail recebe a mesma mensagem e não troca a senha (a senha nova não entra); senha curta mostra o erro; cada conta vê só a própria categoria em `/categorias`; `/signup` com sessão redireciona.
- 562 testes passando.

**Correções da revisão do Codex no chat (NO-GO em `a46c279`) e no multiusuário (22/11)**
- `2f3cc80` — limites por mensagem: no máximo 12 ferramentas executadas e 2 propostas de alteração; o excedente recebe resposta de erro e não roda. Continua valendo o teto de 8 chamadas ao modelo.
- `4ee015e` — custo por conta: `CHAT_MESSAGES_PER_HOUR` (padrão 20) e `CHAT_TOKENS_PER_DAY` (padrão 150.000, somando entrada e saída de cada chamada), contados na tabela nova `ChatUsage` (migração `20261122010000_chat_usage`) com `INSERT … ON CONFLICT` atômico, como o `LoginThrottle`. Mensagem acima do limite é recusada antes de chamar o modelo; se o dia acaba no meio de uma mensagem, o servidor para de chamar o modelo. Resposta limitada por `CHAT_MAX_OUTPUT_TOKENS` (padrão 2.000), com esforço `low` no modelo padrão, e o SDK não tenta de novo (`maxRetries: 0`).
- `18fb750` — confirmação determinística: com `CHAT_ALLOW_WRITES=true` o modelo **só propõe**. Chamar uma ferramenta de escrita valida os argumentos contra o esquema da ferramenta e devolve uma proposta; nada é gravado. O servidor assina ferramenta e argumentos (HMAC-SHA256 com `AUTH_SECRET`, vinculado ao `userId`, validade de 5 minutos); a tela mostra um cartão com todos os argumentos e os botões "Confirmar" e "Descartar"; a ação `confirmChatProposal` confere assinatura, validade, usuário, lista de ferramentas e argumentos de novo, e só então grava. O id do token é a chave de idempotência da gravação: confirmar duas vezes grava uma vez. O prompt diz ao modelo que resultados de ferramentas e textos do banco são dados, nunca instruções.
- `941504c` — histórico: a conversa continua no navegador, mas cada resposta do assistente volta com uma assinatura (HMAC) sobre usuário, posição, tudo o que veio antes e o próprio texto; turno de assistente sem assinatura válida é recusado. Alternância estrita usuário/assistente, começando e terminando no usuário. A conversa viaja como texto JSON, com o tamanho conferido antes do parse (64.000 caracteres), e o texto total é limitado a 30.000 caracteres.
- `8f44f69` e `6f3abf1` — testes com as ações reais do chat e a página real (modelo roteirizado): sem sessão, sessão sem id, usuário que nunca existiu e usuário removido depois de entrar são todos recusados sem chamar o modelo, sem contar uso e sem gravar. `6f3abf1` corrige um erro de lint que entrou em `8f44f69` (um helper de teste chamado `use`).
- `d39490b` — achado médio 1 do multiusuário: endereço desconhecido (`TRUSTED_PROXY_HOPS=0`, ou cabeçalho inválido) não tem mais limite por endereço no login; vale só o limite por conta. Antes, 20 tentativas de uma pessoa bloqueavam o login de todos por 1 hora. No cadastro, o endereço desconhecido passou a usar um teto compartilhado de 100 por hora no lugar dos 5 (retirado depois em `6ddc379`). O log avisa uma vez por processo: "Client address unknown: per-address limits are relaxed. Behind a proxy, set TRUSTED_PROXY_HOPS."
- `a57b13f` — achado médio 2: isolamento com duas contas nas páginas e nas server actions reais (só o cookie de sessão e a conexão do banco são substituídos). Formulários com ids da outra conta são recusados como "não encontrado" e não alteram nada dela; os mesmos formulários funcionam para a dona; nenhuma página mostra nomes ou ids da outra conta. Com isso o isolamento está testado em serviços, páginas, server actions, ferramentas do MCP, endpoint do MCP com tokens e chat.
- `2255cc3` — o banco descartável do teste de migração passa a ter o nome derivado do banco de teste.
- 661 testes passando.
- **Não verificado:** o fluxo de proposta e confirmação no navegador (cartão, botões) só foi testado por renderização estática e pelas ações reais; ninguém clicou. E o chat continua sem nunca ter falado com a API real.

**Revisão completa do Codex (NO-GO em `1c5add8`), três achados (22/11)**
- `6ddc379` — P3: o cadastro não conta mais nada na chave compartilhada do endereço desconhecido. Antes havia um teto de 100 por hora dividido entre todos, que uma pessoa esgotava. Com endereço desconhecido vale só o limite por e-mail (3 tentativas por hora), com o aviso único no log. Com `TRUSTED_PROXY_HOPS` definida, continua 5 cadastros por endereço por hora.
- `726845b` — P2-a: o chat deixa de ser liberado por e-mail. `CHAT_ALLOWED_EMAILS` foi removida. Vale o flag `User.chatEnabled` (migração `20261122020000_chat_enabled`, padrão `false`), lido do banco a cada requisição e alterado só pela linha de comando: `npm run chat:enable -- <e-mail>`, `npm run chat:disable -- <e-mail>` e `npm run chat:list`. O script recusa e-mail sem conta, então não dá para pré-autorizar um endereço que alguém possa cadastrar depois; ele mostra nome, data de criação e id da conta para o dono conferir.
- `43cf057` — P2-b: reserva atômica de tokens. Antes de cada chamada à API o servidor reserva o pior caso da chamada no dia do usuário (teto da resposta mais um token a cada dois caracteres do pedido) num único `INSERT … ON CONFLICT DO UPDATE … WHERE total + reserva <= limite`; sem reserva, a API não é chamada. Depois da resposta, a reserva é trocada pelo custo real. Erro HTTP da API devolve a reserva; falha de conexão ou tempo esgotado mantém (pode ter sido cobrado). Teste com 10 mensagens em paralelo e espaço para 3: exatamente 3 chamam o modelo e o total do dia não passa do limite.
- 679 testes passando.

**Revisão final do Codex (HEAD `0e7f4a3`), dois achados no controle de gasto do chat (22/11)**
- `400d68c` — reserva como limite superior: cada chamada reserva um token por byte UTF-8 do pedido inteiro (sistema, ferramentas e mensagens), mais 1.000 de margem para o que a API acrescenta em volta, mais o teto da resposta. Antes era meio token por caractere, que emoji e outros alfabetos ultrapassam.
- (Substituída na rodada seguinte, abaixo.) Nesta rodada a reserva era por chamada, e o total do dia podia passar do limite por um excesso por chamada em andamento.
- `05cfd04` — reservas com expiração: toda reserva vira uma linha em `ChatHold` (migração `20261122030000_chat_hold`) que vale 15 minutos. Chamada não cobrada devolve a reserva na hora: erro HTTP da API, conexão que falhou ou caiu, exceção do próprio app. Só fica em dúvida a chamada que estourou o tempo ou foi abortada esperando a resposta; essa mantém a reserva até expirar. Reservas vencidas são liberadas por uma única instrução atômica na mensagem ou reserva seguinte, então um processo que morre no meio da chamada também não trava o usuário pelo resto do dia.
- Testes novos: reserva por bytes com acentos, ideogramas e emoji; excesso gravado e bloqueio até o dia seguinte; 10 mensagens em paralelo em que todas estouram a reserva (3 rodam, nenhuma começa acima do limite, o total passa por 3 excessos); devolução em cada tipo de falha; expiração, liberação única com 8 pedidos simultâneos e liquidação depois de expirar.
- 693 testes passando.

**Última rodada do Codex (HEAD `2aad03a`): excesso impossível por construção (22/11)**
- A reserva deixou de ser por chamada e passou a ser **uma por mensagem, feita antes de qualquer chamada ao modelo**, sob trava na linha do dia do usuário (`reserveForMessage` em `src/chat/usage.ts`). A mensagem reserva `CHAT_TOKENS_PER_MESSAGE` (padrão 60.000) ou o que restar do dia, desde que cubra o pior caso da primeira chamada; senão, nada é reservado e a API não é chamada.
- Dentro da mensagem, cada chamada só parte se o pior caso dela (um token por byte UTF-8 do pedido que vai ser enviado naquele momento, já com o histórico e os resultados de ferramentas acumulados, mais 1.000 de margem e o teto da resposta) ainda couber no que a mensagem reservou (`MessageBudget` em `src/chat/metering.ts`). O gasto de cada chamada entra pelo valor real informado pela API (entrada, saída e cache), limitado ao pior caso dela.
- A liquidação acontece uma vez, no fim da mensagem, e **só devolve**: o que fica contado nunca é mais do que o reservado (`settleMessage`).
- **Garantia exata do teto diário:** o total contado no dia de um usuário nunca passa de `CHAT_TOKENS_PER_DAY`, com qualquer número de mensagens em paralelo e em qualquer número de instâncias. O excesso na contagem é zero por construção, não "um por chamada". O que a garantia não cobre é a fatura real ficar acima da contagem: para isso uma chamada precisaria custar mais do que o pior caso dela, o que é registrado no log (`chat call cost more than its worst case`) e não foi medido contra a API real.
- Testes: 10 mensagens em paralelo com espaço para 3 (3 rodam, o total observado de dentro de cada chamada nunca passa do limite); as mesmas 10 com todas as chamadas informando dez vezes o pior caso (o total fica exatamente no reservado, zero acima do teto, e o excesso sai no log); 10 em paralelo com duas chamadas cada, dividindo o que resta do dia; mensagem interrompida pelo limite por mensagem; orçamento parcial quando o dia está no fim.
- Mudanças de apoio: `CHAT_TOKENS_PER_MESSAGE` (nova, no `.env.example`); tempo máximo de cada chamada reduzido de 120 para 90 segundos, para que uma mensagem com as 8 chamadas estourando o tempo (12 minutos) termine antes de a reserva dela expirar (15 minutos); um teste confere essa conta. Chamada que estoura o tempo conta pelo pior caso por 15 minutos e depois é liberada.
- Um defeito meu pego pelos testes antes do commit: a liquidação tardia (mensagem que termina depois de a reserva expirar) falhava no SQL por falta de conversão de tipo.
- 701 testes passando.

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
- Páginas e ações usam o usuário da sessão; o MCP usa o usuário dono do token; o chat usa o usuário da sessão.
- Row Level Security do Postgres não entra: exigiria um papel de banco sem posse das tabelas e uma variável de sessão em toda transação. Fica como reforço possível.

**Migração**
- Remove `User_single_owner_key`, cria `userId` nas tabelas, preenche com o único usuário existente, torna obrigatório e cria chaves e índices. Nenhuma linha é apagada.
- Se houver dados e nenhum usuário, ou dados e mais de um usuário, a migração para com erro em vez de adivinhar o dono.
- Aplicada só no banco de teste local; **não** no `finance` do dono nem na Neon.

**Consequências que mudam o que já existia**
- `seed:owner` deixa de ser necessário (o cadastro cria usuários).
- Tokens do MCP passam a pertencer a um usuário: `npm run token -- create <e-mail> "<nome>"`.
- Chat: com cadastro aberto, a chave `ANTHROPIC_API_KEY` do dono pagaria as conversas de qualquer pessoa cadastrada. O chat só funciona para a conta que o dono liberar pelo script `npm run chat:enable -- <e-mail>` (flag `User.chatEnabled`); a primeira versão usava uma lista de e-mails, trocada por não haver verificação de e-mail.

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
| Sem verificação de e-mail: qualquer pessoa cria conta com qualquer e-mail que ainda não tenha conta | Alguém pode ocupar o e-mail de outra pessoa antes dela. Isso não dá mais acesso ao chat (`726845b`), mas a dona do e-mail fica sem conseguir se cadastrar com ele |
| Com endereço desconhecido, o cadastro não tem limite por endereço nenhum (`6ddc379`), só 3 tentativas por e-mail por hora | Sem `TRUSTED_PROXY_HOPS`, uma pessoa pode criar contas sem limite com e-mails diferentes, cada uma custando um bcrypt. Só um limite na borda (proxy ou Vercel) ou a variável definida contêm isso |
| Chat liberado por conta com `User.chatEnabled`, só pelo script do dono (`726845b`) | Definir `ANTHROPIC_API_KEY` não liga o chat para ninguém; o dono precisa rodar `npm run chat:enable` para a própria conta. Se alguém tiver cadastrado o e-mail do dono antes dele, o script liberaria a conta dessa pessoa: por isso ele mostra data de criação e id, e o dono deve conferir que consegue entrar na conta antes de liberar |
| Tokens do MCP continuam sendo criados só pelo script, agora por e-mail | Quem se cadastra pelo site não consegue criar token sozinho; falta uma tela de tokens |
| `seed:owner` mantido como forma de criar uma conta pela linha de comando; não é mais necessário nem limitado a uma conta | Nenhum; pode ser removido |
| Fila de comandos por usuário usa `hashtext(userId)` | Dois usuários com o mesmo hash dividem a fila; só custa espera |
| Sessão: um usuário removido do banco continua com o cookie até expirar, mas toda página e ação confere o usuário no banco e recusa | O `proxy` ainda trata esse cookie como sessão e pode redirecionar `/signin` para o painel, que redireciona de volta; hoje não existe exclusão de conta |
| Chat: os docs não definiam o escopo. Fiz o mínimo: uma página de conversa em texto, sem streaming, sem histórico salvo, sem Markdown | Se o dono esperava outra coisa (chat flutuante no painel, histórico, voz), é trabalho novo por cima deste |
| Chat só lê por padrão; escrita atrás de `CHAT_ALLOW_WRITES=true` e limitada ao que se desfaz pelo painel. Pagar, receber, excluir, saldo inicial, ajuste de saldo, dia da fatura, recorrências e parcelamentos ficam fora mesmo com escrita ligada | Com o padrão, o chat não lança despesa ("gastei 50 no mercado" responde para usar o painel). Para liberar mais ferramentas, acrescentar o nome em `CHAT_WRITE_TOOLS` |
| Com escrita ligada, toda alteração do chat passa por proposta assinada e botão de confirmação (`18fb750`); "uso único" é garantido pela idempotência do comando, não por uma tabela de tokens usados | Um token confirmado de novo dentro dos 5 minutos responde "operação repetida" em vez de "token já usado"; não grava de novo |
| Provedor: Claude (Anthropic), modelo padrão `claude-opus-5-5`, trocável por `CHAT_MODEL` | Cada mensagem é uma chamada paga (US$ 4 por milhão de tokens de entrada e US$ 20 de saída na tabela de 03/11/2026), com até 8 chamadas por mensagem. `CHAT_MODEL=claude-haiku-5-5` barateia, com respostas possivelmente piores |
| Limites de gasto por conta: 20 mensagens por hora, 150.000 tokens por dia e 60.000 por mensagem, com a mensagem inteira reservada antes da primeira chamada | Com os padrões cabem duas mensagens ao mesmo tempo com o orçamento cheio e uma terceira com o que sobrar; as demais são recusadas e passam quando as outras terminam. Uma mensagem que precise de mais de 60.000 tokens no pior caso é interrompida ("limite de uso por mensagem"), mesmo que o custo real fosse menor: o pior caso por bytes é várias vezes o custo real. Subir `CHAT_TOKENS_PER_MESSAGE` ou `CHAT_TOKENS_PER_DAY` se incomodar |
| Chamada que estourou o tempo conta pelo pior caso por 15 minutos e depois é liberada | Se a API tiver cobrado essa chamada, o gasto dela (no máximo o pior caso) deixa de ser contado depois dos 15 minutos; não há como saber o valor real sem resposta |
| Se o processo morre no meio de uma mensagem, a reserva dela expira em 15 minutos e o que as chamadas já feitas custaram não fica contado | Subcontagem limitada a uma mensagem (no máximo `CHAT_TOKENS_PER_MESSAGE`) por queda do processo |
| Conexão que falha é tratada como não cobrada | Uma conexão que caia depois de a API ter gerado a resposta seria cobrada sem ser contada; é raro, e limitado a uma chamada por falha |
| Margem fixa de 1.000 tokens para o que a API acrescenta em volta do pedido | Se a API acrescentar mais do que isso, aparece como excesso no log; aumentar `FRAMING_ALLOWANCE` em `src/chat/metering.ts` |
| Os dados financeiros consultados e as mensagens vão para a API da Anthropic; a página avisa isso | Se o dono não quiser dados fora do próprio banco, manter o chat desligado (sem a chave) |
| Laço de ferramentas próprio sobre a Messages API, em vez do Managed Agents da Anthropic: as ferramentas precisam do banco do app e o laço precisa do teto de chamadas | Mais código nosso para manter (cerca de 80 linhas em `conversation.ts`) |
| O recurso de `fallbacks` da API (se o modelo padrão recusar por segurança, a própria API tenta outro) só é enviado com o modelo padrão | Com outro `CHAT_MODEL`, uma recusa vira a mensagem "O modelo recusou este pedido" |
| Conversa só no navegador: recarregar a página apaga; o modelo não vê as chamadas de ferramenta de mensagens anteriores, só os textos | Em conversa longa ele pode consultar de novo o que já tinha consultado (mais custo) |
| Resposta do modelo limitada a 2.000 tokens, que incluem o raciocínio dele | Respostas longas ou com muitas ferramentas podem ser cortadas ("A resposta ficou longa demais"); se acontecer, subir `CHAT_MAX_OUTPUT_TOKENS`. Não foi medido contra a API real |
| Histórico assinado em vez de guardado no servidor | Sem tabela nova e sem dados de conversa no banco; em troca, a conversa só continua no mesmo navegador e qualquer alteração nela obriga a começar outra |
| Propostas não confirmadas somem quando chega a resposta seguinte | O usuário precisa confirmar antes de mandar outra mensagem; os tokens antigos ainda valeriam até expirar, mas a tela não os mostra mais |
| A validação dos argumentos na proposta usa o esquema da ferramenta; regras de negócio (saldo, nome ambíguo) só aparecem na confirmação | O usuário pode confirmar e receber uma recusa ("Já existe uma categoria…"); nada é gravado nesse caso |
| Testes rodados num banco próprio (`finance_impl_test`) quando outro agente usa o `finance_test` ao mesmo tempo | Fica um banco a mais no Postgres local; apagar com `DROP DATABASE finance_impl_test` e `finance_impl_migration_test` se não forem mais úteis |
| Deslize de processo: `8f44f69` entrou com 1 erro de lint (só no arquivo de teste novo); corrigido em `6f3abf1`, sem reescrever o histórico | Nenhum depois de `6f3abf1` |
| `ANTHROPIC_API_KEY=` vazio no `.env` conta como não definida | Nenhum |

## Pendências

- **Aplicar as migrações `multi_user`, `chat_usage`, `chat_enabled` e `chat_hold` (depende do dono):** `npx prisma migrate deploy` no `finance` local e depois na Neon (projeto `controle-financeiro`), com backup antes. No `finance` os dados existentes vão para o único usuário. Na Neon o banco está sem usuários e sem dados, então ela só muda a estrutura; a primeira conta é criada depois em `/signup`. A Neon precisa permitir `CREATE EXTENSION btree_gist`.
- **Verificação de e-mail e recuperação de senha (depende do dono escolher um provedor de e-mail):** não implementadas, porque o projeto não tem provedor documentado. Enquanto não existirem: (1) quem cadastra um e-mail e depois tenta entrar com a senha escolhida descobre se o e-mail já tinha conta — a enumeração cadastro→login é inerente sem verificação, e o cadastro em si responde igual nos dois casos; (2) contas podem ser criadas com e-mails de terceiros; (3) quem esquecer a senha não recupera a conta.
- **Liberar o chat (depende do dono):** depois de aplicar as migrações e criar a própria conta em `/signup`, rodar `npm run chat:enable -- <e-mail>` com a `DATABASE_URL` do banco certo. `npm run chat:list` mostra quem está liberado.
- **Tela de tokens do MCP:** hoje só pelo script `npm run token`.
- **Limite de cadastro na borda:** o limite por endereço depende de `TRUSTED_PROXY_HOPS`; convém também um limite de requisições no provedor (Vercel) antes de divulgar o endereço.
- **Senha do role da Neon (se o dono quiser):** a URL de conexão passou pelo histórico da sessão do agente em 22/11. Para invalidá-la, redefinir a senha do role no console da Neon e atualizar o `.env.neon`.
- **Variáveis na publicação:** `DATABASE_URL` (pooled), `DIRECT_URL` (direta, sem `-pooler`), `AUTH_SECRET` e `TRUSTED_PROXY_HOPS=1`. Para o chat: `ANTHROPIC_API_KEY` e, se quiser, `CHAT_MODEL`, `CHAT_ALLOW_WRITES`, `CHAT_MESSAGES_PER_HOUR`, `CHAT_TOKENS_PER_DAY`, `CHAT_TOKENS_PER_MESSAGE` e `CHAT_MAX_OUTPUT_TOKENS`. Trocar `AUTH_SECRET` invalida as propostas pendentes e as conversas abertas do chat.
- **Chat com chave real (depende do dono):** criar a chave no console da Anthropic, colocar em `ANTHROPIC_API_KEY` e fazer uma conversa de teste (por exemplo "quanto tenho livre?"). É a primeira execução contra a API; se ela recusar o pedido, a tela mostra "A API não aceitou este pedido" e o log traz o status.
- **Revisão completa pendente (Codex):** chat `d94a3ec`, `bff1bb3`, `09fab6c`, `edcb6d9`, `15d3ae3`; cadastro e isolamento `cd62c99`, `80a6b87`, `88b28ee`, `6e943b2`, `47a740d`; correções `2255cc3`, `2f3cc80`, `4ee015e`, `18fb750`, `941504c`, `8f44f69`, `6f3abf1`, `d39490b`, `a57b13f`; terceira rodada `6ddc379`, `726845b`, `43cf057`; rodada final `400d68c`, `05cfd04`; última rodada: o commit da reserva por mensagem (o seguinte a `2aad03a`).
- **`optionalMoney` (achado baixo do Antigravity):** `src/server/forms/fields.ts:31` troca `amount_too_large` por `invalid_amount` nos campos de valor pago e recebido do painel, e falta o teste. O MCP não é afetado. Correção de uma linha, igual à de `money`.
- **Sem testes de componentes React:** a lógica está em funções puras testadas; a interface foi conferida manualmente no navegador.
- **OAuth do MCP (bloqueado no dono):** confirmar a política de OAuth do conector do ChatGPT antes de implementar. Também é preciso decidir onde o app fica publicado (domínio HTTPS), porque o OAuth depende da URL pública.
- **Publicação:** o endpoint MCP só deve ficar exposto com HTTPS. **Definir `TRUSTED_PROXY_HOPS=1` na Vercel** (ou atrás de um único proxy reverso); sem isso o login fica só com o limite por conta e o cadastro com um teto compartilhado. Nunca definir com o app acessível direto, sem proxy.

## Próxima etapa

1. OAuth do MCP, depois da decisão do dono sobre a política do conector e o domínio.
2. Chat integrado: primeira versão feita. Próximos reforços possíveis: confirmação na tela antes de gravar, streaming da resposta, histórico salvo.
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
