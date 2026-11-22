-- Per-user chat usage counters (messages per hour, tokens per day).
CREATE TABLE "ChatUsage" (
    "userId" TEXT NOT NULL DEFAULT '',
    "period" TEXT NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "tokens" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ChatUsage_pkey" PRIMARY KEY ("userId", "period")
);

ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_counts_check" CHECK ("messages" >= 0 AND "tokens" >= 0);
