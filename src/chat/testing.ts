import type Anthropic from "@anthropic-ai/sdk";
import type { ChatModel, ModelRequest } from "./conversation";

type Reply = Anthropic.Beta.BetaMessage;
type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };

/** A model reply for tests; only the fields the chat reads are meaningful. */
export function reply(stopReason: Reply["stop_reason"], ...content: Block[]): Reply {
  return { stop_reason: stopReason, content } as unknown as Reply;
}

/** The same reply, billed for this many tokens. */
export function costing(tokens: number, message: Reply): Reply {
  return { ...message, usage: { input_tokens: tokens, output_tokens: 0 } } as unknown as Reply;
}

export const text = (value: string): Block => ({ type: "text", text: value });
export const toolUse = (id: string, name: string, input: unknown = {}): Block => ({ type: "tool_use", id, name, input });

export interface ScriptedModel extends ChatModel {
  /** A copy of each request, taken when it was made. */
  requests: ModelRequest[];
}

/** Answers with the given replies in order, repeating the last one. */
export function scriptedModel(...replies: Reply[]): ScriptedModel {
  const requests: ModelRequest[] = [];
  return {
    requests,
    async respond(request) {
      requests.push(structuredClone(request));
      return replies[Math.min(requests.length, replies.length) - 1];
    },
  };
}
