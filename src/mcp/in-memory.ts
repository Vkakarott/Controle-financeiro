import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpDeps } from "./deps";
import { createMcpServer } from "./server";

// A real MCP client talking to a fresh server inside this process: the integrated chat and the
// tests use the tools exactly as an outside client would, with the same validation and guard.
export async function connectInMemory(deps: McpDeps, clientName: string): Promise<Client> {
  const server = createMcpServer(deps);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: clientName, version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}
