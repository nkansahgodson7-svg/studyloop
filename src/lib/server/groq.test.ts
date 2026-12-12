// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GROQ_MODEL,
  fetchWithRetry,
  groqModel,
  groqQuizModel,
  isGptOss,
  llmRequestError,
  retryAfterSeconds
} from './groq';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GROQ_MODEL;
  delete process.env.GROQ_QUIZ_MODEL;
});

describe('groq config', () => {
  it('defaults to the model the rest of the app and spec use', () => {
    expect(groqModel()).toBe(DEFAULT_GROQ_MODEL);
    expect(DEFAULT_GROQ_MODEL).toBe('openai/gpt-oss-20b');
  });

  it('honours GROQ_MODEL and GROQ_QUIZ_MODEL', () => {
    process.env.GROQ_MODEL = 'openai/gpt-oss-120b';
    expect(groqModel()).toBe('openai/gpt-oss-120b');
    expect(groqQuizModel()).toBe('openai/gpt-oss-120b');
    process.env.GROQ_QUIZ_MODEL = 'qwen/qwen3.6-27b';
    expect(groqQuizModel()).toBe('qwen/qwen3.6-27b');
  });

  it('recognises gpt-oss models', () => {
    expect(isGptOss('openai/gpt-oss-20b')).toBe(true);
    expect(isGptOss('qwen/qwen3.6-27b')).toBe(false);
  });
});

describe('retry-after', () => {
  it('parses seconds and HTTP dates', () => {
    expect(retryAfterSeconds('12')).toBe(12);
    expect(retryAfterSeconds('0')).toBe(0);
    expect(retryAfterSeconds(null)).toBeNull();
    expect(retryAfterSeconds('soon')).toBeNull();
    const date = new Date(Date.now() + 5000).toUTCString();
    const parsed = retryAfterSeconds(date);
    expect(parsed).not.toBeNull();
    expect(parsed!).toBeGreaterThanOrEqual(4);
    expect(parsed!).toBeLessThanOrEqual(5);
  });
});

describe('provider errors', () => {
  it('turns a 413 into a wait message instead of a key warning', () => {
    const error = llmRequestError(413, 38);
    expect(error.code).toBe('LLM_ERROR');
    expect(error.retryAfterSeconds).toBe(38);
    expect(error.message).toContain('busy');
    expect(error.message).toContain('38 seconds');
    expect(error.message).not.toContain('API key');
  });

  it('turns a 429 without a header into a short wait', () => {
    const error = llmRequestError(429, null);
    expect(error.message).toContain('Try again in a moment');
    expect(error.retryAfterSeconds).toBeUndefined();
  });

  it('only suggests checking the key for auth failures', () => {
    expect(llmRequestError(401, null).message).toContain('API key');
    expect(llmRequestError(401, null).message).not.toContain('busy');
    expect(llmRequestError(500, null).message).toContain('error (500)');
  });
});

describe('fetchWithRetry', () => {
  const url = 'https://api.groq.com/openai/v1/chat/completions';
  const init: RequestInit = { method: 'POST', body: '{}' };

  it('retries once after a short rate-limit wait', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('too large', { status: 413, headers: { 'retry-after': '0' } }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchWithRetry(url, init);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry when the wait is too long or the status is permanent', async () => {
    const tooLong = vi.fn().mockResolvedValue(
      new Response('later', { status: 429, headers: { 'retry-after': '60' } })
    );
    vi.stubGlobal('fetch', tooLong);
    expect((await fetchWithRetry(url, init)).status).toBe(429);
    expect(tooLong).toHaveBeenCalledTimes(1);

    const badRequest = vi.fn().mockResolvedValue(new Response('bad', { status: 400 }));
    vi.stubGlobal('fetch', badRequest);
    expect((await fetchWithRetry(url, init)).status).toBe(400);
    expect(badRequest).toHaveBeenCalledTimes(1);
  });
});
