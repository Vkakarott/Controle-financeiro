"use client";

import { Bar, BarChart, Cell, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import type { ProjectionRow } from "@/domain/projection";
import { zeroBasedTicks } from "@/lib/axis-ticks";
import { formatMoney, invoiceName } from "@/lib/format";

interface Point {
  name: string;
  value: number;
  row: ProjectionRow;
}

// Compact axis ticks: "R$ 1,2 mil". Values in the tooltip and table stay exact.
function axisMoney(cents: number): string {
  const reais = cents / 100;
  if (Math.abs(reais) >= 1000) return `R$ ${(reais / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$ ${reais.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}

function ProjectionTooltip({ active, payload }: TooltipProps<number, string>) {
  const point = payload?.[0]?.payload as Point | undefined;
  if (!active || !point) return null;
  const { row } = point;
  return (
    <div className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs shadow-md dark:border-zinc-700 dark:bg-zinc-900">
      <p className="mb-1 font-semibold capitalize text-zinc-900 dark:text-zinc-100">{point.name}</p>
      <p className="text-zinc-600 dark:text-zinc-400">Entradas previstas: {formatMoney(row.expectedIncomeCents)}</p>
      <p className="text-zinc-600 dark:text-zinc-400">Saídas previstas: {formatMoney(row.expectedExpenseCents)}</p>
      <p className="mt-1 font-medium text-zinc-900 dark:text-zinc-100">
        Saldo ao fim: {formatMoney(row.endingBalanceCents)}
        {row.belowZero && " (abaixo de zero)"}
      </p>
    </div>
  );
}

// One series (projected ending balance per invoice): blue; a bar below zero switches to the
// reserved "critical" red and always comes with text, so color is never the only signal.
export function ProjectionChart({ rows }: { rows: ProjectionRow[] }) {
  const data: Point[] = rows.map((row) => ({ name: invoiceName(row.periodStart), value: row.endingBalanceCents, row }));
  // Bars grow from zero, so the axis always includes it, with round, evenly spaced ticks.
  const ticks = zeroBasedTicks(data.map((point) => point.value));
  return (
    <div className="h-64 w-full text-zinc-500 [--critical:#d03b3b] [--grid:#e4e4e7] [--series:#2a78d6] dark:[--grid:#3f3f46] dark:[--series:#3987e5]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} stroke="currentColor" />
          <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tickFormatter={axisMoney} tickLine={false} axisLine={false} fontSize={12} width={80} stroke="currentColor" />
          <ReferenceLine y={0} stroke="currentColor" />
          <Tooltip content={<ProjectionTooltip />} cursor={{ fill: "var(--grid)", opacity: 0.4 }} />
          <Bar dataKey="value" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((point) => (
              <Cell key={point.name} fill={point.row.belowZero ? "var(--critical)" : "var(--series)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
