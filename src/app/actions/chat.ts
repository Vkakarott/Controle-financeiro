"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/app/current-user";
import { SIGNED_OUT_MESSAGE, answerUser, type ChatAnswer } from "@/chat/answer";
import { anthropicModel } from "@/chat/anthropic-model";
import { chatConfig } from "@/chat/config";
import { today } from "@/server/clock";
import { getEnv } from "@/server/env";

// `history` comes from the browser: it is validated inside, never trusted.
export async function sendChatMessage(history: unknown): Promise<ChatAnswer> {
  const current = await currentUser();
  if (!current) return { ok: false, message: SIGNED_OUT_MESSAGE };

  const config = chatConfig(getEnv());
  const answer = await answerUser(current.user, { db: current.db, today, config, model: anthropicModel, now: () => new Date() }, history);
  // The chat may have created or edited entries; the panel must not show stale numbers.
  if (config.enabled && config.allowWrites) revalidatePath("/", "layout");
  return answer;
}
