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
- 187 testes passando no total.

## Decisões aprovadas

- **Faturas sobrepostas:** toda entrada, despesa e reserva tem `invoiceId` explícito; a atribuição não depende só da data. Saldo por fatura usa esse campo.
- **Fatura anterior** fica na tela "em trânsito" só enquanto não estiver quitada; o **histórico de todas as faturas** (abertas, fechadas, quitadas) fica sempre acessível, com seletor de fatura e os mesmos totais.
- **Dia de início da fatura** configurável, de 1 a 28 (`Settings.invoiceStartDay`, padrão 1). Mudar o dia só vale para faturas novas.
- **Reserva (padrão):** reduz o saldo livre desde a criação até liberar ou pagar; pagar consome; reservar acima do saldo livre é rejeitado.
- **Saldo inicial:** o sistema pede o saldo real no primeiro acesso.
- **financeiro-app** é só referência: não migrar dados; tarefa 1.23 opcional e por último.
- Valores em centavos (`Int`), exclusão lógica, idempotência por `idempotencyKey` no ledger.

## Decisões minhas e custo se estiverem erradas

| Decisão | Custo se errada |
|---|---|
| Prisma 7 com adapter-pg | Voltar ao Prisma 6 custa meio dia; schema não muda |
| `next-auth@5.0.0-beta.32` (v5 ainda sem versão estável) | Auth tem ~40 linhas; trocar é barato |
| Recharts na 2.15 (a 3.x existe; `ui/chart.tsx` do shadcn é para a 2.x) | Reavaliar ao fazer o gráfico de projeção |
| Datas como string `YYYY-MM-DD`, sem fuso; "hoje" entra como parâmetro | Baixo; o servidor precisa passar "hoje" no fuso de São Paulo |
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

## Pendências

- **Reset do Neon:** aguarda a `DATABASE_URL` do dono e a confirmação explícita dele. O `prisma migrate reset` é bloqueado quando rodado por agente de IA sem consentimento do dono. Tudo foi validado só no Postgres local.
- **Rate limit do login:** não implementado; deve entrar antes de expor o app.
- **Resolução de nomes no MCP** ("Wi-Fi pago"): na camada de serviços, com busca normalizada; ambiguidade devolve candidatos e nunca escreve.
- Confirmar a política de OAuth do conector do ChatGPT antes da fase de MCP remoto.

## Próxima etapa

1. **1.10** Schema Prisma completo: `Settings` (com `invoiceStartDay`), `Category`, `Invoice`, `Income` e `Expense` (ambos com `invoiceId`), `Reservation`, `RecurringTemplate`, `InstallmentPlan`, `LedgerEvent` (`seq`, `idempotencyKey` único), com constraints em SQL (valor > 0).
2. **1.11** `runCommand(key, fn)`: evento do ledger e mudança na mesma transação.
3. **1.12 a 1.14** Serviços de despesa, entrada e reserva.
4. **1.15** `ensureInvoices(today)`: cria as faturas que faltam, fecha a vencida, materializa recorrentes e parcelas.
5. **1.16** `getDashboard`: saldos, visão "em trânsito", histórico de todas as faturas, opções do seletor e projeção.
6. Depois: painel (1.17 a 1.22), MCP (token pessoal primeiro, OAuth depois), chat integrado.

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
