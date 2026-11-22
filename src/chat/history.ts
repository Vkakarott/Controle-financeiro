import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { fail, ok, type Result } from "@/domain/result";

// The browser keeps the conversation and sends it back with every message; nothing is stored on
// the server. So nothing in it is trusted: its size is checked before it is parsed, its shape after,
// and every assistant turn must carry the signature this server gave it for this user, at this
// position, after exactly these earlier turns.
export const MAX_PAYLOAD_LENGTH = 64_000;
export const MAX_TURNS = 60;
export const MAX_USER_TURN_LENGTH = 4000;
export const MAX_ASSISTANT_TURN_LENGTH = 12_000;
export const MAX_TOTAL_LENGTH = 30_000;

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

/** What the browser holds: its own messages, and the assistant's with their signatures. */
export type ClientTurn = { role: "user"; text: string } | { role: "assistant"; text: string; signature: string };

const turnSchema = z.discriminatedUnion("role", [
  // Kept exactly as sent (no trimming): the signatures of later replies cover this text.
  z.object({ role: z.literal("user"), text: z.string().max(MAX_USER_TURN_LENGTH).refine((text) => text.trim() !== "") }),
  z.object({ role: z.literal("assistant"), text: z.string().min(1).max(MAX_ASSISTANT_TURN_LENGTH), signature: z.string().min(1).max(200) }),
]);

const TOO_LONG = fail<never>("chat_too_long", "Esta conversa ficou longa demais. Comece uma nova conversa.");
const INVALID_MESSAGE = fail<never>("invalid_chat_history", `Mensagem vazia ou longa demais (até ${MAX_USER_TURN_LENGTH} caracteres).`);
const INVALID_CONVERSATION = fail<never>("invalid_chat_history", "Não foi possível validar a conversa. Comece uma nova conversa.");

const CONTEXT = "chat-turn-v1";

// The signature covers who the user is, where the turn sits, everything said before it and the turn
// itself: a reply cannot be moved to another user, another position or another conversation.
function signatureOf(secret: string, userId: string, earlier: ChatTurn[], text: string): Buffer {
  const before = createHash("sha256").update(JSON.stringify(earlier.map((turn) => [turn.role, turn.text]))).digest("hex");
  return createHmac("sha256", secret).update(JSON.stringify([CONTEXT, userId, earlier.length, before, text])).digest();
}

/** The signature for the assistant's reply to `history`. */
export function signReply(secret: string, userId: string, history: ChatTurn[], reply: string): string {
  return signatureOf(secret, userId, history, reply).toString("base64url");
}

function genuine(secret: string, userId: string, earlier: ChatTurn[], text: string, signature: string): boolean {
  const expected = signatureOf(secret, userId, earlier, text);
  const given = Buffer.from(signature, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function decode(payload: unknown): unknown {
  if (typeof payload !== "string" || payload.length > MAX_PAYLOAD_LENGTH) return undefined;
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}

// User and assistant strictly alternate, starting and ending with the user.
const wellOrdered = (turns: ClientTurn[]): boolean => turns.length % 2 === 1 && turns.every((turn, index) => turn.role === (index % 2 === 0 ? "user" : "assistant"));

function authentic(secret: string, userId: string, turns: ClientTurn[]): boolean {
  const plain: ChatTurn[] = turns.map(({ role, text }) => ({ role, text }));
  return turns.every((turn, index) => turn.role === "user" || genuine(secret, userId, plain.slice(0, index), turn.text, turn.signature));
}

/**
 * The conversation sent by the browser (a JSON string), or why it is refused. A size above the
 * limit is refused before parsing.
 */
export function parseHistory(secret: string, userId: string, payload: unknown): Result<ChatTurn[]> {
  if (typeof payload === "string" && payload.length > MAX_PAYLOAD_LENGTH) return TOO_LONG;
  const parsed = z.array(turnSchema).min(1).safeParse(decode(payload));
  if (!parsed.success) return INVALID_MESSAGE;

  const turns = parsed.data;
  const total = turns.reduce((sum, turn) => sum + turn.text.length, 0);
  if (turns.length > MAX_TURNS || total > MAX_TOTAL_LENGTH) return TOO_LONG;
  if (!wellOrdered(turns) || !authentic(secret, userId, turns)) return INVALID_CONVERSATION;
  return ok(turns.map(({ role, text }) => ({ role, text })));
}
