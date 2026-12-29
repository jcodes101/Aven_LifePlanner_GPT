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

const EDIT_BUTTON_CLASS =
  "rounded-full border border-white/50 bg-white/30 px-2 py-0.5 text-xs font-light text-[rgba(53,57,74,0.78)] hover:bg-white/50";

// Click-to-edit text: shows a span by default; clicking (or the caller's own
// trigger) swaps in an input that commits on blur/Enter and cancels on Escape.
function EditableText({
  value,
  editing,
  onStartEdit,
  onCommit,
  onCancel,
  className,
  inputLabel,
}: {
  value: string;
  editing: boolean;
  onStartEdit: () => void;
  onCommit: (next: string) => void;
  onCancel: () => void;
  className?: string;
  inputLabel: string;
}) {
  const [draft, setDraft] = useState(value);

  const [previousValue, setPreviousValue] = useState(value);
  if (previousValue !== value) {
    setPreviousValue(value);
    setDraft(value);
  }

  if (!editing) {
    return (
      <span className={className} onClick={() => { setDraft(value); onStartEdit(); }}>
        {value}
      </span>
    );
  }

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) onCommit(trimmed);
    else onCancel();
  };

  return (
    <input
      aria-label={inputLabel}
      className={`${className ?? ""} rounded border border-white/60 bg-white/70 px-1`}
      value={draft}
      autoFocus
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    />
  );
}

function AddItemForm({
  label,
  fieldLabel,
  saveLabel,
  onAdd,
}: {
  label: string;
  fieldLabel: string;
  saveLabel: string;
  onAdd: (title: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");

  if (!adding) {
    return (
      <button
        type="button"
        className={EDIT_BUTTON_CLASS}
        onClick={() => setAdding(true)}
      >
        {label}
      </button>
    );
  }

  const save = () => {
    const trimmed = title.trim();
    if (trimmed) onAdd(trimmed);
    setTitle("");
    setAdding(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label={fieldLabel}
        autoFocus
        className="rounded border border-white/60 bg-white/70 px-2 py-1 text-sm"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            event.stopPropagation();
            setAdding(false);
            setTitle("");
          }
        }}
      />
      <button type="button" className={EDIT_BUTTON_CLASS} onClick={save}>
        {saveLabel}
      </button>
    </div>
  );
}

function MilestoneRow({
  goalId,
  milestone,
  goalIndex,
  milestoneIndex,
  prefersReducedMotion,
  onToggleMilestone,
  onUpdateMilestone,
  onDeleteMilestone,
  now,
}: {
  goalId: string;
  milestone: Milestone;
  goalIndex: number;
  milestoneIndex: number;
  prefersReducedMotion: boolean | null;
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
  onUpdateMilestone?: (
    goalId: string,
    milestoneId: string,
    patch: Partial<Pick<Milestone, "title" | "targetDate">>,
  ) => void;
  onDeleteMilestone?: (goalId: string, milestoneId: string) => void;
  now: Date;
}) {
  const urgency = urgencyFor(milestone, now);
  const label = formatDueLabel(milestone, now);
  const [editingTitle, setEditingTitle] = useState(false);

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
          {onUpdateMilestone ? (
            <EditableText
              value={milestone.title}
              editing={editingTitle}
              onStartEdit={() => setEditingTitle(true)}
              onCommit={(next) => {
                setEditingTitle(false);
                onUpdateMilestone(goalId, milestone.id, { title: next });
              }}
              onCancel={() => setEditingTitle(false)}
              inputLabel={`Edit milestone title: ${milestone.title}`}
              className={`m-0 block text-sm font-normal text-[rgba(33,36,51,0.9)] ${
                milestone.done ? "line-through opacity-60" : ""
              }`}
            />
          ) : (
            <span
              className={`m-0 block text-sm font-normal text-[rgba(33,36,51,0.9)] ${
                milestone.done ? "line-through opacity-60" : ""
              }`}
            >
              {milestone.title}
            </span>
          )}
          <time className={`m-0 block text-xs font-light ${URGENCY_CLASSES[urgency]}`}>
            {label}
          </time>
        </div>
        {onUpdateMilestone && !editingTitle && (
          <button
            type="button"
            aria-label={`Edit milestone: ${milestone.title}`}
            className={EDIT_BUTTON_CLASS}
            onClick={() => setEditingTitle(true)}
          >
            Edit
          </button>
        )}
        {onDeleteMilestone && (
          <button
            type="button"
            aria-label={`Delete milestone: ${milestone.title}`}
            className="shrink-0 rounded-full px-1.5 text-sm text-rose-700 hover:bg-rose-100/60"
            onClick={() => onDeleteMilestone(goalId, milestone.id)}
          >
            ×
          </button>
        )}
      </div>
    </motion.li>
  );
}

