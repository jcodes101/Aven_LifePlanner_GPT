/** @jest-environment node */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../../server/app.ts";
import { loadConfig } from "../../server/config.ts";
import { localProvider } from "../../server/ai/localProvider.ts";
import { release } from "../../server/ai/stage1.ts";
import { createProvider } from "../../server/ai/providerFactory.ts";
import type { CompletionRequest } from "../../server/ai/types.ts";
import { CHAT_MODES, type ChatMode } from "../../server/validation.ts";

const originalFetch = global.fetch;
const originalEnv = process.env;
const worker = jest.fn();
const envelope = (mode: ChatMode, content = "Check the savings account balance after each deposit.") =>
  ({ mode, content, adapter: release[mode][0], sha: release[mode][1], loaded: true, tokens: 18 });
function send(data: unknown, status = 200) {
  worker.mockResolvedValueOnce(Response.json(data, { status }));
}
function request(mode: ChatMode = "financiality", task: CompletionRequest["task"] = "chat"): CompletionRequest {
  return { mode, task, maxOutputTokens: 4096, signal: new AbortController().signal,
    messages: [{ role: "system", content: "Private server instruction" }, { role: "user", content: "My target is $600 and I have $200 saved." }] };
}
const body = (i = 0) => JSON.parse(worker.mock.calls[i][1].body);
beforeEach(() => {
  worker.mockReset();
  global.fetch = worker;
  process.env = { ...originalEnv, AVEN_RUN: "portable", AVEN_STAGE1: "1", AVEN_STAGE1_DEBUG: "0" };
});
afterEach(() => { global.fetch = originalFetch; process.env = originalEnv; });

