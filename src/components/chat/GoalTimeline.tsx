import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import type { Goal, Milestone } from "../../types";
import {
  formatDueLabel,
  goalProgress,
  sortGoalsByUrgency,
  sortMilestonesByUrgency,
  urgencyFor,
} from "../../utils/goalTimeline";

const URGENCY_CLASSES: Record<ReturnType<typeof urgencyFor>, string> = {
  overdue: "text-rose-700",
  soon: "text-amber-700",
  future: "text-[rgba(53,57,74,0.72)]",
  none: "text-[rgba(53,57,74,0.5)]",
};

function MilestoneRow({
  goalId,
  milestone,
  goalIndex,
  milestoneIndex,
  prefersReducedMotion,
  onToggleMilestone,
  now,
}: {
  goalId: string;
  milestone: Milestone;
  goalIndex: number;
  milestoneIndex: number;
  prefersReducedMotion: boolean | null;
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
  now: Date;
}) {
  const urgency = urgencyFor(milestone, now);
  const label = formatDueLabel(milestone, now);

  return (
    <motion.li
      className="relative rounded-[14px] border border-white/40 bg-white/20 px-3.5 py-2.5"
      initial={{ opacity: 0, x: prefersReducedMotion ? 0 : -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: prefersReducedMotion ? 0 : 0.3,
        delay: prefersReducedMotion ? 0 : (goalIndex * 6 + milestoneIndex) * 0.04,
      }}
    >
      <div className="flex items-start gap-2.5">
        {onToggleMilestone && (
          <input
            type="checkbox"
            role="checkbox"
            aria-label={milestone.title}
            checked={milestone.done}
            onChange={() => onToggleMilestone(goalId, milestone.id)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
        )}
        <div className="min-w-0 flex-1">
          <span
            className={`m-0 block text-sm font-normal text-[rgba(33,36,51,0.9)] ${
              milestone.done ? "line-through opacity-60" : ""
            }`}
          >
            {milestone.title}
          </span>
          <time className={`m-0 block text-xs font-light ${URGENCY_CLASSES[urgency]}`}>
            {label}
          </time>
        </div>
      </div>
    </motion.li>
  );
}

export function GoalTimeline({
  goals,
  onToggleMilestone,
  now = new Date(),
}: {
  goals: Goal[];
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
  now?: Date;
}) {
  const prefersReducedMotion = useReducedMotion();
  const sortedGoals = sortGoalsByUrgency(goals, now);

  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const previouslyComplete = useRef(new Set<string>());
  const isFirstRun = useRef(true);

  useEffect(() => {
    const firstRun = isFirstRun.current;
    isFirstRun.current = false;
    for (const goal of sortedGoals) {
      const progress = goalProgress(goal);
      const isComplete = progress.total > 0 && progress.done === progress.total;
      const wasComplete = previouslyComplete.current.has(goal.id);
      if (isComplete && !wasComplete && !firstRun) {
        setJustCompletedId(goal.id);
      }
      if (isComplete) previouslyComplete.current.add(goal.id);
      else previouslyComplete.current.delete(goal.id);
    }
  }, [sortedGoals]);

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
      {sortedGoals.map((goal, goalIndex) => {
        const progress = goalProgress(goal);
        return (
          <section key={goal.id} aria-label={goal.title} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="m-0 text-lg font-normal text-[rgba(33,36,51,0.92)]">
                {goal.title}
              </h3>
              {progress.total > 0 && (
                <span className="shrink-0 text-xs font-light text-[rgba(53,57,74,0.72)]">
                  {progress.done}/{progress.total} milestones
                </span>
              )}
            </div>
            {progress.total > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full rounded-full bg-emerald-500/70"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
            )}
            {justCompletedId === goal.id && (
              <motion.p
                className="m-0 text-sm font-normal text-emerald-700"
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
                onAnimationComplete={() => {
                  if (!prefersReducedMotion) {
                    window.setTimeout(() => setJustCompletedId(null), 1800);
                  } else {
                    setJustCompletedId(null);
                  }
                }}
              >
                🎉 Goal complete!
              </motion.p>
            )}
            {goal.milestones.length === 0 ? (
              <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.72)]">
                No milestones yet.
              </p>
            ) : (
              <ol className="m-0 flex list-none flex-col gap-2 border-l border-white/50 pl-4">
                {sortMilestonesByUrgency(goal.milestones, now).map((milestone, milestoneIndex) => (
                  <MilestoneRow
                    key={milestone.id}
                    goalId={goal.id}
                    milestone={milestone}
                    goalIndex={goalIndex}
                    milestoneIndex={milestoneIndex}
                    prefersReducedMotion={prefersReducedMotion}
                    onToggleMilestone={onToggleMilestone}
                    now={now}
                  />
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}
