import { proposalLines } from "@/chat/proposal-view";
import type { SignedProposal } from "@/chat/proposals";

export interface ProposalState {
  proposal: SignedProposal;
  status: "waiting" | "confirming" | "done" | "failed" | "discarded";
  message?: string;
}

const OUTCOME: Record<"done" | "failed" | "discarded", string> = {
  done: "Gravado.",
  failed: "Não foi gravado.",
  discarded: "Descartada: nada foi gravado.",
};

interface ProposalCardProps {
  state: ProposalState;
  onConfirm: () => void;
  onDiscard: () => void;
}

// A change the assistant asked for. It shows exactly what would be written and does nothing until
// the user presses "Confirmar".
export function ProposalCard({ state, onConfirm, onDiscard }: ProposalCardProps) {
  const { proposal, status, message } = state;
  const open = status === "waiting" || status === "confirming";
  return (
    <section aria-label={`Proposta: ${proposal.title}`} className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950">
      <h3 className="font-semibold">Proposta do assistente: {proposal.title}</h3>
      <dl className="my-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {proposalLines(proposal.args).map((line) => (
          <div key={line.label} className="contents">
            <dt className="text-zinc-600 dark:text-zinc-400">{line.label}</dt>
            <dd className="break-words">{line.value}</dd>
          </div>
        ))}
      </dl>
      {open ? (
        <div className="flex items-center gap-2">
          <button type="button" onClick={onConfirm} disabled={status === "confirming"} className="rounded-md bg-blue-600 px-3 py-1 font-medium text-white disabled:opacity-60">
            Confirmar
          </button>
          <button type="button" onClick={onDiscard} disabled={status === "confirming"} className="rounded-md px-3 py-1 underline disabled:opacity-60">
            Descartar
          </button>
          <span className="text-xs text-zinc-600 dark:text-zinc-400">Nada foi gravado ainda. A proposta vale por 5 minutos.</span>
        </div>
      ) : (
        <p role="status">
          {OUTCOME[status]} {message}
        </p>
      )}
    </section>
  );
}
