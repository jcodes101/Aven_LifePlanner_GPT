# Goal Tools and Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give goals a real, persisted home; replace the free-text JSON goal-extraction call with a forced Gemini function call; add small deterministic (non-AI) QOL polish on top; and fix the background-animation performance problem in `App.tsx`.

**Architecture:** Goals follow the exact same client-side persistence pattern conversations already use (`localStorage`, one `GoalStore`/`useGoals` pair mirroring `ConversationStore`/`useConversations`). The server gains a provider-agnostic `tools`/`forceTool` request field; Gemini's implementation turns that into a forced `functionDeclarations` call, replacing the fragile free-text-JSON path for goal extraction specifically. All new UI logic (urgency badges, progress, sorting) is plain arithmetic — no new AI calls.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind v4, framer-motion, Jest + Testing Library (client), Node `node:http` + Jest (server), Gemini `generateContent` REST API.

**Spec:** `docs/superpowers/specs/2026-12-03-goal-tools-and-performance-design.md`

## Global Constraints

- Every new/changed file must keep `npx tsc -b` (client) and `npx tsc -p tsconfig.server.json --noEmit` (server) clean.
- No new runtime dependencies — everything here is buildable with what's already in `package.json`.
- Goals persist in `localStorage` only (no server DB, no real accounts) — explicitly out of scope per the spec.
- Follow TDD: write the failing test, watch it fail, write minimal code, watch it pass, commit.
- Commit after every task with `Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>`.

---

## Task 1: Performance — stop animating blur infinitely, respect reduced motion, pause when hidden

**Files:**
- Create: `src/utils/backgroundMotion.ts`
- Create: `src/hooks/useTabVisible.ts`
- Test: `tests/unit/backgroundMotion.test.ts`
- Test: `tests/unit/useTabVisible.test.ts`
- Modify: `src/App.tsx` (background layers, ~lines 787–862)

**Interfaces:**
- Produces: `backgroundLoopTransition(durationSeconds: number, opts: { reducedMotion: boolean; paused: boolean }): { duration: number } | { duration: number; repeat: number; ease: string }`
- Produces: `useTabVisible(): boolean`

- [ ] **Step 1: Write the failing test for `backgroundLoopTransition`**

Create `tests/unit/backgroundMotion.test.ts`:

```ts
import { backgroundLoopTransition } from "../../src/utils/backgroundMotion";

describe("backgroundLoopTransition", () => {
  test("loops forever at the given duration when motion is allowed and the tab is visible", () => {
    expect(backgroundLoopTransition(18, { reducedMotion: false, paused: false })).toEqual({
      duration: 18,
      repeat: Infinity,
      ease: "easeInOut",
    });
  });

  test("stops looping when reduced motion is preferred", () => {
    expect(backgroundLoopTransition(18, { reducedMotion: true, paused: false })).toEqual({
      duration: 0,
    });
  });

  test("stops looping when the tab is paused (backgrounded)", () => {
    expect(backgroundLoopTransition(18, { reducedMotion: false, paused: true })).toEqual({
      duration: 0,
    });
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/unit/backgroundMotion.test.ts`
Expected: FAIL — `Cannot find module '../../src/utils/backgroundMotion'`

- [ ] **Step 3: Implement `backgroundMotion.ts`**

Create `src/utils/backgroundMotion.ts`:

```ts
export type LoopTransition =
  | { duration: number }
  | { duration: number; repeat: number; ease: string };

// Animating blur/filter across a full-viewport layer, forever, is one of
// the most expensive things a browser repaints every frame. A user's
// reduced-motion preference and the tab being backgrounded should both stop
// it outright, not just make it invisible while it keeps burning CPU.
export function backgroundLoopTransition(
  durationSeconds: number,
  { reducedMotion, paused }: { reducedMotion: boolean; paused: boolean },
): LoopTransition {
  if (reducedMotion || paused) return { duration: 0 };
  return { duration: durationSeconds, repeat: Infinity, ease: "easeInOut" };
}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx jest tests/unit/backgroundMotion.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Write the failing test for `useTabVisible`**

Create `tests/unit/useTabVisible.test.ts`:

```ts
import { act, renderHook } from "@testing-library/react";
import { useTabVisible } from "../../src/hooks/useTabVisible";

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

