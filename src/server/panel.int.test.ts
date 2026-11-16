import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { loadPanel } from "./panel";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("loadPanel", () => {
  it("creates the current invoice and asks for the opening balance on the first access", async () => {
    const { dashboard, warning } = await loadPanel(prisma, "2026-11-15");

    expect(warning).toBeNull();
    expect(dashboard.openingBalanceRequired).toBe(true);
    expect(dashboard.transit.open?.periodStart).toBe("2026-11-01");
  });

  it("still shows what exists when the invoices cannot be ensured", async () => {
    await loadPanel(prisma, "2020-01-15");
    const { dashboard, warning } = await loadPanel(prisma, "2026-11-15");

    expect(warning).toContain("longe demais");
    expect(dashboard.invoiceOptions).toHaveLength(1);
  });
});
