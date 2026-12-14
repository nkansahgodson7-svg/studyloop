import { randomBytes, scryptSync } from 'node:crypto';
// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword, hashSessionToken } from './crypto';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createSession, createUser, findUserBySession, updateUserPassword } from './repo';
import {
  changePassword,
  requireAdmin,
  requireUser,
  HttpError,
  login,
  logout,
  me,
  signup
} from './auth';
import { rateLimit, resetRateLimits } from './ratelimit';
import { isSignedSessionCookie } from './session-cookie';
import { seedAdmin } from './seed-admin';

const PASSWORD = 'correct horse battery staple';

async function requestWithCookie(url: string, token: string): Promise<Request> {
  return new Request(url, {
    headers: { cookie: `sl_session=${token}` }
  });
}

describe('auth guards', () => {
  let dir: string;
  let db: Client;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-auth-'));
    db = makeLocalDb(join(dir, 'auth.db'));
    await applySchema(db);
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('requireUser resolves the session owner from a valid cookie', async () => {
    const user = await seedUser(db, 'guard.user@test.local', 'user');
    const token = await createSession(db, user.id);

    const resolved = await requireUser(db, await requestWithCookie('http://x/api', token));

    expect(resolved.id).toBe(user.id);
    expect(resolved.email).toBe(user.email);
    expect(resolved).not.toHaveProperty('passwordHash');
  });

  it('requireUser throws 401 without a cookie', async () => {
    await expect(requireUser(db, new Request('http://x/api')))
      .rejects.toMatchObject({ status: 401 });
  });

  it('requireUser throws 401 for an unknown or revoked token', async () => {
    await expect(
      requireUser(db, await requestWithCookie('http://x/api', 'not-a-real-token'))
    ).rejects.toMatchObject({ status: 401 });
  });

  it('requireUser throws a coded 403 for a disabled account', async () => {
    const user = await seedUser(db, 'guard.disabled@test.local', 'user');
    const token = await createSession(db, user.id);
    await db.execute({ sql: 'UPDATE users SET disabled = 1 WHERE id = ?', args: [user.id] });

    await expect(
      requireUser(db, await requestWithCookie('http://x/api', token))
    ).rejects.toMatchObject({ status: 403, code: 'account_disabled', message: 'account disabled' });
  });

  it('blocks app APIs for a session pending a password change', async () => {
    const user = await seedUser(db, 'guard.mustchange@test.local', 'user');
    const token = await createSession(db, user.id);
    await updateUserPassword(db, user.id, await hashPassword(PASSWORD), {
      mustChangePassword: true,
      passwordExpiresAt: new Date(Date.now() + 60_000).toISOString()
    });

    await expect(
      requireUser(db, await requestWithCookie('http://x/api/notebooks', token))
    ).rejects.toMatchObject({ status: 403, code: 'password_change_required' });

    const allowed = await requireUser(
      db,
      await requestWithCookie('http://x/api/auth/change-password', token)
    );
    expect(allowed.mustChangePassword).toBe(true);
  });

  it('requireAdmin accepts an admin session with 200 and rejects a plain user with 403', async () => {
    const admin = await seedUser(db, 'guard.admin@test.local', 'admin');
    const plain = await seedUser(db, 'guard.plain@test.local', 'user');
    const adminToken = await createSession(db, admin.id);
    const plainToken = await createSession(db, plain.id);

    const adminReq = await requestWithCookie('http://x/api', adminToken);
    expect((await requireAdmin(db, adminReq)).id).toBe(admin.id);

    const plainReq = await requestWithCookie('http://x/api', plainToken);
    await expect(requireAdmin(db, plainReq))
      .rejects.toMatchObject({ status: 403 });
  });

  it('requireAdmin throws 401 when unauthenticated', async () => {
    await expect(requireAdmin(db, new Request('http://x/api')))
      .rejects.toMatchObject({ status: 401 });
  });

  async function seedUser(dbc: Client, email: string, role: 'admin' | 'user') {
    const user = await createUser(dbc, {
      email,
      passwordHash: await hashPassword(PASSWORD),
      role
    });
    return user;
  }
});

