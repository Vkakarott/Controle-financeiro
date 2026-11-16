import { randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { isIsoDate, type IsoDate } from "@/domain/date";
import { parseBRL, type Cents } from "@/domain/money";
import { fail, ok, type Result } from "@/domain/result";
import type { PrismaClient } from "@/generated/prisma/client";
import { completedResult, describeRequest, type CommandReceipt } from "@/server/commands/run-command";
import { resolveCategory, type Resolution } from "@/server/services/lookup";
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

// The key covers the tool and its exact arguments: retrying the same call (same operationId and
// arguments) is answered from the ledger before anything is resolved again, since a retried
// "pay Wi-Fi" would no longer find Wi-Fi among the pending bills. Reusing an operationId with
// other arguments is a new operation. Without operationId nothing is deduplicated.
export async function runOperation(
  db: PrismaClient,
  tool: string,
  args: McpOperation & Record<string, unknown>,
  run: (key: string) => Promise<CallToolResult>,
): Promise<CallToolResult> {
  if (!args.operationId) return run(`mcp:${tool}:${randomUUID()}`);
  const key = `mcp:${tool}:${args.operationId}:${describeRequest(tool, args).paramsHash.slice(0, 32)}`;
  const done = await completedResult(db, key);
  return done ? success("Operação repetida: já tinha sido feita; nada mudou agora.", done.result) : run(key);
}

export function parseAmount(text: string, what: string): Result<Cents> {
  const cents = parseBRL(text);
  if (cents.ok || cents.error.code === "amount_too_large") return cents;
  return fail("invalid_amount", `Valor inválido em ${what}: "${text}".`);
}

export function parseOptionalAmount(text: string | undefined, what: string): Result<Cents | undefined> {
  return text === undefined ? ok(undefined) : parseAmount(text, what);
}

export function checkDate(date: string, what: string): Result<IsoDate> {
  return isIsoDate(date) ? ok(date) : fail("invalid_date", `Data inválida em ${what}: "${date}". Use YYYY-MM-DD.`);
}

// "Mercado" or a category id -> its id. undefined stays undefined (not given), null clears.
export async function categoryIdOf(db: PrismaClient, value: string | null | undefined): Promise<Resolution<string | null | undefined>> {
  if (value === undefined || value === null) return { ok: true, value };
  const byId = await resolveCategory(db, { id: value });
  if (byId.ok) return { ok: true, value: byId.value.id };
  const byName = await resolveCategory(db, { name: value });
  return byName.ok ? { ok: true, value: byName.value.id } : byName;
}

export function refusal(result: { ok: false; error: { code: string; message: string }; candidates?: { id: string; label: string }[] }): CallToolResult {
  return failure(result.error, result.candidates ?? []);
}

// Turns a command receipt into the answer: a repeated operationId says nothing changed.
export function answer<T>(receipt: Result<CommandReceipt<T>>, summary: (value: T) => string): CallToolResult {
  if (!receipt.ok) return refusal(receipt);
  const { value, replayed } = receipt.value;
  const text = replayed ? `${summary(value)} (Operação repetida: já tinha sido feita; nada mudou agora.)` : summary(value);
  return success(text, value);
}
