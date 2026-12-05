// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from './crypto';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createNotebook } from './notebooks';
import { createSession, createUser, deleteUser } from './repo';
import {
  addArtifactVersion,
  ArtifactSplitter,
  artifactDelete,
  artifactDetail,
  artifactRename,
  artifactsList,
  createArtifact
} from './artifacts';

function req(url: string, token: string, init: { method?: string; body?: string } = {}): Request {
  return new Request(url, {
    method: init.method ?? 'GET',
    headers: { cookie: `sl_session=${token}` },
    body: init.body
  });
}

describe('ArtifactSplitter', () => {
  it('splits at [[chat]] even when the marker arrives in pieces', () => {
    const splitter = new ArtifactSplitter();
    const parts = ['# Guide\n', 'Body [', '[c', 'hat]]', '\nShort reply.'].map((delta) =>
      splitter.push(delta)
    );
    parts.push(splitter.finish());
    expect(parts.map((part) => part.doc).join('')).toBe('# Guide\nBody ');
    expect(parts.map((part) => part.chat).join('')).toBe('Short reply.');
  });

  it('releases a bracket that turns out not to be the marker', () => {
    const splitter = new ArtifactSplitter();
    const first = splitter.push('A [[link');
    const second = splitter.push(' text]] and more');
    const end = splitter.finish();
    expect(first.doc + second.doc + end.doc).toBe('A [[link text]] and more');
  });
});

describe('artifact routes', () => {
  let db: Client;
  let token: string;
  let foreignToken: string;
  let userId: number;
  let notebookId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-art-')), 'art.db'));
    await applySchema(db);
    const user = await createUser(db, {
      email: 'art@x.local',
      passwordHash: await hashPassword('p'),
      role: 'user'
    });
    userId = user.id;
    token = await createSession(db, user.id);
    notebookId = (await createNotebook(db, user.id, 'Artifacts')).id;
    const other = await createUser(db, {
      email: 'art-other@x.local',
      passwordHash: await hashPassword('p'),
      role: 'user'
    });
    foreignToken = await createSession(db, other.id);
  });

  afterAll(async () => {
    await db.close();
  });

  it('lists, reads versions, renames and deletes, for the owner only', async () => {
    const { artifact } = await createArtifact(db, {
      notebookId,
      conversationId: null,
      kind: 'sheet',
      title: 'Formulas',
      content: '# Formulas\n\n\\(a^2+b^2=c^2\\)',
      sources: []
    });
    await addArtifactVersion(db, artifact.id, { content: '# Formulas v2', sources: [] });

    const list = (await (
      await artifactsList(db, req(`http://x/api/notebooks/${notebookId}/artifacts`, token), String(notebookId))
    ).json()) as Array<{ id: number; currentVersion: number; preview: string }>;
    expect(list[0]).toMatchObject({ id: artifact.id, currentVersion: 2, preview: 'Formulas v2' });

    const current = (await (
      await artifactDetail(db, req(`http://x/api/artifacts/${artifact.id}`, token), String(artifact.id))
    ).json()) as { version: { version: number; content: string }; versions: unknown[] };
    expect(current.version.version).toBe(2);
    expect(current.versions).toHaveLength(2);

    const old = (await (
      await artifactDetail(db, req(`http://x/api/artifacts/${artifact.id}?version=1`, token), String(artifact.id))
    ).json()) as { version: { content: string } };
    expect(old.version.content).toContain('a^2+b^2');

    const foreign = await artifactDetail(
      db,
      req(`http://x/api/artifacts/${artifact.id}`, foreignToken),
      String(artifact.id)
    );
    expect(foreign.status).toBe(404);
    const foreignList = await artifactsList(
      db,
      req(`http://x/api/notebooks/${notebookId}/artifacts`, foreignToken),
      String(notebookId)
    );
    expect(foreignList.status).toBe(404);

    const renamed = await artifactRename(
      db,
      req(`http://x/api/artifacts/${artifact.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ title: 'Key formulas' })
      }),
      String(artifact.id)
    );
    expect(((await renamed.json()) as { title: string }).title).toBe('Key formulas');
    const blank = await artifactRename(
      db,
      req(`http://x/api/artifacts/${artifact.id}`, token, { method: 'PATCH', body: JSON.stringify({ title: ' ' }) }),
      String(artifact.id)
    );
    expect(blank.status).toBe(400);

    const foreignDelete = await artifactDelete(
      db,
      req(`http://x/api/artifacts/${artifact.id}`, foreignToken, { method: 'DELETE' }),
      String(artifact.id)
    );
    expect(foreignDelete.status).toBe(404);
    const deleted = await artifactDelete(
      db,
      req(`http://x/api/artifacts/${artifact.id}`, token, { method: 'DELETE' }),
      String(artifact.id)
    );
    expect(deleted.status).toBe(200);
    const versions = await db.execute({
      sql: 'SELECT COUNT(*) AS n FROM artifact_versions WHERE artifact_id = ?',
      args: [artifact.id]
    });
    expect(Number(versions.rows[0]!['n'])).toBe(0);
  });

  it('removes a user’s artifacts when the user is deleted', async () => {
    await createArtifact(db, {
      notebookId,
      conversationId: null,
      kind: 'notes',
      title: 'Leftover',
      content: 'x',
      sources: []
    });
    expect(await deleteUser(db, userId)).toBe(true);
    const left = await db.execute('SELECT COUNT(*) AS n FROM artifacts');
    expect(Number(left.rows[0]!['n'])).toBe(0);
  });
});
