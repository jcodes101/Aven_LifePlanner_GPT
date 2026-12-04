# Goal persistence, tool-calling, and performance — design

Owner: Jarman Perry. Branch: `feature/jarman-standout-features`.

## Motivation

Today, "View Plan" in Life Planning mode re-reads the entire chat transcript
and asks Gemini to free-write a JSON blob of goals, every time the button is
clicked. There is no saved goal anywhere — it's a side effect of a button,
not a real object. This is fragile (a lite model occasionally adds a stray
sentence before the JSON and the whole thing fails to parse — the bug fixed
earlier this session with `responseMimeType: "application/json"`) and it caps
how "agentic" the app can be: an agent that can't save state can't really
*act*, it can only describe.

This spec covers three build items (A, B, C) plus a performance pass,
deliberately scoped to **not** require real user accounts or a server
database — goals persist the same way conversations already do
(`localStorage`, keyed per simulated username). Real accounts/hosting are
explicitly out of scope here and tracked as future work (see
`docs/LIFE_PLANNING_AI_AND_RECENT_CHATS.md`-style follow-up, not this doc).

## A — Real, persisted goals

**Data shape** (extends the existing `Goal`/`GoalMilestone` types in
`src/types.ts`, which today only exist transiently inside `PlanModal`):

```ts
type GoalMilestone = {
  id: string;
  title: string;
  targetDate: string | null; // YYYY-MM-DD
  done: boolean;             // new
};

type Goal = {
  id: string;
  title: string;
  milestones: GoalMilestone[];
  conversationId: string;    // new — which chat this came from
  createdAt: string;
  updatedAt: string;
};
```

**Storage**: a new `src/services/goalStore.ts`, following the exact pattern
of `conversationStore.ts` — one `localStorage` key per username
(`aven:goals:<username>`), a version field for future migrations, the same
graceful-degradation behavior conversations already have (storage disabled →
in-memory only + a visible notice, matching `chats.storageNotice`).

**API surface**: a `useGoals(username)` hook (mirrors `useConversations`)
exposing `goals`, `saveGoals(conversationId, goals)`, `toggleMilestone(id)`,
`deleteGoal(id)`. `PlanModal` stops calling `extractGoals` as a "render this
NOW" step and instead: if goals already exist for this conversation, show
them immediately (no AI call, no spinner); otherwise extract once and save
the result. A small "Re-extract" action replaces the current always-reloads
behavior for when the user wants a fresh pass after more chatting.

**Why this order matters**: this is the prerequisite for B — the tool call
in B needs somewhere real to write to, instead of just returning text for
the client to display and forget.

## B — Goal extraction becomes a real tool call, not a text parse

Today: ask Gemini to free-write JSON, `JSON.parse` it, hope for the best
(mitigated, not eliminated, by `responseMimeType: "application/json"`).

New: declare a function the model must call, with Gemini enforcing the call
and the argument shape — the model physically cannot reply with prose
instead of calling it.

**Server (`server/ai/types.ts`)**: add an optional, provider-agnostic field
to `CompletionRequest`:

```ts
type ToolDefinition = {
  name: string;
  description: string;
  parameters: object; // JSON Schema
};

type CompletionRequest = {
  // ...existing fields
  tools?: ToolDefinition[];
  forceTool?: string; // tool name the provider must call
};

type CompletionResult = {
  // ...existing fields
  toolCall?: { name: string; arguments: unknown };
};
```

OpenAI's provider ignores `tools`/`forceTool` for now (same pattern already
used for `thinkingLevel`/`responseFormat`, which it already silently
ignores) — no regression, just no tool-calling there yet.

**`geminiProvider.ts`**: when `tools` is set, add
`tools: [{ functionDeclarations: tools }]` to the request body; when
`forceTool` is set, add
`toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [forceTool] } }`.
Read `candidate.content.parts[].functionCall` out of the response instead of
(or alongside) the text parts, and surface it as `result.toolCall`.

**`server/app.ts` → `handleGoalExtraction`**: declare one tool,
`save_goals(goals: Goal[])`, whose JSON Schema mirrors the `Goal` shape
above (minus server-generated ids). Pass `tools: [save_goals]` and
`forceTool: "save_goals"`. On response, read `result.toolCall.arguments`
directly — no `parseGoalsJson` string-parsing path needed for Gemini;
keep today's `parseGoalsJson` purely as the fallback for providers that
don't support forced tool calls (OpenAI, until/unless extended later).

**Tests**: this is a straightforward TDD extension of the existing
`gemini.test.ts` / `goalExtraction.test.ts` patterns (mock the
`functionCall` response shape the way `candidateReply` already mocks text
parts).

## C — One small, deterministic tool: real timelines, not guessed ones

Scope deliberately small for now, building directly on A:

- A plain-code (no AI) `daysUntil(targetDate)` helper, already trivial since
  milestones have real dates once A exists.
