import { DateInput, Field, MoneyInput, Select, TextInput } from "@/components/forms/fields";
import { PRIORITIES, type Expense, type Income } from "@/domain/types";
import { centsToInput, PRIORITY_LABEL } from "@/lib/format";
import type { CategoryItem } from "@/server/services/categories";
import type { InvoiceOption } from "@/server/services/dashboard";
import { CategorySelect, InvoiceSelect } from "./selects";

interface Choices {
  categories: CategoryItem[];
  invoices: InvoiceOption[];
}

const GENERATED_HINT = "Lançamento de recorrência ou parcelamento não muda de fatura.";

export function ExpenseFields({ expense, categories, invoices }: Choices & { expense?: Expense }) {
  const generated = Boolean(expense?.templateId || expense?.installmentPlanId);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {expense && <input type="hidden" name="id" value={expense.id} />}
      <Field label="Nome" className="sm:col-span-2">
        <TextInput name="name" defaultValue={expense?.name} required />
      </Field>
      <Field label="Valor (R$)">
        <MoneyInput name="amount" defaultValue={expense ? centsToInput(expense.amountCents) : undefined} required />
      </Field>
      <Field label="Vencimento">
        <DateInput name="dueDate" defaultValue={expense?.dueDate} required />
      </Field>
      <Field label="Liberada a partir de" hint="Opcional: antes disso não dá para pagar.">
        <DateInput name="availableFrom" defaultValue={expense?.availableFrom ?? undefined} />
      </Field>
      <Field label="Prioridade">
        <Select name="priority" defaultValue={expense?.priority ?? "none"}>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </Select>
      </Field>
      <CategorySelect categories={categories} value={expense?.categoryId} />
      <InvoiceSelect invoices={invoices} value={expense?.invoiceId} hint={generated ? GENERATED_HINT : undefined} />
    </div>
  );
}

export function IncomeFields({ income, categories, invoices }: Choices & { income?: Income }) {
  const generated = Boolean(income?.templateId);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {income && <input type="hidden" name="id" value={income.id} />}
      <Field label="Nome" className="sm:col-span-2">
        <TextInput name="name" defaultValue={income?.name} required />
      </Field>
      <Field label="Valor (R$)">
        <MoneyInput name="amount" defaultValue={income ? centsToInput(income.amountCents) : undefined} required />
      </Field>
      <Field label="Data prevista">
        <DateInput name="expectedDate" defaultValue={income?.expectedDate} required />
      </Field>
      <CategorySelect categories={categories} value={income?.categoryId} />
      <InvoiceSelect invoices={invoices} value={income?.invoiceId} hint={generated ? GENERATED_HINT : undefined} />
    </div>
  );
}
