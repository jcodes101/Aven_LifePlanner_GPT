import { render, screen } from "@testing-library/react";
import { GoalTimeline } from "../../src/components/chat/GoalTimeline";
import type { Goal } from "../../src/types";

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
