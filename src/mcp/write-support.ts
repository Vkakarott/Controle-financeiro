import { randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { parseBRL, type Cents } from "@/domain/money";
import { fail, ok, type DomainError, type Result } from "@/domain/result";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandOutcome, type Tx } from "@/server/commands/run-command";
import { candidatesOf, resolveCategory } from "@/server/services/lookup";
import { failure, success } from "./results";

export const operationIdArg = z
  .string()
  .min(8)
  .max(100)
  .optional()
  .describe("Identificador único desta operação (ex.: um UUID). Ao reenviar a MESMA chamada, repita o mesmo valor: ela não será aplicada duas vezes.");

export const amountArg = (what: string) => z.string().min(1).describe(`${what}, em reais, como texto: "120,50", "120.50" ou "1.234,56".`);
export const dateArg = (what: string) => z.string().describe(`${what} (YYYY-MM-DD).`);
export const refArg = (what: string) =>
  z.object({ id: z.string().optional(), name: z.string().optional() }).describe(`A ${what}: pelo id ou pelo nome. Nome ambíguo devolve candidatos e não grava nada.`);
export const categoryArg = z.string().nullable().optional().describe("Categoria pelo nome ou id; null remove a categoria.");
export const priorityArg = z.enum(["high", "normal", "low", "none"]).optional().describe("Prioridade: high, normal, low ou none.");

export interface McpOperation {
  operationId?: string;
}

export function parseAmount(text: string, what: string): Result<Cents> {
  const cents = parseBRL(text);
  if (cents.ok || cents.error.code === "amount_too_large") return cents;
  return fail("invalid_amount", `Valor inválido em ${what}: "${text}".`);
}

export function parseOptionalAmount(text: string | undefined, what: string): Result<Cents | undefined> {
  return text === undefined ? ok(undefined) : parseAmount(text, what);
}

// "Mercado" or a category id -> its id. undefined stays undefined (not given), null clears.
export async function categoryIdOf(tx: Tx, value: string | null | undefined): Promise<Result<string | null | undefined>> {
  if (value === undefined || value === null) return ok(value);
  const byId = await resolveCategory(tx, { id: value });
  if (byId.ok) return ok(byId.value.id);
  const byName = await resolveCategory(tx, { name: value });
  return byName.ok ? ok(byName.value.id) : byName;
}

export function refusal(error: DomainError): CallToolResult {
  return failure(error, candidatesOf(error));
}

// Adds what the answer needs (e.g. the resolved name) to a command's stored result, so a replay
// can answer with the same sentence as the first run.
export function withResult<T, X extends object>(outcome: Result<CommandOutcome<T>>, extra: X): Result<CommandOutcome<T & X>> {
  return outcome.ok ? ok({ ...outcome.value, result: { ...outcome.value.result, ...extra } }) : outcome;
}

// The operationId alone is the key. runCommand stores the tool and the hash of its arguments with
// the event, so the same operationId with other arguments (or for another tool) is refused as
// "idempotency_key_reused" and writes nothing; only an identical retry is a replay.
function keyFor(tool: string, args: McpOperation): string {
  return args.operationId ? `mcp:${args.operationId}` : `mcp:${tool}:${randomUUID()}`;
}

// One transaction under the command lock: replay check, name resolution, the work and the ledger
// event all happen together, so nothing can change between finding "Wi-Fi" and paying it. A retry
// of the same call is answered from the ledger before any name is resolved again.
export async function toolCommand<T>(
  db: PrismaClient,
  tool: string,
  args: McpOperation & Record<string, unknown>,
  body: CommandBody<T>,
  summary: (result: T) => string,
): Promise<CallToolResult> {
  const receipt = await runCommand(db, { key: keyFor(tool, args), command: tool, params: args }, body);
  if (!receipt.ok) return refusal(receipt.error);
  const { value, replayed } = receipt.value;
  const text = replayed ? `${summary(value)} (Operação repetida: já tinha sido feita; nada mudou agora.)` : summary(value);
  return success(text, value);
}
