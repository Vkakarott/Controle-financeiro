import { requireUser } from "@/app/current-user";
import { accessMessage, chatAccess, chatConfig } from "@/chat/config";
import { ChatPanel } from "@/components/chat/chat-panel";
import { Notice } from "@/components/panel/notice";
import { Section } from "@/components/panel/section";
import { getEnv } from "@/server/env";

export const dynamic = "force-dynamic";
// A message can take several model calls; the server action behind this page needs the room.
export const maxDuration = 120;

export default async function ChatPage() {
  const { user } = await requireUser();
  const config = chatConfig(getEnv());
  const access = chatAccess(config, user.chatEnabled);
  const allowWrites = config.enabled && config.allowWrites;
  return <Section title="Chat">{access === "allowed" ? <ChatPanel allowWrites={allowWrites} /> : <Notice>{accessMessage(access)}</Notice>}</Section>;
}
