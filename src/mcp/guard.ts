import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { logger } from "@/server/logger";
import { failure } from "./results";

type Handler = (...args: never[]) => CallToolResult | Promise<CallToolResult>;

// Unexpected errors are logged with full detail on the server and answered with a generic message:
// the SDK would otherwise send error.message to the client (Prisma messages carry file paths and code).
// The message promises nothing about state: a read may have finished the invoice upkeep before
// failing, and a write may have committed before its answer failed.
export const INTERNAL_ERROR_MESSAGE =
  "Não foi possível concluir agora. Antes de repetir uma alteração, confira se ela já foi registrada (repetir com o mesmo operationId é seguro).";

export function guardHandler<H extends Handler>(tool: string, handler: H): H {
  return (async (...args: Parameters<H>) => {
    try {
      return await handler(...args);
    } catch (error) {
      logger.error({ err: error, tool }, "mcp tool failed");
      return failure({ code: "internal_error", message: INTERNAL_ERROR_MESSAGE });
    }
  }) as H;
}

// Every tool registered on this server goes through guardHandler, including future ones.
export function guardTools(server: McpServer): McpServer {
  const register = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: never, handler: Handler) => register(name, config, guardHandler(name, handler) as never)) as typeof server.registerTool;
  return server;
}
