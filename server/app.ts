import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AIProviderError, type AIProvider } from "./ai/types.ts";
import type { ServerConfig } from "./config.ts";
import {
  LIFE_PLANNING_PROMPT_VERSION,
  buildLifePlanningSystemPrompt,
} from "./prompts/lifePlanning.ts";
import { GENERAL_PROMPT_VERSION, buildGeneralSystemPrompt } from "./prompts/general.ts";
import {
  FINANCIALITY_PROMPT_VERSION,
  buildFinancialitySystemPrompt,
} from "./prompts/financiality.ts";
import { WELLNESS_PROMPT_VERSION, buildWellnessSystemPrompt } from "./prompts/wellness.ts";
import {
  GOAL_EXTRACTION_PROMPT_VERSION,
  buildGoalExtractionSystemPrompt,
  SAVE_GOALS_TOOL,
} from "./prompts/goalExtraction.ts";
import { createRateLimiter } from "./rateLimit.ts";
import { validateLifePlanningRequest, type ChatMode } from "./validation.ts";

// Each chat mode gets its own server-side system prompt and version tag, so a
// client can never choose or override the prompt it's coached with.
const SYSTEM_PROMPTS_BY_MODE: Record<
  ChatMode,
  { version: string; build: (now: Date) => string }
> = {
  default: { version: GENERAL_PROMPT_VERSION, build: buildGeneralSystemPrompt },
  financiality: { version: FINANCIALITY_PROMPT_VERSION, build: buildFinancialitySystemPrompt },
  wellness: { version: WELLNESS_PROMPT_VERSION, build: buildWellnessSystemPrompt },
  lifePlanning: { version: LIFE_PLANNING_PROMPT_VERSION, build: buildLifePlanningSystemPrompt },
};

export const MAX_BODY_BYTES = 64 * 1024;
export const LIFE_PLANNING_PATH = "/api/chat/life-planning";
export const GOAL_EXTRACTION_PATH = "/api/life-planning/goals";

export type ErrorCode =
  | "not_found"
  | "method_not_allowed"
  | "origin_not_allowed"
  | "unsupported_media_type"
  | "payload_too_large"
  | "invalid_json"
  | "invalid_request"
  | "rate_limited"
  | "ai_not_configured"
  | "ai_timeout"
  | "ai_busy"
  | "ai_blocked"
  | "ai_provider_error";

export type LifePlanningSuccess = {
  message: { role: "assistant"; content: string };
  model: string;
  provider: string;
  finishReason: string | null;
};

export type ApiErrorBody = { error: { code: ErrorCode; message: string } };

export type Logger = Pick<Console, "info" | "warn" | "error">;

export type GoalMilestone = {
  id: string;
  title: string;
  targetDate: string | null;
};

export type Goal = {
  id: string;
  title: string;
  currentStanding: string;
  targetTimeframe: string;
  milestones: GoalMilestone[];
};

const GOAL_TEXT_FIELD_MAX_CHARS = 200;
const DEFAULT_GOAL_TEXT_FIELD = "Not specified";

function sanitizeGoalTextField(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_GOAL_TEXT_FIELD;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, GOAL_TEXT_FIELD_MAX_CHARS) : DEFAULT_GOAL_TEXT_FIELD;
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

