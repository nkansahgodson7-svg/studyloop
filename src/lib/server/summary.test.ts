// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from './crypto';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createNotebook } from './notebooks';
import { createSession, createUser } from './repo';
import { createCard, gradeCard } from './cards';
import { Rating } from './fsrs';
import { dailyGoalPut, summaryGet, userSummary } from './summary';
import { avatarPut } from './avatar';
import { me } from './auth';
import { streakFromDays } from './cards';

function makeRequest(token: string | null): Request {
  return new Request('http://x/api/me/summary', {
    headers: token ? { cookie: `sl_session=${token}` } : {}
  });
}

describe('summary()', () => {
  let db: Parameters<typeof userSummary>[0];
  let userId: number;
  let notebookId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-summary-')), 'summary.db'));
    await applySchema(db);
    const user = await createUser(db, { email: 'summary@x.local', passwordHash: await hashPassword('p'), role: 'user' });
    userId = user.id;
    notebookId = (await createNotebook(db, userId, 'Summary notebook')).id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('is all zeros for a fresh user', async () => {
    expect(await userSummary(db, userId, new Date())).toMatchObject({
      streak: 0,
      dueTotal: 0,
      cardsTotal: 0,
      mastery: 0,
      reviewedToday: 0
    });
  });

  it('counts new cards as due with zero mastery', async () => {
    await createCard(db, notebookId, { front: 'F', back: 'B' });
    const now = new Date();
    expect(await userSummary(db, userId, now)).toMatchObject({
      streak: 0,
      dueTotal: 1,
      cardsTotal: 1,
      mastery: 0,
      reviewedToday: 0
    });
  });

  it('updates streak, mastery and reviewedToday after grading', async () => {
    const card = await createCard(db, notebookId, { front: 'F2', back: 'B2' });
    const now = new Date();
    await gradeCard(db, card.id, Rating.Good, now);
    const summary = await userSummary(db, userId, now);
    const expectedMastery = Math.round((1 / (2 * 3)) * 100);
    expect(summary.streak).toBe(1);
    expect(summary.reviewedToday).toBe(1);
    expect(summary.dueTotal).toBe(1);
    expect(summary.cardsTotal).toBe(2);
    expect(summary.mastery).toBe(expectedMastery);
  });

  it('scopes results to the owning user', async () => {
    const other = await createUser(db, { email: 'other@x.local', passwordHash: await hashPassword('p'), role: 'user' });
    expect(await userSummary(db, other.id, new Date())).toMatchObject({
      streak: 0,
      dueTotal: 0,
      cardsTotal: 0,
      mastery: 0,
      reviewedToday: 0
    });
  });
});

describe('summary handler', () => {
  let db: Parameters<typeof summaryGet>[0];
  let token: string;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-summaryh-')), 'summary-h.db'));
    await applySchema(db);
    const user = await createUser(db, { email: 'handler@x.local', passwordHash: await hashPassword('p'), role: 'user' });
    token = await createSession(db, user.id);
  });

  afterAll(async () => {
    await db.close();
  });

  it('requires a session', async () => {
    expect((await summaryGet(db, makeRequest(null))).status).toBe(401);
  });

  it('returns the payload for a valid session', async () => {
    const res = await summaryGet(db, makeRequest(token));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      streak: 0,
      dueTotal: 0,
      cardsTotal: 0,
      mastery: 0,
      reviewedToday: 0
    });
  });
});

describe('streaks, goals and the week view', () => {
  let db: Parameters<typeof userSummary>[0];
  let userId: number;
  let token: string;
  let notebookId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-goal-')), 'goal.db'));
    await applySchema(db);
    const user = await createUser(db, { email: 'goal@x.local', passwordHash: 'x', role: 'user' });
    userId = user.id;
    token = await createSession(db, user.id);
    notebookId = (await createNotebook(db, userId, 'Goal notebook')).id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('keeps a streak alive until the end of the day after the last review', () => {
    const now = new Date('2026-12-05T08:00:00.000Z');
    expect(streakFromDays(['2026-12-05', '2026-12-04', '2026-12-03'], now)).toBe(3);
    expect(streakFromDays(['2026-12-04', '2026-12-03'], now)).toBe(2);
    expect(streakFromDays(['2026-12-03'], now)).toBe(0);
    expect(streakFromDays(['2026-12-05', '2026-12-03'], now)).toBe(1);
  });

  it('reports the week, the default goal and an at-risk streak', async () => {
    const card = await createCard(db, notebookId, { front: 'Q', back: 'A' });
    await gradeCard(db, card.id, Rating.Good, new Date('2026-12-03T10:00:00.000Z'));
    await gradeCard(db, card.id, Rating.Good, new Date('2026-12-04T10:00:00.000Z'));
    const summary = await userSummary(db, userId, new Date('2026-12-05T08:00:00.000Z'));
    expect(summary.dailyGoal).toBe(20);
    expect(summary.streak).toBe(2);
    expect(summary.streakAtRisk).toBe(true);
    expect(summary.week.map((day) => day.day)).toEqual([
      '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'
    ]);
    expect(summary.week.map((day) => day.reviewed)).toEqual([0, 0, 0, 0, 1, 1, 0]);

    await gradeCard(db, card.id, Rating.Good, new Date('2026-12-05T09:00:00.000Z'));
    const after = await userSummary(db, userId, new Date('2026-12-05T10:00:00.000Z'));
    expect(after.streak).toBe(3);
    expect(after.streakAtRisk).toBe(false);
    expect(after.reviewedToday).toBe(1);
  });

  it('saves a daily goal within bounds', async () => {
    const put = (body: unknown) =>
      dailyGoalPut(
        db,
        new Request('http://x/api/me/goal', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', cookie: `sl_session=${token}` },
          body: JSON.stringify(body)
        })
      );
    expect((await put({ dailyGoal: 50 })).status).toBe(200);
    expect((await userSummary(db, userId, new Date())).dailyGoal).toBe(50);
    expect((await put({ dailyGoal: 2 })).status).toBe(400);
    expect((await put({ dailyGoal: 12.5 })).status).toBe(400);
    expect((await put({ dailyGoal: '30' })).status).toBe(400);
  });

  it('saves a known avatar and returns it from /me', async () => {
    const put = (avatar: unknown) =>
      avatarPut(
        db,
        new Request('http://x/api/me/avatar', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', cookie: `sl_session=${token}` },
          body: JSON.stringify({ avatar })
        })
      );
    expect((await put('f3')).status).toBe(200);
    expect((await put('nope')).status).toBe(400);
    const res = await me(db, makeRequest(token));
    expect((await res.json()).avatar).toBe('f3');
  });
});