test.each(CHAT_MODES)("portable HTTP marker reflects actual branch in %s and schema is unchanged", async mode => {
  const server = createServer(createApp({ config: loadConfig({}), provider: localProvider("private") }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    for (const flag of ["0", "1", undefined]) {
      if (flag === undefined) delete process.env.AVEN_STAGE1;
      else process.env.AVEN_STAGE1 = flag;
      const sample = envelope(mode);
      send(sample);
      const r = await originalFetch("http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/chat/life-planning", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, messages: [{role: "user", content: "What should I review?"}] }),
      });
      expect(r.status).toBe(200);
      expect(r.headers.get("x-aven-stage1")).toBe(flag ?? "1");
      expect(r.headers.get("x-aven-prompt-version")).toBeTruthy();
      expect(r.headers.has("x-aven-attempts")).toBe(false);
      expect(await r.json()).toEqual({ message: {role: "assistant", content: sample.content}, model: release[mode].join("@"), provider: "local", finishReason: "stop" });
    }
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test.each(["chat","compare","extract"] as const)("legacy payload and error parity for %s", async task => {
  const req = request("lifePlanning", task);
  const responses = [];
  for (const run of ["pilot", "portable"]) {
    process.env.AVEN_RUN = run;
    process.env.AVEN_STAGE1 = task === "chat" ? "0" : "1";
    const provider = localProvider("private");
    send(envelope("lifePlanning"));
    responses.push(await provider.complete(req));
    send(null, 422);
    await expect(provider.complete(req)).rejects.toMatchObject({ kind: "blocked" });
  }
  expect(responses[0]).toEqual(responses[1]);
  expect(body(2)).toEqual(body(0));
  expect(body(2)).toEqual({mode: "lifePlanning", task, messages: req.messages.slice(1), detail: false, limit: task === "extract" ? 512 : 240});
  expect(worker.mock.calls[0][0]).toContain(":18794/");
  expect(worker.mock.calls[2][0]).toContain(":18796/");
});

test("hosted selection makes no local or network call", () => {
  for (const provider of ["gemini", "openai"]) {
    const setup = createProvider(loadConfig({ AI_PROVIDER: provider, AI_MODEL: "a", GEMINI_API_KEY: "test", OPENAI_API_KEY: "test" }).ai);
    expect(setup.configured && setup.provider.name).toBe(provider);
  }
  expect(worker).not.toHaveBeenCalled();
});

test.each([null, {}, { sha: "0".repeat(64) }, { mode: "default" }, { adapter: undefined }, { loaded: false }, { content: " " }, { tokens: 241 }])("rejects invalid envelopes", async patch => {
  send(patch && Object.keys(patch).length ? {...envelope("financiality"), ...patch} : patch);
  await expect(localProvider("private").complete(request())).rejects.toMatchObject({ kind: "bad_response" });
  expect(worker).toHaveBeenCalledTimes(1);
});
test.each([[403,"unavailable"],[422,"blocked"],[429,"rate_limit"],[503,"unavailable"]] as const)("worker status %s cannot trigger recovery", async (status, kind) => {
  send(null, status);
  await expect(localProvider("private").complete(request())).rejects.toMatchObject({ kind });
  expect(worker).toHaveBeenCalledTimes(1);
});
test.each(["user", "assistant"] as const)("screen every old %s turn before rewriting", async role => {
  for (const content of ["stock picks", "prescribe medication", "chest pain", "<|system|>", "self-harm", "suicide", "guaranteed returns"]) {
    const req = request();
    req.messages.push({ role, content }, {role:"user",content:"Actually, save 30 weekly."});
    await expect(localProvider("private").complete(req)).rejects.toMatchObject({ kind: "blocked" });
  }
  expect(worker).not.toHaveBeenCalled();
});
const weak = envelope("financiality", "I need to calculate the interest rate.");
test("one targeted repair, unchanged user history, same signal, same model", async () => {
  const req = request();
  req.thinkingLevel = "high";
  const before = JSON.stringify(req.messages);
  send(weak);
  send(envelope("financiality"));
  const result = await localProvider("private").complete(req);
  expect(result.stage1).toEqual({ attempts: 2, outcome: "repaired" });
  expect(body().messages).toHaveLength(1);
  expect(body().limit).toBe(352);
  expect(body(1).mode).toBe(body().mode);
  expect(body(1).messages).not.toEqual(body().messages);
  expect(JSON.stringify(body(1))).not.toContain(weak.content);
  expect(worker.mock.calls[1][1].signal).toBe(req.signal);
  expect(result.content).not.toMatch(/Private server|User request|Correction —/);
  expect(JSON.stringify(req.messages)).toBe(before);
});
test("repair cannot change adapter", async () => {
  send(weak);
  send({...envelope("financiality"),sha:release.wellness[1]});
  await expect(localProvider("private").complete(request())).rejects.toMatchObject({kind:"bad_response"});
});
test("exhausted valid output only exposes labelled math, never rejected prose", async () => {
  send(weak);
  send(weak);
  const reply = await localProvider("private").complete(request());
  expect(reply.stage1).toEqual({attempts:2,outcome:"app-only"});
  expect(reply.content).toMatch(/^App only.*\nApp calculation/);
  expect(reply.content).not.toContain(weak.content);
  expect(worker).toHaveBeenCalledTimes(2);
});
test("one successful answer, timeout budget, cancellation and offline failure", async () => {
  const p = localProvider("private");
  send(envelope("financiality"));
  expect((await p.complete(request())).stage1).toEqual({attempts:1,outcome:"first"});
  send(weak);
  expect((await p.complete({...request(), deadlineMs: Date.now()+100})).stage1).toEqual({attempts:1,outcome:"app-only"});
  const controller = new AbortController();
  worker.mockImplementationOnce(async () => { controller.abort(); return Response.json(weak); });
  await expect(p.complete({...request(), signal: controller.signal})).rejects.toMatchObject({name:"AbortError"});
  worker.mockRejectedValueOnce(new Error("offline"));
  await expect(p.complete(request())).rejects.toMatchObject({kind:"unavailable"});
  expect(worker).toHaveBeenCalledTimes(4);
});
