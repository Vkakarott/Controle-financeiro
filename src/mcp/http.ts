import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerToken, verifyAccessToken } from "@/server/auth/access-tokens";
import { logger } from "@/server/logger";
import { forUser } from "@/server/db/user-db";
import type { McpHttpDeps } from "./deps";
import { createMcpServer } from "./server";

function unauthorized(): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32001, message: "Token ausente ou inválido." }, id: null },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="controle-financeiro"' } },
  );
}

// Streamable HTTP in stateless mode with plain JSON answers: each request is authenticated by the
// personal token, gets its own server and transport, and nothing is kept between requests. The
// server only ever receives a database client confined to the token's user.
export async function handleMcpRequest(request: Request, deps: McpHttpDeps): Promise<Response> {
  const token = await verifyAccessToken(deps.prisma, bearerToken(request.headers.get("authorization")));
  if (!token.ok) return unauthorized();

  const server = createMcpServer({ db: forUser(deps.prisma, token.value.userId), today: deps.today });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    logger.error({ err: error, tokenId: token.value.tokenId }, "mcp request failed");
    return Response.json({ jsonrpc: "2.0", error: { code: -32603, message: "Erro interno." }, id: null }, { status: 500 });
  }
}