describe("useTabVisible", () => {
  afterEach(() => setVisibility("visible"));

  test("starts true when the document is visible", () => {
    setVisibility("visible");
    const { result } = renderHook(() => useTabVisible());
    expect(result.current).toBe(true);
  });

  test("becomes false when the tab is backgrounded, and true again when it returns", () => {
    const { result } = renderHook(() => useTabVisible());

    act(() => {
      setVisibility("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(false);

    act(() => {
      setVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(true);
  });
});
```

- [ ] **Step 6: Run it and watch it fail**

Run: `npx jest tests/unit/useTabVisible.test.ts`
Expected: FAIL — `Cannot find module '../../src/hooks/useTabVisible'`

- [ ] **Step 7: Implement `useTabVisible.ts`**

Create `src/hooks/useTabVisible.ts`:

```ts
import { useEffect, useState } from "react";

function isVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

// Pauses purely decorative work (background animation loops) while the tab
// is backgrounded, where the user can't see it and it's wasted CPU.
export function useTabVisible(): boolean {
  const [visible, setVisible] = useState(isVisible);

  useEffect(() => {
    const onChange = () => setVisible(isVisible());
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return visible;
}
```

- [ ] **Step 8: Run it and watch it pass**

Run: `npx jest tests/unit/useTabVisible.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 9: Wire both into `App.tsx` and collapse two blurred layers into one**

In `src/App.tsx`, add imports near the top (alongside the other `./hooks`/`./utils` imports):

```ts
import { backgroundLoopTransition } from "./utils/backgroundMotion";
import { useTabVisible } from "./hooks/useTabVisible";
```

Inside `function App()`, near the other top-level hooks (right after `const prefersReducedMotion = useReducedMotion();`), add:

```ts
  const tabVisible = useTabVisible();
```

Find this block (currently three animated layers: the mode-gradient `AnimatePresence` block, then two separate `-inset-[18%_-10%]` blurred `motion.div`s):

```tsx
        <motion.div
          className="absolute -inset-[18%_-10%] bg-[radial-gradient(circle_at_center,var(--env-glow)_0%,transparent_38%)] opacity-90 blur-[30px]"
          style={{
            ["--env-glow" as string]: MODE_THEMES[selectedMode].background.glow,
          }}
          animate={{ scale: prefersReducedMotion ? 1 : [1, 1.14, 1] }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 18, repeat: Infinity, ease: "easeInOut" }
          }
        />
        <motion.div
          className="absolute -inset-[18%_-10%] bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.35)_0%,transparent_56%)] opacity-80 blur-[18px]"
          animate={{ scale: prefersReducedMotion ? 1 : [1, 1.08, 1] }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 12, repeat: Infinity, ease: "easeInOut" }
          }
        />
```

Replace it with one merged layer (same two gradients, one element, one blur, one animation):

```tsx
        <motion.div
          className="absolute -inset-[18%_-10%] bg-[radial-gradient(circle_at_center,var(--env-glow)_0%,transparent_38%),radial-gradient(circle_at_center,rgba(255,255,255,0.35)_0%,transparent_56%)] opacity-85 blur-[26px]"
          style={{
            ["--env-glow" as string]: MODE_THEMES[selectedMode].background.glow,
          }}
          animate={{ scale: prefersReducedMotion ? 1 : [1, 1.12, 1] }}
          transition={backgroundLoopTransition(16, {
            reducedMotion: prefersReducedMotion ?? false,
            paused: !tabVisible,
          })}
        />
```

Then find the remaining mode-gradient layer's `transition` prop:

```tsx
            transition={{
              opacity: { duration: 0.85 },
              scale: prefersReducedMotion
                ? { duration: 0 }
                : { duration: 15, repeat: Infinity, ease: "easeInOut" },
            }}
```

Replace its `scale` entry so it also goes through the same helper:

```tsx
            transition={{
              opacity: { duration: 0.85 },
              scale: backgroundLoopTransition(15, {
                reducedMotion: prefersReducedMotion ?? false,
                paused: !tabVisible,
              }),
            }}
```

- [ ] **Step 10: Run the full client test suite and verify nothing broke**

Run: `npx jest`
Expected: PASS (all suites — this is a visual/behavioral change with its own unit tests; no existing test inspects these specific transition objects since framer-motion is mocked, so none should fail)

- [ ] **Step 11: Type-check**

Run: `npx tsc -b`
Expected: no output (clean)

- [ ] **Step 12: Manually verify dev-vs-prod** (not automated — a measurement, not a code change)

Run: `npm run build && npm run preview`, open the preview URL, and compare how it feels to `npm run dev`. This tells you how much of "runs slow" was `npm run dev` overhead (unminified bundle, React dev checks) versus the animation cost just fixed.

- [ ] **Step 13: Commit**

```bash
git add src/utils/backgroundMotion.ts src/hooks/useTabVisible.ts tests/unit/backgroundMotion.test.ts tests/unit/useTabVisible.test.ts src/App.tsx
git commit -m "$(cat <<'EOF'
perf: stop infinitely animating blur, respect reduced motion and tab visibility

Collapses two stacked full-viewport blurred background layers into one
and routes every infinite background loop through a shared helper that
stops looping when reduced motion is preferred or the tab is hidden.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 2: Extend `Goal`/`Milestone` types for persistence, without breaking the extraction response shape

**Files:**
- Modify: `src/types/index.ts`
- Modify: `src/services/goalExtractionApi.ts` (type import only)
- Modify: `tests/unit/goalTimeline.test.tsx` (fixture only, so it keeps type-checking)

**Interfaces:**
- Produces: `ExtractedMilestone`, `ExtractedGoal` (the server's response shape — unchanged data, renamed type), `Milestone` (`ExtractedMilestone & { done: boolean }`), `Goal` (adds `conversationId`, `createdAt`, `updatedAt` to the extracted shape, with `Milestone[]`).

This task is type-only (no new runtime behavior), so there is no dedicated test — the deliverable is "the project still type-checks and the existing test suite still passes" after splitting the shape. Treat `npx tsc -b` and `npx jest` as the pass/fail signal for this task.

- [ ] **Step 1: Split the types**

In `src/types/index.ts`, replace:

```ts
export type Milestone = {
  id: string;
  title: string;
  targetDate: string | null;
};

export type Goal = {
  id: string;
  title: string;
  milestones: Milestone[];
};
```

with:

```ts
// What the server's goal-extraction endpoint returns: exactly what the
// model (or OpenAI fallback path) produced, server-sanitized, with no
// client-only bookkeeping.
export type ExtractedMilestone = {
  id: string;
  title: string;
  targetDate: string | null;
};

export type ExtractedGoal = {
  id: string;
  title: string;
  milestones: ExtractedMilestone[];
};

// What the client actually stores: an ExtractedGoal plus the bookkeeping
// needed to persist it (which conversation it came from, timestamps) and a
// per-milestone completion flag the server has no opinion about.
export type Milestone = ExtractedMilestone & { done: boolean };

export type Goal = {
  id: string;
  title: string;
  milestones: Milestone[];
  conversationId: string;
  createdAt: string;
  updatedAt: string;
};
```

- [ ] **Step 2: Update `goalExtractionApi.ts`'s import**

In `src/services/goalExtractionApi.ts`, change:

```ts
import type { Goal } from "../types";
```

to:

```ts
import type { ExtractedGoal } from "../types";
```

and change every `Goal` reference in that file's return types (`Promise<Goal[]>` in the `extractGoals` signature, and anywhere else `Goal` is written) to `ExtractedGoal`.

- [ ] **Step 3: Fix the now-broken `GoalTimeline` fixture**

In `tests/unit/goalTimeline.test.tsx`, the `goals` fixture currently has no `done`, `conversationId`, `createdAt`, or `updatedAt` fields. Replace:

```ts
const goals: Goal[] = [
  {
    id: "g1",
    title: "Become a registered nurse",
    milestones: [
      { id: "m1", title: "Finish prerequisite courses", targetDate: "2027-05-01" },
      { id: "m2", title: "Apply to nursing programs", targetDate: null },
    ],
  },
];
```

with:

```ts
const goals: Goal[] = [
  {
    id: "g1",
    title: "Become a registered nurse",
    conversationId: "c1",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    milestones: [
      { id: "m1", title: "Finish prerequisite courses", targetDate: "2027-05-01", done: false },
      { id: "m2", title: "Apply to nursing programs", targetDate: null, done: false },
    ],
  },
];
```

- [ ] **Step 4: Type-check and run the full suite**

Run: `npx tsc -b && npx jest`
Expected: both clean/green. (`GoalTimeline`/`PlanModal` aren't touched yet, so `goals.map(...)` inside `GoalTimeline` still only reads `id`/`title`/`milestones`/`targetDate` — the extra fields are additive and don't break current rendering.)

- [ ] **Step 5: Commit**

```bash
git add src/types/index.ts src/services/goalExtractionApi.ts tests/unit/goalTimeline.test.tsx
git commit -m "$(cat <<'EOF'
refactor(types): split ExtractedGoal (server shape) from Goal (persisted)

Goal/Milestone gain conversationId/createdAt/updatedAt/done for
persistence (Task 3+), while ExtractedGoal/ExtractedMilestone keep the
server's goal-extraction response shape exactly as it is today.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 3: Goal persistence layer (`goalStore.ts` + `utils/goals.ts`)

**Files:**
- Create: `src/services/goalStore.ts`
- Create: `src/utils/goals.ts`
- Test: `tests/unit/goalStore.test.ts`
- Test: `tests/unit/goals.test.ts`

**Interfaces:**
- Consumes: `Goal`, `Milestone` from `../types` (Task 2).
- Produces: `GoalStore` interface (`list(): Promise<GoalListResult>`, `save(goal: Goal): Promise<void>`, `remove(id: string): Promise<void>`), `createLocalGoalStore(userKey: string, storage?: Storage | null): GoalStore`, `GoalStorageError`, `sanitizeGoal(raw: unknown): Goal | null`, `storageKeyForGoals(userKey: string): string`.
- Produces (from `utils/goals.ts`): `toPersistedGoal(extracted: ExtractedGoal, conversationId: string, now: string): Goal`, `mergeGoals(...lists: Goal[][]): Goal[]`.

- [ ] **Step 1: Write the failing tests for `utils/goals.ts`**

Create `tests/unit/goals.test.ts`:

```ts
import { mergeGoals, toPersistedGoal } from "../../src/utils/goals";
import type { ExtractedGoal, Goal } from "../../src/types";

describe("toPersistedGoal", () => {
  test("stamps an extracted goal with conversation id, timestamps, and done:false milestones", () => {
    const extracted: ExtractedGoal = {
      id: "g1",
      title: "Become a nurse",
      milestones: [{ id: "m1", title: "Finish prereqs", targetDate: "2027-05-01" }],
    };

    expect(toPersistedGoal(extracted, "conv-1", "2026-12-01T00:00:00.000Z")).toEqual({
      id: "g1",
      title: "Become a nurse",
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
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/unit/goals.test.ts`
Expected: FAIL — `Cannot find module '../../src/utils/goals'`

- [ ] **Step 3: Implement `src/utils/goals.ts`**

```ts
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
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx jest tests/unit/goals.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Write the failing tests for `goalStore.ts`**

Create `tests/unit/goalStore.test.ts`:

```ts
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
```

- [ ] **Step 6: Run it and watch it fail**

Run: `npx jest tests/unit/goalStore.test.ts`
Expected: FAIL — `Cannot find module '../../src/services/goalStore'`

- [ ] **Step 7: Implement `src/services/goalStore.ts`**

```ts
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
} as const;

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
```

- [ ] **Step 8: Run it and watch it pass**

Run: `npx jest tests/unit/goalStore.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 9: Type-check and run the full suite**

Run: `npx tsc -b && npx jest`
Expected: clean / all green

- [ ] **Step 10: Commit**

```bash
git add src/utils/goals.ts src/services/goalStore.ts tests/unit/goals.test.ts tests/unit/goalStore.test.ts
git commit -m "$(cat <<'EOF'
feat(client): add goal persistence (goalStore + utils/goals)

Mirrors conversationStore.ts exactly: localStorage per simulated
username, corrupt-data preservation, quota-eviction on save, and a
merge-by-updatedAt reconciliation shared with conversations' strategy.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 4: `useGoals` hook

**Files:**
- Create: `src/hooks/useGoals.ts`
- Test: `tests/unit/useGoals.test.ts`

**Interfaces:**
- Consumes: `GoalStore`, `createLocalGoalStore` (Task 3), `Goal`, `Milestone` (Task 2).
- Produces: `useGoals(): { goals: Goal[]; goalsFor(conversationId: string | null): Goal[]; storageNotice: string; openStore(store: GoalStore): void; closeStore(): void; saveGoals(conversationId: string, goals: Goal[]): void; toggleMilestone(goalId: string, milestoneId: string): void; deleteGoal(goalId: string): void }`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/useGoals.test.ts`:

```ts
import { act, renderHook, waitFor } from "@testing-library/react";
import { useGoals } from "../../src/hooks/useGoals";
import { createLocalGoalStore } from "../../src/services/goalStore";
import type { Goal } from "../../src/types";

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Become a nurse",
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

    expect(result.current.goalsFor("conv-1")).toEqual([makeGoal()]);
    expect(result.current.goalsFor("conv-2")).toEqual([]);

    await waitFor(() =>
      expect(createLocalGoalStore("alex").list()).resolves.toMatchObject({
        goals: [makeGoal()],
      }),
    );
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

  test("closeStore clears in-memory goals", () => {
    const { result } = renderHook(() => useGoals());
    act(() => result.current.openStore(createLocalGoalStore("alex")));
    act(() => result.current.saveGoals("conv-1", [makeGoal()]));

    act(() => result.current.closeStore());
    expect(result.current.goalsFor("conv-1")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/unit/useGoals.test.ts`
Expected: FAIL — `Cannot find module '../../src/hooks/useGoals'`

- [ ] **Step 3: Implement `src/hooks/useGoals.ts`**

```ts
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
      const others = current.filter((item) => item.conversationId !== conversationId);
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
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx jest tests/unit/useGoals.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: Type-check and run the full suite**

Run: `npx tsc -b && npx jest`
Expected: clean / all green

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useGoals.ts tests/unit/useGoals.test.ts
git commit -m "$(cat <<'EOF'
feat(client): add useGoals hook mirroring useConversations

Owns the in-memory goal list, persistence to GoalStore, and per-
conversation lookup/toggle/delete operations.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 5: Wire persisted goals into `PlanModal` and `App.tsx`

**Files:**
- Modify: `src/components/chat/PlanModal.tsx`
- Modify: `src/App.tsx`
- Modify: `tests/PlanModal.test.tsx`

**Interfaces:**
- Consumes: `useGoals()` (Task 4), `createLocalGoalStore` (Task 3), `toPersistedGoal` (Task 3), `ExtractedGoal`/`Goal` (Task 2).
- Produces: `PlanModal` now takes `conversationId: string | null`, `savedGoals: Goal[]`, `onExtracted: (goals: Goal[]) => void`, `onToggleMilestone: (goalId: string, milestoneId: string) => void` in addition to its existing `open`/`apiMessages`/`onClose`.

- [ ] **Step 1: Write the failing tests**

Replace the full contents of `tests/PlanModal.test.tsx`:

```tsx
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { PlanModal } from "../src/components/chat/PlanModal";
import type { Goal } from "../src/types";

jest.mock("html-to-image", () => ({ toPng: jest.fn().mockResolvedValue("data:image/png;base64,x") }));

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

async function flush() {
  await act(async () => {
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
  });
}

const originalFetch = globalThis.fetch;
const apiMessages = [{ role: "user" as const, content: "I want to become a nurse." }];

function renderModal(overrides: Partial<ComponentProps<typeof PlanModal>> = {}) {
  return render(
    <PlanModal
      open
      conversationId="conv-1"
      apiMessages={apiMessages}
      savedGoals={[]}
      onExtracted={jest.fn()}
      onToggleMilestone={jest.fn()}
      onClose={jest.fn()}
      {...overrides}
    />,
  );
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("PlanModal", () => {
  test("fetches and renders goals when there are no saved goals yet", async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, {
        goals: [{ id: "g1", title: "Become a nurse", milestones: [] }],
      }),
    ) as unknown as typeof fetch;

    renderModal();
    expect(screen.getByRole("status")).toHaveTextContent(/organizing your plan/i);
    await flush();

    expect(screen.getByText("Become a nurse")).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  test("shows saved goals immediately and does not fetch", async () => {
    const savedGoals: Goal[] = [
      {
        id: "g1",
        title: "Become a nurse",
        conversationId: "conv-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        milestones: [],
      },
    ];
    globalThis.fetch = jest.fn() as unknown as typeof fetch;

    renderModal({ savedGoals });
    await flush();

    expect(screen.getByText("Become a nurse")).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  test("converts and reports freshly extracted goals via onExtracted", async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, {
        goals: [{ id: "g1", title: "Become a nurse", milestones: [] }],
      }),
    ) as unknown as typeof fetch;
    const onExtracted = jest.fn();

    renderModal({ onExtracted });
    await flush();

    expect(onExtracted).toHaveBeenCalledTimes(1);
    const [converted] = onExtracted.mock.calls[0];
    expect(converted).toEqual([
      expect.objectContaining({
        id: "g1",
        title: "Become a nurse",
        conversationId: "conv-1",
        milestones: [],
      }),
    ]);
  });

  test("a 'Re-extract' button re-runs extraction even when saved goals exist", async () => {
    const savedGoals: Goal[] = [
      {
        id: "g1",
        title: "Old title",
        conversationId: "conv-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        milestones: [],
      },
    ];
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, { goals: [{ id: "g2", title: "New title", milestones: [] }] }),
    ) as unknown as typeof fetch;

    renderModal({ savedGoals });
    await flush();
    expect(screen.getByText("Old title")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Re-extract" }));
    await flush();

    expect(screen.getByText("New title")).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  test("toggling a milestone calls onToggleMilestone with the goal and milestone ids", async () => {
    const savedGoals: Goal[] = [
      {
        id: "g1",
        title: "Become a nurse",
        conversationId: "conv-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        milestones: [{ id: "m1", title: "Finish prereqs", targetDate: null, done: false }],
      },
    ];
    const onToggleMilestone = jest.fn();

    renderModal({ savedGoals, onToggleMilestone });
    await flush();

    fireEvent.click(screen.getByRole("checkbox", { name: "Finish prereqs" }));
    expect(onToggleMilestone).toHaveBeenCalledWith("g1", "m1");
  });

  test("shows a retryable error on failure", async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(503, { error: { code: "ai_not_configured" } }),
      ) as unknown as typeof fetch;

    renderModal();
    await flush();

    expect(screen.getByRole("alert")).toHaveTextContent(/isn't set up/i);

    (globalThis.fetch as jest.Mock).mockResolvedValueOnce(
      jsonResponse(200, { goals: [] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await flush();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  test("closes on Escape and on the close button", async () => {
    globalThis.fetch = jest.fn(async () => jsonResponse(200, { goals: [] })) as unknown as typeof fetch;
    const onClose = jest.fn();
    renderModal({ onClose });
    await flush();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Close plan" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test("does not fetch while closed", () => {
    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    renderModal({ open: false });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  test("downloads the plan as an image when goals exist", async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, { goals: [{ id: "g1", title: "Become a nurse", milestones: [] }] }),
    ) as unknown as typeof fetch;
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderModal();
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "Download plan" }));
    await flush();

    expect(clickSpy).toHaveBeenCalled();
    clickSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/PlanModal.test.tsx`
Expected: FAIL — missing required props (`conversationId`, `savedGoals`, `onExtracted`, `onToggleMilestone` not accepted/used yet), and no "Re-extract" button or checkbox role exists yet.

- [ ] **Step 3: Rewrite `PlanModal.tsx`**

Replace the full contents of `src/components/chat/PlanModal.tsx`:

```tsx
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { PiXThin } from "react-icons/pi";
import { GoalExtractionApiError, extractGoals } from "../../services/goalExtractionApi";
import type { ApiChatMessage } from "../../services/lifePlanningApi";
import type { Goal } from "../../types";
import { toPersistedGoal } from "../../utils/goals";
import { exportElementAsPng } from "../../utils/exportPlanImage";
import { GoalTimeline } from "./GoalTimeline";

type Status = "idle" | "loading" | "error" | "success";

function describeError(error: unknown): string {
  if (error instanceof GoalExtractionApiError) return error.message;
  return "Aven couldn't organize your plan right now. Please try again.";
}

export function PlanModal({
  open,
  conversationId,
  apiMessages,
  savedGoals,
  onExtracted,
  onToggleMilestone,
  onClose,
}: {
  open: boolean;
  conversationId: string | null;
  apiMessages: ApiChatMessage[];
  savedGoals: Goal[];
  onExtracted: (goals: Goal[]) => void;
  onToggleMilestone: (goalId: string, milestoneId: string) => void;
  onClose: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const planContent = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [downloadError, setDownloadError] = useState("");

  const extract = (signal?: AbortSignal) => {
    setStatus("loading");
    setErrorMessage("");
    extractGoals(apiMessages, { signal })
      .then((result) => {
        if (signal?.aborted) return;
        const now = new Date().toISOString();
        const converted = result.map((goal) => toPersistedGoal(goal, conversationId ?? "", now));
        setGoals(converted);
        setStatus("success");
        onExtracted(converted);
      })
      .catch((error: unknown) => {
        if (signal?.aborted) return;
        setErrorMessage(describeError(error));
        setStatus("error");
      });
  };

  useEffect(() => {
    if (!open) {
      setStatus("idle");
      return;
    }
    if (savedGoals.length > 0) {
      setGoals(savedGoals);
      setStatus("success");
      return;
    }
    const controller = new AbortController();
    extract(controller.signal);
    return () => controller.abort();
    // apiMessages/savedGoals are fresh references every render; only re-run
    // when the modal opens. Re-extraction is manual (the Re-extract button).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="plan-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(44,40,72,0.16)] px-4 py-6 backdrop-blur-[6px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-modal-title"
            className="flex max-h-[min(80dvh,640px)] w-full min-w-0 max-w-135 flex-col gap-4 overflow-y-auto rounded-[28px] border border-white/50 bg-white/45 p-5 text-[rgba(33,36,51,0.92)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_24px_48px_rgba(110,104,160,0.18)] backdrop-blur-[22px] max-[760px]:p-4"
            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 14, scale: prefersReducedMotion ? 1 : 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: prefersReducedMotion ? 0 : 10, scale: prefersReducedMotion ? 1 : 0.98 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.28, ease: [0.22, 0.61, 0.36, 1] }}
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-start gap-3">
              <h2
                id="plan-modal-title"
                className="m-0 flex-1 text-2xl font-light tracking-[-0.04em]"
              >
                Your plan
              </h2>
              <button
                ref={closeButton}
                type="button"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/50 bg-white/25 text-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] hover:bg-white/40"
                aria-label="Close plan"
                onClick={onClose}
              >
                <PiXThin aria-hidden="true" />
              </button>
            </div>

            {status === "loading" && (
              <p role="status" className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
                Organizing your plan...
              </p>
            )}

            {status === "error" && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-[18px] border border-rose-200/70 bg-rose-50/40 px-4 py-3 text-sm text-rose-900"
              >
                <p className="m-0 min-w-0 flex-1">{errorMessage}</p>
                <button
                  type="button"
                  className="min-h-9 rounded-full border border-white/60 bg-white/45 px-4 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                  onClick={() => extract()}
                >
                  Retry
                </button>
              </div>
            )}

            {status === "success" && (
              <>
                <div ref={planContent} className="rounded-[20px] bg-white/10 p-4">
                  <GoalTimeline goals={goals} onToggleMilestone={onToggleMilestone} />
                </div>
                <div className="flex flex-wrap gap-3">
                  {goals.length > 0 && (
                    <button
                      type="button"
                      className="self-start rounded-full border border-white/60 bg-white/45 px-4 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                      onClick={() => {
                        setDownloadError("");
                        if (!planContent.current) return;
                        exportElementAsPng(planContent.current, "aven-plan.png").catch(() => {
                          setDownloadError("Couldn't save the image. Please try again.");
                        });
                      }}
                    >
                      Download plan
                    </button>
                  )}
                  <button
                    type="button"
                    className="self-start rounded-full border border-white/60 bg-white/45 px-4 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                    onClick={() => extract()}
                  >
                    Re-extract
                  </button>
                </div>
                {downloadError && (
                  <p role="alert" className="m-0 text-sm text-rose-800">
                    {downloadError}
                  </p>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
```

- [ ] **Step 4: Run it — still expected to fail on the checkbox-toggle test** (GoalTimeline doesn't render a checkbox yet; that's Task 9)

Run: `npx jest tests/PlanModal.test.tsx`
Expected: FAIL only on `"toggling a milestone calls onToggleMilestone..."` (checkbox role not found). All other tests in this file should now PASS.

This is expected and acceptable mid-plan: Task 9 makes `GoalTimeline` render the checkbox. Note it and continue — do not implement `GoalTimeline` here (that duplicates Task 9's TDD cycle out of order).

- [ ] **Step 5: Wire `useGoals` into `App.tsx`**

Add the import (alongside the other `./hooks`/`./services` imports):

```ts
import { useGoals } from "./hooks/useGoals";
import { createLocalGoalStore } from "./services/goalStore";
```

Near `const chats = useConversations();`, add:

```ts
  const goals = useGoals();
```

In `handleSignIn`, find:

```ts
    chats.openStore(createLocalConversationStore(username));
```

and add immediately after it:

```ts
    goals.openStore(createLocalGoalStore(username));
```

In `handleSignOut`, find:

```ts
    chats.closeStore();
```

and add immediately after it:

```ts
    goals.closeStore();
```

Find the `<PlanModal ... />` usage:

```tsx
      <PlanModal
        open={screen === "home" && planModalOpen}
        apiMessages={buildApiMessages(messages)}
        onClose={() => setPlanModalOpen(false)}
      />
```

Replace it with:

```tsx
      <PlanModal
        open={screen === "home" && planModalOpen}
        conversationId={chats.activeId}
        apiMessages={buildApiMessages(messages)}
        savedGoals={goals.goalsFor(chats.activeId)}
        onExtracted={(extracted) => {
          if (chats.activeId) goals.saveGoals(chats.activeId, extracted);
        }}
        onToggleMilestone={goals.toggleMilestone}
        onClose={() => setPlanModalOpen(false)}
      />
```

- [ ] **Step 6: Run the full client suite and type-check**

Run: `npx tsc -b && npx jest`
Expected: clean except for the one known, expected `GoalTimeline` checkbox failure from Step 4 (will be fixed in Task 9).

- [ ] **Step 7: Commit**

```bash
git add src/components/chat/PlanModal.tsx src/App.tsx tests/PlanModal.test.tsx
git commit -m "$(cat <<'EOF'
feat(client): show saved goals instantly, extract once, and persist

PlanModal now reads/writes through useGoals: if a conversation already
has saved goals it renders them immediately with no AI call; a new
"Re-extract" button replaces the old always-reload-on-open behavior.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 6: Provider-agnostic tool-calling types

**Files:**
- Modify: `server/ai/types.ts`

No standalone test — this is a type-only addition consumed by Task 7. The pass/fail signal is `npx tsc -p tsconfig.server.json --noEmit`.

- [ ] **Step 1: Add `ToolDefinition`, `tools`/`forceTool`, and `toolCall`**

In `server/ai/types.ts`, add this type above `CompletionRequest`:

```ts
// A provider-agnostic function declaration. Only Gemini uses this today;
// OpenAI's provider ignores tools/forceTool entirely (same pattern already
// used for thinkingLevel/responseFormat).
export type ToolDefinition = {
  name: string;
  description: string;
  parameters: object; // JSON Schema (OpenAPI subset), e.g. Gemini's `parameters` field
};
```

Then extend `CompletionRequest`:

```ts
export type CompletionRequest = {
  messages: ProviderMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
  thinkingLevel?: string | null;
  responseFormat?: "json";
  // Declares functions the model may call. Only meaningful together with a
  // provider that supports function calling (Gemini).
  tools?: ToolDefinition[];
  // Forces the named tool to be called instead of a free-text reply — the
  // model physically cannot respond with prose when this is set.
  forceTool?: string;
};
```

And extend `CompletionResult`:

```ts
export type CompletionResult = {
  content: string;
  model: string;
  finishReason: string | null;
  // Present when the provider executed a forced/offered function call
  // instead of (or alongside) returning text.
  toolCall?: { name: string; arguments: unknown };
};
```

- [ ] **Step 2: Type-check**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Expected: clean (nothing consumes these new optional fields yet, so nothing can be inconsistent with them)

- [ ] **Step 3: Commit**

```bash
git add server/ai/types.ts
git commit -m "$(cat <<'EOF'
feat(server): add provider-agnostic tool-calling fields to CompletionRequest

ToolDefinition/tools/forceTool/toolCall — OpenAI's provider ignores
them for now; Gemini's implementation (next commit) honors them.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 7: Gemini provider — send tools, force a function call, read it back

**Files:**
- Modify: `server/ai/geminiProvider.ts`
- Modify: `tests/server/gemini.test.ts`

**Interfaces:**
- Consumes: `ToolDefinition`, `tools`, `forceTool`, `toolCall` (Task 6).
- Produces: when `tools`/`forceTool` are set, the Gemini request body gains top-level `tools: [{ functionDeclarations }]` and `toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames } }`; `CompletionResult.toolCall` is populated when the response contains a `functionCall` part.

- [ ] **Step 1: Write the failing tests**

In `tests/server/gemini.test.ts`, add these two tests (near the other `generationConfig`-focused tests, after the `responseFormat` test added earlier this session):

```ts
  test("sends tools and forces the named function when forceTool is set", async () => {
    const fetchImpl = jest.fn(async () =>
      geminiReply([{ functionCall: { name: "save_goals", args: { goals: [] } } }]),
    );
    const provider = providerWith(fetchImpl, null);

    await provider.complete({
      ...request,
      tools: [{ name: "save_goals", description: "Save goals.", parameters: { type: "OBJECT" } }],
      forceTool: "save_goals",
    });

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body.tools).toEqual([
      {
        functionDeclarations: [
          { name: "save_goals", description: "Save goals.", parameters: { type: "OBJECT" } },
        ],
      },
    ]);
    expect(body.toolConfig).toEqual({
      functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["save_goals"] },
    });
  });

  test("returns a toolCall instead of throwing, even though there is no text", async () => {
    const fetchImpl = jest.fn(async () =>
      geminiReply([{ functionCall: { name: "save_goals", args: { goals: [{ title: "Become a nurse" }] } } }]),
    );
    const provider = providerWith(fetchImpl, null);

    const result = await provider.complete({
      ...request,
      tools: [{ name: "save_goals", description: "Save goals.", parameters: { type: "OBJECT" } }],
      forceTool: "save_goals",
    });

    expect(result.toolCall).toEqual({
      name: "save_goals",
      arguments: { goals: [{ title: "Become a nurse" }] },
    });
    expect(result.content).toBe("");
  });
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx jest tests/server/gemini.test.ts -t "tools"`
Expected: FAIL — `body.tools` is `undefined`; `result.toolCall` is `undefined` and the second test instead throws `AIProviderError: bad_response` (empty response), since today's code has no concept of a function-call part and treats "no text" as an error.

- [ ] **Step 3: Update `geminiProvider.ts`**

Update the `GeminiResponse` type to describe a `functionCall` part:

```ts
type GeminiResponse = {
  modelVersion?: unknown;
  promptFeedback?: { blockReason?: unknown };
  candidates?: Array<{
    finishReason?: unknown;
    content?: {
      parts?: Array<{
        text?: unknown;
        thought?: unknown;
        functionCall?: { name?: unknown; args?: unknown };
      }>;
    };
  }>;
};
```

Update the `complete` function's destructured request and request body. Find:

```ts
    async complete({
      messages,
      maxOutputTokens,
      signal,
      thinkingLevel: requestThinkingLevel,
      responseFormat,
    }: CompletionRequest): Promise<CompletionResult> {
      const effectiveThinkingLevel =
        requestThinkingLevel !== undefined ? requestThinkingLevel : thinkingLevel;
      const post = (withThinking: boolean) =>
        fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Header instead of ?key= so the key never appears in URLs/logs.
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            ...toGeminiRequest(messages),
            generationConfig: {
              maxOutputTokens,
              ...(withThinking ? { thinkingConfig: { thinkingLevel: effectiveThinkingLevel } } : {}),
              ...(responseFormat === "json" ? { responseMimeType: "application/json" } : {}),
            },
          }),
          signal,
        });
```

Replace with:

```ts
    async complete({
      messages,
      maxOutputTokens,
      signal,
      thinkingLevel: requestThinkingLevel,
      responseFormat,
      tools,
      forceTool,
    }: CompletionRequest): Promise<CompletionResult> {
      const effectiveThinkingLevel =
        requestThinkingLevel !== undefined ? requestThinkingLevel : thinkingLevel;
      const post = (withThinking: boolean) =>
        fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Header instead of ?key= so the key never appears in URLs/logs.
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            ...toGeminiRequest(messages),
            generationConfig: {
              maxOutputTokens,
              ...(withThinking ? { thinkingConfig: { thinkingLevel: effectiveThinkingLevel } } : {}),
              ...(responseFormat === "json" ? { responseMimeType: "application/json" } : {}),
            },
            ...(tools && tools.length > 0
              ? { tools: [{ functionDeclarations: tools }] }
              : {}),
            ...(forceTool
              ? {
                  toolConfig: {
                    functionCallingConfig: { mode: "ANY", allowedFunctionNames: [forceTool] },
                  },
                }
              : {}),
          }),
          signal,
        });
```

Find the text-extraction and empty-response-check block:

```ts
      const candidate = data.candidates?.[0];
      const finishReason =
        typeof candidate?.finishReason === "string"
          ? candidate.finishReason
          : null;
      // Skip any "thought" parts; only the visible answer goes to the user.
      const text = (candidate?.content?.parts ?? [])
        .filter((part) => part.thought !== true && typeof part.text === "string")
        .map((part) => part.text as string)
        .join("")
        .trim();

      if (!text) {
        if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
          throw new AIProviderError("blocked", "The response was blocked.");
        }
        throw new AIProviderError(
          "bad_response",
          finishReason === "MAX_TOKENS"
            ? "The model ran out of output tokens before answering (raise AI_MAX_OUTPUT_TOKENS or lower AI_THINKING_LEVEL)."
            : "The AI provider returned an empty response.",
        );
      }

      return {
        content: text,
        model: typeof data.modelVersion === "string" ? data.modelVersion : model,
        finishReason,
      };
```

Replace with:

```ts
      const candidate = data.candidates?.[0];
      const finishReason =
        typeof candidate?.finishReason === "string"
          ? candidate.finishReason
          : null;
      const parts = candidate?.content?.parts ?? [];
      // Skip any "thought" parts; only the visible answer goes to the user.
      const text = parts
        .filter((part) => part.thought !== true && typeof part.text === "string")
        .map((part) => part.text as string)
        .join("")
        .trim();
      const functionCallPart = parts.find(
        (part): part is { functionCall: { name: string; args: unknown } } =>
          typeof part.functionCall?.name === "string",
      );

      if (!text && !functionCallPart) {
        if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
          throw new AIProviderError("blocked", "The response was blocked.");
        }
        throw new AIProviderError(
          "bad_response",
          finishReason === "MAX_TOKENS"
            ? "The model ran out of output tokens before answering (raise AI_MAX_OUTPUT_TOKENS or lower AI_THINKING_LEVEL)."
            : "The AI provider returned an empty response.",
        );
      }

      return {
        content: text,
        model: typeof data.modelVersion === "string" ? data.modelVersion : model,
        finishReason,
        ...(functionCallPart
          ? {
              toolCall: {
                name: functionCallPart.functionCall.name,
                arguments: functionCallPart.functionCall.args,
              },
            }
          : {}),
      };
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx jest tests/server/gemini.test.ts`
Expected: PASS (all tests, including the two new ones)

- [ ] **Step 5: Type-check and run the full server suite**

Run: `npx tsc -p tsconfig.server.json --noEmit && npx jest tests/server/`
Expected: clean / all green

- [ ] **Step 6: Commit**

```bash
git add server/ai/geminiProvider.ts tests/server/gemini.test.ts
git commit -m "$(cat <<'EOF'
feat(server): forced function calling in the Gemini provider

