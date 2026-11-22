import { z } from "zod";
import { fail, ok, type Result } from "@/domain/result";

export const MAX_TURNS = 60;
export const MAX_TURN_LENGTH = 4000;

const turnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().trim().min(1).max(MAX_TURN_LENGTH),
});

export type ChatTurn = z.infer<typeof turnSchema>;

/**
 * The conversation so far, as the browser sends it on every message (nothing is stored on the
 * server). It must start and end with the owner speaking.
 */
export function parseHistory(input: unknown): Result<ChatTurn[]> {
  const parsed = z.array(turnSchema).min(1).safeParse(input);
  if (!parsed.success) return fail("invalid_chat_history", `Mensagem vazia ou longa demais (até ${MAX_TURN_LENGTH} caracteres).`);

  const turns = parsed.data;
  if (turns.length > MAX_TURNS) return fail("chat_too_long", "Esta conversa ficou longa demais. Comece uma nova conversa.");
  if (turns[0].role !== "user" || turns[turns.length - 1].role !== "user") {
    return fail("invalid_chat_history", "A conversa precisa começar e terminar com uma mensagem sua.");
  }
  return ok(turns);
}
