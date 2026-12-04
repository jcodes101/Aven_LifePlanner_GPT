/**
 * @jest-environment node
 */
import { parseGoalsJson } from "../../server/app.ts";

const validPayload = {
  goals: [
    {
      title: "Become a registered nurse",
      currentStanding: "Finished one semester of pre-nursing coursework.",
      targetTimeframe: "18 months, graduating by 2028.",
      milestones: [{ title: "Finish prerequisite courses", targetDate: "2027-05-01" }],
    },
  ],
};

describe("parseGoalsJson: currentStanding/targetTimeframe", () => {
  test("carries currentStanding and targetTimeframe through", () => {
    const goals = parseGoalsJson(JSON.stringify(validPayload));
    expect(goals?.[0].currentStanding).toBe(
      "Finished one semester of pre-nursing coursework.",
    );
    expect(goals?.[0].targetTimeframe).toBe("18 months, graduating by 2028.");
  });

  test("trims and caps overly long values", () => {
    const goals = parseGoalsJson(
      JSON.stringify({
        goals: [
          {
            ...validPayload.goals[0],
            currentStanding: `  ${"a".repeat(300)}  `,
            targetTimeframe: `  ${"b".repeat(300)}  `,
          },
        ],
      }),
    );
    expect(goals?.[0].currentStanding).toHaveLength(200);
    expect(goals?.[0].targetTimeframe).toHaveLength(200);
  });

  test("defaults to 'Not specified' when missing or blank, rather than dropping the goal", () => {
    const goals = parseGoalsJson(
      JSON.stringify({
        goals: [
          {
            title: "Become a nurse",
            milestones: [],
          },
        ],
      }),
    );
    expect(goals).toHaveLength(1);
    expect(goals?.[0].currentStanding).toBe("Not specified");
    expect(goals?.[0].targetTimeframe).toBe("Not specified");
  });

  test("defaults when the fields are present but not strings", () => {
    const goals = parseGoalsJson(
      JSON.stringify({
        goals: [
          {
            title: "Become a nurse",
            currentStanding: 42,
            targetTimeframe: "   ",
            milestones: [],
          },
        ],
      }),
    );
    expect(goals?.[0].currentStanding).toBe("Not specified");
    expect(goals?.[0].targetTimeframe).toBe("Not specified");
  });
});
