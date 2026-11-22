import Link from "next/link";
import { requireUser } from "@/app/current-user";
import { Notice } from "@/components/panel/notice";
import { Empty, Section } from "@/components/panel/section";
import { StatusBadge } from "@/components/panel/status-badge";
import { formatMoney, formatPeriod, invoiceName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { today } from "@/server/clock";
import { loadPanel } from "@/server/panel";

export const dynamic = "force-dynamic";

const th = "px-2 py-1 text-left text-xs font-medium text-zinc-500";
const num = "px-2 py-1.5 text-right tabular-nums";

// Every invoice, open, closed or settled, newest first, with the same totals as the panel.
export default async function InvoicesPage() {
  const { db } = await requireUser();
  const { dashboard, warning } = await loadPanel(db, today());
  const { history } = dashboard;

  return (
    <>
      {warning && <Notice>{warning}</Notice>}
      <Section title="Histórico de faturas">
        {history.length === 0 ? (
          <Empty>Nenhuma fatura ainda.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Fatura</th>
                  <th className={th}>Situação</th>
                  <th className={cn(th, "text-right")}>Recebido</th>
                  <th className={cn(th, "text-right")}>Pago</th>
                  <th className={cn(th, "text-right")}>A pagar</th>
                  <th className={cn(th, "text-right")}>Saldo</th>
                  <th className={cn(th, "text-right")}>Falta</th>
                </tr>
              </thead>
              <tbody>
                {history.map((s) => (
                  <tr key={s.invoiceId} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="px-2 py-1.5">
                      <Link href={`/?fatura=${s.invoiceId}`} className="font-medium capitalize hover:underline">
                        {invoiceName(s.periodStart)}
                      </Link>
                      <div className="text-xs text-zinc-500">{formatPeriod(s.periodStart, s.periodEnd)}</div>
                    </td>
                    <td className="px-2 py-1.5">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className={num}>{formatMoney(s.receivedCents)}</td>
                    <td className={num}>{formatMoney(s.paidCents)}</td>
                    <td className={num}>{formatMoney(s.pendingCents)}</td>
                    <td className={num}>{formatMoney(s.balanceCents)}</td>
                    <td className={cn(num, s.gapCents > 0 && "text-red-600 dark:text-red-400")}>{formatMoney(s.gapCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
