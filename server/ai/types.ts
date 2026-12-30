// Provider-neutral contract for the AI model behind Aven. Adding Claude,
// Gemini, or another vendor means writing one more AIProvider implementation
// and registering it in providerFactory.ts; the HTTP layer never changes.

export type ProviderMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

// A provider-agnostic function declaration. Only Gemini uses this today;
// OpenAI's provider ignores tools/forceTool entirely (same pattern already
// used for thinkingLevel/responseFormat).
export type ToolDefinition = {
  name: string;
  description: string;
  parameters: object; // JSON Schema (OpenAPI subset), e.g. Gemini's `parameters` field
};

export type CompletionRequest = {
  mode?: import("../validation.ts").ChatMode;
  task?: "chat" | "compare" | "extract";
  messages: ProviderMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
  deadlineMs?: number; // absolute server deadline for optional local repair
  // Per-request override of the server's configured default (Gemini only).
  // undefined keeps the default; null explicitly disables thinking.
  thinkingLevel?: string | null;
  // Forces the provider to return parseable JSON (Gemini only) instead of
  // relying on a prompt instruction a smaller model may not follow exactly.
  responseFormat?: "json";
  // Declares functions the model may call. Only meaningful together with a
  // provider that supports function calling (Gemini).
  tools?: ToolDefinition[];
  // Forces the named tool to be called instead of a free-text reply — the
  // model physically cannot respond with prose when this is set.
  forceTool?: string;
};

export type CompletionResult = {
  content: string;
  model: string;
  finishReason: string | null;
  // Internal only. The HTTP body is unchanged.
  stage1?: { attempts: number; outcome: "first" | "repaired" | "app-only" };
  // Present when the provider executed a forced/offered function call
  // instead of (or alongside) returning text.
  toolCall?: { name: string; arguments: unknown };
};

export interface AIProvider {
  readonly name: string;
  complete(request: CompletionRequest): Promise<CompletionResult>;
}

export type AIProviderErrorKind =
  | "auth"
  | "rate_limit"
  | "timeout"
  | "bad_response"
  | "blocked"
  | "unavailable";

export class AIProviderError extends Error {
  readonly kind: AIProviderErrorKind;
  readonly status: number | null;

  constructor(kind: AIProviderErrorKind, message: string, status?: number) {
    super(message);
    this.name = "AIProviderError";
    this.kind = kind;
    this.status = status ?? null;
  }
}
