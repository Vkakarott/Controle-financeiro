"use server";

import type { ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { today } from "@/server/clock";
import {
  parseExpenseCreate,
  parseExpenseUpdate,
  parseId,
  parseIncomeCreate,
  parseIncomeUpdate,
  parsePayment,
  parseReceipt,
} from "@/server/forms/entries";
import { createExpense, deleteExpense, payExpense, updateExpense } from "@/server/services/expenses";
import { createIncome, deleteIncome, receiveIncome, updateIncome } from "@/server/services/incomes";
import { act } from "./act";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

export const createExpenseAction: Action = async (_, form) =>
  act(form, parseExpenseCreate, (key, input) => createExpense(prisma, key, input), "Despesa criada.");

export const updateExpenseAction: Action = async (_, form) =>
  act(form, parseExpenseUpdate, (key, { id, changes }) => updateExpense(prisma, key, id, changes), "Despesa atualizada.");

export const deleteExpenseAction: Action = async (_, form) =>
  act(form, parseId, (key, id) => deleteExpense(prisma, key, id), "Despesa excluída.");

export const payExpenseAction: Action = async (_, form) =>
  act(form, parsePayment, (key, input) => payExpense(prisma, key, input, today()), "Pagamento registrado.");

export const createIncomeAction: Action = async (_, form) =>
  act(form, parseIncomeCreate, (key, input) => createIncome(prisma, key, input), "Entrada criada.");

export const updateIncomeAction: Action = async (_, form) =>
  act(form, parseIncomeUpdate, (key, { id, changes }) => updateIncome(prisma, key, id, changes), "Entrada atualizada.");

export const deleteIncomeAction: Action = async (_, form) =>
  act(form, parseId, (key, id) => deleteIncome(prisma, key, id), "Entrada excluída.");

export const receiveIncomeAction: Action = async (_, form) =>
  act(form, parseReceipt, (key, input) => receiveIncome(prisma, key, input, today()), "Recebimento registrado.");
