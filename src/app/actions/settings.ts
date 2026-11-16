"use server";

import type { ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { today } from "@/server/clock";
import { parseOpeningBalance, parseStartDay } from "@/server/forms/settings";
import { setInvoiceStartDay, setOpeningBalance } from "@/server/services/settings";
import { act } from "./act";

export async function setOpeningBalanceAction(_: ActionState, form: FormData): Promise<ActionState> {
  return act(form, parseOpeningBalance, (key, input) => setOpeningBalance(prisma, key, input, today()), "Saldo inicial salvo.");
}

export async function setInvoiceStartDayAction(_: ActionState, form: FormData): Promise<ActionState> {
  return act(form, parseStartDay, (key, day) => setInvoiceStartDay(prisma, key, day), "Dia de início salvo. Vale para as próximas faturas.");
}
