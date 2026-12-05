// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createCard } from './cards';
import { ingestTextSource } from './ingest/ingest';
import { createNotebook } from './notebooks';
import { createUser } from './repo';
import { HIGHLIGHT_END, HIGHLIGHT_START, ftsSearchQuery, searchTerms, searchUserContent } from './search';

describe('search query building', () => {
  it('strips FTS syntax and prefixes the last term', () => {
    expect(searchTerms('krebs "cycle" OR NEAR(x)*')).toEqual(['krebs', 'cycle', 'OR', 'NEAR', 'x']);
    expect(ftsSearchQuery(['krebs', 'cyc'])).toBe('"krebs" "cyc"*');
    expect(ftsSearchQuery([])).toBeNull();
  });
});

describe('searchUserContent', () => {
  let db: Client;
  let userId: number;
  let otherId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-search-')), 'search.db'));
    await applySchema(db);
    userId = (await createUser(db, { email: 's@x.local', passwordHash: 'x', role: 'user' })).id;
    otherId = (await createUser(db, { email: 'o@x.local', passwordHash: 'x', role: 'user' })).id;
    const bio = await createNotebook(db, userId, 'Biology 101');
    const other = await createNotebook(db, otherId, 'Secret biology');
    await ingestTextSource(db, {
      notebookId: bio.id,
      title: 'Cell respiration notes',
      pages: ['Intro page.', 'The Krebs cycle produces NADH and FADH2 inside the mitochondria.']
    });
    await ingestTextSource(db, {
      notebookId: other.id,
      title: 'Not yours',
      text: 'The Krebs cycle is also described here.'
    });
    await createCard(db, bio.id, { front: 'Where does the Krebs cycle happen?', back: 'Mitochondrial matrix (100%)' });
  });

  afterAll(async () => {
    await db.close();
  });

  it('finds source passages with highlighted snippets and page numbers', async () => {
    const results = await searchUserContent(db, userId, 'krebs cyc');
    expect(results.sources).toHaveLength(1);
    expect(results.sources[0]).toMatchObject({ sourceTitle: 'Cell respiration notes', page: 2, notebookTitle: 'Biology 101' });
    expect(results.sources[0]!.snippet).toContain(`${HIGHLIGHT_START}Krebs${HIGHLIGHT_END}`);
  });

  it('finds cards and notebook titles', async () => {
    const results = await searchUserContent(db, userId, 'biology');
    expect(results.notebooks.map((n) => n.title)).toEqual(['Biology 101']);
    expect((await searchUserContent(db, userId, 'matrix')).cards).toHaveLength(1);
    // LIKE wildcards in the query are literal.
    expect((await searchUserContent(db, userId, '100')).cards).toHaveLength(1);
  });

  it("never returns another user's content", async () => {
    const results = await searchUserContent(db, userId, 'described');
    expect(results.sources).toHaveLength(0);
    expect((await searchUserContent(db, otherId, 'krebs')).sources.map((s) => s.sourceTitle)).toEqual(['Not yours']);
  });

  it('returns nothing for an empty query', async () => {
    expect(await searchUserContent(db, userId, '  ?! ')).toEqual({ query: '  ?! ', notebooks: [], sources: [], cards: [] });
  });
});
