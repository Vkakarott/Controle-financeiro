-- The chat is paid by the operator: an account uses it only when the operator enables it.
ALTER TABLE "User" ADD COLUMN "chatEnabled" BOOLEAN NOT NULL DEFAULT false;
