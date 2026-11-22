"use server";

import type { ActionState } from "@/lib/action-state";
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
  act(form, parseExpenseCreate, (db, key, input) => createExpense(db, key, input), "Despesa criada.");

export const updateExpenseAction: Action = async (_, form) =>
  act(form, parseExpenseUpdate, (db, key, { id, changes }) => updateExpense(db, key, id, changes), "Despesa atualizada.");

export const deleteExpenseAction: Action = async (_, form) =>
  act(form, parseId, (db, key, id) => deleteExpense(db, key, id), "Despesa excluída.");

export const payExpenseAction: Action = async (_, form) =>
  act(form, parsePayment, (db, key, input) => payExpense(db, key, input, today()), "Pagamento registrado.");

export const createIncomeAction: Action = async (_, form) =>
  act(form, parseIncomeCreate, (db, key, input) => createIncome(db, key, input), "Entrada criada.");

export const updateIncomeAction: Action = async (_, form) =>
  act(form, parseIncomeUpdate, (db, key, { id, changes }) => updateIncome(db, key, id, changes), "Entrada atualizada.");

export const deleteIncomeAction: Action = async (_, form) =>
  act(form, parseId, (db, key, id) => deleteIncome(db, key, id), "Entrada excluída.");

export const receiveIncomeAction: Action = async (_, form) =>
  act(form, parseReceipt, (db, key, input) => receiveIncome(db, key, input, today()), "Recebimento registrado.");
