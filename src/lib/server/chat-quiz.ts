import type { Client } from '@libsql/client';
import { listSources } from './ingest/ingest';
import {
  createMessage,
  DEFAULT_TITLE,
  touchConversation,
  type ChatMessageRow,
  type ConversationRow
} from './conversations';
import { generateQuizRecord, type QuizGenerateDeps } from './quiz-generate';
import { QUIZ_GENERATE_LIMIT, rateLimitResponse } from './ratelimit';
import type { QuizKind } from '../quiz';

/** Short enough to answer inside a chat, broad enough to test recall. */
export const INLINE_QUIZ_COUNT = 5;
export const INLINE_QUIZ_TYPES: QuizKind[] = ['mcq', 'multi', 'truefalse', 'fillin'];

export interface QuizTurnContext {
  conversation: ConversationRow;
  userMessage: ChatMessageRow;
  userId: number;
  apiKey: string;
}

export interface QuizTurnDeps {
  quiz?: Partial<QuizGenerateDeps>;
  /** Titles the conversation after the first quiz turn, like a chat answer. */
  genTitle?: (
    db: Client,
    conversation: ConversationRow,
    apiKey: string,
    userId: number
  ) => Promise<void>;
}

/** "Quiz me", "test me", "give me a quick quiz" and the like. */
const QUIZ_REQUEST_RE =
  /\b(?:quiz me|test me|test my (?:understanding|knowledge)|(?:give|make|create|generate) (?:me )?(?:a |another )?(?:short |quick |small |practice )?(?:quiz|test))\b/i;

/** "Quiz me on this" is an imperative, not a question to answer in prose. */
export function wantsQuiz(question: string): boolean {
  return QUIZ_REQUEST_RE.test(question);
}

const EMPTY_FOCUS = new Set([
  '',
  'this',
  'that',
  'it',
  'these',
  'this material',
  'this notebook',
  'the material',
  'my sources',
  'the sources'
]);

/**
 * The part after "quiz me on/about" is a focus instruction for the generator.
 * "Quiz me on this" has no focus, so it falls back to the whole notebook.
 */
export function quizFocus(question: string): string {
  const match = QUIZ_REQUEST_RE.exec(question);
  const after = match ? question.slice(match.index + match[0].length) : question;
  const focus = after
    .replace(/^\s*(?:on|about|over|from)\s+/i, '')
    .replace(/[.!?]+\s*$/, '')
    .trim();
  return EMPTY_FOCUS.has(focus.toLowerCase()) ? '' : focus.slice(0, 1000);
}

/** Messages back that already hold a quiz suppress an automatic one. */
export const AUTO_QUIZ_COOLDOWN_MESSAGES = 6;

/**
 * "Quiz me" with no topic means "on what we just went over": the headings and
 * questions of the recent turns, so the quiz follows the chat rather than
 * sampling the whole notebook.
 */
