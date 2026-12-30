/** @jest-environment node */
import { prepare, instruction, type Plan } from "../../server/ai/stage1Facts.ts";
import { cents, equivalent, cashFlow, expenseTotal, savings } from "../../server/ai/stage1Money.ts";
import { freeSlots, schedule, validDate } from "../../server/ai/stage1Time.ts";
import { assess } from "../../server/ai/stage1Quality.ts";

const user = (content: string) => ({ role: "user" as const, content });
const plan = (mode: Plan["mode"], ...turns: string[]) => prepare(mode, turns.map(user));
const finance = (...turns: string[]) => plan("financiality", ...turns);
const life = (...turns: string[]) => plan("lifePlanning", ...turns);
const general = (...turns: string[]) => plan("default", ...turns);
const monthly = (cents: number) => ({ cents, period: "monthly" as const });

test("integer cents, frequency conversion and rounding once after summing", () => {
  expect(cents("$1,025.07")).toBe(102507);
  expect(cents("1.5k")).toBe(150000);
  expect(cents("123.456")).toBeUndefined();
  expect(equivalent({ cents: 10000, period: "weekly" }, "monthly")).toBe(43333);
  expect(equivalent({ cents: 10000, period: "biweekly" }, "monthly")).toBe(21667);
  expect(equivalent({ cents: 10000, period: "semimonthly" }, "monthly")).toBe(20000);
  expect(expenseTotal([monthly(101), monthly(201)], "monthly")).toBe(302);
  expect(cashFlow(monthly(300), [monthly(302)], "monthly")).toBe(-2);
  expect(cashFlow(monthly(5200), [], "weekly")).toBe(1200);
  expect(savings(100, 0, 33, 3)).toEqual({ gap: 100, deposits: 4, required: 34, short: 1 });
  expect(savings(100, 0, 25).deposits).toBe(4);
  expect(savings(100, 200, 0).deposits).toBe(0);
  expect(savings(100, 0, 0).deposits).toBeUndefined();
});

test("user-only amounts, different goals, alternatives, income and ambiguous references", () => {
  const first = "I want to buy a 2021 camera. I earn 72k a year.";
  const second = "Cash target $1,500. I have $200 saved and can put aside $100 monthly.";
  const draft = finance(first);
  expect(draft.rows).toMatch(/\$6,000\/month.*average/i);
  expect(draft.rows).toMatch(/take-home pay unknown/i);
  expect(draft.rows).not.toMatch(/\$2,021|deposits/);
  expect(finance(first, second).rows).toContain("13 monthly deposits");
  expect(finance(first, second, "Actually I can only save 75.").rows).toContain("18 monthly deposits");
  expect(finance(second, "Actually, I can save $0 a month.").rows).toMatch(/no positive/i);
  expect(finance(second, "I want to buy a bicycle instead").rows).not.toContain("1,500");
  expect(finance("The target is $800 or $900.").kind).toBe("clarify");
  expect(finance("I have €500 saved and can save $100 per week.").kind).toBe("clarify");
  expect(finance("I can save $25 per paycheck").rows).toMatch(/how often/i);
  expect(finance("I am 24 years old. I want to save 15% by 2029.").rows).not.toMatch(/\$24|\$15|\$2,029/);
  expect(finance(second, "Actually 40").kind).toBe("clarify");
  expect(finance("My down payment goal is 3k, $0 saved, I can save $300 weekly.").rows).toMatch(/10 weekly deposits/);
  expect(prepare("financiality", [user("Can I save for a new lens?"), {role: "assistant", content: "Example target $400. How much can you save monthly?"}, user("$50")]).rows).not.toContain("$400");
  expect(finance("How can I save?").rows).not.toMatch(/\$|monthly deposits/);
  expect(finance("Compare $9 for 3 pens to $10 for 5 pens.").rows).toContain("B costs less per unit");
});

