import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadPanel } from "@/server/panel";
import { listCategories } from "@/server/services/categories";
import { listInstallmentPlans } from "@/server/services/installment-plans";
import { searchEntries } from "@/server/services/lookup";
import { listRecurringTemplates } from "@/server/services/recurring-templates";
import type { McpDeps } from "./deps";
import { failure, success } from "./results";
import { balancesView, expenseView, incomeView, invoiceView, planView, projectionView, templateView, upcomingView } from "./views";

// Reading first makes sure the invoices up to today exist and their recurring entries and
// installments are launched (the same upkeep as opening the panel), so these tools can write and
// are not marked read-only. The upkeep is idempotent and never destroys anything.
const READ = { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false } as const;
// Pure reads, with no upkeep.
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

function registerSummary(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    "get_summary",
    {
      title: "Resumo financeiro",
      description:
        "Saldos (real, reservado, livre), fatura aberta, faturas fechadas com pendências e os 10 próximos vencimentos. Comece por aqui. Antes de ler, cria as faturas que faltam até hoje e lança recorrências e parcelas delas (como ao abrir o painel).",
      annotations: READ,
    },
    async () => {
      const { dashboard, warning } = await loadPanel(deps.db, deps.today());
      if (!dashboard.balances) return success("O saldo inicial ainda não foi informado. Pergunte ao dono quanto há na conta hoje e use set_opening_balance.");
      return success(`Resumo de ${dashboard.today}.`, {
        today: dashboard.today,
        warning,
        balances: balancesView(dashboard.balances),
        openInvoice: dashboard.transit.open && invoiceView(dashboard.transit.open),
        closedWithPending: dashboard.transit.closed.map(invoiceView),
        upcoming: dashboard.upcoming.slice(0, 10).map(upcomingView),
      });
    },
  );
}

function registerInvoices(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    "list_invoices",
    { title: "Listar faturas", description: "Todas as faturas (futuras, aberta, fechadas e quitadas), da mais nova para a mais antiga, com totais.", annotations: READ },
    async () => {
      const { dashboard } = await loadPanel(deps.db, deps.today());
      return success(`${dashboard.history.length} faturas.`, dashboard.history.map(invoiceView));
    },
  );
  server.registerTool(
    "get_invoice",
    {
      title: "Detalhar fatura",
      description: "Totais, despesas e entradas de uma fatura (com ids). Sem invoiceId, mostra a fatura aberta.",
      inputSchema: { invoiceId: z.string().optional().describe("Id da fatura (veja list_invoices).") },
      annotations: READ,
    },
    async ({ invoiceId }) => {
      const { dashboard } = await loadPanel(deps.db, deps.today(), { invoiceId });
      const selected = dashboard.selected;
      if (!selected) return failure({ code: "invoice_not_found", message: "Nenhuma fatura encontrada." });
      if (invoiceId && selected.summary.invoiceId !== invoiceId) return failure({ code: "invoice_not_found", message: "Fatura não encontrada." });
      return success(`Fatura de ${invoiceView(selected.summary).name}.`, {
        invoice: invoiceView(selected.summary),
        expenses: selected.expenses.map(expenseView),
        incomes: selected.incomes.map(incomeView),
      });
    },
  );
}

function registerUpcomingAndProjection(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    "get_upcoming",
    {
      title: "Próximos vencimentos",
      description: "Despesas pendentes de todas as faturas, por vencimento e depois prioridade. Inclui atrasadas e as ainda não liberadas.",
      inputSchema: { limit: z.number().int().min(1).max(100).optional().describe("Máximo de itens (padrão 20).") },
      annotations: READ,
    },
    async ({ limit }) => {
      const { dashboard } = await loadPanel(deps.db, deps.today());
      return success(`${dashboard.upcoming.length} despesas pendentes.`, dashboard.upcoming.slice(0, limit ?? 20).map(upcomingView));
    },
  );
  server.registerTool(
    "get_projection",
    {
      title: "Projeção do saldo",
      description: "Saldo real previsto ao fim de cada fatura, somando o que está previsto (recorrentes e parcelas incluídos). Reservas não contam.",
      inputSchema: { invoices: z.number().int().min(1).max(24).optional().describe("Quantas faturas projetar (padrão 6).") },
      annotations: READ,
    },
    async ({ invoices }) => {
      const { dashboard } = await loadPanel(deps.db, deps.today(), { projectionCount: invoices });
      if (!dashboard.balances) return success("Sem saldo inicial ainda; não há como projetar.");
      return success("Projeção do saldo.", dashboard.projection.map(projectionView));
    },
  );
}

function registerSearch(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    "search_entries",
    {
      title: "Buscar lançamentos",
      description: "Encontra despesas e entradas pelo nome, sem diferenciar acentos, maiúsculas ou hífens (\"wifi\" acha \"Wi-Fi\").",
      inputSchema: {
        name: z.string().min(1).describe("Nome ou parte do nome."),
        kind: z.enum(["expense", "income", "any"]).optional().describe("Só despesas, só entradas ou ambas (padrão)."),
        pendingOnly: z.boolean().optional().describe("Só o que ainda não foi pago ou recebido."),
      },
      annotations: READ_ONLY,
    },
    async ({ name, kind, pendingOnly }) => {
      const found = await searchEntries(deps.db, name, { kind, pendingOnly });
      const total = found.expenses.length + found.incomes.length;
      return success(total === 0 ? `Nada encontrado para "${name}".` : `${total} lançamento(s) para "${name}".`, {
        expenses: found.expenses.map(expenseView),
        incomes: found.incomes.map(incomeView),
      });
    },
  );
}

function registerRegistry(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    "list_registry",
    { title: "Listar cadastros", description: "Categorias, recorrências e compras parceladas ativas.", annotations: READ_ONLY },
    async () => {
      const [categories, templates, plans] = await Promise.all([listCategories(deps.db), listRecurringTemplates(deps.db), listInstallmentPlans(deps.db)]);
      return success("Cadastros ativos.", {
        categories: categories.filter((c) => !c.deleted).map(({ id, name }) => ({ id, name })),
        recurring: templates.map(templateView),
        installmentPlans: plans.map(planView),
      });
    },
  );
}

export function registerReadTools(server: McpServer, deps: McpDeps): void {
  registerSummary(server, deps);
  registerInvoices(server, deps);
  registerUpcomingAndProjection(server, deps);
  registerSearch(server, deps);
  registerRegistry(server, deps);
}
