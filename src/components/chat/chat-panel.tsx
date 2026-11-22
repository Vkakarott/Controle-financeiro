"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { confirmChatProposal, sendChatMessage } from "@/app/actions/chat";
import type { ClientTurn } from "@/chat/history";
import { Notice } from "@/components/panel/notice";
import { ProposalCard, type ProposalState } from "./proposal-card";
import { cn } from "@/lib/utils";

const UNEXPECTED = "Não foi possível enviar a mensagem. Confira a conexão e tente de novo.";

export function scopeNote(allowWrites: boolean): string {
  return allowWrites
    ? "O chat consulta seus dados e pode propor lançamentos, edições, reservas e categorias; nada é gravado sem você confirmar no botão. Pagar, receber e excluir, só pelo painel."
    : "O chat só consulta seus dados. Para lançar, pagar ou editar, use o painel.";
}

export function Transcript({ turns, pending }: { turns: ClientTurn[]; pending: boolean }) {
  return (
    <ol aria-live="polite" className="flex flex-col gap-2">
      {turns.map((turn, index) => (
        <li
          key={index}
          className={cn(
            "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm",
            turn.role === "user" ? "self-end bg-blue-600 text-white" : "self-start bg-zinc-100 dark:bg-zinc-800",
          )}
        >
          <span className="sr-only">{turn.role === "user" ? "Você: " : "Assistente: "}</span>
          {turn.text}
        </li>
      ))}
      {pending && <li className="self-start text-sm text-zinc-500">Consultando…</li>}
    </ol>
  );
}

interface ComposerProps {
  draft: string;
  pending: boolean;
  onDraft: (value: string) => void;
  onSend: () => void;
}

function Composer({ draft, pending, onDraft, onSend }: ComposerProps) {
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onSend();
  };
  // Enter sends; Shift+Enter breaks the line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onSend();
  };
  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <textarea
        aria-label="Mensagem"
        placeholder="Pergunte sobre seus saldos, faturas e vencimentos"
        rows={2}
        maxLength={4000}
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={onKeyDown}
        className="w-full resize-y rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm shadow-sm focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
      />
      <button type="submit" disabled={pending || draft.trim() === ""} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">
        Enviar
      </button>
    </form>
  );
}

const FAILED = { ok: false as const, message: UNEXPECTED };

// The changes the assistant proposed in its last answer. A new answer replaces them: what was not
// confirmed by then is dropped.
function useProposals() {
  const [proposals, setProposals] = useState<ProposalState[]>([]);
  const update = (token: string, change: Partial<ProposalState>): void =>
    setProposals((current) => current.map((state) => (state.proposal.token === token ? { ...state, ...change } : state)));

  const confirm = async (token: string): Promise<void> => {
    update(token, { status: "confirming" });
    const result = await confirmChatProposal(token).catch(() => FAILED);
    update(token, { status: result.ok ? "done" : "failed", message: result.message });
  };
  const discard = (token: string): void => update(token, { status: "discarded" });
  return { proposals, setProposals, confirm, discard };
}

// The conversation lives only in this component: leaving the page or reloading starts over.
function useConversation(onProposals: (proposals: ProposalState[]) => void) {
  const [turns, setTurns] = useState<ClientTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (): Promise<void> => {
    const text = draft.trim();
    if (pending || text === "") return;
    const asked: ClientTurn[] = [...turns, { role: "user", text }];
    setTurns(asked);
    setDraft("");
    setError(null);
    setPending(true);
    const answer = await sendChatMessage(JSON.stringify(asked)).catch(() => FAILED);
    setPending(false);
    if (answer.ok) {
      onProposals(answer.proposals.map((proposal) => ({ proposal, status: "waiting" })));
      // The signature goes back with the next message: the server only accepts its own replies.
      return setTurns([...asked, { role: "assistant", text: answer.reply, signature: answer.signature }]);
    }
    // The message was not answered: take it back so the user can fix or resend it.
    setTurns(turns);
    setDraft(text);
    setError(answer.message);
  };
  const reset = (): void => {
    setTurns([]);
    setError(null);
    onProposals([]);
  };
  return { turns, draft, pending, error, setDraft, send, reset };
}

export function ChatPanel({ allowWrites }: { allowWrites: boolean }) {
  const { proposals, setProposals, confirm, discard } = useProposals();
  const chat = useConversation(setProposals);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-zinc-500">
        {scopeNote(allowWrites)} As mensagens e os dados consultados são enviados à API do Claude (Anthropic). A conversa não fica salva.
      </p>
      <Transcript turns={chat.turns} pending={chat.pending} />
      {proposals.map((state) => (
        <ProposalCard key={state.proposal.token} state={state} onConfirm={() => confirm(state.proposal.token)} onDiscard={() => discard(state.proposal.token)} />
      ))}
      {chat.error && <Notice>{chat.error}</Notice>}
      <Composer draft={chat.draft} pending={chat.pending} onDraft={chat.setDraft} onSend={chat.send} />
      {chat.turns.length > 0 && (
        <button type="button" onClick={chat.reset} disabled={chat.pending} className="self-start text-sm text-zinc-500 underline disabled:opacity-60">
          Nova conversa
        </button>
      )}
    </div>
  );
}
