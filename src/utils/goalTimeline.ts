import type { Goal, Milestone } from "../types";

export type Urgency = "overdue" | "soon" | "future" | "none";

const DAY_MS = 86400000;
const SOON_WINDOW_DAYS = 7;

export function daysUntil(targetDate: string | null, now: Date = new Date()): number | null {
  if (!targetDate) return null;
  const target = new Date(`${targetDate}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return null;
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target.getTime() - startOfToday) / DAY_MS);
}

export function urgencyFor(milestone: Milestone, now: Date = new Date()): Urgency {
  if (milestone.done) return "none";
  const days = daysUntil(milestone.targetDate, now);
  if (days === null) return "none";
  if (days < 0) return "overdue";
  if (days <= SOON_WINDOW_DAYS) return "soon";
  return "future";
}

export function formatDueLabel(milestone: Milestone, now: Date = new Date()): string {
  if (milestone.done) return "Done";
  const days = daysUntil(milestone.targetDate, now);
  if (days === null) return "No date set";
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  return `Due in ${days}d`;
}

// Done milestones sort last; among not-done, nearer dates first, undated
// milestones after every dated one.
function sortKey(milestone: Milestone, now: Date): number {
  if (milestone.done) return Number.POSITIVE_INFINITY;
  const days = daysUntil(milestone.targetDate, now);
  return days === null ? Number.MAX_SAFE_INTEGER : days;
}

export function sortMilestonesByUrgency(
  milestones: Milestone[],
  now: Date = new Date(),
): Milestone[] {
  return [...milestones].sort((a, b) => sortKey(a, now) - sortKey(b, now));
}

export function goalProgress(goal: Goal): { done: number; total: number } {
  return {
    done: goal.milestones.filter((milestone) => milestone.done).length,
    total: goal.milestones.length,
  };
}

export function sortGoalsByUrgency(goals: Goal[], now: Date = new Date()): Goal[] {
  const keyFor = (goal: Goal) => {
    const upcoming = goal.milestones
      .filter((milestone) => !milestone.done)
      .map((milestone) => sortKey(milestone, now));
    return upcoming.length > 0 ? Math.min(...upcoming) : Number.POSITIVE_INFINITY;
  };
  return [...goals].sort((a, b) => keyFor(a) - keyFor(b));
}
