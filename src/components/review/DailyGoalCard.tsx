"use client";

import { useEffect, useState } from "react";
import { Ring } from "@/components/ui/Ring";
import { SheetFrame, useSheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { Icon, plural } from "@/components/ui/icons";
import { summaryCache } from "@/lib/client/cache";
import { DAILY_GOAL_PRESETS, type UserSummary } from "@/lib/client/summary";

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" });

/** Subscribes to the shared summary cache and refreshes it on mount. */
export function useSummary(): UserSummary | null {
  const [summary, setSummary] = useState(() => summaryCache.get());
  useEffect(() => {
    const unsubscribe = summaryCache.subscribe(setSummary);
    void summaryCache.load().catch(() => undefined);
    return unsubscribe;
  }, []);
  return summary;
}

function streakLine(summary: UserSummary): string {
  if (summary.streak === 0) return "Review a card to start a streak.";
  if (summary.streakAtRisk) return `Review today to keep your ${summary.streak}-day streak.`;
  return `${summary.streak}-day streak — keep it going tomorrow.`;
}

/**
 * Today's progress toward the daily goal, the current streak, and the last
 * seven days of review activity. Shown at the top of the Review tab.
 */
export function DailyGoalCard() {
  const summary = useSummary();
  const { open } = useSheet();

  if (!summary) {
    return (
      <div className="card goal-card" role="status" aria-label="Loading today's progress">
        <Skeleton height={76} width={76} radius="50%" />
        <div className="grow stack--8">
          <Skeleton height={12} width={90} />
          <Skeleton height={18} width="70%" />
          <Skeleton height={22} width="90%" />
        </div>
      </div>
    );
  }

  const goal = Math.max(1, summary.dailyGoal);
  const done = summary.reviewedToday;
  const met = done >= goal;
  const busiest = Math.max(goal, ...summary.week.map((day) => day.reviewed));

  return (
    <div className={`card goal-card${met ? " goal-card--met" : ""}`}>
      <Ring pct={done / goal} size={76} stroke={7} light value={String(done)} label={`of ${goal}`} />
      <div className="goal-card__main">
        <div className="goal-card__head">
          <p className="eyebrow">{met ? "Goal reached ✓" : `${goal - done} to go`}</p>
          <span
            className={`chip ${summary.streakAtRisk ? "chip--accent" : "chip--brand"}`}
            title={streakLine(summary)}
          >
            <Icon name="flame" size={13} /> {summary.streak}
          </span>
        </div>
        <p className="goal-card__line">
          {met
            ? `Goal met — ${plural(done, "card")} reviewed today.`
            : `${done} of ${goal} done. ${streakLine(summary)}`}
        </p>
        <div className="goal-week" aria-label="Cards reviewed in the last seven days">
          {summary.week.map((day, index) => {
            const isToday = index === summary.week.length - 1;
            // Any activity shows at least a third of the bar, so light days stay visible.
            const height = day.reviewed === 0 ? 0 : Math.max(0.34, day.reviewed / busiest);
            return (
              <div
                key={day.day}
                className={`goal-week__day${isToday ? " is-today" : ""}${day.reviewed >= goal ? " is-met" : ""}`}
                title={`${day.day}: ${plural(day.reviewed, "card")}`}
              >
                <span className="goal-week__bar">
                  <span style={{ height: `${Math.round(height * 100)}%` }} />
                </span>
                <span className="goal-week__label">{WEEKDAY.format(new Date(`${day.day}T12:00:00Z`))}</span>
              </div>
            );
          })}
        </div>
        <button
          className="goal-card__edit"
          type="button"
          onClick={() => open(<DailyGoalSheet current={summary.dailyGoal} />)}
        >
          Daily goal: {goal} cards <Icon name="edit" size={13} />
        </button>
      </div>
    </div>
  );
}

/** Picker for the daily review goal. Also opened from Settings. */
export function DailyGoalSheet({ current }: { current: number }) {
  const { close, back } = useSheet();
  const { toast } = useToast();
  const [saving, setSaving] = useState<number | null>(null);

  async function choose(goal: number) {
    if (saving !== null) return;
    setSaving(goal);
    // Optimistic: show the new goal at once; roll back if the save fails.
    const cached = summaryCache.get();
    if (cached) summaryCache.set({ ...cached, dailyGoal: goal });
    try {
      const res = await fetch("/api/me/goal", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dailyGoal: goal })
      });
      if (!res.ok) throw new Error(`goal save failed: ${res.status}`);
      toast(`Daily goal set to ${goal} cards`);
      close();
    } catch {
      if (cached) summaryCache.set(cached);
      toast("Couldn't save your goal. Check your connection and try again.");
      setSaving(null);
    }
  }

  return (
    <SheetFrame
      title="Daily goal"
      sub="How many cards do you want to review each day?"
      body={
        <div className="goal-presets" role="radiogroup" aria-label="Daily goal">
          {DAILY_GOAL_PRESETS.map((goal) => (
            <button
              key={goal}
              type="button"
              role="radio"
              aria-checked={goal === current}
              className={`goal-preset${goal === current ? " is-active" : ""}`}
              disabled={saving !== null}
              aria-busy={saving === goal}
              onClick={() => void choose(goal)}
            >
              <strong>{goal}</strong>
              <span>
                {goal <= 10 ? "Light" : goal <= 20 ? "Steady" : goal <= 30 ? "Focused" : goal <= 50 ? "Intense" : "Exam mode"}
              </span>
            </button>
          ))}
        </div>
      }
      foot={
        <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={back}>
          Cancel
        </button>
      }
    />
  );
}
