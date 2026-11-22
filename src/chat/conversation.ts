import type Anthropic from "@anthropic-ai/sdk";
import type { ChatTurn } from "./history";
import type { Proposal } from "./proposals";
import type { ChatToolbox } from "./toolbox";

type Message = Anthropic.Beta.BetaMessageParam;
type Reply = Anthropic.Beta.BetaMessage;

export interface ModelRequest {
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  messages: Message[];
}

/** The language model behind the chat. Tests pass a scripted one. */
export interface ChatModel {
  respond(request: ModelRequest): Promise<Reply>;
}

// One message may cost at most this many model calls, however many tools the model asks for.
export const MAX_MODEL_CALLS = 8;
// And at most this many tools actually run for one message; the rest are refused, not run.
export const MAX_TOOL_CALLS = 12;
// Of those, at most this many may be changes proposed to the user.
export const MAX_WRITES_PER_MESSAGE = 2;

export const TOOL_LIMIT_MESSAGE = "Limite de ferramentas por mensagem atingido: esta chamada não foi executada. Responda com o que já tem.";
export const WRITE_LIMIT_MESSAGE = "Limite de propostas por mensagem atingido: esta alteração não foi proposta. Diga ao usuário para pedir de novo em outra mensagem.";

interface Budget {
  calls: number;
  writes: number;
}

// Why a requested tool must not run, or null when it may. Counts the call when it may.
function overBudget(toolbox: ChatToolbox, name: string, budget: Budget): string | null {
  if (budget.calls >= MAX_TOOL_CALLS) return TOOL_LIMIT_MESSAGE;
  if (toolbox.isWrite(name) && budget.writes >= MAX_WRITES_PER_MESSAGE) return WRITE_LIMIT_MESSAGE;
  budget.calls += 1;
  if (toolbox.isWrite(name)) budget.writes += 1;
  return null;
}

export type StopReason = "refusal" | "cut_off" | "too_many_steps" | "no_answer" | "out_of_tokens";

/** Records the tokens one model call cost and says whether the user may keep spending. */
export type Meter = (tokens: number) => Promise<boolean>;

const unmetered: Meter = async () => true;

// Everything the call was billed for: input (cached or not) and output.
export function tokensOf(reply: Reply): number {
  const usage = reply.usage;
  if (!usage) return 0;
  return usage.input_tokens + usage.output_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
}

// `proposals` are the changes the model asked for; none of them has been written.
export type TurnResult =
  | { status: "answered"; reply: string; toolsUsed: string[]; proposals: Proposal[] }
  | { status: "stopped"; reason: StopReason; toolsUsed: string[] };

interface Progress {
  budget: Budget;
  toolsUsed: string[];
  proposals: Proposal[];
}

const toMessage = (turn: ChatTurn): Message => ({ role: turn.role, content: turn.text });

function textOf(reply: Reply): string {
  return reply.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n").trim();
}

function finish(reply: Reply, { toolsUsed, proposals }: Progress): TurnResult {
  if (reply.stop_reason === "refusal") return { status: "stopped", reason: "refusal", toolsUsed };
  if (reply.stop_reason === "max_tokens") return { status: "stopped", reason: "cut_off", toolsUsed };
  const text = textOf(reply);
  return text ? { status: "answered", reply: text, toolsUsed, proposals } : { status: "stopped", reason: "no_answer", toolsUsed };
}

async function runTool(toolbox: ChatToolbox, block: Anthropic.Beta.BetaToolUseBlock, progress: Progress): Promise<Anthropic.Beta.BetaToolResultBlockParam> {
  const refused = overBudget(toolbox, block.name, progress.budget);
  if (refused) return { type: "tool_result", tool_use_id: block.id, content: refused, is_error: true };

  const outcome = await toolbox.call(block.name, block.input);
  progress.toolsUsed.push(block.name);
  if (outcome.proposal) progress.proposals.push(outcome.proposal);
  return { type: "tool_result", tool_use_id: block.id, content: outcome.text, is_error: outcome.isError };
}

// Answers every tool the model asked for in one message, as the API expects. A tool beyond the
// limits gets an error answer and does not run.
async function runTools(toolbox: ChatToolbox, reply: Reply, progress: Progress): Promise<Anthropic.Beta.BetaToolResultBlockParam[]> {
  const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
  for (const block of reply.content) {
    if (block.type === "tool_use") results.push(await runTool(toolbox, block, progress));
  }
  return results;
}

/**
 * Answers the user's last message: asks the model, runs the tools it requests and feeds the
 * results back, until it answers in text, the call limit is reached or the user's token budget
 * runs out.
 */
export async function runChatTurn(model: ChatModel, toolbox: ChatToolbox, system: string, history: ChatTurn[], meter: Meter = unmetered): Promise<TurnResult> {
  const messages = history.map(toMessage);
  const progress: Progress = { budget: { calls: 0, writes: 0 }, toolsUsed: [], proposals: [] };
  const { toolsUsed } = progress;

  for (let call = 0; call < MAX_MODEL_CALLS; call++) {
    const reply = await model.respond({ system, tools: toolbox.definitions, messages });
    const mayContinue = await meter(tokensOf(reply));
    if (reply.stop_reason !== "tool_use") return finish(reply, progress);
    // The answer just paid for is still used; what stops is asking the model again.
    if (!mayContinue) return { status: "stopped", reason: "out_of_tokens", toolsUsed };

    messages.push({ role: "assistant", content: reply.content });
    messages.push({ role: "user", content: await runTools(toolbox, reply, progress) });
  }
  return { status: "stopped", reason: "too_many_steps", toolsUsed };
}
