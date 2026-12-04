// Provider-neutral contract for the AI model behind Aven. Adding Claude,
// Gemini, or another vendor means writing one more AIProvider implementation
// and registering it in providerFactory.ts; the HTTP layer never changes.

export type ProviderMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type CompletionRequest = {
  messages: ProviderMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
  // Per-request override of the server's configured default (Gemini only).
  // undefined keeps the default; null explicitly disables thinking.
  thinkingLevel?: string | null;
  // Forces the provider to return parseable JSON (Gemini only) instead of
  // relying on a prompt instruction a smaller model may not follow exactly.
  responseFormat?: "json";
};

export type CompletionResult = {
  content: string;
  model: string;
  finishReason: string | null;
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
