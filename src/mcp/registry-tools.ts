import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatBRL } from "@/domain/money";
import { createCategoryCommand, deleteCategoryCommand, renameCategoryCommand } from "@/server/services/categories";
import { createInstallmentPlanCommand, deleteInstallmentPlanCommand, updateInstallmentPlanCommand } from "@/server/services/installment-plans";
import { resolveCategory, resolvePlan, resolveTemplate } from "@/server/services/lookup";
import { createRecurringTemplateCommand, deleteRecurringTemplateCommand, updateRecurringTemplateCommand } from "@/server/services/recurring-templates";
import type { McpDeps } from "./deps";
import { amountArg, categoryArg, categoryIdOf, dateArg, operationIdArg, parseAmount, parseOptionalAmount, priorityArg, refArg, toolCommand, withResult } from "./write-support";

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

function registerCategoryTools(server: McpServer, { db }: McpDeps): void {
  const create = { name: z.string().min(1).describe("Nome da categoria."), operationId: operationIdArg };
  server.registerTool("create_category", { title: "Criar categoria", description: "Cria uma categoria (o nome de uma excluída a traz de volta).", inputSchema: create, annotations: WRITE }, (args) =>
    toolCommand(db, "create_category", args, async (tx) => withResult(await createCategoryCommand({ name: args.name })(tx), { name: args.name }), (r) =>
      r.restored ? `Categoria "${r.name}" restaurada.` : `Categoria "${r.name}" criada.`,
    ),
  );
  const rename = { category: refArg("categoria"), newName: z.string().min(1), operationId: operationIdArg };
  server.registerTool("rename_category", { title: "Renomear categoria", inputSchema: rename, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "rename_category",
      args,
      async (tx) => {
        const category = await resolveCategory(tx, args.category);
        if (!category.ok) return category;
        return withResult(await renameCategoryCommand(category.value.id, { name: args.newName })(tx), { name: args.newName });
      },
      (r) => `Categoria renomeada para "${r.name}".`,
    ),
  );
  const remove = { category: refArg("categoria"), operationId: operationIdArg };
  const description = "Exclui uma categoria. Lançamentos antigos mantêm o vínculo no histórico.";
  server.registerTool("delete_category", { title: "Excluir categoria", description, inputSchema: remove, annotations: REMOVE }, (args) =>
    toolCommand(
      db,
      "delete_category",
      args,
      async (tx) => {
        const category = await resolveCategory(tx, args.category);
        if (!category.ok) return category;
        return withResult(await deleteCategoryCommand(category.value.id)(tx), { name: category.value.name });
      },
      (r) => `Categoria "${r.name}" excluída.`,
    ),
  );
}

const templateFields = {
  name: z.string().min(1),
  amount: amountArg("Valor"),
  dayOfMonth: z.number().int().describe("Dia do mês, 1 a 31 (meses curtos usam o último dia)."),
  priority: priorityArg.describe("Só para despesas."),
  availableDaysBeforeDue: z.number().int().nullable().optional().describe("Só para despesas: liberar N dias antes do vencimento."),
  startDate: dateArg("Começa em; vazio = desde já").nullable().optional(),
  months: z.number().int().nullable().optional().describe("Por quantos meses; vazio = sem fim; exige startDate."),
  category: categoryArg,
};

function registerCreateTemplate(server: McpServer, { db }: McpDeps): void {
  const inputSchema = { kind: z.enum(["expense", "income"]).describe("expense (despesa) ou income (entrada)."), ...templateFields, operationId: operationIdArg };
  const description = "Cria uma recorrência mensal. Ela entra a partir da fatura atual, nunca em faturas passadas.";
  server.registerTool("create_recurring", { title: "Criar recorrência", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "create_recurring",
      args,
      async (tx) => {
        const amount = parseAmount(args.amount, "amount");
        if (!amount.ok) return amount;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { kind, name, dayOfMonth, priority, availableDaysBeforeDue, startDate, months } = args;
        const input = { kind, name, amountCents: amount.value, dayOfMonth, priority, availableDaysBeforeDue, startDate, months, categoryId: category.value };
        return withResult(await createRecurringTemplateCommand(input)(tx), { name, amountCents: amount.value, dayOfMonth });
      },
      (r) => `Recorrência "${r.name}" criada: ${formatBRL(r.amountCents)} todo dia ${r.dayOfMonth}.`,
    ),
  );
}

function registerUpdateTemplate(server: McpServer, { db }: McpDeps): void {
  const update = { recurring: refArg("recorrência"), ...templateFields, name: z.string().min(1).optional(), amount: amountArg("Valor").optional(), dayOfMonth: z.number().int().optional(), operationId: operationIdArg };
  const description = "Altera uma recorrência; vale para as próximas faturas. Lançamentos já criados não mudam.";
  server.registerTool("update_recurring", { title: "Editar recorrência", description, inputSchema: update, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "update_recurring",
      args,
      async (tx) => {
        const amount = parseOptionalAmount(args.amount, "amount");
        if (!amount.ok) return amount;
        const template = await resolveTemplate(tx, args.recurring);
        if (!template.ok) return template;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { name, dayOfMonth, priority, availableDaysBeforeDue, startDate, months } = args;
        const changes = { name, amountCents: amount.value, dayOfMonth, priority, availableDaysBeforeDue, startDate, months, categoryId: category.value };
        return withResult(await updateRecurringTemplateCommand(template.value.id, changes)(tx), { name: name ?? template.value.name });
      },
      (r) => `Recorrência "${r.name}" atualizada.`,
    ),
  );
}

