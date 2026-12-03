import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { WhatIfModal } from "../src/components/chat/WhatIfModal";
import type { ChatMessage } from "../src/types";

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function reply(content: string) {
  return jsonResponse(200, { message: { role: "assistant", content }, model: "m", provider: "gemini" });
}

async function flush() {
  await act(async () => {
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
  });
}

function deferredFetch() {
  const resolvers: Array<(value: unknown) => void> = [];
  const mock = jest.fn((_url: string, init: RequestInit) => {
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("AbortError")));
      resolvers.push(resolve);
    });
  });
  globalThis.fetch = mock as unknown as typeof fetch;
  return { mock, resolvers };
}

const originalFetch = globalThis.fetch;
const history: ChatMessage[] = [
  { id: "1", role: "user", text: "Comparing two job offers.", createdAt: "2026-12-03T10:00:00.000Z" },
];

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("WhatIfModal", () => {
  test("sends two parallel requests and renders both answers", async () => {
    const fetchImpl = jest
      .fn()
      .mockImplementationOnce(async () => reply("Path A looks strong for growth."))
      .mockImplementationOnce(async () => reply("Path B is safer short term."));
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Take the startup job" } });
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Stay at my current job" } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await flush();

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Path A looks strong for growth.")).toBeInTheDocument();
    expect(screen.getByText("Path B is safer short term.")).toBeInTheDocument();
  });

  test("shows an error in one column without blocking the other", async () => {
    const fetchImpl = jest
      .fn()
      .mockImplementationOnce(async () => jsonResponse(503, { error: { code: "ai_not_configured" } }))
      .mockImplementationOnce(async () => reply("Path B is safer short term."));
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Take the startup job" } });
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Stay at my current job" } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await flush();

    const columnA = within(screen.getByLabelText("Path A result"));
    expect(columnA.getByRole("alert")).toBeInTheDocument();
    const columnB = within(screen.getByLabelText("Path B result"));
    expect(columnB.getByText("Path B is safer short term.")).toBeInTheDocument();
  });

  test("disables Compare until both options are filled in", () => {
    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Option A" } });
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Option B" } });
    expect(screen.getByRole("button", { name: "Compare" })).toBeEnabled();
  });

  test("disables Compare immediately after clicking it, before the response resolves", async () => {
    const { resolvers } = deferredFetch();
    render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Take the startup job" } });
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Stay at my current job" } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();

    resolvers[0](reply("Path A looks strong."));
    resolvers[1](reply("Path B is safer."));
    await flush();
  });

  test("resets inputs and results when reopened after closing", async () => {
    const fetchImpl = jest
      .fn()
      .mockImplementationOnce(async () => reply("Path A looks strong for growth."))
      .mockImplementationOnce(async () => reply("Path B is safer short term."));
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    const { rerender } = render(<WhatIfModal open history={history} onClose={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Path A"), { target: { value: "Take the startup job" } });
    fireEvent.change(screen.getByLabelText("Path B"), { target: { value: "Stay at my current job" } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await flush();
    expect(screen.getByText("Path A looks strong for growth.")).toBeInTheDocument();

    rerender(<WhatIfModal open={false} history={history} onClose={jest.fn()} />);
    rerender(<WhatIfModal open history={history} onClose={jest.fn()} />);

    expect(screen.getByLabelText("Path A")).toHaveValue("");
    expect(screen.getByLabelText("Path B")).toHaveValue("");
    expect(screen.queryByText("Path A looks strong for growth.")).not.toBeInTheDocument();
    expect(screen.queryByText("Path B is safer short term.")).not.toBeInTheDocument();
  });
});
