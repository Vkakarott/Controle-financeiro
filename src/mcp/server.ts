import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpDeps } from "./deps";
import { registerEntryTools } from "./entry-tools";
import { guardTools } from "./guard";
import { registerMoneyTools } from "./money-tools";
import { registerReadTools } from "./read-tools";
import { registerRegistryTools } from "./registry-tools";

const INSTRUCTIONS = [
  "Painel financeiro pessoal, em reais; os dados são só os do dono deste acesso. Responda em português.",
  "Valores de entrada são texto em reais (\"120,50\" ou \"120.50\"); datas são YYYY-MM-DD; \"hoje\" é o dia em São Paulo.",
  "Despesas e entradas pertencem a faturas (períodos mensais). Use get_summary para começar.",
  "Pode citar lançamentos pelo nome: se houver mais de um, a ferramenta devolve candidatos e não grava nada; pergunte ao dono qual é.",
  "Pagamentos e recebimentos não têm estorno: confirme valor e data com o dono antes de registrar.",
].join("\n");

// A new server per request: the endpoint is stateless, and every tool reads fresh data.
export function createMcpServer(deps: McpDeps): McpServer {
  const server = guardTools(new McpServer({ name: "controle-financeiro", version: "1.0.0" }, { instructions: INSTRUCTIONS }));
  registerReadTools(server, deps);
  registerEntryTools(server, deps);
  registerMoneyTools(server, deps);
  registerRegistryTools(server, deps);
  return server;
}