// Parses the model's JSON reply into Goals, assigning server-side ids (the
// model is never trusted to produce stable, unique ids) and enforcing the
// same caps described in the prompt. Returns null on any shape mismatch so
// the caller can report a clean error instead of serving garbage.
export function parseGoalsJson(raw: string): Goal[] | null {
  let data: unknown;
  try {
    data = JSON.parse(stripCodeFence(raw));
  } catch {
    return null;
  }
  if (
    typeof data !== "object" ||
    data === null ||
    !Array.isArray((data as { goals?: unknown }).goals)
  ) {
    return null;
  }

  const goals: Goal[] = [];
  for (const rawGoal of (data as { goals: unknown[] }).goals.slice(0, 5)) {
    if (typeof rawGoal !== "object" || rawGoal === null) continue;
    const title = (rawGoal as { title?: unknown }).title;
    if (typeof title !== "string" || !title.trim()) continue;

    const rawMilestones = (rawGoal as { milestones?: unknown }).milestones;
    const milestones: GoalMilestone[] = [];
    if (Array.isArray(rawMilestones)) {
      for (const rawMilestone of rawMilestones.slice(0, 6)) {
        if (typeof rawMilestone !== "object" || rawMilestone === null) continue;
        const milestoneTitle = (rawMilestone as { title?: unknown }).title;
        if (typeof milestoneTitle !== "string" || !milestoneTitle.trim()) continue;
        const targetDate = (rawMilestone as { targetDate?: unknown }).targetDate;
        milestones.push({
          id: randomUUID(),
          title: milestoneTitle.trim().slice(0, 100),
          targetDate:
            typeof targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
              && Number.isFinite(Date.parse(targetDate))
              && new Date(targetDate).toISOString().slice(0, 10) === targetDate
              ? targetDate
              : null,
        });
      }
    }

    goals.push({
      id: randomUUID(),
      title: title.trim().slice(0, 80),
      currentStanding: sanitizeGoalTextField((rawGoal as { currentStanding?: unknown }).currentStanding),
      targetTimeframe: sanitizeGoalTextField((rawGoal as { targetTimeframe?: unknown }).targetTimeframe),
      milestones,
    });
  }
  return goals;
}

export type AppDependencies = {
  config: ServerConfig;
  provider: AIProvider | null;
  logger?: Logger;
  now?: () => number;
};

class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: LifePlanningSuccess | ApiErrorBody | Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function sendError(
  res: ServerResponse,
  status: number,
  code: ErrorCode,
  message: string,
  headers?: Record<string, string>,
) {
  sendJson(res, status, { error: { code, message } }, headers);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > MAX_BODY_BYTES) {
      reject(
        new HttpError(413, "payload_too_large", "Request body is too large."),
      );
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let rejected = false;

    req.on("data", (chunk: Buffer) => {
      if (rejected) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        rejected = true;
        reject(
          new HttpError(413, "payload_too_large", "Request body is too large."),
        );
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!rejected) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (error) => {
      if (!rejected) reject(error);
    });
  });
}

function clientKey(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
      ?.split(",")[0]
      ?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? "unknown";
}

function mapProviderError(error: unknown): HttpError {
  if (error instanceof AIProviderError) {
    switch (error.kind) {
      case "timeout":
        return new HttpError(
          504,
          "ai_timeout",
          "Aven took too long to respond. Please try again.",
        );
      case "rate_limit":
        return new HttpError(
          503,
          "ai_busy",
          "Aven is handling a lot of requests right now. Please try again shortly.",
        );
      case "blocked":
        return new HttpError(
          422,
          "ai_blocked",
          "Aven can't respond to that message. Try rephrasing it.",
        );
      default:
        break;
    }
  }
  return new HttpError(
    502,
    "ai_provider_error",
    "Aven's AI service ran into a problem. Please try again.",
  );
}

