import {
  daysUntil,
  formatDueLabel,
  goalProgress,
  sortGoalsByUrgency,
  sortMilestonesByUrgency,
  urgencyFor,
} from "../../src/utils/goalTimeline";
import type { Goal, Milestone } from "../../src/types";

const NOW = new Date("2026-12-03T12:00:00.000Z");

function milestone(overrides: Partial<Milestone> = {}): Milestone {
  return { id: "m1", title: "A step", targetDate: null, done: false, ...overrides };
}

describe("daysUntil", () => {
  test("returns null when there is no date", () => {
    expect(daysUntil(null, NOW)).toBeNull();
  });

  test("counts whole days from today, ignoring time of day", () => {
    expect(daysUntil("2026-12-10", NOW)).toBe(7);
    expect(daysUntil("2026-12-03", NOW)).toBe(0);
    expect(daysUntil("2026-11-26", NOW)).toBe(-7);
  });
});

describe("urgencyFor", () => {
  test("is 'overdue' for a past date, 'soon' within 7 days, 'future' beyond that", () => {
    expect(urgencyFor(milestone({ targetDate: "2026-11-26" }), NOW)).toBe("overdue");
    expect(urgencyFor(milestone({ targetDate: "2026-12-05" }), NOW)).toBe("soon");
    expect(urgencyFor(milestone({ targetDate: "2027-01-01" }), NOW)).toBe("future");
  });

  test("is 'none' for a done milestone or one with no date", () => {
    expect(urgencyFor(milestone({ targetDate: "2026-11-01", done: true }), NOW)).toBe("none");
    expect(urgencyFor(milestone({ targetDate: null }), NOW)).toBe("none");
  });
});

describe("formatDueLabel", () => {
  test("describes overdue, today, future, done, and no-date milestones", () => {
    expect(formatDueLabel(milestone({ targetDate: "2026-11-26" }), NOW)).toBe("7d overdue");
    expect(formatDueLabel(milestone({ targetDate: "2026-12-03" }), NOW)).toBe("Due today");
    expect(formatDueLabel(milestone({ targetDate: "2026-12-10" }), NOW)).toBe("Due in 7d");
    expect(formatDueLabel(milestone({ targetDate: "2026-12-10", done: true }), NOW)).toBe("Done");
    expect(formatDueLabel(milestone({ targetDate: null }), NOW)).toBe("No date set");
  });
});

describe("sortMilestonesByUrgency", () => {
  test("orders overdue/soon first, undated after dated, done last", () => {
    const soon = milestone({ id: "soon", targetDate: "2026-12-05" });
    const future = milestone({ id: "future", targetDate: "2027-06-01" });
    const undated = milestone({ id: "undated", targetDate: null });
    const done = milestone({ id: "done", targetDate: "2026-12-04", done: true });

    expect(sortMilestonesByUrgency([done, future, undated, soon], NOW).map((m) => m.id)).toEqual([
      "soon",
      "future",
      "undated",
      "done",
    ]);
  });
});

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "A goal",
    conversationId: "c1",
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    milestones: [],
    ...overrides,
  };
}

describe("goalProgress", () => {
  test("counts done vs total milestones", () => {
    expect(
      goalProgress(
        goal({
          milestones: [milestone({ done: true }), milestone({ id: "m2", done: false })],
        }),
      ),
    ).toEqual({ done: 1, total: 2 });
  });
});

describe("sortGoalsByUrgency", () => {
  test("orders goals by their nearest not-done milestone", () => {
    const soonGoal = goal({ id: "soon-goal", milestones: [milestone({ targetDate: "2026-12-04" })] });
    const laterGoal = goal({ id: "later-goal", milestones: [milestone({ targetDate: "2027-01-01" })] });
    const doneGoal = goal({
      id: "done-goal",
      milestones: [milestone({ targetDate: "2026-12-04", done: true })],
    });

    expect(
      sortGoalsByUrgency([doneGoal, laterGoal, soonGoal], NOW).map((g) => g.id),
    ).toEqual(["soon-goal", "later-goal", "done-goal"]);
  });
});
