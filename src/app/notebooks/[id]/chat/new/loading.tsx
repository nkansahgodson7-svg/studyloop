import { ChatSkeleton } from "@/components/chat/ChatSkeleton";

/** Lets "New chat" commit on tap instead of waiting on the server. */
export default function NewChatLoading() {
  return <ChatSkeleton variant="new" />;
}
