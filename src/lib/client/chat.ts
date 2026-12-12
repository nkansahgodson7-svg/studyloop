import { getJson } from "./api";
import type { ArtifactKind } from "./artifacts";

export type Grounding = "sources" | "general" | "mixed";
export type MessageStatus = "complete" | "stopped" | "error";

export interface ChatSourceRef {
  sourceId: number;
  sourceTitle: string;
  ord: number;
  page: number | null;
  label: string;
}

export interface ChatConversation {
  id: number;
  notebookId: number;
  title: string;
  titleSource: "auto" | "user" | "fallback";
  createdAt: string;
  updatedAt: string;
  preview?: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  role: "user" | "assistant";
  content: string;
  grounding: Grounding | null;
  sources: ChatSourceRef[];
  status: MessageStatus;
  /** Set when this answer carries an inline quiz. */
  quizExamId: number | null;
  /** Set when this answer wrote or updated an artifact. */
  artifact?: {
    id: number;
    kind: ArtifactKind;
    title: string;
    version: number;
    preview: string;
  } | null;
  createdAt: string;
}

export interface ChatDetail {
  conversation: ChatConversation;
  messages: ChatMessage[];
  hasMore: boolean;
}

/**
 * The notebook screen lists chats and the chat drawer lists the same rows a
 * moment later. Keeping the last response per notebook means the drawer paints
 * instead of showing a spinner, and opening it costs no request when the list
 * is still warm. Mutations clear it so a new/renamed/deleted chat never sticks.
 */
const CONVERSATIONS_TTL_MS = 30_000;
const conversationsCache = new Map<number, { list: ChatConversation[]; at: number }>();
const conversationsInflight = new Map<number, Promise<ChatConversation[]>>();

export function cachedConversations(notebookId: number): ChatConversation[] | null {
  const entry = conversationsCache.get(notebookId);
  return entry && Date.now() - entry.at < CONVERSATIONS_TTL_MS ? entry.list : null;
}

function clearConversations(notebookId?: number): void {
  if (notebookId === undefined) {
    conversationsCache.clear();
    conversationsInflight.clear();
    return;
  }
  conversationsCache.delete(notebookId);
  conversationsInflight.delete(notebookId);
}

export async function loadConversations(
  notebookId: number,
  { force = false }: { force?: boolean } = {}
): Promise<ChatConversation[]> {
  if (!force) {
    const cached = cachedConversations(notebookId);
    if (cached) return cached;
    const pending = conversationsInflight.get(notebookId);
    if (pending) return pending;
  }
  const request = getJson<ChatConversation[]>(`/api/notebooks/${notebookId}/chats`)
    .then((list) => {
      conversationsCache.set(notebookId, { list, at: Date.now() });
      return list;
    })
    .finally(() => {
      if (conversationsInflight.get(notebookId) === request) {
        conversationsInflight.delete(notebookId);
      }
    });
  conversationsInflight.set(notebookId, request);
  return request;
}

export async function createConversation(notebookId: number): Promise<ChatConversation> {
  const conversation = await getJson<ChatConversation>(`/api/notebooks/${notebookId}/chats`, {
    method: "POST"
  });
  clearConversations(notebookId);
  return conversation;
}

export function loadConversation(
  chatId: number,
  before?: number
): Promise<ChatDetail> {
  const query = before != null ? `?before=${before}` : "";
  return getJson<ChatDetail>(`/api/chats/${chatId}${query}`);
}

