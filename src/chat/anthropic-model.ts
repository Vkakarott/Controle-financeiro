import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_CHAT_MODEL } from "@/server/env";
import type { ChatModel, ModelRequest } from "./conversation";

// With every call of a message running into this, the message still ends before its reservation
// expires (HOLD_TTL_MS in usage.ts); a test checks that.
export const TIMEOUT_MS = 90_000;

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;

// Sent only with the default model, whose behaviour is known; another model chosen in CHAT_MODEL
// may not accept these parameters.
// - fallbacks: if the model declines a request for safety reasons, the API retries it on its
//   recommended fallback inside the same call.
// - effort "low": the answer ceiling is small and includes the model's reasoning, so reasoning is
//   kept short.
const DEFAULT_MODEL_EXTRAS: Pick<Params, "betas" | "fallbacks" | "output_config"> = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
  output_config: { effort: "low" },
};

export interface ModelSettings {
  apiKey: string;
  model: string;
  maxOutputTokens: number;
}

export function buildParams(settings: Pick<ModelSettings, "model" | "maxOutputTokens">, request: ModelRequest): Params {
  const params: Params = { model: settings.model, max_tokens: settings.maxOutputTokens, system: request.system, tools: request.tools, messages: request.messages };
  return settings.model === DEFAULT_CHAT_MODEL ? { ...params, ...DEFAULT_MODEL_EXTRAS } : params;
}

// A failed call is not retried: a retry is another paid request, and the user can send again.
export const CLIENT_OPTIONS = { timeout: TIMEOUT_MS, maxRetries: 0 } as const;

/** The real model: Claude through the Messages API. */
export function anthropicModel(settings: ModelSettings): ChatModel {
  const client = new Anthropic({ apiKey: settings.apiKey, ...CLIENT_OPTIONS });
  return { respond: (request) => client.beta.messages.create(buildParams(settings, request)) };
}
