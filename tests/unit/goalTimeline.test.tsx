import { fireEvent, render, screen } from "@testing-library/react";
import { GoalTimeline } from "../../src/components/chat/GoalTimeline";
import type { Goal } from "../../src/types";

const NOW = new Date("2026-12-03T12:00:00.000Z");

function baseGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Become a registered nurse",
    currentStanding: "Finished one semester of prereqs.",
    targetTimeframe: "18 months.",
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

  test("still offers 'Add a goal' in the empty state when onAddGoal is provided", () => {
    const onAddGoal = jest.fn();
    render(<GoalTimeline goals={[]} onAddGoal={onAddGoal} />);

    fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
    fireEvent.change(screen.getByLabelText("New goal title"), {
      target: { value: "Learn Spanish" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new goal" }));

    expect(onAddGoal).toHaveBeenCalledWith("Learn Spanish");
  });

  test("renders each goal with its milestones, due labels, progress, and the starting point/timeframe", () => {
    render(<GoalTimeline goals={[baseGoal()]} now={NOW} />);
    expect(screen.getByText("Become a registered nurse")).toBeInTheDocument();
    expect(screen.getByText("Finish prerequisite courses")).toBeInTheDocument();
    expect(screen.getByText("Apply to nursing programs")).toBeInTheDocument();
    expect(screen.getByText("No date set")).toBeInTheDocument();
    expect(screen.getByText("0/2 milestones")).toBeInTheDocument();
    expect(screen.getByText(/Finished one semester of prereqs\./)).toBeInTheDocument();
    expect(screen.getByText(/18 months\./)).toBeInTheDocument();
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

  test("editing a goal's title commits via onUpdateGoal on blur", () => {
    const onUpdateGoal = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onUpdateGoal={onUpdateGoal} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit goal title" }));
    const input = screen.getByDisplayValue("Become a registered nurse");
    fireEvent.change(input, { target: { value: "Become an RN" } });
    fireEvent.blur(input);

    expect(onUpdateGoal).toHaveBeenCalledWith("g1", { title: "Become an RN" });
  });

  test("does not render edit controls when the edit callbacks are omitted", () => {
    render(<GoalTimeline goals={[baseGoal()]} now={NOW} />);
    expect(screen.queryByRole("button", { name: "Edit goal title" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete goal/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add milestone/i })).not.toBeInTheDocument();
  });

  test("editing a milestone's title commits via onUpdateMilestone on blur", () => {
    const onUpdateMilestone = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onUpdateMilestone={onUpdateMilestone} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit milestone: Finish prerequisite courses" }));
    const input = screen.getByDisplayValue("Finish prerequisite courses");
    fireEvent.change(input, { target: { value: "Finish all prereqs" } });
    fireEvent.blur(input);

    expect(onUpdateMilestone).toHaveBeenCalledWith("g1", "m1", { title: "Finish all prereqs" });
  });

  test("editing the starting point commits via onUpdateGoal on blur", () => {
    const onUpdateGoal = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onUpdateGoal={onUpdateGoal} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit starting point" }));
    const input = screen.getByDisplayValue("Finished one semester of prereqs.");
    fireEvent.change(input, { target: { value: "Already a CNA." } });
    fireEvent.blur(input);

    expect(onUpdateGoal).toHaveBeenCalledWith("g1", { currentStanding: "Already a CNA." });
  });

  test("deleting a milestone calls onDeleteMilestone", () => {
    const onDeleteMilestone = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onDeleteMilestone={onDeleteMilestone} now={NOW} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Delete milestone: Finish prerequisite courses" }),
    );
    expect(onDeleteMilestone).toHaveBeenCalledWith("g1", "m1");
  });

  test("adding a milestone calls onAddMilestone with the typed title", () => {
    const onAddMilestone = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onAddMilestone={onAddMilestone} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Add milestone" }));
    fireEvent.change(screen.getByLabelText("New milestone title"), {
      target: { value: "Pass the NCLEX" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new milestone" }));

    expect(onAddMilestone).toHaveBeenCalledWith("g1", "Pass the NCLEX");
  });

  test("deleting a goal calls onDeleteGoal", () => {
    const onDeleteGoal = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onDeleteGoal={onDeleteGoal} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Delete goal: Become a registered nurse" }));
    expect(onDeleteGoal).toHaveBeenCalledWith("g1");
  });

  test("adding a goal calls onAddGoal with the typed title", () => {
    const onAddGoal = jest.fn();
    render(<GoalTimeline goals={[baseGoal()]} onAddGoal={onAddGoal} now={NOW} />);

    fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
    fireEvent.change(screen.getByLabelText("New goal title"), {
      target: { value: "Learn Spanish" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new goal" }));

    expect(onAddGoal).toHaveBeenCalledWith("Learn Spanish");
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
