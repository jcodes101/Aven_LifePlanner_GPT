import { act, fireEvent, render, screen } from "@testing-library/react";
import { PlanModal } from "../src/components/chat/PlanModal";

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
      .mockResolvedValueOnce(
        jsonResponse(503, { error: { code: "ai_not_configured" } }),
      ) as unknown as typeof fetch;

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

  test("downloads the plan as an image when goals exist", async () => {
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
});
