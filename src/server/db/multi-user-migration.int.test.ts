import "dotenv/config";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { assertTestDatabaseUrl } from "@/server/testing/db";

// Applies the real migration files to a scratch database: everything before multi_user, then data
// as it exists today (one owner), then multi_user itself.
const MIGRATIONS_DIR = join(process.cwd(), "prisma", "migrations");
const TARGET = "20261122000000_multi_user";
const USER_TABLES = ["Settings", "Category", "Invoice", "RecurringTemplate", "InstallmentPlan", "Expense", "Income", "Reservation", "BalanceAdjustment", "LedgerEvent", "AccessToken"];

const baseUrl = assertTestDatabaseUrl(process.env.DATABASE_URL_TEST);
// A scratch database next to the test one, named after it, so two test runs against different test
// databases on the same server do not share it.
const SCRATCH = new URL(baseUrl).pathname.replace("/", "").replace(/_test$/, "_migration_test");
const scratchUrl = (() => {
  const url = new URL(baseUrl);
  url.pathname = `/${SCRATCH}`;
  return assertTestDatabaseUrl(url.toString());
})();

const migrationSql = (name: string): string => readFileSync(join(MIGRATIONS_DIR, name, "migration.sql"), "utf8");
const earlier = readdirSync(MIGRATIONS_DIR).filter((name) => /^\d{14}_/.test(name) && name < TARGET).sort();

let db: Client;

async function onServer(sql: string): Promise<void> {
  const admin = new Client({ connectionString: baseUrl });
  await admin.connect();
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }
}

async function count(table: string, where = "TRUE"): Promise<number> {
  const result = await db.query<{ n: string }>(`SELECT count(*) AS n FROM "${table}" WHERE ${where}`);
  return Number(result.rows[0].n);
}

const SEED_USER = `INSERT INTO "User" ("id", "name", "email", "password", "updatedAt") VALUES ('owner', 'Dono', 'dono@example.com', 'hash', now())`;

// One row (or more) in every table that gains a userId, linked the way real data is.
const SEED_DATA = `
  INSERT INTO "Settings" ("id", "invoiceStartDay", "openingBalanceCents", "openingDate", "updatedAt") VALUES ('singleton', 5, 100000, '2026-11-01', now());
  INSERT INTO "Category" ("id", "name") VALUES ('cat', 'Casa');
  INSERT INTO "Invoice" ("id", "periodStart", "periodEnd") VALUES ('inv1', '2026-11-05', '2026-12-04'), ('inv2', '2026-12-05', '2027-01-04');
  INSERT INTO "RecurringTemplate" ("id", "kind", "name", "amountCents", "categoryId", "dayOfMonth") VALUES ('tpl', 'expense', 'Internet', 10000, 'cat', 10);
  INSERT INTO "InstallmentPlan" ("id", "description", "amountCents", "totalInstallments", "firstInvoiceStart", "categoryId", "dayOfMonth") VALUES ('plan', 'Geladeira', 20000, 3, '2026-11-05', 'cat', 15);
  INSERT INTO "Expense" ("id", "name", "amountCents", "categoryId", "dueDate", "invoiceId", "templateId", "updatedAt") VALUES ('exp1', 'Internet', 10000, 'cat', '2026-11-10', 'inv1', 'tpl', now());
  INSERT INTO "Expense" ("id", "name", "amountCents", "dueDate", "invoiceId", "installmentPlanId", "installmentNumber", "updatedAt") VALUES ('exp2', 'Geladeira 1/3', 20000, '2026-11-15', 'inv1', 'plan', 1, now());
  INSERT INTO "Expense" ("id", "name", "amountCents", "dueDate", "invoiceId", "updatedAt") VALUES ('exp3', 'Avulsa', 500, '2026-12-10', 'inv2', now());
  INSERT INTO "Income" ("id", "name", "amountCents", "expectedDate", "invoiceId", "updatedAt") VALUES ('inc', 'Salário', 500000, '2026-11-06', 'inv1', now());
  INSERT INTO "Reservation" ("id", "expenseId", "amountCents") VALUES ('res', 'exp1', 5000);
  INSERT INTO "BalanceAdjustment" ("id", "date", "deltaCents") VALUES ('adj', '2026-11-02', -300);
  INSERT INTO "LedgerEvent" ("id", "idempotencyKey", "type", "payload") VALUES ('ev1', 'key-1', 'expense.created', '{}'), ('ev2', 'key-2', 'income.created', '{}');
  INSERT INTO "AccessToken" ("id", "name", "tokenHash", "prefix") VALUES ('tok', 'Claude', 'hash-1', 'cfp_abc');`;

