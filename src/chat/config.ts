import type { Env } from "@/server/env";
import type { UsageLimits } from "./usage";

export type ChatConfig =
  | { enabled: false }
  | { enabled: true; apiKey: string; model: string; allowWrites: boolean; limits: UsageLimits; maxOutputTokens: number };

export type EnabledChatConfig = Extract<ChatConfig, { enabled: true }>;

// Shown on the chat page and returned by the action when the key is missing.
export const CHAT_UNAVAILABLE_MESSAGE =
  "O chat está desligado: a variável ANTHROPIC_API_KEY não foi definida no ambiente. Veja o .env.example.";

export const CHAT_NOT_ALLOWED_MESSAGE = "O chat não está liberado para a sua conta.";

type ChatEnv = Pick<
  Env,
  "ANTHROPIC_API_KEY" | "CHAT_MODEL" | "CHAT_ALLOW_WRITES" | "CHAT_MESSAGES_PER_HOUR" | "CHAT_TOKENS_PER_DAY" | "CHAT_TOKENS_PER_MESSAGE" | "CHAT_MAX_OUTPUT_TOKENS"
>;

export function chatConfig(env: ChatEnv): ChatConfig {
  if (!env.ANTHROPIC_API_KEY) return { enabled: false };
  return {
    enabled: true,
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.CHAT_MODEL,
    allowWrites: env.CHAT_ALLOW_WRITES,
    limits: { messagesPerHour: env.CHAT_MESSAGES_PER_HOUR, tokensPerDay: env.CHAT_TOKENS_PER_DAY, tokensPerMessage: env.CHAT_TOKENS_PER_MESSAGE },
    maxOutputTokens: env.CHAT_MAX_OUTPUT_TOKENS,
  };
}

export type ChatAccess = "off" | "not_allowed" | "allowed";

// The key belongs to whoever runs the app and every message costs money, so the chat is closed to
// every account the operator has not enabled (User.chatEnabled). The flag comes from the database,
// never from anything the account declares about itself.
export function chatAccess(config: ChatConfig, chatEnabled: boolean): ChatAccess {
  if (!config.enabled) return "off";
  return chatEnabled ? "allowed" : "not_allowed";
}

export function accessMessage(access: Exclude<ChatAccess, "allowed">): string {
  return access === "off" ? CHAT_UNAVAILABLE_MESSAGE : CHAT_NOT_ALLOWED_MESSAGE;
}
