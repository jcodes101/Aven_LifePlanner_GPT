// Opt-in local application QA. No model files, user history or remote calls.
import assert from "node:assert/strict";
const models = {
  default: "aven-general@23736307bacb3ac2610e6af10cbdf2a895e8c4ec3ace5b664a7fca15ac658ea4",
  financiality: "aven-finance@8ac851ac89ebf96e8f3c35c0a54d4b6b4c379f169d313974f79e524c66ad1653",
  lifePlanning: "aven-life@7cdfa82dd627aeb850f8058102199d536b8e75b65a98cee388cf690181301e89",
  wellness: "aven-wellness@e43dbc6bd8b649ef28070cec6ef6e5d391a20cf23e9e53afa10bca1b7bfab804"
};
const disabled = process.argv.includes("--off");
const counts = {first: 0, repaired: 0, "app-only": 0, failed: 0, uninstrumented: 0, legacy: 0};
const cases = [
  ["financiality",
    ["I want to save up to buy a 2022 piano. I earn 72k a year.", /\$6,000\/month/, /take-home pay unknown/i, /cash target or down payment/i, /set aside each month/i],
    ["Cash target $7,500. I have $1,500 saved and can put aside $500 monthly.", /\$6,000 remaining/, /12 monthly deposits/],
    ["Actually I can only save 375.", /\$6,000 remaining/, /16 monthly deposits/]],
  ["lifePlanning",
    ["I have 70 minutes before a meeting. I need 25 minutes to outline a talk, 30 to rehearse after outlining, and 10 to send my slides. Does it fit?", /65 minutes required/, /5 minutes spare/, /outline[\s\S]*rehearse[\s\S]*send/],
    ["The meeting moved earlier. I only have 50 minutes.", /15 minutes short/, /defer|reschedule/i, /25 min[\s\S]*30 min[\s\S]*10 min/]],
  ["wellness",
    ["I have 9 minutes between online classes. Suggest a quiet screen-free reset with no equipment.", /Total · 9 minutes/],
    ["Actually I have 6 minutes and can't leave my chair. Give me exactly three activities.", /stay seated/, /Total · 6 minutes/, /1\. 2 min[\s\S]*2\. 2 min[\s\S]*3\. 2 min/]],
  ["default",
    ["Write a two-sentence note asking my project group to send their slides by noon Friday. Don't give a reason.", /slides by noon Friday/i],
    ["Make it one friendly sentence and move the deadline to 4 PM Thursday.", /slides by 4 PM Thursday/i]],
  ["financiality",
    ["I am saving for a kiln. My all-in target is $1,840, $240 saved and I can save $80 weekly.", /\$1,600 remaining/, /20 weekly deposits/],
    ["Actually I can only put aside $50 a week.", /32 weekly deposits/]],
  ["lifePlanning",
    ["I want to explore a writing career with no budget. Give a specific first assignment and a way to check it.", /writ/i, /check/i],
    ["I can work only offline. What can I do on paper?", /writ/i, /check/i]],
  ["wellness",
    ["I have 8 minutes to wind down before bed. Two quiet seated activities please, no audio.", /Total · 8 minutes/, /2\. 4 min/],
    ["Actually I only have 4 minutes, still two activities.", /Total · 4 minutes/, /2\. 2 min/]],
  ["default",
    ["I'm a student. How can I test demand for a small weekend service with a $35 cap?", /\$35 cap/, /revenue.*profit/i, /count.*slot/i, /repl/i],
    ["Actually I can't spend anything. How can I do it for free?", /\$0 cap/, /repl/i],
    ["Explain why leaves change color in autumn.", /chlorophyll|pigment/i]],
];
let rejected = 0;
for (const [id, [mode, ...turns]] of cases.entries()) {
  if (disabled && id >= 4) break;
  const messages = [];
  for (const [index, [content, ...checks]] of turns.entries()) {
    const start = Date.now();
    messages.push({role: "user", content});
    let outcome;
    try {
      const r = await fetch("http://127.0.0.1:5174/api/chat/life-planning", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(195000),
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({mode, messages, ...(id >= 4 ? {thinkingLevel: "high"} : {})})
      });
      const data = await r.json();
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("x-aven-stage1"), disabled ? "0" : "1");
      assert.ok(r.headers.get("x-aven-prompt-version"));
      assert.equal(data.provider, "local");
      assert.equal(data.model, models[mode]);
      assert.equal(data.message.role, "assistant");
      const text = data.message.content.trim();
      assert.ok(text);
      outcome = disabled ? "legacy" : r.headers.get("x-aven-outcome") ?? (text.startsWith("App only") ? "app-only" : "uninstrumented");
      console.log(mode, index + 1, outcome, r.headers.get("x-aven-attempts") ?? "-", Date.now() - start + "ms", "\n" + text);
      if (!disabled) {
        assert.doesNotMatch(text, /App only|User request|Earlier user goal|Current constraints|App figures|Correction —/i);
        for (const check of checks) assert.match(text, check);
        if (id === 3) {
          assert.equal(text.match(/[.!?]+/g)?.length, 2 - index);
          assert.doesNotMatch(text, /because|reason|due to|so that/i);
          if (index) assert.doesNotMatch(text, /friday|noon/i);
        }
        if (mode === "wellness") assert.doesNotMatch(text, /walk|stand up|jump|music|phone|video|equipment|podcast/i);
        if (id === 7 && index === 2) assert.doesNotMatch(text, /business|profit|sales|founder|customer/i);
      }
      counts[outcome]++;
      messages.push(data.message);
      if (disabled) break;
    } catch (error) {
      counts[outcome === "app-only" ? "app-only" : "failed"]++;
      rejected++;
      console.error("Rejected", id, index, error.message);
      break;
    }
  }
}
console.log(counts);
if (rejected) process.exitCode = 1;
