import { ExpenseActions, IncomeActions, NewEntries } from "@/components/entries/entry-actions";
import { requireUser } from "@/app/current-user";
import { ReservationControls } from "@/components/entries/reservations";
import { AdjustBalance } from "@/components/panel/adjust-balance";
import { BalanceCards } from "@/components/panel/balance-cards";
import { InvoiceDetail } from "@/components/panel/invoice-detail";
import { Notice } from "@/components/panel/notice";
import { OpeningBalanceSetup } from "@/components/panel/opening-balance";
import { Projection } from "@/components/panel/projection";
import { Transit } from "@/components/panel/transit";
import { Upcoming } from "@/components/panel/upcoming";
import { today } from "@/server/clock";
import { loadPanel } from "@/server/panel";
import { listCategories } from "@/server/services/categories";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ fatura?: string }> }) {
  const { db } = await requireUser();
  const { fatura } = await searchParams;
  const now = today();
  const { dashboard, warning } = await loadPanel(db, now, { invoiceId: fatura });
  const context = { today: now, categories: await listCategories(db), invoices: dashboard.invoiceOptions };

  if (dashboard.openingBalanceRequired || !dashboard.balances) return <OpeningBalanceSetup today={now} />;

  return (
    <>
      {warning && <Notice>{warning}</Notice>}
      <BalanceCards balances={dashboard.balances} />
      <div>
        <AdjustBalance today={now} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Transit transit={dashboard.transit} />
        <Upcoming items={dashboard.upcoming} />
      </div>
      <Projection rows={dashboard.projection} />
      {dashboard.selected && (
        <InvoiceDetail
          detail={dashboard.selected}
          options={dashboard.invoiceOptions}
          toolbar={<NewEntries {...context} />}
          expenseActions={(expense) => (
            <ExpenseActions
              expense={expense}
              {...context}
              extra={<ReservationControls expenseId={expense.id} amountCents={expense.amountCents} reservedCents={expense.reservedCents} active={expense.activeReservations} />}
            />
          )}
          incomeActions={(income) => <IncomeActions income={income} {...context} />}
        />
      )}
    </>
  );
}
