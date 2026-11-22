import type Anthropic from "@anthropic-ai/sdk";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpDeps } from "@/mcp/deps";
import { connectInMemory } from "@/mcp/in-memory";

// The chat offers a fixed list of the MCP tools, by name. A tool added to the MCP server later
// stays out of the chat until it is listed here.
export const CHAT_READ_TOOLS = ["get_summary", "list_invoices", "get_invoice", "get_upcoming", "get_projection", "search_entries", "list_registry"];
// Only with CHAT_ALLOW_WRITES. Everything here can be undone from the panel. Paying, receiving,
// deleting, balances, settings, recurring entries and installment plans stay out on purpose.
export const CHAT_WRITE_TOOLS = ["create_expense", "create_income", "update_expense", "update_income", "reserve_for_expense", "release_reservations", "create_category"];

export const TOOL_NOT_OFFERED_MESSAGE = "Esta ferramenta não está disponível no chat. Diga ao dono para usar o painel.";

export interface ToolOutcome {
  text: string;
  isError: boolean;
}

export interface ChatToolbox {
  definitions: Anthropic.Beta.BetaTool[];
  /** Whether the tool changes data (as opposed to only reading it). */
  isWrite(name: string): boolean;
  call(name: string, input: unknown): Promise<ToolOutcome>;
  close(): Promise<void>;
}

function outcomeOf(result: CallToolResult): ToolOutcome {
  const text = result.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
  return { text, isError: result.isError === true };
}

const isArguments = (input: unknown): input is Record<string, unknown> => typeof input === "object" && input !== null && !Array.isArray(input);

/** The tools the chat may use, backed by the same MCP server the external clients talk to. */
export async function openChatToolbox(deps: McpDeps, allowWrites: boolean): Promise<ChatToolbox> {
  const client = await connectInMemory(deps, "chat");
  const offered = new Set(allowWrites ? [...CHAT_READ_TOOLS, ...CHAT_WRITE_TOOLS] : CHAT_READ_TOOLS);
  const { tools } = await client.listTools();
  const definitions = tools
    .filter((tool) => offered.has(tool.name))
    .map((tool) => ({ name: tool.name, description: tool.description ?? tool.title ?? tool.name, input_schema: tool.inputSchema }));

  return {
    definitions,
    isWrite: (name) => CHAT_WRITE_TOOLS.includes(name),
    async call(name, input) {
      // The model only sees `definitions`, but its output is not trusted to stay inside them.
      if (!offered.has(name) || !isArguments(input)) return { text: TOOL_NOT_OFFERED_MESSAGE, isError: true };
      return outcomeOf((await client.callTool({ name, arguments: input })) as CallToolResult);
    },
    close: () => client.close(),
  };
}
