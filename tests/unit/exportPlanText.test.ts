import { downloadPlanAsMarkdown, formatPlanAsMarkdown } from "../../src/utils/exportPlanText";
import type { Goal } from "../../src/types";

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Become a registered nurse",
    currentStanding: "Finished one semester of prereqs.",
    targetTimeframe: "18 months.",
    conversationId: "c1",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    milestones: [
      { id: "m1", title: "Finish prerequisite courses", targetDate: "2027-05-01", done: true },
      { id: "m2", title: "Apply to nursing programs", targetDate: null, done: false },
    ],
    ...overrides,
  };
}

describe("formatPlanAsMarkdown", () => {
  test("includes the goal title, starting point, timeframe, and progress", () => {
    const markdown = formatPlanAsMarkdown([makeGoal()]);
    expect(markdown).toContain("## Become a registered nurse");
    expect(markdown).toContain("**Starting point:** Finished one semester of prereqs.");
    expect(markdown).toContain("**Timeframe:** 18 months.");
    expect(markdown).toContain("Progress: 1/2 milestones");
  });

  test("renders milestones as a markdown checklist with due dates", () => {
    const markdown = formatPlanAsMarkdown([makeGoal()]);
    expect(markdown).toContain("- [x] Finish prerequisite courses — Due 2027-05-01");
    expect(markdown).toContain("- [ ] Apply to nursing programs — No date set");
  });

  test("notes when a goal has no milestones yet", () => {
    const markdown = formatPlanAsMarkdown([makeGoal({ milestones: [] })]);
    expect(markdown).toContain("No milestones yet.");
  });

  test("joins multiple goals, each as its own section", () => {
    const markdown = formatPlanAsMarkdown([
      makeGoal({ id: "g1", title: "Become a nurse" }),
      makeGoal({ id: "g2", title: "Learn Spanish", milestones: [] }),
    ]);
    expect(markdown).toContain("## Become a nurse");
    expect(markdown).toContain("## Learn Spanish");
  });

  test("says there are no goals yet when the list is empty", () => {
    expect(formatPlanAsMarkdown([])).toContain("No goals yet");
  });

  test("starts with a top-level heading", () => {
    expect(formatPlanAsMarkdown([makeGoal()]).startsWith("# Your Plan")).toBe(true);
  });
});

describe("downloadPlanAsMarkdown", () => {
  test("triggers a download of the formatted markdown with the given filename", () => {
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const createObjectURLSpy = jest
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-url");
    const revokeObjectURLSpy = jest.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    downloadPlanAsMarkdown([makeGoal()], "aven-plan.md");

    expect(createObjectURLSpy).toHaveBeenCalledWith(expect.any(Blob));
    const [blob] = createObjectURLSpy.mock.calls[0] as [Blob];
    expect(blob.type).toBe("text/markdown");
    expect(clickSpy).toHaveBeenCalled();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:mock-url");

    clickSpy.mockRestore();
    createObjectURLSpy.mockRestore();
    revokeObjectURLSpy.mockRestore();
  });
});
