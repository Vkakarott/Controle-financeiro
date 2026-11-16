import { CategorySelect, InvoiceSelect } from "@/components/entries/selects";
import { DateInput, Field, MoneyInput, NumberInput, Select, TextInput } from "@/components/forms/fields";
import { PRIORITIES, type InstallmentPlan } from "@/domain/types";
import { centsToInput, PRIORITY_LABEL } from "@/lib/format";
import type { CategoryItem } from "@/server/services/categories";
import type { InvoiceOption } from "@/server/services/dashboard";

interface PlanFieldsProps {
  plan?: InstallmentPlan;
  categories: CategoryItem[];
  invoices: InvoiceOption[];
}

export function PlanFields({ plan, categories, invoices }: PlanFieldsProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <Field label="Descrição" className="sm:col-span-2">
        <TextInput name="description" defaultValue={plan?.description} required />
      </Field>
      <Field label="Valor da parcela (R$)">
        <MoneyInput name="amount" defaultValue={plan ? centsToInput(plan.amountCents) : undefined} required />
      </Field>
      <Field label="Quantidade de parcelas">
        <NumberInput name="totalInstallments" min={1} defaultValue={plan?.totalInstallments} required />
      </Field>
      {!plan && (
        <Field label="Vencimento da 1ª parcela" hint="Parcelas de faturas já passadas contam como pagas fora do app.">
          <DateInput name="firstDueDate" required />
        </Field>
      )}
      <Field label="Dia do vencimento" hint={plan ? undefined : "Vazio = o dia da 1ª parcela."}>
        <NumberInput name="dayOfMonth" min={1} max={31} defaultValue={plan?.dayOfMonth} required={Boolean(plan)} />
      </Field>
      <Field label="Prioridade">
        <Select name="priority" defaultValue={plan?.priority ?? "none"}>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </Select>
      </Field>
      <CategorySelect categories={categories} value={plan?.categoryId} />
      {!plan && <InvoiceSelect invoices={invoices} hint="Fatura da 1ª parcela; vazio = pela data." />}
    </div>
  );
}
