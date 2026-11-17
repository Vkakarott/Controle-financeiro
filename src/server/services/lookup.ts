import { formatBrDate } from "@/domain/date";
import { formatBRL } from "@/domain/money";
import { matchByName, sameName, type NameMatch } from "@/domain/name-match";
import { fail, type DomainError, type Result } from "@/domain/result";
import type { Expense, Income, InstallmentPlan, RecurringTemplate } from "@/domain/types";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Tx } from "@/server/commands/run-command";
import { toDomainExpense, toDomainIncome, toDomainPlan, toDomainTemplate } from "@/server/mappers";

// How the assistant points at something: by id, or by the name the owner used.
export interface Ref {
  id?: string;
  name?: string;
}

export interface Candidate {
  id: string;
  label: string;
}

// A failure may carry, in error.details.candidates, the items the owner has to choose from.
export type Resolution<T> = Result<T>;

interface Finder<T> {
  what: string; // "despesa", used in messages
  byId: (id: string) => Promise<T | null>;
  all: () => Promise<T[]>;
  nameOf: (item: T) => string;
  describe: (item: T) => Candidate;
}

const failure = <T>(code: string, message: string, candidates: Candidate[] = []): Resolution<T> =>
  fail(code, message, candidates.length > 0 ? { candidates } : undefined);

export function candidatesOf(error: DomainError): Candidate[] {
  const candidates = error.details?.candidates;
  return Array.isArray(candidates) ? (candidates as Candidate[]) : [];
}

// An id wins, but a name sent with it must be that item's name (ignoring case, accents and
// punctuation): "pay Wi-Fi (id of Luz)" is a mistake to report, not something to guess about.
// Partial matching does not apply here: "Internet" is not "Internet Casa".
async function resolveById<T>(id: string, name: string | undefined, finder: Finder<T>): Promise<Resolution<T>> {
  const item = await finder.byId(id);
  if (!item) return failure("not_found", `Não encontrei ${finder.what} com esse id (ou ela não atende ao filtro pedido).`);
  if (name?.trim() && !sameName(finder.nameOf(item), name)) {
    return failure("reference_conflict", `O id informado é de "${finder.nameOf(item)}", não de "${name}". Confirme qual é.`, [finder.describe(item)]);
  }
  return { ok: true, value: item };
}

// Never guesses: one match resolves, several come back as candidates, and nothing is written.
// Callers that write run this inside the command's transaction, under the same lock.
async function resolve<T>(ref: Ref, finder: Finder<T>): Promise<Resolution<T>> {
  if (ref.id) return resolveById(ref.id, ref.name, finder);
  if (!ref.name?.trim()) return failure("reference_required", `Informe o id ou o nome da ${finder.what}.`);

  const match = matchByName(await finder.all(), ref.name, finder.nameOf);
  if (match.kind === "one") return { ok: true, value: match.item };
  if (match.kind === "none") return failure("not_found", `Não encontrei ${finder.what} chamada "${ref.name}".`);
  return failure("ambiguous", `Há mais de uma ${finder.what} para "${ref.name}". Escolha pelo id.`, match.items.map(finder.describe));
}

export interface EntryFilter {
  invoiceId?: string;
  pendingOnly?: boolean; // only what can still be paid, received or edited
}

function describeExpense(e: Expense): Candidate {
  const state = e.status === "paid" ? "paga" : `vence ${formatBrDate(e.dueDate)}`;
  return { id: e.id, label: `${e.name} — ${formatBRL(e.amountCents)} — ${state}` };
}

export function resolveExpense(db: Tx, ref: Ref, filter: EntryFilter = {}): Promise<Resolution<Expense>> {
  const where = { deletedAt: null, ...(filter.invoiceId && { invoiceId: filter.invoiceId }), ...(filter.pendingOnly && { status: "pending" as const }) };
  return resolve(ref, {
    what: "despesa",
    byId: async (id) => {
      const row = await db.expense.findFirst({ where: { ...where, id } });
      return row && toDomainExpense(row);
    },
    all: async () => (await db.expense.findMany({ where, orderBy: { dueDate: "asc" } })).map(toDomainExpense),
    nameOf: (e) => e.name,
    describe: describeExpense,
  });
}

