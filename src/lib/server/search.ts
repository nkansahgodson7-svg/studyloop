import type { Client } from '@libsql/client';
import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from './auth';

/** Marks the start/end of a match inside a snippet; control characters never appear in source text. */
export const HIGHLIGHT_START = '\u0002';
export const HIGHLIGHT_END = '\u0003';

const MAX_QUERY_LENGTH = 200;
const MAX_TERMS = 8;
const SOURCE_HITS = 20;
const CARD_HITS = 12;
const NOTEBOOK_HITS = 8;

export interface SourceHit {
  notebookId: number;
  notebookTitle: string;
  sourceId: number;
  sourceTitle: string;
  sourceKind: string;
  sourceUrl: string | null;
  page: number | null;
  snippet: string;
}

export interface CardHit {
  notebookId: number;
  notebookTitle: string;
  cardId: number;
  front: string;
  back: string;
}

export interface NotebookHit {
  notebookId: number;
  title: string;
}

export interface SearchResults {
  query: string;
  notebooks: NotebookHit[];
  sources: SourceHit[];
  cards: CardHit[];
}

export function searchTerms(query: string): string[] {
  return query
    .slice(0, MAX_QUERY_LENGTH)
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_TERMS);
}

/**
 * FTS5 query for search-as-you-type: every term must match (implicit AND),
 * and the last term matches as a prefix so "photosynth" finds "photosynthesis".
 */
export function ftsSearchQuery(terms: string[]): string | null {
  if (terms.length === 0) return null;
  return terms
    .map((term, index) => {
      const quoted = `"${term.replace(/"/g, '""')}"`;
      return index === terms.length - 1 ? `${quoted}*` : quoted;
    })
    .join(' ');
}

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export async function searchUserContent(db: Client, userId: number, query: string): Promise<SearchResults> {
  const terms = searchTerms(query);
  const fts = ftsSearchQuery(terms);
  const empty: SearchResults = { query, notebooks: [], sources: [], cards: [] };
  if (!fts) return empty;

  const likeClauses = terms.map(() => `(c.front LIKE ? ESCAPE '\\' OR c.back LIKE ? ESCAPE '\\')`).join(' AND ');
  const likeArgs = terms.flatMap((term) => [likePattern(term), likePattern(term)]);
  const titleClauses = terms.map(() => `nb.title LIKE ? ESCAPE '\\'`).join(' AND ');

  const [sources, cards, notebooks] = await Promise.all([
    db.execute({
      sql: `SELECT nb.id AS notebook_id, nb.title AS notebook_title,
                   s.id AS source_id, s.title AS source_title, s.kind AS source_kind, s.url AS source_url,
                   sc.page AS page,
                   snippet(source_chunks_fts, 0, ?, ?, '…', 18) AS snippet,
                   bm25(source_chunks_fts) AS rank
              FROM source_chunks_fts
              JOIN source_chunks sc ON sc.id = source_chunks_fts.rowid
              JOIN sources s ON s.id = sc.source_id
              JOIN notebooks nb ON nb.id = s.notebook_id
             WHERE source_chunks_fts MATCH ? AND nb.user_id = ?
             ORDER BY rank
             LIMIT ?`,
      args: [HIGHLIGHT_START, HIGHLIGHT_END, fts, userId, SOURCE_HITS]
    }),
    db.execute({
      sql: `SELECT nb.id AS notebook_id, nb.title AS notebook_title, c.id AS card_id, c.front, c.back
              FROM cards c
              JOIN notebooks nb ON nb.id = c.notebook_id
             WHERE nb.user_id = ? AND ${likeClauses}
             ORDER BY c.created_at DESC
             LIMIT ?`,
      args: [userId, ...likeArgs, CARD_HITS]
    }),
    db.execute({
      sql: `SELECT nb.id AS notebook_id, nb.title
              FROM notebooks nb
             WHERE nb.user_id = ? AND ${titleClauses}
             ORDER BY nb.created_at DESC
             LIMIT ?`,
      args: [userId, ...terms.map(likePattern), NOTEBOOK_HITS]
    })
  ]);

  return {
    query,
    notebooks: notebooks.rows.map((row) => ({
      notebookId: Number(row['notebook_id']),
      title: String(row['title'])
    })),
    sources: sources.rows.map((row) => ({
      notebookId: Number(row['notebook_id']),
      notebookTitle: String(row['notebook_title']),
      sourceId: Number(row['source_id']),
      sourceTitle: String(row['source_title']),
      sourceKind: String(row['source_kind']),
      sourceUrl: row['source_url'] == null ? null : String(row['source_url']),
      page: row['page'] == null ? null : Number(row['page']),
      snippet: String(row['snippet']).replace(/\s+/g, ' ').trim()
    })),
    cards: cards.rows.map((row) => ({
      notebookId: Number(row['notebook_id']),
      notebookTitle: String(row['notebook_title']),
      cardId: Number(row['card_id']),
      front: String(row['front']),
      back: String(row['back'])
    }))
  };
}

/** GET /api/search?q=… — searches the signed-in user's notebooks, sources and cards. */
export async function searchGet(db: Client, req: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(db, req);
    const query = (new URL(req.url).searchParams.get('q') ?? '').trim();
    return NextResponse.json(await searchUserContent(db, user.id, query));
  } catch (error) {
    return errorResponse(error);
  }
}
