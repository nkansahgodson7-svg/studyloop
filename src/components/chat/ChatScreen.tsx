"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { GenerationProgress } from "@/components/ui/GenerationProgress";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { useSheet } from "@/components/ui/Sheet";
import { authRedirectFor } from "@/lib/client/api";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import { useSmartBack } from "@/lib/client/history";
import { loadNotebook } from "@/lib/client/notebook-data";
import {
  ChatRequestError,
  createConversation,
  deleteConversation,
  editQuestion,
  loadConversation,
  regenerateAnswer,
  retryQuestion,
  sendQuestion,
  type ChatConversation,
  type ChatDetail,
  type ChatMessage,
  type ChatSourceRef,
  type Grounding,
  type StreamHandlers
} from "@/lib/client/chat";
import ChatDrawer from "./ChatDrawer";
import Composer from "./Composer";
import MessageBubble from "./MessageBubble";
import ArtifactCard from "./ArtifactCard";
import type { ArtifactKind } from "@/lib/client/artifacts";

interface StreamState {
  userText: string | null;
  userMessageId: number | null;
  text: string;
  grounding: Grounding | null;
  sources: ChatSourceRef[];
  quiz: { written: number; total: number } | null;
  /** An artifact this turn is writing, with its document so far. */
  artifact: { id: number | null; kind: ArtifactKind; title: string; text: string } | null;
}

interface TurnError {
  userMessageId: number | null;
  message: string;
}

const SUGGESTIONS = [
  "Explain the key ideas in my sources",
  "Quiz me on the main concepts",
  "Summarize this notebook in five points"
];

/** Distance from the end that still counts as "reading the latest". */
const STICK_GAP_PX = 90;
/**
 * Once the reader has scrolled up, only being this close to the end resumes
 * following. Without it, a small nudge would be re-pinned by the tolerance
 * above and the next token would drag the answer back down.
 */
const RESUME_GAP_PX = 8;
/** The jump button appears only once the reader is clearly away from the end. */
const SHOW_JUMP_GAP_PX = 240;

/**
 * Points the address bar at the conversation that was just created, without a
 * route change: the screen, its stream and its scroll position stay as they
 * are. Next.js syncs usePathname with a plain history.replaceState as long as
 * its own internal markers are not passed back in.
 */
function adoptConversationUrl(notebookId: number, chatId: number): void {
  const { __NA: _na, _N: _n, __PRIVATE_NEXTJS_INTERNALS_TREE: _tree, ...appState } = (window.history.state ?? {}) as Record<
    string,
    unknown
  >;
  window.history.replaceState(appState, "", `/notebooks/${notebookId}/chat/${chatId}`);
}

function describeError(error: unknown): string {
  if (error instanceof ChatRequestError) {
    if (error.status === 429) {
      const minutes = Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60));
      return `You've reached the chat limit. Try again in about ${minutes} ${
        minutes === 1 ? "minute" : "minutes"
      }.`;
    }
    if (error.status === 0) {
      return "Could not reach StudyLoop. Check your connection and try again.";
    }
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

/**
 * One chat. With `chatId` null it is a new chat: ready to type at once, and
 * the conversation is only created when the first question is sent. Creating
 * it up front made every "New chat" wait on the server, then hop to a second
 * screen, and left an empty chat behind whenever nothing was asked.
 */
