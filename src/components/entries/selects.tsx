import { Field, Select } from "@/components/forms/fields";
import { INVOICE_STATUS_LABEL, invoiceName } from "@/lib/format";
import type { CategoryItem } from "@/server/services/categories";
import type { InvoiceOption } from "@/server/services/dashboard";

// Active categories, plus the current one when it was deleted (so editing does not drop it).
export function CategorySelect({ categories, value }: { categories: CategoryItem[]; value?: string | null }) {
  const choices = categories.filter((c) => !c.deleted || c.id === value);
  return (
    <Field label="Categoria">
      <Select name="categoryId" defaultValue={value ?? ""}>
        <option value="">Sem categoria</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.deleted ? " (excluída)" : ""}
          </option>
        ))}
      </Select>
      <input type="hidden" name="originalCategoryId" value={value ?? ""} />
    </Field>
  );
}

// Empty choice = the invoice that contains the date (created if needed).
export function InvoiceSelect({ invoices, value, hint }: { invoices: InvoiceOption[]; value?: string; hint?: string }) {
  return (
    <Field label="Fatura" hint={hint}>
      <Select name="invoiceId" defaultValue={value ?? ""}>
        {value === undefined && <option value="">Pela data</option>}
        {invoices.map((i) => (
          <option key={i.invoiceId} value={i.invoiceId}>
            {invoiceName(i.periodStart)} ({INVOICE_STATUS_LABEL[i.status]})
          </option>
        ))}
      </Select>
      {value !== undefined && <input type="hidden" name="originalInvoiceId" value={value} />}
    </Field>
  );
}
