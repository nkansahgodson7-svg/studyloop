export interface DayActivity {
  day: string;
  reviewed: number;
}

export interface UserSummary {
  streak: number;
  dueTotal: number;
  cardsTotal: number;
  mastery: number;
  reviewedToday: number;
  dailyGoal: number;
  streakAtRisk: boolean;
  week: DayActivity[];
}

export const DAILY_GOAL_PRESETS = [10, 20, 30, 50, 100] as const;