export async function recentChatFocus(db: Client, conversationId: number, beforeId: number): Promise<string> {
  const result = await db.execute({
    sql: `SELECT role, content FROM chat_messages
          WHERE conversation_id = ? AND id < ? AND quiz_exam_id IS NULL
          ORDER BY id DESC LIMIT 4`,
    args: [conversationId, beforeId]
  });
  const topics: string[] = [];
  for (const row of result.rows) {
    const content = String(row['content']);
    if (row['role'] === 'assistant') {
      for (const line of content.split('\n')) {
        const heading = /^#{1,4}\s+(.+)$/.exec(line.trim());
        if (heading) topics.push(heading[1]!.replace(/[*_`]/g, '').trim());
      }
    } else if (!wantsQuiz(content)) {
      topics.push(content.replace(/\s+/g, ' ').trim().slice(0, 160));
    }
  }
  const unique = [...new Set(topics.filter((topic) => topic.length > 0))];
  if (unique.length === 0) return '';
  return `What this chat just covered: ${unique.join('; ')}`.slice(0, 600);
}

/** True when one of the last few messages already carries a quiz. */
export async function quizRecently(db: Client, conversationId: number): Promise<boolean> {
  const result = await db.execute({
    sql: `SELECT quiz_exam_id FROM chat_messages WHERE conversation_id = ?
          ORDER BY id DESC LIMIT ?`,
    args: [conversationId, AUTO_QUIZ_COOLDOWN_MESSAGES]
  });
  return result.rows.some((row) => row['quiz_exam_id'] != null);
}

export interface InlineQuizInput {
  conversation: ConversationRow;
  userId: number;
  apiKey: string;
  focus: string;
  /** The assistant line that introduces the quiz card. */
  intro: (count: number) => string;
}

export type InlineQuizResult =
  | { ok: true; message: ChatMessageRow; examId: number }
  | { ok: false; status: number; error: string; code?: string; retryAfter?: string | null };

/** Writes a short quiz from the notebook and posts it as an assistant message. */
export async function writeInlineQuiz(
  db: Client,
  req: Request,
  input: InlineQuizInput,
  send: (payload: Record<string, unknown>) => void,
  deps: QuizTurnDeps = {}
): Promise<InlineQuizResult | null> {
  const limited = await rateLimitResponse(db, `quiz-generate:${input.userId}`, QUIZ_GENERATE_LIMIT);
  if (limited) {
    return {
      ok: false,
      status: 429,
      error: 'too many requests — try again later',
      retryAfter: limited.headers.get('retry-after')
    };
  }
  const sources = await listSources(db, input.conversation.notebookId);
  if (sources.length === 0) {
    return { ok: false, status: 400, error: 'add a source to this notebook to get a quiz' };
  }
  const outcome = await generateQuizRecord(
    db,
    input.userId,
    input.conversation.notebookId,
    {
      selections: sources.map((source) => ({ sourceId: source.id })),
      types: INLINE_QUIZ_TYPES,
      count: INLINE_QUIZ_COUNT,
      timerMinutes: null,
      focus: input.focus,
      titlePrefix: 'Quick quiz'
    },
    {
      ...deps.quiz,
      resolveLlmKey: async () => input.apiKey,
      onEvent: (event) => {
        if (event.type === 'prepared') {
          send({ type: 'quiz_progress', written: 0, total: event.total });
        } else if (event.type === 'progress') {
          send({ type: 'quiz_progress', written: event.written, total: event.total });
        }
      }
    }
  );
  if (!outcome.ok) return outcome;
  // A stopped request should not leave a half-answer in the thread.
  if (req.signal?.aborted) return null;
  const message = await createMessage(db, input.conversation.id, {
    role: 'assistant',
    content: input.intro(outcome.payload.generated),
    quizExamId: outcome.payload.exam.id
  });
  await touchConversation(db, input.conversation.id);
  return { ok: true, message, examId: outcome.payload.exam.id };
}

function sseFrame(payload: Record<string, unknown>): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/**
 * Streams a quiz turn: persist the question, write 5 objective questions, then
 * attach the exam to a new assistant message so the chat can render it inline.
 */
export async function answerQuizTurn(
  db: Client,
  req: Request,
  ctx: QuizTurnContext,
  deps: QuizTurnDeps = {}
): Promise<Response> {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (payload: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(sseFrame(payload)));
        } catch {
          closed = true;
        }
      };

      try {
        send({
          type: 'start',
          userMessageId: ctx.userMessage.id,
          conversationId: ctx.conversation.id
        });

        const asked = quizFocus(ctx.userMessage.content);
        const focus =
          asked || (await recentChatFocus(db, ctx.conversation.id, ctx.userMessage.id));
        const result = await writeInlineQuiz(
          db,
          req,
          {
            conversation: ctx.conversation,
            userId: ctx.userId,
            apiKey: ctx.apiKey,
            focus,
            intro: (count) =>
              `Here's a ${count}-question quiz on this. Answer it below — it's saved in the Quiz tab too.`
          },
          send,
          deps
        );
        if (!result) return;
        if (!result.ok) {
          send({
            type: 'error',
            status: result.status,
            error:
              result.code === 'GENERATION_INVALID'
                ? "Couldn't write a quiz from your sources this time. Try again."
                : result.error,
            code: result.code,
            retryable: true,
            retryAfter: result.retryAfter,
            userMessageId: ctx.userMessage.id
          });
          return;
        }
        send({
          type: 'done',
          messageId: result.message.id,
          createdAt: result.message.createdAt,
          quizExamId: result.examId
        });

        if (ctx.conversation.title === DEFAULT_TITLE && ctx.conversation.titleSource === 'auto') {
          void deps.genTitle?.(db, ctx.conversation, ctx.apiKey, ctx.userId).catch(() => undefined);
        }
      } catch (error) {
        console.error('chat quiz generation failed', error);
        send({
          type: 'error',
          error: 'generation failed',
          retryable: true,
          userMessageId: ctx.userMessage.id,
          code: 'GENERATION_FAILED'
        });
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed by the runtime
          }
        }
      }
    }
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive'
    }
  });
}

/**
 * Returns a quiz stream when the message asks for a quiz and the notebook has
 * sources to write one from; null leaves the turn to the normal answer path.
 */
export async function maybeQuizTurn(
  db: Client,
  req: Request,
  ctx: QuizTurnContext,
  deps: QuizTurnDeps = {}
): Promise<Response | null> {
  if (!wantsQuiz(ctx.userMessage.content)) return null;
  const sources = await listSources(db, ctx.conversation.notebookId);
  if (sources.length === 0) return null;
  return answerQuizTurn(db, req, ctx, deps);
}
