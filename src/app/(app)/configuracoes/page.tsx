import { setInvoiceStartDayAction } from "@/app/actions/settings";
import { requireUser } from "@/app/current-user";
import { ActionForm } from "@/components/forms/action-form";
import { Field, NumberInput } from "@/components/forms/fields";
import { Section } from "@/components/panel/section";
import { formatDate, formatMoney } from "@/lib/format";
import { readSettings } from "@/server/services/settings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { db } = await requireUser();
  const settings = await readSettings(db);
  return (
    <>
      <Section title="Fatura">
        <ActionForm action={setInvoiceStartDayAction} submitLabel="Salvar" resetOnSuccess={false} className="max-w-sm">
          <Field label="Dia de início da fatura" hint="De 1 a 28. Só vale para as faturas criadas daqui em diante.">
            <NumberInput name="day" min={1} max={28} defaultValue={settings.invoiceStartDay} required />
          </Field>
        </ActionForm>
      </Section>
      <Section title="Saldo inicial">
        {settings.opening ? (
          <p className="text-sm">
            {formatMoney(settings.opening.balanceCents)} em {formatDate(settings.opening.date)}. Ele não muda; para corrigir o saldo, use “Ajustar saldo real” no painel.
          </p>
        ) : (
          <p className="text-sm">Ainda não informado. O painel pede no primeiro acesso.</p>
        )}
      </Section>
    </>
  );
}
