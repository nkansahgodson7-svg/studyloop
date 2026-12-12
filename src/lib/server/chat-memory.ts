import type { Client } from '@libsql/client';
import { ftsQueryFor } from './ingest/ingest';

/**
 * Cross-chat memory: relevant questions the student asked in earlier
 * conversations in the same notebook, with the answer that followed. It is
 * deliberately retrieval-based rather than a running summary, so recalling a
 * past chat costs one local FTS query instead of another model call.
 */

export const MEMORY_TURNS = 3;
export const MEMORY_CHAR_BUDGET = 900;
export const MEMORY_QUESTION_CHARS = 240;
export const MEMORY_ANSWER_CHARS = 360;
export const MEMORY_MIN_QUESTION_CHARS = 12;

export interface MemoryTurn {
  conversationTitle: string;
  question: string;
  answer: string;
}

export interface MemorySearchInput {
  userId: number;
  notebookId: number;
  conversationId: number;
  query: string;
  k?: number;
}

export type MemorySearcher = (db: Client, input: MemorySearchInput) => Promise<MemoryTurn[]>;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Compact block for the system prompt, inside a fixed character budget. */
export function formatMemory(turns: MemoryTurn[]): string {
  const lines: string[] = [];
  let used = 0;
  for (const turn of turns) {
    const question = clip(turn.question, MEMORY_QUESTION_CHARS);
    const answer = clip(turn.answer, MEMORY_ANSWER_CHARS);
    if (question.length < MEMORY_MIN_QUESTION_CHARS || answer.length === 0) continue;
    const title = clip(turn.conversationTitle, 60);
    const line = `- In "${title}", the student asked: ${question}\n  You answered: ${answer}`;
    if (lines.length > 0 && used + line.length > MEMORY_CHAR_BUDGET) break;
    lines.push(line);
    used += line.length;
  }
  return lines.join('\n');
}

/**
 * Past turns from other conversations of this notebook, ranked by FTS against
 * the current question. Scoped by both notebook and user, so a notebook shared
 * or guessed by id cannot leak another account's chats.
 */
export const searchPastChats: MemorySearcher = async (db, input) => {
  const ftsQuery = ftsQueryFor(input.query);
  if (ftsQuery === null) {
    return [];
  }
  const result = await db.execute({
    sql: `SELECT m.content AS question,
                 c.title AS conversation_title,
                 (SELECT a.content FROM chat_messages a
                   WHERE a.conversation_id = m.conversation_id
                     AND a.id > m.id
                     AND a.role = 'assistant'
                     AND a.status = 'complete'
                     AND a.artifact_id IS NULL
                     AND trim(a.content) != ''
                   ORDER BY a.id LIMIT 1) AS answer
          FROM chat_messages_fts
          JOIN chat_messages m ON m.id = chat_messages_fts.rowid
          JOIN chat_conversations c ON c.id = m.conversation_id
          JOIN notebooks nb ON nb.id = c.notebook_id
          WHERE chat_messages_fts MATCH ?
            AND nb.user_id = ?
            AND c.notebook_id = ?
            AND m.conversation_id != ?
            AND m.role = 'user'
          ORDER BY bm25(chat_messages_fts)
          LIMIT ?`,
    args: [
      ftsQuery,
      input.userId,
      input.notebookId,
      input.conversationId,
      Math.max(1, input.k ?? MEMORY_TURNS)
    ]
  });

  const turns: MemoryTurn[] = [];
  for (const row of result.rows) {
    const question = String(row['question'] ?? '');
    const answer = String(row['answer'] ?? '');
    if (question.replace(/\s+/g, '').length < MEMORY_MIN_QUESTION_CHARS || answer.trim().length === 0) {
      continue;
    }
    turns.push({
      conversationTitle: String(row['conversation_title'] ?? 'an earlier chat'),
      question,
      answer
    });
    if (turns.length >= (input.k ?? MEMORY_TURNS)) break;
  }
  return turns;
};
