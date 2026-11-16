import type { PrismaClient } from "@/generated/prisma/client";

interface SessionLike {
  user?: { id?: string | null } | null;
}

// A session cookie alone is not enough: it must point to the owner that exists now. A session for
// a user removed later (or one without an id) is refused.
export async function isOwnerSession(db: PrismaClient, session: SessionLike | null): Promise<boolean> {
  const id = session?.user?.id;
  if (typeof id !== "string" || id === "") return false;
  return (await db.user.count({ where: { id } })) === 1;
}
