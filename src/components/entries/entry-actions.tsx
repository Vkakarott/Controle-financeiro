import { createExpenseAction, createIncomeAction, deleteExpenseAction, deleteIncomeAction, payExpenseAction, receiveIncomeAction, updateExpenseAction, updateIncomeAction } from "@/app/actions/entries";
import { ActionForm } from "@/components/forms/action-form";
import { Checkbox, DateInput, Field, MoneyInput } from "@/components/forms/fields";
import { Disclosure } from "@/components/panel/disclosure";
import type { IsoDate } from "@/domain/date";
import type { Expense, Income } from "@/domain/types";
import { formatDate, formatMoney } from "@/lib/format";
import type { CategoryItem } from "@/server/services/categories";
import type { InvoiceOption } from "@/server/services/dashboard";
import { ExpenseFields, IncomeFields } from "./entry-fields";

export interface EntryContext {
  today: IsoDate;
  categories: CategoryItem[];
  invoices: InvoiceOption[];
}

export function NewEntries({ categories, invoices }: EntryContext) {
  return (
    <div className="flex flex-wrap gap-2">
      <Disclosure label="+ Nova despesa">
        <ActionForm action={createExpenseAction} submitLabel="Criar despesa">
          <ExpenseFields categories={categories} invoices={invoices} />
        </ActionForm>
      </Disclosure>
      <Disclosure label="+ Nova entrada">
        <ActionForm action={createIncomeAction} submitLabel="Criar entrada">
          <IncomeFields categories={categories} invoices={invoices} />
        </ActionForm>
      </Disclosure>
    </div>
  );
}

function PayForm({ expense, today }: { expense: Expense; today: IsoDate }) {
  const early = expense.availableFrom !== null && expense.availableFrom > today;
  return (
    <ActionForm action={payExpenseAction} submitLabel="Registrar pagamento" resetOnSuccess={false}>
      <input type="hidden" name="id" value={expense.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Data do pagamento">
          <DateInput name="paidAt" defaultValue={today} max={today} required />
        </Field>
        <Field label="Valor pago (R$)" hint={`Vazio = ${formatMoney(expense.amountCents)}`}>
          <MoneyInput name="paidAmount" />
        </Field>
      </div>
      {early && <Checkbox name="force" label={`Pagar antes da liberação (${formatDate(expense.availableFrom ?? today)})`} />}
    </ActionForm>
  );
}

function DeleteForm({ id, action, label }: { id: string; action: typeof deleteExpenseAction; label: string }) {
  return (
    <ActionForm action={action} submitLabel={label} variant="danger" resetOnSuccess={false}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

// Paid expenses are immutable (no reversal), so they get no actions.
export function ExpenseActions({ expense, today, categories, invoices, extra }: EntryContext & { expense: Expense; extra?: React.ReactNode }) {
  if (expense.status === "paid") return null;
  return (
    <Disclosure label="Ações" itemName={expense.name} align="right" inlineOnNarrow>
      <div className="flex flex-col gap-4">
        <PayForm expense={expense} today={today} />
        {extra}
        <details>
          <summary className="cursor-pointer text-sm font-medium">Editar</summary>
          <ActionForm action={updateExpenseAction} submitLabel="Salvar alterações" resetOnSuccess={false} className="mt-2">
            <ExpenseFields expense={expense} categories={categories} invoices={invoices} />
          </ActionForm>
        </details>
        <DeleteForm id={expense.id} action={deleteExpenseAction} label="Excluir despesa" />
      </div>
    </Disclosure>
  );
}

export function IncomeActions({ income, today, categories, invoices }: EntryContext & { income: Income }) {
  if (income.status === "received") return null;
  return (
    <Disclosure label="Ações" itemName={income.name} align="right" inlineOnNarrow>
      <div className="flex flex-col gap-4">
        <ActionForm action={receiveIncomeAction} submitLabel="Registrar recebimento" resetOnSuccess={false}>
          <input type="hidden" name="id" value={income.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Data do recebimento">
              <DateInput name="receivedAt" defaultValue={today} max={today} required />
            </Field>
            <Field label="Valor recebido (R$)" hint={`Vazio = ${formatMoney(income.amountCents)}`}>
              <MoneyInput name="receivedAmount" />
            </Field>
          </div>
        </ActionForm>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Editar</summary>
          <ActionForm action={updateIncomeAction} submitLabel="Salvar alterações" resetOnSuccess={false} className="mt-2">
            <IncomeFields income={income} categories={categories} invoices={invoices} />
          </ActionForm>
        </details>
        <DeleteForm id={income.id} action={deleteIncomeAction} label="Excluir entrada" />
      </div>
    </Disclosure>
  );
}
