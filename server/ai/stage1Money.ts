import { unitCosts } from "./unitCosts.ts";
import type { Fact, Turn, Plan } from "./stage1Facts.ts";

const periods = { yearly: 1, monthly: 12, weekly: 52, biweekly: 26, semimonthly: 24 };
type Period = keyof typeof periods;
type Amount = { cents: number; period: Period };
type Field = "income" | "price" | "cash" | "down" | "saved" | "capacity" | "expenses" | "rent" | "food" | "bills" | "transport";
type Money = Fact<Field, number> & { period?: Period; basis?: "gross" | "take-home" | "unspecified" };
const expenses = ["rent", "food", "bills", "transport"] as const;

function period(text: string): Period | undefined {
  if (/semi[- ]?monthly|twice (?:a |per )?month/i.test(text)) return "semimonthly";
  if (/bi[- ]?weekly|every (?:two|2) weeks|fortnight/i.test(text)) return "biweekly";
  if (/month|\/mo\b/i.test(text)) return "monthly";
  if (/week|\/wk\b/i.test(text)) return "weekly";
  if (/year|annual|\/yr\b/i.test(text)) return "yearly";
}

export function cents(raw: string) {
  const m = raw.replace(/[$,\s]/g, "").match(/^(-?)(\d{1,9})(?:\.(\d{1,2}))?(k)?$/i);
  if (!m) return;
  const value = (+m[2] * 100 + Number((m[3] ?? "").padEnd(2, "0"))) * (m[4] ? 1000 : 1);
  if (value <= 1e12) return m[1] ? -value : value;
}

const annual = (x: Amount) => x.cents * periods[x.period];
const round = (n: number, d: number) => Math.sign(n) * Math.floor((Math.abs(n) + d / 2) / d);
export const equivalent = (x: Amount, to: Period) => round(annual(x), periods[to]);
export const expenseTotal = (items: Amount[], to: Period) => round(items.reduce((v, a) => v + annual(a), 0), periods[to]);
export function cashFlow(net: Amount, items: Amount[], to: Period) {
  return round(items.reduce((v, a) => v - annual(a), annual(net)), periods[to]);
}
export function savings(target: number, saved: number, capacity?: number, count?: number) {
  const gap = Math.max(0, target - saved);
  const required = count && count > 0 ? Math.ceil(gap / count) : undefined;
  return {
    gap, required,
    deposits: !gap ? 0 : capacity !== undefined && capacity > 0 ? Math.ceil(gap / capacity) : undefined,
    short: required !== undefined && capacity !== undefined ? Math.max(0, required - capacity) : undefined,
  };
}
const usd = (n: number) => (n < 0 ? "-" : "") + "$" + Math.floor(Math.abs(n) / 100).toLocaleString("en-US")
  + (n % 100 ? "." + String(Math.abs(n) % 100).padStart(2, "0") : "");

const cues: [Field, RegExp][] = [
  ["capacity", /\b(?:save|saving|savings capacity|put (?:away|aside)|set aside|spare|contribute|deposit|stash|sock away|can add)\b/],
  ["saved", /\b(?:saved|already have|got|in savings|balance|starting with|have)\b/],
  ["income", /\b(?:earn|make|bring home|take[- ]home|income|salary|paid|net pay|gross)\b/],
  ["down", /\b(?:down[- ]?payment|down)\b/],
  ["cash", /\b(?:cash|all[- ]in|target|goal|need|total price)\b/],
  ["price", /\b(?:price|costs?|listed|listing|sticker|buy|afford|priced)\b/],
  ["expenses", /\b(?:expenses|spend|spending|outgoings)\b/],
  ["rent", /\brent\b/], ["food", /\b(?:food|groceries)\b/],
  ["bills", /\bbills\b/], ["transport", /\b(?:gas|transport|transit)\b/],
];
function fieldFor(before: string, after: string, freq?: Period): Field | undefined {
  if (/^\s*(?:already )?(?:saved|in savings|in the bank)\b/.test(after)) return "saved";
  if (/^\s*down\b/.test(after)) return "down";
  if (/^\s*(?:cash|all-in) (?:goal|target)\b/.test(after)) return "cash";
  let field: Field | undefined;
  let last = -1;
  for (const [key, re] of cues) {
    for (const m of before.matchAll(new RegExp(re, "g"))) {
      if (m.index > last) { field = key; last = m.index; }
    }
  }
  if (/down[- ]?payment (?:goal|target)/.test(before)) return "down";
  if (/cash (?:price|target)|all[- ]in/.test(before)) return "cash";
  if (field === "capacity" && !freq && /(?:goal|want to save|need to save|save up)/.test(before)) return "cash";
  if (field === "saved" && freq && /(?:left|available|to save)/.test(after)) return "capacity";
  return field;
}

