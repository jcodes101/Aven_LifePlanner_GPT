import type { Goal } from "../types";
import { goalProgress, sortGoalsByUrgency, sortMilestonesByUrgency } from "./goalTimeline";

// Always shows the actual due date (not "Done") — the checkbox already
// conveys completion, and the date is worth keeping as a record either way.
function formatMilestoneLine(milestone: Goal["milestones"][number]): string {
  const checkbox = milestone.done ? "[x]" : "[ ]";
  const dueLabel = milestone.targetDate ? `Due ${milestone.targetDate}` : "No date set";
  return `- ${checkbox} ${milestone.title} — ${dueLabel}`;
}

// Turns saved goals into a readable Markdown document: a real plan someone
// can paste elsewhere or re-read later, not a screenshot of the UI.
export function formatPlanAsMarkdown(goals: Goal[]): string {
  if (goals.length === 0) {
    return "# Your Plan\n\nNo goals yet.";
  }

  const sections = sortGoalsByUrgency(goals).map((goal) => {
    const progress = goalProgress(goal);
    const lines = [
      `## ${goal.title}`,
      `**Starting point:** ${goal.currentStanding}`,
      `**Timeframe:** ${goal.targetTimeframe}`,
    ];
    if (progress.total > 0) {
      lines.push(`Progress: ${progress.done}/${progress.total} milestones`, "");
      lines.push(...sortMilestonesByUrgency(goal.milestones).map(formatMilestoneLine));
    } else {
      lines.push("", "No milestones yet.");
    }
    return lines.join("\n");
  });

  return `# Your Plan\n\n${sections.join("\n\n")}`;
}

// Downloads a real, readable plan document instead of a screenshot of the
// UI. Wrapped the same way exportPlanImage wraps html-to-image, so
// PlanModal never touches Blob/anchor mechanics directly.
export function downloadPlanAsMarkdown(goals: Goal[], filename: string): void {
  const blob = new Blob([formatPlanAsMarkdown(goals)], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
