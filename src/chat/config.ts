import type { Env } from "@/server/env";
import type { UsageLimits } from "./usage";

export type ChatConfig =
  | { enabled: false }
  | { enabled: true; apiKey: string; model: string; allowWrites: boolean; allowedEmails: string[]; limits: UsageLimits; maxOutputTokens: number };

export type EnabledChatConfig = Extract<ChatConfig, { enabled: true }>;

// Shown on the chat page and returned by the action when the key is missing.
export const CHAT_UNAVAILABLE_MESSAGE =
  "O chat está desligado: a variável ANTHROPIC_API_KEY não foi definida no ambiente. Veja o .env.example.";

export const CHAT_NOT_ALLOWED_MESSAGE = "O chat não está liberado para a sua conta.";

type ChatEnv = Pick<
  Env,
  "ANTHROPIC_API_KEY" | "CHAT_MODEL" | "CHAT_ALLOW_WRITES" | "CHAT_ALLOWED_EMAILS" | "CHAT_MESSAGES_PER_HOUR" | "CHAT_TOKENS_PER_DAY" | "CHAT_MAX_OUTPUT_TOKENS"
>;

export function chatConfig(env: ChatEnv): ChatConfig {
  if (!env.ANTHROPIC_API_KEY) return { enabled: false };
  return {
    enabled: true,
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.CHAT_MODEL,
    allowWrites: env.CHAT_ALLOW_WRITES,
    allowedEmails: env.CHAT_ALLOWED_EMAILS,
    limits: { messagesPerHour: env.CHAT_MESSAGES_PER_HOUR, tokensPerDay: env.CHAT_TOKENS_PER_DAY },
    maxOutputTokens: env.CHAT_MAX_OUTPUT_TOKENS,
  };
}

export type ChatAccess = "off" | "not_allowed" | "allowed";

// The key belongs to whoever runs the app and every message costs money, so with public sign-up
// the chat is closed to everyone who is not listed. An empty list allows no one.
export function chatAccess(config: ChatConfig, email: string): ChatAccess {
  if (!config.enabled) return "off";
  return config.allowedEmails.includes(email.trim().toLowerCase()) ? "allowed" : "not_allowed";
}

export function accessMessage(access: Exclude<ChatAccess, "allowed">): string {
  return access === "off" ? CHAT_UNAVAILABLE_MESSAGE : CHAT_NOT_ALLOWED_MESSAGE;
}
