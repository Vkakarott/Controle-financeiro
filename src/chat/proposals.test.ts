import { describe, expect, it } from "vitest";
import { PROPOSAL_TTL_MS, signProposal, verifyProposal } from "./proposals";

const SECRET = "a-secret-with-enough-length";
const NOW = new Date("2026-11-22T12:00:00.000Z");
const PROPOSAL = { tool: "create_expense", title: "Criar despesa", args: { name: "Mercado", amount: "50,00", dueDate: "2026-11-25" } };
const later = (ms: number): Date => new Date(NOW.getTime() + ms);

describe("proposal tokens", () => {
  it("carry the exact tool and arguments for the user they were issued to", () => {
    const signed = signProposal(SECRET, "ana", PROPOSAL, NOW);
    const verified = verifyProposal(SECRET, signed.token, "ana", NOW);

    expect(signed).toMatchObject({ ...PROPOSAL, expiresAt: NOW.getTime() + PROPOSAL_TTL_MS });
    expect(verified).toMatchObject({ ok: true, value: { userId: "ana", tool: "create_expense", args: PROPOSAL.args } });
  });

  it("get a different id each time, so two proposals are two operations", () => {
    const [a, b] = [signProposal(SECRET, "ana", PROPOSAL, NOW), signProposal(SECRET, "ana", PROPOSAL, NOW)].map((s) => verifyProposal(SECRET, s.token, "ana", NOW));
    expect(a.ok && b.ok && a.value.id !== b.value.id).toBe(true);
  });

  it("are refused for another user", () => {
    const signed = signProposal(SECRET, "ana", PROPOSAL, NOW);
    expect(verifyProposal(SECRET, signed.token, "bia", NOW)).toMatchObject({ ok: false, error: { code: "invalid_proposal" } });
  });

  it("expire after a few minutes", () => {
    const signed = signProposal(SECRET, "ana", PROPOSAL, NOW);
    expect(verifyProposal(SECRET, signed.token, "ana", later(PROPOSAL_TTL_MS - 1)).ok).toBe(true);
    expect(verifyProposal(SECRET, signed.token, "ana", later(PROPOSAL_TTL_MS)).ok).toBe(false);
  });

  it("are refused when the arguments, the tool or the user were changed after signing", () => {
    const { token } = signProposal(SECRET, "ana", PROPOSAL, NOW);
    const [payload, signature] = token.split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const forge = (changes: object): string => `${Buffer.from(JSON.stringify({ ...claims, ...changes })).toString("base64url")}.${signature}`;

    expect(verifyProposal(SECRET, forge({ args: { ...PROPOSAL.args, amount: "5.000,00" } }), "ana", NOW).ok).toBe(false);
    expect(verifyProposal(SECRET, forge({ tool: "delete_expense" }), "ana", NOW).ok).toBe(false);
    expect(verifyProposal(SECRET, forge({ userId: "bia" }), "bia", NOW).ok).toBe(false);
    expect(verifyProposal(SECRET, forge({ expiresAt: NOW.getTime() + 10 * PROPOSAL_TTL_MS }), "ana", later(PROPOSAL_TTL_MS)).ok).toBe(false);
  });

  it("are refused when signed with another secret or malformed", () => {
    const { token } = signProposal("another-secret-long-enough", "ana", PROPOSAL, NOW);
    for (const bad of [token, "", "abc", "a.b.c", `${token}.x`, 42, null, undefined, { token }, "x".repeat(30_000)]) {
      expect(verifyProposal(SECRET, bad, "ana", NOW).ok).toBe(false);
    }
  });
});
