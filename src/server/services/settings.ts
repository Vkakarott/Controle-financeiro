import { deltaForTargetBalance, realBalanceOn } from "@/domain/balance";
import { isIsoDate, type IsoDate } from "@/domain/date";
import { isValidInvoiceStartDay, MIN_INVOICE_START_DAY } from "@/domain/invoice-period";
import { isStorableCents, type Cents } from "@/domain/money";
import { fail, ok, type Result } from "@/domain/result";
import { checkNotFuture } from "@/domain/validation";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt, type Tx } from "@/server/commands/run-command";
import { fromIso, toIso } from "@/server/mappers";
import { loadMoneyState, openingRequired, type MoneyState, type Opening } from "./ledger-state";

const SETTINGS_ID = "singleton";

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

export async function getInvoiceStartDay(tx: Tx): Promise<number> {
  const settings = await tx.settings.findUnique({ where: { id: SETTINGS_ID } });
  return settings?.invoiceStartDay ?? MIN_INVOICE_START_DAY;
}

// Only invoices created from now on use the new day; existing ones keep their periods.
export function setInvoiceStartDayCommand(day: number): CommandBody<{ day: number }> {
  return async (tx) => {
    if (!isValidInvoiceStartDay(day)) return fail("invalid_start_day", "O dia de início da fatura deve ser de 1 a 28.");
    await tx.settings.upsert({ where: { id: SETTINGS_ID }, update: { invoiceStartDay: day }, create: { invoiceStartDay: day } });
    return ok({ type: "settings.invoice_start_day_set", payload: { day }, result: { day } });
  };
}

export function setInvoiceStartDay(db: PrismaClient, key: string, day: number): Receipt<{ day: number }> {
  return runCommand(db, { key, command: "setInvoiceStartDay", params: { day } }, setInvoiceStartDayCommand(day));
}

function checkOpening(balanceCents: Cents, date: IsoDate, today: IsoDate): Result<true> {
  if (!isStorableCents(balanceCents)) return fail("invalid_amount", "Saldo inválido.");
  if (!isIsoDate(date)) return fail("invalid_date", "Data inválida.");
  const future = checkNotFuture(date, today, "future_opening_date", "A data do saldo inicial");
  return future ? fail(future.code, future.message) : ok(true);
}

// The real account balance on a given day, informed by the owner. It can only be set once;
// later corrections go through adjustRealBalance so the history stays explainable.
export function setOpeningBalanceCommand(input: { balanceCents: Cents; date: IsoDate }, today: IsoDate): CommandBody<{ balanceCents: Cents }> {
  return async (tx) => {
    const valid = checkOpening(input.balanceCents, input.date, today);
    if (!valid.ok) return valid;
    const current = await tx.settings.findUnique({ where: { id: SETTINGS_ID } });
    if (current?.openingBalanceCents != null) return fail("opening_balance_already_set", "O saldo inicial já foi informado. Use um ajuste de saldo.");

    const data = { openingBalanceCents: input.balanceCents, openingDate: fromIso(input.date) };
    await tx.settings.upsert({ where: { id: SETTINGS_ID }, update: data, create: data });
    return ok({ type: "settings.opening_balance_set", payload: input, result: { balanceCents: input.balanceCents } });
  };
}

export function setOpeningBalance(db: PrismaClient, key: string, input: { balanceCents: Cents; date: IsoDate }, today: IsoDate): Receipt<{ balanceCents: Cents }> {
  return runCommand(db, { key, command: "setOpeningBalance", params: input }, setOpeningBalanceCommand(input, today));
}

function balanceOn(opening: Opening, state: MoneyState, date: IsoDate): Cents {
  return realBalanceOn({ openingBalanceCents: opening.balanceCents, openingDate: opening.date, ...state }, date);
}

// "On that day my bank showed R$ X": records the difference against the balance on that same day,
// as a dated adjustment instead of rewriting history.
// A date before the opening balance would be silently ignored by the balance, so it is refused.
export function adjustRealBalanceCommand(input: { targetCents: Cents; date: IsoDate; reason?: string }, today: IsoDate): CommandBody<{ deltaCents: Cents }> {
  return async (tx) => {
    if (!isStorableCents(input.targetCents)) return fail("invalid_amount", "Saldo inválido.");
    if (!isIsoDate(input.date)) return fail("invalid_date", "Data inválida.");
    const future = checkNotFuture(input.date, today, "future_adjustment_date", "A data do ajuste");
    if (future) return fail(future.code, future.message);
    const state = await loadMoneyState(tx);
    const { opening } = state;
    if (!opening) return openingRequired();
    if (input.date < opening.date) return fail("adjustment_before_opening", "O ajuste não pode ser anterior à data do saldo inicial.");

    const deltaCents = deltaForTargetBalance(balanceOn(opening, state, input.date), input.targetCents);
    if (deltaCents === 0) return fail("no_adjustment_needed", "O saldo informado já é o saldo nessa data.");
    if (!isStorableCents(deltaCents)) return fail("amount_too_large", "A diferença para esse saldo é grande demais.");
    await tx.balanceAdjustment.create({ data: { date: fromIso(input.date), deltaCents, reason: input.reason ?? null } });
    return ok({ type: "balance.adjusted", payload: { ...input, deltaCents }, result: { deltaCents } });
  };
}

export function adjustRealBalance(db: PrismaClient, key: string, input: { targetCents: Cents; date: IsoDate; reason?: string }, today: IsoDate): Receipt<{ deltaCents: Cents }> {
  return runCommand(db, { key, command: "adjustRealBalance", params: input }, adjustRealBalanceCommand(input, today));
}

export interface SettingsView {
  invoiceStartDay: number;
  opening: { balanceCents: Cents; date: IsoDate } | null;
}

export async function readSettings(db: PrismaClient): Promise<SettingsView> {
  const row = await db.settings.findUnique({ where: { id: SETTINGS_ID } });
  const opening = row?.openingBalanceCents != null && row.openingDate ? { balanceCents: row.openingBalanceCents, date: toIso(row.openingDate) } : null;
  return { invoiceStartDay: row?.invoiceStartDay ?? MIN_INVOICE_START_DAY, opening };
}
