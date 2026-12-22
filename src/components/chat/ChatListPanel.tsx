"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icons";
import { SkeletonSwap } from "@/components/ui/SkeletonSwap";
import { authRedirectFor, lastSeen } from "@/lib/client/api";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import { loadConversations, type ChatConversation } from "@/lib/client/chat";

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(1, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function ChatListPanel({
  notebookId,
  notebookTitle,
  hasSources
}: {
  notebookId: number;
  notebookTitle: string;
  hasSources: boolean;
}) {
  const router = useRouter();
  const [conversations, setConversations] = useState<ChatConversation[] | null>(
    () => (lastSeen.get(`chats:${notebookId}`) as ChatConversation[] | undefined) ?? null
  );
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await loadConversations(notebookId);
      lastSeen.set(`chats:${notebookId}`, next);
      setConversations(next);
      setError(null);
    } catch (err) {
      const redirect = authRedirectFor(err);
      if (redirect) {
        router.replace(redirect);
        return;
      }
      setError((err as Error).message);
      setConversations([]);
    }
  }, [notebookId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  // Prefetch the new-chat screen's shell so the button opens it on tap.
  useEffect(() => {
    router.prefetch(`/notebooks/${notebookId}/chat/new`);
  }, [notebookId, router]);

  function startChat() {
    // The new-chat screen is ready to type in at once; the conversation is
    // only created when the first question is sent.
    const href = `/notebooks/${notebookId}/chat/new`;
    startOptimisticNav(href);
    router.push(href);
  }

  return (
    <div className="stack--16">
      <div className="section-head" style={{ marginBottom: 0 }}>
        <h2>Chat</h2>
        {conversations ? (
          <span className="badge badge--neutral">
            {conversations.length} {conversations.length === 1 ? "chat" : "chats"}
          </span>
        ) : null}
      </div>

      <button className="btn btn--ai btn--block" type="button" onClick={startChat}>
        <Icon name="plus" size={17} /> New chat
      </button>

      {error ? (
        <p className="small chat-drawer__error" role="alert">
          {error}
          <button className="chat-error__retry" type="button" onClick={() => void load()}>
            Retry
          </button>
        </p>
      ) : null}

      <SkeletonSwap
        loading={conversations === null}
        skeleton={
          <div className="stack--8" role="status" aria-busy="true">
            <span className="sr-only">Loading chats…</span>
            <div className="skeleton" style={{ height: 66 }} />
            <div className="skeleton" style={{ height: 66 }} />
            <div className="skeleton" style={{ height: 66 }} />
          </div>
        }
      >
      {conversations !== null && conversations.length === 0 && !error ? (
        <div className="empty">
          <p className="h3">No chats yet</p>
          <p className="small">
            {hasSources
              ? `Ask questions across ${notebookTitle}’s sources, or anything else you’re studying.`
              : "This notebook has no sources yet, so answers come from general knowledge."}
          </p>
        </div>
      ) : (
        <div className="rows">
          {(conversations ?? []).map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              className="row chat-row"
              onClick={() => {
                const href = `/notebooks/${notebookId}/chat/${conversation.id}`;
                startOptimisticNav(href);
                router.push(href);
              }}
            >
              <span className="row__tile tone-lilac">
                <Icon name="sparkle" size={18} className="i-sparkle" />
              </span>
              <span className="row__main">
                <span className="row__title">{conversation.title}</span>
                <span className="row__meta">
                  {conversation.preview || "No messages yet"} ·{" "}
                  {relativeTime(conversation.updatedAt)}
                </span>
              </span>
              <Icon name="chevron" size={16} className="i-muted" />
            </button>
          ))}
        </div>
      )}
      </SkeletonSwap>
    </div>
  );
}
