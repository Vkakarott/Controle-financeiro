"use server";

import type { ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { parseId } from "@/server/forms/entries";
import { parseCategoryName, parseCategoryRename, parsePlanCreate, parsePlanUpdate, parseTemplateCreate, parseTemplateUpdate } from "@/server/forms/registry";
import { createCategory, deleteCategory, renameCategory } from "@/server/services/categories";
import { createInstallmentPlan, deleteInstallmentPlan, updateInstallmentPlan } from "@/server/services/installment-plans";
import { createRecurringTemplate, deleteRecurringTemplate, updateRecurringTemplate } from "@/server/services/recurring-templates";
import { act } from "./act";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

export const createCategoryAction: Action = async (_, form) =>
  act(form, parseCategoryName, (key, input) => createCategory(prisma, key, input), "Categoria salva.");

export const renameCategoryAction: Action = async (_, form) =>
  act(form, parseCategoryRename, (key, { id, input }) => renameCategory(prisma, key, id, input), "Categoria renomeada.");

export const deleteCategoryAction: Action = async (_, form) =>
  act(form, parseId, (key, id) => deleteCategory(prisma, key, id), "Categoria excluída.");

export const createTemplateAction: Action = async (_, form) =>
  act(form, parseTemplateCreate, (key, input) => createRecurringTemplate(prisma, key, input), "Recorrente criado. Entra a partir da fatura atual.");

export const updateTemplateAction: Action = async (_, form) =>
  act(form, parseTemplateUpdate, (key, { id, changes }) => updateRecurringTemplate(prisma, key, id, changes), "Recorrente atualizado. Vale para as próximas faturas.");

export const deleteTemplateAction: Action = async (_, form) =>
  act(form, parseId, (key, id) => deleteRecurringTemplate(prisma, key, id), "Recorrente excluído.");

export const createPlanAction: Action = async (_, form) =>
  act(form, parsePlanCreate, (key, input) => createInstallmentPlan(prisma, key, input), "Parcelamento criado.");

export const updatePlanAction: Action = async (_, form) =>
  act(form, parsePlanUpdate, (key, { id, changes }) => updateInstallmentPlan(prisma, key, id, changes), "Parcelamento atualizado. Vale para as próximas parcelas.");

export const deletePlanAction: Action = async (_, form) =>
  act(form, parseId, (key, id) => deleteInstallmentPlan(prisma, key, id), "Parcelamento excluído.");