describe('login route', () => {
  let dir: string;
  let db: Client;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-login-'));
    db = makeLocalDb(join(dir, 'login.db'));
    await applySchema(db);
    await createUser(db, {
      email: 'login.user@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    await createUser(db, {
      email: 'login.disabled@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    await db.execute({ sql: "UPDATE users SET disabled = 1 WHERE email = 'login.disabled@test.local'", args: [] });
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  function loginRequest(email: string, password: string): Request {
    return new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
  }

  it('returns the user and sets an httpOnly session cookie for valid credentials', async () => {
    const res = await login(db, loginRequest('Login.User@Test.Local', PASSWORD));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ email: 'login.user@test.local', role: 'user' });
    expect(body).not.toHaveProperty('passwordHash');

    const cookie = res.cookies.get('sl_session');
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('lax');
    expect(cookie?.maxAge).toBeGreaterThan(0);

    // The issued cookie is signed; the token inside must resolve through the
    // data layer, and a request carrying it must authenticate.
    const issued = cookie!.value;
    expect(isSignedSessionCookie(issued)).toBe(true);
    const resolved = await requireUser(db, await requestWithCookie('http://x/api/auth/me', issued));
    expect(resolved.email).toBe('login.user@test.local');
  });

  it('rejects a wrong password with 401', async () => {
    const res = await login(db, loginRequest('login.user@test.local', 'wrong'));
    expect(res.status).toBe(401);
  });

  it('rejects an unknown email with 401', async () => {
    const res = await login(db, loginRequest('ghost@test.local', PASSWORD));
    expect(res.status).toBe(401);
  });

  it('rejects a disabled account with 403', async () => {
    const res = await login(db, loginRequest('login.disabled@test.local', PASSWORD));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'account_disabled' });
  });

  it('does not reveal whether a disabled account password was correct', async () => {
    const res = await login(db, loginRequest('login.disabled@test.local', 'wrong-password'));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'account_disabled' });
  });

  it('locks an account after repeated failures, even when the client IP is rotated', async () => {
    await createUser(db, {
      email: 'throttle@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    const attempt = (password: string, ip: string) =>
      login(db, new Request('http://x/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ email: 'throttle@test.local', password })
      }));

    // A new (forged) IP per guess must not reset the per-account budget.
    for (let i = 0; i < 10; i++) {
      expect((await attempt('wrong-password', `198.51.100.${i + 1}`)).status).toBe(401);
    }
    const blocked = await attempt(PASSWORD, '198.51.100.200');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('counts parallel wrong guesses before the password check', async () => {
    await createUser(db, {
      email: 'parallel@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    const attempt = (password: string, i: number) =>
      login(db, new Request('http://x/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${i + 1}` },
        body: JSON.stringify({ email: 'parallel@test.local', password })
      }));

    const statuses = (await Promise.all(Array.from({ length: 15 }, (_, i) => attempt('wrong-password', i))))
      .map((res) => res.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });

  it('still lets the right password in after fewer failures than the cap', async () => {
    await createUser(db, {
      email: 'fewfails@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    const attempt = (password: string) =>
      login(db, new Request('http://x/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.200' },
        body: JSON.stringify({ email: 'fewfails@test.local', password })
      }));
    for (let i = 0; i < 9; i++) expect((await attempt('wrong-password')).status).toBe(401);
    expect((await attempt(PASSWORD)).status).toBe(200);
  });

  it('does not let one locked account affect another account', async () => {
    const res = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
      body: JSON.stringify({ email: 'login.user@test.local', password: PASSWORD })
    }));
    expect(res.status).toBe(200);
  });

  it('shares failure counts across handler calls via the database (not process memory)', async () => {
    await createUser(db, {
      email: 'shared@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    for (let i = 0; i < 10; i++) {
      await rateLimit(db, 'login:acct:shared@test.local', { max: 10 });
    }
    // A brand-new handler call sees the lockout written by "another instance".
    const res = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.99' },
      body: JSON.stringify({ email: 'shared@test.local', password: PASSWORD })
    }));
    expect(res.status).toBe(429);
  });

  it('upgrades a legacy scrypt hash on successful login', async () => {
    const salt = randomBytes(16);
    const legacy = `scrypt$${salt.toString('base64url')}$${scryptSync('legacy-password-1', salt, 32).toString('base64url')}`;
    await createUser(db, { email: 'legacy@test.local', passwordHash: legacy, role: 'user' });

    const res = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.90' },
      body: JSON.stringify({ email: 'legacy@test.local', password: 'legacy-password-1' })
    }));
    expect(res.status).toBe(200);

    const row = await db.execute({ sql: 'SELECT pw_hash FROM users WHERE email = ?', args: ['legacy@test.local'] });
    expect(String(row.rows[0]!['pw_hash'])).toMatch(/^scrypt2\$/);
  });

  it('rejects a malformed body with 400', async () => {
    const res = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not json'
    }));
    expect(res.status).toBe(400);
  });
});