const pattern = /(?<![\w./:])(-?\$?\d+(?:,\d{3})*(?:\.\d+)?k?)(?!\w|\.\d)/gi;
export function moneyFacts(turns: Turn[]) {
  const ledger: Money[] = [];
  const active: Partial<Record<Field, Money>> = {};
  let question = "", deadline: { count: number; period: Period } | undefined;
  for (const { text, source, previous } of turns) {
    const due = text.match(/(?:in|within|over|by|for)\s+(\d{1,4})\s+(months?|weeks?|years?)\b/);
    if (due) deadline = { count: +due[1], period: period(due[2])! };
    const amounts = [...text.matchAll(pattern)].filter(m => {
      const tail = text.slice(m.index + m[0].length);
      const head = text.slice(0, m.index).trimEnd();
      return !/^\s*(?:%|percent|years? old|(?:minutes?|months?|weeks?|years?|days?|hours?)\b|am\b|pm\b|[/:]\d|-\d\d-)/.test(tail)
        && !/(?:\bage|\baged|\bmodel|\bborn in|\bby|\bfrom|\bon|\/)\s*$/.test(head)
        && !/^(?:19|20)\d\d$/.test(m[0])
        && !/^\s*(?:items?|tickets?|units?|people|children|payments?|pieces?|books?|boxes|cars?|laptops?)\b/.test(tail)
        && !/\d{4}-\d\d-\d\d/.test(text.slice(Math.max(0, m.index - 8), m.index + 10));
    });
    if (/[€£¥₹]|\b(?:cad|aud|eur|gbp|yen|pesos|rupees|euros|pounds)\b|(?:ca?|a)\$/i.test(text)) {
      question = "Which single currency should we use? Please give all amounts in USD for this calculator.";
      continue;
    }
    if (amounts.length >= 2 && /\bor\b|\bversus\b|\bvs\b|\d\s*[-–]\s*\$?\d|\bbetween\b/.test(text)) {
      question = "Which of those amounts should I use, and is that a total cash target or a deposit?";
      continue;
    }
    for (const [i, match] of amounts.entries()) {
      const prev = amounts[i - 1];
      const head = text.slice(prev ? prev.index + prev[0].length : 0, match.index).split(/[,;.!?]|\band\b/).at(-1)!;
      const tail = text.slice(match.index + match[0].length, amounts[i + 1]?.index).split(/[,;.!?]|\band\b/)[0];
      const freq = period(tail) ?? period(head);
      let key = fieldFor(head, tail, freq);
      if (!key && amounts.length === 1) {
        const q = previous?.match(/[^?.!]*\?\s*$/)?.[0] ?? "";
        const options = cues.filter(([,re]) => re.test(q));
        if (options.length === 1 && !/\bor\b/.test(q)) key = options[0][0];
        else if (freq && active.capacity) key = "capacity";
        else if (/actually|make that|meant|instead/.test(text) && new Set(ledger.filter(x => x.source === ledger.at(-1)?.source).map(x => x.field)).size === 1) key = ledger.at(-1)?.field;
      }
      const value = cents(match[1]);
      if (!key || value === undefined || (value < 0 && key !== "capacity" && key !== "income")
        || /\b(?:not|don't|can't|cannot)(?: (?:only|save|contribute|put aside|afford))?\s*$/.test(head)) {
        question = "What does that amount refer to, and is it a one-time or recurring amount?";
        continue;
      }
      const old = active[key];
      const fact: Money = {
        field: key, value, unit: "USD cents", source, scope: "goal",
        status: /\b(?:suppose|hypothetically|what if)\b/.test(text) ? "hypothetical" : "confirmed",
        period: /paycheck|per pay|every other/.test(tail) && !freq ? undefined : freq ?? old?.period,
      };
      if (key === "income") fact.basis = /take[- ]home|net\b|bring home|after tax/.test(head + tail)
        ? "take-home" : /gross|before tax/.test(head + tail) ? "gross" : "unspecified";
      if (old) old.status = "superseded";
      active[key] = fact;
      ledger.push(fact);
      if (key === "cash" || key === "down") {
        const other = key === "cash" ? "down" : "cash";
        if (active[other]) active[other].status = "superseded";
        delete active[other];
      }
      if (source > 0 && amounts.length === 1 && !/paycheck/.test(text)) question = "";
    }
  }
  return { ledger, active, question, deadline };
}

