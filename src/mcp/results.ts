import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { DomainError } from "@/domain/result";
import type { Candidate } from "@/server/services/lookup";

// A short sentence for the conversation, then the data as JSON for the assistant to use.
export function success(summary: string, data?: unknown): CallToolResult {
  const text = data === undefined ? summary : `${summary}\n\n${JSON.stringify(data, null, 2)}`;
  return { content: [{ type: "text", text }] };
}

// Refusals are answers, not crashes: the assistant reads the message (and the candidates, when a
// name was ambiguous) and asks the owner. Nothing was written.
export function failure(error: DomainError, candidates: Candidate[] = []): CallToolResult {
  const data = candidates.length > 0 ? { code: error.code, candidates } : { code: error.code };
  return { isError: true, content: [{ type: "text", text: `${error.message}\n\n${JSON.stringify(data, null, 2)}` }] };
}
