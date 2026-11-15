import bcrypt from "bcryptjs";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/server/logger";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
}

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1),
});

// Compared against when the e-mail is unknown, so response time does not reveal which e-mails exist.
const UNKNOWN_USER_HASH = "$2a$12$jGyLUI.oM0wHkHeI/Hhl4.oF1jEx4/VOr1QTBwpPzQ2OVFnei1kCC";

export async function verifyCredentials(
  prisma: PrismaClient,
  input: unknown,
): Promise<AuthenticatedUser | null> {
  const parsed = credentialsSchema.safeParse(input);
  if (!parsed.success) return null;

  const { email, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { email } });
  const passwordMatches = await bcrypt.compare(password, user?.password ?? UNKNOWN_USER_HASH);

  if (!user || !passwordMatches) {
    logger.warn("Failed sign-in attempt");
    return null;
  }
  return { id: user.id, name: user.name, email: user.email };
}
