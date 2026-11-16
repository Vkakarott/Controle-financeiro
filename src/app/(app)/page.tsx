import { BalanceCards } from "@/components/panel/balance-cards";
import { InvoiceDetail } from "@/components/panel/invoice-detail";
import { Notice } from "@/components/panel/notice";
import { OpeningBalanceSetup } from "@/components/panel/opening-balance";
import { Transit } from "@/components/panel/transit";
import { prisma } from "@/lib/prisma";
import { today } from "@/server/clock";
import { loadPanel } from "@/server/panel";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ fatura?: string }> }) {
  const { fatura } = await searchParams;
  const now = today();
  const { dashboard, warning } = await loadPanel(prisma, now, { invoiceId: fatura });

  if (dashboard.openingBalanceRequired || !dashboard.balances) return <OpeningBalanceSetup today={now} />;

  return (
    <>
      {warning && <Notice>{warning}</Notice>}
      <BalanceCards balances={dashboard.balances} />
      <Transit transit={dashboard.transit} />
      {dashboard.selected && <InvoiceDetail detail={dashboard.selected} options={dashboard.invoiceOptions} />}
    </>
  );
}
