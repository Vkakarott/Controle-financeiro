import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatBrDate } from "@/domain/date";
import { formatBRL } from "@/domain/money";
import { createExpenseCommand, deleteExpenseCommand, payExpenseCommand, updateExpenseCommand } from "@/server/services/expenses";
import { createIncomeCommand, deleteIncomeCommand, receiveIncomeCommand, updateIncomeCommand } from "@/server/services/incomes";
import { resolveExpense, resolveIncome } from "@/server/services/lookup";
import type { McpDeps } from "./deps";
import { amountArg, categoryArg, categoryIdOf, dateArg, operationIdArg, parseAmount, parseOptionalAmount, priorityArg, refArg, toolCommand, withResult } from "./write-support";

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const IRREVERSIBLE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const invoiceIdArg = z.string().optional().describe("Fatura explícita (id). Sem ela, vale a fatura que contém a data.");
const invoiceFilterArg = z.string().optional().describe("Restringe a busca a uma fatura (id), quando o nome se repete em vários meses.");

function registerCreateExpense(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    name: z.string().min(1).describe("Nome da despesa."),
    amount: amountArg("Valor"),
    dueDate: dateArg("Vencimento"),
    availableFrom: dateArg("Liberada para pagamento a partir de").optional(),
    priority: priorityArg,
    category: categoryArg,
    invoiceId: invoiceIdArg,
    operationId: operationIdArg,
  };
  server.registerTool("create_expense", { title: "Criar despesa", description: "Lança uma despesa avulsa.", inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "create_expense",
      args,
      async (tx) => {
        const amount = parseAmount(args.amount, "amount");
        if (!amount.ok) return amount;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { name, dueDate, availableFrom, priority, invoiceId } = args;
        const input = { name, amountCents: amount.value, dueDate, availableFrom, priority, categoryId: category.value, invoiceId };
        return withResult(await createExpenseCommand(input)(tx), { name, amountCents: amount.value, dueDate });
      },
      (r) => `Despesa "${r.name}" criada: ${formatBRL(r.amountCents)}, vence ${formatBrDate(r.dueDate)}.`,
    ),
  );
}

function registerCreateIncome(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    name: z.string().min(1).describe("Nome da entrada."),
    amount: amountArg("Valor"),
    expectedDate: dateArg("Data prevista"),
    category: categoryArg,
    invoiceId: invoiceIdArg,
    operationId: operationIdArg,
  };
  server.registerTool("create_income", { title: "Criar entrada", description: "Lança uma entrada (dinheiro a receber).", inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "create_income",
      args,
      async (tx) => {
        const amount = parseAmount(args.amount, "amount");
        if (!amount.ok) return amount;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { name, expectedDate, invoiceId } = args;
        const input = { name, amountCents: amount.value, expectedDate, categoryId: category.value, invoiceId };
        return withResult(await createIncomeCommand(input)(tx), { name, amountCents: amount.value, expectedDate });
      },
      (r) => `Entrada "${r.name}" criada: ${formatBRL(r.amountCents)}, prevista para ${formatBrDate(r.expectedDate)}.`,
    ),
  );
}

function registerPayExpense(server: McpServer, { db, today }: McpDeps): void {
  const inputSchema = {
    expense: refArg("despesa"),
    paidAt: dateArg("Data do pagamento; padrão hoje").optional(),
    amount: amountArg("Valor pago; padrão o valor da despesa").optional(),
    force: z.boolean().optional().describe("Pagar mesmo antes da data de liberação. Só com confirmação do dono."),
    invoiceId: invoiceFilterArg,
    operationId: operationIdArg,
  };
  const description = "Registra o pagamento de uma despesa pendente. Não há estorno: confirme valor e data com o dono antes. Consome as reservas da despesa.";
  server.registerTool("pay_expense", { title: "Pagar despesa", description, inputSchema, annotations: IRREVERSIBLE }, (args) =>
    toolCommand(
      db,
      "pay_expense",
      args,
      async (tx) => {
        const paid = parseOptionalAmount(args.amount, "amount");
        if (!paid.ok) return paid;
        const expense = await resolveExpense(tx, args.expense, { pendingOnly: true, invoiceId: args.invoiceId });
        if (!expense.ok) return expense;
        const paidAt = args.paidAt ?? today();
        const outcome = await payExpenseCommand({ expenseId: expense.value.id, paidAt, paidCents: paid.value, force: args.force }, today())(tx);
        return withResult(outcome, { name: expense.value.name, paidAt });
      },
      (r) => `Pagamento de "${r.name}" registrado: ${formatBRL(r.paidCents)} em ${formatBrDate(r.paidAt)}.`,
    ),
  );
}

