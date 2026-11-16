import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import type { Result } from "@/domain/result";
import type { ActionState } from "@/lib/action-state";
import { perform } from "@/server/forms/perform";

// Glue between a form and a service: session check, parsing, the command, and a fresh render.
export async function act<I, T>(
  form: FormData,
  parse: (form: FormData) => Result<I>,
  execute: (key: string, input: I) => Promise<Result<T>>,
  success: string,
): Promise<ActionState> {
  const session = await auth();
  const state = await perform({ authenticated: Boolean(session?.user), form, parse, execute, success });
  if (state.status === "ok") revalidatePath("/", "layout");
  return state;
}
