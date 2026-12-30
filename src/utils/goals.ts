import type { ExtractedGoal, Goal } from "../types";

// Converts what the server returned into what the client actually stores:
// adds conversation bookkeeping and marks every milestone not-yet-done.
export function toPersistedGoal(
  extracted: ExtractedGoal,
  conversationId: string,
  now: string,
): Goal {
  return {
    id: extracted.id,
    title: extracted.title,
    currentStanding: extracted.currentStanding,
    targetTimeframe: extracted.targetTimeframe,
    conversationId,
    createdAt: now,
    updatedAt: now,
    milestones: extracted.milestones.map((milestone) => ({
      ...milestone,
      done: false,
    })),
  };
}

// Combines goal lists by id, keeping whichever copy was updated most
// recently — the same reconciliation strategy already used for
// conversations (see utils/conversations.ts mergeConversations).
export function mergeGoals(...lists: Goal[][]): Goal[] {
  const byId = new Map<string, Goal>();
  for (const list of lists) {
    for (const goal of list) {
      const existing = byId.get(goal.id);
      if (!existing || Date.parse(goal.updatedAt) >= Date.parse(existing.updatedAt)) {
        byId.set(goal.id, goal);
      }
    }
  }
  return [...byId.values()];
}
