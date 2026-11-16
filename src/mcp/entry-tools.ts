import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatBrDate } from "@/domain/date";
import { formatBRL } from "@/domain/money";
import { createExpense, deleteExpense, payExpense, updateExpense } from "@/server/services/expenses";
import { createIncome, deleteIncome, receiveIncome, updateIncome } from "@/server/services/incomes";
import { resolveExpense, resolveIncome } from "@/server/services/lookup";
import type { McpDeps } from "./deps";
import {
  amountArg,
  answer,
  categoryArg,
  categoryIdOf,
  dateArg,
  operationIdArg,
  parseAmount,
  parseOptionalAmount,
  priorityArg,
  refArg,
  refusal,
  runOperation,
} from "./write-support";

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const IRREVERSIBLE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const invoiceIdArg = z.string().optional().describe("Fatura explícita (id). Sem ela, vale a fatura que contém a data.");
const invoiceFilterArg = z.string().optional().describe("Restringe a busca pelo nome a uma fatura (id), quando o nome se repete em vários meses.");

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
    runOperation(db, "create_expense", args, async (key) => {
      const amount = parseAmount(args.amount, "amount");
      if (!amount.ok) return refusal(amount);
      const category = await categoryIdOf(db, args.category);
      if (!category.ok) return refusal(category);
      const { name, dueDate, availableFrom, priority, invoiceId } = args;
      const receipt = await createExpense(db, key, { name, amountCents: amount.value, dueDate, availableFrom, priority, categoryId: category.value, invoiceId });
      return answer(receipt, () => `Despesa "${name}" criada: ${formatBRL(amount.value)}, vence ${formatBrDate(dueDate)}.`);
    }),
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
    runOperation(db, "create_income", args, async (key) => {
      const amount = parseAmount(args.amount, "amount");
      if (!amount.ok) return refusal(amount);
      const category = await categoryIdOf(db, args.category);
      if (!category.ok) return refusal(category);
      const { name, expectedDate, invoiceId } = args;
      const receipt = await createIncome(db, key, { name, amountCents: amount.value, expectedDate, categoryId: category.value, invoiceId });
      return answer(receipt, () => `Entrada "${name}" criada: ${formatBRL(amount.value)}, prevista para ${formatBrDate(expectedDate)}.`);
    }),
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
    runOperation(db, "pay_expense", args, async (key) => {
      const paid = parseOptionalAmount(args.amount, "amount");
      if (!paid.ok) return refusal(paid);
      const expense = await resolveExpense(db, args.expense, { pendingOnly: true, invoiceId: args.invoiceId });
      if (!expense.ok) return refusal(expense);
      const paidAt = args.paidAt ?? today();
      const receipt = await payExpense(db, key, { expenseId: expense.value.id, paidAt, paidCents: paid.value, force: args.force }, today());
      return answer(receipt, (r) => `Pagamento de "${expense.value.name}" registrado: ${formatBRL(r.paidCents)} em ${formatBrDate(paidAt)}.`);
    }),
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
    runOperation(db, "receive_income", args, async (key) => {
      const received = parseOptionalAmount(args.amount, "amount");
      if (!received.ok) return refusal(received);
      const income = await resolveIncome(db, args.income, { pendingOnly: true, invoiceId: args.invoiceId });
      if (!income.ok) return refusal(income);
      const receivedAt = args.receivedAt ?? today();
      const receipt = await receiveIncome(db, key, { incomeId: income.value.id, receivedAt, receivedCents: received.value }, today());
      return answer(receipt, (r) => `Recebimento de "${income.value.name}" registrado: ${formatBRL(r.receivedCents)} em ${formatBrDate(receivedAt)}.`);
    }),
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
    runOperation(db, "update_expense", args, async (key) => {
      const amount = parseOptionalAmount(args.amount, "amount");
      if (!amount.ok) return refusal(amount);
      const [expense, category] = [await resolveExpense(db, args.expense, { pendingOnly: true }), await categoryIdOf(db, args.category)];
      if (!expense.ok) return refusal(expense);
      if (!category.ok) return refusal(category);
      const { name, dueDate, availableFrom, priority, moveToInvoiceId } = args;
      const changes = { name, amountCents: amount.value, dueDate, availableFrom, priority, categoryId: category.value, invoiceId: moveToInvoiceId };
      return answer(await updateExpense(db, key, expense.value.id, changes), () => `Despesa "${name ?? expense.value.name}" atualizada.`);
    }),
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
    runOperation(db, "update_income", args, async (key) => {
      const amount = parseOptionalAmount(args.amount, "amount");
      if (!amount.ok) return refusal(amount);
      const [income, category] = [await resolveIncome(db, args.income, { pendingOnly: true }), await categoryIdOf(db, args.category)];
      if (!income.ok) return refusal(income);
      if (!category.ok) return refusal(category);
      const { name, expectedDate, moveToInvoiceId } = args;
      const changes = { name, amountCents: amount.value, expectedDate, categoryId: category.value, invoiceId: moveToInvoiceId };
      return answer(await updateIncome(db, key, income.value.id, changes), () => `Entrada "${name ?? income.value.name}" atualizada.`);
    }),
  );
}

function registerDeletes(server: McpServer, { db }: McpDeps): void {
  const description = (what: string) => `Exclui ${what} ainda não ${what === "uma despesa" ? "paga" : "recebida"}. Confirme com o dono antes.`;
  server.registerTool(
    "delete_expense",
    { title: "Excluir despesa", description: `${description("uma despesa")} Libera as reservas dela.`, inputSchema: { expense: refArg("despesa pendente"), operationId: operationIdArg }, annotations: IRREVERSIBLE },
    (args) =>
      runOperation(db, "delete_expense", args, async (key) => {
        const expense = await resolveExpense(db, args.expense, { pendingOnly: true });
        if (!expense.ok) return refusal(expense);
        return answer(await deleteExpense(db, key, expense.value.id), () => `Despesa "${expense.value.name}" excluída.`);
      }),
  );
  server.registerTool(
    "delete_income",
    { title: "Excluir entrada", description: description("uma entrada"), inputSchema: { income: refArg("entrada a receber"), operationId: operationIdArg }, annotations: IRREVERSIBLE },
    (args) =>
      runOperation(db, "delete_income", args, async (key) => {
        const income = await resolveIncome(db, args.income, { pendingOnly: true });
        if (!income.ok) return refusal(income);
        return answer(await deleteIncome(db, key, income.value.id), () => `Entrada "${income.value.name}" excluída.`);
      }),
  );
}

export function registerEntryTools(server: McpServer, deps: McpDeps): void {
  registerCreateExpense(server, deps);
  registerCreateIncome(server, deps);
  registerPayExpense(server, deps);
  registerReceiveIncome(server, deps);
  registerUpdateExpense(server, deps);
  registerUpdateIncome(server, deps);
  registerDeletes(server, deps);
}
