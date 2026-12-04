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

  test("does not show the completion message for a goal that is already complete on first render", () => {
    const alreadyDone = baseGoal({
      milestones: [
        { id: "m1", title: "Step one", targetDate: null, done: true },
        { id: "m2", title: "Step two", targetDate: null, done: true },
      ],
    });

    render(<GoalTimeline goals={[alreadyDone]} now={NOW} />);

    expect(screen.queryByText(/goal complete/i)).not.toBeInTheDocument();
  });
});