- `GoalTimeline` (already renders milestones) gains a computed "due in N
  days" / "overdue" badge per milestone — pure arithmetic, zero chance of
  the model being wrong about date math, no new AI call needed.
- Optional stretch, only if time allows: a small "Upcoming" section on the
  home screen surfacing milestones due in the next 7 days across *all*
  saved goals (reads `useGoals` directly, no AI involved) — this is the
  first real example of the UI using saved goal data independent of a chat
  message, which is the seed of the "dashboard" idea from the bigger-picture
  conversation, scoped down to something buildable now.

This deliberately avoids inventing a second AI-callable tool before B is
proven out — "give the model more tools" is easy to over-scope, and the
highest-value next tool is still B's `save_goals`.

### C — small QOL additions (all plain code, no new AI calls)

All of these are cheap because A already gives milestones a `done` flag and
a real date, and C already computes `daysUntil`:

- **Check milestones off directly in `GoalTimeline`**, not just internally —
  a click toggles `done` via `useGoals().toggleMilestone(id)` and persists
  immediately. Today a milestone's "done" state has nowhere to live; this is
  the first place it becomes genuinely interactive instead of read-only.
- **Urgency coloring on the existing "due in N days" badge**: overdue (red),
  due within 7 days (amber), further out (neutral), done (muted +
  strikethrough on the title). Reuses the same `daysUntil` value, just maps
  it to a style instead of only text.
- **Per-goal progress**: a small "3/5 milestones" label + thin progress bar
  on each goal card — pure arithmetic over milestones already in memory.
- **Sort by urgency, not creation order**: goals/milestones ordered by
  nearest upcoming deadline first (undated milestones last), so the most
  time-sensitive thing is always what you see first, consistent with the
  "Upcoming" stretch section.
- **Empty state**: "No goals yet — chat with Aven, then view your plan" when
  a conversation has no saved goals, instead of rendering nothing — matches
  the existing empty-state pattern already used for "No saved chats yet."
- **Optional micro-interaction**: when a goal's last unchecked milestone is
  marked done, a brief, subtle completion animation (framer-motion is
  already a dependency, so this is a few lines, not a new system) — small,
  demo-friendly polish, explicitly skippable if time is short.

## Performance pass

Confirmed in the code (not guessed): `src/App.tsx` renders several
full-viewport, heavily blurred (`blur-[30px]`, `blur-[18px]`), **infinitely
looping** `framer-motion` background layers simultaneously (lines ~811–862),
plus a `backdrop-blur-[22px]` modal and a `backdrop-blur-[6px]` intro
overlay. Animating `filter`/`backdrop-filter` is one of the most expensive
things a browser can do every frame — especially stacked, especially at
full-viewport size, especially in dev mode (unminified React/framer-motion,
React 19 dev-only checks). This is almost certainly the dominant cause of
"runs slow," independent of any AI/network concern.

Concrete fixes, cheapest first:

1. **Measure dev vs. production first.** `npm run build && npm run preview`
   and compare — dev mode alone (unminified bundle, React dev checks, Vite's
   HMR client) can look like "this app is slow" when production is fine.
   This takes 2 minutes and tells us how much of the problem is real vs. an
   artifact of `npm run dev`.
2. **Cut the number of simultaneously-animated blurred layers.** Three
   stacked full-screen blurred gradients animating at once (lines 811, 825,
   and the mode-background gradient) is more than the visual effect needs —
   collapsing to one or two, or animating `opacity`/`transform` instead of
   re-triggering blur recalculation, keeps the look with much less repaint
   cost.
3. **Respect `prefers-reduced-motion` more aggressively** — it's already
   read via `useReducedMotion()`, but only gates a few transitions; the
   infinite background loops at lines 808/821/830 don't check it. Honoring
   it everywhere helps affected users and is a free accessibility point to
   mention in the write-up.
4. **Pause decorative animation when the tab isn't visible** (`document.
   visibilityState`) — background blur loops burning CPU in a backgrounded
   tab is pure waste.

Items 1 and 3 are nearly free; 2 needs a quick visual check that the reduced
version still looks right; 4 is a small, self-contained addition. All four
are independent of A/B/C and can land first, as a quick win.

## Testing

- A: new `tests/unit/goalStore.test.ts` (mirrors `conversationStore` tests),
  `useGoals` hook tests, `PlanModal` tests updated for "show saved goals
  immediately, no spinner" vs. "extract once, then save."
- B: extends `tests/server/gemini.test.ts` and `tests/server/
  goalExtraction.test.ts` with the function-call response shape.
- C: pure-function tests for `daysUntil`, `GoalTimeline` badge rendering
  tests.
- Performance: no automated test (these are perceptual/DevTools-profile
  changes); verify with the Performance tab before/after on the home screen.

## Explicitly out of scope here

Real user accounts, a server-side database, deployment hosting decisions,
automatic (non-button) goal-saving during normal chat, and cross-mode agent
handoff (Wellness → Financiality) — all discussed as bigger-picture
direction, all deliberately deferred so this spec stays scoped to something
buildable in one pass.
