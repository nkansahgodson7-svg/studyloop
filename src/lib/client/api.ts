export interface ApiError extends Error {
  status: number;
  code?: string;
}

/** Takes a response the page's HTML started fetching (see EarlyFetch); each one is used once. */
function takeEarly(url: string): Promise<Response> | undefined {
  if (typeof window === "undefined") return undefined;
  const store = (window as { __slEarly?: Record<string, Promise<Response>> }).__slEarly;
  const early = store?.[url];
  if (early) delete store[url];
  return early;
}

/** Last list each tab loaded, so reopening a tab paints it at once while it refreshes. Cleared on login/logout. */
export const lastSeen = new Map<string, unknown>();

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const early = init ? undefined : takeEarly(url);
  const res = await (early ?? fetch(url, {
    ...init,
    headers: { accept: "application/json", ...((init?.headers ?? {}) as Record<string, string>) }
  }));
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    let code: string | undefined;
    try {
      const body = (await res.json()) as { error?: string; code?: string };
      if (body?.error) message = body.error;
      code = body?.code;
    } catch {
      // Non-JSON error bodies fall back to the generic message.
    }
    throw Object.assign(new Error(message), { status: res.status, code }) as ApiError;
  }
  return (await res.json()) as T;
}

/** Where an auth failure should send the user, if anywhere. */
export function authRedirectFor(
  error: unknown
): "/login" | "/account-disabled" | "/change-password" | null {
  const status = (error as { status?: number }).status;
  if (status === 403 && (error as { code?: string }).code === "account_disabled") {
    return "/account-disabled";
  }
  if (status === 403 && (error as { code?: string }).code === "password_change_required") {
    return "/change-password";
  }
  return status === 401 ? "/login" : null;
}

export interface Notebook {
  id: number;
  title: string;
  createdAt: string;
}

export interface SourceRow {
  id: number;
  title: string;
  kind: string;
  createdAt: string;
}

export interface CardRow {
  id: number;
  notebookId?: number;
  sourceId?: number | null;
  batchId?: number | null;
  batchCreatedAt?: string | null;
  batchSourceSummary?: string | null;
  front: string;
  back: string;
  createdAt: string;
  generatedAt?: string | null;
  due: string;
  state: number;
  stability?: number;
}

export interface NotebookView {
  notebook: Notebook;
  sources: number;
  cards: number;
  due: number;
  lastQuiz?: { examId: number; score: number; at: string } | null;
}