test("a change of contribution calls for guidance, not another capacity question", () => {
  const p = finance("I need $760, $40 saved. I can save $60 per month.", "Actually I can save $45.");
  expect(p.rows).toContain("16 monthly deposits");
  expect(assess(p, "When adjusting a deposit, record the updated amount in your savings log.").ok).toBe(true);
  expect(assess(p, "When will you update the deposit?").ok).toBe(false);
  expect(assess(p, "How much can you save").ok).toBe(false);
});

test("available time, real dates, preserved order, locked periods and no overlap", () => {
  expect(validDate("2027-02-29")).toBe(false);
  expect(validDate("2028-02-29")).toBe(true);
  const slot = (start: number, end: number) => ({ day: "monday", start, end });
  const slots = freeSlots([slot(0, 45), slot(30, 75)], [slot(30, 40)]);
  expect(slots).toEqual([slot(0, 30), slot(40, 75)]);
  const tasks = [{ name: "edit", minutes: 35, after: "write" }, { name: "write", minutes: 30 }];
  expect(schedule(tasks, slots).placed.map(x => [x.name, x.start, x.end])).toEqual([["write", 0, 30], ["edit", 40, 75]]);
  expect(schedule(tasks, [slot(0, 60)]).issue).toBe("space");
  const ask = "I have 1 hour. I need 25 minutes to read, 30 to review after reading, and 5 to pack.";
  expect(life(ask).rows).toMatch(/60 minutes required.*\nFits · 0 minutes spare/);
  expect(life(ask, "Actually I only have 35 minutes.").rows).toContain("25 minutes short");
  expect(life("Deadline is 2027-02-29").kind).toBe("clarify");
  expect(life("I have 20-40 minutes.").kind).toBe("clarify");
});

test("reject infeasible or repeated activities and respect negations", () => {
  const p = plan("wellness", "I have 8 minutes for a quiet screen-free reset. No equipment.", "I must stay seated. Give two activities.");
  expect(p.blocks).toEqual([4, 4]);
  expect(assess(p, "1. Relax your shoulders.\n2. Rest your eyes.").ok).toBe(true);
  for (const bad of ["Walk outside", "Stand up", "Lie on the floor", "Watch a video", "Play music", "Use a yoga mat", "Rest for 9 minutes"]) {
    expect(assess(p, "1. Relax your hands.\n2. " + bad).ok).toBe(false);
  }
  expect(assess(p, "1. Don't stand. Relax your jaw.\n2. Rest your eyes.").ok).toBe(true);
  expect(assess(p, "1. Rest your eyes.\n2. Rest your eyes.").ok).toBe(false);
  expect(assess(plan("wellness", "For lunch I only have rice and beans."), "Mix in butter.").ok).toBe(false);
});

test("actual deliverable, new deadline only, no ungrounded explanations or loops", () => {
  const first = "Write a two-sentence note asking the team to submit reports by noon Monday.";
  const p = general(first, "Make it one friendly sentence by 2 PM Tuesday instead.");
  expect(instruction(p)).not.toMatch(/monday|two-sentence/i);
  expect(assess(p, "Please submit your reports by 2 PM Tuesday!").ok).toBe(true);
  for (const bad of ["Please submit reports by noon Monday.", "I'll write it.", "Hi. Submit the reports by 2 PM Tuesday.", "Submit reports by 2 PM Tuesday because I am leaving."]) {
    expect(assess(p, bad).ok).toBe(false);
  }
  expect(assess(finance("I am saving up."), "I need to calculate the interest rate and the time period.").ok).toBe(false);
  expect(assess(finance("I am saving up."), "You need $25 this week.").ok).toBe(false);
  expect(assess(general("Where do I go?"), "Which city are you visiting?").ok).toBe(true);
  expect(assess(general("Help"), "Check your inbox. Check your inbox.").ok).toBe(false);
  expect(assess(general("Help"), "Start by making a list of").ok).toBe(false);
  expect(assess(general("Help"), "Help").ok).toBe(false);
  expect(instruction(general("How do I start a business?", "Explain why snow melts."))).not.toMatch(/business|customer|money|founder|revenue|profit/i);
  expect(instruction(general(...Array(18).fill("first ".repeat(130)), "Use a blue cover."))).toContain("Use a blue cover.");
});
