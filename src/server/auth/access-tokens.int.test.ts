import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { TEST_USER_ID, createTestPrisma, createTestUser, resetWithUser } from "@/server/testing/db";
import { bearerToken, createAccessToken, hashToken, listAccessTokens, revokeAccessToken, verifyAccessToken } from "./access-tokens";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetWithUser(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function create(name = "Claude Code") {
  const created = await createAccessToken(prisma, TEST_USER_ID, name);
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
    expect(await verifyAccessToken(prisma, token)).toEqual({ ok: true, value: { tokenId: id, userId: TEST_USER_ID } });
    expect((await prisma.accessToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).not.toBeNull();
  });

  it("rejects missing, malformed, unknown and revoked tokens", async () => {
    const { id, token } = await create();
    const invalid = { ok: false, error: { code: "invalid_token" } };
    expect(await verifyAccessToken(prisma, null)).toMatchObject(invalid);
    expect(await verifyAccessToken(prisma, "abc")).toMatchObject(invalid);
    expect(await verifyAccessToken(prisma, `${token}x`)).toMatchObject(invalid);

    expect(await revokeAccessToken(prisma, TEST_USER_ID, id)).toEqual({ ok: true, value: true });
    expect(await verifyAccessToken(prisma, token)).toMatchObject(invalid);
    expect(await revokeAccessToken(prisma, TEST_USER_ID, "nope")).toMatchObject({ ok: false, error: { code: "token_not_found" } });
  });

  it("requires a name and lists tokens without secrets", async () => {
    expect(await createAccessToken(prisma, TEST_USER_ID, "  ")).toMatchObject({ ok: false, error: { code: "name_required" } });
    await create("Celular");
    const [item] = await listAccessTokens(prisma, TEST_USER_ID);
    expect(item).toMatchObject({ name: "Celular", revokedAt: null });
    expect(Object.keys(item)).not.toContain("tokenHash");
  });
});

describe("access tokens of two users", () => {
  const OTHER = "other-user";

  beforeEach(async () => {
    await createTestUser(prisma, OTHER);
  });

  it("says whose token it is", async () => {
    const mine = await create("meu");
    const theirs = await createAccessToken(prisma, OTHER, "dela");
    if (!theirs.ok) throw new Error(theirs.error.code);

    expect(await verifyAccessToken(prisma, mine.token)).toMatchObject({ ok: true, value: { userId: TEST_USER_ID } });
    expect(await verifyAccessToken(prisma, theirs.value.token)).toMatchObject({ ok: true, value: { userId: OTHER } });
  });

  it("lists only the user's own tokens", async () => {
    await create("meu");
    await createAccessToken(prisma, OTHER, "dela");

    expect((await listAccessTokens(prisma, TEST_USER_ID)).map((t) => t.name)).toEqual(["meu"]);
    expect((await listAccessTokens(prisma, OTHER)).map((t) => t.name)).toEqual(["dela"]);
  });

  it("does not let one user revoke another user's token", async () => {
    const mine = await create("meu");

    expect(await revokeAccessToken(prisma, OTHER, mine.id)).toMatchObject({ ok: false, error: { code: "token_not_found" } });
    expect(await verifyAccessToken(prisma, mine.token)).toMatchObject({ ok: true });
  });

  it("refuses a token for a user that does not exist", async () => {
    await expect(createAccessToken(prisma, "nobody", "x")).rejects.toThrow();
    expect(await prisma.accessToken.count()).toBe(0);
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
