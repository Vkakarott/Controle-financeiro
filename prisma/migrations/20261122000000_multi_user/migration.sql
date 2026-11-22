-- Several users, each with their own data. Every domain table gets "userId"; existing rows go to
-- the one user that exists today. Nothing is deleted.

-- Refuse to guess: rows with no user, or with more than one, cannot be assigned an owner here.
DO $$
DECLARE
  user_count integer;
  row_count bigint;
BEGIN
  SELECT count(*) INTO user_count FROM "User";
  SELECT (SELECT count(*) FROM "Settings")
       + (SELECT count(*) FROM "Category")
       + (SELECT count(*) FROM "Invoice")
       + (SELECT count(*) FROM "RecurringTemplate")
       + (SELECT count(*) FROM "InstallmentPlan")
       + (SELECT count(*) FROM "Expense")
       + (SELECT count(*) FROM "Income")
       + (SELECT count(*) FROM "Reservation")
       + (SELECT count(*) FROM "BalanceAdjustment")
       + (SELECT count(*) FROM "LedgerEvent")
       + (SELECT count(*) FROM "AccessToken")
    INTO row_count;
  IF row_count > 0 AND user_count <> 1 THEN
    RAISE EXCEPTION 'multi_user: found % data rows but % users; exactly one user must exist to receive them', row_count, user_count;
  END IF;
END $$;

-- The single-owner rule is gone.
DROP INDEX "User_single_owner_key";

ALTER TABLE "Settings" ADD COLUMN "userId" TEXT;
UPDATE "Settings" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "Settings" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Category" ADD COLUMN "userId" TEXT;
UPDATE "Category" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "Category" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "Category" ADD CONSTRAINT "Category_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD COLUMN "userId" TEXT;
UPDATE "Invoice" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "Invoice" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecurringTemplate" ADD COLUMN "userId" TEXT;
UPDATE "RecurringTemplate" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "RecurringTemplate" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InstallmentPlan" ADD COLUMN "userId" TEXT;
UPDATE "InstallmentPlan" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "InstallmentPlan" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD COLUMN "userId" TEXT;
UPDATE "Expense" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "Expense" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Income" ADD COLUMN "userId" TEXT;
UPDATE "Income" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "Income" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "Income" ADD CONSTRAINT "Income_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Reservation" ADD COLUMN "userId" TEXT;
UPDATE "Reservation" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "Reservation" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BalanceAdjustment" ADD COLUMN "userId" TEXT;
UPDATE "BalanceAdjustment" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "BalanceAdjustment" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "BalanceAdjustment" ADD CONSTRAINT "BalanceAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LedgerEvent" ADD COLUMN "userId" TEXT;
-- The ledger refuses updates (trigger); assigning the owner is the one exception, made here.
ALTER TABLE "LedgerEvent" DISABLE TRIGGER "LedgerEvent_append_only";
UPDATE "LedgerEvent" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "LedgerEvent" ENABLE TRIGGER "LedgerEvent_append_only";
ALTER TABLE "LedgerEvent" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "LedgerEvent" ADD CONSTRAINT "LedgerEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccessToken" ADD COLUMN "userId" TEXT;
UPDATE "AccessToken" SET "userId" = (SELECT "id" FROM "User");
ALTER TABLE "AccessToken" ALTER COLUMN "userId" SET NOT NULL, ALTER COLUMN "userId" SET DEFAULT '';
ALTER TABLE "AccessToken" ADD CONSTRAINT "AccessToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Settings: one row per user instead of one row in total. The old key only ever held 'singleton'.
ALTER TABLE "Settings" DROP CONSTRAINT "Settings_singleton_check";
ALTER TABLE "Settings" DROP CONSTRAINT "Settings_pkey";
ALTER TABLE "Settings" DROP COLUMN "id";
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_pkey" PRIMARY KEY ("userId");

