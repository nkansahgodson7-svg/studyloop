// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createNotebook } from './notebooks';
import { createSession, createUser } from './repo';
import { recordSourceUpload } from './source-files';
import { textSourceCreate } from './sources';

const SLIDE_TEXT = 'Slide words for the deck. '.repeat(20);

describe('attaching uploaded PowerPoint originals to sources', () => {
  let db: Client;
  let ownerId: number;
  let ownerToken: string;
  let ownerNotebook: number;
  let otherToken: string;
  let otherNotebook: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-uploads-')), 'uploads.db'));
    await applySchema(db);
    const owner = await createUser(db, { email: 'owner@x.local', passwordHash: 'x', role: 'user' });
    const other = await createUser(db, { email: 'other@x.local', passwordHash: 'x', role: 'user' });
    ownerId = owner.id;
    ownerToken = await createSession(db, owner.id);
    otherToken = await createSession(db, other.id);
    ownerNotebook = (await createNotebook(db, owner.id, 'Owner')).id;
    otherNotebook = (await createNotebook(db, other.id, 'Other')).id;
  });

  afterAll(async () => {
    await db.close();
  });

  async function createPptSource(token: string, notebookId: number, fileKey: string) {
    const res = await textSourceCreate(
      db,
      new Request(`http://x/api/notebooks/${notebookId}/sources`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `sl_session=${token}` },
        body: JSON.stringify({ title: 'deck.pptx', pages: [SLIDE_TEXT], kind: 'ppt', fileKey })
      }),
      String(notebookId)
    );
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: number };
    const row = await db.execute({ sql: 'SELECT file_key FROM sources WHERE id = ?', args: [id] });
    return row.rows[0]!['file_key'];
  }

  it("attaches the uploader's own file", async () => {
    await recordSourceUpload(db, ownerId, 'owner-key');
    expect(await createPptSource(ownerToken, ownerNotebook, 'owner-key')).toBe('owner-key');
  });

  it('never attaches the same upload to a second source', async () => {
    expect(await createPptSource(ownerToken, ownerNotebook, 'owner-key')).toBeNull();
  });

  it("does not attach another user's upload", async () => {
    await recordSourceUpload(db, ownerId, 'private-key');
    expect(await createPptSource(otherToken, otherNotebook, 'private-key')).toBeNull();
    // The owner can still claim it.
    expect(await createPptSource(ownerToken, ownerNotebook, 'private-key')).toBe('private-key');
  });

  it('does not attach a key that was never uploaded', async () => {
    expect(await createPptSource(ownerToken, ownerNotebook, 'made-up-key')).toBeNull();
  });
});
