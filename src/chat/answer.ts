import type { McpDeps } from "@/mcp/deps";
import { logger } from "@/server/logger";
import { CHAT_UNAVAILABLE_MESSAGE, accessMessage, chatAccess, type ChatConfig, type EnabledChatConfig } from "./config";
import { firstRequest, runChatTurn, type ChatModel, type TurnResult } from "./conversation";
import { STOP_MESSAGES, apiErrorMessage, errorSummary } from "./errors";
import { parseHistory, signReply, type ChatTurn } from "./history";
import { chatSystemPrompt } from "./prompt";
import { signProposal, verifyProposal, type SignedProposal } from "./proposals";
import { openChatToolbox } from "./toolbox";
import { BudgetExhausted, MessageBudget, meteredModel, reservationFor } from "./metering";
import { MESSAGE_BUDGET_MESSAGE, OUT_OF_TOKENS_MIDWAY_MESSAGE, USAGE_MESSAGES, admitMessage, reserveForMessage, settleMessage } from "./usage";

// `proposals` are changes the model asked for. None was written: each one waits for the user to
// confirm it with its token (confirmProposal).
// `signature` proves, on the next message, that the reply came from this server (see history.ts).
export type ChatAnswer = { ok: true; reply: string; signature: string; proposals: SignedProposal[] } | { ok: false; message: string };

export interface AnswerDeps extends McpDeps {
  config: ChatConfig;
  /** Builds the model for an enabled chat; tests pass a scripted one. */
  model: (config: EnabledChatConfig) => ChatModel;
  now: () => Date;
  /** Signs the proposals and the assistant's replies; the app's AUTH_SECRET. */
  secret: string;
}

// Why a turn could not be paid for, as a sentence for the user.
function budgetMessage(error: BudgetExhausted, budget: MessageBudget | null, config: EnabledChatConfig): string {
  if (!budget) return USAGE_MESSAGES.out_of_tokens;
  // A reservation smaller than a message's allowance means the day was what ran short.
  return budget.granted < config.limits.tokensPerMessage ? OUT_OF_TOKENS_MIDWAY_MESSAGE : MESSAGE_BUDGET_MESSAGE;
}

/**
 * Runs one turn with its whole cost reserved first. The reservation covers at least the worst case
 * of the first call and at most the per-message allowance; whatever the turn does not spend goes
 * back to the user's day when it ends, however it ends.
 */
async function converse(deps: AnswerDeps, config: EnabledChatConfig, history: ChatTurn[]): Promise<TurnResult | string> {
  const toolbox = await openChatToolbox(deps, config.allowWrites);
  let budget: MessageBudget | null = null;
  let holdId: string | null = null;
  try {
    const system = chatSystemPrompt(deps.today(), config.allowWrites);
    const min = reservationFor(firstRequest(toolbox, system, history), config.maxOutputTokens);
    const want = Math.max(config.limits.tokensPerMessage, min);
    const reservation = await reserveForMessage(deps.db, { want, min, limit: config.limits.tokensPerDay }, deps.now());
    if (!reservation) return USAGE_MESSAGES.out_of_tokens;

    holdId = reservation.id;
    budget = new MessageBudget(reservation.granted, config.maxOutputTokens);
    return await runChatTurn(meteredModel(deps.model(config), budget), toolbox, system, history);
  } catch (error) {
    if (error instanceof BudgetExhausted) return budgetMessage(error, budget, config);
    throw error;
  } finally {
    if (holdId && budget) await settleMessage(deps.db, holdId, { spent: budget.spent, inDoubt: budget.inDoubt, limit: config.limits.tokensPerDay }, deps.now());
    await toolbox.close();
  }
}

/**
 * Answers the user's last message. Every failure comes back as a sentence for the user; the log
 * gets the tools used and the kind of failure, never the conversation or the API key. A message
 * beyond the user's hourly or daily limit is refused before the model is called, and the whole
 * message has its budget reserved in the user's day before its first model call (usage.ts). The model never
 * writes: a change it asks for comes back as a signed proposal.
 */
