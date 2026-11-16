"use server";

import type { ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { today } from "@/server/clock";
import { parseId } from "@/server/forms/entries";
import { parseAdjustment, parseReservation } from "@/server/forms/money-moves";
import { releaseReservation, reserveForExpense } from "@/server/services/reservations";
import { adjustRealBalance } from "@/server/services/settings";
import { act } from "./act";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

export const reserveAction: Action = async (_, form) =>
  act(form, parseReservation, (key, input) => reserveForExpense(prisma, key, input), "Reserva feita.");

export const releaseReservationAction: Action = async (_, form) =>
  act(form, parseId, (key, id) => releaseReservation(prisma, key, id), "Reserva liberada.");

export const adjustBalanceAction: Action = async (_, form) =>
  act(form, parseAdjustment, (key, input) => adjustRealBalance(prisma, key, input, today()), "Saldo ajustado.");
