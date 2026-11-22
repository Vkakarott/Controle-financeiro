import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { UserDb, UserTx } from "@/server/db/user-db";
import { ok, type DomainError, type Result } from "@/domain/result";

// A transaction of one user's database client: everything it reads and writes is that user's.
export type Tx = UserTx;

// What a command hands back: the ledger entry to record and the value the caller receives.
// `result` is stored with the event so a repeated command can answer exactly as the first one did.
export interface CommandOutcome<T> {
  type: string;
  payload: Prisma.InputJsonValue;
  result: T;
}

// The work of a command, run inside the transaction and under the lock that runCommand provides.
// Services export these so a caller can resolve its inputs and run the work in that same transaction.
export type CommandBody<T> = (tx: Tx) => Promise<Result<CommandOutcome<T>>>;

export interface CommandReceipt<T> {
  value: T;
  replayed: boolean;
}

// Every command of a user takes that user's lock, so one user's commands run one at a time. That
// turns "check balance, then write" into a safe sequence. Users do not wait for each other (two
// users whose ids hash alike share a lock, which only costs them a wait).
export const COMMAND_LOCK_NAMESPACE = 727_001;

export async function lockUserCommands(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COMMAND_LOCK_NAMESPACE}::int, hashtext(${tx.$userId}))`;
}

class Rejected extends Error {
  constructor(readonly error: DomainError) {
    super(error.message);
  }
}

// What the caller asked for. The key alone is not enough: reusing a key for another command, or for
// the same command with other parameters, is a client bug and must not be answered as a replay.
export interface CommandRequest {
  key: string;
  command: string;
  params: unknown;
}

interface StoredRequest {
  command: string;
  paramsHash: string;
}

// JSON with sorted keys and without undefined fields, so equal parameters always hash the same.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function describeRequest(command: string, params: unknown): StoredRequest {
  return { command, paramsHash: createHash("sha256").update(canonical(params)).digest("hex") };
}

async function findReplay<T>(tx: Tx, request: StoredRequest & { key: string }): Promise<CommandReceipt<T> | null> {
  const event = await tx.ledgerEvent.findUnique({ where: { userId_idempotencyKey: { userId: tx.$userId, idempotencyKey: request.key } } });
  if (!event) return null;
  const stored = event.payload as unknown as { result: T; request?: StoredRequest };
  if (stored.request?.command !== request.command || stored.request.paramsHash !== request.paramsHash) {
    throw new Rejected({ code: "idempotency_key_reused", message: "Esta chave de operação já foi usada para outro pedido." });
  }
  return { value: stored.result, replayed: true };
}

async function execute<T>(
  tx: Tx,
  { key, command, params }: CommandRequest,
  fn: (tx: Tx) => Promise<Result<CommandOutcome<T>>>,
): Promise<CommandReceipt<T>> {
  await lockUserCommands(tx);

  const request = describeRequest(command, params);
  const replay = await findReplay<T>(tx, { key, ...request });
  if (replay) return replay;

  const outcome = await fn(tx);
  if (!outcome.ok) throw new Rejected(outcome.error);

  const { type, payload, result } = outcome.value;
  const stored = { data: payload, result: result as Prisma.InputJsonValue, request: { ...request } };
  await tx.ledgerEvent.create({ data: { idempotencyKey: key, type, payload: stored } });
  return { value: result, replayed: false };
}

// Runs a command and records its ledger event in the same transaction: either both happen or neither.
// A domain failure (Result with ok: false) rolls everything back and is returned, not thrown.
// Running the same request again changes nothing and returns the stored result; the same key with a
// different command or parameters is refused with "idempotency_key_reused".
export async function runCommand<T>(
  db: UserDb,
  request: CommandRequest,
  fn: (tx: Tx) => Promise<Result<CommandOutcome<T>>>,
): Promise<Result<CommandReceipt<T>>> {
  try {
    return ok(await db.$transaction((tx) => execute(tx, request, fn)));
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.error };
    throw error;
  }
}

export interface MaintenanceOutcome<T> {
  type: string;
  payload: Prisma.InputJsonValue;
  result: T;
  changed: boolean; // only changes are recorded in the ledger
}

// For work the system triggers by itself (e.g. creating the invoices that are missing). It takes the
// same lock as commands but has no idempotency key: it is safe to run any number of times because
// the work itself is idempotent. A ledger event is written only when something actually changed.
// A failure (Result with ok: false) rolls everything back, exactly like a command.
export async function runMaintenance<T>(
  db: UserDb,
  fn: (tx: Tx) => Promise<Result<MaintenanceOutcome<T>>>,
): Promise<Result<T>> {
  try {
    return ok(await db.$transaction((tx) => maintain(tx, fn)));
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.error };
    throw error;
  }
}

async function maintain<T>(tx: Tx, fn: (tx: Tx) => Promise<Result<MaintenanceOutcome<T>>>): Promise<T> {
  await lockUserCommands(tx);
  const outcome = await fn(tx);
  if (!outcome.ok) throw new Rejected(outcome.error);

  const { type, payload, result, changed } = outcome.value;
  if (changed) {
    await tx.ledgerEvent.create({
      data: { idempotencyKey: `maintenance:${randomUUID()}`, type, payload: { data: payload, result: result as Prisma.InputJsonValue } },
    });
  }
  return result;
}
