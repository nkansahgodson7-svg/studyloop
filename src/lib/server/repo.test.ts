import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword, hashSessionToken } from './crypto';
import { applySchema, makeLocalDb } from '@/lib/db';
import {
  createSession,
  createUser,
  setUserDisabled,
  findEnabledUserByEmail,
  findUserBySession,
  purgeExpiredSessions,
  revokeAllSessionsForUser
} from './repo';

describe('users + sessions data layer', () => {
  let dir: string;
  let db: Client;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-repo-'));
    db = makeLocalDb(join(dir, 'repo.db'));
    await applySchema(db);
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('creates a user and finds them by case-insensitive email', async () => {
    const owner = await createUser(db, {
      email: 'owner@test.local',
      passwordHash: await hashPassword('correct horse battery staple'),
      role: 'admin'
    });

    const found = await findEnabledUserByEmail(db, 'OWNER@test.local');
    expect(found?.id).toBe(owner.id);
    expect(found?.email).toBe('owner@test.local');
    expect(found?.role).toBe('admin');
  });

  it('returns null for unknown email', async () => {
    expect(await findEnabledUserByEmail(db, 'ghost@test.local')).toBeNull();
  });

  it('session round-trip resolves the same user', async () => {
    const owner = await seedUser(db, 'session.user@test.local');
    const token = await createSession(db, owner.id);

    const resolved = await findUserBySession(db, token, new Date());
    expect(resolved?.id).toBe(owner.id);
    expect(resolved).not.toHaveProperty('passwordHash');
  });

  it('rejects an expired session', async () => {
    const owner = await seedUser(db, 'expiry.user@test.local');
    const token = await createSession(db, owner.id);

    const later = new Date(Date.now() + 30 * 24 * 3600e3);
    expect(await findUserBySession(db, token, later)).toBeNull();
  });

  it('keeps disabled sessions for identification and purges them on re-enable', async () => {
    const owner = await seedUser(db, 'disable.user@test.local');
    const token = await createSession(db, owner.id);

    await setUserDisabled(db, owner.id, true);
    const disabled = await findUserBySession(db, token, new Date());
    expect(disabled?.id).toBe(owner.id);
    expect(disabled?.disabled).toBe(true);
    expect(await findEnabledUserByEmail(db, 'disable.user@test.local')).toBeNull();

    await setUserDisabled(db, owner.id, false);
    expect(await findEnabledUserByEmail(db, 'disable.user@test.local')).not.toBeNull();
    expect(await findUserBySession(db, token, new Date())).toBeNull();

    await revokeAllSessionsForUser(db, owner.id);
    expect(await findUserBySession(db, token, new Date())).toBeNull();
  });

  it('duplicate email is rejected', async () => {
    await seedUser(db, 'dupe.user@test.local');
    await expect(
      createUser(db, {
        email: 'dupe.user@test.local',
        passwordHash: 'hash',
        role: 'user'
      })
    ).rejects.toThrow();
  });
});

async function seedUser(db: Client, email: string) {
  return createUser(db, { email, passwordHash: await hashPassword('pw-for-tests'), role: 'user' });
}

describe('session token storage and lifetime', () => {
  let dir: string;
  let db: Client;
  let userId: number;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-sessions-'));
    db = makeLocalDb(join(dir, 'sessions.db'));
    await applySchema(db);
    userId = (await seedUser(db, 'sessions@test.local')).id;
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('stores only a hash of the token', async () => {
    const token = await createSession(db, userId);
    const raw = await db.execute({ sql: 'SELECT 1 FROM sessions WHERE token = ?', args: [token] });
    expect(raw.rows.length).toBe(0);
    const hashed = await db.execute({
      sql: 'SELECT 1 FROM sessions WHERE token = ?',
      args: [hashSessionToken(token)]
    });
    expect(hashed.rows.length).toBe(1);
    expect((await findUserBySession(db, token, new Date()))?.id).toBe(userId);
  });

  it('does not accept the stored hash as a token', async () => {
    const token = await createSession(db, userId);
    expect(await findUserBySession(db, hashSessionToken(token), new Date())).toBeNull();
  });

  it('migrates plaintext tokens from before hashing', async () => {
    const legacy = 'legacy-plaintext-token';
    await db.execute({
      sql: 'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)',
      args: [legacy, userId, new Date(Date.now() + 3600e3).toISOString()]
    });
    await applySchema(db);
    expect((await findUserBySession(db, legacy, new Date()))?.id).toBe(userId);
  });

  it('extends a session that is close to expiring', async () => {
    const token = await createSession(db, userId);
    const soon = new Date(Date.now() + 3600e3).toISOString();
    await db.execute({
      sql: 'UPDATE sessions SET expires_at = ? WHERE token = ?',
      args: [soon, hashSessionToken(token)]
    });
    await findUserBySession(db, token, new Date());
    const row = await db.execute({
      sql: 'SELECT expires_at FROM sessions WHERE token = ?',
      args: [hashSessionToken(token)]
    });
    expect(Date.parse(String(row.rows[0]!['expires_at']))).toBeGreaterThan(Date.now() + 6 * 24 * 3600e3);
  });

  it('purges expired sessions', async () => {
    const token = await createSession(db, userId);
    await db.execute({
      sql: 'UPDATE sessions SET expires_at = ? WHERE token = ?',
      args: [new Date(Date.now() - 1000).toISOString(), hashSessionToken(token)]
    });
    await purgeExpiredSessions(db, new Date());
    const row = await db.execute({
      sql: 'SELECT 1 FROM sessions WHERE token = ?',
      args: [hashSessionToken(token)]
    });
    expect(row.rows.length).toBe(0);
  });
});
