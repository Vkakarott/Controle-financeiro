"use server";

import type { ActionState } from "@/lib/action-state";
import { today } from "@/server/clock";
import { parseOpeningBalance, parseStartDay } from "@/server/forms/settings";
import { setInvoiceStartDay, setOpeningBalance } from "@/server/services/settings";
import { act } from "./act";

export async function setOpeningBalanceAction(_: ActionState, form: FormData): Promise<ActionState> {
  return act(form, parseOpeningBalance, (db, key, input) => setOpeningBalance(db, key, input, today()), "Saldo inicial salvo.");
}

export async function setInvoiceStartDayAction(_: ActionState, form: FormData): Promise<ActionState> {
  return act(form, parseStartDay, (db, key, day) => setInvoiceStartDay(db, key, day), "Dia de início salvo. Vale para as próximas faturas.");
}
