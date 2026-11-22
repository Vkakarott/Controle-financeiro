"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { answerOwner, type ChatAnswer } from "@/chat/answer";
import { anthropicModel } from "@/chat/anthropic-model";
import { chatConfig } from "@/chat/config";
import { prisma } from "@/lib/prisma";
import { isOwnerSession } from "@/server/auth/owner-session";
import { today } from "@/server/clock";
import { getEnv } from "@/server/env";

// `history` comes from the browser: it is validated inside, never trusted.
export async function sendChatMessage(history: unknown): Promise<ChatAnswer> {
  const authenticated = await isOwnerSession(prisma, await auth());
  const config = chatConfig(getEnv());
  const answer = await answerOwner(authenticated, { db: prisma, today, config, model: anthropicModel }, history);
  // The chat may have created or edited entries; the panel must not show stale numbers.
  if (config.enabled && config.allowWrites) revalidatePath("/", "layout");
  return answer;
}
