// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from './crypto';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createNotebook } from './notebooks';
import { createSession, createUser } from './repo';
import {
  messageEdit,
  messagePost,
  messageRegenerate,
  messageRetry,
  maxTokensFor,
  parseControlLine,
  resolveLlmKey,
  HISTORY_MESSAGE_TOKENS,
  type ChatDeps,
  type PromptExcerpt
} from './chat';
import {
  createConversation,
  createMessage,
  deleteMessagesAfter,
  historyForPrompt,
  listMessages
} from './conversations';
import { getArtifactVersion, listArtifacts, listArtifactVersions } from './artifacts';
import { ingestTextSource } from './ingest/ingest';
import { listQuizExams, listQuizItems } from './quiz';
import { quizFocus, wantsQuiz } from './chat-quiz';

function makeRequest(
  url: string,
  body: string | null,
  token: string | null,
  signal?: AbortSignal
): Request {
  return new Request(url, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      ...(token ? { cookie: `sl_session=${token}` } : {})
    },
    body: body ?? undefined
  });
}

async function readSse(res: Response): Promise<Array<Record<string, unknown>>> {
  const raw = await res.text();
  return raw
    .split('\n\n')
    .filter((frame) => frame.startsWith('data: '))
    .map((frame) => JSON.parse(frame.slice('data: '.length)) as Record<string, unknown>);
}

function iterOf(chunks: string[]): AsyncIterable<string> {
  return (async function* () {
    for (const chunk of chunks) yield chunk;
  })();
}

function streamOf(chunks: string[]): ChatDeps['completeStream'] {
  return () => iterOf(chunks);
}

function inlineQuizBatch(): unknown[] {
  return [
    {
      kind: 'mcq',
      topic: 'Respiration',
      prompt: 'Where does glycolysis happen?',
      options: ['Cytoplasm', 'Nucleus', 'Mitochondrion'],
      correctIndex: 0,
      explanation: 'Glycolysis is cytosolic.'
    },
    {
      kind: 'mcq',
      topic: 'Respiration',
      prompt: 'Which molecule accepts electrons at the end of the chain?',
      options: ['Oxygen', 'Glucose', 'ATP'],
      correctIndex: 0,
      explanation: 'Oxygen is the terminal acceptor.'
    },
    {
      kind: 'multi',
      topic: 'Respiration',
      prompt: 'Select the products of the citric acid cycle.',
      options: ['NADH', 'FADH2', 'Pyruvate', 'ATP'],
      correctIndexes: [0, 1, 3],
      explanation: 'The cycle yields reducing equivalents and ATP.'
    },
    {
      kind: 'truefalse',
      topic: 'Respiration',
      prompt: 'Fermentation requires oxygen.',
      answer: false,
      explanation: 'It regenerates NAD+ without oxygen.'
    },
    {
      kind: 'fillin',
      topic: 'Respiration',
      prompt: 'ATP synthase uses a proton ____ to make ATP.',
      accepted: ['gradient'],
      explanation: 'Chemiosmosis couples the gradient to ATP production.'
    }
  ];
}

