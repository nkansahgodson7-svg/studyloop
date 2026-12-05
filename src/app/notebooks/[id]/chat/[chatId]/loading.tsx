import { ChatSkeleton } from "@/components/chat/ChatSkeleton";

/** Lets an existing chat commit on tap instead of waiting on the server. */
export default function ChatLoading() {
  return <ChatSkeleton variant="thread" />;
}