const ROWS_BEFORE: Record<string, number> = { Settings: 1, Category: 1, Invoice: 2, RecurringTemplate: 1, InstallmentPlan: 1, Expense: 3, Income: 1, Reservation: 1, BalanceAdjustment: 1, LedgerEvent: 2, AccessToken: 1 };

beforeEach(async () => {
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`);
  await onServer(`CREATE DATABASE "${SCRATCH}"`);
  db = new Client({ connectionString: scratchUrl });
  await db.connect();
  for (const name of earlier) await db.query(migrationSql(name));
});

afterAll(async () => {
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`);
});

describe("migration multi_user", () => {
  it("starts from the schema that is in production today", () => {
    expect(earlier).toHaveLength(6);
    expect(earlier.at(-1)).toBe("20261116030000_login_throttle");
  });

  it("gives every existing row to the one existing user and loses nothing", async () => {
    await db.query(SEED_USER);
    await db.query(SEED_DATA);

    await db.query(migrationSql(TARGET));

    for (const table of USER_TABLES) {
      expect([table, await count(table)]).toEqual([table, ROWS_BEFORE[table]]);
      expect([table, await count(table, `"userId" = 'owner'`)]).toEqual([table, ROWS_BEFORE[table]]);
    }
    const settings = await db.query(`SELECT "userId", "invoiceStartDay", "openingBalanceCents", "openingDate"::text FROM "Settings"`);
    expect(settings.rows).toEqual([{ userId: "owner", invoiceStartDay: 5, openingBalanceCents: 100000, openingDate: "2026-11-01" }]);
    const expense = await db.query(`SELECT "invoiceId", "categoryId", "templateId" FROM "Expense" WHERE "id" = 'exp1'`);
    expect(expense.rows).toEqual([{ invoiceId: "inv1", categoryId: "cat", templateId: "tpl" }]);
  });

  it("lets a second user exist afterwards, with the same names, periods and keys as the first", async () => {
    await db.query(SEED_USER);
    await db.query(SEED_DATA);
    await db.query(migrationSql(TARGET));

    await db.query(`INSERT INTO "User" ("id", "name", "email", "password", "updatedAt") VALUES ('second', 'Outra', 'outra@example.com', 'hash', now())`);
    await db.query(`INSERT INTO "Category" ("id", "userId", "name") VALUES ('cat2', 'second', 'CASA')`);
    await db.query(`INSERT INTO "Invoice" ("id", "userId", "periodStart", "periodEnd") VALUES ('inv-b', 'second', '2026-11-05', '2026-12-04')`);
    await db.query(`INSERT INTO "LedgerEvent" ("id", "userId", "idempotencyKey", "type", "payload") VALUES ('ev-b', 'second', 'key-1', 't', '{}')`);
    await db.query(`INSERT INTO "Settings" ("userId", "updatedAt") VALUES ('second', now())`);

    await expect(db.query(`INSERT INTO "Category" ("id", "userId", "name") VALUES ('dup', 'owner', 'casa')`)).rejects.toThrow(/Category_userId_name_lower_key/);
    await expect(db.query(`INSERT INTO "Invoice" ("id", "userId", "periodStart", "periodEnd") VALUES ('ovl', 'owner', '2026-11-20', '2026-11-25')`)).rejects.toThrow(/Invoice_no_overlap/);
    await expect(
      db.query(`INSERT INTO "Expense" ("id", "userId", "name", "amountCents", "dueDate", "invoiceId", "updatedAt") VALUES ('x', 'second', 'Invasora', 100, '2026-11-10', 'inv1', now())`),
    ).rejects.toThrow(/Expense_userId_invoiceId_fkey/);
  });

  it("leaves the ledger append-only after assigning its rows", async () => {
    await db.query(SEED_USER);
    await db.query(SEED_DATA);
    await db.query(migrationSql(TARGET));

    await expect(db.query(`UPDATE "LedgerEvent" SET "type" = 'changed'`)).rejects.toThrow(/append-only/);
    await expect(db.query(`DELETE FROM "LedgerEvent"`)).rejects.toThrow(/append-only/);
  });

  it("refuses rows without a user and changes nothing", async () => {
    await db.query(SEED_DATA);

    await expect(db.query(migrationSql(TARGET))).rejects.toThrow(/found 15 data rows but 0 users/);

    const columns = await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId'`);
    expect(columns.rowCount).toBe(0);
    expect(await count("Expense")).toBe(3);
    expect(await count("Settings", `"id" = 'singleton'`)).toBe(1);
  });

  it("applies to an empty database, with or without a user", async () => {
    await db.query(migrationSql(TARGET));
    expect(await count("User")).toBe(0);
    await db.query(SEED_USER);
    await db.query(`INSERT INTO "User" ("id", "name", "email", "password", "updatedAt") VALUES ('second', 'Outra', 'outra@example.com', 'hash', now())`);
    expect(await count("User")).toBe(2);
  });
});
