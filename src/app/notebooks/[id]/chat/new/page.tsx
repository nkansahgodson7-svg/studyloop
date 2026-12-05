"use client";

import { useState } from "react";
import { useParams, usePathname } from "next/navigation";
import ChatScreen from "@/components/chat/ChatScreen";

export default function NewChatPage() {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const notebookId = Number(params.id);

  // A new chat is the chat screen with no conversation yet: ready to type at
  // once, created when the first question is sent. Sending then moves the
  // address to /chat/<id> in place, so history can later restore this same
  // page at that address (browser forward or back). Decided once, at mount:
  // mounted at /chat/<id> it opens that conversation; mounted at /chat/new it
  // stays the live new chat even after its address changes.
  const [chatId] = useState<number | null>(() => {
    const match = /\/chat\/(\d+)$/.exec(pathname);
    return match ? Number(match[1]) : null;
  });

  if (!Number.isInteger(notebookId)) {
    return null;
  }

  return <ChatScreen notebookId={notebookId} chatId={chatId} />;
}
