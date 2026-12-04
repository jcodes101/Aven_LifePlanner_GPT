import { useCallback, useEffect, useRef, useState } from "react";
import { GoalStorageError, type GoalStore } from "../services/goalStore";
import type { Goal } from "../types";
import { mergeGoals } from "../utils/goals";

// Mirrors useConversations.ts exactly: owns the in-memory list and
// persistence, one GoalStore opened at sign-in and closed at sign-out.
export function useGoals() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [storageNotice, setStorageNotice] = useState("");
  const store = useRef<GoalStore | null>(null);
  const loadToken = useRef(0);
  const unsavedIds = useRef(new Set<string>());

  const openStore = useCallback((nextStore: GoalStore) => {
    const token = ++loadToken.current;
    store.current = nextStore;
    setGoals([]);
    setStorageNotice("");

    nextStore
      .list()
      .then(({ goals: saved, issues }) => {
        if (token !== loadToken.current) return;
        setGoals((current) => mergeGoals(saved, current));
        if (issues.length > 0) setStorageNotice(issues[0]);
      })
      .catch(() => {
        if (token !== loadToken.current) return;
        setStorageNotice("Saved goals couldn't be loaded.");
      });
  }, []);

  const closeStore = useCallback(() => {
    loadToken.current += 1;
    store.current = null;
    unsavedIds.current.clear();
    setGoals([]);
    setStorageNotice("");
  }, []);

  useEffect(() => {
    const currentStore = store.current;
    if (!currentStore || unsavedIds.current.size === 0) return;
    const ids = [...unsavedIds.current];
    unsavedIds.current.clear();

    ids.forEach((id) => {
      const goal = goals.find((item) => item.id === id);
      if (!goal) return;
      currentStore.save(goal).catch((error: unknown) => {
        if (store.current !== currentStore) return;
        setStorageNotice(
          error instanceof GoalStorageError && error.kind === "quota"
            ? "Browser storage is full, so this goal couldn't be saved. It will be lost if you refresh."
            : "This goal couldn't be saved in this browser. It will be lost if you refresh.",
        );
      });
    });
  }, [goals]);

  const saveGoals = useCallback((conversationId: string, extracted: Goal[]) => {
    const now = new Date().toISOString();
    setGoals((current) => {
      const stamped = extracted.map((goal) => ({
        ...goal,
        conversationId,
        updatedAt: now,
      }));
      stamped.forEach((goal) => unsavedIds.current.add(goal.id));
      const replacedIds = current
        .filter((item) => item.conversationId === conversationId)
        .map((item) => item.id);
      const others = current.filter((item) => item.conversationId !== conversationId);
      const currentStore = store.current;
      if (currentStore) {
        replacedIds.forEach((id) => {
          currentStore.remove(id).catch(() => {
            if (store.current !== currentStore) return;
            setStorageNotice("This goal couldn't be deleted in this browser.");
          });
        });
      }
      return mergeGoals(stamped, others);
    });
  }, []);

  const toggleMilestone = useCallback((goalId: string, milestoneId: string) => {
    setGoals((current) =>
      current.map((goal) => {
        if (goal.id !== goalId) return goal;
        unsavedIds.current.add(goal.id);
        return {
          ...goal,
          updatedAt: new Date().toISOString(),
          milestones: goal.milestones.map((milestone) =>
            milestone.id === milestoneId ? { ...milestone, done: !milestone.done } : milestone,
          ),
        };
      }),
    );
  }, []);

  const deleteGoal = useCallback((goalId: string) => {
    setGoals((current) => current.filter((goal) => goal.id !== goalId));
    store.current?.remove(goalId).catch(() => {
      setStorageNotice("This goal couldn't be deleted in this browser.");
    });
  }, []);

  const goalsFor = useCallback(
    (conversationId: string | null) =>
      conversationId === null ? [] : goals.filter((goal) => goal.conversationId === conversationId),
    [goals],
  );

  return {
    goals,
    goalsFor,
    storageNotice,
    openStore,
    closeStore,
    saveGoals,
    toggleMilestone,
    deleteGoal,
  };
}
