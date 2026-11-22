"use server";

import type { ActionState } from "@/lib/action-state";
import { parseId } from "@/server/forms/entries";
import { parseCategoryName, parseCategoryRename, parsePlanCreate, parsePlanUpdate, parseTemplateCreate, parseTemplateUpdate } from "@/server/forms/registry";
import { createCategory, deleteCategory, renameCategory } from "@/server/services/categories";
import { createInstallmentPlan, deleteInstallmentPlan, updateInstallmentPlan } from "@/server/services/installment-plans";
import { createRecurringTemplate, deleteRecurringTemplate, updateRecurringTemplate } from "@/server/services/recurring-templates";
import { act } from "./act";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

export const createCategoryAction: Action = async (_, form) =>
  act(form, parseCategoryName, (db, key, input) => createCategory(db, key, input), "Categoria salva.");

export const renameCategoryAction: Action = async (_, form) =>
  act(form, parseCategoryRename, (db, key, { id, input }) => renameCategory(db, key, id, input), "Categoria renomeada.");

export const deleteCategoryAction: Action = async (_, form) =>
  act(form, parseId, (db, key, id) => deleteCategory(db, key, id), "Categoria excluída.");

export const createTemplateAction: Action = async (_, form) =>
  act(form, parseTemplateCreate, (db, key, input) => createRecurringTemplate(db, key, input), "Recorrente criado. Entra a partir da fatura atual.");

export const updateTemplateAction: Action = async (_, form) =>
  act(form, parseTemplateUpdate, (db, key, { id, changes }) => updateRecurringTemplate(db, key, id, changes), "Recorrente atualizado. Vale para as próximas faturas.");

export const deleteTemplateAction: Action = async (_, form) =>
  act(form, parseId, (db, key, id) => deleteRecurringTemplate(db, key, id), "Recorrente excluído.");

export const createPlanAction: Action = async (_, form) =>
  act(form, parsePlanCreate, (db, key, input) => createInstallmentPlan(db, key, input), "Parcelamento criado.");

export const updatePlanAction: Action = async (_, form) =>
  act(form, parsePlanUpdate, (db, key, { id, changes }) => updateInstallmentPlan(db, key, id, changes), "Parcelamento atualizado. Vale para as próximas parcelas.");

export const deletePlanAction: Action = async (_, form) =>
  act(form, parseId, (db, key, id) => deleteInstallmentPlan(db, key, id), "Parcelamento excluído.");
