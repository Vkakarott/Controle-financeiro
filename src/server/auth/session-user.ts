import type { PrismaClient } from "@/generated/prisma/client";

interface SessionLike {
  user?: { id?: string | null } | null;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  /** Set only by the operator's script; see chat-access.ts. */
  chatEnabled: boolean;
}

// A session cookie alone is not enough: it must point to a user that exists now. Who the user is
// comes from the database, never from what the cookie says besides the id.
export async function sessionUser(db: PrismaClient, session: SessionLike | null): Promise<SessionUser | null> {
  const id = session?.user?.id;
  if (typeof id !== "string" || id === "") return null;
  return db.user.findUnique({ where: { id }, select: { id: true, email: true, name: true, chatEnabled: true } });
}
