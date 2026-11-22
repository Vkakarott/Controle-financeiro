import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { fail, ok, type Result } from "@/domain/result";

// A change the model asked for and nobody has approved yet. Nothing was written.
export interface Proposal {
  tool: string;
  /** The tool's title, for the confirmation card ("Criar despesa"). */
  title: string;
  args: Record<string, unknown>;
}

export interface ProposalClaims {
  /** Also the idempotency key of the write: confirming twice writes once. */
  id: string;
  userId: string;
  tool: string;
  args: Record<string, unknown>;
  expiresAt: number;
}

/** What the browser holds: the proposal as shown, and the token that lets its user confirm it. */
export interface SignedProposal extends Proposal {
  token: string;
  expiresAt: number;
}

export const PROPOSAL_TTL_MS = 5 * 60 * 1000;
const CONTEXT = "chat-proposal-v1";

const encode = (value: string): string => Buffer.from(value, "utf8").toString("base64url");
const mac = (secret: string, payload: string): Buffer => createHmac("sha256", secret).update(`${CONTEXT}.${payload}`).digest();

/** Signs the exact tool and arguments for one user, valid for a few minutes. */
export function signProposal(secret: string, userId: string, proposal: Proposal, now: Date): SignedProposal {
  const expiresAt = now.getTime() + PROPOSAL_TTL_MS;
  const claims: ProposalClaims = { id: randomUUID(), userId, tool: proposal.tool, args: proposal.args, expiresAt };
  const payload = encode(JSON.stringify(claims));
  return { ...proposal, token: `${payload}.${mac(secret, payload).toString("base64url")}`, expiresAt };
}

const INVALID = "Esta proposta expirou ou não é válida. Peça de novo no chat.";

function readClaims(payload: string): ProposalClaims | null {
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as ProposalClaims;
    const wellFormed = typeof claims.id === "string" && typeof claims.userId === "string" && typeof claims.tool === "string" && typeof claims.expiresAt === "number";
    return wellFormed && typeof claims.args === "object" && claims.args !== null && !Array.isArray(claims.args) ? claims : null;
  } catch {
    return null;
  }
}

/**
 * The claims of a token, only if this server signed it, it has not expired and it was issued to
 * this user. Whatever fails, the answer is the same.
 */
export function verifyProposal(secret: string, token: unknown, userId: string, now: Date): Result<ProposalClaims> {
  if (typeof token !== "string" || token.length > 20_000) return fail("invalid_proposal", INVALID);
  const [payload, signature, ...rest] = token.split(".");
  if (!payload || !signature || rest.length > 0) return fail("invalid_proposal", INVALID);

  const expected = mac(secret, payload);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return fail("invalid_proposal", INVALID);

  const claims = readClaims(payload);
  if (!claims || claims.userId !== userId || claims.expiresAt <= now.getTime()) return fail("invalid_proposal", INVALID);
  return ok(claims);
}
