-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('high', 'normal', 'low', 'none');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('pending', 'paid');

-- CreateEnum
CREATE TYPE "IncomeStatus" AS ENUM ('receivable', 'received');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('active', 'released');

-- CreateEnum
CREATE TYPE "EntryKind" AS ENUM ('income', 'expense');

-- CreateTable
CREATE TABLE "Settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "invoiceStartDay" INTEGER NOT NULL DEFAULT 1,
    "openingBalanceCents" INTEGER,
    "openingDate" DATE,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringTemplate" (
    "id" TEXT NOT NULL,
    "kind" "EntryKind" NOT NULL,
    "name" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "categoryId" TEXT,
    "dayOfMonth" INTEGER NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'none',
    "availableDaysBeforeDue" INTEGER,
    "startDate" DATE,
    "months" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "RecurringTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstallmentPlan" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "totalInstallments" INTEGER NOT NULL,
    "firstInvoiceStart" DATE NOT NULL,
    "categoryId" TEXT,
    "dayOfMonth" INTEGER NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'none',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "InstallmentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "categoryId" TEXT,
    "availableFrom" DATE,
    "dueDate" DATE NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'none',
    "status" "ExpenseStatus" NOT NULL DEFAULT 'pending',
    "paidCents" INTEGER,
    "paidAt" DATE,
    "invoiceId" TEXT NOT NULL,
    "templateId" TEXT,
    "installmentPlanId" TEXT,
    "installmentNumber" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Income" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "categoryId" TEXT,
    "expectedDate" DATE NOT NULL,
    "status" "IncomeStatus" NOT NULL DEFAULT 'receivable',
    "receivedCents" INTEGER,
    "receivedAt" DATE,
    "invoiceId" TEXT NOT NULL,
    "templateId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Income_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceAdjustment" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "deltaCents" INTEGER NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BalanceAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEvent" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_periodStart_key" ON "Invoice"("periodStart");

-- CreateIndex
CREATE INDEX "Expense_invoiceId_idx" ON "Expense"("invoiceId");

-- CreateIndex
CREATE INDEX "Expense_status_dueDate_idx" ON "Expense"("status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_templateId_invoiceId_key" ON "Expense"("templateId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_installmentPlanId_installmentNumber_key" ON "Expense"("installmentPlanId", "installmentNumber");

-- CreateIndex
CREATE INDEX "Income_invoiceId_idx" ON "Income"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "Income_templateId_invoiceId_key" ON "Income"("templateId", "invoiceId");

-- CreateIndex
CREATE INDEX "Reservation_expenseId_idx" ON "Reservation"("expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEvent_seq_key" ON "LedgerEvent"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEvent_idempotencyKey_key" ON "LedgerEvent"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "RecurringTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_installmentPlanId_fkey" FOREIGN KEY ("installmentPlanId") REFERENCES "InstallmentPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Income" ADD CONSTRAINT "Income_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Income" ADD CONSTRAINT "Income_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Income" ADD CONSTRAINT "Income_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "RecurringTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Business invariants enforced by the database (the domain validates first; these are the last line).
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_singleton_check" CHECK ("id" = 'singleton');
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_invoiceStartDay_check" CHECK ("invoiceStartDay" BETWEEN 1 AND 28);
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_opening_pair_check"
  CHECK (("openingBalanceCents" IS NULL) = ("openingDate" IS NULL));

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_period_check" CHECK ("periodStart" <= "periodEnd");
-- Invoices never overlap, whatever the start day was when they were created.
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_no_overlap"
  EXCLUDE USING gist (daterange("periodStart", "periodEnd", '[]') WITH &&);

ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_amount_check" CHECK ("amountCents" > 0);
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_day_check" CHECK ("dayOfMonth" BETWEEN 1 AND 31);
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_months_check" CHECK ("months" IS NULL OR "months" >= 1);
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_lead_check"
  CHECK ("availableDaysBeforeDue" IS NULL OR "availableDaysBeforeDue" >= 0);

ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_amount_check" CHECK ("amountCents" > 0);
ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_total_check" CHECK ("totalInstallments" >= 1);
ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_day_check" CHECK ("dayOfMonth" BETWEEN 1 AND 31);

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount_check" CHECK ("amountCents" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_paidCents_check" CHECK ("paidCents" IS NULL OR "paidCents" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_paid_consistency_check" CHECK (
  ("status" = 'paid' AND "paidCents" IS NOT NULL AND "paidAt" IS NOT NULL)
  OR ("status" = 'pending' AND "paidCents" IS NULL AND "paidAt" IS NULL));
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_available_check"
  CHECK ("availableFrom" IS NULL OR "availableFrom" <= "dueDate");
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_installment_pair_check"
  CHECK (("installmentPlanId" IS NULL) = ("installmentNumber" IS NULL));

ALTER TABLE "Income" ADD CONSTRAINT "Income_amount_check" CHECK ("amountCents" > 0);
ALTER TABLE "Income" ADD CONSTRAINT "Income_receivedCents_check" CHECK ("receivedCents" IS NULL OR "receivedCents" > 0);
ALTER TABLE "Income" ADD CONSTRAINT "Income_received_consistency_check" CHECK (
  ("status" = 'received' AND "receivedCents" IS NOT NULL AND "receivedAt" IS NOT NULL)
  OR ("status" = 'receivable' AND "receivedCents" IS NULL AND "receivedAt" IS NULL));

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_amount_check" CHECK ("amountCents" > 0);
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_release_check"
  CHECK (("status" = 'released') = ("releasedAt" IS NOT NULL));

ALTER TABLE "BalanceAdjustment" ADD CONSTRAINT "BalanceAdjustment_delta_check" CHECK ("deltaCents" <> 0);

-- The ledger is append-only.
CREATE FUNCTION "ledger_is_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'LedgerEvent is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "LedgerEvent_append_only" BEFORE UPDATE OR DELETE ON "LedgerEvent"
  FOR EACH ROW EXECUTE FUNCTION "ledger_is_append_only"();
