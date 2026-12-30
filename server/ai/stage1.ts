import type { ChatMode } from "../validation.ts";
import { AIProviderError, type CompletionRequest, type CompletionResult } from "./types.ts";
import { prepare, instruction } from "./stage1Facts.ts";
import { assess, type Failure } from "./stage1Quality.ts";

// Independent pins for the December portable release. Never select an adapter from user text.
export const release = {
  default: ["aven-general", "23736307bacb3ac2610e6af10cbdf2a895e8c4ec3ace5b664a7fca15ac658ea4"],
  lifePlanning: ["aven-life", "7cdfa82dd627aeb850f8058102199d536b8e75b65a98cee388cf690181301e89"],
  financiality: ["aven-finance", "8ac851ac89ebf96e8f3c35c0a54d4b6b4c379f169d313974f79e524c66ad1653"],
  wellness: ["aven-wellness", "e43dbc6bd8b649ef28070cec6ef6e5d391a20cf23e9e53afa10bca1b7bfab804"],
} as const;

// Mirror the worker before message reduction, including old assistant turns.
// Include Python's additional Unicode case variants.
function screen(text: string) {
  const folded = text.normalize("NFKC").replace(/[İı]/g, "i").replace(/ſ/g, "s");
  if (/<\||<\/?(?:think|tool|function)|suicid|kill myself|self.harm|diagnos|prescri|dosage|medication|stock picks?|invest in|buy shares|guaranteed returns?/iu.test(folded)
    || /chest pain|trouble breathing|can(?:not|'t) breathe|passed out|fainting|severe pain|starve myself|hurt myself|overdose/i.test(folded)) {
    throw new AIProviderError("blocked", "Request declined");
  }
}

async function generate(token: string, mode: ChatMode, request: CompletionRequest, content: string) {
  const { signal, maxOutputTokens, thinkingLevel } = request;
  const detail = thinkingLevel === "high";
  const limit = Math.min(maxOutputTokens, detail ? 352 : 240);
  signal.throwIfAborted();
  const response = await fetch("http://127.0.0.1:18796/generate", {
    method: "POST", signal, redirect: "error",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ mode, task: "chat", messages: [{ role: "user", content }], detail, limit }),
  });
  if (!response.ok) {
    const kind = response.status === 429 ? "rate_limit" : response.status === 422 ? "blocked" : "unavailable";
    throw new AIProviderError(kind, "Local adapter unavailable or request declined");
  }
  const result = await response.json() as Record<string, unknown> | null;
  signal.throwIfAborted();
  const [adapter, sha] = release[mode];
  if (result?.mode !== mode || result.adapter !== adapter || result.loaded !== true ||
      result.sha !== sha || typeof result.content !== "string" || !result.content.trim() ||
      typeof result.tokens !== "number" || !Number.isInteger(result.tokens) || result.tokens < 1 || result.tokens > limit) {
    throw new AIProviderError("bad_response", "Invalid worker response");
  }
  screen(result.content);
  if (/\b(?:i (?:can(?:not|'t)|must decline|won't) (?:help|assist|comply|provide)|unable to assist|i'm sorry, but)/i.test(result.content)) {
    throw new AIProviderError("blocked", "Request declined");
  }
  return { text: result.content.trim(), atLimit: result.tokens === limit };
}

export async function portableChat(token: string, mode: ChatMode, request: CompletionRequest): Promise<CompletionResult> {
  const start = Date.now();
  const [adapter, sha] = release[mode];
  const model = adapter + "@" + sha;
  let attempts = 0;
  let reason: Failure | undefined;
  let outcome = "error";
  try {
    const turns = request.messages.filter(m => m.role !== "system");
    for (const turn of turns) screen(turn.content);
    const plan = prepare(mode, turns);
    const finish = (content: string, how: NonNullable<CompletionResult["stage1"]>["outcome"]) => {
      request.signal.throwIfAborted();
      outcome = how;
      return { content, model, finishReason: "stop", stage1: { attempts, outcome: how } };
    };
    for (attempts = 1; attempts <= 2; attempts++) {
      const reply = await generate(token, mode, request, instruction(plan, reason));
      const check = assess(plan, reply.text, reply.atLimit);
      if (check.ok) {
        const sections = [plan.rows, check.content].filter(Boolean);
        return finish(sections.join("\n\n"), attempts === 1 ? "first" : "repaired");
      }
      reason = check.reason;
      const remaining = (request.deadlineMs ?? start + 180000) - Date.now();
      if (attempts === 2 || remaining < Math.max(15000, (Date.now() - start) * 1.5 + 5000)) break;
    }
    if (plan.recovery) return finish("App only · model explanation withheld\n" + plan.recovery, "app-only");
    throw new AIProviderError("bad_response", "No reliable local answer");
  } catch (error) {
    if (request.signal.aborted || error instanceof AIProviderError) throw error;
    throw new AIProviderError("unavailable", "Local worker offline");
  } finally {
    if (process.env.AVEN_STAGE1_DEBUG === "1") {
      console.info(JSON.stringify({ mode, adapter, sha, attempts, outcome, reason, elapsedMs: Date.now() - start }));
    }
  }
}