function registerDeleteTemplate(server: McpServer, { db }: McpDeps): void {
  const remove = { recurring: refArg("recorrência"), operationId: operationIdArg };
  server.registerTool("delete_recurring", { title: "Excluir recorrência", description: "Para de lançar nas próximas faturas; o que já foi lançado fica.", inputSchema: remove, annotations: REMOVE }, (args) =>
    toolCommand(
      db,
      "delete_recurring",
      args,
      async (tx) => {
        const template = await resolveTemplate(tx, args.recurring);
        if (!template.ok) return template;
        return withResult(await deleteRecurringTemplateCommand(template.value.id)(tx), { name: template.value.name });
      },
      (r) => `Recorrência "${r.name}" excluída.`,
    ),
  );
}

function registerCreatePlan(server: McpServer, { db }: McpDeps): void {
  const inputSchema = {
    description: z.string().min(1).describe("O que foi comprado."),
    installmentAmount: amountArg("Valor de cada parcela"),
    totalInstallments: z.number().int().describe("Quantidade de parcelas."),
    firstDueDate: dateArg("Vencimento da 1ª parcela"),
    dayOfMonth: z.number().int().optional().describe("Dia de vencimento; padrão o dia da 1ª parcela."),
    priority: priorityArg,
    category: categoryArg,
    invoiceId: z.string().optional().describe("Fatura da 1ª parcela, se a data não bastar."),
    operationId: operationIdArg,
  };
  const description = "Cria uma compra parcelada. Parcelas de faturas já passadas contam como pagas fora do app.";
  server.registerTool("create_installment_plan", { title: "Criar parcelamento", description, inputSchema, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "create_installment_plan",
      args,
      async (tx) => {
        const amount = parseAmount(args.installmentAmount, "installmentAmount");
        if (!amount.ok) return amount;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { description: name, totalInstallments, firstDueDate, dayOfMonth, priority, invoiceId } = args;
        const input = { description: name, amountCents: amount.value, totalInstallments, firstDueDate, dayOfMonth, priority, invoiceId, categoryId: category.value };
        return withResult(await createInstallmentPlanCommand(input)(tx), { name, totalInstallments, amountCents: amount.value });
      },
      (r) => `Parcelamento "${r.name}" criado: ${r.totalInstallments}x ${formatBRL(r.amountCents)}.`,
    ),
  );
}

function registerUpdatePlan(server: McpServer, { db }: McpDeps): void {
  const update = {
    plan: refArg("compra parcelada"),
    description: z.string().min(1).optional(),
    installmentAmount: amountArg("Novo valor da parcela").optional(),
    totalInstallments: z.number().int().optional(),
    dayOfMonth: z.number().int().optional(),
    priority: priorityArg,
    category: categoryArg,
    operationId: operationIdArg,
  };
  server.registerTool("update_installment_plan", { title: "Editar parcelamento", description: "Vale para as próximas parcelas; as lançadas não mudam.", inputSchema: update, annotations: WRITE }, (args) =>
    toolCommand(
      db,
      "update_installment_plan",
      args,
      async (tx) => {
        const amount = parseOptionalAmount(args.installmentAmount, "installmentAmount");
        if (!amount.ok) return amount;
        const plan = await resolvePlan(tx, args.plan);
        if (!plan.ok) return plan;
        const category = await categoryIdOf(tx, args.category);
        if (!category.ok) return category;
        const { description, totalInstallments, dayOfMonth, priority } = args;
        const changes = { description, amountCents: amount.value, totalInstallments, dayOfMonth, priority, categoryId: category.value };
        return withResult(await updateInstallmentPlanCommand(plan.value.id, changes)(tx), { name: description ?? plan.value.description });
      },
      (r) => `Parcelamento "${r.name}" atualizado.`,
    ),
  );
}

function registerDeletePlan(server: McpServer, { db }: McpDeps): void {
  const remove = { plan: refArg("compra parcelada"), operationId: operationIdArg };
  server.registerTool("delete_installment_plan", { title: "Excluir parcelamento", description: "Interrompe as próximas parcelas; as lançadas ficam.", inputSchema: remove, annotations: REMOVE }, (args) =>
    toolCommand(
      db,
      "delete_installment_plan",
      args,
      async (tx) => {
        const plan = await resolvePlan(tx, args.plan);
        if (!plan.ok) return plan;
        return withResult(await deleteInstallmentPlanCommand(plan.value.id)(tx), { name: plan.value.description });
      },
      (r) => `Parcelamento "${r.name}" excluído.`,
    ),
  );
}

export function registerRegistryTools(server: McpServer, deps: McpDeps): void {
  registerCategoryTools(server, deps);
  registerCreateTemplate(server, deps);
  registerUpdateTemplate(server, deps);
  registerDeleteTemplate(server, deps);
  registerCreatePlan(server, deps);
  registerUpdatePlan(server, deps);
  registerDeletePlan(server, deps);
}
