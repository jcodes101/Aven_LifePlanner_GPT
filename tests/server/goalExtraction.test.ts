/**
 * @jest-environment node
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../../server/app.ts";
import type { AIProvider, CompletionRequest } from "../../server/ai/types.ts";
import { loadConfig, type ServerConfig } from "../../server/config.ts";

const ORIGIN = "http://localhost:5173";

let server: Server;
let baseUrl: string;
let provider: AIProvider & { complete: jest.Mock };

function testConfig(): ServerConfig {
  const base = loadConfig({ OPENAI_API_KEY: "sk-test", AI_MODEL: "test-model" });
  return { ...base, ai: { ...base.ai, timeoutMs: 200 } };
}

async function start(withProvider = true) {
  server = createServer(
    createApp({
      config: testConfig(),
      provider: withProvider ? provider : null,
      logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function post(body: unknown) {
  return fetch(`${baseUrl}/api/life-planning/goals`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify(body),
  });
}

const validBody = {
  messages: [{ role: "user", content: "I want to become a nurse by 2028." }],
};

beforeEach(() => {
  provider = {
    name: "test",
    complete: jest.fn(async (_req: CompletionRequest) => ({
      content: JSON.stringify({
        goals: [
          {
            title: "Become a registered nurse",
            milestones: [
              { title: "Finish prerequisite courses", targetDate: "2027-05-01" },
              { title: "Apply to nursing programs", targetDate: null },
            ],
          },
        ],
      }),
      model: "test-model",
      finishReason: "STOP",
    })),
  };
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("POST /api/life-planning/goals", () => {
  test("returns structured goals with generated ids", async () => {
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.goals).toHaveLength(1);
    expect(typeof body.goals[0].id).toBe("string");
    expect(body.goals[0].title).toBe("Become a registered nurse");
    expect(body.goals[0].milestones).toHaveLength(2);
    expect(body.goals[0].milestones[0].targetDate).toBe("2027-05-01");
    expect(typeof body.goals[0].milestones[0].id).toBe("string");
  });

  test("strips a markdown code fence around the JSON", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "```json\n" + JSON.stringify({ goals: [] }) + "\n```",
      model: "test-model",
      finishReason: "STOP",
    });
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ goals: [] });
  });

  test("returns ai_provider_error when the model's reply isn't valid JSON", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "Sure! Here is a summary instead of JSON.",
      model: "test-model",
      finishReason: "STOP",
    });
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("ai_provider_error");
  });

  test("returns ai_not_configured when there is no provider", async () => {
    await start(false);
    const response = await post(validBody);

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("ai_not_configured");
  });

  test("rejects an invalid conversation body the same way as life-planning", async () => {
    await start();
    const response = await post({ messages: [] });
    expect(response.status).toBe(400);
  });

  test("accepts a conversation ending in an assistant message", async () => {
    await start();
    const response = await post({
      messages: [
        { role: "user", content: "I want to become a nurse by 2028." },
        { role: "assistant", content: "What's your current experience?" },
      ],
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.goals)).toBe(true);
  });

  // Gemini rejects forced function-calling (toolConfig mode "ANY") requests
  // whose conversation ends on a model turn ("Requests ending with a model
  // turn are not supported."), yet this is the normal case here: the user
  // clicks "View Plan" right after Aven's last reply. A synthetic trailing
  // user turn must be appended before the provider call in that case.
  test("appends a synthetic trailing user turn when the conversation ends on the assistant, for the provider call only", async () => {
    await start();
    const response = await post({
      messages: [
        { role: "user", content: "I want to become a nurse by 2028." },
        { role: "assistant", content: "What's your current experience?" },
      ],
    });

    expect(response.status).toBe(200);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    const sentMessages = request.messages;
    expect(sentMessages[sentMessages.length - 1].role).toBe("user");
  });

  test("does not append a synthetic turn when the conversation already ends on the user", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    const sentMessages = request.messages;
    expect(sentMessages[sentMessages.length - 1]).toEqual(
      validBody.messages[validBody.messages.length - 1],
    );
  });

  test("sends the goal-extraction system prompt, not the life-planning one", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.messages[0].role).toBe("system");
    expect(request.messages[0].content).toContain("Return ONLY valid JSON");
  });

  // Without today's date, the model has no way to compute real milestone
  // dates and will guess wildly wrong ones (this was a real reported bug:
  // milestones showing as hundreds of days overdue on a brand-new plan).
  test("tells the model today's date, so it can compute real milestone dates", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.messages[0].content).toContain("Today's date is");
  });

  // "3 inches, 1 year" is a relative timeframe with no explicit calendar
  // date; the model should still estimate real dates from it (using
  // today's date, now provided) rather than leaving every milestone
  // dateless just because no exact date was spoken aloud.
  test("tells the model to estimate milestone dates from a relative timeframe, not just explicit dates", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.messages[0].content).toContain("Estimate a targetDate");
  });

  test("declares and forces the save_goals tool instead of relying on responseFormat", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    expect(request.forceTool).toBe("save_goals");
    expect(request.tools).toEqual([
      expect.objectContaining({ name: "save_goals" }),
    ]);
    expect(request.responseFormat).toBeUndefined();
  });

  test("requires currentStanding and targetTimeframe in the save_goals tool schema", async () => {
    await start();
    await post(validBody);
    const request = provider.complete.mock.calls[0][0] as CompletionRequest;
    const tool = request.tools?.[0] as { parameters: { properties: { goals: { items: { required: string[] } } } } };
    expect(tool.parameters.properties.goals.items.required).toEqual(
      expect.arrayContaining(["currentStanding", "targetTimeframe"]),
    );
  });

  test("defaults currentStanding/targetTimeframe to 'Not specified' when the model omits them", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "",
      model: "test-model",
      finishReason: "STOP",
      toolCall: {
        name: "save_goals",
        arguments: {
          goals: [{ title: "Become a nurse", milestones: [] }],
        },
      },
    });
    await start();
    const response = await post(validBody);
    const body = await response.json();
    expect(body.goals[0].currentStanding).toBe("Not specified");
    expect(body.goals[0].targetTimeframe).toBe("Not specified");
  });

  test("reads goals from a forced tool call instead of parsing free text", async () => {
    provider.complete.mockResolvedValueOnce({
      content: "",
      model: "test-model",
      finishReason: "STOP",
      toolCall: {
        name: "save_goals",
        arguments: {
          goals: [
            {
              title: "Become a registered nurse",
              milestones: [{ title: "Finish prerequisite courses", targetDate: "2027-05-01" }],
            },
          ],
        },
      },
    });
    await start();
    const response = await post(validBody);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.goals[0].title).toBe("Become a registered nurse");
    expect(body.goals[0].milestones[0].targetDate).toBe("2027-05-01");
  });

  test("falls back to parsing result.content when there is no tool call (e.g. OpenAI)", async () => {
    // The default beforeEach mock already returns only `content`, no
    // `toolCall` — this is the existing "returns structured goals..." test's
    // exact setup, re-asserted here to make the fallback path explicit.
    await start();
    const response = await post(validBody);
    expect(response.status).toBe(200);
    expect((await response.json()).goals).toHaveLength(1);
  });
});
