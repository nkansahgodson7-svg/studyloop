// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from './crypto';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createNotebook } from './notebooks';
import { createUser } from './repo';
import { createConversation, createMessage } from './conversations';
import { createArtifact } from './artifacts';
import {
  formatMemory,
  MEMORY_ANSWER_CHARS,
  searchPastChats,
  type MemoryTurn
} from './chat-memory';

describe('chat memory', () => {
  let db: Client;
  let userId: number;
  let notebookId: number;
  let otherNotebookId: number;
  let foreignNotebookId: number;
  let earlierChatId: number;
  let currentChatId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-memory-')), 'memory.db'));
    await applySchema(db);
    const user = await createUser(db, {
      email: 'memory@x.local',
      passwordHash: await hashPassword('p'),
      role: 'user'
    });
    userId = user.id;
    notebookId = (await createNotebook(db, userId, 'Biology')).id;
    otherNotebookId = (await createNotebook(db, userId, 'History')).id;

    const other = await createUser(db, {
      email: 'stranger@x.local',
      passwordHash: await hashPassword('p'),
      role: 'user'
    });
    foreignNotebookId = (await createNotebook(db, other.id, 'Private')).id;

    earlierChatId = (await createConversation(db, notebookId, 'Cell respiration')).id;
    await createMessage(db, earlierChatId, {
      role: 'user',
      content: 'What does the Krebs cycle produce?'
    });
    await createMessage(db, earlierChatId, {
      role: 'assistant',
      content: 'NADH, FADH2 and a little ATP.'
    });

    // A later chat that the student is asking in now.
    currentChatId = (await createConversation(db, notebookId, 'Mitochondria')).id;
    await createMessage(db, currentChatId, {
      role: 'user',
      content: 'Which organelle makes ATP?'
    });

    // Same question book, different notebook: must not be recalled.
    const historyChat = (await createConversation(db, otherNotebookId, 'French revolution')).id;
    await createMessage(db, historyChat, {
      role: 'user',
      content: 'What did the Krebs cycle produce in 1789?'
    });
    await createMessage(db, historyChat, { role: 'assistant', content: 'Not biology.' });

    // Another account's notebook: must never be recalled.
    const foreignChat = (await createConversation(db, foreignNotebookId, 'Secret')).id;
    await createMessage(db, foreignChat, {
      role: 'user',
      content: 'What does the Krebs cycle produce?'
    });
    await createMessage(db, foreignChat, { role: 'assistant', content: 'Private answer.' });
  });

  afterAll(async () => {
    await db.close();
  });

  it('recalls a relevant turn from an earlier chat in the same notebook', async () => {
    const turns = await searchPastChats(db, {
      userId,
      notebookId,
      conversationId: currentChatId,
      query: 'Krebs cycle products'
    });
    expect(turns).toEqual([
      {
        conversationTitle: 'Cell respiration',
        question: 'What does the Krebs cycle produce?',
        answer: 'NADH, FADH2 and a little ATP.'
      }
    ]);
  });

  it('does not recall the conversation being asked in', async () => {
    const turns = await searchPastChats(db, {
      userId,
      notebookId,
      conversationId: earlierChatId,
      query: 'Krebs cycle produce'
    });
    expect(turns).toEqual([]);
  });

  it('keeps other notebooks and other accounts out', async () => {
    const turns = await searchPastChats(db, {
      userId,
      notebookId,
      conversationId: currentChatId,
      query: 'Krebs 1789'
    });
    expect(turns.every((turn) => turn.answer !== 'Not biology.')).toBe(true);
    expect(turns.every((turn) => turn.answer !== 'Private answer.')).toBe(true);
  });

  it('skips turns whose answer was an artifact note', async () => {
    const chat = (await createConversation(db, notebookId, 'Artifacts')).id;
    const question = await createMessage(db, chat, {
      role: 'user',
      content: 'Make a study guide about the Calvin cycle'
    });
    const { artifact } = await createArtifact(db, {
      notebookId,
      conversationId: chat,
      kind: 'guide',
      title: 'Calvin cycle',
      content: '# Calvin cycle\n\nCarbon fixation.',
      sources: []
    });
    await createMessage(db, chat, {
      role: 'assistant',
      content: 'Here is your guide.',
      artifactId: artifact.id,
      artifactVersion: 1
    });

    const turns = await searchPastChats(db, {
      userId,
      notebookId,
      conversationId: currentChatId,
      query: 'Calvin cycle study guide'
    });
    expect(turns.some((turn) => turn.question === question.content)).toBe(false);
  });

  it('formats a compact block and clips long turns', () => {
    const turns: MemoryTurn[] = [
      {
        conversationTitle: 'Long chat',
        question: 'q'.repeat(1000),
        answer: 'a'.repeat(1000)
      }
    ];
    const block = formatMemory(turns);
    expect(block).toContain('Long chat');
    expect(block.length).toBeLessThan(700);
    expect(block).toContain('…');
    // The per-turn clamps are what keep the block small.
    expect(block.length).toBeLessThan(
      MEMORY_ANSWER_CHARS * 2 + 120
    );
  });

  it('drops turns with no useful answer and stays inside its budget', () => {
    expect(formatMemory([{ conversationTitle: 'x', question: 'short', answer: 'no' }])).toBe('');
    expect(
      formatMemory(
        Array.from({ length: 10 }, (_, i) => ({
          conversationTitle: `Chat ${i}`,
          question: `A reasonably long question number ${i}?`,
          answer: 'A reasonably long answer that takes space.'
        }))
      ).length
    ).toBeLessThanOrEqual(900 + 200);
  });
});
