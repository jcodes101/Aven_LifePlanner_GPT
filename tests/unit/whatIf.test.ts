import { WHAT_IF_MAX_OPTION_CHARS, buildWhatIfRequests } from "../../src/utils/whatIf";
import type { ChatMessage } from "../../src/types";

function message(role: ChatMessage["role"], text: string): ChatMessage {
  return { id: `${role}-${text}`, role, text, createdAt: "2026-12-03T10:00:00.000Z" };
}

describe("buildWhatIfRequests", () => {
  const history = [
    message("user", "I'm deciding between two job offers."),
    message("aven", "Tell me about both."),
  ];

  test("shares the same conversation context in both branches", () => {
    const { a, b } = buildWhatIfRequests(history, "Take the startup job", "Stay at my current job");

    expect(a.slice(0, -1)).toEqual(b.slice(0, -1));
    expect(a.slice(0, -1)).toEqual([
      { role: "user", content: "I'm deciding between two job offers." },
      { role: "assistant", content: "Tell me about both." },
    ]);
  });

  test("frames each branch around its own option and names it A or B", () => {
    const { a, b } = buildWhatIfRequests(history, "Take the startup job", "Stay at my current job");

    expect(a[a.length - 1].role).toBe("user");
    expect(a[a.length - 1].content).toContain("path A");
    expect(a[a.length - 1].content).toContain("Take the startup job");
    expect(b[b.length - 1].content).toContain("path B");
    expect(b[b.length - 1].content).toContain("Stay at my current job");
  });

  test("trims and truncates very long option text", () => {
    const longOption = `  ${"x".repeat(400)}  `;
    const { a } = buildWhatIfRequests(history, longOption, "short");
    const sentOption = a[a.length - 1].content;
    const quoted = sentOption.match(/path A: "([\s\S]*)"\. Walk through/);
    expect(quoted).not.toBeNull();
    const embeddedOption = quoted![1];
    expect(embeddedOption.length).toBe(WHAT_IF_MAX_OPTION_CHARS);
    expect(embeddedOption).not.toMatch(/^\s|\s$/);
  });
});
