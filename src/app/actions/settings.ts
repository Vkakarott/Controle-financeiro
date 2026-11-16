"use server";

import type { ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { parseOpeningBalance } from "@/server/forms/settings";
import { setOpeningBalance } from "@/server/services/settings";
import { act } from "./act";

export async function setOpeningBalanceAction(_: ActionState, form: FormData): Promise<ActionState> {
  return act(form, parseOpeningBalance, (key, input) => setOpeningBalance(prisma, key, input), "Saldo inicial salvo.");
}
