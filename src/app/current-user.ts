import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { sessionUser, type SessionUser } from "@/server/auth/session-user";
import { forUser, type UserDb } from "@/server/db/user-db";

export interface CurrentUser {
  user: SessionUser;
  /** The database as this user sees it: only their rows. */
  db: UserDb;
}

// The one place where pages and actions go from "request" to "database": the signed-in user and a
// client confined to that user. Cached per request, so the layout and the page share one lookup.
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const user = await sessionUser(prisma, await auth());
  return user ? { user, db: forUser(prisma, user.id) } : null;
});

/** For pages: the signed-in user, or a redirect to the sign-in page. */
export async function requireUser(): Promise<CurrentUser> {
  return (await currentUser()) ?? redirect("/signin");
}
