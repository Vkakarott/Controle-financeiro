import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import type { Result } from "@/domain/result";
import type { ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { isOwnerSession } from "@/server/auth/owner-session";
import { perform } from "@/server/forms/perform";

// Glue between a form and a service: owner check (not just "some session"), parsing, the command,
// and a fresh render.
export async function act<I, T>(
  form: FormData,
  parse: (form: FormData) => Result<I>,
  execute: (key: string, input: I) => Promise<Result<T>>,
  success: string,
): Promise<ActionState> {
  const authenticated = await isOwnerSession(prisma, await auth());
  const state = await perform({ authenticated, form, parse, execute, success });
  if (state.status === "ok") revalidatePath("/", "layout");
  return state;
}
