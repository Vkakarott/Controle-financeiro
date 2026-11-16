-- The app has exactly one owner. A unique index on a constant allows at most one row in "User",
-- so a session for "the user that exists" is unambiguously the owner's.
-- Prisma cannot express an index on an expression, so it lives only here (see schema.prisma).
CREATE UNIQUE INDEX "User_single_owner_key" ON "User" ((true));
