import type { IsoDate } from "@/domain/date";
import { generateInstallmentDrafts, installmentKey } from "@/domain/installments";
import { generateRecurringDrafts } from "@/domain/recurrence";
import { ok, type Result } from "@/domain/result";
import type { EntryDraft } from "@/domain/draft";
import type { PrismaClient } from "@/generated/prisma/client";
import { runMaintenance, type Tx } from "@/server/commands/run-command";
import { fromIso, toDomainInvoice, toDomainPlan, toDomainTemplate } from "@/server/mappers";
import { findOrCreateInvoiceForDate } from "./invoices";

export interface EnsureInvoicesResult {
  currentInvoiceId: string;
  createdInvoices: number;
  createdEntries: number;
}

async function invoiceIds(tx: Tx): Promise<Set<string>> {
  return new Set((await tx.invoice.findMany({ select: { id: true } })).map((i) => i.id));
}

// Includes soft-deleted rows on purpose: a recurring entry the owner deleted must not come back.
async function existingKeys(tx: Tx, invoiceId: string): Promise<{ templateIds: Set<string>; planKeys: Set<string> }> {
  const [expenses, incomes] = await Promise.all([
    tx.expense.findMany({ where: { invoiceId } }),
    tx.income.findMany({ where: { invoiceId } }),
  ]);
  const templateIds = new Set([...expenses, ...incomes].flatMap((e) => (e.templateId ? [e.templateId] : [])));
  const planKeys = new Set(
    expenses.flatMap((e) => (e.installmentPlanId && e.installmentNumber ? [installmentKey(e.installmentPlanId, e.installmentNumber)] : [])),
  );
  return { templateIds, planKeys };
}

async function draftsForInvoice(tx: Tx, invoiceId: string): Promise<EntryDraft[]> {
  const [invoice, templates, plans, existing] = await Promise.all([
    tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } }),
    tx.recurringTemplate.findMany({ where: { deletedAt: null } }),
    tx.installmentPlan.findMany({ where: { deletedAt: null } }),
    existingKeys(tx, invoiceId),
  ]);
  const domainInvoice = toDomainInvoice(invoice);
  return [
    ...generateRecurringDrafts({ templates: templates.map(toDomainTemplate), invoice: domainInvoice, existingTemplateIds: existing.templateIds }),
    ...generateInstallmentDrafts({ plans: plans.map(toDomainPlan), invoice: domainInvoice, existingKeys: existing.planKeys }),
  ];
}

async function insertDraft(tx: Tx, draft: EntryDraft): Promise<void> {
  const common = {
    name: draft.name,
    amountCents: draft.amountCents,
    categoryId: draft.categoryId,
    invoiceId: draft.invoiceId,
    templateId: draft.templateId,
  };
  if (draft.kind === "income") {
    await tx.income.create({ data: { ...common, expectedDate: fromIso(draft.date) } });
    return;
  }
  await tx.expense.create({
    data: {
      ...common,
      priority: draft.priority,
      dueDate: fromIso(draft.date),
      availableFrom: draft.availableFrom ? fromIso(draft.availableFrom) : null,
      installmentPlanId: draft.installmentPlanId,
      installmentNumber: draft.installmentNumber,
    },
  });
}

async function materialize(tx: Tx, invoiceId: string): Promise<number> {
  const drafts = await draftsForInvoice(tx, invoiceId);
  for (const draft of drafts) await insertDraft(tx, draft);
  return drafts.length;
}

// Makes sure the invoice that contains `today` exists (creating any that are missing in between),
// and materializes recurring entries and installments for it and for the invoices created now.
// Invoices already in the past are never backfilled with templates created later.
// A failure (e.g. today too far after the last invoice) rolls back every invoice created on the way.
// There is no "close" step: an invoice's status is derived from today's date and its payments.
export async function ensureInvoices(db: PrismaClient, today: IsoDate): Promise<Result<EnsureInvoicesResult>> {
  return runMaintenance(db, async (tx) => {
    const before = await invoiceIds(tx);
    const current = await findOrCreateInvoiceForDate(tx, today);
    if (!current.ok) return current;

    const after = await invoiceIds(tx);
    const created = [...after].filter((id) => !before.has(id));
    const targets = new Set([...created, current.value]);
    let createdEntries = 0;
    for (const id of targets) createdEntries += await materialize(tx, id);

    const result: EnsureInvoicesResult = { currentInvoiceId: current.value, createdInvoices: created.length, createdEntries };
    const changed = created.length > 0 || createdEntries > 0;
    return ok({ type: "invoices.ensured", payload: { today, createdInvoices: created.length, createdEntries }, result, changed });
  });
}
