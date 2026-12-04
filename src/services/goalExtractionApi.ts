import { runtimeConfig } from "../config/runtime";
import type { ExtractedGoal } from "../types";
import type { ApiChatMessage } from "./lifePlanningApi";

export const GOAL_EXTRACTION_ENDPOINT = "/api/life-planning/goals";
export const CLIENT_TIMEOUT_MS = 45000;

export type GoalExtractionErrorKind =
  | "not_configured"
  | "network"
  | "timeout"
  | "rate_limited"
  | "invalid_request"
  | "server"
  | "invalid_response"
  | "aborted";

export class GoalExtractionApiError extends Error {
  readonly kind: GoalExtractionErrorKind;

  constructor(kind: GoalExtractionErrorKind, message: string) {
    super(message);
    this.name = "GoalExtractionApiError";
    this.kind = kind;
  }

  get retryable(): boolean {
    return this.kind !== "invalid_request" && this.kind !== "aborted";
  }
}

export function resolveGoalExtractionEndpoint(config = runtimeConfig): string | null {
  if (config.apiBaseUrl) return `${config.apiBaseUrl}${GOAL_EXTRACTION_ENDPOINT}`;
  if (config.isDevelopment) return GOAL_EXTRACTION_ENDPOINT;
  return null;
}

function errorFromStatus(status: number, code: unknown, message: unknown): GoalExtractionApiError {
  const serverMessage = typeof message === "string" ? message : "";
  if (code === "ai_not_configured") {
    return new GoalExtractionApiError(
      "not_configured",
      "Life Planning AI isn't set up on the server yet, so no plan could be generated.",
    );
  }
  if (status === 429 || code === "ai_busy") {
    return new GoalExtractionApiError(
      "rate_limited",
      serverMessage || "Aven is busy right now. Please wait a moment and try again.",
    );
  }
  if (status === 504 || code === "ai_timeout") {
    return new GoalExtractionApiError(
      "timeout",
      "Aven took too long to organize your plan. Please try again.",
    );
  }
  if (status === 400 || status === 413 || status === 415) {
    return new GoalExtractionApiError(
      "invalid_request",
      "This conversation couldn't be sent. Try starting a new chat.",
    );
  }
  return new GoalExtractionApiError(
    "server",
    "Aven couldn't organize your plan right now. Please try again.",
  );
}

export async function extractGoals(
  messages: ApiChatMessage[],
  {
    signal,
    timeoutMs = CLIENT_TIMEOUT_MS,
    endpoint = resolveGoalExtractionEndpoint(),
    fetchImpl = (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
  }: {
    signal?: AbortSignal;
    timeoutMs?: number;
    endpoint?: string | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<ExtractedGoal[]> {
  if (messages.length === 0) {
    throw new GoalExtractionApiError(
      "invalid_request",
      "Send a message in Life Planning before viewing your plan.",
    );
  }
  if (!endpoint) {
    throw new GoalExtractionApiError(
      "not_configured",
      "Life Planning AI isn't connected in this version of Aven yet.",
    );
  }
  if (signal?.aborted) {
    throw new GoalExtractionApiError("aborted", "The request was cancelled.");
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort);

  try {
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages }),
        signal: controller.signal,
      });
    } catch {
      if (timedOut) {
        throw new GoalExtractionApiError(
          "timeout",
          "Aven took too long to organize your plan. Please try again.",
        );
      }
      if (signal?.aborted) {
        throw new GoalExtractionApiError("aborted", "The request was cancelled.");
      }
      throw new GoalExtractionApiError(
        "network",
        "Couldn't reach Aven's Life Planning service. Check your connection and try again.",
      );
    }

    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const error = (data as { error?: { code?: unknown; message?: unknown } })?.error;
      throw errorFromStatus(response.status, error?.code, error?.message);
    }

    const goals = (data as { goals?: unknown })?.goals;
    if (!Array.isArray(goals)) {
      throw new GoalExtractionApiError(
        "invalid_response",
        "Aven sent back an unexpected response. Please try again.",
      );
    }

    return goals as ExtractedGoal[];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}
