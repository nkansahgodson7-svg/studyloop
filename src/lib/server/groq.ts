/**
 * Shared Groq settings and error handling. The free tier allows 1,000 requests
 * and 8,000 tokens per minute, so a rate-limited request should tell the user
 * to wait instead of looking like a broken key.
 */

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
/** A study guide written as an artifact may legitimately run longer than a chat answer. */
export const DEFAULT_CHAT_MAX_TOKENS = 3000;
export const DEFAULT_ARTIFACT_MAX_TOKENS = 6000;
/** Wait at most this long before retrying a rate-limited request once. */
export const MAX_RETRY_WAIT_SECONDS = 15;

export function groqModel(): string {
  return process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
}

/** Quiz generation uses the same key, but can be pinned to a cheaper model. */
export function groqQuizModel(): string {
  return process.env.GROQ_QUIZ_MODEL?.trim() || groqModel();
}

export function isGptOss(model: string): boolean {
  return model.includes('gpt-oss');
}

/** `retry-after` is seconds in Groq's responses; tolerate an HTTP date too. */
export function retryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds);
  }
  const date = Date.parse(header);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

export interface LlmRequestError extends Error {
  code?: string;
  retryAfterSeconds?: number;
}

/**
 * Provider errors all look alike to callers otherwise. Groq uses 413 (not 429)
 * when a request would exceed the per-minute token budget, and includes a
 * `retry-after` telling you when it fits.
 */
export function llmRequestError(status: number, retryAfter: number | null): LlmRequestError {
  const wait =
    retryAfter != null && retryAfter > 0
      ? ` Try again in ${retryAfter} ${retryAfter === 1 ? 'second' : 'seconds'}.`
      : ' Try again in a moment.';
  const message =
    status === 413 || status === 429
      ? `The AI is busy on its free plan.${wait}`
      : status === 401 || status === 403
        ? 'The AI provider rejected the API key. Add a valid key in Settings.'
        : `The AI provider returned an error (${status}).${wait}`;
  return Object.assign(new Error(message), {
    code: 'LLM_ERROR',
    retryAfterSeconds: retryAfter ?? undefined
  });
}

/** True for responses that may succeed after the token bucket refills. */
export function isRateLimitedStatus(status: number): boolean {
  return status === 413 || status === 429;
}

export async function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException('aborted', 'AbortError');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      reject(new DOMException('aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** One retry for a rate-limited response, when the provider says it is soon. */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  signal?: AbortSignal
): Promise<Response> {
  let res = await fetch(url, init);
  if (!isRateLimitedStatus(res.status)) {
    return res;
  }
  const retryAfter = retryAfterSeconds(res.headers.get('retry-after'));
  if (retryAfter == null || retryAfter > MAX_RETRY_WAIT_SECONDS) {
    return res;
  }
  // Drain the failed body so the connection can be reused before waiting.
  await res.text().catch(() => undefined);
  await delay(retryAfter * 1000, signal);
  res = await fetch(url, init);
  return res;
}
