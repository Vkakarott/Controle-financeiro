import { fail, ok, type Result } from "@/domain/result";
import type { Tx } from "@/server/commands/run-command";

export async function checkCategory(tx: Tx, categoryId: string | null): Promise<Result<true>> {
  if (categoryId === null) return ok(true);
  const category = await tx.category.findFirst({ where: { id: categoryId, deletedAt: null } });
  return category ? ok(true) : fail("category_not_found", "Categoria não encontrada.");
}