Sends tools/toolConfig when a caller declares them, reads functionCall
parts back as CompletionResult.toolCall, and no longer treats a
function-call-only response (no text) as an empty/bad response.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 8: Goal extraction uses a forced `save_goals` tool call

**Files:**
- Modify: `server/prompts/goalExtraction.ts`
- Modify: `server/app.ts`
- Modify: `tests/server/goalExtraction.test.ts`

**Interfaces:**
- Consumes: `ToolDefinition` (Task 6), `CompletionResult.toolCall` (Task 7), `parseGoalsJson` (unchanged, reused to validate/sanitize `toolCall.arguments` the same way it validates free text).
- Produces: `SAVE_GOALS_TOOL: ToolDefinition` exported from `server/prompts/goalExtraction.ts`.

- [ ] **Step 1: Update the existing `responseFormat` test, and add new ones**

In `tests/server/goalExtraction.test.ts`, this test (added earlier this session) is now testing a call shape that Step 3 below removes:

```ts
  test("asks the provider to force JSON output, not just a prompt instruction", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.responseFormat).toBe("json");
  });
```

Replace it with:

```ts
  test("declares and forces the save_goals tool instead of relying on responseFormat", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.forceTool).toBe("save_goals");
    expect(request.tools).toEqual([
      expect.objectContaining({ name: "save_goals" }),
    ]);
    expect(request.responseFormat).toBeUndefined();
  });
```

