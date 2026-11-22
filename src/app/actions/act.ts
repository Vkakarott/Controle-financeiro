import { revalidatePath } from "next/cache";
import { currentUser } from "@/app/current-user";
import type { Result } from "@/domain/result";
import type { ActionState } from "@/lib/action-state";
import type { UserDb } from "@/server/db/user-db";
import { perform } from "@/server/forms/perform";

// Glue between a form and a service: the signed-in user (and a database client confined to that
// user), parsing, the command, and a fresh render.
export async function act<I, T>(
  form: FormData,
  parse: (form: FormData) => Result<I>,
  execute: (db: UserDb, key: string, input: I) => Promise<Result<T>>,
  success: string,
): Promise<ActionState> {
  const current = await currentUser();
  const run = (key: string, input: I): Promise<Result<T>> => {
    // perform() refuses before calling this when there is no user.
    if (!current) throw new Error("act: no signed-in user");
    return execute(current.db, key, input);
  };
  const state = await perform({ authenticated: current !== null, form, parse, execute: run, success });
  if (state.status === "ok") revalidatePath("/", "layout");
  return state;
}