describe('chat conversations', () => {
  let db: Client;
  let userId: number;
  let token: string;
  let notebookId: number;
  let foreignToken: string;
  let chatId: number;

  const searchHit = {
    id: 11,
    sourceId: 0,
    ord: 0,
    text: 'Mitochondria produce ATP through oxidative phosphorylations.',
    page: null,
    rank: 0.5
  };

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-chat-')), 'chat.db'));
    await applySchema(db);
    const user = await createUser(db, {
      email: 'chat@x.local',
      passwordHash: await hashPassword('p'),
      role: 'user'
    });
    userId = user.id;
    token = await createSession(db, userId);
    notebookId = (await createNotebook(db, userId, 'Chat notebook')).id;
    await ingestTextSource(db, {
      notebookId,
      title: 'Cell Biology Notes',
      text: 'Mitochondria produce ATP through oxidative phosphorylations. The inner membrane folds are called cristae.'
    });
    chatId = (await createConversation(db, notebookId)).id;
    const other = await createUser(db, {
      email: 'other@x.local',
      passwordHash: await hashPassword('p'),
      role: 'user'
    });
    foreignToken = await createSession(db, other.id);
  });

  afterAll(async () => {
    await db.close();
  });

  it('recognises quiz asks and keeps just the subject as focus', () => {
    expect(wantsQuiz('Quiz me on this')).toBe(true);
    expect(wantsQuiz('Can you quiz me on chapter 3?')).toBe(true);
    expect(wantsQuiz('Explain cellular respiration')).toBe(false);
    expect(wantsQuiz('Test me on enzymes')).toBe(true);
    expect(wantsQuiz('Give me a quick quiz')).toBe(true);
    expect(wantsQuiz('What is a test statistic?')).toBe(false);
    expect(quizFocus('Test me on enzymes')).toBe('enzymes');
    expect(quizFocus('Quiz me on this')).toBe('');
    expect(quizFocus('Quiz me on the Calvin cycle')).toBe('the Calvin cycle');
    expect(quizFocus('Can you quiz me about enzymes?')).toBe('enzymes');
  });

  it('has no key when nothing is configured', async () => {
    const savedEnv = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    const key = await resolveLlmKey(db, userId);
    expect(key).toBeNull();
    if (savedEnv !== undefined) process.env.GROQ_API_KEY = savedEnv;
  });

  it('resolves the env default when the user has no BYO key', async () => {
    const savedEnv = process.env.GROQ_API_KEY;
    process.env.GROQ_API_KEY = 'env-default-key';
    try {
      expect(await resolveLlmKey(db, userId)).toBe('env-default-key');
    } finally {
      if (savedEnv === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = savedEnv;
    }
  });

  it('streams a grounded answer, labels it, and persists the turn', async () => {
    const sources = await db.execute({
      sql: 'SELECT id FROM sources WHERE notebook_id = ? ORDER BY id',
      args: [notebookId]
    });
    const sourceId = Number(sources.rows[0]!['id']);
    const seen: { apiKey: string; system: string; excerpt?: PromptExcerpt }[] = [];
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${chatId}/messages`,
        JSON.stringify({ question: 'How do mitochondria produce ATP?' }),
        token
      ),
      String(chatId),
      {
        search: async (_db, _notebookId, query, k) => {
          expect(query).toBe('How do mitochondria produce ATP?');
          expect(k).toBe(5);
          return [
            { ...searchHit, sourceId },
            {
              ...searchHit,
              id: 12,
              sourceId,
              ord: 1,
              text: 'The inner membrane folds are called cristae.'
            }
          ];
        },
        resolveLlmKey: async () => 'test-key',
        completeStream: (apiKey, system) => {
          seen.push({ apiKey, system });
          return (async function* () {
            yield '[[grounding:sources]] [[used:1]]\n';
            yield 'Mitochondria produce ATP ';
            yield 'through cristae folds.';
          })();
        },
        genTitle: async () => undefined
      }
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    const frames = await readSse(res);

    expect(frames[0]).toMatchObject({ type: 'start' });
    const grounding = frames.find((frame) => frame.type === 'grounding');
    expect(grounding).toMatchObject({ label: 'sources' });
    const usedRefs = grounding?.['sources'] as
      | Array<{ sourceTitle: string; label: string }>
      | undefined;
    expect(usedRefs).toHaveLength(1);
    expect(usedRefs?.[0]).toMatchObject({
      sourceTitle: 'Cell Biology Notes',
      label: 'chunk 1'
    });

    const text = frames
      .filter((frame) => frame.type === 'delta')
      .map((frame) => frame.text)
      .join('');
    expect(text).toBe('Mitochondria produce ATP through cristae folds.');
    // The control line must never leak into the visible answer.
    expect(text).not.toContain('[[grounding');
    expect(frames.some((frame) => frame.type === 'done')).toBe(true);

    expect(seen).toHaveLength(1);
    expect(seen[0]!.apiKey).toBe('test-key');
    expect(seen[0]!.system).toContain('cristae');

    const page = await listMessages(db, chatId);
    expect(page.messages).toHaveLength(2);
    expect(page.messages[0]).toMatchObject({
      role: 'user',
      content: 'How do mitochondria produce ATP?'
    });
    expect(page.messages[1]).toMatchObject({
      role: 'assistant',
      grounding: 'sources',
      status: 'complete'
    });
    expect(page.messages[1]!.sources).toHaveLength(1);
  });

  it('sends the previous turns as context', async () => {
    let seenMessages: Array<{ role: string; content: string }> = [];
    const res = await messagePost(
      db,
      makeRequest(`http://x/api/chats/${chatId}/messages`, JSON.stringify({ question: 'And the folds?' }), token),
      String(chatId),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',        completeStream: (_apiKey, _system, messages) => {
          seenMessages = messages;
          return iterOf(['[[grounding:general]] [[used:]]\n', 'They are cristae.']);
        },
        genTitle: async () => undefined
      }
    );
    await readSse(res);
    expect(seenMessages.length).toBe(3);
    expect(seenMessages[0]!.role).toBe('user');
    expect(seenMessages[0]!.content).toContain('How do mitochondria produce ATP?');
    expect(seenMessages[1]!.role).toBe('assistant');
    expect(seenMessages[2]).toMatchObject({ role: 'user', content: 'And the folds?' });
  });

  it('remembers two user messages ago in the same conversation', async () => {
    const conversation = await createConversation(db, notebookId);
    await createMessage(db, conversation.id, { role: 'user', content: 'What is ATP?' });
    await createMessage(db, conversation.id, { role: 'assistant', content: 'The cell energy carrier.' });
    await createMessage(db, conversation.id, { role: 'user', content: 'Where is it made?' });
    await createMessage(db, conversation.id, { role: 'assistant', content: 'Mostly in mitochondria.' });

    let seenMessages: Array<{ role: string; content: string }> = [];
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${conversation.id}/messages`,
        JSON.stringify({ question: 'Why is it important?' }),
        token
      ),
      String(conversation.id),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: (_apiKey, _system, messages) => {
          seenMessages = messages;
          return iterOf(['[[grounding:general]] [[used:]]\n', 'It stores usable energy.']);
        },
        genTitle: async () => undefined
      }
    );
    await readSse(res);

    expect(seenMessages).toEqual([
      { role: 'user', content: 'What is ATP?' },
      { role: 'assistant', content: 'The cell energy carrier.' },
      { role: 'user', content: 'Where is it made?' },
      { role: 'assistant', content: 'Mostly in mitochondria.' },
      { role: 'user', content: 'Why is it important?' }
    ]);
  });

  it('clips an oversized newest turn instead of sending it whole', async () => {
    const conversation = (await createConversation(db, notebookId)).id;
    const long = 'x'.repeat(20_000);
    await createMessage(db, conversation, { role: 'user', content: 'Summarise respiration.' });
    await createMessage(db, conversation, { role: 'assistant', content: long });

    let seenMessages: Array<{ role: string; content: string }> = [];
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${conversation}/messages`,
        JSON.stringify({ question: 'And the folds?' }),
        token
      ),
      String(conversation),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: (_apiKey, _system, messages) => {
          seenMessages = messages;
          return iterOf(['[[grounding:general]] [[used:]]\n', 'Cristae.']);
        },
        genTitle: async () => undefined,
        memory: async () => []
      }
    );
    await readSse(res);

    const clipped = seenMessages.find((message) => message.role === 'assistant')!.content;
    expect(clipped.length).toBeLessThanOrEqual(HISTORY_MESSAGE_TOKENS * 4);
    expect(clipped.endsWith('[earlier part trimmed]')).toBe(true);
    expect(seenMessages.at(-1)).toEqual({ role: 'user', content: 'And the folds?' });
  });

  it('drops older turns once the token budget is spent', async () => {
    const conversation = (await createConversation(db, notebookId)).id;
    for (let i = 0; i < 4; i += 1) {
      await createMessage(db, conversation, {
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `${i} `.repeat(600).trim()
      });
    }
    const history = await historyForPrompt(db, conversation, null, 8, 500, 500);
    expect(history).toHaveLength(1);
    expect(history[0]!.content.length).toBeLessThanOrEqual(500 * 4);
  });

  it('sends excerpts once, in the system prompt', async () => {
    const conversation = (await createConversation(db, notebookId)).id;
    const excerpt = 'Chloroplasts carry out photosynthesis in plant cells.';
    let seenMessages: Array<{ role: string; content: string }> = [];
    let seenSystem = '';
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${conversation}/messages`,
        JSON.stringify({ question: 'Where does photosynthesis happen?' }),
        token
      ),
      String(conversation),
      {
        search: async () => [{ ...searchHit, id: 99, sourceId: 0, text: excerpt }],
        resolveLlmKey: async () => 'test-key',
        completeStream: (_apiKey, system, messages) => {
          seenSystem = system;
          seenMessages = messages;
          return iterOf(['[[grounding:sources]] [[used:1]]\n', 'In chloroplasts.']);
        },
        genTitle: async () => undefined,
        memory: async () => []
      }
    );
    await readSse(res);

    expect(seenSystem).toContain(excerpt);
    expect(seenMessages.at(-1)).toEqual({
      role: 'user',
      content: 'Where does photosynthesis happen?'
    });
    expect(seenMessages.some((message) => message.content.includes(excerpt))).toBe(false);
  });

  it('recalls relevant turns from earlier chats in the same notebook', async () => {
    const conversation = (await createConversation(db, notebookId)).id;
    let seenSystem = '';
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${conversation}/messages`,
        JSON.stringify({ question: 'What is the Krebs cycle?' }),
        token
      ),
      String(conversation),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: (_apiKey, system) => {
          seenSystem = system;
          return iterOf(['[[grounding:general]] [[used:]]\n', 'It makes NADH.']);
        },
        genTitle: async () => undefined,
        memory: async (_db, input) => {
          expect(input.notebookId).toBe(notebookId);
          expect(input.conversationId).toBe(conversation);
          return [
            {
              conversationTitle: 'Cell respiration',
              question: 'What does the Krebs cycle produce?',
              answer: 'NADH, FADH2 and a little ATP.'
            }
          ];
        }
      }
    );
    await readSse(res);

    expect(seenSystem).toContain('<prior_chats>');
    expect(seenSystem).toContain('What does the Krebs cycle produce?');
    expect(seenSystem).toContain('NADH, FADH2 and a little ATP.');
  });

  it('uses a longer output cap for artifact requests than for chat', () => {
    const chat = maxTokensFor('Explain oxidative phosphorylation.');
    const artifact = maxTokensFor('Make a study guide for cellular respiration.');
    expect(chat).toBeGreaterThan(0);
    expect(chat).toBeLessThan(artifact);
  });

  it('answers from general knowledge with an explicit label', async () => {
    const emptyChat = (await createConversation(db, notebookId)).id;
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${emptyChat}/messages`,
        JSON.stringify({ question: 'What is a derivative?' }),
        token
      ),
      String(emptyChat),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: streamOf(['[[grounding:general]] [[used:]]\n', 'A rate of change.']),
        genTitle: async () => undefined
      }
    );
    const frames = await readSse(res);
    expect(frames.find((frame) => frame.type === 'grounding')).toMatchObject({
      label: 'general',
      sources: []
    });
    const page = await listMessages(db, emptyChat);
    expect(page.messages[1]).toMatchObject({
      role: 'assistant',
      content: 'A rate of change.',
      grounding: 'general',
      sources: []
    });
  });

  it('stores a partial answer as stopped when the client aborts', async () => {
    const abortChat = (await createConversation(db, notebookId)).id;
    const controller = new AbortController();
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${abortChat}/messages`,
        JSON.stringify({ question: 'Explain ATP synthase' }),
        token,
        controller.signal
      ),
      String(abortChat),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: () =>
          (async function* () {
            yield '[[grounding:general]] [[used:]]\n';
            yield 'ATP synthase spins ';
            controller.abort();
            yield 'and never arrives.';
          })(),
        genTitle: async () => undefined
      }
    );
    await readSse(res);
    const page = await listMessages(db, abortChat);
    expect(page.messages).toHaveLength(2);
    expect(page.messages[1]).toMatchObject({
      role: 'assistant',
      content: 'ATP synthase spins ',
      status: 'stopped'
    });
  });

  it('regenerates an answer in place and drops older turns', async () => {
    const target = (await listMessages(db, chatId)).messages.at(-1)!;
    expect(target.role).toBe('assistant');
    const res = await messageRegenerate(
      db,
      makeRequest(`http://x/api/chats/${chatId}/messages/${target.id}/regenerate`, null, token),
      String(chatId),
      String(target.id),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: streamOf(['[[grounding:general]] [[used:]]\n', 'A fresher answer.']),
        genTitle: async () => undefined
      }
    );
    expect(res.status).toBe(200);
    await readSse(res);
    const page = await listMessages(db, chatId);
    const answers = page.messages.filter((message) => message.role === 'assistant');
    expect(answers).toHaveLength(2);
    expect(answers.at(-1)!.content).toBe('A fresher answer.');
    expect(page.messages.some((message) => message.id === target.id)).toBe(false);
  });

  it('edits a question, replaces what followed, and re-answers', async () => {
    const firstUser = (await listMessages(db, chatId)).messages.find((m) => m.role === 'user')!;
    const res = await messageEdit(
      db,
      makeRequest(
        `http://x/api/chats/${chatId}/messages/${firstUser.id}/edit`,
        JSON.stringify({ question: 'Where is ATP made?' }),
        token
      ),
      String(chatId),
      String(firstUser.id),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: streamOf(['[[grounding:general]] [[used:]]\n', 'In the mitochondria.']),
        genTitle: async () => undefined
      }
    );
    expect(res.status).toBe(200);
    await readSse(res);
    const page = await listMessages(db, chatId);
    expect(page.messages).toHaveLength(2);
    expect(page.messages[0]).toMatchObject({ role: 'user', content: 'Where is ATP made?' });
    expect(page.messages[1]).toMatchObject({ role: 'assistant', content: 'In the mitochondria.' });
  });

  it('retries a question that previously failed', async () => {
    const firstUser = (await listMessages(db, chatId)).messages[0]!;
    const res = await messageRetry(
      db,
      makeRequest(`http://x/api/chats/${chatId}/messages/${firstUser.id}/retry`, null, token),
      String(chatId),
      String(firstUser.id),
      {
        search: async () => [],
        resolveLlmKey: async () => 'test-key',
        completeStream: streamOf(['[[grounding:general]] [[used:]]\n', 'Second try.']),
        genTitle: async () => undefined
      }
    );
    expect(res.status).toBe(200);
    await readSse(res);
    const page = await listMessages(db, chatId);
    expect(page.messages).toHaveLength(2);
    expect(page.messages[1]).toMatchObject({ role: 'assistant', content: 'Second try.' });
  });

  it('answers 503 with a clear setup message when no key is configured', async () => {
    const res = await messagePost(
      db,
      makeRequest(`http://x/api/chats/${chatId}/messages`, JSON.stringify({ question: 'hello?' }), token),
      String(chatId),
      { resolveLlmKey: async () => null }
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error.toLowerCase()).toContain('key');
  });

  it('answers 400 for a blank or oversized question', async () => {
    const blank = await messagePost(
      db,
      makeRequest(`http://x/api/chats/${chatId}/messages`, JSON.stringify({ question: '   ' }), token),
      String(chatId)
    );
    expect(blank.status).toBe(400);
    const long = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${chatId}/messages`,
        JSON.stringify({ question: 'x'.repeat(2001) }),
        token
      ),
      String(chatId)
    );
    expect(long.status).toBe(400);
  });

  it('writes a quiz for "Quiz me" and links it to the chat answer', async () => {
    const quizChat = (await createConversation(db, notebookId, 'Quiz please')).id;
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${quizChat}/messages`,
        JSON.stringify({ question: 'Quiz me on cellular respiration' }),
        token
      ),
      String(quizChat),
      {
        resolveLlmKey: async () => 'test-key',
        quiz: { completeBatch: async () => JSON.stringify(inlineQuizBatch()) },
        genTitle: async () => undefined
      }
    );

    expect(res.status).toBe(200);
    const frames = await readSse(res);
    expect(frames[0]).toMatchObject({ type: 'start' });
    expect(frames.some((frame) => frame.type === 'quiz_progress')).toBe(true);
    const done = frames.find((frame) => frame.type === 'done') as
      | { quizExamId?: number }
      | undefined;
    expect(done?.quizExamId).toBeGreaterThan(0);

    const page = await listMessages(db, quizChat);
    expect(page.messages).toHaveLength(2);
    expect(page.messages[1]).toMatchObject({
      role: 'assistant',
      quizExamId: done?.quizExamId
    });
    expect(page.messages[1]!.content).toContain('quiz');

    const stored = await listQuizItems(db, done!.quizExamId!);
    expect(stored).toHaveLength(5);
    const exams = await listQuizExams(db, notebookId, userId);
    expect(exams.some((exam) => exam.id === done?.quizExamId)).toBe(true);
  });

  it('reads a quiz topic from the control line without leaking it', () => {
    expect(parseControlLine('[[grounding:sources]] [[used:1]] [[quiz:Matrix definiteness]]')).toMatchObject({
      label: 'sources',
      used: [1],
      quiz: 'Matrix definiteness'
    });
    expect(parseControlLine('[[grounding:general]] [[used:]]')?.quiz).toBeNull();
  });

  it('attaches a quiz after an answer when the tutor asks for one', async () => {
    const autoChat = (await createConversation(db, notebookId, 'Study guide')).id;
    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${autoChat}/messages`,
        JSON.stringify({ question: 'Make me a study guide on mitochondria' }),
        token
      ),
      String(autoChat),
      {
        resolveLlmKey: async () => 'test-key',
        search: async () => [{ ...searchHit, sourceId: 1 }],
        completeStream: streamOf([
          '[[grounding:sources]] [[used:1]]',
          ' [[quiz:Mitochondria and ATP]]\n',
          '## Mitochondria\nThey make ATP. A quick quiz follows.'
        ]),
        quiz: { completeBatch: async () => JSON.stringify(inlineQuizBatch()) },
        genTitle: async () => undefined
      }
    );
    const frames = await readSse(res);
    const text = frames
      .filter((frame) => frame.type === 'delta')
      .map((frame) => frame.text)
      .join('');
    expect(text).not.toContain('[[');
    expect(frames.some((frame) => frame.type === 'done')).toBe(true);
    const quizDone = frames.find((frame) => frame.type === 'quiz_done') as
      | { quizExamId?: number }
      | undefined;
    expect(quizDone?.quizExamId).toBeGreaterThan(0);

    const page = await listMessages(db, autoChat);
    expect(page.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'assistant']);
    expect(page.messages[1]!.content).toContain('## Mitochondria');
    expect(page.messages[2]).toMatchObject({ quizExamId: quizDone?.quizExamId });

    // Right after a quiz the tutor is told not to add another, and is ignored if it does.
    const again = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${autoChat}/messages`,
        JSON.stringify({ question: 'And the cristae?' }),
        token
      ),
      String(autoChat),
      {
        resolveLlmKey: async () => 'test-key',
        search: async () => [{ ...searchHit, sourceId: 1 }],
        completeStream: (_key, system) => {
          expect(system).toContain('do not add [[quiz');
          return iterOf(['[[grounding:sources]] [[used:1]] [[quiz:Cristae]]\n', 'Folds.']);
        },
        quiz: { completeBatch: async () => JSON.stringify(inlineQuizBatch()) },
        genTitle: async () => undefined
      }
    );
    const againFrames = await readSse(again);
    expect(againFrames.some((frame) => frame.type === 'quiz_progress')).toBe(false);
  });

  it('parses artifact markers and ignores unknown kinds', () => {
    expect(
      parseControlLine('[[grounding:sources]] [[used:1,2]] [[artifact:guide|Positive definite matrices]]')
    ).toMatchObject({
      used: [1, 2],
      artifact: { kind: 'guide', title: 'Positive definite matrices' },
      artifactUpdate: null
    });
    expect(parseControlLine('[[grounding:sources]] [[artifact:poem|Ode]]')?.artifact).toBeNull();
    expect(parseControlLine('[[grounding:mixed]] [[artifact-update:42]]')?.artifactUpdate).toBe(42);
    expect(parseControlLine('[[grounding:sources]] and some answer text')).toBeNull();
  });

  it('writes a study guide as an artifact, keeps it out of the chat, and updates it', async () => {
    const artChat = (await createConversation(db, notebookId, 'Guide chat')).id;
    const deps = (chunks: string[], check?: (system: string) => void): Partial<ChatDeps> => ({
      resolveLlmKey: async () => 'test-key',
      search: async () => [{ ...searchHit, sourceId: 1 }],
      completeStream: (_key, system) => {
        check?.(system);
        return iterOf(chunks);
      },
      genTitle: async () => undefined
    });

    const res = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${artChat}/messages`,
        JSON.stringify({ question: 'Make me a study guide on mitochondria' }),
        token
      ),
      String(artChat),
      deps([
        '[[grounding:sources]] [[used:1]] [[artifact:guide|Mitochondria]]\n',
        '# Mitochondria\n\nThey make ATP via \\(\\Delta G\\).\n',
        '\n[[ch',
        'at]]\nHere is your guide; I skipped the history.'
      ])
    );
    const frames = await readSse(res);
    expect(frames.find((frame) => frame.type === 'artifact_start')).toMatchObject({
      kind: 'guide',
      title: 'Mitochondria'
    });
    const doc = frames
      .filter((frame) => frame.type === 'artifact_delta')
      .map((frame) => frame.text)
      .join('');
    expect(doc).toContain('# Mitochondria');
    expect(doc).not.toContain('[[');
    const chat = frames
      .filter((frame) => frame.type === 'delta')
      .map((frame) => frame.text)
      .join('');
    expect(chat).toBe('Here is your guide; I skipped the history.');
    const done = frames.find((frame) => frame.type === 'artifact_done') as {
      artifactId: number;
      version: number;
    };
    expect(done.version).toBe(1);

    const page = await listMessages(db, artChat);
    const answer = page.messages[1]!;
    expect(answer.content).toBe('Here is your guide; I skipped the history.');
    expect(answer.artifact).toMatchObject({ id: done.artifactId, kind: 'guide', version: 1 });
    expect(answer.artifact!.preview).toContain('Mitochondria');
    const stored = await getArtifactVersion(db, done.artifactId, 1);
    expect(stored!.content).toBe('# Mitochondria\n\nThey make ATP via \\(\\Delta G\\).');
    expect((await listArtifacts(db, notebookId)).some((item) => item.id === done.artifactId)).toBe(true);

    // The tutor sees the artifact and rewrites it as version 2.
    const update = await messagePost(
      db,
      makeRequest(
        `http://x/api/chats/${artChat}/messages`,
        JSON.stringify({ question: 'Make it shorter' }),
        token
      ),
      String(artChat),
      deps(
        [`[[grounding:sources]] [[used:1]] [[artifact-update:${done.artifactId}]]\n`, '# Mitochondria\n\nATP.'],
        (system) => {
          expect(system).toContain(`id ${done.artifactId}: guide "Mitochondria"`);
          expect(system).toContain('They make ATP');
        }
      )
    );
    const updateFrames = await readSse(update);
    expect(updateFrames.find((frame) => frame.type === 'artifact_done')).toMatchObject({
      artifactId: done.artifactId,
      version: 2
    });
    const afterUpdate = await listMessages(db, artChat);
    // No [[chat]] line: the chat gets a short pointer instead of the document.
    expect(afterUpdate.messages[3]!.content).toContain('Notes tab');
    expect(await listArtifactVersions(db, done.artifactId)).toHaveLength(2);

    // Regenerating that answer rolls version 2 back.
    await deleteMessagesAfter(db, artChat, afterUpdate.messages[2]!.id);
    const versions = await listArtifactVersions(db, done.artifactId);
    expect(versions.map((version) => version.version)).toEqual([1]);
    // Deleting from the start removes the artifact it created.
    await deleteMessagesAfter(db, artChat, afterUpdate.messages[0]!.id);
    expect((await listArtifacts(db, notebookId)).some((item) => item.id === done.artifactId)).toBe(false);
  });

  it('ignores an update to an artifact from another chat', async () => {
    const chatA = (await createConversation(db, notebookId, 'A')).id;
    const chatB = (await createConversation(db, notebookId, 'B')).id;
    const base: Partial<ChatDeps> = {
      resolveLlmKey: async () => 'test-key',
      search: async () => [{ ...searchHit, sourceId: 1 }],
      genTitle: async () => undefined
    };
    const first = await readSse(
      await messagePost(
        db,
        makeRequest(`http://x/api/chats/${chatA}/messages`, JSON.stringify({ question: 'Notes please' }), token),
        String(chatA),
        { ...base, completeStream: streamOf(['[[grounding:sources]] [[artifact:notes|Cells]]\n', 'Cells.']) }
      )
    );
    const artifactId = (first.find((frame) => frame.type === 'artifact_done') as { artifactId: number })
      .artifactId;
    const other = await readSse(
      await messagePost(
        db,
        makeRequest(`http://x/api/chats/${chatB}/messages`, JSON.stringify({ question: 'Change it' }), token),
        String(chatB),
        {
          ...base,
          completeStream: streamOf([`[[grounding:sources]] [[artifact-update:${artifactId}]]\n`, 'Plain answer.'])
        }
      )
    );
    expect(other.some((frame) => frame.type === 'artifact_start')).toBe(false);
    expect(await listArtifactVersions(db, artifactId)).toHaveLength(1);
  });

  it('answers 404 for foreign or unknown chats', async () => {
    const foreign = await messagePost(
      db,
      makeRequest(`http://x/api/chats/${chatId}/messages`, JSON.stringify({ question: 'hi' }), foreignToken),
      String(chatId)
    );
    expect(foreign.status).toBe(404);
    const unknown = await messagePost(
      db,
      makeRequest('http://x/api/chats/999999/messages', JSON.stringify({ question: 'hi' }), token),
      '999999'
    );
    expect(unknown.status).toBe(404);
  });
});
