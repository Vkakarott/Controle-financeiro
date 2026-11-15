import type { IsoDate } from "@/domain/date";
import { invoiceKeyContaining, invoicePeriod, isDateInPeriod, periodAfter, type InvoicePeriod } from "@/domain/invoice-period";
import { fail, ok, type Result } from "@/domain/result";
import type { Tx } from "@/server/commands/run-command";
import { fromIso, toIso } from "@/server/mappers";
import { getInvoiceStartDay } from "./settings";

// Safety net against runaway creation when a date is absurdly far in the future.
const MAX_INVOICES_AHEAD = 60;

async function insertInvoice(tx: Tx, period: InvoicePeriod): Promise<{ id: string; period: InvoicePeriod }> {
  const row = await tx.invoice.create({ data: { periodStart: fromIso(period.start), periodEnd: fromIso(period.end) } });
  return { id: row.id, period };
}

async function findContaining(tx: Tx, date: IsoDate): Promise<string | null> {
  const day = fromIso(date);
  const row = await tx.invoice.findFirst({ where: { periodStart: { lte: day }, periodEnd: { gte: day } } });
  return row?.id ?? null;
}

async function createFirstInvoice(tx: Tx, date: IsoDate, startDay: number): Promise<string> {
  const period = invoicePeriod(startDay, invoiceKeyContaining(startDay, date));
  return (await insertInvoice(tx, period)).id;
}

async function appendUntil(tx: Tx, date: IsoDate, startDay: number, lastEnd: IsoDate): Promise<Result<string>> {
  let end = lastEnd;
  for (let created = 0; created < MAX_INVOICES_AHEAD; created++) {
    const next = await insertInvoice(tx, periodAfter(end, startDay));
    if (isDateInPeriod(next.period, date)) return ok(next.id);
    end = next.period.end;
  }
  return fail("date_too_far", "Essa data está longe demais no futuro.");
}

async function extendUntil(tx: Tx, date: IsoDate, startDay: number): Promise<Result<string>> {
  const [first, last] = await Promise.all([
    tx.invoice.findFirst({ orderBy: { periodStart: "asc" } }),
    tx.invoice.findFirst({ orderBy: { periodStart: "desc" } }),
  ]);
  if (!first || !last) return ok(await createFirstInvoice(tx, date, startDay));
  if (date < toIso(first.periodStart)) {
    return fail("date_before_first_invoice", "Essa data é anterior à primeira fatura. Informe a fatura explicitamente.");
  }
  return appendUntil(tx, date, startDay, toIso(last.periodEnd));
}

// The invoice whose period contains the date, creating the missing ones in sequence if needed.
// A date before the first invoice is reported, never guessed.
export async function findOrCreateInvoiceForDate(tx: Tx, date: IsoDate): Promise<Result<string>> {
  const existing = await findContaining(tx, date);
  if (existing) return ok(existing);
  return extendUntil(tx, date, await getInvoiceStartDay(tx));
}

export async function resolveInvoiceId(tx: Tx, explicitId: string | undefined, date: IsoDate): Promise<Result<string>> {
  if (explicitId === undefined) return findOrCreateInvoiceForDate(tx, date);
  const invoice = await tx.invoice.findUnique({ where: { id: explicitId } });
  return invoice ? ok(invoice.id) : fail("invoice_not_found", "Fatura não encontrada.");
}