describe('change password route', () => {
  let dir: string;
  let db: Client;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-changepw-'));
    db = makeLocalDb(join(dir, 'change-password.db'));
    await applySchema(db);
  });

  beforeEach(async () => {
    await resetRateLimits(db);
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function seedTemporaryUser(email: string, expiresAt: string) {
    const user = await createUser(db, {
      email,
      passwordHash: await hashPassword('temp-password'),
      role: 'user'
    });
    await updateUserPassword(db, user.id, await hashPassword('temp-password'), {
      mustChangePassword: true,
      passwordExpiresAt: expiresAt
    });
    return user;
  }

  function changeRequest(token: string, currentPassword: string, newPassword: string): Request {
    return new Request('http://x/api/auth/change-password', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `sl_session=${token}`
      },
      body: JSON.stringify({ currentPassword, newPassword })
    });
  }

  it('updates the password, clears the forced-change flag, and keeps only the current session', async () => {
    const user = await seedTemporaryUser(
      'change.user@test.local',
      new Date(Date.now() + 60_000).toISOString()
    );
    const token = await createSession(db, user.id);
    await createSession(db, user.id);

    const res = await changePassword(db, changeRequest(token, 'temp-password', 'new-password'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, role: 'user' });

    const session = await findUserBySession(db, token, new Date());
    expect(session?.mustChangePassword).toBe(false);
    const sessions = await db.execute({
      sql: 'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?',
      args: [user.id]
    });
    expect(Number(sessions.rows[0]!.n)).toBe(1);

    const loginRes = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: 'new-password' })
    }));
    expect(loginRes.status).toBe(200);
    expect(await loginRes.json()).toMatchObject({ mustChangePassword: false });

    const oldLogin = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: 'temp-password' })
    }));
    expect(oldLogin.status).toBe(401);
  });

  it('rejects an incorrect current password, a short new password, and an unchanged password', async () => {
    const user = await seedTemporaryUser(
      'change.invalid@test.local',
      new Date(Date.now() + 60_000).toISOString()
    );
    const token = await createSession(db, user.id);

    expect((await changePassword(db, changeRequest(token, 'wrong', 'new-password'))).status).toBe(400);
    expect((await changePassword(db, changeRequest(token, 'temp-password', 'short'))).status).toBe(400);
    expect(
      (await changePassword(db, changeRequest(token, 'temp-password', 'temp-password'))).status
    ).toBe(400);
  });

  it('rejects an expired temporary password at login', async () => {
    const user = await seedTemporaryUser(
      'change.expired@test.local',
      new Date(Date.now() - 60_000).toISOString()
    );

    const res = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: 'temp-password' })
    }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'password_expired' });
  });
});