export function finances(plan: Plan, turns: Turn[]) {
  const bundles = unitCosts(plan.latest);
  const { active: a, question, deadline } = moneyFacts(turns);
  const goal = a.down ?? a.cash;
  const income = a.income;
  const capacity = a.capacity;
  const saving = !!(goal || capacity || a.saved || a.price) || /\bsav\w*|afford|purchase|buy|down payment/.test(plan.context);
  const rows: string[] = [];
  const asks: string[] = [];
  plan.kind = "finance";
  if (bundles && !/[€£¥₹]|\b(?:cad|aud|eur|gbp)\b/i.test(plan.latest)) {
    plan.kind = "bundle";
    plan.rows = plan.recovery = "App calculation\n" + bundles;
    plan.task = "Why should I check storage space before buying a large pack in bulk? Answer in a single sentence without numbers.";
    return;
  }
  if (question) {
    plan.kind = "clarify";
    plan.task = "Ask the user to clarify this missing fact in a short question. " + question;
    plan.recovery = question;
    return;
  }
  function amount(f?: Money) {
    return f?.period ? { cents: f.value, period: f.period } : undefined;
  }
  if (Object.values(a).some(x => x.status === "hypothetical")) rows.push("Hypothetical scenario");
  if (income) {
    const pay = amount(income);
    if (pay) rows.push(usd(pay.cents) + " " + pay.period + " income (" + income.basis + ") · "
      + usd(equivalent(pay, "monthly")) + "/month on average"
      + (income.basis === "take-home" ? "" : "\nTake-home pay unknown. Income alone cannot establish savings or affordability."));
    else asks.push("What is the pay frequency?");
  }
  const costs = (a.expenses ? [a.expenses] : expenses.map(k => a[k])).filter(Boolean);
  const items = costs.map(amount).filter((x): x is Amount => !!x);
  if (items.length !== costs.length) asks.push("How often do you pay each expense?");
  else if (items.length) {
    rows.push("Listed expenses · " + usd(expenseTotal(items, "monthly")) + "/month on average");
    const net = amount(income);
    if (net && income?.basis === "take-home") {
      const left = cashFlow(net, items, "monthly");
      rows.push("After listed expenses · " + usd(left) + "/month or " + usd(cashFlow(net, items, "weekly")) + "/week on average");
      if (left <= 0) rows.push("No positive cash flow here. Review expenses before committing to deposits.");
    }
  }
  if (saving) {
    if (a.price) rows.push("Listed price · " + usd(a.price.value) + " before additional costs");
    if (!goal) {
      if (/afford|buy|purchase|listing|car\b|vehicle|truck|model|price/.test(plan.context)) rows.push("Confirm the exact listing and model year where relevant. Include any taxes and fees in the cash total.");
      asks.push("What is the total cash target or down payment?");
    } else {
      rows.push((a.down ? "Down payment only" : "Cash target") + " · " + usd(goal.value));
      if (!a.saved) asks.push("How much have you already saved toward it?");
      else {
        const due = deadline && (!capacity?.period || capacity.period === deadline.period) ? deadline : undefined;
        const result = savings(goal.value, a.saved.value, capacity?.value, due?.count);
        rows.push(usd(a.saved.value) + " saved · " + usd(result.gap) + " remaining");
        if (result.required !== undefined && due) {
          rows.push(usd(result.required) + " required per " + due.period.replace(/ly$/, "") + " for " + due.count + " deposits");
          if (result.short) rows.push("Short by " + usd(result.short) + " per deposit");
        }
        if (!result.gap) rows.push("Already funded · 0 further deposits");
        else if (capacity?.period && result.deposits) rows.push(result.deposits + " " + capacity.period + " deposits at up to "
          + usd(capacity.value) + " each, assuming unchanged contributions and no growth.");
      }
    }
    if (goal && a.saved && a.saved.value >= goal.value) {
      // A completed goal does not need a recurring deposit.
    } else if (capacity && capacity.value <= 0) rows.push("No positive deposit capacity. A timeline needs a surplus. Review a flexible expense or reduce the target.");
    else if (capacity && !capacity.period) asks.push("How often can you save that amount?");
    else if (!capacity && !(goal && a.saved && a.saved.value >= goal.value)) asks.push("How much can you set aside each month?");
    else if (capacity && (!goal || !a.saved)) rows.push("Planned deposit · " + usd(capacity.value) + " " + capacity.period);
  }
  plan.rows = [...(rows.length ? ["App calculation", ...rows] : []), ...asks].join("\n");
  plan.recovery = plan.rows;

  // Monetary values stay in computed rows. Delegate the remaining decision
  // without asking the small model to repeat or recompute numbers.
  if (!saving) plan.task = "Answer the financial question in plain language. Use only confirmed facts.";
  else if (goal && a.saved && a.saved.value >= goal.value) plan.task = "What should I verify before paying for a purchase from savings? One practical check, no figures.";
  else if (capacity && capacity.value <= 0) plan.task = "How do I review expenses when I have no surplus to save? Give a practical check without figures.";
  else if (!goal && /afford|buy|purchase|listing|car\b|vehicle|truck|model|price/.test(plan.context)) {
    plan.task = "Which costs besides the listed price should I check before setting a savings goal for a major purchase? One sentence without numbers.";
  } else if (capacity && turns.length > 1 && /actually|changed|instead|meant|only|make that/.test(turns.at(-1)!.text)) {
    plan.task = "What should I record when I adjust the amount of my regular savings deposit? List the fields only.";
  } else plan.task = "What should I write down after each savings deposit? Be specific. No numbers.";
}
