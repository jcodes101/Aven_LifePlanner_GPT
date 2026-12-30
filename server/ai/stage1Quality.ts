import { normalize, type Plan } from "./stage1Facts.ts";

export type Failure = "incomplete" | "irrelevant" | "number" | "format" | "conflict" | "repeated" | "unsupported";
type Check = { ok: false; reason: Failure } | { ok: true; content: string };
const fail = (reason: Failure): Check => ({ ok: false, reason });
const pass = (content: string): Check => ({ ok: true, content });
const compact = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const plain = (text: string) => text.replace(/\*\*|__/g, "").replace(/^#{1,5}\s+/gm, "").trim();

export function lines(text: string) {
  return text.replace(/\s+(?=\d+[.)]\s+[A-Z])/g, "\n").split(/\n+/)
    .map(s => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
}
const prohibited = (p: Plan, text: string) => {
  const actions = text.toLowerCase().replace(/feet (?:flat )?on the floor/g, "feet supported").replace(/\b(?:don't|do not|never|without|avoid|no)\s+(?:using )?(?:walking|walk|standing|stand|getting up|jumping|equipment|music|screens?|audio|phones?)\b/g, "");
  return (p.seated && /\b(?:walk\w*|stand\w*|jump\w*|floor|lie down|rise|leave (?:the|your) chair|get up|squat\w*|run\w*|pace|plank\w*|push[- ]?ups?|kneel\w*)\b/.test(actions))
    || (p.quiet && /\b(?:audio|music|sing\w*|hum\w*|aloud|loud\w*|chant\w*|podcast|listen to a|play a|clap\w*)\b/.test(actions))
    || (p.noScreen && /\b(?:laptop|screens?|phones?|watch a|video|computer|apps?|tablet)\b/.test(actions))
    || (p.noEquipment && /\b(?:weights?|dumbbells?|equipment|mat|ball|pen|paper|journal|book|timer|band|tools?|bottle|cushion)\b/.test(actions))
    || (p.free && /\b(?:buy|purchase|paid ads?|subscribe|hire|spend (?!nothing|zero)|print flyers)\b|\$[1-9]/.test(actions));
};

export function assess(p: Plan, candidate: string, atLimit = false): Check {
  const reply = plain(candidate);
  const s = normalize(reply);
  if (!s || compact(s) === compact(p.latest) || compact(s) === compact(p.task) || /\b(?:user request|app figures|earlier user goal|current constraints|correction —)\b/.test(s)) return fail("irrelevant");
  if (/\b(?:i(?:'ll| will| need to| have to| can) (?:calculate|work out|give|provide|suggest|help|create|prepare)|let me (?:know|calculate)|would you like me to)\b/.test(s)
    || /(?:\b(?:and|to|for|by|or|with|because|the|a|an|if|then|of|at|your|that)|[,:-]|\d+[.)])$/.test(s)
    || (atLimit && !/[.!?]["']?$/.test(s))) return fail("incomplete");
  if (/\b(.{12,}?)\s+\1(?:\s|$)/.test(s) || /(\b\w+\b)(?:\s+\1){2}/.test(s)) return fail("repeated");
  if (/\b(?:i(?:'ve| have| already)? (?:sent|scheduled|booked|paid|read your file)|guarantee\w*|certain to succeed)\b/.test(s)) return fail("unsupported");
  if (/\b(?:i'll (?:send|write|ask)|write (?:a|the) (?:\S+ )?(?:note|message)|draft a|i can't do that|sit on (?:your|the) (?:shoulders|hands)|shoulders to your feet)\b/.test(s)) return fail("unsupported");
  if (/\bi (?:can't|cannot|won't) (?:work|do|write|practice|check|interview)|i'll (?:revise|suggest|start by reviewing the time limit)/.test(s)) return fail("incomplete");
  if (prohibited(p, s)) return fail("conflict");
  if (p.maxWords && s.split(/\s+/).length > p.maxWords) return fail("format");
  const items = lines(reply);
  const distinct = new Set(items.map(compact));
  if (distinct.size < items.length) return fail("repeated");
  switch (p.kind) {
    case "clarify":
      if (/currency/i.test(p.recovery) && !/currency|usd|dollar/.test(s)) return fail("irrelevant");
      if (!s.includes("?") || !/\b(?:which|what|how|when|paste|provide|share|confirm)\b/.test(s)) return fail("incomplete");
      break;
    case "finance":
    case "bundle":
      if (/\d|[$€£%]|interest rate|\b(?:loan|apr|borrow|financing|mortgage|affordable|can afford|enough to|will reach|years?|months? to|per month)\b/.test(s)) return fail("number");
      if (p.kind === "bundle" && (/cheaper|less|more expensive|option [ab]\b/.test(s) || !/bulk|stor|waste|expir|unused|quantity|space/.test(s))) return fail("conflict");
      if (p.kind === "finance" && p.rows && !/\b(?:save|saved|savings?|saving|deposit\w*|transfer\w*|expenses?|budget\w*|spending|income|progress|account|fees?|balance|cost\w*|paycheck|target)\b/.test(s)) return fail("irrelevant");
      if (p.rows && !p.rows.includes("?") && (s.includes("?") || /^(?:what|how|can|do|when)\s+(?:you|do|will|can|is|are|should|much|many|does)\b/.test(s))) return fail("irrelevant");
      break;
    case "schedule":
      if (/\d|minutes?|hours?|enough time|will fit|fits? (?:it|in)|deadline|postpone|move the/.test(s)) return fail("number");
      if (!/\b(?:write|list|draft|outline|introduction|start|begin|gather|prepare|review|organize|identify|create|focus|choose|check|set|open|read|pick|note|collect|break|make|plan|use|take|practice|prioritize|summarize|brainstorm|sketch|decide|define|jot)\w*\b/.test(s)) return fail("irrelevant");
      break;
    case "routine": {
      const blocks = p.blocks!;
      if (items.length !== blocks.length) return fail("format");
      if (items.some(x => /\d|seconds?|minutes?|hours?|reps?|times\b/i.test(x))) return fail("number");
      const actions = items.map(x => x.toLowerCase().replace(/^sit (?:on|in) (?:a|your) chair[,.]? /, "").match(/\b(?:breath\w*|inhale|exhale|shoulders?|neck|hands?|eyes?|head|arms?|feet|legs?|fingers?|toes?|wrists?|ankles?|back|jaw|face|knees?|chin|visuali[sz]\w*|imagin\w*|listen\w*|notice|reflect|think|meditat\w*|stretch\w*|relax\w*|focus|observe|scan|look|count|rest|pause|sit|feel)\b/)?.[0]);
      if (actions.some(x => !x)) return fail("irrelevant");
      if (new Set(actions).size < actions.length) {
        const movement = items.map(x => x.toLowerCase().match(/(?:stretch|move|roll|turn|lift|raise) (?:your )?(\w+)/)?.[1]);
        if (movement.some(x => !x) || new Set(movement).size !== movement.length) return fail("repeated");
      }
      return pass("Model activities · timing calculated by Aven" + (p.seated ? " · stay seated" : "") + "\n"
        + items.map((x, i) => (i + 1) + ". " + blocks[i] + " min · " + x).join("\n")
        + "\nTotal · " + blocks.reduce((a, b) => a + b, 0) + " minutes including transitions");
    }
    case "meal": {
      if (p.ingredients) {
        const foods = s.match(/\b(?:salt|pepper|oil|butter|eggs?|milk|cheese|bread|rice|tomatoes?|beans|oats|yogurt|fruit|berries|honey|chicken|onions?|garlic|sugar|sauce|spices|water|nuts|bananas?)\b/g) ?? [];
        if (foods.some(x => !p.ingredients!.some(y => y.includes(x)))) return fail("conflict");
      }
      break;
    }
    case "draft": {
      const deadline = p.deadline?.toLowerCase();
      if (deadline && !compact(s).includes(compact(deadline))) return fail("conflict");
      if ((s.match(/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|noon|midnight|\d+(?::\d\d)? ?[ap]m)\b/g) ?? [])
        .some(d => !deadline || !compact(deadline).includes(compact(d)))) return fail("conflict");
      if (/here(?:'s| is)|subject:|dear \[|\[.*\]|(?:reason|because|due to|so (?:that |we |i )|in order to)\b|^\d+[.)]|^note:|as requested/.test(s)) return fail("unsupported");
      if (p.count && (s.match(/[.!?]+(?=\s|["']?$)/g)?.length ?? 0) !== p.count) return fail("format");
      const terms = normalize(p.subject ?? p.latest).match(/\b(?:slides?|reports?|files?|meeting|notes|feedback|rsvp|presentation|photos?|updates?|invoices?|forms?)\b/g);
      if (terms?.some(term => !s.includes(term))) return fail("irrelevant");
      if (/send|submit|share/.test(p.context) && !/send|submit|share|forward|upload/.test(s)) return fail("irrelevant");
      break;
    }
    case "diagnostic":
      if (!/check|test|try|verify/.test(s) || !/if |otherwise|then |when /.test(s)) return fail("incomplete");
      break;
    case "ideas":
      if (items.length !== p.count) return fail("format");
      if (p.budget !== undefined && [...s.matchAll(/\$(\d+(?:\.\d+)?)/g)].some(m => Number(m[1]) > p.budget!)) return fail("number");
      if (p.excluded.some(x => s.split(/\W+/).includes(x))) return fail("conflict");
      break;
    case "business":
      // Validate both the actual outreach and the explicit app budget check.
      if (!/reserve|book|request|interested|sign up/.test(s) || !/repl|time|slot|when|availability/.test(s)
        || !/count/i.test(p.rows) || !/revenue.*profit.*minus costs/i.test(p.rows)) return fail("incomplete");
      if (/buy|paid ad|spend \$|guarantee/.test(s)) return fail("conflict");
      break;
    case "open":
      if (p.mode === "default" && p.focused && /invitation/.test(p.context)) {
        if (!/invite|join|attend/.test(s)) return fail("irrelevant");
        return pass("Model example\n" + reply);
      }
      if (p.mode === "lifePlanning" && /career|aspiring|profession/.test(p.context)) {
        if (/offline|on paper/.test(p.context) && /online|internet|website|download/.test(s)) return fail("conflict");
        if (!/check|review|finish|complete|compare|verify/.test(s)) return fail("incomplete");
        if (/^i'll start by/.test(s)) return pass("Model example · personal action plan\n" + reply);
      }
      if (p.mode === "default" && !/business|sales|company|customers|freelanc/.test(p.context) && /customers?|revenue|profits?|founders?/.test(s)) return fail("irrelevant");
      if (p.minutes !== undefined && !s.includes("?")) {
        const sum = [...s.matchAll(/(\d+)\s*[- ]?(minutes?|hours?|mins?|hrs?)\b/g)].reduce((n, m) => n + +m[1] * (m[2][0] === "h" ? 60 : 1), 0);
        if (sum > p.minutes) return fail("number");
      }
  }
  return pass((p.kind === "business" ? "Model draft\n" : p.rows ? "Model suggestion\n" : "") + reply);
}