describe('signup route', () => {
  const INVITE = 'invite-code-for-tests-123';
  let dir: string;
  let db: Client;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-signup-'));
    db = makeLocalDb(join(dir, 'signup.db'));
    await applySchema(db);
  });

  beforeEach(async () => {
    await resetRateLimits(db);
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  function signupRequest(email: string, password: string, inviteCode: string, role?: string): Request {
    return new Request('http://x/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ email, password, inviteCode, ...(role ? { role } : {}) })
    });
  }

  it('creates a user and signs them in with an httpOnly session cookie', async () => {
    const res = await signup(
      db,
      signupRequest('New.User@Test.Local', PASSWORD, INVITE),
      INVITE
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      email: 'new.user@test.local',
      role: 'user',
      hasPersonalKey: false
    });
    expect(body).not.toHaveProperty('passwordHash');

    const cookie = res.cookies.get('sl_session');
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('lax');
    expect(cookie?.maxAge).toBeGreaterThan(0);

    const resolved = await requireUser(db, await requestWithCookie('http://x/api/auth/me', cookie!.value));
    expect(resolved.email).toBe('new.user@test.local');
  });

  it('forces the user role even when the body asks for admin', async () => {
    const res = await signup(
      db,
      signupRequest('not.admin@test.local', PASSWORD, INVITE, 'admin'),
      INVITE
    );

    expect(res.status).toBe(201);
    expect((await res.json()).role).toBe('user');

    const row = await db.execute({
      sql: 'SELECT role FROM users WHERE email = ?',
      args: ['not.admin@test.local']
    });
    expect(row.rows[0]!.role).toBe('user');
  });

  it('rejects a wrong invite code with 403', async () => {
    const res = await signup(
      db,
      signupRequest('wrong.invite@test.local', PASSWORD, 'not-the-code'),
      INVITE
    );
    expect(res.status).toBe(403);
  });

  it('disables signup with 503 when no invite code is configured', async () => {
    const res = await signup(
      db,
      signupRequest('closed@test.local', PASSWORD, INVITE),
      ''
    );
    expect(res.status).toBe(503);
  });

  it('rejects a short password with 400', async () => {
    const res = await signup(
      db,
      signupRequest('short@test.local', 'short', INVITE),
      INVITE
    );
    expect(res.status).toBe(400);
  });

  it('rejects a nine-character password with 400', async () => {
    const res = await signup(
      db,
      signupRequest('nine@test.local', 'ninechars', INVITE),
      INVITE
    );
    expect(res.status).toBe(400);
  });

  it('accepts a password at the minimum length', async () => {
    const res = await signup(
      db,
      signupRequest('ten@test.local', 'ten-chars-1', INVITE),
      INVITE
    );
    expect(res.status).toBe(201);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await signup(
      db,
      new Request('http://x/api/auth/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.11' },
        body: 'not json'
      }),
      INVITE
    );
    expect(res.status).toBe(400);
  });

  it('rejects an already-registered email with 409', async () => {
    await createUser(db, {
      email: 'taken@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });

    const res = await signup(
      db,
      signupRequest('taken@test.local', PASSWORD, INVITE),
      INVITE
    );
    expect(res.status).toBe(409);
  });

  it('lets a newly created account log in', async () => {
    const signupRes = await signup(
      db,
      signupRequest('fresh@test.local', PASSWORD, INVITE),
      INVITE
    );
    expect(signupRes.status).toBe(201);

    const loginRes = await login(db, new Request('http://x/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'fresh@test.local', password: PASSWORD })
    }));
    expect(loginRes.status).toBe(200);
  });

  it('throttles repeated attempts from the same client', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await signup(
        db,
        signupRequest(`throttle-${attempt}@test.local`, PASSWORD, 'wrong'),
        INVITE
      );
      expect(res.status).toBe(403);
    }

    const blocked = await signup(
      db,
      signupRequest('throttle-blocked@test.local', PASSWORD, INVITE),
      INVITE
    );
    expect(blocked.status).toBe(429);
  });
});

describe('me + logout routes', () => {
  let dir: string;
  let db: Client;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studyloop-me-'));
    db = makeLocalDb(join(dir, 'me.db'));
    await applySchema(db);
  });

  afterAll(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('me returns the current user for a valid session and 401 otherwise', async () => {
    const user = await createUser(db, {
      email: 'me.user@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    const token = await createSession(db, user.id);

    const res = await me(db, await requestWithCookie('http://x/api/auth/me', token));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ email: 'me.user@test.local' });

    const anon = await me(db, new Request('http://x/api/auth/me'));
    expect(anon.status).toBe(401);
  });

  it('logout revokes the session and clears the cookie', async () => {
    const user = await createUser(db, {
      email: 'logout.user@test.local',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user'
    });
    const token = await createSession(db, user.id);

    const res = await logout(db, await requestWithCookie('http://x/api/auth/logout', token));
    expect(res.status).toBe(200);
    const cleared = res.cookies.get('sl_session');
    expect(cleared?.value).toBe('');
    expect(cleared?.maxAge).toBe(0);

    const rows = await db.execute({
      sql: 'SELECT 1 FROM sessions WHERE token = ?',
      args: [hashSessionToken(token)]
    });
    expect(rows.rows.length).toBe(0);
  });
});

describe('seedAdmin', () => {
  it('creates the admin once and is idempotent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'studyloop-seed-'));
    const db = makeLocalDb(join(dir, 'seed.db'));
    await applySchema(db);

    const first = await seedAdmin(db, { email: 'boss@studyloop.local', password: 'long-enough-pass' });
    expect(first.role).toBe('admin');

    const second = await seedAdmin(db, { email: 'boss@studyloop.local', password: 'other-pass-long-enough' });
    expect(second.id).toBe(first.id);

    const count = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM users', args: [] });
    expect(Number(count.rows[0]!.n)).toBe(1);

    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses short passwords', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'studyloop-seed-'));
    const db = makeLocalDb(join(dir, 'seed2.db'));
    await applySchema(db);

    await expect(seedAdmin(db, { email: 'boss@studyloop.local', password: 'short' }))
      .rejects.toMatchObject({ code: 'WEAK_PASSWORD' });

    await db.close();
    await rm(dir, { recursive: true, force: true });
  });
});

// HttpError exists so route handlers share one error -> response contract.
describe('HttpError', () => {
  it('carries a status and message', () => {
    const err = new HttpError(403, 'account disabled');
    expect(err.status).toBe(403);
    expect(err.message).toBe('account disabled');
  });
});
