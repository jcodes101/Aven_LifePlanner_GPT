import { buildApiMessages, type ApiChatMessage } from "../services/lifePlanningApi";
import type { ChatMessage } from "../types";

export const WHAT_IF_MAX_OPTION_CHARS = 100;

function framingMessage(label: "A" | "B", option: string): ApiChatMessage {
  const trimmed = option.trim().slice(0, WHAT_IF_MAX_OPTION_CHARS);
  return {
    role: "user",
    content: `For this decision, evaluate only path ${label}: "${trimmed}". Walk through the likely benefits, costs, risks, and milestones of this path specifically, using everything I've told you so far. Do not discuss the other path.`,
  };
}

// Builds two independent API requests from the same shared conversation
// context, one per option, so they can be sent in parallel and compared
// side by side without either answer leaking into the other's context.
export function buildWhatIfRequests(
  history: ChatMessage[],
  optionA: string,
  optionB: string,
): { a: ApiChatMessage[]; b: ApiChatMessage[] } {
  const context = buildApiMessages(history);
  return {
    a: [...context, framingMessage("A", optionA)],
    b: [...context, framingMessage("B", optionB)],
  };
}
