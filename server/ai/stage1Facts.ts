import type { ChatMode } from "../validation.ts";
import type { ProviderMessage } from "./types.ts";
import { finances } from "./stage1Money.ts";
import { planTime } from "./stage1Time.ts";
import type { Failure } from "./stage1Quality.ts";

export type Fact<K, V> = {
  field: K; value: V; unit: string; scope: string; source: number;
  status: "confirmed" | "computed" | "hypothetical" | "unknown" | "superseded";
};
export type Turn = { text: string; original: string; source: number; previous?: string };
export type Plan = {
  mode: ChatMode; latest: string; context: string; task: string; rows: string; recovery: string;
  kind: "finance" | "bundle" | "schedule" | "routine" | "meal" | "business" | "draft" | "ideas" | "diagnostic" | "open" | "clarify";
  budget?: number; focused?: boolean; count?: number; minutes?: number; blocks?: number[]; ingredients?: string[]; deadline?: string;
  seated: boolean; quiet: boolean; noScreen: boolean; noEquipment: boolean; free: boolean;
  tone?: string; subject?: string; maxWords?: number; excluded: string[];
};

const numerals = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const numbers = new RegExp("\\b(" + numerals.join("|") + ")(?=[ -](?:[a-z-]+ ){0,2}(?:hours?|minutes?|mins?|sentences?|ideas?|steps?|activities|options?|ways?|lines?|words?|suggestions?|tips?|examples?|things|\\w+ sentences?))", "g");
export function normalize(text: string) {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/\b(?:buisness|busines|bussiness)\b/g, "business")
    .replace(/\b(?:sav|saev)\b/g, "save").replace(numbers, x => String(numerals.indexOf(x)))
    .replace(/\b(a|an) (hour|minute)\b/g, "1 $2").replace(/\s+/g, " ").trim();
}

