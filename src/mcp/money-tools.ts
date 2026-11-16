import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { formatBrDate } from "@/domain/date";
import { formatBRL, type Cents } from "@/domain/money";
import type { PrismaClient } from "@/generated/prisma/client";
import { resolveExpense } from "@/server/services/lookup";
import { releaseReservation, reserveForExpense } from "@/server/services/reservations";
import { adjustRealBalance, setInvoiceStartDay, setOpeningBalance } from "@/server/services/settings";
import type { McpDeps } from "./deps";
import { failure, success } from "./results";
import { amountArg, answer, dateArg, operationIdArg, parseAmount, parseOptionalAmount, refArg, refusal, runOperation } from "./write-support";

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

async function activeReservations(db: PrismaClient, expenseId: string) {
  return db.reservation.findMany({ where: { expenseId, status: "active" }, orderBy: { createdAt: "asc" } });
}

function registerReserve(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    expense: refArg("despesa pendente"),
    amount: amountArg("Quanto reservar; padrão o que falta reservar").optional(),
    invoiceId: z.string().optional().describe("Restringe a busca pelo nome a uma fatura (id)."),
    operationId: operationIdArg,
  };
  const description = "Separa dinheiro do saldo livre para uma despesa. Recusado se passar do saldo livre ou do valor da despesa.";
  server.registerTool("reserve_for_expense", { title: "Reservar para despesa", description, inputSchema, annotations: WRITE }, (args) =>
    runOperation(db, "reserve_for_expense", args, async (key) => {
      const given = parseOptionalAmount(args.amount, "amount");
      if (!given.ok) return refusal(given);
      const expense = await resolveExpense(db, args.expense, { pendingOnly: true, invoiceId: args.invoiceId });
      if (!expense.ok) return refusal(expense);
      const reserved = (await activeReservations(db, expense.value.id)).reduce((sum, r) => sum + r.amountCents, 0);
      const amountCents: Cents = given.value ?? expense.value.amountCents - reserved;
      const receipt = await reserveForExpense(db, key, { expenseId: expense.value.id, amountCents });
      return answer(receipt, () => `Reservado ${formatBRL(amountCents)} para "${expense.value.name}".`);
    }),
  );
}

// Each reservation is its own command with its own key, so a retry finishes what is left.
async function releaseAll(db: PrismaClient, key: string, expenseId: string, name: string): Promise<CallToolResult> {
  const active = await activeReservations(db, expenseId);
  if (active.length === 0) return failure({ code: "no_active_reservation", message: `"${name}" não tem reservas ativas.` });
  for (const reservation of active) {
    const receipt = await releaseReservation(db, `${key}:${reservation.id}`, reservation.id);
    if (!receipt.ok) return refusal(receipt);
  }
  const total = active.reduce((sum, r) => sum + r.amountCents, 0);
  return success(`Liberado ${formatBRL(total)} reservado para "${name}".`, { released: active.map((r) => r.id) });
}

function registerRelease(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { expense: refArg("despesa pendente"), operationId: operationIdArg };
  const description = "Libera todas as reservas ativas de uma despesa; o dinheiro volta ao saldo livre.";
  server.registerTool("release_reservations", { title: "Liberar reservas", description, inputSchema, annotations: WRITE }, (args) =>
    runOperation(db, "release_reservations", args, async (key) => {
      const expense = await resolveExpense(db, args.expense, { pendingOnly: true });
      return expense.ok ? releaseAll(db, key, expense.value.id, expense.value.name) : refusal(expense);
    }),
  );
}

function registerOpeningBalance(server: McpServer, { db, today }: McpDeps): void {
  const inputSchema = { balance: amountArg("Saldo real da conta (pode ser zero ou negativo)"), date: dateArg("Data do saldo; padrão hoje").optional(), operationId: operationIdArg };
  const description = "Informa o saldo real da conta no início do uso. Só pode ser feito uma vez; depois use adjust_real_balance.";
  server.registerTool("set_opening_balance", { title: "Informar saldo inicial", description, inputSchema, annotations: WRITE }, (args) =>
    runOperation(db, "set_opening_balance", args, async (key) => {
      const balance = parseAmount(args.balance, "balance");
      if (!balance.ok) return refusal(balance);
      const date = args.date ?? today();
      const receipt = await setOpeningBalance(db, key, { balanceCents: balance.value, date });
      return answer(receipt, () => `Saldo inicial registrado: ${formatBRL(balance.value)} em ${formatBrDate(date)}.`);
    }),
  );
}

function registerAdjust(server: McpServer, { db, today }: McpDeps): void {
  const inputSchema = {
    realBalance: amountArg("Saldo real que o banco mostra agora"),
    date: dateArg("Data; padrão hoje").optional(),
    reason: z.string().optional().describe("Motivo, se o dono disser (ex.: tarifa)."),
    operationId: operationIdArg,
  };
  const description = "Corrige o saldo real para o valor que o banco mostra; a diferença vira um ajuste datado.";
  server.registerTool("adjust_real_balance", { title: "Ajustar saldo real", description, inputSchema, annotations: WRITE }, (args) =>
    runOperation(db, "adjust_real_balance", args, async (key) => {
      const target = parseAmount(args.realBalance, "realBalance");
      if (!target.ok) return refusal(target);
      const receipt = await adjustRealBalance(db, key, { targetCents: target.value, date: args.date ?? today(), reason: args.reason }, today());
      return answer(receipt, (r) => `Saldo ajustado para ${formatBRL(target.value)} (diferença de ${formatBRL(r.deltaCents)}).`);
    }),
  );
}

function registerStartDay(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { day: z.number().int().describe("Dia de 1 a 28."), operationId: operationIdArg };
  const description = "Muda o dia em que as faturas começam. Só vale para faturas criadas daqui em diante.";
  server.registerTool("set_invoice_start_day", { title: "Dia de início da fatura", description, inputSchema, annotations: WRITE }, (args) =>
    runOperation(db, "set_invoice_start_day", args, async (key) => answer(await setInvoiceStartDay(db, key, args.day), (r) => `Faturas novas começam no dia ${r.day}.`)),
  );
}

export function registerMoneyTools(server: McpServer, deps: McpDeps): void {
  registerReserve(server, deps);
  registerRelease(server, deps);
  registerOpeningBalance(server, deps);
  registerAdjust(server, deps);
  registerStartDay(server, deps);
}
