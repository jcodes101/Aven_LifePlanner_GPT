import type { Fact, Plan, Turn } from "./stage1Facts.ts";

type Task = { name: string; minutes: number; optional?: boolean; after?: string };
type Slot = { start: number; end: number; day: string };
type Minutes = Fact<"available" | "duration", number>;
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}
export function freeSlots(slots: Slot[], blocked: Slot[]) {
  const free: Slot[] = [];
  const weekdays = "monday tuesday wednesday thursday friday saturday sunday".split(" ");
  const order = (a: Slot, b: Slot) => weekdays.indexOf(a.day) - weekdays.indexOf(b.day)
    || a.day.localeCompare(b.day) || a.start - b.start;
  for (const s of slots.slice().sort(order)) {
    const last = free.at(-1);
    if (s.start >= s.end || s.start < 0 || s.end > 1440) continue;
    if (last && last.day === s.day && last.end >= s.start) last.end = Math.max(last.end, s.end);
    else free.push({ ...s });
  }
  return blocked.reduce((open, b) => open.flatMap(s =>
    s.day !== b.day || b.start >= s.end || b.end <= s.start ? [s] :
      [...(s.start < b.start ? [{ ...s, end: b.start }] : []),
       ...(b.end < s.end ? [{ ...s, start: b.end }] : [])]), free);
}
export function schedule(tasks: Task[], slots: Slot[]) {
  const pending = tasks.filter(t => !t.optional);
  const required = pending.reduce((sum, t) => sum + t.minutes, 0);
  const available = slots.reduce((sum, s) => sum + s.end - s.start, 0);
  const placed: (Task & Slot)[] = [];
  let at = 0, index = 0;
  while (pending.length) {
    const next = pending.findIndex(t => !t.after || placed.some(p => p.name === t.after));
    if (next < 0) return { required, available, placed, issue: "dependency" };
    const [t] = pending.splice(next, 1);
    while (index < slots.length && Math.max(at, slots[index].start) + t.minutes > slots[index].end) {
      index++;
      at = 0;
    }
    if (index === slots.length) return { required, available, placed, issue: "space" };
    const start = Math.max(at, slots[index].start);
    at = start + t.minutes;
    placed.push({ ...t, start, end: at, day: slots[index].day });
  }
  return { required, available, placed };
}

const duration = /\b(\d{1,4}(?:\.\d+)?)\s*[- ]?(hours?|hrs?|h|minutes?|mins?|m)\b/g;
const dayName = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\b/;
const clocks = /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:to|[-–])\s*([01]?\d|2[0-3]):([0-5]\d)\b/g;
const clock = (n: number) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
const stem = (s: string) => s.split(" ")[0].replace(/(?:ing|e)$/, "");

