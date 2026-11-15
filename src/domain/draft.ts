import type { IsoDate } from "./date";
import type { Cents } from "./money";
import type { Priority } from "./types";

// An entry that the system wants to create (recurrence, installments, projection) but that has
// no id yet. The server turns drafts into rows; the domain never generates ids or reads a clock.
export interface EntryDraft {
  kind: "income" | "expense";
  name: string;
  amountCents: Cents;
  categoryId: string | null;
  priority: Priority;
  date: IsoDate; // due date for expenses, expected date for incomes
  availableFrom: IsoDate | null; // expenses only
  invoiceId: string;
  templateId: string | null;
  installmentPlanId: string | null;
  installmentNumber: number | null;
}
