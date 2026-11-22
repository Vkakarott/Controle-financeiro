import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { PrismaClient } from "@/generated/prisma/client";
import { connectInMemory } from "./in-memory";

// A real MCP client talking to the server in memory, for tests.
export function connectTestClient(db: PrismaClient, today: string): Promise<Client> {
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