export function timeFacts(turns: Turn[]) {
  const log: Minutes[] = [];
  const slots: Slot[] = [], blocked: Slot[] = [];
  const tasks: Task[] = [];
  let available: Minutes | undefined, problem = "", cutoff = "";
  for (const { text, source } of turns) {
    if ([...text.matchAll(/\b\d{4}-\d\d-\d\d\b/g)].some(m => !validDate(m[0]))) problem = "What valid calendar date should I use?";
    const due = text.match(/(?:by|due|before|deadline(?: is)?)\s+(\d{4}-\d{2}-\d{2})/);
    if (due && validDate(due[1])) { cutoff = due[1]; problem = ""; }
    if (/\d+\s*(?:-|to|or)\s*\d+ (?:min|hour)/.test(text)) problem = "Which time limit should I use?";
    let day = "";
    for (const clause of text.split(/[,;]|\band\b/)) {
      day = clause.match(dayName)?.[1] ?? day;
      for (const m of clause.matchAll(clocks)) {
        const start = +m[1] * 60 + +m[2], end = +m[3] * 60 + +m[4];
        if (start >= end || /\b[ap]m\b/.test(clause)) problem = "What are the start and end times in 24-hour format?";
        const list = /busy|blocked|unavailable|locked|meeting|except/.test(clause) ? blocked : slots;
        if (/actually|instead|changed/.test(clause)) {
          for (let j = list.length - 1; j >= 0; j--) if (list[j].day === day) list.splice(j, 1);
        }
        list.push({ start, end, day });
      }
    }
    // A duration list can state the unit once, e.g. 20 minutes to read, 5 to annotate.
    const expanded = text.replace(/\b(minutes?|hours?|mins?|hrs?)\b([^.!?]*)/g,
      (_, unit: string, rest: string) => unit + rest.replace(/(,\s*(?:and )?|\band )(\d+)(?= to [a-z])/g, "$1$2 " + unit));
    const matches = [...expanded.matchAll(duration)].filter(m =>
      !/^\s*(?:steps?|activities)\b/.test(expanded.slice(m.index + m[0].length)));
    for (const [i, m] of matches.entries()) {
      const minutes = +m[1] * (m[2].startsWith("h") ? 60 : 1);
      if (!Number.isInteger(minutes)) { problem = "How many whole minutes are available?"; continue; }
      const prev = matches[i - 1];
      const before = expanded.slice(prev ? prev.index + prev[0].length : 0, m.index).split(/[.,;?!]|\band\b/).at(-1)!.trim();
      const after = expanded.slice(m.index + m[0].length, matches[i + 1]?.index).split(/[.,;?!]|\band\b/)[0].trim();
      const budget = /\b(?:have|got|available|free|only|just|within|at most|make that|meant|now|instead|time limit|there are|there's)\b/.test(before)
        || /^(?:before|between|available|free|until|left|total|instead)\b/.test(after);
      const noun = after.replace(/^(?:to |for |-)/, "").replace(/\boptional\b/, "").trim();
      const name = !budget && (noun || before.match(/(?:^|need |for )([a-z ]+?)\s+for$/)?.[1]);
      const fact: Minutes = { field: name ? "duration" : "available", value: minutes, unit: "minutes", source, scope: day, status: "confirmed" };
      log.push(fact);
      if (name) {
        const [label, afterTask] = name.split(" after ");
        const task: Task = { name: label, minutes, optional: /optional/.test(before + after), after: afterTask };
        const old = tasks.findIndex(t => t.name === label);
        if (old >= 0) tasks[old] = task;
        else tasks.push(task);
      } else {
        if (available) available.status = "superseded";
        available = fact;
      }
    }
  }
  for (const t of tasks) {
    if (t.after) t.after = tasks.find(x => x !== t && stem(x.name) === stem(t.after!))?.name ?? t.after;
  }
  const usable = slots.filter(s => !cutoff || (validDate(s.day) && s.day <= cutoff));
  if (slots.length && cutoff && slots.some(s => !validDate(s.day))) problem = "Which dates correspond to your free times?";
  const free = freeSlots(usable, blocked);
  if (blocked.length && !slots.length) problem = "When does the available window start and end around the locked time?";
  return { log, available: available?.value, tasks, free, timed: !!slots.length, problem, cutoff };
}

export function planTime(plan: Plan, turns: Turn[]) {
  const { available: budget, tasks, free, timed, problem, cutoff, log } = timeFacts(turns);
  const available = budget ?? (plan.mode === "wellness" ? log.at(-1)?.value : undefined);
  plan.minutes = available;
  if (problem) {
    plan.kind = "clarify";
    plan.recovery = problem;
    plan.task = "Ask a short question to resolve this timing issue. " + problem;
    return;
  }
  if (plan.mode === "wellness") {
    if (available === 0 || (available && plan.count && plan.count > available)) {
      plan.kind = "clarify";
      plan.task = plan.recovery = "Can you allow at least one minute per activity or reduce the count?";
      return;
    }
    if (/\b(?:meal|cook|recipe|breakfast|lunch|dinner|snack|food)\b/.test(plan.context)) {
      plan.kind = "meal";
      plan.ingredients = plan.context.match(/(?:only (?:have |using )?|using only |limited to )([a-z, ]+)/)?.[1]
        .split(/,| and /).map(x => x.trim()).filter(Boolean);
      plan.task = "Describe a practical meal preparation step using only the available ingredients. No new ingredients or treatment claims.";
      return;
    }
    if (available !== undefined && available > 0 && /routine|reset|break|activities|wind[- ]?down|relax|seated|steps|morning|stretch/.test(plan.context)) {
      const count = plan.count ?? Math.min(available, 3);
      if (count <= available && count > 0 && count <= 8) {
        plan.kind = "routine";
        const total = /\bat most\b/.test(plan.context) ? Math.min(available, count * 2) : available;
        plan.blocks = Array.from({ length: count }, (_, i) => Math.floor(total / count) + Number(i < total % count));
        const rest = /wind[- ]?down|bedtime|before bed/.test(plan.context);
        const setting = rest && count === 2 ? (turns.length > 1 ? "winding down" : "winding down before bed") : "a short " + (plan.noScreen && !plan.seated ? "screen-free " : "") + "break";
        plan.task = "List " + count + " different quiet " + (plan.seated || rest ? "seated " : "") + "movements for " + setting
          + ". No equipment, no timer. Use short numbered instructions.";
        return;
      }
    }
    plan.task = "Give a specific non-clinical habit that fits these preferences. Stay within the time limit. No treatment advice.";
    return;
  }
  if (!tasks.length && /career|aspiring|profession/.test(plan.context)) {
    const offline = /only offline|offline only|on paper|no internet|without (?:internet|a computer)/.test(plan.context);
    plan.focused = true;
    plan.task = turns[0].original + (offline ? " I can work only offline." : "");
    if (turns.length > 1 && !offline) plan.task += " " + plan.latest;
    if (offline) plan.rows = "Current constraint · work offline" + (plan.free ? " with no spending" : "");
    return;
  }
  if (!tasks.length || (!timed && available === undefined)) {
    const subject = plan.context.match(/\bstudy ([a-z ]+)[.!?]/)?.[1];
    if (subject && available) {
      plan.focused = true;
      plan.task = "What is one way to practice " + subject + " reading comprehension? Give a concrete example.";
      plan.rows = "App time limit · " + available + " minutes";
      return;
    }
    plan.task = "Give one feasible first action toward this goal and a concrete way to check completion. Respect time and cost limits. Ask only about missing essentials.";
    if (tasks.length) plan.recovery = "How many minutes are available before the deadline?";
    return;
  }
  plan.kind = "schedule";
  const result = schedule(tasks, timed ? free : [{ start: 0, end: available!, day: "" }]);
  const spare = result.available - result.required;
  const rows = ["App schedule" + (cutoff ? " · by " + cutoff : ""), result.required + " minutes required · " + result.available + " available"];
  const describe = (t: Task) => t.name + " (" + t.minutes + " min)";
  if (result.issue === "dependency") {
    plan.kind = "clarify";
    plan.task = plan.recovery = "Which prerequisite must be completed first?";
    return;
  }
  if (!result.issue) {
    rows.push("Fits · " + spare + " minutes spare");
    const mark = timed ? clock : String;
    rows.push(...result.placed.map(t => [t.day, mark(t.start) + "–" + mark(t.end), describe(t)].filter(Boolean).join(" ")));
  } else {
    rows.push(...tasks.filter(t => !t.optional).map(describe));
    if (spare < 0) {
      rows.push(-spare + " minutes short. The full list cannot fit before the deadline.");
      const move = tasks.filter(t => !t.optional && !tasks.some(p => p.after === t.name) && t.minutes >= -spare).at(-1);
      if (move) rows.push("If allowed, defer “" + move.name + "” in full. That leaves " + (result.required - move.minutes) + " minutes of work.");
      else rows.push("Get approval to defer at least " + -spare + " minutes of work or find that much extra time before the deadline.");
    } else rows.push("The ordered blocks do not fit around locked commitments. Which task can be split?");
  }
  if (tasks.some(t => t.optional)) rows.push("Optional, unscheduled · " + tasks.filter(t => t.optional).map(describe).join(", "));
  plan.rows = plan.recovery = rows.join("\n");
  const first = result.placed[0]?.name ?? tasks[0].name;
  const outline = first.match(/^outline (.+)$/);
  plan.task = outline && spare >= 0
    ? "What are the essential parts of " + outline[1] + " outline? Give a concise example."
    : "How can I " + (spare < 0 ? "quickly " : "") + first + "? Give a practical " + first.split(" ")[0] + " example in one sentence.";
}
