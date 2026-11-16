import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { bearerToken, createAccessToken, hashToken, listAccessTokens, revokeAccessToken, verifyAccessToken } from "./access-tokens";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function create(name = "Claude Code") {
  const created = await createAccessToken(prisma, name);
  if (!created.ok) throw new Error(created.error.code);
  return created.value;
}

describe("access tokens", () => {
  it("stores only the hash and a short prefix of the secret", async () => {
    const { id, token } = await create();
    const row = await prisma.accessToken.findUniqueOrThrow({ where: { id } });

    expect(token).toMatch(/^cfp_[A-Za-z0-9_-]{43}$/);
    expect(row.tokenHash).toBe(hashToken(token));
    expect(row.prefix).toBe(token.slice(0, 10));
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("verifies a valid token and records its use", async () => {
    const { id, token } = await create();
    expect(await verifyAccessToken(prisma, token)).toEqual({ ok: true, value: { tokenId: id } });
    expect((await prisma.accessToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).not.toBeNull();
  });

  it("rejects missing, malformed, unknown and revoked tokens", async () => {
    const { id, token } = await create();
    const invalid = { ok: false, error: { code: "invalid_token" } };
    expect(await verifyAccessToken(prisma, null)).toMatchObject(invalid);
    expect(await verifyAccessToken(prisma, "abc")).toMatchObject(invalid);
    expect(await verifyAccessToken(prisma, `${token}x`)).toMatchObject(invalid);

    expect(await revokeAccessToken(prisma, id)).toEqual({ ok: true, value: true });
    expect(await verifyAccessToken(prisma, token)).toMatchObject(invalid);
    expect(await revokeAccessToken(prisma, "nope")).toMatchObject({ ok: false, error: { code: "token_not_found" } });
  });

  it("requires a name and lists tokens without secrets", async () => {
    expect(await createAccessToken(prisma, "  ")).toMatchObject({ ok: false, error: { code: "name_required" } });
    await create("Celular");
    const [item] = await listAccessTokens(prisma);
    expect(item).toMatchObject({ name: "Celular", revokedAt: null });
    expect(Object.keys(item)).not.toContain("tokenHash");
  });
});

describe("bearerToken", () => {
  it("extracts the token from an Authorization header", () => {
    expect(bearerToken("Bearer cfp_abc")).toBe("cfp_abc");
    expect(bearerToken("bearer cfp_abc")).toBe("cfp_abc");
    expect(bearerToken("Basic xyz")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});
