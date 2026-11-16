import type { IsoDate } from "@/domain/date";
import type { PrismaClient } from "@/generated/prisma/client";

// What the tools need from the outside world; tests pass a test database and a fixed day.
export interface McpDeps {
  db: PrismaClient;
  today: () => IsoDate;
}
