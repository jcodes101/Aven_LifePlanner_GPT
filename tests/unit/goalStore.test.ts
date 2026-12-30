import {
  createLocalGoalStore,
  sanitizeGoal,
  storageKeyForGoals,
  GoalStorageError,
} from "../../src/services/goalStore";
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

function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

describe("sanitizeGoal", () => {
  test("accepts a well-formed goal", () => {
    expect(sanitizeGoal(makeGoal())).toEqual(makeGoal());
  });

  test("rejects a goal with no id, missing timestamps, or a non-array milestones", () => {
    expect(sanitizeGoal({ ...makeGoal(), id: "" })).toBeNull();
    expect(sanitizeGoal({ ...makeGoal(), createdAt: "not a date" })).toBeNull();
    expect(sanitizeGoal({ ...makeGoal(), milestones: "nope" })).toBeNull();
  });

  test("defaults currentStanding/targetTimeframe to 'Not specified' for goals saved before this field existed", () => {
    const raw = makeGoal();
    // @ts-expect-error -- simulating a pre-upgrade stored record
    delete raw.currentStanding;
    // @ts-expect-error -- simulating a pre-upgrade stored record
    delete raw.targetTimeframe;
    expect(sanitizeGoal(raw)?.currentStanding).toBe("Not specified");
    expect(sanitizeGoal(raw)?.targetTimeframe).toBe("Not specified");
  });

  test("defaults a missing milestone 'done' flag to false", () => {
    const raw = makeGoal();
    // @ts-expect-error -- simulating an older/partial record
    delete raw.milestones[0].done;
    expect(sanitizeGoal(raw)?.milestones[0].done).toBe(false);
  });
});

describe("createLocalGoalStore", () => {
  test("round-trips a saved goal through list()", async () => {
    const storage = fakeStorage();
    const store = createLocalGoalStore("alex", storage);
    await store.save(makeGoal());

    const { goals, issues } = await store.list();
    expect(goals).toEqual([makeGoal()]);
    expect(issues).toEqual([]);
  });

  test("keys storage per user, like conversations do", () => {
    expect(storageKeyForGoals("Alex")).toBe(storageKeyForGoals("alex"));
    expect(storageKeyForGoals("alex")).not.toBe(storageKeyForGoals("sam"));
  });

  test("remove() deletes a saved goal", async () => {
    const storage = fakeStorage();
    const store = createLocalGoalStore("alex", storage);
    await store.save(makeGoal());
    await store.remove("g1");

    expect((await store.list()).goals).toEqual([]);
  });

  test("throws GoalStorageError when storage is unavailable", async () => {
    const store = createLocalGoalStore("alex", null);
    await expect(store.save(makeGoal())).rejects.toBeInstanceOf(GoalStorageError);
  });
});