function registerReceiveIncome(server: McpServer, { db, today }: McpDeps): void {
  const inputSchema = {
    income: refArg("entrada"),
    receivedAt: dateArg("Data do recebimento; padrão hoje").optional(),
    amount: amountArg("Valor recebido; padrão o valor previsto").optional(),
    invoiceId: invoiceFilterArg,
    operationId: operationIdArg,
  };
  const description = "Registra o recebimento de uma entrada. Não há estorno: confirme valor e data com o dono antes.";
  server.registerTool("receive_income", { title: "Receber entrada", description, inputSchema, annotations: IRREVERSIBLE }, (args) =>
    toolCommand(
      db,
      "receive_income",
      args,
      async (tx) => {
        const received = parseOptionalAmount(args.amount, "amount");
        if (!received.ok) return received;
        const income = await resolveIncome(tx, args.income, { pendingOnly: true, invoiceId: args.invoiceId });
        if (!income.ok) return income;
        const receivedAt = args.receivedAt ?? today();
        const outcome = await receiveIncomeCommand({ incomeId: income.value.id, receivedAt, receivedCents: received.value }, today())(tx);
        return withResult(outcome, { name: income.value.name, receivedAt });
      },
      (r) => `Recebimento de "${r.name}" registrado: ${formatBRL(r.receivedCents)} em ${formatBrDate(r.receivedAt)}.`,
    ),
  );
}

function registerUpdateExpense(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    expense: refArg("despesa pendente"),
    name: z.string().min(1).optional(),
    amount: amountArg("Novo valor").optional(),
    dueDate: dateArg("Novo vencimento").optional(),
    availableFrom: dateArg("Liberada a partir de; null remove").nullable().optional(),
    priority: priorityArg,
    category: categoryArg,
    moveToInvoiceId: z.string().optional().describe("Move para outra fatura (não vale para recorrência ou parcela)."),
    operationId: operationIdArg,
  };
  const description = "Altera uma despesa pendente; só os campos informados mudam. Mudar o vencimento não troca a fatura.";
  server.registerTool("update_expense", { title: "Editar despesa", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "update_expense",
      args,
      async (tx) => {
        const amount = parseOptionalAmount(args.amount, "amount");
        if (!amount.ok) return amount;
        const expense = await resolveExpense(tx, args.expense, { pendingOnly: true });
        if (!expense.ok) return expense;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { name, dueDate, availableFrom, priority, moveToInvoiceId } = args;
        const changes = { name, amountCents: amount.value, dueDate, availableFrom, priority, categoryId: category.value, invoiceId: moveToInvoiceId };
        return withResult(await updateExpenseCommand(expense.value.id, changes)(tx), { name: name ?? expense.value.name });
      },
      (r) => `Despesa "${r.name}" atualizada.`,
    ),
  );
}

function registerUpdateIncome(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    income: refArg("entrada a receber"),
    name: z.string().min(1).optional(),
    amount: amountArg("Novo valor").optional(),
    expectedDate: dateArg("Nova data prevista").optional(),
    category: categoryArg,
    moveToInvoiceId: z.string().optional().describe("Move para outra fatura (não vale para recorrência)."),
    operationId: operationIdArg,
  };
  const description = "Altera uma entrada ainda não recebida; só os campos informados mudam. Mudar a data não troca a fatura.";
  server.registerTool("update_income", { title: "Editar entrada", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "update_income",
      args,
      async (tx) => {
        const amount = parseOptionalAmount(args.amount, "amount");
        if (!amount.ok) return amount;
        const income = await resolveIncome(tx, args.income, { pendingOnly: true });
        if (!income.ok) return income;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { name, expectedDate, moveToInvoiceId } = args;
        const changes = { name, amountCents: amount.value, expectedDate, categoryId: category.value, invoiceId: moveToInvoiceId };
        return withResult(await updateIncomeCommand(income.value.id, changes)(tx), { name: name ?? income.value.name });
      },
      (r) => `Entrada "${r.name}" atualizada.`,
    ),
  );
}

function registerDeleteExpense(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { expense: refArg("despesa pendente"), operationId: operationIdArg };
  const description = "Exclui uma despesa ainda não paga e libera as reservas dela. Confirme com o dono antes.";
  server.registerTool("delete_expense", { title: "Excluir despesa", description, inputSchema, annotations: IRREVERSIBLE }, (args) =>
    toolCommand(
      db,
      "delete_expense",
      args,
      async (tx) => {
        const expense = await resolveExpense(tx, args.expense, { pendingOnly: true });
        if (!expense.ok) return expense;
        return withResult(await deleteExpenseCommand(expense.value.id)(tx), { name: expense.value.name });
      },
      (r) => `Despesa "${r.name}" excluída.`,
    ),
  );
}

function registerDeleteIncome(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { income: refArg("entrada a receber"), operationId: operationIdArg };
  const description = "Exclui uma entrada ainda não recebida. Confirme com o dono antes.";
  server.registerTool("delete_income", { title: "Excluir entrada", description, inputSchema, annotations: IRREVERSIBLE }, (args) =>
    toolCommand(
      db,
      "delete_income",
      args,
      async (tx) => {
        const income = await resolveIncome(tx, args.income, { pendingOnly: true });
        if (!income.ok) return income;
        return withResult(await deleteIncomeCommand(income.value.id)(tx), { name: income.value.name });
      },
      (r) => `Entrada "${r.name}" excluída.`,
    ),
  );
}

export function registerEntryTools(server: McpServer, deps: McpDeps): void {
  registerCreateExpense(server, deps);
  registerCreateIncome(server, deps);
  registerPayExpense(server, deps);
  registerReceiveIncome(server, deps);
  registerUpdateExpense(server, deps);
  registerUpdateIncome(server, deps);
  registerDeleteExpense(server, deps);
  registerDeleteIncome(server, deps);
}
