import type { IsoDate } from "@/domain/date";
import { setOpeningBalanceAction } from "@/app/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { DateInput, Field, MoneyInput } from "@/components/forms/fields";
import { Section } from "./section";

// First access: the panel needs the real account balance before computing anything.
export function OpeningBalanceSetup({ today }: { today: IsoDate }) {
  return (
    <Section title="Bem-vindo! Qual é o saldo da sua conta?" className="mx-auto w-full max-w-md">
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
        Informe quanto há na conta agora. Ele é registrado uma única vez; correções depois viram ajustes de saldo.
      </p>
      <ActionForm action={setOpeningBalanceAction} submitLabel="Salvar saldo inicial" resetOnSuccess={false}>
        <Field label="Saldo atual (R$)">
          <MoneyInput name="balance" required autoFocus />
        </Field>
        <Field label="Data do saldo">
          <DateInput name="date" defaultValue={today} max={today} required />
        </Field>
      </ActionForm>
    </Section>
  );
}
