# Senior-Project Standout Features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Aven five demo-visible features that go beyond a chat UI — a goal/milestone extractor, a visual life-trajectory timeline, a shareable plan card, a "What If?" two-path comparison, and a real per-request AI thinking-effort toggle — all built on the existing Gemini-backed `AIProvider` and the existing `/api/chat/life-planning` request/response contract, with no new secrets or infrastructure.

**Architecture:** Every AI-backed feature reuses the existing server (`server/app.ts`, `server/ai/*`, same rate limiting, CORS, and error-code conventions) and the existing client pattern (`src/services/*Api.ts` typed fetch wrapper + typed error class). The goal extractor is a second POST endpoint that asks the same provider for strict JSON instead of prose; the trajectory timeline and plan card are pure presentational components fed by that endpoint; the What-If comparison reuses the existing life-planning endpoint twice in parallel with a framing message; the thinking-effort toggle threads one new optional field through the existing request all the way from the `DeepThinkingButton` (already in the UI, currently decorative) to Gemini's `thinkingConfig`.

**Tech Stack:** TypeScript, React 19, Vite, Tailwind CSS 4, Framer Motion, Node's built-in `http` server, Jest + Testing Library, Google Gemini `generateContent` (existing `GEMINI_API_KEY`/`AI_MODEL`).

## Global Constraints

- Node.js >= 22.9 (per `package.json` engines).
- No new environment variables or secrets. Every new AI call goes through the existing `AIProvider` created in `server/ai/providerFactory.ts` from `GEMINI_API_KEY`/`AI_MODEL`, already configured on this machine.
- Follow existing file conventions: named exports only (no default exports except `App`), typed error classes with a `kind` + `retryable`, and the client/server split where each side defines its own response types (see `LifePlanningReply` vs `LifePlanningSuccess`) rather than sharing types across the TS project boundary.
- Every new network-touching function must accept injectable `fetchImpl`/`signal`/`endpoint` options (matches `sendLifePlanningMessage`) so tests never make real network or AI calls.
- Match existing visual language in new components: glassmorphism (`bg-white/*`, `backdrop-blur`, `rounded-[*]`, `border-white/*`), Framer Motion for entrance animation, `role="dialog"`/`aria-modal`/Escape-to-close for modals (see `RecentChatsModal.tsx`).
- Run `npm test -- --runInBand` after every task; all suites must stay green before moving to the next task.
- Work happens on the already-created branch `feature/jarman-standout-features` (off `main`, pushed to `origin`). Commit after every task.

---

## File Structure

New files:

| File | Responsibility |
| --- | --- |
| `server/prompts/goalExtraction.ts` | System prompt instructing the model to return goals/milestones as strict JSON. |
| `tests/server/goalExtraction.test.ts` | HTTP-level tests for the new goal-extraction endpoint. |
| `src/services/goalExtractionApi.ts` | Typed client for `POST /api/life-planning/goals`, mirrors `lifePlanningApi.ts`. |
| `tests/unit/goalExtractionApi.test.ts` | Unit tests for the client above. |
| `src/components/chat/GoalTimeline.tsx` | Pure presentational timeline of goals/milestones. |
| `tests/unit/goalTimeline.test.tsx` | Render tests for the timeline. |
| `src/components/chat/PlanModal.tsx` | Modal that fetches goals for the open conversation and shows `GoalTimeline`; later gains the download button. |
| `tests/PlanModal.test.tsx` | Fetch + render + retry tests for the modal. |
| `src/utils/exportPlanImage.ts` | Thin wrapper around `html-to-image` so export logic is mockable. |
| `tests/unit/exportPlanImage.test.ts` | Unit tests for the export wrapper. |
| `src/utils/whatIf.ts` | Pure helper that turns conversation history + two options into two API message arrays. |
| `tests/unit/whatIf.test.ts` | Unit tests for the helper. |
| `src/components/chat/WhatIfModal.tsx` | Modal with two option inputs and two side-by-side AI answers. |
| `tests/WhatIfModal.test.tsx` | Fetch + render tests for the modal. |

Modified files:

| File | Change |
| --- | --- |
| `server/app.ts` | New `/api/life-planning/goals` route; forwards `thinkingLevel` from a validated request into `provider.complete`. |
| `server/ai/types.ts` | `CompletionRequest` gains optional `thinkingLevel`. |
| `server/ai/geminiProvider.ts` | Per-request `thinkingLevel` overrides the provider's configured default. |
| `server/validation.ts` | Validates an optional `thinkingLevel` field. |
| `src/types/index.ts` | Adds `Goal`/`Milestone` types. |
| `src/services/lifePlanningApi.ts` | `sendLifePlanningMessage` accepts and sends an optional `thinkingLevel`. |
| `src/components/chat/ChatBox.tsx` | Deep Thinking toggle becomes controlled (lifted to `App`); adds optional "View plan" / "Compare paths" buttons next to "New chat". |
| `src/App.tsx` | Owns `deepThinkingEnabled`, `planModalOpen`, `whatIfModalOpen` state; wires the two new modals and the thinking-level override into `requestLifePlanningReply`. |
| `package.json` | Adds the `html-to-image` dependency. |
| `tests/server/gemini.test.ts` | Adds a case proving a per-request `thinkingLevel` overrides the provider default. |
| `tests/server/app.test.ts` | Adds a case proving the server forwards `thinkingLevel` from the request body. |
| `tests/unit/lifePlanningApi.test.ts` | Adds a case proving the client sends `thinkingLevel` only when set. |

---

### Task 1: Server — goal & milestone extraction endpoint

**Files:**
- Create: `server/prompts/goalExtraction.ts`
- Modify: `server/app.ts`
- Test: `tests/server/goalExtraction.test.ts`

**Interfaces:**
- Produces: `GOAL_EXTRACTION_PATH = "/api/life-planning/goals"`, `GoalMilestone = { id: string; title: string; targetDate: string | null }`, `Goal = { id: string; title: string; milestones: GoalMilestone[] }`, response body `{ goals: Goal[] }`, exported `parseGoalsJson(raw: string): Goal[] | null` (all from `server/app.ts`).
- Consumes: `AIProvider`/`AIProviderError` from `server/ai/types.ts`, `validateLifePlanningRequest` from `server/validation.ts` (reused as-is — the request shape is identical to life-planning: `{ messages: [{role, content}] }`).

- [ ] **Step 1: Create the goal-extraction system prompt**

Create `server/prompts/goalExtraction.ts`:

```ts
// System prompt for turning a Life Planning conversation into structured
// goals and milestones. Kept separate from lifePlanning.ts because this
// prompt's only job is producing parseable JSON, not coaching.
export const GOAL_EXTRACTION_PROMPT_VERSION = "2026-12-03.1";

export const GOAL_EXTRACTION_SYSTEM_PROMPT = `You read a Life Planning conversation between a coach named Aven and one person, and turn it into a structured plan.

Return ONLY valid JSON, no other text, no markdown code fences, matching exactly this shape:
{"goals":[{"title":"string, under 80 characters","milestones":[{"title":"string, under 100 characters","targetDate":"YYYY-MM-DD or null if no date was discussed"}]}]}

Rules:
- Base every goal and milestone only on what the person actually said or agreed to in the conversation. Never invent a goal that was not discussed.
- If the conversation has not yet produced a clear goal, return {"goals":[]}.
- Order milestones chronologically when dates are known, otherwise in the order they would logically happen.
- Produce at most 5 goals and at most 6 milestones per goal.
- Do not include markdown, prose, or explanation outside the JSON object.`;
```

- [ ] **Step 2: Write the failing HTTP test for the new endpoint**

Create `tests/server/goalExtraction.test.ts`:

