import type { TransitView } from "@/domain/invoice-summary";
import { InvoiceSummaryCard } from "./invoice-summary";
import { Empty, Section } from "./section";

// The open invoice next to the closed ones that still have bills to pay.
export function Transit({ transit }: { transit: TransitView }) {
  const items = [...transit.closed, ...(transit.open ? [transit.open] : [])];
  return (
    <Section title="Em trânsito">
      {items.length === 0 ? (
        <Empty>Nenhuma fatura aberta ou pendente.</Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((summary) => (
            <InvoiceSummaryCard key={summary.invoiceId} summary={summary} linked />
          ))}
        </div>
      )}
    </Section>
  );
}
