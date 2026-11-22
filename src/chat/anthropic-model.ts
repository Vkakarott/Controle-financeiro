import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_CHAT_MODEL } from "@/server/env";
import type { ChatModel, ModelRequest } from "./conversation";

const MAX_TOKENS = 16000;
const TIMEOUT_MS = 120_000;

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;

// If the default model declines a request for safety reasons, the API retries it on its
// recommended fallback inside the same call. Only sent for the default model: another model chosen
// in CHAT_MODEL may not accept the parameter.
const FALLBACK: Pick<Params, "betas" | "fallbacks"> = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

export function buildParams(model: string, request: ModelRequest): Params {
  const params: Params = { model, max_tokens: MAX_TOKENS, system: request.system, tools: request.tools, messages: request.messages };
  return model === DEFAULT_CHAT_MODEL ? { ...params, ...FALLBACK } : params;
}

/** The real model: Claude through the Messages API. */
export function anthropicModel(config: { apiKey: string; model: string }): ChatModel {
  const client = new Anthropic({ apiKey: config.apiKey, timeout: TIMEOUT_MS, maxRetries: 1 });
  return { respond: (request) => client.beta.messages.create(buildParams(config.model, request)) };
}
