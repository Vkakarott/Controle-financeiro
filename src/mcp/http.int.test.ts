import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAccessToken, revokeAccessToken } from "@/server/auth/access-tokens";
import { TEST_USER_ID, createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { handleMcpRequest } from "./http";

const root = createTestPrisma();
const prisma = testUserDb(root);
const deps = { prisma: root, today: () => "2026-11-15" };

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

function rpc(method: string, token?: string, params: Record<string, unknown> = {}): Request {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

const initialize = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } };

async function token(): Promise<{ id: string; token: string }> {
  const created = await createAccessToken(root, TEST_USER_ID, "teste");
  if (!created.ok) throw new Error(created.error.code);
  return created.value;
}

describe("handleMcpRequest", () => {
  it("answers 401 with a Bearer challenge without a valid token, and reveals nothing", async () => {
    for (const request of [rpc("initialize", undefined, initialize), rpc("initialize", "cfp_wrong", initialize)]) {
      const response = await handleMcpRequest(request, deps);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Bearer");
    }
    expect(await prisma.invoice.count()).toBe(0);
  });

  it("serves MCP with a valid token and stops when the token is revoked", async () => {
    const { id, token: secret } = await token();
    const init = await handleMcpRequest(rpc("initialize", secret, initialize), deps);
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({ result: { serverInfo: { name: "controle-financeiro" } } });

    const list = await handleMcpRequest(rpc("tools/list", secret), deps);
    const body = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((t) => t.name)).toContain("get_summary");

    await revokeAccessToken(root, TEST_USER_ID, id);
    expect((await handleMcpRequest(rpc("tools/list", secret), deps)).status).toBe(401);
  });
});
