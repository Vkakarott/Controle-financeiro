import type Anthropic from "@anthropic-ai/sdk";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import type { McpDeps } from "@/mcp/deps";
import { connectInMemory } from "@/mcp/in-memory";
import type { Proposal } from "./proposals";

// The chat offers a fixed list of the MCP tools, by name. A tool added to the MCP server later
// stays out of the chat until it is listed here.
export const CHAT_READ_TOOLS = ["get_summary", "list_invoices", "get_invoice", "get_upcoming", "get_projection", "search_entries", "list_registry"];
// Only with CHAT_ALLOW_WRITES, and never run for the model: a call to one of these becomes a
// proposal that the user confirms on the screen. Everything here can be undone from the panel.
// Paying, receiving, deleting, balances, settings, recurring entries and installment plans stay
// out on purpose.
export const CHAT_WRITE_TOOLS = ["create_expense", "create_income", "update_expense", "update_income", "reserve_for_expense", "release_reservations", "create_category"];

export const TOOL_NOT_OFFERED_MESSAGE = "Esta ferramenta não está disponível no chat. Diga ao dono para usar o painel.";

export const PROPOSAL_NOTED_MESSAGE =
  "Proposta registrada e mostrada ao usuário. NADA foi gravado: a alteração só acontece se o usuário confirmar no botão da tela. Não diga que foi feito; diga que a proposta aguarda a confirmação dele.";

export interface ToolOutcome {
  text: string;
  isError: boolean;
  /** Set when the call was a change: it was not run, and this is what the user will be asked to confirm. */
  proposal?: Proposal;
}

export interface ChatToolbox {
  definitions: Anthropic.Beta.BetaTool[];
  /** Whether the tool changes data (as opposed to only reading it). */
  isWrite(name: string): boolean;
  /** For the model: runs a reading tool; a writing tool is validated and returned as a proposal. */
  call(name: string, input: unknown): Promise<ToolOutcome>;
  /** For a proposal the user confirmed: runs the writing tool once (`operationId` makes a repeat a no-op). */
  execute(name: string, args: Record<string, unknown>, operationId: string): Promise<ToolOutcome>;
  close(): Promise<void>;
}

function outcomeOf(result: CallToolResult): ToolOutcome {
  const text = result.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
  return { text, isError: result.isError === true };
}

const isArguments = (input: unknown): input is Record<string, unknown> => typeof input === "object" && input !== null && !Array.isArray(input);

interface ToolInfo {
  title: string;
  validate: (input: unknown) => { valid: boolean; errorMessage?: string };
}

// The operation id belongs to the server (it comes from the signed proposal), never to the model.
function withoutOperationId(args: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...args };
  delete rest.operationId;
  return rest;
}

function propose(name: string, info: ToolInfo, input: Record<string, unknown>): ToolOutcome {
  const args = withoutOperationId(input);
  const checked = info.validate(args);
  if (!checked.valid) return { text: `Argumentos inválidos para ${name}: ${checked.errorMessage ?? "confira os campos"}. Nada foi proposto.`, isError: true };
  return { text: PROPOSAL_NOTED_MESSAGE, isError: false, proposal: { tool: name, title: info.title, args } };
}

/** The tools the chat may use, backed by the same MCP server the external clients talk to. */
export async function openChatToolbox(deps: McpDeps, allowWrites: boolean): Promise<ChatToolbox> {
  const client = await connectInMemory(deps, "chat");
  const offered = new Set(allowWrites ? [...CHAT_READ_TOOLS, ...CHAT_WRITE_TOOLS] : CHAT_READ_TOOLS);
  const isWrite = (name: string): boolean => CHAT_WRITE_TOOLS.includes(name);
  const tools = (await client.listTools()).tools.filter((tool) => offered.has(tool.name));
  const validator = new AjvJsonSchemaValidator();
  const info = new Map<string, ToolInfo>(tools.map((tool) => [tool.name, { title: tool.title ?? tool.name, validate: validator.getValidator(tool.inputSchema) }]));
  const run = async (name: string, args: Record<string, unknown>): Promise<ToolOutcome> => outcomeOf((await client.callTool({ name, arguments: args })) as CallToolResult);

  return {
    definitions: tools.map((tool) => ({ name: tool.name, description: tool.description ?? tool.title ?? tool.name, input_schema: tool.inputSchema })),
    isWrite,
    async call(name, input) {
      // The model only sees `definitions`, but its output is not trusted to stay inside them.
      const tool = info.get(name);
      if (!tool || !isArguments(input)) return { text: TOOL_NOT_OFFERED_MESSAGE, isError: true };
      return isWrite(name) ? propose(name, tool, input) : run(name, input);
    },
    async execute(name, args, operationId) {
      const tool = info.get(name);
      if (!tool || !isWrite(name) || !tool.validate(withoutOperationId(args)).valid) return { text: TOOL_NOT_OFFERED_MESSAGE, isError: true };
      return run(name, { ...withoutOperationId(args), operationId });
    },
    close: () => client.close(),
  };
}
