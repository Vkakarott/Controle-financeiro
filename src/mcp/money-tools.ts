import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatBrDate } from "@/domain/date";
import { formatBRL, type Cents } from "@/domain/money";
import { fail, ok } from "@/domain/result";
import type { CommandBody, Tx } from "@/server/commands/run-command";
import { resolveExpense, type Ref } from "@/server/services/lookup";
import { releaseReservationCommand, reserveForExpenseCommand } from "@/server/services/reservations";
import { adjustRealBalanceCommand, setInvoiceStartDayCommand, setOpeningBalanceCommand } from "@/server/services/settings";
import type { McpDeps } from "./deps";
import { amountArg, dateArg, operationIdArg, parseAmount, parseOptionalAmount, refArg, toolCommand, withResult } from "./write-support";

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

async function activeReservations(db: Tx, expenseId: string) {
  return db.reservation.findMany({ where: { expenseId, status: "active" }, orderBy: { createdAt: "asc" } });
}

function registerReserve(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    expense: refArg("despesa pendente"),
    amount: amountArg("Quanto reservar; padrão o que falta reservar").optional(),
    invoiceId: z.string().optional().describe("Restringe a busca a uma fatura (id)."),
    operationId: operationIdArg,
  };
  const description = "Separa dinheiro do saldo livre para uma despesa. Recusado se passar do saldo livre ou do valor da despesa.";
  server.registerTool("reserve_for_expense", { title: "Reservar para despesa", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "reserve_for_expense",
      args,
      async (tx) => {
        const given = parseOptionalAmount(args.amount, "amount");
        if (!given.ok) return given;
        const expense = await resolveExpense(tx, args.expense, { pendingOnly: true, invoiceId: args.invoiceId });
        if (!expense.ok) return expense;
        const reserved = (await activeReservations(tx, expense.value.id)).reduce((sum, r) => sum + r.amountCents, 0);
        const amountCents: Cents = given.value ?? expense.value.amountCents - reserved;
        const outcome = await reserveForExpenseCommand({ expenseId: expense.value.id, amountCents })(tx);
        return withResult(outcome, { name: expense.value.name, amountCents });
      },
      (r) => `Reservado ${formatBRL(r.amountCents)} para "${r.name}".`,
    ),
  );
}

type ReleaseOne = (reservationId: string) => CommandBody<{ id: string }>;

// Releases every active reservation of the expense inside one transaction: all or nothing, one
// ledger event, and a retry with the same operationId is a replay. `releaseOne` is injectable so a
// test can make one release fail halfway.
export function releaseAllCommand(ref: Ref, releaseOne: ReleaseOne = releaseReservationCommand): CommandBody<{ name: string; releasedCents: Cents; released: string[] }> {
  return async (tx) => {
    const expense = await resolveExpense(tx, ref, { pendingOnly: true });
    if (!expense.ok) return expense;
    const active = await activeReservations(tx, expense.value.id);
    if (active.length === 0) return fail("no_active_reservation", `"${expense.value.name}" não tem reservas ativas.`);
    for (const reservation of active) {
      const released = await releaseOne(reservation.id)(tx);
      if (!released.ok) return released;
    }
    const result = { name: expense.value.name, releasedCents: active.reduce((sum, r) => sum + r.amountCents, 0), released: active.map((r) => r.id) };
    return ok({ type: "reservations.released", payload: { expenseId: expense.value.id, reservations: result.released }, result });
  };
}

function registerRelease(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { expense: refArg("despesa pendente"), operationId: operationIdArg };
  const description = "Libera todas as reservas ativas de uma despesa, de uma vez; o dinheiro volta ao saldo livre.";
  server.registerTool("release_reservations", { title: "Liberar reservas", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(db, "release_reservations", args, releaseAllCommand(args.expense), (r) => `Liberado ${formatBRL(r.releasedCents)} reservado para "${r.name}".`),
  );
}

function registerOpeningBalance(server: McpServer, { db, today }: McpDeps): void {
  const inputSchema = { balance: amountArg("Saldo real da conta (pode ser zero ou negativo)"), date: dateArg("Data do saldo; padrão hoje").optional(), operationId: operationIdArg };
  const description = "Informa o saldo real da conta no início do uso. Só pode ser feito uma vez; depois use adjust_real_balance.";
  server.registerTool("set_opening_balance", { title: "Informar saldo inicial", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "set_opening_balance",
      args,
      async (tx) => {
        const balance = parseAmount(args.balance, "balance");
        if (!balance.ok) return balance;
        const date = args.date ?? today();
        return withResult(await setOpeningBalanceCommand({ balanceCents: balance.value, date }, today())(tx), { date });
      },
      (r) => `Saldo inicial registrado: ${formatBRL(r.balanceCents)} em ${formatBrDate(r.date)}.`,
    ),
  );
}

function registerAdjust(server: McpServer, { db, today }: McpDeps): void {
  const inputSchema = {
    realBalance: amountArg("Saldo real que o banco mostrava ao fim do dia escolhido"),
    date: dateArg("Data; padrão hoje").optional(),
    reason: z.string().optional().describe("Motivo, se o dono disser (ex.: tarifa)."),
    operationId: operationIdArg,
  };
  const description = "Corrige o saldo real para o valor que o banco mostra; a diferença vira um ajuste datado.";
  server.registerTool("adjust_real_balance", { title: "Ajustar saldo real", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "adjust_real_balance",
      args,
      async (tx) => {
        const target = parseAmount(args.realBalance, "realBalance");
        if (!target.ok) return target;
        const input = { targetCents: target.value, date: args.date ?? today(), reason: args.reason };
        return withResult(await adjustRealBalanceCommand(input, today())(tx), { targetCents: target.value });
      },
      (r) => `Saldo ajustado para ${formatBRL(r.targetCents)} (diferença de ${formatBRL(r.deltaCents)}).`,
    ),
  );
}

function registerStartDay(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { day: z.number().int().describe("Dia de 1 a 28."), operationId: operationIdArg };
  const description = "Muda o dia em que as faturas começam. Só vale para faturas criadas daqui em diante.";
  server.registerTool("set_invoice_start_day", { title: "Dia de início da fatura", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(db, "set_invoice_start_day", args, setInvoiceStartDayCommand(args.day), (r) => `Faturas novas começam no dia ${r.day}.`),
  );
}

export function registerMoneyTools(server: McpServer, deps: McpDeps): void {
  registerReserve(server, deps);
  registerRelease(server, deps);
  registerOpeningBalance(server, deps);
  registerAdjust(server, deps);
  registerStartDay(server, deps);
}
