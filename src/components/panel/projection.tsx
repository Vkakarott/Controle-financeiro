import type { ProjectionRow } from "@/domain/projection";
import { formatMoney, invoiceName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ProjectionChart } from "./projection-chart";
import { Empty, Section } from "./section";
import { StatusBadge } from "./status-badge";

const th = "px-2 py-1 text-left text-xs font-medium text-zinc-500";
const num = "px-2 py-1.5 text-right tabular-nums";

// The chart and, below it, the same numbers as a table (readable without the chart).
export function Projection({ rows }: { rows: ProjectionRow[] }) {
  return (
    <Section title="Projeção do saldo">
      {rows.length === 0 ? (
        <Empty>Sem dados para projetar.</Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-500">Saldo real ao fim de cada fatura, somando o que está previsto (recorrentes e parcelas incluídos). Reservas não contam: o dinheiro reservado ainda está na conta.</p>
          <ProjectionChart rows={rows} />
          <details>
            <summary className="cursor-pointer text-sm font-medium">Ver em tabela</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Fatura</th>
                    <th className={th}>Situação</th>
                    <th className={cn(th, "text-right")}>Entradas</th>
                    <th className={cn(th, "text-right")}>Saídas</th>
                    <th className={cn(th, "text-right")}>Saldo ao fim</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.periodStart} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="px-2 py-1.5 capitalize">{invoiceName(row.periodStart)}</td>
                      <td className="px-2 py-1.5">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className={num}>{formatMoney(row.expectedIncomeCents)}</td>
                      <td className={num}>{formatMoney(row.expectedExpenseCents)}</td>
                      <td className={cn(num, row.belowZero && "font-semibold text-red-600 dark:text-red-400")}>
                        {formatMoney(row.endingBalanceCents)}
                        {row.belowZero && " ⚠ abaixo de zero"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </Section>
  );
}