export async function renameConversation(chatId: number, title: string): Promise<ChatConversation> {
  const updated = await getJson<ChatConversation>(`/api/chats/${chatId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title })
  });
  // The chat id alone does not identify its notebook; a full clear is cheap.
  clearConversations();
  return updated;
}

export async function deleteConversation(chatId: number): Promise<{ deleted: boolean }> {
  const result = await getJson<{ deleted: boolean }>(`/api/chats/${chatId}`, { method: "DELETE" });
  clearConversations();
  return result;
}

export class ChatRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly retryable: boolean;
  readonly userMessageId?: number;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      retryable?: boolean;
      userMessageId?: number;
      retryAfterSeconds?: number;
    } = {}
  ) {
    super(message);
    this.status = options.status ?? 0;
    this.code = options.code;
    this.retryable = options.retryable ?? true;
    this.userMessageId = options.userMessageId;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export interface StreamHandlers {
  onStart?: (userMessageId: number) => void;
  onGrounding?: (label: Grounding, sources: ChatSourceRef[]) => void;
  onDelta?: (text: string) => void;
  onDone?: (messageId: number, createdAt: string) => void;
  /** Real question counts from an inline quiz turn. */
  onQuizProgress?: (written: number, total: number) => void;
  /** A quiz the tutor chose to attach could not be written; the answer stands. */
  onQuizSkipped?: () => void;
  /** The reply writes an artifact; its document arrives as artifact deltas. */
  onArtifactStart?: (artifact: { id: number | null; kind: ArtifactKind; title: string }) => void;
  onArtifactDelta?: (text: string) => void;
}

/**
 * Posts a turn and consumes the SSE stream. Aborting `signal` is not an error:
 * the server persists whatever it produced with status "stopped".
 */
export async function streamTurn(
  url: string,
  init: { method: "POST"; body?: string },
  handlers: StreamHandlers,
  signal: AbortSignal
): Promise<void> {
  const res = await fetch(url, {
    method: init.method,
    headers: { "content-type": "application/json" },
    body: init.body,
    signal
  });

  if (!res.ok || !res.body) {
    let message = `Chat failed (${res.status})`;
    let code: string | undefined;
    let userMessageId: number | undefined;
    try {
      const body = (await res.json()) as {
        error?: string;
        code?: string;
        userMessageId?: number;
      };
      if (body?.error) message = body.error;
      code = body?.code;
      userMessageId = body?.userMessageId;
    } catch {
      // Non-JSON errors keep the generic message.
    }
    const retryAfterHeader = Number(res.headers.get("retry-after"));
    throw new ChatRequestError(message, {
      status: res.status,
      code,
      userMessageId,
      retryAfterSeconds:
        Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? retryAfterHeader
          : undefined
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separator = buffer.indexOf("\n\n");
    while (separator >= 0) {
      const frame = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      separator = buffer.indexOf("\n\n");
      if (!frame.startsWith("data: ")) continue;
      let parsed: {
        type?: string;
        text?: string;
        label?: Grounding;
        sources?: ChatSourceRef[];
        messageId?: number;
        createdAt?: string;
        userMessageId?: number;
        written?: number;
        total?: number;
        quizExamId?: number;
        artifactId?: number | null;
        kind?: ArtifactKind;
        title?: string;
        error?: string;
        code?: string;
        retryable?: boolean;
        retryAfterSeconds?: number;
      };
      try {
        parsed = JSON.parse(frame.slice("data: ".length).trim()) as typeof parsed;
      } catch {
        continue;
      }
      if (parsed.type === "start" && typeof parsed.userMessageId === "number") {
        handlers.onStart?.(parsed.userMessageId);
      } else if (parsed.type === "grounding" && parsed.label) {
        handlers.onGrounding?.(parsed.label, parsed.sources ?? []);
      } else if (parsed.type === "delta" && typeof parsed.text === "string") {
        handlers.onDelta?.(parsed.text);
      } else if (parsed.type === "quiz_progress" && typeof parsed.total === "number") {
        handlers.onQuizProgress?.(parsed.written ?? 0, parsed.total);
      } else if (parsed.type === "artifact_start" && parsed.kind) {
        handlers.onArtifactStart?.({
          id: parsed.artifactId ?? null,
          kind: parsed.kind,
          title: parsed.title ?? ""
        });
      } else if (parsed.type === "artifact_delta" && typeof parsed.text === "string") {
        handlers.onArtifactDelta?.(parsed.text);
      } else if (parsed.type === "quiz_skipped") {
        handlers.onQuizSkipped?.();
      } else if (parsed.type === "done" && typeof parsed.messageId === "number") {
        handlers.onDone?.(parsed.messageId, parsed.createdAt ?? new Date().toISOString());
      } else if (parsed.type === "error") {
        throw new ChatRequestError(parsed.error ?? "generation failed", {
          status: 502,
          code: parsed.code,
          retryable: parsed.retryable ?? true,
          userMessageId: parsed.userMessageId,
          retryAfterSeconds:
            typeof parsed.retryAfterSeconds === "number" ? parsed.retryAfterSeconds : undefined
        });
      }
    }
  }
}

export function sendQuestion(
  chatId: number,
  question: string,
  handlers: StreamHandlers,
  signal: AbortSignal
): Promise<void> {
  return streamTurn(
    `/api/chats/${chatId}/messages`,
    { method: "POST", body: JSON.stringify({ question }) },
    handlers,
    signal
  );
}

export function regenerateAnswer(
  chatId: number,
  messageId: number,
  handlers: StreamHandlers,
  signal: AbortSignal
): Promise<void> {
  return streamTurn(
    `/api/chats/${chatId}/messages/${messageId}/regenerate`,
    { method: "POST" },
    handlers,
    signal
  );
}

export function retryQuestion(
  chatId: number,
  messageId: number,
  handlers: StreamHandlers,
  signal: AbortSignal
): Promise<void> {
  return streamTurn(
    `/api/chats/${chatId}/messages/${messageId}/retry`,
    { method: "POST" },
    handlers,
    signal
  );
}

export function editQuestion(
  chatId: number,
  messageId: number,
  content: string,
  handlers: StreamHandlers,
  signal: AbortSignal
): Promise<void> {
  return streamTurn(
    `/api/chats/${chatId}/messages/${messageId}/edit`,
    { method: "POST", body: JSON.stringify({ question: content }) },
    handlers,
    signal
  );
}
