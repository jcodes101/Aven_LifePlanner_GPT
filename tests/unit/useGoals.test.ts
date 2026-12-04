import { act, renderHook, waitFor } from "@testing-library/react";
import { useGoals } from "../../src/hooks/useGoals";
import { createLocalGoalStore } from "../../src/services/goalStore";
import type { Goal } from "../../src/types";

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Become a nurse",
    currentStanding: "Not specified",
    targetTimeframe: "Not specified",
    conversationId: "conv-1",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    milestones: [
      { id: "m1", title: "Finish prereqs", targetDate: "2027-05-01", done: false },
    ],
    ...overrides,
  };
}

describe("useGoals", () => {
  test("goalsFor returns [] before a store is open, and [] for a null conversationId", () => {
    const { result } = renderHook(() => useGoals());
    expect(result.current.goalsFor("conv-1")).toEqual([]);
    expect(result.current.goalsFor(null)).toEqual([]);
  });

  test("saveGoals stores goals, scoped by conversationId, and persists them", async () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));

    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    const saved = result.current.goalsFor("conv-1");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      id: "g1",
      title: "Become a nurse",
      conversationId: "conv-1",
      milestones: [
        { id: "m1", title: "Finish prereqs", targetDate: "2027-05-01", done: false },
      ],
    });
    expect(result.current.goalsFor("conv-2")).toEqual([]);

    await waitFor(() =>
      expect(createLocalGoalStore("alex").list()).resolves.toMatchObject({
        goals: [
          {
            id: "g1",
            title: "Become a nurse",
            conversationId: "conv-1",
            milestones: [
              { id: "m1", title: "Finish prereqs", targetDate: "2027-05-01", done: false },
            ],
          },
        ],
      }),
    );
  });

  test("saveGoals removes the conversation's old goals from storage on re-extract", async () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    await waitFor(() =>
      expect(createLocalGoalStore("alex").list()).resolves.toMatchObject({
        goals: [{ id: "g1" }],
      }),
    );

    act(() =>
      result.current.saveGoals("conv-1", [
        makeGoal({ id: "g2", title: "Become a pilot" }),
      ]),
    );

    await waitFor(async () => {
      const { goals: stored } = await createLocalGoalStore("alex").list();
      expect(stored).toHaveLength(1);
      expect(stored[0].id).toBe("g2");
    });
  });

  test("toggleMilestone flips a milestone's done flag", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.toggleMilestone("g1", "m1"));
    expect(result.current.goalsFor("conv-1")[0].milestones[0].done).toBe(true);

    act(() => result.current.toggleMilestone("g1", "m1"));
    expect(result.current.goalsFor("conv-1")[0].milestones[0].done).toBe(false);
  });

  test("deleteGoal removes a goal", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.deleteGoal("g1"));
    expect(result.current.goalsFor("conv-1")).toEqual([]);
  });

  test("updateGoal patches title/currentStanding/targetTimeframe", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() =>
      result.current.updateGoal("g1", {
        title: "Become an RN",
        currentStanding: "Finished year one.",
      }),
    );

    const [goal] = result.current.goalsFor("conv-1");
    expect(goal.title).toBe("Become an RN");
    expect(goal.currentStanding).toBe("Finished year one.");
    expect(goal.targetTimeframe).toBe("Not specified");
  });

  test("addMilestone appends a new milestone with done:false", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.addMilestone("g1", "Pass the NCLEX"));

    const [goal] = result.current.goalsFor("conv-1");
    expect(goal.milestones).toHaveLength(2);
    expect(goal.milestones[1]).toMatchObject({ title: "Pass the NCLEX", done: false, targetDate: null });
  });

  test("updateMilestone patches a milestone's title/targetDate", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.updateMilestone("g1", "m1", { targetDate: "2028-01-01" }));

    const [goal] = result.current.goalsFor("conv-1");
    expect(goal.milestones[0].targetDate).toBe("2028-01-01");
    expect(goal.milestones[0].title).toBe("Finish prereqs");
  });

  test("deleteMilestone removes a milestone from its goal", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.deleteMilestone("g1", "m1"));

    expect(result.current.goalsFor("conv-1")[0].milestones).toEqual([]);
  });

  test("addGoal creates a new blank goal scoped to a conversation", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));

    act(() => result.current.addGoal("conv-1", "Learn Spanish"));

    const [goal] = result.current.goalsFor("conv-1");
    expect(goal.title).toBe("Learn Spanish");
    expect(goal.currentStanding).toBe("Not specified");
    expect(goal.targetTimeframe).toBe("Not specified");
    expect(goal.milestones).toEqual([]);
    expect(typeof goal.id).toBe("string");
    expect(goal.id.length).toBeGreaterThan(0);
  });

  test("closeStore clears in-memory goals", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.closeStore());
    expect(result.current.goalsFor("conv-1")).toEqual([]);
  });
});
