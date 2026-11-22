import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { UserDb } from "@/server/db/user-db";
import { connectInMemory } from "./in-memory";

// A real MCP client talking to the server in memory, for tests, acting as the user of `db`.
export function connectTestClient(db: UserDb, today: string): Promise<Client> {
  return connectInMemory({ db, today: () => today }, "test");
}

export interface ToolAnswer {
  isError: boolean;
  text: string;
  data: unknown; // the JSON block after the summary line, when there is one
}

export async function callTool(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolAnswer> {
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const first = result.content[0];
  const text = first?.type === "text" ? first.text : "";
  const json = text.indexOf("\n\n");
  return { isError: result.isError === true, text, data: json >= 0 ? JSON.parse(text.slice(json + 2)) : undefined };
}