function describeIncome(i: Income): Candidate {
  const state = i.status === "received" ? "recebida" : `prevista para ${formatBrDate(i.expectedDate)}`;
  return { id: i.id, label: `${i.name} — ${formatBRL(i.amountCents)} — ${state}` };
}

export function resolveIncome(db: Tx, ref: Ref, filter: EntryFilter = {}): Promise<Resolution<Income>> {
  const where = { deletedAt: null, ...(filter.invoiceId && { invoiceId: filter.invoiceId }), ...(filter.pendingOnly && { status: "receivable" as const }) };
  return resolve(ref, {
    what: "entrada",
    byId: async (id) => {
      const row = await db.income.findFirst({ where: { ...where, id } });
      return row && toDomainIncome(row);
    },
    all: async () => (await db.income.findMany({ where, orderBy: { expectedDate: "asc" } })).map(toDomainIncome),
    nameOf: (i) => i.name,
    describe: describeIncome,
  });
}

export function resolveCategory(db: Tx, ref: Ref): Promise<Resolution<{ id: string; name: string }>> {
  return resolve(ref, {
    what: "categoria",
    byId: (id) => db.category.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } }),
    all: () => db.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    nameOf: (c) => c.name,
    describe: (c) => ({ id: c.id, label: c.name }),
  });
}

export function resolveTemplate(db: Tx, ref: Ref): Promise<Resolution<RecurringTemplate>> {
  return resolve(ref, {
    what: "recorrência",
    byId: async (id) => {
      const row = await db.recurringTemplate.findFirst({ where: { id, deletedAt: null } });
      return row && toDomainTemplate(row);
    },
    all: async () => (await db.recurringTemplate.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } })).map(toDomainTemplate),
    nameOf: (t) => t.name,
    describe: (t) => ({ id: t.id, label: `${t.name} — ${formatBRL(t.amountCents)} todo dia ${t.dayOfMonth}` }),
  });
}

export function resolvePlan(db: Tx, ref: Ref): Promise<Resolution<InstallmentPlan>> {
  return resolve(ref, {
    what: "compra parcelada",
    byId: async (id) => {
      const row = await db.installmentPlan.findFirst({ where: { id, deletedAt: null } });
      return row && toDomainPlan(row);
    },
    all: async () => (await db.installmentPlan.findMany({ where: { deletedAt: null }, orderBy: { description: "asc" } })).map(toDomainPlan),
    nameOf: (p) => p.description,
    describe: (p) => ({ id: p.id, label: `${p.description} — ${p.totalInstallments}x ${formatBRL(p.amountCents)}` }),
  });
}

export interface SearchOptions {
  kind?: "expense" | "income" | "any";
  pendingOnly?: boolean;
}

// Every expense and income matching the name (same rules as the resolvers), for "what is X?".
export async function searchEntries(db: PrismaClient, name: string, options: SearchOptions = {}): Promise<{ expenses: Expense[]; incomes: Income[] }> {
  const kind = options.kind ?? "any";
  const [expenseRows, incomeRows] = await Promise.all([
    kind === "income" ? [] : db.expense.findMany({ where: { deletedAt: null, ...(options.pendingOnly && { status: "pending" as const }) }, orderBy: { dueDate: "asc" } }),
    kind === "expense" ? [] : db.income.findMany({ where: { deletedAt: null, ...(options.pendingOnly && { status: "receivable" as const }) }, orderBy: { expectedDate: "asc" } }),
  ]);
  const all = <T>(match: NameMatch<T>): T[] => (match.kind === "one" ? [match.item] : match.kind === "many" ? match.items : []);
  return {
    expenses: all(matchByName(expenseRows.map(toDomainExpense), name, (e) => e.name)),
    incomes: all(matchByName(incomeRows.map(toDomainIncome), name, (i) => i.name)),
  };
}
