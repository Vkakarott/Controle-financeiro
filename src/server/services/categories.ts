import { fail, ok, type Result } from "@/domain/result";
import { validateCategoryName } from "@/domain/schedule-validation";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt, type Tx } from "@/server/commands/run-command";

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

const CATEGORY_EXISTS = "Já existe uma categoria com esse nome.";

export async function checkCategory(tx: Tx, categoryId: string | null): Promise<Result<true>> {
  if (categoryId === null) return ok(true);
  const category = await tx.category.findFirst({ where: { id: categoryId, deletedAt: null } });
  return category ? ok(true) : fail("category_not_found", "Categoria não encontrada.");
}

// Only a category that is being set or changed must be active: an entry that already points to a
// category deleted later can still be edited without touching its category.
export async function checkCategoryChange(tx: Tx, change: string | null | undefined): Promise<Result<true>> {
  return change === undefined ? ok(true) : checkCategory(tx, change);
}

// Names are compared without case, and deleted categories count too (the name stays reserved).
function findByName(tx: Tx, name: string) {
  return tx.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
}

// Creating a name that belongs to a deleted category brings that category back, so old entries
// that still point to it are reunited with the new ones.
export function createCategoryCommand(input: { name: string }): CommandBody<{ id: string; restored: boolean }> {
  return async (tx) => {
    const name = validateCategoryName(input.name);
    if (!name.ok) return name;
    const existing = await findByName(tx, name.value);
    if (existing?.deletedAt === null) return fail("category_exists", CATEGORY_EXISTS);

    const restored = existing !== null;
    const row = existing
      ? await tx.category.update({ where: { id: existing.id }, data: { name: name.value, deletedAt: null } })
      : await tx.category.create({ data: { name: name.value } });
    return ok({ type: "category.created", payload: { id: row.id, name: name.value, restored }, result: { id: row.id, restored } });
  };
}

export function createCategory(db: PrismaClient, key: string, input: { name: string }): Receipt<{ id: string; restored: boolean }> {
  return runCommand(db, { key, command: "createCategory", params: input }, createCategoryCommand(input));
}

async function loadCategory(tx: Tx, id: string) {
  const row = await tx.category.findFirst({ where: { id, deletedAt: null } });
  return row ? ok(row) : fail("category_not_found", "Categoria não encontrada.");
}

export function renameCategoryCommand(id: string, input: { name: string }): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadCategory(tx, id);
    if (!found.ok) return found;
    const name = validateCategoryName(input.name);
    if (!name.ok) return name;
    const clash = await findByName(tx, name.value);
    if (clash && clash.id !== id) return fail("category_exists", CATEGORY_EXISTS);

    await tx.category.update({ where: { id }, data: { name: name.value } });
    return ok({ type: "category.renamed", payload: { id, from: found.value.name, to: name.value }, result: { id } });
  };
}

export function renameCategory(db: PrismaClient, key: string, id: string, input: { name: string }): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "renameCategory", params: { id, input } }, renameCategoryCommand(id, input));
}

// Soft delete: entries, templates and plans keep pointing to it, so history keeps its label.
// It can no longer be chosen for new entries.
export function deleteCategoryCommand(id: string): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadCategory(tx, id);
    if (!found.ok) return found;
    await tx.category.update({ where: { id }, data: { deletedAt: new Date() } });
    return ok({ type: "category.deleted", payload: { id, name: found.value.name }, result: { id } });
  };
}

export function deleteCategory(db: PrismaClient, key: string, id: string): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "deleteCategory", params: { id } }, deleteCategoryCommand(id));
}

export interface CategoryItem {
  id: string;
  name: string;
  deleted: boolean;
}

// Deleted categories are listed too: entries that point to them still need the name.
export async function listCategories(db: PrismaClient): Promise<CategoryItem[]> {
  const rows = await db.category.findMany({ orderBy: { name: "asc" } });
  return rows.map((row) => ({ id: row.id, name: row.name, deleted: row.deletedAt !== null }));
}
