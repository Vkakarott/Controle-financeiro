import type { Balances } from "@/domain/balance";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const CARDS: { key: keyof Balances; label: string; hint: string }[] = [
  { key: "realCents", label: "Saldo real", hint: "O que está na conta agora." },
  { key: "reservedCents", label: "Reservado", hint: "Separado para despesas que ainda vão ser pagas." },
  { key: "freeCents", label: "Saldo livre", hint: "Real menos reservado: o que dá para usar." },
];

export function BalanceCards({ balances }: { balances: Balances }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {CARDS.map(({ key, label, hint }) => (
        <div key={key} className="rounded-xl border border-zinc-200 bg-white/90 p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
          <p className="text-sm text-zinc-500">{label}</p>
          <p className={cn("text-2xl font-semibold tabular-nums", balances[key] < 0 && "text-red-600 dark:text-red-400")}>{formatMoney(balances[key])}</p>
          <p className="mt-1 text-xs text-zinc-500">{hint}</p>
        </div>
      ))}
    </div>
  );
}
