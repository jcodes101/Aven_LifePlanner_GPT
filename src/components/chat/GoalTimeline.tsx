import { motion, useReducedMotion } from "framer-motion";
import type { ExtractedGoal } from "../../types";

function formatTargetDate(targetDate: string | null): string {
  if (!targetDate) return "No date set";
  const date = new Date(`${targetDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "No date set";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function GoalTimeline({ goals }: { goals: ExtractedGoal[] }) {
  const prefersReducedMotion = useReducedMotion();

  if (goals.length === 0) {
    return (
      <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
        Keep chatting with Aven about a specific goal, then check back here to
        see it mapped out.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6" data-testid="goal-timeline">
      {goals.map((goal, goalIndex) => (
        <section key={goal.id} aria-label={goal.title} className="flex flex-col gap-3">
          <h3 className="m-0 text-lg font-normal text-[rgba(33,36,51,0.92)]">
            {goal.title}
          </h3>
          {goal.milestones.length === 0 ? (
            <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.72)]">
              No milestones yet.
            </p>
          ) : (
            <ol className="m-0 flex list-none flex-col gap-2 border-l border-white/50 pl-4">
              {goal.milestones.map((milestone, milestoneIndex) => (
                <motion.li
                  key={milestone.id}
                  className="relative rounded-[14px] border border-white/40 bg-white/20 px-3.5 py-2.5"
                  initial={{ opacity: 0, x: prefersReducedMotion ? 0 : -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.3,
                    delay: prefersReducedMotion
                      ? 0
                      : (goalIndex * goal.milestones.length + milestoneIndex) * 0.04,
                  }}
                >
                  <span className="m-0 block text-sm font-normal text-[rgba(33,36,51,0.9)]">
                    {milestone.title}
                  </span>
                  <time className="m-0 block text-xs font-light text-[rgba(53,57,74,0.72)]">
                    {formatTargetDate(milestone.targetDate)}
                  </time>
                </motion.li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}
