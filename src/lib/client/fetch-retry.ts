export interface FetchRetryError extends Error {
  /** HTTP status, absent when the request never reached the server. */
  status?: number;
  code?: string;
  /** Whether another attempt could plausibly succeed. */
  retryable: boolean;
  /** True when this attempt was aborted by the per-request timeout. */
  timedOut: boolean;
}

export interface FetchRetryOptions {
  /** Total attempts, including the first. Defaults to 3. */
  attempts?: number;
  /** Timeout for each individual attempt. Defaults to 15s. */
  timeoutMs?: number;
  /** First backoff delay; doubles after each failed attempt. Defaults to 400ms. */
  baseDelayMs?: number;
}

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_BASE_DELAY_MS = 400;

function requestError(
  message: string,
  options: { status?: number; code?: string; retryable: boolean; timedOut?: boolean }
): FetchRetryError {
  return Object.assign(new Error(message), {
    status: options.status,
    code: options.code,
    retryable: options.retryable,
    timedOut: options.timedOut ?? false
  });
}

function abortError(reason?: unknown): FetchRetryError {
  const message = reason instanceof Error && reason.message ? reason.message : "Request cancelled.";
  const error = requestError(message, { retryable: false });
  error.name = "AbortError";
  return error;
}

/** A friendly message for anything the retry helper can throw. */
export function requestErrorMessage(error: unknown, fallback: string): string {
  const failure = error as Partial<FetchRetryError>;
  if (failure.timedOut) {
    return "The server took too long to respond. Check your connection and try again.";
  }
  if (!failure.status) {
    if ((error as Error)?.name === "AbortError") return fallback;
    return "Couldn't reach the server. Check your connection and try again.";
  }
  if (failure.status >= 500) {
    return failure.message || "The server had a problem. Try again in a moment.";
  }
  return failure.message || fallback;
}

function delay(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal.reason));
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      finish();
      reject(abortError(signal?.reason));
    };
    const timer = setTimeout(() => {
      finish();
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchOnce(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const external = init.signal;
  let timedOut = false;

  if (external?.aborted) throw abortError(external.reason);
  const onAbort = () => controller.abort(external?.reason);
  external?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (external?.aborted) throw abortError(external.reason);
    if (timedOut) {
      throw requestError("The server took too long to respond.", {
        retryable: true,
        timedOut: true
      });
    }
    throw requestError("Couldn't reach the server.", { retryable: true });
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onAbort);
  }
}

async function readResponseError(res: Response): Promise<FetchRetryError> {
  let message = `Request failed: ${res.status}`;
  let code: string | undefined;
  try {
    const body = (await res.json()) as { error?: string; code?: string };
    if (body?.error) message = body.error;
    code = body?.code;
  } catch {
    // Non-JSON error bodies fall back to the status message.
  }
  if (res.status === 429) {
    const retryAfter = res.headers.get("retry-after");
    if (retryAfter) message = `Too many requests — try again in ${retryAfter}s.`;
  }
  return requestError(message, {
    status: res.status,
    code,
    // Only server faults are worth replaying automatically; 4xx means the
    // request itself is wrong and a retry would just fail again.
    retryable: res.status >= 500
  });
}

/**
 * `fetch` with a per-attempt timeout and short exponential backoff for
 * network failures and 5xx responses. Resolves with the successful `Response`;
 * throws a typed `FetchRetryError` once attempts are exhausted or the failure
 * is not retryable. Caller abort (`init.signal`) is honoured while waiting.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: FetchRetryOptions = {}
): Promise<Response> {
  const attempts = Math.max(1, options.attempts ?? DEFAULT_ATTEMPTS);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;

  let lastError: FetchRetryError | null = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (init.signal?.aborted) throw abortError(init.signal.reason);

    let res: Response;
    try {
      res = await fetchOnce(url, init, timeoutMs);
    } catch (error) {
      lastError = error as FetchRetryError;
      if (!lastError.retryable || attempt === attempts) throw lastError;
      await delay(baseDelayMs * 2 ** (attempt - 1), init.signal);
      continue;
    }

    if (res.ok) return res;

    lastError = await readResponseError(res);
    if (!lastError.retryable || attempt === attempts) throw lastError;
    await delay(baseDelayMs * 2 ** (attempt - 1), init.signal);
  }

  throw lastError ?? requestError("Request failed.", { retryable: false });
}

/** `fetchWithRetry` plus JSON decoding, with the same error contract. */
export async function fetchJsonWithRetry<T>(
  url: string,
  init: RequestInit = {},
  options: FetchRetryOptions = {}
): Promise<T> {
  const res = await fetchWithRetry(url, init, options);
  try {
    return (await res.json()) as T;
  } catch {
    throw requestError("The server sent an unexpected response. Try again.", {
      status: res.status,
      retryable: false
    });
  }
}
