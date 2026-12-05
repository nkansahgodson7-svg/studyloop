import type { Client } from '@libsql/client';
import { type } from 'arktype';
import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from './auth';
import { streakDaysForUser } from './cards';

export const DEFAULT_DAILY_GOAL = 20;
export const DAILY_GOAL_MIN = 5;
export const DAILY_GOAL_MAX = 500;
const WEEK_DAYS = 7;

export interface DayActivity {
  /** UTC date, YYYY-MM-DD. */
  day: string;
  /** Distinct cards reviewed that day. */
  reviewed: number;
}

export interface UserSummary {
  streak: number;
  dueTotal: number;
  cardsTotal: number;
  mastery: number;
  reviewedToday: number;
  /** Cards per day the user aims to review. */
  dailyGoal: number;
  /** True when the streak is alive but nothing has been reviewed today yet. */
  streakAtRisk: boolean;
  /** The last seven days, oldest first, ending today. */
  week: DayActivity[];
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function userSummary(db: Client, userId: number, now: Date): Promise<UserSummary> {
  const nowISO = now.toISOString();
  const weekStart = new Date(`${utcDay(now)}T00:00:00.000Z`);
  weekStart.setUTCDate(weekStart.getUTCDate() - (WEEK_DAYS - 1));
  const [streak, counts, activity, goal] = await Promise.all([
    streakDaysForUser(db, userId, now),
    db.execute({
      sql: `SELECT COUNT(*) AS total,
                   SUM(CASE WHEN r.due <= ? THEN 1 ELSE 0 END) AS due,
                   SUM(CASE WHEN r.state >= 3 THEN 3 ELSE r.state END) AS mastery_sum
            FROM reviews r
            JOIN cards c ON c.id = r.card_id
            JOIN notebooks nb ON nb.id = c.notebook_id
            WHERE nb.user_id = ?`,
      args: [nowISO, userId]
    }),
    db.execute({
      sql: `SELECT substr(r.graded_at, 1, 10) AS day, COUNT(DISTINCT r.card_id) AS n
            FROM review_log r
            JOIN cards c ON c.id = r.card_id
            JOIN notebooks nb ON nb.id = c.notebook_id
            WHERE nb.user_id = ? AND r.graded_at >= ? AND substr(r.graded_at, 1, 10) <= ?
            GROUP BY day`,
      args: [userId, weekStart.toISOString(), utcDay(now)]
    }),
    db.execute({ sql: 'SELECT daily_goal FROM users WHERE id = ?', args: [userId] })
  ]);

  const perDay = new Map(activity.rows.map((row) => [String(row['day']), Number(row['n'])]));
  const week: DayActivity[] = [];
  for (let offset = 0; offset < WEEK_DAYS; offset += 1) {
    const date = new Date(weekStart);
    date.setUTCDate(weekStart.getUTCDate() + offset);
    const day = utcDay(date);
    week.push({ day, reviewed: perDay.get(day) ?? 0 });
  }
  const reviewedToday = week[week.length - 1]?.reviewed ?? 0;

  const row = counts.rows[0];
  const total = row ? Number(row.total) : 0;
  const due = row ? Number(row.due ?? 0) : 0;
  const masterySum = row ? Number(row.mastery_sum ?? 0) : 0;
  const storedGoal = Number(goal.rows[0]?.['daily_goal']);
  return {
    streak,
    dueTotal: due,
    cardsTotal: total,
    mastery: total === 0 ? 0 : Math.round((masterySum / (total * 3)) * 100),
    reviewedToday,
    dailyGoal: Number.isInteger(storedGoal) && storedGoal > 0 ? storedGoal : DEFAULT_DAILY_GOAL,
    streakAtRisk: streak > 0 && reviewedToday === 0,
    week
  };
}

export async function summaryGet(db: Client, req: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(db, req);
    return NextResponse.json(await userSummary(db, user.id, new Date()));
  } catch (error) {
    return errorResponse(error);
  }
}

const GoalBody = type({ dailyGoal: 'number.integer' });

/** PUT /api/me/goal — sets how many cards a day the user aims to review. */
export async function dailyGoalPut(db: Client, req: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(db, req);
    let parsed: unknown;
    try {
      parsed = await req.json();
    } catch {
      return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 });
    }
    const body = GoalBody(parsed);
    if (
      body instanceof type.errors ||
      body.dailyGoal < DAILY_GOAL_MIN ||
      body.dailyGoal > DAILY_GOAL_MAX
    ) {
      return NextResponse.json(
        { error: `daily goal must be a whole number from ${DAILY_GOAL_MIN} to ${DAILY_GOAL_MAX}` },
        { status: 400 }
      );
    }
    await db.execute({
      sql: 'UPDATE users SET daily_goal = ? WHERE id = ?',
      args: [body.dailyGoal, user.id]
    });
    return NextResponse.json({ dailyGoal: body.dailyGoal });
  } catch (error) {
    return errorResponse(error);
  }
}