Then add a new test exercising the tool-call response path, right after it:

```ts
  test("reads goals from a forced tool call instead of parsing free text", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "",
      model: "test-model",
      finishReason: "STOP",
      toolCall: {
        name: "save_goals",
        arguments: {
          goals: [
            {
              title: "Become a registered nurse",
              milestones: [{ title: "Finish prerequisite courses", targetDate: "2027-05-01" }],
            },
          ],
        },
      },
    });
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.goals[0].title).toBe("Become a registered nurse");
    expect(body.goals[0].milestones[0].targetDate).toBe("2027-05-01");
  });

  test("falls back to parsing result.content when there is no tool call (e.g. OpenAI)", async () => {
    // The default beforeEach mock already returns only `content`, no
    // `toolCall` — this is the existing "returns structured goals..." test's
    // exact setup, re-asserted here to make the fallback path explicit.
    await start();
    const response = await post(validBody);
    expect(response.status).toBe(200);
    expect((await response.json()).goals).toHaveLength(1);
  });
```

- [ ] **Step 2: Run them and watch the first two fail**

Run: `npx jest tests/server/goalExtraction.test.ts`
Expected: FAIL on `"declares and forces the save_goals tool..."` (no `tools`/`forceTool` sent yet) and `"reads goals from a forced tool call..."` (app.ts doesn't read `result.toolCall` yet, so it'll try `parseGoalsJson("")` and 502). The fallback test should already PASS (today's behavior).

- [ ] **Step 3: Add `SAVE_GOALS_TOOL` to `server/prompts/goalExtraction.ts`**

Add this import and constant to `server/prompts/goalExtraction.ts`:

```ts
import type { ToolDefinition } from "../ai/types.ts";

// The forced function call goal extraction now uses (see server/app.ts).
// parseGoalsJson still enforces the hard caps (5 goals, 6 milestones, date
// format) regardless of what shape the model sends back.
export const SAVE_GOALS_TOOL: ToolDefinition = {
  name: "save_goals",
  description:
    "Save the goals and milestones found in this Life Planning conversation. Base every goal and milestone only on what the person actually said or agreed to.",
  parameters: {
    type: "OBJECT",
    properties: {
      goals: {
        type: "ARRAY",
        description: "At most 5 goals, in the order they'd logically happen.",
        items: {
          type: "OBJECT",
          properties: {
            title: { type: "STRING", description: "Under 80 characters." },
            milestones: {
              type: "ARRAY",
              description: "At most 6 milestones, in chronological order where known.",
              items: {
                type: "OBJECT",
                properties: {
                  title: { type: "STRING", description: "Under 100 characters." },
                  targetDate: {
                    type: "STRING",
                    description: "YYYY-MM-DD. Omit entirely if no date was discussed.",
                  },
                },
                required: ["title"],
              },
            },
          },
          required: ["title", "milestones"],
        },
      },
    },
    required: ["goals"],
  },
};
```

- [ ] **Step 4: Update `handleGoalExtraction` in `server/app.ts`**

Add the import:

```ts
import {
  GOAL_EXTRACTION_PROMPT_VERSION,
  GOAL_EXTRACTION_SYSTEM_PROMPT,
  SAVE_GOALS_TOOL,
} from "./prompts/goalExtraction.ts";
```

Find:

```ts
      const result = await provider.complete({
        messages: [
          { role: "system", content: GOAL_EXTRACTION_SYSTEM_PROMPT },
          ...validation.messages,
        ],
        maxOutputTokens: config.ai.maxOutputTokens,
        signal: controller.signal,
        responseFormat: "json",
      });

      const goals = parseGoalsJson(result.content);
      if (!goals) {
```

Replace with:

```ts
      const result = await provider.complete({
        messages: [
          { role: "system", content: GOAL_EXTRACTION_SYSTEM_PROMPT },
          ...validation.messages,
        ],
        maxOutputTokens: config.ai.maxOutputTokens,
        signal: controller.signal,
        tools: [SAVE_GOALS_TOOL],
        forceTool: "save_goals",
      });

      // Prefer the forced tool call (Gemini); fall back to free-text
      // parsing for providers that don't support function calling yet.
      const goals =
        result.toolCall?.name === "save_goals"
          ? parseGoalsJson(JSON.stringify(result.toolCall.arguments))
          : parseGoalsJson(result.content);
      if (!goals) {
```

- [ ] **Step 5: Run the tests and watch them pass**

Run: `npx jest tests/server/goalExtraction.test.ts`
Expected: PASS (all tests)

- [ ] **Step 6: Type-check and run the full server suite**

Run: `npx tsc -p tsconfig.server.json --noEmit && npx jest tests/server/`
Expected: clean / all green

- [ ] **Step 7: Commit**

```bash
git add server/prompts/goalExtraction.ts server/app.ts tests/server/goalExtraction.test.ts
git commit -m "$(cat <<'EOF'
feat(server): goal extraction forces a save_goals tool call

Replaces the free-text-JSON-with-responseMimeType approach with a
forced Gemini function call, so the model is contractually required to
call save_goals instead of possibly writing prose. parseGoalsJson is
reused unchanged to validate/sanitize whichever shape comes back
(tool-call arguments, or free text for providers without tool support).

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 9: Deterministic timeline helpers (`daysUntil`, urgency, sorting, progress)

**Files:**
- Create: `src/utils/goalTimeline.ts`
- Test: `tests/unit/goalTimelineHelpers.test.ts`

**Interfaces:**
- Consumes: `Goal`, `Milestone` (Task 2).
- Produces: `daysUntil(targetDate, now?)`, `urgencyFor(milestone, now?)`, `formatDueLabel(milestone, now?)`, `sortMilestonesByUrgency(milestones, now?)`, `sortGoalsByUrgency(goals, now?)`, `goalProgress(goal)`.

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/goalTimelineHelpers.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/unit/goalTimelineHelpers.test.ts`
Expected: FAIL — `Cannot find module '../../src/utils/goalTimeline'`

- [ ] **Step 3: Implement `src/utils/goalTimeline.ts`**

```ts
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
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx jest tests/unit/goalTimelineHelpers.test.ts`
Expected: PASS (all tests)

- [ ] **Step 5: Type-check**

Run: `npx tsc -b`
Expected: clean

- [ ] **Step 6: Commit**

```bash
git add src/utils/goalTimeline.ts tests/unit/goalTimelineHelpers.test.ts
git commit -m "$(cat <<'EOF'
feat(client): add plain-code goal timeline helpers (no AI calls)

daysUntil/urgencyFor/formatDueLabel/sortMilestonesByUrgency/
sortGoalsByUrgency/goalProgress — pure arithmetic over already-saved
goal data, used by GoalTimeline next.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 10: `GoalTimeline` — checkable milestones, urgency badges, progress, sorting, empty state

**Files:**
- Modify: `src/components/chat/GoalTimeline.tsx`
- Modify: `tests/unit/goalTimeline.test.tsx`

**Interfaces:**
- Consumes: `daysUntil`, `urgencyFor`, `formatDueLabel`, `sortMilestonesByUrgency`, `sortGoalsByUrgency`, `goalProgress` (Task 9).
- Produces: `GoalTimeline({ goals, onToggleMilestone? })` — `onToggleMilestone` stays optional so any caller that doesn't need interactivity still works.

- [ ] **Step 1: Write the failing tests**

Replace the full contents of `tests/unit/goalTimeline.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { GoalTimeline } from "../../src/components/chat/GoalTimeline";
import type { Goal } from "../../src/types";

const NOW = new Date("2026-12-03T12:00:00.000Z");

function baseGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Become a registered nurse",
    conversationId: "c1",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    milestones: [
      { id: "m1", title: "Finish prerequisite courses", targetDate: "2027-05-01", done: false },
      { id: "m2", title: "Apply to nursing programs", targetDate: null, done: false },
    ],
    ...overrides,
  };
}