export function GoalTimeline({
  goals,
  onToggleMilestone,
  onUpdateGoal,
  onDeleteGoal,
  onAddMilestone,
  onUpdateMilestone,
  onDeleteMilestone,
  onAddGoal,
  now = new Date(),
}: {
  goals: Goal[];
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
  onUpdateGoal?: (
    goalId: string,
    patch: Partial<Pick<Goal, "title" | "currentStanding" | "targetTimeframe">>,
  ) => void;
  onDeleteGoal?: (goalId: string) => void;
  onAddMilestone?: (goalId: string, title: string) => void;
  onUpdateMilestone?: (
    goalId: string,
    milestoneId: string,
    patch: Partial<Pick<Milestone, "title" | "targetDate">>,
  ) => void;
  onDeleteMilestone?: (goalId: string, milestoneId: string) => void;
  onAddGoal?: (title: string) => void;
  now?: Date;
}) {
  const prefersReducedMotion = useReducedMotion();
  const sortedGoals = sortGoalsByUrgency(goals, now);

  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<{
    goalId: string;
    field: "title" | "currentStanding" | "targetTimeframe";
  } | null>(null);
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

  useEffect(() => {
    if (justCompletedId === null) return;
    const timer = window.setTimeout(() => setJustCompletedId(null), prefersReducedMotion ? 1800 : 2100);
    return () => window.clearTimeout(timer);
  }, [justCompletedId, prefersReducedMotion]);

  if (goals.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
          Keep chatting with Aven about a specific goal, then check back here to
          see it mapped out.
        </p>
        {onAddGoal && (
          <AddItemForm
            label="Add a goal"
            fieldLabel="New goal title"
            saveLabel="Save new goal"
            onAdd={onAddGoal}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6" data-testid="goal-timeline">
      {sortedGoals.map((goal, goalIndex) => {
        const progress = goalProgress(goal);
        const editingTitle = editingField?.goalId === goal.id && editingField.field === "title";
        const editingStanding =
          editingField?.goalId === goal.id && editingField.field === "currentStanding";
        const editingTimeframe =
          editingField?.goalId === goal.id && editingField.field === "targetTimeframe";

        return (
          <section key={goal.id} aria-label={goal.title} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {onUpdateGoal ? (
                  <EditableText
                    value={goal.title}
                    editing={editingTitle}
                    onStartEdit={() => setEditingField({ goalId: goal.id, field: "title" })}
                    onCommit={(next) => {
                      setEditingField(null);
                      onUpdateGoal(goal.id, { title: next });
                    }}
                    onCancel={() => setEditingField(null)}
                    inputLabel={`Edit goal title: ${goal.title}`}
                    className="m-0 text-lg font-normal text-[rgba(33,36,51,0.92)]"
                  />
                ) : (
                  <h3 className="m-0 text-lg font-normal text-[rgba(33,36,51,0.92)]">
                    {goal.title}
                  </h3>
                )}
                {onUpdateGoal && !editingTitle && (
                  <button
                    type="button"
                    aria-label="Edit goal title"
                    className={EDIT_BUTTON_CLASS}
                    onClick={() => setEditingField({ goalId: goal.id, field: "title" })}
                  >
                    Edit
                  </button>
                )}
                {onDeleteGoal && (
                  <button
                    type="button"
                    aria-label={`Delete goal: ${goal.title}`}
                    className="shrink-0 rounded-full px-2 text-sm text-rose-700 hover:bg-rose-100/60"
                    onClick={() => onDeleteGoal(goal.id)}
                  >
                    ×
                  </button>
                )}
              </div>
              {progress.total > 0 && (
                <span className="shrink-0 text-xs font-light text-[rgba(53,57,74,0.72)]">
                  {progress.done}/{progress.total} milestones
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1 text-xs font-light text-[rgba(53,57,74,0.78)]">
              <div className="flex items-center gap-2">
                <span className="shrink-0 font-normal">Starting point:</span>
                {onUpdateGoal ? (
                  <EditableText
                    value={goal.currentStanding}
                    editing={editingStanding}
                    onStartEdit={() => setEditingField({ goalId: goal.id, field: "currentStanding" })}
                    onCommit={(next) => {
                      setEditingField(null);
                      onUpdateGoal(goal.id, { currentStanding: next });
                    }}
                    onCancel={() => setEditingField(null)}
                    inputLabel="Edit starting point"
                    className="min-w-0 flex-1"
                  />
                ) : (
                  <span className="min-w-0 flex-1">{goal.currentStanding}</span>
                )}
                {onUpdateGoal && !editingStanding && (
                  <button
                    type="button"
                    aria-label="Edit starting point"
                    className={EDIT_BUTTON_CLASS}
                    onClick={() => setEditingField({ goalId: goal.id, field: "currentStanding" })}
                  >
                    Edit
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="shrink-0 font-normal">Timeframe:</span>
                {onUpdateGoal ? (
                  <EditableText
                    value={goal.targetTimeframe}
                    editing={editingTimeframe}
                    onStartEdit={() => setEditingField({ goalId: goal.id, field: "targetTimeframe" })}
                    onCommit={(next) => {
                      setEditingField(null);
                      onUpdateGoal(goal.id, { targetTimeframe: next });
                    }}
                    onCancel={() => setEditingField(null)}
                    inputLabel="Edit timeframe"
                    className="min-w-0 flex-1"
                  />
                ) : (
                  <span className="min-w-0 flex-1">{goal.targetTimeframe}</span>
                )}
                {onUpdateGoal && !editingTimeframe && (
                  <button
                    type="button"
                    aria-label="Edit timeframe"
                    className={EDIT_BUTTON_CLASS}
                    onClick={() => setEditingField({ goalId: goal.id, field: "targetTimeframe" })}
                  >
                    Edit
                  </button>
                )}
              </div>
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
                    onUpdateMilestone={onUpdateMilestone}
                    onDeleteMilestone={onDeleteMilestone}
                    now={now}
                  />
                ))}
              </ol>
            )}
            {onAddMilestone && (
              <AddItemForm
                label="Add milestone"
                fieldLabel="New milestone title"
                saveLabel="Save new milestone"
                onAdd={(title) => onAddMilestone(goal.id, title)}
              />
            )}
          </section>
        );
      })}
      {onAddGoal && (
        <AddItemForm
          label="Add a goal"
          fieldLabel="New goal title"
          saveLabel="Save new goal"
          onAdd={onAddGoal}
        />
      )}
    </div>
  );
}
