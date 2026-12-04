import type { ToolDefinition } from "../ai/types.ts";

// System prompt for turning a Life Planning conversation into structured
// goals and milestones. Kept separate from lifePlanning.ts because this
// prompt's only job is producing parseable JSON, not coaching.
export const GOAL_EXTRACTION_PROMPT_VERSION = "2026-12-03.1";

export const GOAL_EXTRACTION_SYSTEM_PROMPT = `You read a Life Planning conversation between a coach named Aven and one person, and turn it into a structured plan.

Return ONLY valid JSON, no other text, no markdown code fences, matching exactly this shape:
{"goals":[{"title":"string, under 80 characters","currentStanding":"string, under 200 characters","targetTimeframe":"string, under 200 characters","milestones":[{"title":"string, under 100 characters","targetDate":"YYYY-MM-DD, your best estimate, or null only if there's truly no timeframe to anchor on"}]}]}

Rules:
- Base every goal and milestone only on what the person actually said or agreed to in the conversation. Never invent a goal that was not discussed.
- If the conversation has not yet produced a clear goal, return {"goals":[]}.
- Every goal MUST include currentStanding (where the person is right now relative to this goal: experience, progress already made, starting point) and targetTimeframe (how long they're giving themselves: a deadline, a duration, or "no timeframe discussed" if genuinely never mentioned).
- If the conversation stated the current standing or timeframe explicitly, use that wording. If it did not, write your best inference from context and prefix it with "Inferred: " so it's clearly not something the person said outright (e.g. "Inferred: appears to be starting from scratch based on the conversation").
- Estimate a targetDate for every milestone whenever there is ANY timeframe to anchor on, not only when an exact calendar date was spoken aloud. If the person gave a relative timeframe (e.g. "a year", "by next summer", "in 3 months") but no explicit date, use today's date plus that timeframe and distribute milestones sensibly across it in chronological order (earlier steps sooner, later steps closer to the deadline). Only leave targetDate null when the conversation gives no timeframe at all to estimate from.
- Order milestones chronologically when dates are known, otherwise in the order they would logically happen.
- Produce at most 5 goals and at most 6 milestones per goal.
- Do not include markdown, prose, or explanation outside the JSON object.`;

// Models don't know today's date, which breaks milestone dates ("in 3
// months" needs a real anchor). Without this, a model will guess a date
// from its training cutoff, which can land far in the past relative to the
// real today and show every milestone as already overdue.
export function buildGoalExtractionSystemPrompt(now: Date): string {
  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(now);
  return `${GOAL_EXTRACTION_SYSTEM_PROMPT}

Today's date is ${today} (UTC). Use it to compute every targetDate relative to the real calendar, not an estimate from memory.`;
}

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
            currentStanding: {
              type: "STRING",
              description:
                "Where the person is right now relative to this goal (experience, progress already made). Under 200 characters. Prefix with 'Inferred: ' if not stated explicitly.",
            },
            targetTimeframe: {
              type: "STRING",
              description:
                "How long the person is giving themselves (a deadline or duration). Under 200 characters. Prefix with 'Inferred: ' if not stated explicitly.",
            },
            milestones: {
              type: "ARRAY",
              description: "At most 6 milestones, in chronological order where known.",
              items: {
                type: "OBJECT",
                properties: {
                  title: { type: "STRING", description: "Under 100 characters." },
                  targetDate: {
                    type: "STRING",
                    description:
                      "YYYY-MM-DD. Estimate from today's date plus the goal's timeframe when no exact date was discussed, distributing milestones chronologically across it. Omit entirely only when there's no timeframe at all to estimate from.",
                  },
                },
                required: ["title"],
              },
            },
          },
          required: ["title", "currentStanding", "targetTimeframe", "milestones"],
        },
      },
    },
    required: ["goals"],
  },
};
