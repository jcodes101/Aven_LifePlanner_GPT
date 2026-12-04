import type { ToolDefinition } from "../ai/types.ts";

// System prompt for turning a Life Planning conversation into structured
// goals and milestones. Kept separate from lifePlanning.ts because this
// prompt's only job is producing parseable JSON, not coaching.
export const GOAL_EXTRACTION_PROMPT_VERSION = "2026-12-03.1";

export const GOAL_EXTRACTION_SYSTEM_PROMPT = `You read a Life Planning conversation between a coach named Aven and one person, and turn it into a structured plan.

Return ONLY valid JSON, no other text, no markdown code fences, matching exactly this shape:
{"goals":[{"title":"string, under 80 characters","currentStanding":"string, under 200 characters","targetTimeframe":"string, under 200 characters","milestones":[{"title":"string, under 100 characters","targetDate":"YYYY-MM-DD or null if no date was discussed"}]}]}

Rules:
- Base every goal and milestone only on what the person actually said or agreed to in the conversation. Never invent a goal that was not discussed.
- If the conversation has not yet produced a clear goal, return {"goals":[]}.
- Every goal MUST include currentStanding (where the person is right now relative to this goal: experience, progress already made, starting point) and targetTimeframe (how long they're giving themselves: a deadline, a duration, or "no timeframe discussed" if genuinely never mentioned).
- If the conversation stated the current standing or timeframe explicitly, use that wording. If it did not, write your best inference from context and prefix it with "Inferred: " so it's clearly not something the person said outright (e.g. "Inferred: appears to be starting from scratch based on the conversation").
- Order milestones chronologically when dates are known, otherwise in the order they would logically happen.
- Produce at most 5 goals and at most 6 milestones per goal.
- Do not include markdown, prose, or explanation outside the JSON object.`;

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
                    description: "YYYY-MM-DD. Omit entirely if no date was discussed.",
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
