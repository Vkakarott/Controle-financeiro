import { CHAT_UNAVAILABLE_MESSAGE, chatConfig } from "@/chat/config";
import { ChatPanel } from "@/components/chat/chat-panel";
import { Notice } from "@/components/panel/notice";
import { Section } from "@/components/panel/section";
import { getEnv } from "@/server/env";

export const dynamic = "force-dynamic";
// A message can take several model calls; the server action behind this page needs the room.
export const maxDuration = 120;

export default function ChatPage() {
  const config = chatConfig(getEnv());
  return <Section title="Chat">{config.enabled ? <ChatPanel allowWrites={config.allowWrites} /> : <Notice>{CHAT_UNAVAILABLE_MESSAGE}</Notice>}</Section>;
}
