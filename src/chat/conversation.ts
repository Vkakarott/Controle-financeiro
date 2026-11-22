import type Anthropic from "@anthropic-ai/sdk";
import type { ChatTurn } from "./history";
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

// One owner message may cost at most this many model calls, however many tools the model asks for.
export const MAX_MODEL_CALLS = 8;

export type StopReason = "refusal" | "cut_off" | "too_many_steps" | "no_answer";

export type TurnResult =
  | { status: "answered"; reply: string; toolsUsed: string[] }
  | { status: "stopped"; reason: StopReason; toolsUsed: string[] };

const toMessage = (turn: ChatTurn): Message => ({ role: turn.role, content: turn.text });

function textOf(reply: Reply): string {
  return reply.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n").trim();
}

function finish(reply: Reply, toolsUsed: string[]): TurnResult {
  if (reply.stop_reason === "refusal") return { status: "stopped", reason: "refusal", toolsUsed };
  if (reply.stop_reason === "max_tokens") return { status: "stopped", reason: "cut_off", toolsUsed };
  const text = textOf(reply);
  return text ? { status: "answered", reply: text, toolsUsed } : { status: "stopped", reason: "no_answer", toolsUsed };
}

// Runs every tool the model asked for and answers them all in one message, as the API expects.
async function runTools(toolbox: ChatToolbox, reply: Reply, toolsUsed: string[]): Promise<Anthropic.Beta.BetaToolResultBlockParam[]> {
  const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
  for (const block of reply.content) {
    if (block.type !== "tool_use") continue;
    const outcome = await toolbox.call(block.name, block.input);
    toolsUsed.push(block.name);
    results.push({ type: "tool_result", tool_use_id: block.id, content: outcome.text, is_error: outcome.isError });
  }
  return results;
}

/**
 * Answers the owner's last message: asks the model, runs the tools it requests and feeds the
 * results back, until it answers in text or the call limit is reached.
 */
export async function runChatTurn(model: ChatModel, toolbox: ChatToolbox, system: string, history: ChatTurn[]): Promise<TurnResult> {
  const messages = history.map(toMessage);
  const toolsUsed: string[] = [];

  for (let call = 0; call < MAX_MODEL_CALLS; call++) {
    const reply = await model.respond({ system, tools: toolbox.definitions, messages });
    if (reply.stop_reason !== "tool_use") return finish(reply, toolsUsed);

    messages.push({ role: "assistant", content: reply.content });
    messages.push({ role: "user", content: await runTools(toolbox, reply, toolsUsed) });
  }
  return { status: "stopped", reason: "too_many_steps", toolsUsed };
}