export async function answerChat(deps: AnswerDeps, input: unknown): Promise<ChatAnswer> {
  if (!deps.config.enabled) return { ok: false, message: CHAT_UNAVAILABLE_MESSAGE };
  const history = parseHistory(deps.secret, deps.db.$userId, input);
  if (!history.ok) return { ok: false, message: history.error.message };

  try {
    const admission = await admitMessage(deps.db, deps.config.limits, deps.now());
    if (admission !== "ok") return { ok: false, message: USAGE_MESSAGES[admission] };
    const result = await converse(deps, deps.config, history.value);
    if (typeof result === "string") return { ok: false, message: result };
    logger.info({ status: result.status, toolsUsed: result.toolsUsed }, "chat turn finished");
    if (result.status !== "answered") return { ok: false, message: STOP_MESSAGES[result.reason] };
    const proposals = result.proposals.map((proposal) => signProposal(deps.secret, deps.db.$userId, proposal, deps.now()));
    return { ok: true, reply: result.reply, signature: signReply(deps.secret, deps.db.$userId, history.value, result.reply), proposals };
  } catch (error) {
    logger.error(errorSummary(error), "chat turn failed");
    return { ok: false, message: apiErrorMessage(error) };
  }
}

export const SIGNED_OUT_MESSAGE = "Sua sessão expirou. Entre de novo para usar o chat.";

/**
 * The entry point for the server action. `deps.db` must be the client confined to `user`: the
 * model then reads and writes only that user's data. An account that is not allowed to use the
 * chat never reaches the model.
 */
export async function answerUser(user: { chatEnabled: boolean } | null, deps: AnswerDeps, input: unknown): Promise<ChatAnswer> {
  if (!user) return { ok: false, message: SIGNED_OUT_MESSAGE };
  const access = chatAccess(deps.config, user.chatEnabled);
  if (access !== "allowed") return { ok: false, message: accessMessage(access) };
  return answerChat(deps, input);
}

export type Confirmation = { ok: true; message: string } | { ok: false; message: string };

export const WRITES_OFF_MESSAGE = "As alterações pelo chat estão desligadas.";

async function applyProposal(deps: AnswerDeps, tool: string, args: Record<string, unknown>, id: string): Promise<Confirmation> {
  const toolbox = await openChatToolbox(deps, true);
  try {
    const outcome = await toolbox.execute(tool, args, `chat-${id}`);
    logger.info({ tool, applied: !outcome.isError }, "chat proposal confirmed");
    return { ok: !outcome.isError, message: outcome.text };
  } finally {
    await toolbox.close();
  }
}

/**
 * Writes a change the user confirmed on the screen. The token must have been signed by this
 * server for this user, for exactly this tool and these arguments, a few minutes ago at most.
 * Confirming the same token again writes nothing more (its id is the write's idempotency key).
 */
export async function confirmProposal(user: { chatEnabled: boolean } | null, deps: AnswerDeps, token: unknown): Promise<Confirmation> {
  if (!user) return { ok: false, message: SIGNED_OUT_MESSAGE };
  const access = chatAccess(deps.config, user.chatEnabled);
  if (access !== "allowed") return { ok: false, message: accessMessage(access) };
  if (!deps.config.enabled || !deps.config.allowWrites) return { ok: false, message: WRITES_OFF_MESSAGE };

  const claims = verifyProposal(deps.secret, token, deps.db.$userId, deps.now());
  if (!claims.ok) return { ok: false, message: claims.error.message };
  try {
    return await applyProposal(deps, claims.value.tool, claims.value.args, claims.value.id);
  } catch (error) {
    logger.error(errorSummary(error), "chat proposal failed");
    return { ok: false, message: "Não foi possível gravar agora. Confira no painel antes de tentar de novo." };
  }
}
