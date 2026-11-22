import type { PrismaClient } from "@/generated/prisma/client";

// Every model that carries `userId`. A test compares this list with the schema, so a new model
// with a userId column cannot be left out.
export const USER_MODELS = [
  "Settings",
  "Category",
  "Invoice",
  "RecurringTemplate",
  "InstallmentPlan",
  "Expense",
  "Income",
  "Reservation",
  "BalanceAdjustment",
  "LedgerEvent",
  "AccessToken",
  "ChatUsage",
  "ChatHold",
] as const;

const SCOPED = new Set<string>(USER_MODELS);

const FILTERED = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);

type Args = Record<string, unknown>;
const record = (value: unknown): Args => (typeof value === "object" && value !== null ? (value as Args) : {});

// A row never changes hands: `userId` is dropped from the data of an update.
function withoutUser(data: unknown): unknown {
  if (Array.isArray(data) || typeof data !== "object" || data === null) return data;
  const rest = { ...(data as Args) };
  delete rest.userId;
  return rest;
}

const stamped = (data: unknown, userId: string): Args => ({ ...record(data), userId });

function scopeCreate(operation: string, args: Args, userId: string): Args | null {
  if (operation === "create") return { ...args, data: stamped(args.data, userId) };
  if (operation === "createMany" || operation === "createManyAndReturn") {
    const rows = Array.isArray(args.data) ? args.data : [args.data];
    return { ...args, data: rows.map((row) => stamped(row, userId)) };
  }
  if (operation === "upsert") {
    return { ...args, where: { ...record(args.where), userId }, create: stamped(args.create, userId), update: withoutUser(args.update) };
  }
  return null;
}

/** The arguments of one Prisma operation on a user's model, confined to that user. */
export function scopeArgs(operation: string, input: unknown, userId: string): Args {
  const args = record(input);
  const created = scopeCreate(operation, args, userId);
  if (created) return created;
  if (!FILTERED.has(operation)) throw new Error(`Operation "${operation}" is not allowed on user data: it has no per-user rule.`);

  const scoped: Args = { ...args, where: { ...record(args.where), userId } };
  if ("data" in args) scoped.data = withoutUser(args.data);
  return scoped;
}

/**
 * A database client that only sees one user's rows. Every read, update and delete of a user model
 * gets `userId` added to its filter, and every row created gets that `userId`, whatever the caller
 * passed. Models without a userId (User, LoginThrottle) pass through untouched. Transactions
 * started from this client are confined in the same way.
 *
 * Raw SQL is not confined: it must filter by `$userId` itself.
 */
export function forUser(prisma: PrismaClient, userId: string) {
  if (userId.trim() === "") throw new Error("forUser needs a user id.");
  return prisma.$extends({
    name: "user-scope",
    client: { $userId: userId },
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          return query(SCOPED.has(model) ? scopeArgs(operation, args, userId) : args);
        },
      },
    },
  });
}

/** What services receive instead of the plain client: it cannot be built without a user. */
export type UserDb = ReturnType<typeof forUser>;

/** The same client inside a transaction. */
export type UserTx = Omit<UserDb, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
