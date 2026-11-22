import type { McpDeps } from "@/mcp/deps";
import { logger } from "@/server/logger";
import { CHAT_UNAVAILABLE_MESSAGE, type ChatConfig } from "./config";
import { runChatTurn, type ChatModel, type TurnResult } from "./conversation";
import { STOP_MESSAGES, apiErrorMessage, errorSummary } from "./errors";
import { parseHistory, type ChatTurn } from "./history";
import { chatSystemPrompt } from "./prompt";
import { openChatToolbox } from "./toolbox";

export type ChatAnswer = { ok: true; reply: string } | { ok: false; message: string };

export interface AnswerDeps extends McpDeps {
  config: ChatConfig;
  /** Builds the model for an enabled chat; tests pass a scripted one. */
  model: (config: Extract<ChatConfig, { enabled: true }>) => ChatModel;
}

async function converse(deps: AnswerDeps, config: Extract<ChatConfig, { enabled: true }>, history: ChatTurn[]): Promise<TurnResult> {
  const toolbox = await openChatToolbox(deps, config.allowWrites);
  try {
    return await runChatTurn(deps.model(config), toolbox, chatSystemPrompt(deps.today(), config.allowWrites), history);
  } finally {
    await toolbox.close();
  }
}

/**
 * Answers the owner's last message. Every failure comes back as a sentence for the owner; the log
 * gets the tools used and the kind of failure, never the conversation or the API key.
 */
export async function answerChat(deps: AnswerDeps, input: unknown): Promise<ChatAnswer> {
  if (!deps.config.enabled) return { ok: false, message: CHAT_UNAVAILABLE_MESSAGE };
  const history = parseHistory(input);
  if (!history.ok) return { ok: false, message: history.error.message };

  try {
    const result = await converse(deps, deps.config, history.value);
    logger.info({ status: result.status, toolsUsed: result.toolsUsed }, "chat turn finished");
    return result.status === "answered" ? { ok: true, reply: result.reply } : { ok: false, message: STOP_MESSAGES[result.reason] };
  } catch (error) {
    logger.error(errorSummary(error), "chat turn failed");
    return { ok: false, message: apiErrorMessage(error) };
  }
}

export const SIGNED_OUT_MESSAGE = "Sua sessão expirou. Entre de novo para usar o chat.";

/** The entry point for the server action: only the owner's session reaches the model. */
export async function answerOwner(authenticated: boolean, deps: AnswerDeps, input: unknown): Promise<ChatAnswer> {
  if (!authenticated) return { ok: false, message: SIGNED_OUT_MESSAGE };
  return answerChat(deps, input);
}
