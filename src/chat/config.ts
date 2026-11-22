import type { Env } from "@/server/env";

export type ChatConfig =
  | { enabled: false }
  | { enabled: true; apiKey: string; model: string; allowWrites: boolean };

// Shown on the chat page and returned by the action when the key is missing.
export const CHAT_UNAVAILABLE_MESSAGE =
  "O chat está desligado: a variável ANTHROPIC_API_KEY não foi definida no ambiente. Veja o .env.example.";

type ChatEnv = Pick<Env, "ANTHROPIC_API_KEY" | "CHAT_MODEL" | "CHAT_ALLOW_WRITES">;

export function chatConfig(env: ChatEnv): ChatConfig {
  if (!env.ANTHROPIC_API_KEY) return { enabled: false };
  return { enabled: true, apiKey: env.ANTHROPIC_API_KEY, model: env.CHAT_MODEL, allowWrites: env.CHAT_ALLOW_WRITES };
}