```ts
/**
 * @jest-environment node
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../../server/app.ts";
import type { AIProvider, CompletionRequest } from "../../server/ai/types.ts";
import { loadConfig, type ServerConfig } from "../../server/config.ts";

const ORIGIN = "http://localhost:5173";

let server: Server;
let baseUrl: string;
let provider: AIProvider & { complete: jest.Mock };

function testConfig(): ServerConfig {
  const base = loadConfig({ OPENAI_API_KEY: "sk-test", AI_MODEL: "test-model" });
  return { ...base, ai: { ...base.ai, timeoutMs: 200 } };
}

async function start(withProvider = true) {
  server = createServer(
    createApp({
      config: testConfig(),
      provider: withProvider ? provider : null,
      logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function post(body: unknown) {
  return fetch(`${baseUrl}/api/life-planning/goals`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify(body),
  });
}

const validBody = {
  messages: [{ role: "user", content: "I want to become a nurse by 2028." }],
};

beforeEach(() => {
  provider = {
    name: "test",
    complete: jest.fn(async (_req: CompletionRequest) => ({
      content: JSON.stringify({
        goals: [
          {
            title: "Become a registered nurse",
            milestones: [
              { title: "Finish prerequisite courses", targetDate: "2027-05-01" },
              { title: "Apply to nursing programs", targetDate: null },
            ],
          },
        ],
      }),
      model: "test-model",
      finishReason: "STOP",
    })),
  };
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("POST /api/life-planning/goals", () => {
  test("returns structured goals with generated ids", async () => {
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.goals).toHaveLength(1);
    expect(typeof body.goals[0].id).toBe("string");
    expect(body.goals[0].title).toBe("Become a registered nurse");
    expect(body.goals[0].milestones).toHaveLength(2);
    expect(body.goals[0].milestones[0].targetDate).toBe("2027-05-01");
    expect(typeof body.goals[0].milestones[0].id).toBe("string");
  });

  test("strips a markdown code fence around the JSON", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "```json\n" + JSON.stringify({ goals: [] }) + "\n```",
      model: "test-model",
      finishReason: "STOP",
    });
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ goals: [] });
  });

  test("returns ai_provider_error when the model's reply isn't valid JSON", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "Sure! Here is a summary instead of JSON.",
      model: "test-model",
      finishReason: "STOP",
    });
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("ai_provider_error");
  });

  test("returns ai_not_configured when there is no provider", async () => {
    await start(false);
    const response = await post(validBody);

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("ai_not_configured");
  });

  test("rejects an invalid conversation body the same way as life-planning", async () => {
    await start();
    const response = await post({ messages: [] });
    expect(response.status).toBe(400);
  });

  test("sends the goal-extraction system prompt, not the life-planning one", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.messages[0].role).toBe("system");
    expect(request.messages[0].content).toContain("Return ONLY valid JSON");
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/server/goalExtraction.test.ts`
Expected: FAIL — `fetch` to `/api/life-planning/goals` returns 404 (`not_found`), since the route does not exist yet.

- [ ] **Step 4: Implement the endpoint in `server/app.ts`**

Add the import (near the other prompt import at the top of `server/app.ts`):

```ts
import { randomUUID } from "node:crypto";
import {
  GOAL_EXTRACTION_PROMPT_VERSION,
  GOAL_EXTRACTION_SYSTEM_PROMPT,
} from "./prompts/goalExtraction.ts";
```

Add the path constant next to `LIFE_PLANNING_PATH`:

```ts
export const GOAL_EXTRACTION_PATH = "/api/life-planning/goals";
```

Add the goal types and the JSON parser right after the `ApiErrorBody`/`Logger` type block:

```ts
export type GoalMilestone = {
  id: string;
  title: string;
  targetDate: string | null;
};

export type Goal = {
  id: string;
  title: string;
  milestones: GoalMilestone[];
};

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

// Parses the model's JSON reply into Goals, assigning server-side ids (the
// model is never trusted to produce stable, unique ids) and enforcing the
// same caps described in the prompt. Returns null on any shape mismatch so
// the caller can report a clean error instead of serving garbage.
export function parseGoalsJson(raw: string): Goal[] | null {
  let data: unknown;
  try {
    data = JSON.parse(stripCodeFence(raw));
  } catch {
    return null;
  }
  if (
    typeof data !== "object" ||
    data === null ||
    !Array.isArray((data as { goals?: unknown }).goals)
  ) {
    return null;
  }

  const goals: Goal[] = [];
  for (const rawGoal of (data as { goals: unknown[] }).goals.slice(0, 5)) {
    if (typeof rawGoal !== "object" || rawGoal === null) continue;
    const title = (rawGoal as { title?: unknown }).title;
    if (typeof title !== "string" || !title.trim()) continue;

    const rawMilestones = (rawGoal as { milestones?: unknown }).milestones;
    const milestones: GoalMilestone[] = [];
    if (Array.isArray(rawMilestones)) {
      for (const rawMilestone of rawMilestones.slice(0, 6)) {
        if (typeof rawMilestone !== "object" || rawMilestone === null) continue;
        const milestoneTitle = (rawMilestone as { title?: unknown }).title;
        if (typeof milestoneTitle !== "string" || !milestoneTitle.trim()) continue;
        const targetDate = (rawMilestone as { targetDate?: unknown }).targetDate;
        milestones.push({
          id: randomUUID(),
          title: milestoneTitle.trim().slice(0, 100),
          targetDate:
            typeof targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
              ? targetDate
              : null,
        });
      }
    }

    goals.push({ id: randomUUID(), title: title.trim().slice(0, 80), milestones });
  }
  return goals;
}
```

Add the handler right after `handleLifePlanning`:

```ts
async function handleGoalExtraction(
  req: IncomingMessage,
  res: ServerResponse,
  cors: Record<string, string>,
) {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new HttpError(
      415,
      "unsupported_media_type",
      "Content-Type must be application/json.",
    );
  }

  const limit = limiter.check(clientKey(req, config.trustProxy));
  if (!limit.allowed) {
    const retryAfter = String(Math.ceil(limit.retryAfterMs / 1000));
    sendError(
      res,
      429,
      "rate_limited",
      "Too many requests. Please wait a moment and try again.",
      { ...cors, "Retry-After": retryAfter },
    );
    return;
  }

  const rawBody = await readBody(req);
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
  }

  const validation = validateLifePlanningRequest(body);
  if (!validation.ok) {
    throw new HttpError(400, "invalid_request", validation.error);
  }

  if (!provider) {
    throw new HttpError(
      503,
      "ai_not_configured",
      "Life Planning AI is not configured on this server yet.",
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on("close", onClose);

  try {
    const result = await provider.complete({
      messages: [
        { role: "system", content: GOAL_EXTRACTION_SYSTEM_PROMPT },
        ...validation.messages,
      ],
      maxOutputTokens: config.ai.maxOutputTokens,
      signal: controller.signal,
    });

    const goals = parseGoalsJson(result.content);
    if (!goals) {
      throw new HttpError(
        502,
        "ai_provider_error",
        "Aven couldn't organize that conversation into goals. Please try again.",
      );
    }

    sendJson(res, 200, { goals }, {
      ...cors,
      "X-Aven-Prompt-Version": GOAL_EXTRACTION_PROMPT_VERSION,
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const mapped = controller.signal.aborted
      ? mapProviderError(new AIProviderError("timeout", "aborted"))
      : mapProviderError(error);
    logger.error(
      `[goal-extraction] provider failure: ${
        error instanceof AIProviderError
          ? `${error.kind} ${error.status ?? ""}`.trim()
          : "unexpected"
      }`,
    );
    throw mapped;
  } finally {
    clearTimeout(timeout);
    res.off("close", onClose);
  }
}
```

Add the route, right after the existing `if (path === LIFE_PLANNING_PATH) { ... }` block inside `handler`:

```ts
      if (path === GOAL_EXTRACTION_PATH) {
        if (req.method !== "POST") {
          throw new HttpError(405, "method_not_allowed", "Use POST.");
        }
        await handleGoalExtraction(req, res, cors);
        return;
      }
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/server/goalExtraction.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 6: Run the full suite and commit**

Run: `npm test -- --runInBand`
Expected: PASS (all existing + new suites).

```bash
git add server/prompts/goalExtraction.ts server/app.ts tests/server/goalExtraction.test.ts
git commit -m "feat(server): add goal and milestone extraction endpoint"
```

---

### Task 2: Client — goal extraction API service

**Files:**
- Modify: `src/types/index.ts`
- Create: `src/services/goalExtractionApi.ts`
- Test: `tests/unit/goalExtractionApi.test.ts`

**Interfaces:**
- Consumes: `ApiChatMessage` and `buildApiMessages` from `src/services/lifePlanningApi.ts` (both already exported).
- Produces: `Milestone`, `Goal` types (`src/types/index.ts`); `extractGoals(messages, options): Promise<Goal[]>`, `GoalExtractionApiError`, `resolveGoalExtractionEndpoint`, `GOAL_EXTRACTION_ENDPOINT` (`src/services/goalExtractionApi.ts`) — consumed by Task 3/4's `PlanModal`.

- [ ] **Step 1: Add the `Goal`/`Milestone` types**

In `src/types/index.ts`, append after `VoiceStatus`:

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

- [ ] **Step 2: Write the failing unit tests**

Create `tests/unit/goalExtractionApi.test.ts`:

```ts
import {
  GoalExtractionApiError,
  extractGoals,
  resolveGoalExtractionEndpoint,
} from "../../src/services/goalExtractionApi";

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const ENDPOINT = "https://api.aven.test/api/life-planning/goals";
const turns = [{ role: "user" as const, content: "I want to become a nurse." }];

