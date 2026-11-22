import bcrypt from "bcryptjs";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";

const BCRYPT_COST = 12;

export const ownerSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(12, "password must have at least 12 characters"),
});

export type OwnerInput = z.input<typeof ownerSchema>;

// Creates an account from the command line (the first one in a new database, for instance).
// An e-mail that already has an account is left alone.
export async function seedOwner(prisma: PrismaClient, input: OwnerInput): Promise<{ created: boolean }> {
  const owner = ownerSchema.parse(input);
  if ((await prisma.user.count({ where: { email: owner.email } })) > 0) return { created: false };

  const password = await bcrypt.hash(owner.password, BCRYPT_COST);
  await prisma.user.create({ data: { ...owner, password } });
  return { created: true };
}