function history(mode: ChatMode, messages: ProviderMessage[]) {
  let turns: Turn[] = [];
  for (const [source, m] of messages.entries()) {
    if (m.role !== "user") continue;
    const text = normalize(m.content);
    const topic = /^(?:please )?(?:write|draft|compose|explain|troubleshoot|brainstorm|translate|summarize|new (?:question|goal|topic)|forget that|unrelated|switch to)\b/.test(text);
    const newGoal = /\b(?:instead (?:i want|let's)|different (?:goal|purchase)|now i want|i want to (?:buy|save (?:up )?for|afford)|switch(?:ing)? (?:to|from))\b/.test(text);
    if (topic || newGoal || (mode === "default" && /^(?:why |what is |how do i (?:fix|reset)|my .* (?:won't|isn't))/.test(text))) turns = [];
    const prior = messages[source - 1];
    turns.push({ text, source, original: m.content, previous: prior?.role === "assistant" ? normalize(prior.content) : undefined });
  }
  return turns;
}

const weekday = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today)";
const hour = "(?:noon|midnight|\\d{1,2}(?::\\d{2})? ?[ap]m)";
const when = new RegExp("\\b(?:" + hour + "(?: (?:on )?" + weekday + ")?|" + weekday + "(?: (?:at )?" + hour + ")?|\\d{4}-\\d{2}-\\d{2})\\b", "gi");
function general(p: Plan, turns: Turn[]) {
  const first = turns[0].original;
  const joined = p.context;
  if (/invitation/.test(joined) && !/write|draft|ask/.test(joined)) {
    p.task = "Give an example of a " + (p.tone ?? "friendly") + " invitation in one sentence. Start with You are invited.";
    p.focused = true;
    return;
  }
  if (/\b(write|draft|compose|rewrite|word a|send a)\b/.test(joined) && /\b(note|message|email|invitation|text|reply|sentence|letter|draft|blurb|reminder|announcement)\b/.test(joined)) {
    p.kind = "draft";
    p.deadline = turns.map(t => t.original.match(when)?.at(-1)).filter(Boolean).at(-1);
    if (turns.length > 1) p.subject = first.replace(when, "").replace(/\b(?:by|at|on|before)\s*(?=[.,!?]|$)/ig, "")
      .replace(/\b(?:\d+|one|two|three|four|five)[ -](?:\w+ )?sentences?\b/gi, "")
      .replace(/\b(?:friendly|informal|formal|warm|polite|casual|professional)\b/gi, "").trim();
    p.task = "Write only the sendable " + (p.tone ?? "clear") + " message"
      + (p.count ? " in exactly " + p.count + " sentence(s)" : "") + ". "
      + (p.deadline ? "Use the exact deadline " + JSON.stringify(p.deadline) + ". " : "")
      + "No subject line, placeholders, invented reason or signature.";
    const request = first.match(/\b(?:asking|ask|requesting|tell(?:ing)?)\s+(.+?)\s+to\s+(.+?)(?=[.!?]|$)/i);
    if (request) {
      const action = request[2].replace(when, "").replace(/\s+(by|before|on|at)\s*$/i, "").trim();
      const detail = (p.tone ? p.tone + " " : "") + "request to " + request[1] + " to " + action;
      const quantity = p.count === 1 ? "one sentence" : p.count === 2 ? "two sentences" : p.count + " sentences";
      p.task = "Draft a " + detail + (p.deadline ? " by " + p.deadline : "") + ". "
        + (p.count ? "Exactly " + quantity + ". " : "")
        + (p.count === 2 ? "End with a thank you. " : p.tone === "friendly" ? "Start with Please. " : "")
        + "No explanation.";
      p.focused = true;
    }
    return;
  }
  if (/troubleshoot|won't (?:work|turn|connect|print|start)|isn't working|error|how (?:do|can) i fix/.test(joined)) {
    p.kind = "diagnostic";
    p.task = "Give a simple check and the next action depending on the result. Stay on this issue.";
  } else if (/brainstorm|\b(?:ideas|options|ways|suggestions)\b/.test(joined) && p.count) {
    p.kind = "ideas";
    p.task = "Give exactly " + p.count + " distinct feasible ideas, one per numbered line. Observe the budget and exclusions. No preamble.";
  } else if (/\b(?:business|side hustle|test demand|small service|weekend service|paying customers|validate demand)\b/.test(joined)) {
    p.kind = "business";
        const cap = p.free ? "0" : [...joined.matchAll(/\$(\d+(?:\.\d{1,2})?)/g)].at(-1)?.[1];
    const audience = /student|school|class/.test(joined) ? "classmates" : "potential clients";
    const service = joined.match(/(?:a |my )?(?:small )?((?:weekend )?(?:dog walking|tutoring|lawn care|car washing|babysitting|cleaning|pet sitting)(?: service)?)/)?.[1]
      ?? (/weekend/.test(joined) ? "weekend service" : "trial slot");
    p.rows = "App budget check · $0 outreach" + (cap ? " within a $" + cap + " cap" : "")
      + "\nTest in an existing group chat. Name your service and available times. Count distinct replies requesting a slot."
      + "\nA reply is not a sale. Revenue is total sales. Profit is revenue minus costs.";
    p.task = "Draft a request to " + audience + " to reserve a " + service + " by replying with their preferred time. Exactly one sentence. Start with Please. No explanation.";
    p.focused = true;
  } else p.task = "Answer the request directly in plain language. Give a useful example or ask a precise question only if essential. No invented actions or details.";
}

export function prepare(mode: ChatMode, messages: ProviderMessage[]): Plan {
  const turns = history(mode, messages);
  const latest = turns.at(-1)!.original;
  const context = turns.map(t => t.text).join("\n");
  const plan: Plan = {
    mode, latest, context, kind: "open", rows: "", recovery: "", task: "", excluded: [],
    seated: false, quiet: false, noScreen: false, noEquipment: false, free: false,
  };
  for (const { text } of turns) {
    const cap = text.match(/\$(\d+(?:\.\d{1,2})?)/);
    if (cap) plan.budget = Number(cap[1]);
    const count = text.match(/\b(\d{1,2})[ -](?:(?!minutes?\b|hours?\b)[\w-]+ ){0,2}(?:sentences?|ideas?|steps?|activities|options?|ways?|lines?|suggestions?|tips?|examples?|things)\b/);
    if (count) plan.count = +count[1];
    const max = text.match(/(?:under|at most|max(?:imum)?|up to) (\d+) words/);
    if (max) plan.maxWords = +max[1] - Number(max[0].startsWith("under"));
    plan.tone = text.match(/\b(friendly|informal|formal|warm|polite|casual|professional)\b/)?.[1] ?? plan.tone;
    if (/seated|sitting|chair[- ]only|(?:can't|cannot|don't|no|without|not) (?:leave|stand|walk|get up)|stay in my chair/.test(text)) plan.seated = true;
    if (/\bcan (?:now )?(?:stand|leave my chair)|no longer seated/.test(text)) plan.seated = false;
    if (/quiet|silent|no (?:audio|noise|music)|without (?:audio|sound)/.test(text)) plan.quiet = true;
    if (/screen[- ]free|no screens?|without screens?|no phone/.test(text)) plan.noScreen = true;
    if (/(?:no|without|don't have) (?:any )?(?:equipment|gear|tools)|equipment[- ]free/.test(text)) plan.noEquipment = true;
    if (/no (?:money|budget|spending|cost)|(?:can't|cannot|don't|won't|without|not allowed to) spend|(?:zero|nothing) (?:to spend|budget)|spend (?:nothing|zero|\$?0\b)|free only|\$0\b/.test(text)) plan.free = true;
    for (const m of text.matchAll(/\b(?:no|without|avoid|exclude|don't use) ([a-z]+)\b/g)) plan.excluded.push(m[1]);
  }
  if (plan.free) plan.budget = 0;
  if (/\[the user attached:/.test(context)) {
    plan.kind = "clarify";
    plan.recovery = "The file contents are unavailable. Which details can you paste from the attachment?";
    plan.task = "Explain you cannot read attachments and ask for the relevant text.";
  } else if (mode === "financiality") finances(plan, turns);
  else if (mode === "default") general(plan, turns);
  else planTime(plan, turns);
  return plan;
}

const fixes: Record<Failure, string> = {
  incomplete: "Finish with a concrete action. Use short complete sentences.",
  irrelevant: "Return only the requested deliverable. Make it specific to the user's goal.",
  number: "Omit numbers, deadlines and estimates. Explain only a practical next action.",
  format: "Follow the requested count exactly. Omit headings, sign-offs and commentary.",
  conflict: "Respect every current restriction. Remove incompatible actions.",
  repeated: "Use distinct actions with different verbs. No repetition.",
  unsupported: "Do not invent details, prices, commitments or explanations.",
};

export function instruction(p: Plan, reason?: Failure) {
  // For a recognized deliverable, the parsed task already contains the
  // current intent. Replaying the original arithmetic can induce invented totals.
  if (p.kind === "open" && p.mode === "default" && !p.focused && !reason && !p.context.includes("\n")) {
    const causal = p.latest.match(/^explain why ([a-z]+s) ([a-z]+) ([^?.!]+)[.?!]?$/i);
    if (causal && !/^(are|were|have|can|will|do|should)$/i.test(causal[2])) {
      return "Why do " + causal.slice(1).join(" ") + "? Give the main cause in one sentence.";
    }
    return p.latest + " Give a direct answer in plain language.";
  }
  if (p.focused || ["routine", "schedule", "bundle"].includes(p.kind) ||
      (p.kind === "finance" && p.rows && !p.task.startsWith("Answer"))) {
    return reason ? fixes[reason] + "\n" + p.task : p.task;
  }
  const rules = [
    p.seated && "remain seated", p.quiet && "silent", p.noScreen && "screen-free",
    p.noEquipment && "no equipment", p.free && "zero spending", p.maxWords && ("at most " + p.maxWords + " words"),
    p.blocks && (p.blocks.length + " actions, no time labels"),
  ].filter(Boolean);
  const extra = p.kind === "draft" ? p.subject : p.kind === "finance" || p.kind === "schedule" ? ""
    : p.context.split("\n").slice(0, -1).join(" ").replace(/\b\d+(?:\.\d+)?[ -](?:hours?|minutes?|mins?|activities|steps?)\b/gi, "")
      .replace(p.free ? /\$\d+(\.\d+)?/g : /$^/, "").slice(0, 360);
  const context = extra ? "Earlier user goal " + JSON.stringify(extra) + "\n" : "";
  const facts = p.rows ? "\nApp figures " + JSON.stringify(p.rows.slice(0, 550)) : "";
  return context + "User request " + JSON.stringify(p.latest) + facts
    + (rules.length ? "\nCurrent constraints — " + rules.join(", ") : "")
    + "\n" + (reason ? "Correction — " + fixes[reason] + "\n" : "") + p.task;
}
