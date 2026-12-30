export type ThemeKey = "default" | "financiality" | "wellness" | "lifePlanning";

export type ChatAttachment = {
  id: string;
  name: string;
  type: string;
  // Object URLs only live for the current page load. Saved conversations
  // always store null here and restore the file name/type only.
  previewUrl: string | null;
};

export type ChatMessage = {
  id: string;
  role: "user" | "aven";
  text: string;
  createdAt: string;
  attachments?: ChatAttachment[];
};

export type Conversation = {
  id: string;
  title: string;
  mode: ThemeKey;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
};

export type VoiceStatus = "idle" | "listening" | "unsupported" | "error";

// What the server's goal-extraction endpoint returns: exactly what the
// model (or OpenAI fallback path) produced, server-sanitized, with no
// client-only bookkeeping.
export type ExtractedMilestone = {
  id: string;
  title: string;
  targetDate: string | null;
};

export type ExtractedGoal = {
  id: string;
  title: string;
  currentStanding: string;
  targetTimeframe: string;
  milestones: ExtractedMilestone[];
};

// What the client actually stores: an ExtractedGoal plus the bookkeeping
// needed to persist it (which conversation it came from, timestamps) and a
// per-milestone completion flag the server has no opinion about.
export type Milestone = ExtractedMilestone & { done: boolean };

export type Goal = {
  id: string;
  title: string;
  currentStanding: string;
  targetTimeframe: string;
  milestones: Milestone[];
  conversationId: string;
  createdAt: string;
  updatedAt: string;
};
