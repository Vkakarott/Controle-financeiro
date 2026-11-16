import { adjustBalanceAction } from "@/app/actions/money-moves";
import { ActionForm } from "@/components/forms/action-form";
import { DateInput, Field, MoneyInput, TextInput } from "@/components/forms/fields";
import type { IsoDate } from "@/domain/date";
import { Disclosure } from "./disclosure";

// "My bank says R$ X": the difference is stored as a dated adjustment.
export function AdjustBalance({ today }: { today: IsoDate }) {
  return (
    <Disclosure label="Ajustar saldo real">
      <ActionForm action={adjustBalanceAction} submitLabel="Ajustar">
        <Field label="Saldo real no banco (R$)">
          <MoneyInput name="target" required />
        </Field>
        <Field label="Data">
          <DateInput name="date" defaultValue={today} max={today} required />
        </Field>
        <Field label="Motivo (opcional)">
          <TextInput name="reason" placeholder="Ex.: tarifa bancária" />
        </Field>
      </ActionForm>
    </Disclosure>
  );
}
