# Handoff da sessão

Redesenho do Controle-financeiro: painel financeiro pessoal conversacional (app web + MCP + chat), uso solo.
Branch local: `feat/redesign-phase-0` (nada foi enviado a remoto).

## O que foi feito

**Fase 0 (0.1 a 0.8)**
- Código legado removido (rotas de API, `src/pages`, componentes antigos, nodemailer, yup e outros).
- Atualização para Next 16, React 19, Prisma 7 (`@prisma/adapter-pg`, client em `src/generated/prisma`), ESLint 9, TypeScript 5.9.
- Vitest configurado, com regra de lint que mantém `src/domain` puro (sem Prisma, Next, React nem relógio).
- Logger (pino) e validação de variáveis de ambiente (zod); `.env.example`.
- Schema reduzido a `User` com migração-base; helper de banco de teste (`DATABASE_URL_TEST`, nome deve terminar em `_test`).
- Auth restrita a um único dono (sem cadastro público, sem log de credenciais, `proxy.ts` protegendo tudo menos `/signin` e `/api/auth/*`) e script `seed:owner`.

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
- 314 testes passando (unitários e de integração).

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
- **Comandos serializados por advisory lock** (`pg_advisory_xact_lock`): um comando por vez, o que torna "conferir saldo e gravar" seguro. Custo baixo por haver um único dono.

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

## Pendências

- **Reset do Neon:** aguarda a `DATABASE_URL` do dono e a confirmação explícita dele. O `prisma migrate reset` é bloqueado quando rodado por agente de IA sem consentimento do dono. Tudo foi validado só no Postgres local.
- **Migração `category_name_ci` no banco de desenvolvimento local:** aplicada só no banco de teste (a suíte aplica sozinha). Aplicar no `finance` com `npx prisma migrate deploy` foi bloqueado para o agente; o dono roda quando quiser.
- **Rate limit do login:** não implementado; deve entrar antes de expor o app.
- **Resolução de nomes no MCP** ("Wi-Fi pago"): na camada de serviços, com busca normalizada; ambiguidade devolve candidatos e nunca escreve.
- Confirmar a política de OAuth do conector do ChatGPT antes da fase de MCP remoto.

## Próxima etapa

1. **1.17 a 1.22** Painel: chamar `ensureInvoices(today())` e `getDashboard(today())` no servidor; primeiro acesso pede o saldo inicial; telas de fatura, histórico, reservas, categorias, recorrentes e parcelas.
2. Depois: MCP (token pessoal primeiro, OAuth depois) e chat integrado.
3. 1.23 (opcional, por último): referência ao financeiro-app.

## Subir o ambiente local

```bash
docker compose up -d          # Postgres 17 local (bancos finance e finance_test)
cp .env.example .env          # ajustar DATABASE_URL, DATABASE_URL_TEST e AUTH_SECRET
npx prisma migrate dev        # aplica as migrações no banco de desenvolvimento
OWNER_NAME=... OWNER_EMAIL=... OWNER_PASSWORD=... npm run seed:owner   # senha com 12+ caracteres
npm run dev                   # http://localhost:3000
```

Verificações:

```bash
npm test                      # Vitest; os testes de integração precisam do Postgres no ar
npm run lint
npx tsc --noEmit
npm run build
```

Para encerrar: `docker compose stop` (preserva os dados; evite `down -v`).
