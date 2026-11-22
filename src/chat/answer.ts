import type { McpDeps } from "@/mcp/deps";
import { logger } from "@/server/logger";
import { CHAT_UNAVAILABLE_MESSAGE, accessMessage, chatAccess, type ChatConfig, type EnabledChatConfig } from "./config";
import { runChatTurn, type ChatModel, type TurnResult } from "./conversation";
import { STOP_MESSAGES, apiErrorMessage, errorSummary } from "./errors";
import { parseHistory, type ChatTurn } from "./history";
import { chatSystemPrompt } from "./prompt";
import { openChatToolbox } from "./toolbox";
import { USAGE_MESSAGES, admitMessage, recordTokens } from "./usage";

export type ChatAnswer = { ok: true; reply: string } | { ok: false; message: string };

export interface AnswerDeps extends McpDeps {
  config: ChatConfig;
  /** Builds the model for an enabled chat; tests pass a scripted one. */
  model: (config: EnabledChatConfig) => ChatModel;
  now: () => Date;
}

async function converse(deps: AnswerDeps, config: EnabledChatConfig, history: ChatTurn[]): Promise<TurnResult> {
  const toolbox = await openChatToolbox(deps, config.allowWrites);
  try {
    const meter = async (tokens: number): Promise<boolean> => (await recordTokens(deps.db, tokens, deps.now())) < config.limits.tokensPerDay;
    return await runChatTurn(deps.model(config), toolbox, chatSystemPrompt(deps.today(), config.allowWrites), history, meter);
  } finally {
    await toolbox.close();
  }
}

/**
 * Answers the user's last message. Every failure comes back as a sentence for the user; the log
 * gets the tools used and the kind of failure, never the conversation or the API key. A message
 * beyond the user's hourly or daily limit is refused before the model is called.
 */
export async function answerChat(deps: AnswerDeps, input: unknown): Promise<ChatAnswer> {
  if (!deps.config.enabled) return { ok: false, message: CHAT_UNAVAILABLE_MESSAGE };
  const history = parseHistory(input);
  if (!history.ok) return { ok: false, message: history.error.message };

  try {
    const admission = await admitMessage(deps.db, deps.config.limits, deps.now());
    if (admission !== "ok") return { ok: false, message: USAGE_MESSAGES[admission] };
    const result = await converse(deps, deps.config, history.value);
    logger.info({ status: result.status, toolsUsed: result.toolsUsed }, "chat turn finished");
    return result.status === "answered" ? { ok: true, reply: result.reply } : { ok: false, message: STOP_MESSAGES[result.reason] };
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
export async function answerUser(user: { email: string } | null, deps: AnswerDeps, input: unknown): Promise<ChatAnswer> {
  if (!user) return { ok: false, message: SIGNED_OUT_MESSAGE };
  const access = chatAccess(deps.config, user.email);
  if (access !== "allowed") return { ok: false, message: accessMessage(access) };
  return answerChat(deps, input);
}