// Builds the request handler. Dependencies are injected so tests can swap in
// a fake provider and never make paid API calls.
export function createApp({
  config,
  provider,
  logger = console,
  now = Date.now,
}: AppDependencies) {
  const limiter = createRateLimiter({ ...config.rateLimit, now });
  const allowedOrigins = new Set(config.allowedOrigins);

  const corsHeaders = (origin: string | undefined): Record<string, string> =>
    origin && allowedOrigins.has(origin)
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        }
      : { Vary: "Origin" };

  async function handleLifePlanning(
    req: IncomingMessage,
    res: ServerResponse,
    cors: Record<string, string>,
  ) {
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      throw new HttpError(
        415,
        "unsupported_media_type",
        "Content-Type must be application/json.",
      );
    }

    const limit = limiter.check(clientKey(req, config.trustProxy));
    if (!limit.allowed) {
      const retryAfter = String(Math.ceil(limit.retryAfterMs / 1000));
      sendError(
        res,
        429,
        "rate_limited",
        "Too many requests. Please wait a moment and try again.",
        { ...cors, "Retry-After": retryAfter },
      );
      return;
    }

    const rawBody = await readBody(req);
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
    }

    const validation = validateLifePlanningRequest(body);
    if (!validation.ok) {
      throw new HttpError(400, "invalid_request", validation.error);
    }

    if (!provider) {
      throw new HttpError(
        503,
        "ai_not_configured",
        "Aven's AI is not configured on this server yet.",
      );
    }

    // Gemini's thinking tokens count toward maxOutputTokens, and "high"
    // effort needs noticeably more time and budget than the default.
    const effectiveMaxOutputTokens =
      validation.thinkingLevel === "high"
        ? Math.max(config.ai.maxOutputTokens, 8192)
        : config.ai.maxOutputTokens;
    const effectiveTimeoutMs =
      validation.thinkingLevel === "high"
        ? Math.max(config.ai.timeoutMs, 45000)
        : config.ai.timeoutMs;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), effectiveTimeoutMs);
    // If the browser goes away (tab closed, request cancelled), stop paying
    // for a completion nobody will read.
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", onClose);

    const systemPrompt = SYSTEM_PROMPTS_BY_MODE[validation.mode];
    const portable = provider.name === "local" && process.env.AVEN_RUN === "portable";
    const task = (body as { task?: unknown }).task === "compare" ? "compare" : "chat";

    try {
      const result = await provider.complete({
        mode: validation.mode,
        task,
        ...(portable && task === "chat" ? { deadlineMs: Date.now() + effectiveTimeoutMs } : {}),
        messages: [
          { role: "system", content: systemPrompt.build(new Date(now())) },
          ...validation.messages,
        ],
        maxOutputTokens: effectiveMaxOutputTokens,
        signal: controller.signal,
        thinkingLevel: validation.thinkingLevel,
      });

      sendJson(
        res,
        200,
        {
          message: { role: "assistant", content: result.content },
          model: result.model,
          provider: provider.name,
          finishReason: result.finishReason,
        },
        {
          ...cors, "X-Aven-Prompt-Version": systemPrompt.version,
          ...(portable ? { "X-Aven-Stage1": result.stage1 ? "1" : "0" } : {}),
          ...(portable && result.stage1 && process.env.AVEN_STAGE1_DEBUG === "1" ? {
            "X-Aven-Attempts": String(result.stage1.attempts),
            "X-Aven-Outcome": result.stage1.outcome,
          } : {}),
        },
      );
    } catch (error) {
      const mapped = controller.signal.aborted
        ? mapProviderError(new AIProviderError("timeout", "aborted"))
        : mapProviderError(error);
      // Log the kind and status only: never the API key or user messages.
      logger.error(
        `[life-planning] provider failure: ${
          error instanceof AIProviderError
            ? `${error.kind} ${error.status ?? ""}`.trim()
            : "unexpected"
        }${
          error instanceof AIProviderError && error.status === 404
            ? ' (check AI_MODEL; run "npm run models")'
            : ""
        }`,
      );
      throw mapped;
    } finally {
      clearTimeout(timeout);
      res.off("close", onClose);
    }
  }

  async function handleGoalExtraction(
    req: IncomingMessage,
    res: ServerResponse,
    cors: Record<string, string>,
  ) {
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      throw new HttpError(
        415,
        "unsupported_media_type",
        "Content-Type must be application/json.",
      );
    }

    const limit = limiter.check(clientKey(req, config.trustProxy));
    if (!limit.allowed) {
      const retryAfter = String(Math.ceil(limit.retryAfterMs / 1000));
      sendError(
        res,
        429,
        "rate_limited",
        "Too many requests. Please wait a moment and try again.",
        { ...cors, "Retry-After": retryAfter },
      );
      return;
    }

    const rawBody = await readBody(req);
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
    }

    const validation = validateLifePlanningRequest(body, { requireLastUser: false });
    if (!validation.ok) {
      throw new HttpError(400, "invalid_request", validation.error);
    }

    if (!provider) {
      throw new HttpError(
        503,
        "ai_not_configured",
        "Life Planning AI is not configured on this server yet.",
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", onClose);

    // Gemini rejects a forced function call (toolConfig mode "ANY") when the
    // conversation ends on a model turn ("Requests ending with a model turn
    // are not supported") — but that's the normal case here: the user clicks
    // "View Plan" right after Aven's last reply. Append a synthetic trailing
    // user turn for the provider call only; it's never stored or shown.
    const lastMessage = validation.messages[validation.messages.length - 1];
    const providerMessages =
      lastMessage?.role === "assistant"
        ? [
            ...validation.messages,
            {
              role: "user" as const,
              content: "Save the goals and milestones from this conversation now.",
            },
          ]
        : validation.messages;

    try {
      const result = await provider.complete({
        mode: "lifePlanning",
        task: "extract",
        messages: [
          { role: "system", content: buildGoalExtractionSystemPrompt(new Date(now())) },
          ...providerMessages,
        ],
        maxOutputTokens: config.ai.maxOutputTokens,
        signal: controller.signal,
        tools: [SAVE_GOALS_TOOL],
        forceTool: "save_goals",
      });

      // Prefer the forced tool call (Gemini); fall back to free-text
      // parsing for providers that don't support function calling yet.
      const goals =
        result.toolCall?.name === "save_goals"
          ? parseGoalsJson(JSON.stringify(result.toolCall.arguments))
          : parseGoalsJson(result.content);
      if (!goals) {
        throw new HttpError(
          502,
          "ai_provider_error",
          "Aven couldn't organize that conversation into goals. Please try again.",
        );
      }

      sendJson(res, 200, { goals }, {
        ...cors,
        "X-Aven-Prompt-Version": GOAL_EXTRACTION_PROMPT_VERSION,
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const mapped = controller.signal.aborted
        ? mapProviderError(new AIProviderError("timeout", "aborted"))
        : mapProviderError(error);
      logger.error(
        `[goal-extraction] provider failure: ${
          error instanceof AIProviderError
            ? `${error.kind} ${error.status ?? ""}`.trim()
            : "unexpected"
        }`,
      );
      throw mapped;
    } finally {
      clearTimeout(timeout);
      res.off("close", onClose);
    }
  }

  return async function handler(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin?.replace(/\/+$/, "");
    const cors = corsHeaders(origin);
    const path = new URL(req.url ?? "/", "http://localhost").pathname;

    try {
      // Browsers always send Origin on cross-site requests. Requests without
      // one (curl, server-to-server) are allowed but still rate limited.
      if (origin && !allowedOrigins.has(origin)) {
        throw new HttpError(
          403,
          "origin_not_allowed",
          "This origin is not allowed to call the Aven API.",
        );
      }

      if (req.method === "OPTIONS" && path.startsWith("/api/")) {
        res.writeHead(204, cors);
        res.end();
        return;
      }

      if (path === "/api/health") {
        if (req.method !== "GET") {
          throw new HttpError(405, "method_not_allowed", "Use GET.");
        }
        sendJson(
          res,
          200,
          { status: "ok", aiConfigured: provider !== null },
          cors,
        );
        return;
      }

      if (path === LIFE_PLANNING_PATH) {
        if (req.method !== "POST") {
          throw new HttpError(405, "method_not_allowed", "Use POST.");
        }
        await handleLifePlanning(req, res, cors);
        return;
      }

      if (path === GOAL_EXTRACTION_PATH) {
        if (req.method !== "POST") {
          throw new HttpError(405, "method_not_allowed", "Use POST.");
        }
        await handleGoalExtraction(req, res, cors);
        return;
      }

      throw new HttpError(404, "not_found", "Not found.");
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error.status, error.code, error.message, cors);
        return;
      }
      logger.error("[server] unexpected error", (error as Error).message);
      sendError(
        res,
        500,
        "ai_provider_error",
        "Something went wrong. Please try again.",
        cors,
      );
    }
  };
}
