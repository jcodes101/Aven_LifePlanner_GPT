import type { Goal, Milestone } from "../types";
import { mergeGoals } from "../utils/goals";

// Same shape as ConversationStore (src/services/conversationStore.ts): the
// UI only talks to this interface, so a database-backed version later can
// implement the same three methods without touching components.
export interface GoalStore {
  list(): Promise<GoalListResult>;
  save(goal: Goal): Promise<void>;
  remove(id: string): Promise<void>;
}

export type GoalListResult = {
  goals: Goal[];
  issues: string[];
};

export type GoalStorageErrorKind = "unavailable" | "quota";

export class GoalStorageError extends Error {
  readonly kind: GoalStorageErrorKind;

  constructor(kind: GoalStorageErrorKind, message: string) {
    super(message);
    this.name = "GoalStorageError";
    this.kind = kind;
  }
}

export const GOAL_STORAGE_VERSION = 1;
export const GOAL_STORAGE_PREFIX = "aven.goals";
export const GOAL_STORAGE_LIMITS = {
  maxGoals: 100,
  maxMilestonesPerGoal: 6,
  maxTitleChars: 80,
  maxMilestoneTitleChars: 100,
  maxTextFieldChars: 200,
} as const;

const DEFAULT_GOAL_TEXT_FIELD = "Not specified";

// Goals saved before currentStanding/targetTimeframe existed won't have
// them in storage, so this defaults rather than rejecting the whole goal.
function sanitizeGoalTextField(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_GOAL_TEXT_FIELD;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, GOAL_STORAGE_LIMITS.maxTextFieldChars) : DEFAULT_GOAL_TEXT_FIELD;
}

type StoredEnvelope = {
  version: number;
  goals: unknown[];
};

// Scopes saved goals to the simulated username, exactly like conversations.
// This is NOT security: sign-in is simulated.
export function storageKeyForGoals(userKey: string): string {
  const normalized = userKey.trim().toLowerCase() || "anonymous";
  return `${GOAL_STORAGE_PREFIX}.v${GOAL_STORAGE_VERSION}.${encodeURIComponent(normalized)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function sanitizeMilestone(raw: unknown): Milestone | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id) return null;
  if (typeof raw.title !== "string" || !raw.title.trim()) return null;
  const targetDate =
    typeof raw.targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.targetDate)
      && Number.isFinite(Date.parse(raw.targetDate))
      && new Date(raw.targetDate).toISOString().slice(0, 10) === raw.targetDate
      ? raw.targetDate
      : null;
  return {
    id: raw.id,
    title: raw.title.trim().slice(0, GOAL_STORAGE_LIMITS.maxMilestoneTitleChars),
    targetDate,
    done: raw.done === true,
  };
}

export function sanitizeGoal(raw: unknown): Goal | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id) return null;
  if (typeof raw.title !== "string" || !raw.title.trim()) return null;
  if (typeof raw.conversationId !== "string" || !raw.conversationId) return null;
  if (!isIsoDate(raw.createdAt) || !isIsoDate(raw.updatedAt)) return null;
  if (!Array.isArray(raw.milestones)) return null;

  const milestones = raw.milestones
    .map(sanitizeMilestone)
    .filter((milestone): milestone is Milestone => milestone !== null)
    .slice(0, GOAL_STORAGE_LIMITS.maxMilestonesPerGoal);

  return {
    id: raw.id,
    title: raw.title.trim().slice(0, GOAL_STORAGE_LIMITS.maxTitleChars),
    currentStanding: sanitizeGoalTextField((raw as { currentStanding?: unknown }).currentStanding),
    targetTimeframe: sanitizeGoalTextField((raw as { targetTimeframe?: unknown }).targetTimeframe),
    conversationId: raw.conversationId,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    milestones,
  };
}

function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error) && !isRecord(error)) return false;
  const { name, code } = error as { name?: string; code?: number };
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    code === 22 ||
    code === 1014
  );
}

function getBrowserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createLocalGoalStore(
  userKey: string,
  storage: Storage | null = getBrowserStorage(),
): GoalStore {
  const key = storageKeyForGoals(userKey);

  const read = (): GoalListResult => {
    if (!storage) {
      return { goals: [], issues: ["Saved goals aren't available in this browser."] };
    }

    let raw: string | null;
    try {
      raw = storage.getItem(key);
    } catch {
      return { goals: [], issues: ["Saved goals couldn't be read in this browser."] };
    }
    if (raw === null) return { goals: [], issues: [] };

    let envelope: unknown;
    try {
      envelope = JSON.parse(raw);
    } catch {
      envelope = null;
    }

    if (
      !isRecord(envelope) ||
      envelope.version !== GOAL_STORAGE_VERSION ||
      !Array.isArray(envelope.goals)
    ) {
      try {
        storage.setItem(`${key}.corrupt`, raw);
      } catch {
        // Best effort only.
      }
      return { goals: [], issues: ["Some saved goals were unreadable and couldn't be restored."] };
    }

    const stored = envelope as StoredEnvelope;
    const valid = stored.goals
      .map(sanitizeGoal)
      .filter((goal): goal is Goal => goal !== null);

    return {
      goals: mergeGoals(valid),
      issues:
        valid.length < stored.goals.length
          ? ["Some saved goals were unreadable and couldn't be restored."]
          : [],
    };
  };

  const write = (goals: Goal[]) => {
    if (!storage) {
      throw new GoalStorageError("unavailable", "Browser storage is unavailable.");
    }
    const envelope: StoredEnvelope = { version: GOAL_STORAGE_VERSION, goals };
    storage.setItem(key, JSON.stringify(envelope));
  };

  return {
    async list() {
      return read();
    },

    async save(goal) {
      const clean = sanitizeGoal(goal);
      if (!clean) return;

      const others = read().goals.filter((item) => item.id !== clean.id);
      let next = mergeGoals([clean], others).slice(0, GOAL_STORAGE_LIMITS.maxGoals);

      for (;;) {
        try {
          write(next);
          return;
        } catch (error) {
          if (error instanceof GoalStorageError) throw error;
          if (!isQuotaError(error)) {
            throw new GoalStorageError("unavailable", "Browser storage rejected the write.");
          }
          if (next.length <= 1) {
            throw new GoalStorageError("quota", "This goal is too large to save in browser storage.");
          }
          next = next
            .filter((item) => item.id === clean.id)
            .concat(next.filter((item) => item.id !== clean.id).slice(0, -1));
        }
      }
    },

    async remove(id) {
      const remaining = read().goals.filter((item) => item.id !== id);
      try {
        write(remaining);
      } catch (error) {
        if (error instanceof GoalStorageError) throw error;
        throw new GoalStorageError("unavailable", "Browser storage rejected the write.");
      }
    },
  };
}
