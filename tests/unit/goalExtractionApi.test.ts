import {
  GoalExtractionApiError,
  extractGoals,
  resolveGoalExtractionEndpoint,
} from "../../src/services/goalExtractionApi";

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const ENDPOINT = "https://api.aven.test/api/life-planning/goals";
const turns = [{ role: "user" as const, content: "I want to become a nurse." }];

describe("resolveGoalExtractionEndpoint", () => {
  test("uses the configured API URL, the dev proxy, or nothing", () => {
    expect(
      resolveGoalExtractionEndpoint({ apiBaseUrl: "https://api.x", isDevelopment: false }),
    ).toBe("https://api.x/api/life-planning/goals");
    expect(resolveGoalExtractionEndpoint({ apiBaseUrl: "", isDevelopment: true })).toBe(
      "/api/life-planning/goals",
    );
    expect(resolveGoalExtractionEndpoint({ apiBaseUrl: "", isDevelopment: false })).toBeNull();
  });
});

describe("extractGoals", () => {
  test("posts the conversation and returns typed goals", async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(200, {
        goals: [{ id: "g1", title: "Become a nurse", milestones: [] }],
      }),
    );
    const goals = await extractGoals(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(goals).toEqual([{ id: "g1", title: "Become a nurse", milestones: [] }]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(JSON.parse(init.body as string)).toEqual({ messages: turns });
  });

  test("rejects an empty conversation without fetching", async () => {
    const fetchImpl = jest.fn();
    await expect(
      extractGoals([], { endpoint: ENDPOINT, fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ kind: "invalid_request" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("reports a missing endpoint as not configured without fetching", async () => {
    const fetchImpl = jest.fn();
    await expect(
      extractGoals(turns, { endpoint: null, fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ kind: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test.each([
    [503, { error: { code: "ai_not_configured" } }, "not_configured"],
    [429, { error: { code: "ai_busy" } }, "rate_limited"],
    [504, { error: { code: "ai_timeout" } }, "timeout"],
    [400, { error: { code: "invalid_request" } }, "invalid_request"],
    [502, { error: { code: "ai_provider_error" } }, "server"],
  ])("maps HTTP %i responses to typed errors", async (status, body, kind) => {
    const fetchImpl = jest.fn(async () => jsonResponse(status, body));
    const error = await extractGoals(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }).catch((caught: GoalExtractionApiError) => caught);

    expect(error).toBeInstanceOf(GoalExtractionApiError);
    expect(error).toMatchObject({ kind });
  });

  test("rejects a response whose goals field isn't an array", async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(200, { goals: "nope" }));
    const error = await extractGoals(turns, {
      endpoint: ENDPOINT,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }).catch((caught: GoalExtractionApiError) => caught);

    expect(error).toBeInstanceOf(GoalExtractionApiError);
    expect(error).toMatchObject({ kind: "invalid_response" });
  });
});
