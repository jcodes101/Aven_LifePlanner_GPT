import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { useState } from "react";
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
    expect(globalThis.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep current plan" }));
    expect(screen.getByText("Old title")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Re-extract" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace plan" }));
    await flush();

    expect(screen.getByText("New title")).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  test("closing the modal cancels a retry and ignores its late result", async () => {
    let retrySignal: AbortSignal | null | undefined;
    let resolveRetry!: (response: ReturnType<typeof jsonResponse>) => void;
    globalThis.fetch = jest.fn()
      .mockResolvedValueOnce(jsonResponse(500, {}))
      .mockImplementationOnce((_url, options: RequestInit) => {
        retrySignal = options.signal;
        return new Promise((resolve) => { resolveRetry = resolve; });
      });
    const onExtracted = jest.fn();
    const { unmount } = renderModal({ onExtracted });
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    unmount();
    expect(retrySignal?.aborted).toBe(true);

    resolveRetry(jsonResponse(200, {
      goals: [{ id: "g1", title: "Late goal", milestones: [] }],
    }));
    await flush();
    expect(onExtracted).not.toHaveBeenCalled();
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

  test("reflects a live milestone toggle from the goal store without closing the modal", async () => {
    const initialGoals: Goal[] = [
      {
        id: "g1",
        title: "Become a nurse",
        conversationId: "conv-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        milestones: [
          { id: "m1", title: "Finish prereqs", targetDate: null, done: false },
          { id: "m2", title: "Apply to programs", targetDate: null, done: false },
        ],
      },
    ];
    globalThis.fetch = jest.fn() as unknown as typeof fetch;

    // Mirrors how App.tsx wires useGoals: toggling a milestone updates the
    // goal store's state, which flows back into PlanModal as a new
    // `savedGoals` prop while the modal stays open.
    function Harness() {
      const [goals, setGoals] = useState(initialGoals);
      return (
        <PlanModal
          open
          conversationId="conv-1"
          apiMessages={apiMessages}
          savedGoals={goals}
          onExtracted={jest.fn()}
          onToggleMilestone={(goalId, milestoneId) => {
            setGoals((current) =>
              current.map((goal) =>
                goal.id !== goalId
                  ? goal
                  : {
                      ...goal,
                      milestones: goal.milestones.map((milestone) =>
                        milestone.id === milestoneId
                          ? { ...milestone, done: !milestone.done }
                          : milestone,
                      ),
                    },
              ),
            );
          }}
          onClose={jest.fn()}
        />
      );
    }

    render(<Harness />);
    await flush();

    expect(screen.getByText("0/2 milestones")).toBeInTheDocument();
    const checkbox = screen.getByRole("checkbox", { name: "Finish prereqs" });
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);
    await flush();

    expect(screen.getByRole("checkbox", { name: "Finish prereqs" })).toBeChecked();
    expect(screen.getByText("1/2 milestones")).toBeInTheDocument();
  });

  test("reflects a live milestone toggle for a different conversation after an earlier extraction elsewhere", async () => {
    // PlanModal is mounted once in App.tsx (no `key`), so any ref state it
    // keeps persists across conversation switches. This reproduces: extract
    // a plan in conversation A, close, open a DIFFERENT conversation B's
    // plan (which already has its own saved goals), and confirm toggling a
    // milestone there updates live, without closing/reopening again.
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, { goals: [{ id: "a1", title: "Conversation A goal", milestones: [] }] }),
    ) as unknown as typeof fetch;

    const conversationBGoals: Goal[] = [
      {
        id: "b1",
        title: "Become a nurse",
        conversationId: "conv-b",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        milestones: [
          { id: "m1", title: "Finish prereqs", targetDate: null, done: false },
          { id: "m2", title: "Apply to programs", targetDate: null, done: false },
        ],
      },
    ];

    function Harness() {
      const [conversationId, setConversationId] = useState("conv-a");
      const [open, setOpen] = useState(true);
      const [goalsByConversation, setGoalsByConversation] = useState<Record<string, Goal[]>>({
        "conv-a": [],
        "conv-b": conversationBGoals,
      });

      return (
        <>
          <button type="button" onClick={() => setOpen(false)}>
            test-close
          </button>
          <button
            type="button"
            onClick={() => {
              setConversationId("conv-b");
              setOpen(true);
            }}
          >
            test-open-conv-b
          </button>
          <PlanModal
            open={open}
            conversationId={conversationId}
            apiMessages={apiMessages}
            savedGoals={goalsByConversation[conversationId] ?? []}
            onExtracted={(extracted) =>
              setGoalsByConversation((current) => ({ ...current, [conversationId]: extracted }))
            }
            onToggleMilestone={(goalId, milestoneId) =>
              setGoalsByConversation((current) => ({
                ...current,
                [conversationId]: (current[conversationId] ?? []).map((goal) =>
                  goal.id !== goalId
                    ? goal
                    : {
                        ...goal,
                        milestones: goal.milestones.map((milestone) =>
                          milestone.id === milestoneId
                            ? { ...milestone, done: !milestone.done }
                            : milestone,
                        ),
                      },
                ),
              }))
            }
            onClose={() => setOpen(false)}
          />
        </>
      );
    }

    render(<Harness />);
    await flush();
    // Extraction ran for conv-a, populating PlanModal's pendingExtractionIds.
    expect(screen.getByText("Conversation A goal")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "test-close" }));
    fireEvent.click(screen.getByRole("button", { name: "test-open-conv-b" }));
    await flush();

    expect(screen.getByText("0/2 milestones")).toBeInTheDocument();
    const checkbox = screen.getByRole("checkbox", { name: "Finish prereqs" });
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);
    await flush();

    expect(screen.getByRole("checkbox", { name: "Finish prereqs" })).toBeChecked();
    expect(screen.getByText("1/2 milestones")).toBeInTheDocument();
  });

  test("threads onUpdateGoal through to GoalTimeline", async () => {
    const savedGoals: Goal[] = [
      {
        id: "g1",
        title: "Become a nurse",
        currentStanding: "Not specified",
        targetTimeframe: "Not specified",
        conversationId: "conv-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        milestones: [],
      },
    ];
    const onUpdateGoal = jest.fn();
    globalThis.fetch = jest.fn() as unknown as typeof fetch;

    renderModal({ savedGoals, onUpdateGoal });
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "Edit goal title" }));
    const input = screen.getByDisplayValue("Become a nurse");
    fireEvent.change(input, { target: { value: "Become an RN" } });
    fireEvent.blur(input);

    expect(onUpdateGoal).toHaveBeenCalledWith("g1", { title: "Become an RN" });
  });

  test("wraps onAddGoal with the current conversationId before calling GoalTimeline's onAddGoal", async () => {
    globalThis.fetch = jest.fn(async () => jsonResponse(200, { goals: [] })) as unknown as typeof fetch;
    const onAddGoal = jest.fn();

    renderModal({ savedGoals: [], conversationId: "conv-1", onAddGoal });
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
    fireEvent.change(screen.getByLabelText("New goal title"), {
      target: { value: "Learn Spanish" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new goal" }));

    expect(onAddGoal).toHaveBeenCalledWith("conv-1", "Learn Spanish");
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

    fireEvent.click(screen.getByRole("button", { name: "Download as image" }));
    await flush();

    expect(clickSpy).toHaveBeenCalled();
    clickSpy.mockRestore();
  });

  test("downloads the plan as a real markdown document when goals exist", async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, { goals: [{ id: "g1", title: "Become a nurse", milestones: [] }] }),
    ) as unknown as typeof fetch;
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createObjectURLSpy = jest
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-url");
    const revokeObjectURLSpy = jest.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    renderModal();
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "Download plan" }));
    await flush();

    expect(createObjectURLSpy).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalled();

    clickSpy.mockRestore();
    createObjectURLSpy.mockRestore();
    revokeObjectURLSpy.mockRestore();
  });
});