describe("GoalTimeline", () => {
  test("shows an empty-state message when there are no goals yet", () => {
    render(<GoalTimeline goals={[]} />);
    expect(
      screen.getByText(/keep chatting with aven about a specific goal/i),
    ).toBeInTheDocument();
  });

  test("renders each goal with its milestones, due labels, and progress", () => {
    render(<GoalTimeline goals={[baseGoal()]} now={NOW} />);
    expect(screen.getByText("Become a registered nurse")).toBeInTheDocument();
    expect(screen.getByText("Finish prerequisite courses")).toBeInTheDocument();
    expect(screen.getByText("Apply to nursing programs")).toBeInTheDocument();
    expect(screen.getByText("No date set")).toBeInTheDocument();
    expect(screen.getByText("0/2 milestones")).toBeInTheDocument();
  });

  test("renders a checkbox for each milestone when onToggleMilestone is provided", () => {
    const onToggleMilestone = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onToggleMilestone={onToggleMilestone} now={NOW} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Finish prerequisite courses" }));
    expect(onToggleMilestone).toHaveBeenCalledWith("g1", "m1");
  });

  test("does not render checkboxes when onToggleMilestone is omitted", () => {
    render(<GoalTimeline goals={[baseGoal()]} now={NOW} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  test("sorts goals and milestones by urgency, soonest first", () => {
    const urgent = baseGoal({
      id: "g-urgent",
      title: "Urgent goal",
      milestones: [{ id: "m-urgent", title: "Due soon", targetDate: "2026-12-05", done: false }],
    });
    const later = baseGoal({
      id: "g-later",
      title: "Later goal",
      milestones: [{ id: "m-later", title: "Due later", targetDate: "2027-06-01", done: false }],
    });

    render(<GoalTimeline goals={[later, urgent]} now={NOW} />);
    const headings = screen.getAllByRole("heading", { level: 3 }).map((node) => node.textContent);
    expect(headings).toEqual(["Urgent goal", "Later goal"]);
  });

  test("shows an empty-milestones message for a goal with no milestones", () => {
    render(<GoalTimeline goals={[baseGoal({ milestones: [] })]} now={NOW} />);
    expect(screen.getByText("No milestones yet.")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/unit/goalTimeline.test.tsx`
Expected: FAIL — no `now` prop accepted, no checkbox rendered, no "milestones" progress text, goals not sorted.

- [ ] **Step 3: Rewrite `GoalTimeline.tsx`**

Replace the full contents of `src/components/chat/GoalTimeline.tsx`:

```tsx
import { motion, useReducedMotion } from "framer-motion";
import type { Goal, Milestone } from "../../types";
import {
  formatDueLabel,
  goalProgress,
  sortGoalsByUrgency,
  sortMilestonesByUrgency,
  urgencyFor,
} from "../../utils/goalTimeline";

const URGENCY_CLASSES: Record<ReturnType<typeof urgencyFor>, string> = {
  overdue: "text-rose-700",
  soon: "text-amber-700",
  future: "text-[rgba(53,57,74,0.72)]",
  none: "text-[rgba(53,57,74,0.5)]",
};

function MilestoneRow({
  goalId,
  milestone,
  goalIndex,
  milestoneIndex,
  prefersReducedMotion,
  onToggleMilestone,
  now,
}: {
  goalId: string;
  milestone: Milestone;
  goalIndex: number;
  milestoneIndex: number;
  prefersReducedMotion: boolean | null;
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
  now: Date;
}) {
  const urgency = urgencyFor(milestone, now);
  const label = formatDueLabel(milestone, now);

  return (
    <motion.li
      className="relative rounded-[14px] border border-white/40 bg-white/20 px-3.5 py-2.5"
      initial={{ opacity: 0, x: prefersReducedMotion ? 0 : -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: prefersReducedMotion ? 0 : 0.3,
        delay: prefersReducedMotion ? 0 : (goalIndex * 6 + milestoneIndex) * 0.04,
      }}
    >
      <div className="flex items-start gap-2.5">
        {onToggleMilestone && (
          <input
            type="checkbox"
            role="checkbox"
            aria-label={milestone.title}
            checked={milestone.done}
            onChange={() => onToggleMilestone(goalId, milestone.id)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
        )}
        <div className="min-w-0 flex-1">
          <span
            className={`m-0 block text-sm font-normal text-[rgba(33,36,51,0.9)] ${
              milestone.done ? "line-through opacity-60" : ""
            }`}
          >
            {milestone.title}
          </span>
          <time className={`m-0 block text-xs font-light ${URGENCY_CLASSES[urgency]}`}>
            {label}
          </time>
        </div>
      </div>
    </motion.li>
  );
}

export function GoalTimeline({
  goals,
  onToggleMilestone,
  now = new Date(),
}: {
  goals: Goal[];
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
  now?: Date;
}) {
  const prefersReducedMotion = useReducedMotion();

  if (goals.length === 0) {
    return (
      <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
        Keep chatting with Aven about a specific goal, then check back here to
        see it mapped out.
      </p>
    );
  }

  const sortedGoals = sortGoalsByUrgency(goals, now);

  return (
    <div className="flex flex-col gap-6" data-testid="goal-timeline">
      {sortedGoals.map((goal, goalIndex) => {
        const progress = goalProgress(goal);
        return (
          <section key={goal.id} aria-label={goal.title} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="m-0 text-lg font-normal text-[rgba(33,36,51,0.92)]">
                {goal.title}
              </h3>
              {progress.total > 0 && (
                <span className="shrink-0 text-xs font-light text-[rgba(53,57,74,0.72)]">
                  {progress.done}/{progress.total} milestones
                </span>
              )}
            </div>
            {progress.total > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full rounded-full bg-emerald-500/70"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
            )}
            {goal.milestones.length === 0 ? (
              <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.72)]">
                No milestones yet.
              </p>
            ) : (
              <ol className="m-0 flex list-none flex-col gap-2 border-l border-white/50 pl-4">
                {sortMilestonesByUrgency(goal.milestones, now).map((milestone, milestoneIndex) => (
                  <MilestoneRow
                    key={milestone.id}
                    goalId={goal.id}
                    milestone={milestone}
                    goalIndex={goalIndex}
                    milestoneIndex={milestoneIndex}
                    prefersReducedMotion={prefersReducedMotion}
                    onToggleMilestone={onToggleMilestone}
                    now={now}
                  />
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx jest tests/unit/goalTimeline.test.tsx`
Expected: PASS (all tests)

- [ ] **Step 5: Run the previously-known-failing `PlanModal` test and confirm it now passes too**

Run: `npx jest tests/PlanModal.test.tsx`
Expected: PASS (all tests — the `"toggling a milestone..."` test from Task 5 now finds a real checkbox)

- [ ] **Step 6: Type-check and run the full client suite**

Run: `npx tsc -b && npx jest`
Expected: clean / all green

- [ ] **Step 7: Commit**

```bash
git add src/components/chat/GoalTimeline.tsx tests/unit/goalTimeline.test.tsx
git commit -m "$(cat <<'EOF'
feat(client): make GoalTimeline interactive — checkable milestones,
urgency-colored due labels, per-goal progress, urgency-based sorting

All plain arithmetic over already-saved goal data (Task 9's helpers);
no new AI calls. onToggleMilestone stays optional so a read-only
caller still works without it.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 11 (optional / stretch): brief completion micro-animation

**Files:**
- Modify: `src/components/chat/GoalTimeline.tsx`
- Modify: `tests/unit/goalTimeline.test.tsx`

Skip this task entirely if time is short — nothing in Tasks 1–10 depends on it.

**Interfaces:**
- No new exports; purely a local-state addition inside `GoalTimeline`.

- [ ] **Step 1: Write the failing test**

Add to `tests/unit/goalTimeline.test.tsx`:

```tsx
  test("shows a brief completion message when a goal's last milestone is checked off", () => {
    const onToggleMilestone = jest.fn();
    const almostDone = baseGoal({
      milestones: [
        { id: "m1", title: "Step one", targetDate: null, done: true },
        { id: "m2", title: "Step two", targetDate: null, done: false },
      ],
    });

    const { rerender } = render(
      <GoalTimeline goals={[almostDone]} onToggleMilestone={onToggleMilestone} now={NOW} />,
    );
    expect(screen.queryByText(/goal complete/i)).not.toBeInTheDocument();

    const completed = { ...almostDone, milestones: almostDone.milestones.map((m) => ({ ...m, done: true })) };
    rerender(<GoalTimeline goals={[completed]} onToggleMilestone={onToggleMilestone} now={NOW} />);

    expect(screen.getByText(/goal complete/i)).toBeInTheDocument();
  });
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest tests/unit/goalTimeline.test.tsx -t "completion message"`
Expected: FAIL — no such text rendered

- [ ] **Step 3: Add the micro-animation**

In `src/components/chat/GoalTimeline.tsx`, add `useEffect`, `useRef`, `useState` to the React import:

```ts
import { useEffect, useRef, useState } from "react";
```

Inside the `GoalTimeline` function, after computing `sortedGoals`, add a small per-goal "just completed" tracker:

```ts
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const previouslyComplete = useRef(new Set<string>());

  useEffect(() => {
    for (const goal of sortedGoals) {
      const progress = goalProgress(goal);
      const isComplete = progress.total > 0 && progress.done === progress.total;
      const wasComplete = previouslyComplete.current.has(goal.id);
      if (isComplete && !wasComplete) {
        setJustCompletedId(goal.id);
      }
      if (isComplete) previouslyComplete.current.add(goal.id);
      else previouslyComplete.current.delete(goal.id);
    }
  }, [sortedGoals]);
```

Inside the goal `<section>`, right after the progress bar block, add:

```tsx
            {justCompletedId === goal.id && (
              <motion.p
                className="m-0 text-sm font-normal text-emerald-700"
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
                onAnimationComplete={() => {
                  if (!prefersReducedMotion) {
                    window.setTimeout(() => setJustCompletedId(null), 1800);
                  } else {
                    setJustCompletedId(null);
                  }
                }}
              >
                🎉 Goal complete!
              </motion.p>
            )}
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx jest tests/unit/goalTimeline.test.tsx`
Expected: PASS (all tests)

- [ ] **Step 5: Type-check and run the full client suite**

Run: `npx tsc -b && npx jest`
Expected: clean / all green

- [ ] **Step 6: Commit**

```bash
git add src/components/chat/GoalTimeline.tsx tests/unit/goalTimeline.test.tsx
git commit -m "$(cat <<'EOF'
feat(client): small completion micro-animation when a goal finishes

Purely local UI state — no persistence, no new AI calls. Skippable;
nothing else in this feature set depends on it.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Final verification (after every task above)

- [ ] Run `npx tsc -b && npx tsc -p tsconfig.server.json --noEmit` — both clean.
- [ ] Run `npx jest` — full suite green.
- [ ] Run `npm run build && npm run preview`, click through: send a Life Planning message, open "View Plan" (first open = real extraction; close and reopen = instant, no spinner), check a milestone off, reopen later in the session and confirm it's still checked, click "Re-extract."
- [ ] Confirm the background no longer visibly "pulses" when `prefers-reduced-motion` is enabled in OS/browser settings, and stops animating when you switch to another tab (watch the Performance/Rendering tab in DevTools).
