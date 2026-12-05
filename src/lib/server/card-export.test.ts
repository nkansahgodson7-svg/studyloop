// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applySchema, makeLocalDb } from '@/lib/db';
import { ankiTag, cardsExport, cardsToAnki, cardsToCsv, exportFileName } from './card-export';
import { createCard } from './cards';
import { createNotebook } from './notebooks';
import { createSession, createUser } from './repo';

describe('card export formatting', () => {
  const cards = [
    { front: 'What is 2, "two"?', back: 'Line one\nLine two', source: 'Notes.pdf', createdAt: '2026-12-01' },
    { front: '=SUM(A1)', back: '<b>bold</b>\tand tab', source: null, createdAt: '2026-12-02' }
  ];

  it('writes CSV with quoting, a BOM and formula protection', () => {
    const csv = cardsToCsv(cards);
    expect(csv.startsWith('﻿Front,Back,Source,Created\r\n')).toBe(true);
    expect(csv).toContain('"What is 2, ""two""?","Line one\nLine two",Notes.pdf,2026-12-01');
    expect(csv).toContain("'=SUM(A1)");
  });

  it('writes an Anki import file with HTML fields and a tag column', () => {
    const anki = cardsToAnki(cards, 'Cell Biology 101');
    const lines = anki.trim().split('\n');
    expect(lines.slice(0, 3)).toEqual(['#separator:tab', '#html:true', '#tags column:3']);
    expect(lines[3]).toBe('What is 2, &quot;two&quot;?\tLine one<br>Line two\tStudyLoop::Cell_Biology_101');
    expect(lines[4]).toBe('=SUM(A1)\t&lt;b&gt;bold&lt;/b&gt; and tab\tStudyLoop::Cell_Biology_101');
  });

  it('makes safe tags and file names', () => {
    expect(ankiTag('  ')).toBe('StudyLoop');
    expect(ankiTag('Física (I)')).toBe('StudyLoop::Física_I');
    expect(exportFileName('Cell Biology / 101', 'csv')).toBe('Cell-Biology-101-flashcards.csv');
    expect(exportFileName('***', 'anki')).toBe('notebook-flashcards.txt');
  });
});

describe('cards export route', () => {
  let db: Client;
  let token: string;
  let otherToken: string;
  let notebookId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-export-')), 'export.db'));
    await applySchema(db);
    const user = await createUser(db, { email: 'export@x.local', passwordHash: 'x', role: 'user' });
    const other = await createUser(db, { email: 'nosy@x.local', passwordHash: 'x', role: 'user' });
    token = await createSession(db, user.id);
    otherToken = await createSession(db, other.id);
    notebookId = (await createNotebook(db, user.id, 'Biology')).id;
    await createCard(db, notebookId, { front: 'Mitochondria?', back: 'Powerhouse' });
  });

  afterAll(async () => {
    await db.close();
  });

  const get = (format: string, cookie: string) =>
    cardsExport(
      db,
      new Request(`http://x/api/notebooks/${notebookId}/cards/export?format=${format}`, {
        headers: { cookie: `sl_session=${cookie}` }
      }),
      String(notebookId)
    );

  it('downloads the notebook cards', async () => {
    const res = await get('anki', token);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('Biology-flashcards.txt');
    expect(await res.text()).toContain('Mitochondria?\tPowerhouse\tStudyLoop::Biology');
  });

  it("hides other users' notebooks and rejects unknown formats", async () => {
    expect((await get('csv', otherToken)).status).toBe(404);
    expect((await get('xml', token)).status).toBe(400);
  });
});
