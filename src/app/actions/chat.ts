"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/app/current-user";
import { SIGNED_OUT_MESSAGE, answerUser, confirmProposal, type AnswerDeps, type ChatAnswer, type Confirmation } from "@/chat/answer";
import { anthropicModel } from "@/chat/anthropic-model";
import { chatConfig } from "@/chat/config";
import type { UserDb } from "@/server/db/user-db";
import { today } from "@/server/clock";
import { getEnv } from "@/server/env";

function depsFor(db: UserDb): AnswerDeps {
  const env = getEnv();
  return { db, today, config: chatConfig(env), model: anthropicModel, now: () => new Date(), secret: env.AUTH_SECRET };
}

// `history` is the conversation as a JSON string kept by the browser. It is not trusted: its size,
// its shape and the signature of every assistant turn are checked inside. The model cannot write:
// what it asks to change comes back as proposals for confirmChatProposal.
export async function sendChatMessage(history: unknown): Promise<ChatAnswer> {
  const current = await currentUser();
  if (!current) return { ok: false, message: SIGNED_OUT_MESSAGE };
  return answerUser(current.user, depsFor(current.db), history);
}

// The only way the chat writes: the user pressed "Confirmar" on a proposal this server signed for them.
export async function confirmChatProposal(token: unknown): Promise<Confirmation> {
  const current = await currentUser();
  if (!current) return { ok: false, message: SIGNED_OUT_MESSAGE };
  const confirmation = await confirmProposal(current.user, depsFor(current.db), token);
  if (confirmation.ok) revalidatePath("/", "layout");
  return confirmation;
}