export default function ChatScreen({
  chatId,
  notebookId
}: {
  chatId: number | null;
  notebookId: number;
}) {
  const router = useRouter();
  const sheet = useSheet();

  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [notebookTitle, setNotebookTitle] = useState("Notebook");
  const [hasSources, setHasSources] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [input, setInput] = useState("");
  const [stream, setStream] = useState<StreamState | null>(null);
  const [turnError, setTurnError] = useState<TurnError | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [quizElapsed, setQuizElapsed] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stickRef = useRef(true);
  // Set when the reader scrolls away mid-answer; clears only when they come
  // back to the end (or ask for it with the jump button).
  const pausedRef = useRef(false);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const loadingOlderRef = useRef(false);
  const messagesRef = useRef<ChatMessage[]>([]);
  const hasMoreRef = useRef(false);
  const loadOlderRef = useRef<() => Promise<void>>(async () => undefined);
  // The conversation this screen talks to; set on creation for a new chat.
  const idRef = useRef<number | null>(chatId);
  // A tap on the jump button scrolls smoothly; its own scroll events must not
  // bring the button back while it travels.
  const jumpingRef = useRef(false);
  // Where our own auto-follow last put the scroller. Its scroll event must not
  // be read as the reader choosing the end, or a nudge upward gets re-pinned a
  // token later.
  const autoScrollTargetRef = useRef<number | null>(null);
  // Token deltas are coalesced into one state update per frame: every update
  // re-parses the whole growing answer as Markdown, which is the screen's most
  // expensive render.
  const pendingDeltaRef = useRef({ text: "", artifact: "" });
  const deltaFrameRef = useRef<number | null>(null);

  const flushDeltas = useCallback(() => {
    deltaFrameRef.current = null;
    const pending = pendingDeltaRef.current;
    if (!pending.text && !pending.artifact) return;
    pendingDeltaRef.current = { text: "", artifact: "" };
    setStream((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        text: prev.text + pending.text,
        artifact:
          prev.artifact && pending.artifact
            ? { ...prev.artifact, text: prev.artifact.text + pending.artifact }
            : prev.artifact
      };
    });
  }, []);

  const queueDelta = useCallback(
    (kind: "text" | "artifact", chunk: string) => {
      pendingDeltaRef.current[kind] += chunk;
      if (deltaFrameRef.current !== null) return;
      deltaFrameRef.current = requestAnimationFrame(flushDeltas);
    },
    [flushDeltas]
  );

  useEffect(
    () => () => {
      if (deltaFrameRef.current !== null) cancelAnimationFrame(deltaFrameRef.current);
    },
    []
  );

  messagesRef.current = messages;
  hasMoreRef.current = hasMore;

  const isDraft = chatId === null && conversation === null;

  const refresh = useCallback(async (): Promise<ChatDetail> => {
    const id = idRef.current;
    if (id === null) throw new Error("This chat has not been created yet.");
    const detail = await loadConversation(id);
    setConversation(detail.conversation);
    setMessages(detail.messages);
    setHasMore(detail.hasMore);
    return detail;
  }, []);

  const loadOlder = useCallback(async () => {
    const oldest = messagesRef.current[0];
    const id = idRef.current;
    if (id === null || !oldest || !hasMoreRef.current || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const scroller = scrollerRef.current;
    const previousHeight = scroller?.scrollHeight ?? 0;
    try {
      const page = await loadConversation(id, oldest.id);
      setMessages((prev) => [...page.messages, ...prev]);
      setHasMore(page.hasMore);
      requestAnimationFrame(() => {
        if (scroller) {
          scroller.scrollTop += scroller.scrollHeight - previousHeight;
        }
      });
    } catch {
      // Keep the messages already loaded; scrolling up can retry.
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, []);

  loadOlderRef.current = loadOlder;

  useEffect(() => {
    let cancelled = false;
    idRef.current = chatId;
    setConversation(null);
    setMessages([]);
    setHasMore(false);
    setLoadError(null);
    setMissing(false);
    setTurnError(null);
    setStream(null);
    // A fresh conversation always opens on its latest message.
    pausedRef.current = false;
    stickRef.current = true;
    autoScrollTargetRef.current = null;

    void (async () => {
      try {
        const notebookPromise = loadNotebook(notebookId).catch(() => null);
        if (chatId === null) {
          const notebook = await notebookPromise;
          if (cancelled) return;
          if (notebook) {
            setNotebookTitle(notebook.title);
            setHasSources(notebook.sources.length > 0);
          }
          return;
        }
        const [detail, notebook] = await Promise.all([
          loadConversation(chatId),
          notebookPromise
        ]);
        if (cancelled) return;
        setConversation(detail.conversation);
        setMessages(detail.messages);
        setHasMore(detail.hasMore);
        if (notebook) {
          setNotebookTitle(notebook.title);
          setHasSources(notebook.sources.length > 0);
        }
      } catch (error) {
        if (cancelled) return;
        const redirect = authRedirectFor(error);
        if (redirect) {
          router.replace(redirect);
          return;
        }
        if ((error as { status?: number }).status === 404) {
          setMissing(true);
        } else {
          setLoadError(describeError(error));
        }
      }
    })();

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [chatId, notebookId, router]);

  const quizGenerating = Boolean(stream?.quiz);

  // The quiz generates in one long pass; this clock only proves the wait is
  // moving, while the counts come from real server events.
  useEffect(() => {
    if (!quizGenerating) return;
    setQuizElapsed(0);
    const startedAt = Date.now();
    const timer = setInterval(
      () => setQuizElapsed(Math.floor((Date.now() - startedAt) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, [quizGenerating]);

  useEffect(() => {
    const scroller = rootRef.current?.closest(".screen") as HTMLElement | null;
    if (!scroller) return;
    scrollerRef.current = scroller;
    const pauseFollowing = () => {
      pausedRef.current = true;
      stickRef.current = false;
      // The reader is clearly moving away; offer the way back immediately
      // instead of waiting for the scroll to leave the sticky zone.
      setAtBottom(false);
    };
    const onScroll = () => {
      // Skip the scroll event our own auto-follow produced. Treating it as the
      // reader's would re-pin them right after they scrolled up, and the next
      // token would drag the answer back down under their finger.
      const expected = autoScrollTargetRef.current;
      if (expected !== null) {
        autoScrollTargetRef.current = null;
        if (Math.abs(scroller.scrollTop - expected) <= 1) return;
      }
      const gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      if (jumpingRef.current) {
        // Mid-jump: only arriving at the end changes anything.
        if (gap < STICK_GAP_PX) jumpingRef.current = false;
        return;
      }
      const wasPaused = pausedRef.current;
      const nearEnd = gap < (wasPaused ? RESUME_GAP_PX : STICK_GAP_PX);
      if (nearEnd) pausedRef.current = false;
      stickRef.current = nearEnd;
      // Hysteresis hides the button near the end, but never while the reader
      // is paused above it: then it is the only way back.
      setAtBottom((was) =>
        nearEnd ? true : was && !wasPaused && gap < SHOW_JUMP_GAP_PX
      );
      if (scroller.scrollTop < 70) {
        void loadOlderRef.current();
      }
    };
    // Scrolling up is the reader taking over. Unpin on the input itself, before
    // its scroll event lands: waiting for the scroll event let a token arriving
    // mid-gesture snap the thread back to the end, so the reader had to keep
    // scrolling up again and again.
    const canScrollUp = () => scroller.scrollHeight - scroller.clientHeight > 4;
    let touchY: number | null = null;
    const onWheel = (event: WheelEvent) => {
      jumpingRef.current = false;
      if (event.deltaY < 0 && canScrollUp()) pauseFollowing();
    };
    const onTouchStart = (event: TouchEvent) => {
      jumpingRef.current = false;
      touchY = event.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? null;
      // A downward finger drags the page up, away from the end.
      if (y !== null && touchY !== null && y > touchY + 1 && canScrollUp()) {
        pauseFollowing();
      }
      touchY = y;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("wheel", onWheel, { passive: true });
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
    };
  }, [conversation?.id, isDraft]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!stickRef.current || !scroller) return;
    // Setting scrollTop (rather than scrollIntoView on the sentinel) lands the
    // thread at its true end, so the jump-to-latest button stays hidden until
    // the reader actually scrolls up.
    const toEnd = () => {
      // While the jump button's smooth scroll runs, let it finish; snapping
      // scrollTop would fight it and make the jump feel like a lurch.
      if (!stickRef.current || jumpingRef.current || scrollerRef.current !== scroller) return;
      const before = scroller.scrollTop;
      scroller.scrollTop = scroller.scrollHeight;
      // Remember where the scroller actually landed (scrollTop is clamped to
      // the scrollable range) so onScroll can identify this event as ours.
      if (scroller.scrollTop !== before) {
        autoScrollTargetRef.current = scroller.scrollTop;
      }
    };
    toEnd();
    // Fonts and math can reflow the thread after the first paint.
    void document.fonts?.ready.then(toEnd);
  }, [messages, stream?.text, stream?.grounding, turnError]);

  async function runTurn(
    seed: { userText: string | null; userMessageId: number | null },
    op: (handlers: StreamHandlers, signal: AbortSignal) => Promise<void>
  ) {
    if (abortRef.current || (!conversation && chatId !== null)) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setTurnError(null);
    pausedRef.current = false;
    stickRef.current = true;
    setAtBottom(true);
    setStream({ ...seed, text: "", grounding: null, sources: [], quiz: null, artifact: null });
    let userId = seed.userMessageId;

    try {
      await op(
        {
          onStart: (id) => {
            userId = id;
            setStream((prev) => (prev ? { ...prev, userMessageId: id } : prev));
          },
          onGrounding: (label, sources) =>
            setStream((prev) => (prev ? { ...prev, grounding: label, sources } : prev)),
          onDelta: (text) => queueDelta("text", text),
          onQuizProgress: (written, total) =>
            setStream((prev) => (prev ? { ...prev, quiz: { written, total } } : prev)),
          onQuizSkipped: () => setStream((prev) => (prev ? { ...prev, quiz: null } : prev)),
          onArtifactStart: (artifact) =>
            setStream((prev) => (prev ? { ...prev, artifact: { ...artifact, text: "" } } : prev)),
          onArtifactDelta: (text) => queueDelta("artifact", text)
        },
        controller.signal
      );
      // Put the last coalesced tokens on screen before the saved message loads.
      flushDeltas();
      await refresh().catch(() => {
        setTurnError({
          userMessageId: userId,
          message: "The answer finished but could not be loaded. Reload the page to see it."
        });
      });
    } catch (error) {
      const redirect = authRedirectFor(error);
      if (redirect) {
        router.replace(redirect);
        return;
      }

      if (controller.signal.aborted) {
        // Give the server a beat to persist the partial answer.
        await new Promise((resolve) => setTimeout(resolve, 350));
        const detail = await refresh().catch(() => null);
        const last = detail?.messages[detail.messages.length - 1];
        if (last?.role === "user") {
          setTurnError({ userMessageId: last.id, message: "Generation stopped." });
        }
      } else {
        await refresh().catch(() => null);
        const message = describeError(error);
        if (userId != null) {
          setTurnError({ userMessageId: userId, message });
        } else {
          setTurnError({ userMessageId: null, message });
          if (seed.userText) setInput(seed.userText);
        }
      }
    } finally {
      setStream(null);
      abortRef.current = null;
    }
  }

  function send(text: string) {
    const question = text.trim();
    if (!question || stream) return;
    if (conversation) {
      setInput("");
      void runTurn({ userText: question, userMessageId: null }, (handlers, signal) =>
        sendQuestion(conversation.id, question, handlers, signal)
      );
      return;
    }
    if (chatId !== null) return;
    // New chat: the question shows at once while the conversation is created,
    // then streams like any other turn.
    setInput("");
    void runTurn({ userText: question, userMessageId: null }, async (handlers, signal) => {
      const created = await createConversation(notebookId);
      if (signal.aborted) {
        // Stopped before anything was asked: leave no empty chat behind.
        void deleteConversation(created.id).catch(() => undefined);
        throw new DOMException("Stopped", "AbortError");
      }
      idRef.current = created.id;
      setConversation(created);
      adoptConversationUrl(notebookId, created.id);
      await sendQuestion(created.id, question, handlers, signal);
    });
  }

  function regenerate(messageId: number) {
    if (!conversation) return;
    const index = messages.findIndex((message) => message.id === messageId);
    if (index >= 0) setMessages((prev) => prev.slice(0, index));
    void runTurn({ userText: null, userMessageId: null }, (handlers, signal) =>
      regenerateAnswer(conversation.id, messageId, handlers, signal)
    );
  }

  function retry(messageId: number) {
    if (!conversation) return;
    const index = messages.findIndex((message) => message.id === messageId);
    if (index >= 0) setMessages((prev) => prev.slice(0, index + 1));
    void runTurn({ userText: null, userMessageId: messageId }, (handlers, signal) =>
      retryQuestion(conversation.id, messageId, handlers, signal)
    );
  }

  function edit(messageId: number, content: string) {
    if (!conversation) return;
    const index = messages.findIndex((message) => message.id === messageId);
    if (index >= 0) {
      setMessages((prev) =>
        prev.slice(0, index + 1).map((message) =>
          message.id === messageId ? { ...message, content } : message
        )
      );
    }
    void runTurn({ userText: content, userMessageId: messageId }, (handlers, signal) =>
      editQuestion(conversation.id, messageId, content, handlers, signal)
    );
  }

  function openDrawer() {
    sheet.open(
      <ChatDrawer
        notebookId={notebookId}
        currentId={conversation?.id ?? -1}
        onOpen={(id) => {
          const href = `/notebooks/${notebookId}/chat/${id}`;
          startOptimisticNav(href);
          router.push(href);
        }}
        onNewChat={() => {
          const href = `/notebooks/${notebookId}/chat/new`;
          startOptimisticNav(href);
          router.push(href);
        }}
        onDeleted={() => router.replace(`/notebooks/${notebookId}?tab=chat`)}
      />
    );
  }

  const backHref = `/notebooks/${notebookId}?tab=chat`;
  // Only the notebook itself is a real origin. Another chat is a sibling, not a
  // parent, so honouring it here sent back through every chat the user had
  // opened; the notebook (chat tab) is always the destination instead.
  const goBack = useSmartBack(backHref, (from) => from === `/notebooks/${notebookId}`);

  if (missing) {
    return (
      <ScreenSection className="chat-screen">
        <div className="chat-head">
          <div className="chat-head__row">
            <button className="icon-btn" type="button" onClick={goBack} aria-label="Back to notebook">
              <Icon name="back" />
            </button>
            <div className="chat-head__title">Chat</div>
          </div>
        </div>
        <div className="px">
          <div className="empty">
            <p className="h3">Chat not found</p>
            <p className="small">It may have been deleted. Open the notebook to start another.</p>
            <button className="btn btn--primary btn--sm" type="button" onClick={goBack}>
              Back to notebook
            </button>
          </div>
        </div>
      </ScreenSection>
    );
  }

  if (!conversation && !isDraft) {
    return (
      <ScreenSection className="chat-screen">
        <div className="chat-head">
          <div className="chat-head__row">
            <button className="icon-btn" type="button" onClick={goBack} aria-label="Back to notebook">
              <Icon name="back" />
            </button>
            <div className="chat-head__title">Chat</div>
          </div>
        </div>
        {loadError ? (
          <div className="px">
            <div className="empty">
              <p className="h3">Couldn’t open this chat</p>
              <p className="small">{loadError}</p>
              <button
                className="btn btn--primary btn--sm"
                type="button"
                onClick={() => router.refresh()}
              >
                Try again
              </button>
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
      </ScreenSection>
    );
  }

  const empty = messages.length === 0 && !stream;
  const streamConversationId = conversation?.id ?? 0;
  const quickPlaceholder = hasSources ? "Ask about your sources…" : "Ask anything…";

  return (
    <ScreenSection className="chat-screen">
      <div ref={rootRef} className="chat-shell">
        <div className="chat-head">
          <div className="chat-head__row">
            <button className="icon-btn" type="button" onClick={goBack} aria-label="Back to notebook">
              <Icon name="back" />
            </button>
            <div className="chat-head__title">{conversation?.title ?? "New chat"}</div>
            <button className="icon-btn" type="button" onClick={openDrawer} aria-label="Chat history">
              <Icon name="history" />
            </button>
          </div>
        </div>

        <div className="chat-thread">
          {loadingOlder ? (
            <p className="chat-thread__hint" role="status">
              Loading earlier messages…
            </p>
          ) : null}

          {empty ? (
            <div className="chat-empty">
              <span className="chat-empty__mark tone-sage">
                <Icon name="sparkle" size={22} className="i-sparkle" />
              </span>
              <h1 className="chat-empty__title">Ask about {notebookTitle}</h1>
              <p className="chat-empty__sub">
                {hasSources
                  ? "Answers use your sources when they help. You’ll always see which ones."
                  : "This notebook has no sources yet, so answers come from general knowledge. Add sources any time."}
              </p>
              <div className="chat-empty__chips">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="chat-chip"
                    onClick={() => setInput(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              notebookId={notebookId}
              busy={Boolean(stream)}
              error={
                turnError?.userMessageId === message.id ? turnError.message : null
              }
              onRetry={() => retry(message.id)}
              onRegenerate={
                message.role === "assistant" ? () => regenerate(message.id) : undefined
              }
              onEdit={
                message.role === "user" ? (content) => edit(message.id, content) : undefined
              }
            />
          ))}

          {stream ? (
            <>
              {stream.userText ? (
                <MessageBubble
                  message={{
                    id: -1,
                    conversationId: streamConversationId,
                    role: "user",
                    content: stream.userText,
                    grounding: null,
                    sources: [],
                    status: "complete",
                    quizExamId: null,
                    createdAt: new Date().toISOString()
                  }}
                  busy
                />
              ) : null}
              {stream.artifact ? (
                <div className="chat-turn chat-turn--ai">
                  <div className="msg msg--ai">
                    <ArtifactCard
                      notebookId={notebookId}
                      id={stream.artifact.id}
                      kind={stream.artifact.kind}
                      title={stream.artifact.title}
                      writing={!stream.quiz && stream.text.length === 0}
                      liveText={stream.artifact.text}
                    />
                  </div>
                </div>
              ) : null}
              {/* The answer stays in view when the tutor follows it with a quiz. */}
              {(!stream.quiz && !stream.artifact) || stream.text.length > 0 ? (
                <MessageBubble
                  message={{
                    id: -2,
                    conversationId: streamConversationId,
                    role: "assistant",
                    content: stream.text,
                    grounding: stream.grounding,
                    sources: stream.sources,
                    status: "complete",
                    quizExamId: null,
                    createdAt: new Date().toISOString()
                  }}
                  streaming={!stream.quiz}
                  busy
                />
              ) : null}
              {stream.quiz ? (
                <div className="chat-quiz-pending">
                  <GenerationProgress
                    title="Writing your quiz"
                    unit="questions"
                    written={stream.quiz.written}
                    total={stream.quiz.total}
                    elapsedSeconds={quizElapsed}
                    indeterminate={stream.quiz.written === 0}
                    steps={[
                      { label: "Read your sources", state: "done" },
                      {
                        label: "Write the questions",
                        state:
                          stream.quiz.written >= stream.quiz.total ? "done" : "active"
                      },
                      {
                        label: "Save the quiz",
                        state:
                          stream.quiz.written >= stream.quiz.total ? "active" : "waiting"
                      }
                    ]}
                    hint="Answer it right here — it’s saved in the Quiz tab too."
                  />
                </div>
              ) : null}
            </>
          ) : null}

          {turnError && turnError.userMessageId == null ? (
            <div className="chat-error chat-error--banner" role="alert">
              <Icon name="alert" size={14} />
              <span>{turnError.message}</span>
              <button
                type="button"
                className="chat-error__retry"
                onClick={() => setTurnError(null)}
              >
                Dismiss
              </button>
            </div>
          ) : null}

          <div ref={sentinelRef} className="chat-thread__end" />
        </div>

        <div className="chat-compose">
          {/* Lives inside the sticky composer, so it stays just above it. As a
              direct child of the scrolling screen it was positioned against
              the content, scrolled away with it, and showed up mid-thread. */}
          {!atBottom ? (
            <button
              type="button"
              className="chat-jump"
              aria-label="Jump to latest message"
              onClick={() => {
                const scroller = scrollerRef.current;
                pausedRef.current = false;
                stickRef.current = true;
                setAtBottom(true);
                if (!scroller) return;
                jumpingRef.current = true;
                const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce ? "auto" : "smooth" });
              }}
            >
              <Icon name="arrow" size={16} className="chat-jump__icon" />
            </button>
          ) : null}
          <Composer
            value={input}
            onChange={setInput}
            onSend={() => send(input)}
            onStop={() => abortRef.current?.abort()}
            streaming={Boolean(stream)}
            disabled={false}
            placeholder={quickPlaceholder}
          />
        </div>
      </div>
    </ScreenSection>
  );
}
