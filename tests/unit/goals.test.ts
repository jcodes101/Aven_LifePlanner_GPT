import { mergeGoals, toPersistedGoal } from "../../src/utils/goals";
import type { ExtractedGoal, Goal } from "../../src/types";

describe("toPersistedGoal", () => {
  test("stamps an extracted goal with conversation id, timestamps, and done:false milestones", () => {
    const extracted: ExtractedGoal = {
      id: "g1",
      title: "Become a nurse",
      currentStanding: "Finished one semester of prereqs.",
      targetTimeframe: "18 months.",
      milestones: [{ id: "m1", title: "Finish prereqs", targetDate: "2027-05-01" }],
    };

    expect(toPersistedGoal(extracted, "conv-1", "2026-12-01T00:00:00.000Z")).toEqual({
      id: "g1",
      title: "Become a nurse",
      currentStanding: "Finished one semester of prereqs.",
      targetTimeframe: "18 months.",
      conversationId: "conv-1",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      milestones: [
        { id: "m1", title: "Finish prereqs", targetDate: "2027-05-01", done: false },
      ],
    });
  });
});

describe("mergeGoals", () => {
  const base = (overrides: Partial<Goal> = {}): Goal => ({
    id: "g1",
    title: "Become a nurse",
    currentStanding: "Not specified",
    targetTimeframe: "Not specified",
    conversationId: "conv-1",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    milestones: [],
    ...overrides,
  });

  test("keeps whichever copy of a goal was updated most recently", () => {
    const older = base({ updatedAt: "2026-12-01T00:00:00.000Z", title: "Old title" });
    const newer = base({ updatedAt: "2026-12-02T00:00:00.000Z", title: "New title" });

    expect(mergeGoals([older], [newer])).toEqual([newer]);
    expect(mergeGoals([newer], [older])).toEqual([newer]);
  });

  test("keeps goals with different ids from both lists", () => {
    const a = base({ id: "g1" });
    const b = base({ id: "g2" });
    expect(mergeGoals([a], [b]).map((g) => g.id).sort()).toEqual(["g1", "g2"]);
  });
});