describe("resolveGoalExtractionEndpoint", () => {
  test("uses the configured API URL, the dev proxy, or nothing", () => {
    expect(
      resolveGoalExtractionEndpoint({ apiBaseUrl: "https://api.x", isDevelopment: false }),
    ).toBe("https://api.x/api/life-planning/goals");
    expect(resolveGoalExtractionEndpoint({ apiBaseUrl: "", isDevelopment: true })).toBe(
      "/api/life-planning/goals",
    );
    expect(resolveGoalExtractionEndpoint({ apiBaseUrl: "", isDevelopment: false })).toBeNull();
  });
});

describe("extractGoals", () => {
  test("posts the conversation and returns typed goals", async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(200, {
        goals: [{ id: "g1", title: "Become a nurse", milestones: [] }],
      }),
    );
    const goals = await extractGoals(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(goals).toEqual([{ id: "g1", title: "Become a nurse", milestones: [] }]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(JSON.parse(init.body as string)).toEqual({ messages: turns });
  });

  test("rejects an empty conversation without fetching", async () => {
    const fetchImpl = jest.fn();
    await expect(
      extractGoals([], { endpoint: ENDPOINT, fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ kind: "invalid_request" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("reports a missing endpoint as not configured without fetching", async () => {
    const fetchImpl = jest.fn();
    await expect(
      extractGoals(turns, { endpoint: null, fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ kind: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test.each([
    [503, { error: { code: "ai_not_configured" } }, "not_configured"],
    [429, { error: { code: "ai_busy" } }, "rate_limited"],
    [504, { error: { code: "ai_timeout" } }, "timeout"],
    [400, { error: { code: "invalid_request" } }, "invalid_request"],
    [502, { error: { code: "ai_provider_error" } }, "server"],
  ])("maps HTTP %i responses to typed errors", async (status, body, kind) => {
    const fetchImpl = jest.fn(async () => jsonResponse(status, body));
    const error = await extractGoals(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }).catch((caught: GoalExtractionApiError) => caught);

    expect(error).toBeInstanceOf(GoalExtractionApiError);
    expect(error).toMatchObject({ kind });
  });

  test("rejects a response whose goals field isn't an array", async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(200, { goals: "nope" }));
    const error = await extractGoals(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }).catch((caught: GoalExtractionApiError) => caught);

    expect(error).toBeInstanceOf(GoalExtractionApiError);
    expect(error).toMatchObject({ kind: "invalid_response" });
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npm test -- tests/unit/goalExtractionApi.test.ts`
Expected: FAIL — `Cannot find module '../../src/services/goalExtractionApi'`.

- [ ] **Step 4: Implement the client service**

Create `src/services/goalExtractionApi.ts`:

```ts
import { runtimeConfig } from "../config/runtime";
import type { Goal } from "../types";
import type { ApiChatMessage } from "./lifePlanningApi";

export const GOAL_EXTRACTION_ENDPOINT = "/api/life-planning/goals";
export const CLIENT_TIMEOUT_MS = 45000;

export type GoalExtractionErrorKind =
  | "not_configured"
  | "network"
  | "timeout"
  | "rate_limited"
  | "invalid_request"
  | "server"
  | "invalid_response"
  | "aborted";

export class GoalExtractionApiError extends Error {
  readonly kind: GoalExtractionErrorKind;

  constructor(kind: GoalExtractionErrorKind, message: string) {
    super(message);
    this.name = "GoalExtractionApiError";
    this.kind = kind;
  }

  get retryable(): boolean {
    return this.kind !== "invalid_request" && this.kind !== "aborted";
  }
}

export function resolveGoalExtractionEndpoint(config = runtimeConfig): string | null {
  if (config.apiBaseUrl) return `${config.apiBaseUrl}${GOAL_EXTRACTION_ENDPOINT}`;
  if (config.isDevelopment) return GOAL_EXTRACTION_ENDPOINT;
  return null;
}

function errorFromStatus(status: number, code: unknown, message: unknown): GoalExtractionApiError {
  const serverMessage = typeof message === "string" ? message : "";
  if (code === "ai_not_configured") {
    return new GoalExtractionApiError(
      "not_configured",
      "Life Planning AI isn't set up on the server yet, so no plan could be generated.",
    );
  }
  if (status === 429 || code === "ai_busy") {
    return new GoalExtractionApiError(
      "rate_limited",
      serverMessage || "Aven is busy right now. Please wait a moment and try again.",
    );
  }
  if (status === 504 || code === "ai_timeout") {
    return new GoalExtractionApiError(
      "timeout",
      "Aven took too long to organize your plan. Please try again.",
    );
  }
  if (status === 400 || status === 413 || status === 415) {
    return new GoalExtractionApiError(
      "invalid_request",
      "This conversation couldn't be sent. Try starting a new chat.",
    );
  }
  return new GoalExtractionApiError(
    "server",
    "Aven couldn't organize your plan right now. Please try again.",
  );
}

export async function extractGoals(
  messages: ApiChatMessage[],
  {
    signal,
    timeoutMs = CLIENT_TIMEOUT_MS,
    endpoint = resolveGoalExtractionEndpoint(),
    fetchImpl = (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
  }: {
    signal?: AbortSignal;
    timeoutMs?: number;
    endpoint?: string | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<Goal[]> {
  if (messages.length === 0) {
    throw new GoalExtractionApiError(
      "invalid_request",
      "Send a message in Life Planning before viewing your plan.",
    );
  }
  if (!endpoint) {
    throw new GoalExtractionApiError(
      "not_configured",
      "Life Planning AI isn't connected in this version of Aven yet.",
    );
  }
  if (signal?.aborted) {
    throw new GoalExtractionApiError("aborted", "The request was cancelled.");
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort);

  try {
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages }),
        signal: controller.signal,
      });
    } catch {
      if (timedOut) {
        throw new GoalExtractionApiError(
          "timeout",
          "Aven took too long to organize your plan. Please try again.",
        );
      }
      if (signal?.aborted) {
        throw new GoalExtractionApiError("aborted", "The request was cancelled.");
      }
      throw new GoalExtractionApiError(
        "network",
        "Couldn't reach Aven's Life Planning service. Check your connection and try again.",
      );
    }

    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const error = (data as { error?: { code?: unknown; message?: unknown } })?.error;
      throw errorFromStatus(response.status, error?.code, error?.message);
    }

    const goals = (data as { goals?: unknown })?.goals;
    if (!Array.isArray(goals)) {
      throw new GoalExtractionApiError(
        "invalid_response",
        "Aven sent back an unexpected response. Please try again.",
      );
    }

    return goals as Goal[];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm test -- tests/unit/goalExtractionApi.test.ts`
Expected: PASS (9 tests).

- [ ] **Step 6: Run the full suite and commit**

Run: `npm test -- --runInBand`

```bash
git add src/types/index.ts src/services/goalExtractionApi.ts tests/unit/goalExtractionApi.test.ts
git commit -m "feat(client): add goal extraction API client"
```

---

### Task 3: Life trajectory timeline component

**Files:**
- Create: `src/components/chat/GoalTimeline.tsx`
- Test: `tests/unit/goalTimeline.test.tsx`

**Interfaces:**
- Consumes: `Goal` type from `src/types/index.ts` (Task 2).
- Produces: `GoalTimeline({ goals }: { goals: Goal[] })` — consumed by `PlanModal` (Task 4).

- [ ] **Step 1: Write the failing render tests**

Create `tests/unit/goalTimeline.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { GoalTimeline } from "../../src/components/chat/GoalTimeline";
import type { Goal } from "../../src/types";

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

describe("GoalTimeline", () => {
  test("shows an empty-state message when there are no goals yet", () => {
    render(<GoalTimeline goals={[]} />);
    expect(
      screen.getByText(/keep chatting with aven about a specific goal/i),
    ).toBeInTheDocument();
  });

  test("renders each goal with its milestones in order", () => {
    render(<GoalTimeline goals={goals} />);
    expect(screen.getByText("Become a registered nurse")).toBeInTheDocument();
    expect(screen.getByText("Finish prerequisite courses")).toBeInTheDocument();
    expect(screen.getByText("Apply to nursing programs")).toBeInTheDocument();
    expect(screen.getByText("May 1, 2027")).toBeInTheDocument();
    expect(screen.getByText("No date set")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/unit/goalTimeline.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `GoalTimeline`**

Create `src/components/chat/GoalTimeline.tsx`:

```tsx
import { motion, useReducedMotion } from "framer-motion";
import type { Goal } from "../../types";

function formatTargetDate(targetDate: string | null): string {
  if (!targetDate) return "No date set";
  const date = new Date(`${targetDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "No date set";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function GoalTimeline({ goals }: { goals: Goal[] }) {
  const prefersReducedMotion = useReducedMotion();

  if (goals.length === 0) {
    return (
      <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
        Keep chatting with Aven about a specific goal, then check back here to
        see it mapped out.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6" data-testid="goal-timeline">
      {goals.map((goal, goalIndex) => (
        <section key={goal.id} aria-label={goal.title} className="flex flex-col gap-3">
          <h3 className="m-0 text-lg font-normal text-[rgba(33,36,51,0.92)]">
            {goal.title}
          </h3>
          {goal.milestones.length === 0 ? (
            <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.72)]">
              No milestones yet.
            </p>
          ) : (
            <ol className="m-0 flex list-none flex-col gap-2 border-l border-white/50 pl-4">
              {goal.milestones.map((milestone, milestoneIndex) => (
                <motion.li
                  key={milestone.id}
                  className="relative rounded-[14px] border border-white/40 bg-white/20 px-3.5 py-2.5"
                  initial={{ opacity: 0, x: prefersReducedMotion ? 0 : -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.3,
                    delay: prefersReducedMotion
                      ? 0
                      : (goalIndex * goal.milestones.length + milestoneIndex) * 0.04,
                  }}
                >
                  <span className="m-0 block text-sm font-normal text-[rgba(33,36,51,0.9)]">
                    {milestone.title}
                  </span>
                  <time className="m-0 block text-xs font-light text-[rgba(53,57,74,0.72)]">
                    {formatTargetDate(milestone.targetDate)}
                  </time>
                </motion.li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- tests/unit/goalTimeline.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Run the full suite and commit**

Run: `npm test -- --runInBand`

```bash
git add src/components/chat/GoalTimeline.tsx tests/unit/goalTimeline.test.tsx
git commit -m "feat(ui): add life goal timeline component"
```

---

### Task 4: Plan modal + "My Plan" entry point

**Files:**
- Create: `src/components/chat/PlanModal.tsx`
- Modify: `src/components/chat/ChatBox.tsx`
- Modify: `src/App.tsx`
- Test: `tests/PlanModal.test.tsx`

**Interfaces:**
- Consumes: `extractGoals`/`GoalExtractionApiError` (Task 2), `GoalTimeline` (Task 3), `ApiChatMessage` (existing).
- Produces: `PlanModal({ open, apiMessages, onClose })`; `ChatBox` gains optional `onViewPlan?: () => void`; `App` gains `planModalOpen` state — consumed by Task 5 (download button goes inside this same modal).

- [ ] **Step 1: Write the failing modal tests**

Create `tests/PlanModal.test.tsx`:

```tsx
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PlanModal } from "../src/components/chat/PlanModal";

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

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("PlanModal", () => {
  test("fetches and renders goals when it opens", async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, {
        goals: [{ id: "g1", title: "Become a nurse", milestones: [] }],
      }),
    ) as unknown as typeof fetch;

    render(<PlanModal open apiMessages={apiMessages} onClose={jest.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/organizing your plan/i);
    await flush();

    expect(screen.getByText("Become a nurse")).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  test("shows a retryable error on failure", async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { error: { code: "ai_not_configured" } }))
      as unknown as typeof fetch;

    render(<PlanModal open apiMessages={apiMessages} onClose={jest.fn()} />);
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
    render(<PlanModal open apiMessages={apiMessages} onClose={onClose} />);
    await flush();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Close plan" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test("does not fetch while closed", () => {
    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    render(<PlanModal open={false} apiMessages={apiMessages} onClose={jest.fn()} />);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/PlanModal.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `PlanModal`**

Create `src/components/chat/PlanModal.tsx`:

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
import { GoalTimeline } from "./GoalTimeline";

type Status = "idle" | "loading" | "error" | "success";

function describeError(error: unknown): string {
  if (error instanceof GoalExtractionApiError) return error.message;
  return "Aven couldn't organize your plan right now. Please try again.";
}

export function PlanModal({
  open,
  apiMessages,
  onClose,
}: {
  open: boolean;
  apiMessages: ApiChatMessage[];
  onClose: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [errorMessage, setErrorMessage] = useState("");

  const load = (signal?: AbortSignal) => {
    setStatus("loading");
    setErrorMessage("");
    extractGoals(apiMessages, { signal })
      .then((result) => {
        if (signal?.aborted) return;
        setGoals(result);
        setStatus("success");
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
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
    // apiMessages is a fresh array every render; only re-fetch when the modal
    // opens, not on every parent re-render. Retry is manual.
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
                  onClick={() => load()}
                >
                  Retry
                </button>
              </div>
            )}

            {status === "success" && <GoalTimeline goals={goals} />}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
```

- [ ] **Step 4: Run the modal tests to verify they pass**

Run: `npm test -- tests/PlanModal.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 5: Add the "View plan" button to `ChatBox`**

In `src/components/chat/ChatBox.tsx`, add `PiListChecksThin` to the `react-icons/pi` import:

```tsx
import {
  PiFileTextThin,
  PiListChecksThin,
  PiMicrophoneThin,
  PiPaperclipThin,
  PiPaperPlaneRightThin,
  PiPlusThin,
  PiXThin,
} from "react-icons/pi";
```

Add `onViewPlan` to the prop list (right after `onNewChat?: () => void;`):

```tsx
  onNewChat?: () => void;
  onViewPlan?: () => void;
```

and to the destructured parameters (right after `onNewChat,`):

```tsx
  onNewChat,
  onViewPlan,
```

Add the button right after the existing "New chat" button block (which reads `{onNewChat && messages.length > 0 && ( ... )}`):

```tsx
          {onViewPlan && messages.length > 0 && (
            <button
              type="button"
              className="grid h-10.5 w-10.5 place-items-center rounded-full border border-white/40 bg-white/9 text-[rgba(29,33,45,0.8)] shadow-[inset_0_1px_0_rgba(255,255,255,0.26)]"
              aria-label="View my plan"
              title="See your goals as a plan"
              onClick={onViewPlan}
            >
              <PiListChecksThin />
            </button>
          )}
```

- [ ] **Step 6: Wire the modal into `App.tsx`**

Add the import, alongside the other chat component imports:

```tsx
import { PlanModal } from "./components/chat/PlanModal";
```

Add state, next to `const [recentChatsOpen, setRecentChatsOpen] = useState(false);`:

```tsx
  const [planModalOpen, setPlanModalOpen] = useState(false);
```

Pass `onViewPlan` down through `AvenHome`'s prop type (next to `onNewChat: () => void;`) and destructured parameters (next to `onNewChat,`):

```tsx
  onNewChat: () => void;
  onViewPlan: () => void;
```

```tsx
  onNewChat,
  onViewPlan,
```

Pass it to `ChatBox` inside `AvenHome` (next to `onNewChat={onNewChat}`):

```tsx
            onNewChat={onNewChat}
            onViewPlan={onViewPlan}
```

Pass it from `App` into `<AvenHome ... />` (next to `onNewChat={handleNewChat}`):

```tsx
              onNewChat={handleNewChat}
              onViewPlan={() => setPlanModalOpen(true)}
```

Render the modal next to `<RecentChatsModal ... />` at the bottom of `App`'s JSX, right after it:

```tsx
      <PlanModal
        open={screen === "home" && planModalOpen}
        apiMessages={buildApiMessages(messages)}
        onClose={() => setPlanModalOpen(false)}
      />
```

- [ ] **Step 7: Run the full suite and commit**

Run: `npm test -- --runInBand`
Expected: PASS.

```bash
git add src/components/chat/PlanModal.tsx src/components/chat/ChatBox.tsx src/App.tsx tests/PlanModal.test.tsx
git commit -m "feat(ui): add plan modal with life goal timeline"
```

---

### Task 5: Shareable plan card (download as image)

**Files:**
- Modify: `package.json`
- Create: `src/utils/exportPlanImage.ts`
- Modify: `src/components/chat/PlanModal.tsx`
- Test: `tests/unit/exportPlanImage.test.ts`

**Interfaces:**
- Produces: `exportElementAsPng(element: HTMLElement, filename: string): Promise<void>`.
- Consumes: `html-to-image`'s `toPng`.

- [ ] **Step 1: Add the dependency**

```bash
npm install html-to-image
```

Expected: `package.json`'s `dependencies` gains an `html-to-image` entry and `package-lock.json` updates. (Requires network access; if the sandbox has none, run this step on a machine that does and commit the lockfile change.)

- [ ] **Step 2: Write the failing unit test**

Create `tests/unit/exportPlanImage.test.ts`:

```ts
import { toPng } from "html-to-image";
import { exportElementAsPng } from "../../src/utils/exportPlanImage";

jest.mock("html-to-image", () => ({ toPng: jest.fn() }));

describe("exportElementAsPng", () => {
  afterEach(() => jest.clearAllMocks());

  test("renders the element to a PNG and triggers a download", async () => {
    (toPng as jest.Mock).mockResolvedValue("data:image/png;base64,abc123");
    const element = document.createElement("div");
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    await exportElementAsPng(element, "my-plan.png");

    expect(toPng).toHaveBeenCalledWith(element, expect.objectContaining({ pixelRatio: 2 }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });

  test("rethrows when rendering fails", async () => {
    (toPng as jest.Mock).mockRejectedValue(new Error("boom"));
    const element = document.createElement("div");

    await expect(exportElementAsPng(element, "my-plan.png")).rejects.toThrow("boom");
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/unit/exportPlanImage.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement the export helper**

Create `src/utils/exportPlanImage.ts`:

```ts
import { toPng } from "html-to-image";

// Renders a DOM element to a PNG data URL and immediately downloads it.
// Wrapped so PlanModal never touches html-to-image directly, which keeps the
// component testable without a real canvas/rendering pipeline.
export async function exportElementAsPng(
  element: HTMLElement,
  filename: string,
): Promise<void> {
  const dataUrl = await toPng(element, { pixelRatio: 2, backgroundColor: "#f4f1fb" });
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/unit/exportPlanImage.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Add the download button to `PlanModal`**

In `src/components/chat/PlanModal.tsx`, add the import:

```tsx
import { exportElementAsPng } from "../../utils/exportPlanImage";
```

Add a ref next to the other refs:

```tsx
  const planContent = useRef<HTMLDivElement>(null);
  const [downloadError, setDownloadError] = useState("");
```

Wrap the `GoalTimeline` success block in a ref'd container and add the download button, replacing:

```tsx
            {status === "success" && <GoalTimeline goals={goals} />}
```

with:

```tsx
            {status === "success" && (
              <>
                <div ref={planContent} className="rounded-[20px] bg-white/10 p-4">
                  <GoalTimeline goals={goals} />
                </div>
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
                {downloadError && (
                  <p role="alert" className="m-0 text-sm text-rose-800">
                    {downloadError}
                  </p>
                )}
              </>
            )}
```

- [ ] **Step 7: Add a test for the download button to `tests/PlanModal.test.tsx`**

Append to the `describe("PlanModal", ...)` block in `tests/PlanModal.test.tsx`:

```tsx
  test("downloads the plan as an image when goals exist", async () => {
    jest.mock("html-to-image", () => ({ toPng: jest.fn().mockResolvedValue("data:image/png;base64,x") }));
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, { goals: [{ id: "g1", title: "Become a nurse", milestones: [] }] }),
    ) as unknown as typeof fetch;
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    render(<PlanModal open apiMessages={apiMessages} onClose={jest.fn()} />);
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "Download plan" }));
    await flush();

    expect(clickSpy).toHaveBeenCalled();
    clickSpy.mockRestore();
  });
```

Add `import { toPng } from "html-to-image";` is not needed here since the module mock above is inline; instead add this line at the very top of the test file, before any `render` calls, so Jest can hoist the mock:

```tsx
jest.mock("html-to-image", () => ({ toPng: jest.fn().mockResolvedValue("data:image/png;base64,x") }));
```

Remove the duplicate `jest.mock(...)` call inside the new test body (keep only the top-level one).

- [ ] **Step 8: Run the full suite and commit**

Run: `npm test -- --runInBand`
Expected: PASS.

```bash
git add package.json package-lock.json src/utils/exportPlanImage.ts src/components/chat/PlanModal.tsx tests/unit/exportPlanImage.test.ts tests/PlanModal.test.tsx
git commit -m "feat(ui): add shareable plan card download"
```

---

### Task 6: "What If?" pure helper

**Files:**
- Create: `src/utils/whatIf.ts`
- Test: `tests/unit/whatIf.test.ts`

**Interfaces:**
- Consumes: `ApiChatMessage`, `buildApiMessages` from `src/services/lifePlanningApi.ts`; `ChatMessage` from `src/types`.
- Produces: `buildWhatIfRequests(history, optionA, optionB): { a: ApiChatMessage[]; b: ApiChatMessage[] }` — consumed by `WhatIfModal` (Task 7).

- [ ] **Step 1: Write the failing unit tests**

Create `tests/unit/whatIf.test.ts`:

```ts
import { buildWhatIfRequests } from "../../src/utils/whatIf";
import type { ChatMessage } from "../../src/types";

function message(role: ChatMessage["role"], text: string): ChatMessage {
  return { id: `${role}-${text}`, role, text, createdAt: "2026-12-03T10:00:00.000Z" };
}

describe("buildWhatIfRequests", () => {
  const history = [
    message("user", "I'm deciding between two job offers."),
    message("aven", "Tell me about both."),
  ];

  test("shares the same conversation context in both branches", () => {
    const { a, b } = buildWhatIfRequests(history, "Take the startup job", "Stay at my current job");

    expect(a.slice(0, -1)).toEqual(b.slice(0, -1));
    expect(a.slice(0, -1)).toEqual([
      { role: "user", content: "I'm deciding between two job offers." },
      { role: "assistant", content: "Tell me about both." },
    ]);
  });

  test("frames each branch around its own option and names it A or B", () => {
    const { a, b } = buildWhatIfRequests(history, "Take the startup job", "Stay at my current job");

    expect(a[a.length - 1].role).toBe("user");
    expect(a[a.length - 1].content).toContain("path A");
    expect(a[a.length - 1].content).toContain("Take the startup job");
    expect(b[b.length - 1].content).toContain("path B");
    expect(b[b.length - 1].content).toContain("Stay at my current job");
  });

  test("trims and truncates very long option text", () => {
    const longOption = `  ${"x".repeat(400)}  `;
    const { a } = buildWhatIfRequests(history, longOption, "short");
    const sentOption = a[a.length - 1].content;
    expect(sentOption).not.toMatch(/^\s|\s$/);
    expect(sentOption.length).toBeLessThan(longOption.length);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/unit/whatIf.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the helper**

Create `src/utils/whatIf.ts`:

```ts
import { buildApiMessages, type ApiChatMessage } from "../services/lifePlanningApi";
import type { ChatMessage } from "../types";

export const WHAT_IF_MAX_OPTION_CHARS = 300;

function framingMessage(label: "A" | "B", option: string): ApiChatMessage {
  const trimmed = option.trim().slice(0, WHAT_IF_MAX_OPTION_CHARS);
  return {
    role: "user",
    content: `For this decision, evaluate only path ${label}: "${trimmed}". Walk through the likely benefits, costs, risks, and milestones of this path specifically, using everything I've told you so far. Do not discuss the other path.`,
  };
}

// Builds two independent API requests from the same shared conversation
// context, one per option, so they can be sent in parallel and compared
// side by side without either answer leaking into the other's context.
export function buildWhatIfRequests(
  history: ChatMessage[],
  optionA: string,
  optionB: string,
): { a: ApiChatMessage[]; b: ApiChatMessage[] } {
  const context = buildApiMessages(history);
  return {
    a: [...context, framingMessage("A", optionA)],
    b: [...context, framingMessage("B", optionB)],
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- tests/unit/whatIf.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Run the full suite and commit**

Run: `npm test -- --runInBand`

```bash
git add src/utils/whatIf.ts tests/unit/whatIf.test.ts
git commit -m "feat(ui): add what-if request builder"
```

---

### Task 7: What-If comparison modal + "Compare paths" entry point

**Files:**
- Create: `src/components/chat/WhatIfModal.tsx`
- Modify: `src/components/chat/ChatBox.tsx`
- Modify: `src/App.tsx`
- Test: `tests/WhatIfModal.test.tsx`

**Interfaces:**
- Consumes: `buildWhatIfRequests` (Task 6), `sendLifePlanningMessage`/`LifePlanningApiError` from `src/services/lifePlanningApi.ts` (existing).
- Produces: `WhatIfModal({ open, history, onClose })`; `ChatBox` gains optional `onWhatIf?: () => void`; `App` gains `whatIfModalOpen` state.

- [ ] **Step 1: Write the failing modal tests**

Create `tests/WhatIfModal.test.tsx`:

```tsx
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { WhatIfModal } from "../src/components/chat/WhatIfModal";
import type { ChatMessage } from "../src/types";

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function reply(content: string) {
  return jsonResponse(200, { message: { role: "assistant", content }, model: "m", provider: "gemini" });
}

async function flush() {
  await act(async () => {
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
  });
}

const originalFetch = globalThis.fetch;
const history: ChatMessage[] = [
  { id: "1", role: "user", text: "Comparing two job offers.", createdAt: "2026-12-03T10:00:00.000Z" },
];

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("WhatIfModal", () => {
  test("sends two parallel requests and renders both answers", async () => {
    const fetchImpl = jest
      .fn()
      .mockImplementationOnce(async () => reply("Path A looks strong for growth."))
      .mockImplementationOnce(async () => reply("Path B is safer short term."));
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Take the startup job" } });
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Stay at my current job" } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await flush();

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Path A looks strong for growth.")).toBeInTheDocument();
    expect(screen.getByText("Path B is safer short term.")).toBeInTheDocument();
  });

  test("shows an error in one column without blocking the other", async () => {
    const fetchImpl = jest
      .fn()
      .mockImplementationOnce(async () => jsonResponse(503, { error: { code: "ai_not_configured" } }))
      .mockImplementationOnce(async () => reply("Path B is safer short term."));
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Take the startup job" } });
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Stay at my current job" } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await flush();

    const columnA = within(screen.getByLabelText("Path A result"));
    expect(columnA.getByRole("alert")).toBeInTheDocument();
    const columnB = within(screen.getByLabelText("Path B result"));
    expect(columnB.getByText("Path B is safer short term.")).toBeInTheDocument();
  });

  test("disables Compare until both options are filled in", () => {
    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Option A" } });
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Option B" } });
    expect(screen.getByRole("button", { name: "Compare" })).toBeEnabled();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/WhatIfModal.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `WhatIfModal`**

Create `src/components/chat/WhatIfModal.tsx`:

```tsx
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { PiXThin } from "react-icons/pi";
import {
  LifePlanningApiError,
  sendLifePlanningMessage,
} from "../../services/lifePlanningApi";
import type { ChatMessage } from "../../types";
import { buildWhatIfRequests } from "../../utils/whatIf";

type ColumnState = { status: "idle" | "loading" | "done" | "error"; content: string; error: string };

const IDLE_COLUMN: ColumnState = { status: "idle", content: "", error: "" };

function describeError(error: unknown): string {
  if (error instanceof LifePlanningApiError) return error.message;
  return "Something went wrong. Please try again.";
}

function ResultColumn({ label, state }: { label: string; state: ColumnState }) {
  return (
    <div
      aria-label={`${label} result`}
      className="flex min-h-24 flex-1 flex-col gap-2 rounded-[18px] border border-white/40 bg-white/15 p-3.5"
    >
      <h3 className="m-0 text-sm font-normal text-[rgba(33,36,51,0.9)]">{label}</h3>
      {state.status === "loading" && (
        <p role="status" className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
          Thinking...
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="m-0 text-sm text-rose-800">
          {state.error}
        </p>
      )}
      {state.status === "done" && (
        <p className="m-0 whitespace-pre-wrap text-sm leading-[1.45] text-[rgba(35,39,54,0.9)]">
          {state.content}
        </p>
      )}
    </div>
  );
}

export function WhatIfModal({
  open,
  history,
  onClose,
}: {
  open: boolean;
  history: ChatMessage[];
  onClose: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const [optionA, setOptionA] = useState("");
  const [optionB, setOptionB] = useState("");
  const [columnA, setColumnA] = useState<ColumnState>(IDLE_COLUMN);
  const [columnB, setColumnB] = useState<ColumnState>(IDLE_COLUMN);

  const canCompare = optionA.trim().length > 0 && optionB.trim().length > 0;

  const handleCompare = () => {
    if (!canCompare) return;
    const { a, b } = buildWhatIfRequests(history, optionA, optionB);
    setColumnA({ status: "loading", content: "", error: "" });
    setColumnB({ status: "loading", content: "", error: "" });

    sendLifePlanningMessage(a)
      .then((result) => setColumnA({ status: "done", content: result.content, error: "" }))
      .catch((error: unknown) =>
        setColumnA({ status: "error", content: "", error: describeError(error) }),
      );

    sendLifePlanningMessage(b)
      .then((result) => setColumnB({ status: "done", content: result.content, error: "" }))
      .catch((error: unknown) =>
        setColumnB({ status: "error", content: "", error: describeError(error) }),
      );
  };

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
          key="what-if-modal"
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
            aria-labelledby="what-if-modal-title"
            className="flex max-h-[min(80dvh,640px)] w-full min-w-0 max-w-170 flex-col gap-4 overflow-y-auto rounded-[28px] border border-white/50 bg-white/45 p-5 text-[rgba(33,36,51,0.92)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_24px_48px_rgba(110,104,160,0.18)] backdrop-blur-[22px] max-[760px]:p-4"
            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 14, scale: prefersReducedMotion ? 1 : 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: prefersReducedMotion ? 0 : 10, scale: prefersReducedMotion ? 1 : 0.98 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.28, ease: [0.22, 0.61, 0.36, 1] }}
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-start gap-3">
              <h2
                id="what-if-modal-title"
                className="m-0 flex-1 text-2xl font-light tracking-[-0.04em]"
              >
                Compare two paths
              </h2>
              <button
                type="button"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/50 bg-white/25 text-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] hover:bg-white/40"
                aria-label="Close compare paths"
                onClick={onClose}
              >
                <PiXThin aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-light text-[rgba(53,57,74,0.85)]">
                Path A
                <input
                  type="text"
                  value={optionA}
                  onChange={(event) => setOptionA(event.target.value)}
                  placeholder="e.g. Take the startup job"
                  className="min-h-10 rounded-xl border border-white/50 bg-white/30 px-3 text-sm text-[rgba(32,34,47,0.9)]"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-light text-[rgba(53,57,74,0.85)]">
                Path B
                <input
                  type="text"
                  value={optionB}
                  onChange={(event) => setOptionB(event.target.value)}
                  placeholder="e.g. Stay at my current job"
                  className="min-h-10 rounded-xl border border-white/50 bg-white/30 px-3 text-sm text-[rgba(32,34,47,0.9)]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={!canCompare}
              onClick={handleCompare}
              className="self-start rounded-full border border-white/60 bg-white/45 px-5 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60 disabled:cursor-not-allowed disabled:opacity-55"
            >
              Compare
            </button>

            <div className="flex flex-col gap-3 sm:flex-row">
              <ResultColumn label="Path A" state={columnA} />
              <ResultColumn label="Path B" state={columnB} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
```

- [ ] **Step 4: Run the modal tests to verify they pass**

Run: `npm test -- tests/WhatIfModal.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Add the "Compare paths" button to `ChatBox`**

In `src/components/chat/ChatBox.tsx`, add `PiGitBranchThin` to the `react-icons/pi` import (next to `PiListChecksThin` added in Task 4):

```tsx
import {
  PiFileTextThin,
  PiGitBranchThin,
  PiListChecksThin,
  PiMicrophoneThin,
  PiPaperclipThin,
  PiPaperPlaneRightThin,
  PiPlusThin,
  PiXThin,
} from "react-icons/pi";
```

Add `onWhatIf` to the prop type (next to `onViewPlan?: () => void;`) and destructured parameters (next to `onViewPlan,`):

```tsx
  onViewPlan?: () => void;
  onWhatIf?: () => void;
```

```tsx
  onViewPlan,
  onWhatIf,
```

Add the button right after the "View my plan" button added in Task 4:

```tsx
          {onWhatIf && messages.length > 0 && (
            <button
              type="button"
              className="grid h-10.5 w-10.5 place-items-center rounded-full border border-white/40 bg-white/9 text-[rgba(29,33,45,0.8)] shadow-[inset_0_1px_0_rgba(255,255,255,0.26)]"
              aria-label="Compare two paths"
              title="See how two options compare"
              onClick={onWhatIf}
            >
              <PiGitBranchThin />
            </button>
          )}
```

- [ ] **Step 6: Wire the modal into `App.tsx`**

Add the import:

```tsx
import { WhatIfModal } from "./components/chat/WhatIfModal";
```

Add state, next to `const [planModalOpen, setPlanModalOpen] = useState(false);`:

```tsx
  const [whatIfModalOpen, setWhatIfModalOpen] = useState(false);
```

Thread `onWhatIf` through `AvenHome`'s prop type and destructured parameters the same way as `onViewPlan` in Task 4 (next to each `onViewPlan` line), and pass it to `ChatBox` (next to `onViewPlan={onViewPlan}`):

```tsx
  onViewPlan: () => void;
  onWhatIf: () => void;
```

```tsx
  onViewPlan,
  onWhatIf,
```

```tsx
            onViewPlan={onViewPlan}
            onWhatIf={onWhatIf}
```

Pass it from `App` into `<AvenHome ... />` (next to `onViewPlan={() => setPlanModalOpen(true)}`):

```tsx
              onViewPlan={() => setPlanModalOpen(true)}
              onWhatIf={() => setWhatIfModalOpen(true)}
```

Render the modal next to `<PlanModal ... />`:

```tsx
      <WhatIfModal
        open={screen === "home" && whatIfModalOpen}
        history={messages}
        onClose={() => setWhatIfModalOpen(false)}
      />
```

- [ ] **Step 7: Run the full suite and commit**

Run: `npm test -- --runInBand`
Expected: PASS.

```bash
git add src/components/chat/WhatIfModal.tsx src/components/chat/ChatBox.tsx src/App.tsx tests/WhatIfModal.test.tsx
git commit -m "feat(ui): add what-if two-path comparison modal"
```

---

### Task 8: Server — per-request thinking-effort override

**Files:**
- Modify: `server/ai/types.ts`
- Modify: `server/ai/geminiProvider.ts`
- Modify: `server/validation.ts`
- Modify: `server/app.ts`
- Test: `tests/server/gemini.test.ts`, `tests/server/app.test.ts`

**Interfaces:**
- Produces: `CompletionRequest.thinkingLevel?: string | null`; `ValidationResult`'s `ok: true` branch gains `thinkingLevel?: string`; `THINKING_LEVELS` exported from `server/validation.ts`.

- [ ] **Step 1: Write the failing provider test**

In `tests/server/gemini.test.ts`, add this test inside the existing `describe("Gemini provider", ...)` block, right after the `"omits thinkingConfig when no level is set..."` test:

```ts
  test("a per-request thinkingLevel overrides the provider's configured default", async () => {
    const fetchImpl = jest.fn(async () => geminiReply([{ text: "ok" }]));
    const provider = providerWith(fetchImpl, "low");

    await provider.complete({ ...request, thinkingLevel: "high" });

    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "high" });
  });

  test("an explicit per-request thinkingLevel of null disables thinking even with a configured default", async () => {
    const fetchImpl = jest.fn(async () => geminiReply([{ text: "ok" }]));
    const provider = providerWith(fetchImpl, "low");

    await provider.complete({ ...request, thinkingLevel: null });

    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.generationConfig.thinkingConfig).toBeUndefined();
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/server/gemini.test.ts`
Expected: FAIL — both new assertions see `thinkingLevel: "low"` (the provider default), since `CompletionRequest` does not yet carry a per-request override.

- [ ] **Step 3: Add `thinkingLevel` to `CompletionRequest`**

In `server/ai/types.ts`, change:

```ts
export type CompletionRequest = {
  messages: ProviderMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
};
```

to:

```ts
export type CompletionRequest = {
  messages: ProviderMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
  // Per-request override of the server's configured default (Gemini only).
  // undefined keeps the default; null explicitly disables thinking.
  thinkingLevel?: string | null;
};
```

- [ ] **Step 4: Honor the override in `geminiProvider.ts`**

In `server/ai/geminiProvider.ts`, change the `complete` method's destructuring and the two places that reference `thinkingLevel`:

```ts
    async complete({
      messages,
      maxOutputTokens,
      signal,
      thinkingLevel: requestThinkingLevel,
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
            },
          }),
          signal,
        });
```

and:

```ts
        const withThinking = Boolean(effectiveThinkingLevel) && thinkingSupported;
```

(replacing the old `const withThinking = Boolean(thinkingLevel) && thinkingSupported;` line).

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/server/gemini.test.ts`
Expected: PASS (all cases in the file, including the two new ones).

- [ ] **Step 6: Write the failing validation + endpoint tests**

In `tests/server/app.test.ts`, add this test inside `describe("POST /api/chat/life-planning", ...)`, right after the first test (`"returns a typed assistant reply..."`):

```ts
  test("forwards a valid thinkingLevel from the request body to the provider", async () => {
    await start();
    const response = await post({ ...validBody, thinkingLevel: "high" });

    expect(response.status).toBe(200);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.thinkingLevel).toBe("high");
  });

  test("rejects an invalid thinkingLevel with 400 and never calls the provider", async () => {
    await start();
    const response = await post({ ...validBody, thinkingLevel: "extreme" });

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("invalid_request");
    expect(provider.complete).not.toHaveBeenCalled();
  });
```

(`CompletionRequest` must already be imported at the top of `tests/server/app.test.ts` — check the existing import from `"../../server/ai/types.ts"` and add `CompletionRequest` to it if it is not already there.)

- [ ] **Step 7: Run the tests to verify they fail**

Run: `npm test -- tests/server/app.test.ts`
Expected: FAIL — `request.thinkingLevel` is `undefined` for the first new test; the second new test gets a 200 instead of 400, since nothing validates `thinkingLevel` yet.

- [ ] **Step 8: Validate `thinkingLevel` in `server/validation.ts`**

Change the `ValidationResult` type:

```ts
export type ValidationResult =
  | { ok: true; messages: ChatTurn[]; thinkingLevel?: string }
  | { ok: false; error: string };
```

Add the allowed levels, right after `LIMITS`:

```ts
export const THINKING_LEVELS = ["minimal", "low", "medium", "high"] as const;
```

At the end of `validateLifePlanningRequest`, replace the final `return { ok: true, messages: turns };` with:

```ts
  let thinkingLevel: string | undefined;
  if (body.thinkingLevel !== undefined) {
    if (
      typeof body.thinkingLevel !== "string" ||
      !THINKING_LEVELS.includes(body.thinkingLevel as (typeof THINKING_LEVELS)[number])
    ) {
      return {
        ok: false,
        error: `thinkingLevel must be one of: ${THINKING_LEVELS.join(", ")}.`,
      };
    }
    thinkingLevel = body.thinkingLevel;
  }

  return { ok: true, messages: turns, ...(thinkingLevel ? { thinkingLevel } : {}) };
```

- [ ] **Step 9: Forward `thinkingLevel` in `handleLifePlanning`**

In `server/app.ts`, inside `handleLifePlanning`, change the `provider.complete` call:

```ts
      const result = await provider.complete({
        messages: [
          { role: "system", content: buildLifePlanningSystemPrompt(new Date(now())) },
          ...validation.messages,
        ],
        maxOutputTokens: config.ai.maxOutputTokens,
        signal: controller.signal,
        thinkingLevel: validation.thinkingLevel,
      });
```

(adds the `thinkingLevel: validation.thinkingLevel` line; `validation.thinkingLevel` is `undefined` when the client didn't send one, which keeps the provider's configured default, matching Step 4's `CompletionRequest.thinkingLevel` contract).

- [ ] **Step 10: Run the tests to verify they pass**

Run: `npm test -- tests/server/app.test.ts tests/server/gemini.test.ts`
Expected: PASS.

- [ ] **Step 11: Run the full suite and commit**

Run: `npm test -- --runInBand`
Expected: PASS.

```bash
git add server/ai/types.ts server/ai/geminiProvider.ts server/validation.ts server/app.ts tests/server/gemini.test.ts tests/server/app.test.ts
git commit -m "feat(server): support a per-request AI thinking-effort override"
```

---

### Task 9: Client — send `thinkingLevel`

**Files:**
- Modify: `src/services/lifePlanningApi.ts`
- Test: `tests/unit/lifePlanningApi.test.ts`

**Interfaces:**
- Produces: `sendLifePlanningMessage(messages, { thinkingLevel?, ... })` — consumed by Task 10's `App.tsx`.

- [ ] **Step 1: Write the failing unit test**

In `tests/unit/lifePlanningApi.test.ts`, add this test inside `describe("sendLifePlanningMessage", ...)`, right after `"posts the conversation and returns the typed reply"`:

```ts
  test("includes thinkingLevel in the body only when it is set", async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(200, { message: { role: "assistant", content: "ok" }, model: "m", provider: "gemini" }),
    );

    await sendLifePlanningMessage(turns, {
      endpoint: ENDPOINT,
      thinkingLevel: "high",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(JSON.parse((fetchImpl.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      messages: turns,
      thinkingLevel: "high",
    });

    await sendLifePlanningMessage(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(JSON.parse((fetchImpl.mock.calls[1][1] as RequestInit).body as string)).toEqual({
      messages: turns,
    });
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/lifePlanningApi.test.ts`
Expected: FAIL — TypeScript error / the sent body never contains `thinkingLevel`.

- [ ] **Step 3: Add the parameter to `sendLifePlanningMessage`**

In `src/services/lifePlanningApi.ts`, change the function signature:

```ts
export async function sendLifePlanningMessage(
  messages: ApiChatMessage[],
  {
    signal,
    timeoutMs = CLIENT_TIMEOUT_MS,
    thinkingLevel,
    endpoint = resolveEndpoint(),
    fetchImpl = (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
  }: {
    signal?: AbortSignal;
    timeoutMs?: number;
    thinkingLevel?: string;
    endpoint?: string | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<LifePlanningReply> {
```

and the fetch body:

```ts
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages, ...(thinkingLevel ? { thinkingLevel } : {}) }),
        signal: controller.signal,
      });
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/lifePlanningApi.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full suite and commit**

Run: `npm test -- --runInBand`

```bash
git add src/services/lifePlanningApi.ts tests/unit/lifePlanningApi.test.ts
git commit -m "feat(client): send thinkingLevel to the life-planning endpoint"
```

---

### Task 10: Wire the Deep Thinking toggle end-to-end

**Files:**
- Modify: `src/components/chat/ChatBox.tsx`
- Modify: `src/App.tsx`
- Test: `tests/LifePlanningChat.test.tsx`

**Interfaces:**
- Consumes: `sendLifePlanningMessage` with `thinkingLevel` (Task 9).
- Produces: `deepThinkingEnabled`/`onToggleDeepThinking` lifted into `ChatBox`'s props (replacing its internal `useState`).

- [ ] **Step 1: Write the failing end-to-end test**

In `tests/LifePlanningChat.test.tsx`, add this test inside the top-level `describe` block (match the file's existing `enterLifePlanning`/`send`/`deferredFetch` helpers already defined above in the file):

```tsx
test("sending with Deep Thinking enabled sets thinkingLevel to high", async () => {
  const { mock, calls } = deferredFetch();
  await enterLifePlanning();

  fireEvent.click(screen.getByRole("button", { name: "Deep thinking" }));
  send("Help me plan my next semester.");
  await flush();

  expect(calls).toHaveLength(1);
  expect(calls[0].body).toMatchObject({ thinkingLevel: "high" });

  act(() => calls[0].resolve(reply("Here is a plan.")));
  await flush();

  expect(mock).toHaveBeenCalledTimes(1);
});

test("sending with Deep Thinking off omits thinkingLevel", async () => {
  const { calls } = deferredFetch();
  await enterLifePlanning();

  send("Help me plan my next semester.");
  await flush();

  expect(calls[0].body).not.toHaveProperty("thinkingLevel");
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/LifePlanningChat.test.tsx`
Expected: FAIL — there is no button named "Deep thinking" wired to anything observable yet (it exists but toggling it has no effect on the request), and/or the request body never contains `thinkingLevel`.

- [ ] **Step 3: Make `ChatBox`'s Deep Thinking toggle controlled**

In `src/components/chat/ChatBox.tsx`, remove `useState` from the react import (it is only used for this one piece of state):

```tsx
import { useEffect, useRef, type RefObject } from "react";
```

Remove the line `const [deepThinkingEnabled, setDeepThinkingEnabled] = useState(false);`.

Add `deepThinkingEnabled` and `onToggleDeepThinking` to the prop type (next to `onVoiceToggle: () => void;`) and destructured parameters (next to `onVoiceToggle,`):

```tsx
  onVoiceToggle: () => void;
  deepThinkingEnabled: boolean;
  onToggleDeepThinking: () => void;
```

```tsx
  onVoiceToggle,
  deepThinkingEnabled,
  onToggleDeepThinking,
```

Update the `DeepThinkingButton` usage:

```tsx
          <DeepThinkingButton
            colors={[accent, ...themeColors]}
            enabled={deepThinkingEnabled}
            onToggle={onToggleDeepThinking}
          />
```

- [ ] **Step 4: Thread the state through `AvenHome` and `App`**

In `src/App.tsx`, add state next to `const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");`:

```tsx
  const [deepThinkingEnabled, setDeepThinkingEnabled] = useState(false);
```

Add `deepThinkingEnabled`/`onToggleDeepThinking` to `AvenHome`'s prop type (next to `voiceStatus: VoiceStatus;`) and destructured parameters (next to `voiceStatus,`):

```tsx
  voiceStatus: VoiceStatus;
  deepThinkingEnabled: boolean;
  onToggleDeepThinking: () => void;
```

```tsx
  voiceStatus,
  deepThinkingEnabled,
  onToggleDeepThinking,
```

Pass them to `ChatBox` inside `AvenHome` (next to `voiceStatus={voiceStatus}`):

```tsx
            voiceStatus={voiceStatus}
            deepThinkingEnabled={deepThinkingEnabled}
            onToggleDeepThinking={onToggleDeepThinking}
```

Pass them from `App` into `<AvenHome ... />` (next to `voiceStatus={voiceStatus}`):

```tsx
              voiceStatus={voiceStatus}
              deepThinkingEnabled={deepThinkingEnabled}
              onToggleDeepThinking={() => setDeepThinkingEnabled((current) => !current)}
```

- [ ] **Step 5: Pass the effective thinking level into every life-planning request**

In `src/App.tsx`, change `requestLifePlanningReply`'s signature and its `sendLifePlanningMessage` call:

```tsx
  const requestLifePlanningReply = (
    conversationId: string,
    history: ChatMessage[],
    thinkingLevel?: string,
  ) => {
    const requestId = ++requestCounter.current;
    const controller = new AbortController();
    activeRequestId.current = requestId;
    replyController.current?.abort();
    replyController.current = controller;
    setPendingReply({ conversationId });
    setChatError(null);

    sendLifePlanningMessage(buildApiMessages(history), {
      signal: controller.signal,
      thinkingLevel,
    })
```

Update the two call sites. In `handleSend`:

```tsx
    if (selectedMode === "lifePlanning") {
      requestLifePlanningReply(
        conversationId,
        history,
        deepThinkingEnabled ? "high" : undefined,
      );
      return;
    }
```

In `handleRetry`:

```tsx
  const handleRetry = () => {
    if (!activeConversation || activeRequestId.current !== null) return;
    const lastMessage =
      activeConversation.messages[activeConversation.messages.length - 1];
    if (lastMessage?.role !== "user") return;
    requestLifePlanningReply(
      activeConversation.id,
      activeConversation.messages,
      deepThinkingEnabled ? "high" : undefined,
    );
  };
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm test -- tests/LifePlanningChat.test.tsx`
Expected: PASS (all existing tests plus the two new ones).

- [ ] **Step 7: Run the full suite and commit**

Run: `npm test -- --runInBand`
Expected: PASS — every suite in the repo, including the eight new test files from Tasks 1-9.

```bash
git add src/components/chat/ChatBox.tsx src/App.tsx tests/LifePlanningChat.test.tsx
git commit -m "feat(ui): wire the Deep Thinking toggle to a real per-request AI effort level"
```

---

## After all tasks

Run the full verification pass once more and check the build compiles end to end (catches any TS error the unit tests wouldn't, e.g. in `server/app.ts`'s type-only changes):

```bash
npm run lint
npm run build
npm test -- --runInBand
```

Then see the `superpowers:finishing-a-development-branch` skill for merge/PR options — this plan's branch (`feature/jarman-standout-features`) should go through a PR against `main` like the previous round, not a direct merge.
