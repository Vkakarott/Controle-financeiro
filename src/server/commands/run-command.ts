import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { fail, ok, type Result } from "@/domain/result";

export type Tx = Prisma.TransactionClient;

// What a command hands back: the ledger entry to record and the value the caller receives.
// `result` is stored with the event so a repeated command can answer exactly as the first one did.
export interface CommandOutcome<T> {
  type: string;
  payload: Prisma.InputJsonValue;
  result: T;
}

export interface CommandReceipt<T> {
  value: T;
  replayed: boolean;
}

// Every command takes this lock, so commands run one at a time. The app has a single owner, which
// makes this cheap, and it turns "check balance, then write" into a safe sequence.
const COMMAND_LOCK_ID = 727_001;

class Rejected extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

async function findReplay<T>(tx: Tx, key: string): Promise<CommandReceipt<T> | null> {
  const event = await tx.ledgerEvent.findUnique({ where: { idempotencyKey: key } });
  if (!event) return null;
  const stored = event.payload as { result: T };
  return { value: stored.result, replayed: true };
}

async function execute<T>(
  tx: Tx,
  key: string,
  fn: (tx: Tx) => Promise<Result<CommandOutcome<T>>>,
): Promise<CommandReceipt<T>> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COMMAND_LOCK_ID})`;

  const replay = await findReplay<T>(tx, key);
  if (replay) return replay;

  const outcome = await fn(tx);
  if (!outcome.ok) throw new Rejected(outcome.error.code, outcome.error.message);

  const { type, payload, result } = outcome.value;
  await tx.ledgerEvent.create({
    data: { idempotencyKey: key, type, payload: { data: payload, result: result as Prisma.InputJsonValue } },
  });
  return { value: result, replayed: false };
}

// Runs a command and records its ledger event in the same transaction: either both happen or neither.
// A domain failure (Result with ok: false) rolls everything back and is returned, not thrown.
// Running the same key again changes nothing and returns the stored result.
export async function runCommand<T>(
  db: PrismaClient,
  key: string,
  fn: (tx: Tx) => Promise<Result<CommandOutcome<T>>>,
): Promise<Result<CommandReceipt<T>>> {
  try {
    return ok(await db.$transaction((tx) => execute(tx, key, fn)));
  } catch (error) {
    if (error instanceof Rejected) return fail(error.code, error.message);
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
  db: PrismaClient,
  fn: (tx: Tx) => Promise<Result<MaintenanceOutcome<T>>>,
): Promise<Result<T>> {
  try {
    return ok(await db.$transaction((tx) => maintain(tx, fn)));
  } catch (error) {
    if (error instanceof Rejected) return fail(error.code, error.message);
    throw error;
  }
}

async function maintain<T>(tx: Tx, fn: (tx: Tx) => Promise<Result<MaintenanceOutcome<T>>>): Promise<T> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COMMAND_LOCK_ID})`;
  const outcome = await fn(tx);
  if (!outcome.ok) throw new Rejected(outcome.error.code, outcome.error.message);

  const { type, payload, result, changed } = outcome.value;
  if (changed) {
    await tx.ledgerEvent.create({
      data: { idempotencyKey: `maintenance:${randomUUID()}`, type, payload: { data: payload, result: result as Prisma.InputJsonValue } },
    });
  }
  return result;
}