-- Uniqueness per user.
DROP INDEX "Category_name_lower_key";
CREATE UNIQUE INDEX "Category_userId_name_lower_key" ON "Category" ("userId", lower("name"));

DROP INDEX "Invoice_periodStart_key";
CREATE UNIQUE INDEX "Invoice_userId_periodStart_key" ON "Invoice"("userId", "periodStart");

DROP INDEX "LedgerEvent_idempotencyKey_key";
CREATE UNIQUE INDEX "LedgerEvent_userId_idempotencyKey_key" ON "LedgerEvent"("userId", "idempotencyKey");

-- Invoices of one user never overlap; two users may have the same period.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_no_overlap";
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_no_overlap"
  EXCLUDE USING gist ("userId" WITH =, daterange("periodStart", "periodEnd", '[]') WITH &&);

-- Targets for the composite foreign keys below.
CREATE UNIQUE INDEX "Category_userId_id_key" ON "Category"("userId", "id");
CREATE UNIQUE INDEX "Invoice_userId_id_key" ON "Invoice"("userId", "id");
CREATE UNIQUE INDEX "RecurringTemplate_userId_id_key" ON "RecurringTemplate"("userId", "id");
CREATE UNIQUE INDEX "InstallmentPlan_userId_id_key" ON "InstallmentPlan"("userId", "id");
CREATE UNIQUE INDEX "Expense_userId_id_key" ON "Expense"("userId", "id");

CREATE INDEX "Income_userId_idx" ON "Income"("userId");
CREATE INDEX "Reservation_userId_idx" ON "Reservation"("userId");
CREATE INDEX "BalanceAdjustment_userId_idx" ON "BalanceAdjustment"("userId");
CREATE INDEX "AccessToken_userId_idx" ON "AccessToken"("userId");

-- A row can only point to rows of the same user: every link between domain tables becomes a
-- composite foreign key on (userId, id), replacing the single-column one. A null reference is not
-- checked. Categories, templates and plans are only ever soft-deleted, so RESTRICT replaces SET NULL.
ALTER TABLE "RecurringTemplate" DROP CONSTRAINT "RecurringTemplate_categoryId_fkey";
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_userId_categoryId_fkey" FOREIGN KEY ("userId", "categoryId") REFERENCES "Category"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InstallmentPlan" DROP CONSTRAINT "InstallmentPlan_categoryId_fkey";
ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_userId_categoryId_fkey" FOREIGN KEY ("userId", "categoryId") REFERENCES "Category"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_invoiceId_fkey";
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_invoiceId_fkey" FOREIGN KEY ("userId", "invoiceId") REFERENCES "Invoice"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_categoryId_fkey";
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_categoryId_fkey" FOREIGN KEY ("userId", "categoryId") REFERENCES "Category"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_templateId_fkey";
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_templateId_fkey" FOREIGN KEY ("userId", "templateId") REFERENCES "RecurringTemplate"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_installmentPlanId_fkey";
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_installmentPlanId_fkey" FOREIGN KEY ("userId", "installmentPlanId") REFERENCES "InstallmentPlan"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Income" DROP CONSTRAINT "Income_invoiceId_fkey";
ALTER TABLE "Income" ADD CONSTRAINT "Income_userId_invoiceId_fkey" FOREIGN KEY ("userId", "invoiceId") REFERENCES "Invoice"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Income" DROP CONSTRAINT "Income_categoryId_fkey";
ALTER TABLE "Income" ADD CONSTRAINT "Income_userId_categoryId_fkey" FOREIGN KEY ("userId", "categoryId") REFERENCES "Category"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Income" DROP CONSTRAINT "Income_templateId_fkey";
ALTER TABLE "Income" ADD CONSTRAINT "Income_userId_templateId_fkey" FOREIGN KEY ("userId", "templateId") REFERENCES "RecurringTemplate"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_expenseId_fkey";
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_userId_expenseId_fkey" FOREIGN KEY ("userId", "expenseId") REFERENCES "Expense"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
