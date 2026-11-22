import type { IsoDate } from "@/domain/date";
import type { PrismaClient } from "@/generated/prisma/client";
import type { UserDb } from "@/server/db/user-db";

// What the tools need from the outside world: one user's database and the day. Tests pass a test
// database and a fixed day.
export interface McpDeps {
  db: UserDb;
  today: () => IsoDate;
}

// What the HTTP endpoint needs before it knows who is calling: the plain client, used only to look
// the token up. The tools then get a client confined to the token's user.
export interface McpHttpDeps {
  prisma: PrismaClient;
  today: () => IsoDate;
}
