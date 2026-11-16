import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpDeps } from "./deps";
import { registerReadTools } from "./read-tools";

const INSTRUCTIONS = [
  "Painel financeiro pessoal de um único dono, em reais. Responda em português.",
  "Valores de entrada são texto em reais (\"120,50\" ou \"120.50\"); datas são YYYY-MM-DD; \"hoje\" é o dia em São Paulo.",
  "Despesas e entradas pertencem a faturas (períodos mensais). Use get_summary para começar.",
  "Pode citar lançamentos pelo nome: se houver mais de um, a ferramenta devolve candidatos e não grava nada; pergunte ao dono qual é.",
  "Pagamentos e recebimentos não têm estorno: confirme valor e data com o dono antes de registrar.",
].join("\n");

// A new server per request: the endpoint is stateless, and every tool reads fresh data.
export function createMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer({ name: "controle-financeiro", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  registerReadTools(server, deps);
  return server;
}
