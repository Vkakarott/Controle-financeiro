-- Tokens reserved for a model call in flight, with an expiry, so a call that never reports back
-- does not keep its reservation for the rest of the day.
CREATE TABLE "ChatHold" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL DEFAULT '',
    "period" TEXT NOT NULL,
    "tokens" INTEGER NOT NULL,
    "releaseAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatHold_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ChatHold_userId_releaseAt_idx" ON "ChatHold"("userId", "releaseAt");

ALTER TABLE "ChatHold" ADD CONSTRAINT "ChatHold_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ChatHold" ADD CONSTRAINT "ChatHold_tokens_check" CHECK ("tokens" >= 0);
