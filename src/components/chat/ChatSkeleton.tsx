"use client";

import { useParams } from "next/navigation";
import { Icon } from "@/components/ui/icons";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { useSmartBack } from "@/lib/client/history";
import Composer from "./Composer";

/**
 * Shown by the chat routes' loading.tsx the moment a chat is opened, before
 * the server answers. "new" mirrors the empty new-chat screen so the real one
 * replaces it without a visible change; "thread" mirrors a loading thread.
 */
export function ChatSkeleton({ variant }: { variant: "new" | "thread" }) {
  const params = useParams<{ id: string }>();
  const notebookId = params.id;
  const goBack = useSmartBack(`/notebooks/${notebookId}?tab=chat`, (from) => from === `/notebooks/${notebookId}`);

  return (
    <ScreenSection className="chat-screen">
      <div className="chat-shell">
        <div className="chat-head">
          <div className="chat-head__row">
            <button className="icon-btn" type="button" onClick={goBack} aria-label="Back to notebook">
              <Icon name="back" />
            </button>
            <div className="chat-head__title">{variant === "new" ? "New chat" : "Chat"}</div>
          </div>
        </div>
        {variant === "new" ? (
          <div className="chat-thread">
            <div className="chat-empty">
              <span className="chat-empty__mark tone-sage">
                <Icon name="sparkle" size={22} className="i-sparkle" />
              </span>
            </div>
          </div>
        ) : (
          <div className="chat-thread px" role="status" aria-busy="true">
            <span className="sr-only">Opening chat…</span>
            <div className="skeleton" style={{ height: 64, width: "72%" }} />
            <div className="skeleton" style={{ height: 108 }} />
            <div className="skeleton" style={{ height: 64, width: "58%", alignSelf: "flex-end" }} />
            <div className="skeleton" style={{ height: 88 }} />
          </div>
        )}
        <div className="chat-compose">
          <Composer
            value=""
            onChange={() => undefined}
            onSend={() => undefined}
            onStop={() => undefined}
            streaming={false}
            disabled
            placeholder={variant === "new" ? "Ask about your sources…" : "Loading chat…"}
          />
        </div>
      </div>
    </ScreenSection>
  );
}
