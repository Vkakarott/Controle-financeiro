import { releaseReservationAction, reserveAction } from "@/app/actions/money-moves";
import { ActionForm } from "@/components/forms/action-form";
import { Field, MoneyInput } from "@/components/forms/fields";
import type { Cents } from "@/domain/money";
import type { Reservation } from "@/domain/types";
import { centsToInput, formatMoney } from "@/lib/format";

interface ReservationsProps {
  expenseId: string;
  amountCents: Cents;
  reservedCents: Cents;
  active: Reservation[];
}

// Reserving sets money aside for this expense; it must fit in the free balance.
export function ReservationControls({ expenseId, amountCents, reservedCents, active }: ReservationsProps) {
  const remaining = Math.max(0, amountCents - reservedCents);
  return (
    <div className="flex flex-col gap-2">
      {remaining > 0 && (
        <ActionForm action={reserveAction} submitLabel="Reservar" variant="subtle" resetOnSuccess={false}>
          <input type="hidden" name="id" value={expenseId} />
          <Field label="Reservar (R$)" hint={`Falta reservar ${formatMoney(remaining)}.`}>
            <MoneyInput name="amount" defaultValue={centsToInput(remaining)} required />
          </Field>
        </ActionForm>
      )}
      {active.map((reservation) => (
        <ActionForm key={reservation.id} action={releaseReservationAction} submitLabel={`Liberar ${formatMoney(reservation.amountCents)}`} variant="subtle" resetOnSuccess={false}>
          <input type="hidden" name="id" value={reservation.id} />
        </ActionForm>
      ))}
    </div>
  );
}
