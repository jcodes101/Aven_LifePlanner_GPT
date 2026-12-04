import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { PiXThin } from "react-icons/pi";
import { GoalExtractionApiError, extractGoals } from "../../services/goalExtractionApi";
import type { ApiChatMessage } from "../../services/lifePlanningApi";
import type { Goal, Milestone } from "../../types";
import { toPersistedGoal } from "../../utils/goals";
import { exportElementAsPng } from "../../utils/exportPlanImage";
import { downloadPlanAsMarkdown } from "../../utils/exportPlanText";
import { GoalTimeline } from "./GoalTimeline";

type Status = "idle" | "loading" | "error" | "success";

function describeError(error: unknown): string {
  if (error instanceof GoalExtractionApiError) return error.message;
  return "Aven couldn't organize your plan right now. Please try again.";
}

export function PlanModal({
  open,
  conversationId,
  apiMessages,
  savedGoals,
  onExtracted,
  onToggleMilestone,
  onUpdateGoal,
  onDeleteGoal,
  onAddMilestone,
  onUpdateMilestone,
  onDeleteMilestone,
  onAddGoal,
  onClose,
}: {
  open: boolean;
  conversationId: string | null;
  apiMessages: ApiChatMessage[];
  savedGoals: Goal[];
  onExtracted: (goals: Goal[]) => void;
  onToggleMilestone: (goalId: string, milestoneId: string) => void;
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
  onAddGoal?: (conversationId: string, title: string) => void;
  onClose: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const planContent = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [downloadError, setDownloadError] = useState("");
  // Ids from the most recent local extraction that haven't yet shown up in
  // the live `savedGoals` prop (the parent re-renders with them once
  // `onExtracted` -> saveGoals finishes, but that isn't synchronous). Until
  // then we keep rendering the local `goals` snapshot instead of stale
  // savedGoals.
  const pendingExtractionIds = useRef<string[] | null>(null);

  const extract = (signal?: AbortSignal) => {
    setStatus("loading");
    setErrorMessage("");
    extractGoals(apiMessages, { signal })
      .then((result) => {
        if (signal?.aborted) return;
        const now = new Date().toISOString();
        const converted = result.map((goal) => toPersistedGoal(goal, conversationId ?? "", now));
        setGoals(converted);
        setStatus("success");
        pendingExtractionIds.current = converted.map((goal) => goal.id);
        onExtracted(converted);
      })
      .catch((error: unknown) => {
        if (signal?.aborted) return;
        setErrorMessage(describeError(error));
        setStatus("error");
      });
  };

  useEffect(() => {
    if (!open) {
      setStatus("idle");
      return;
    }
    // PlanModal is mounted once per app session with no `key`, so refs
    // persist across conversation switches. Reset the "which extraction is
    // local-only" tracking whenever the modal opens, so a stale id from a
    // previous conversation's extraction can never suppress live updates
    // for a different conversation's saved goals.
    pendingExtractionIds.current = null;
    if (savedGoals.length > 0) {
      setGoals(savedGoals);
      setStatus("success");
      return;
    }
    const controller = new AbortController();
    extract(controller.signal);
    return () => controller.abort();
    // apiMessages/savedGoals are fresh references every render; only re-run
    // when the modal opens. Re-extraction is manual (the Re-extract button).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  // While the modal is open and showing saved goals, reflect live updates
  // from the goal store (e.g. a milestone toggle) instead of the stale
  // snapshot captured when the modal opened. The local `goals` state still
  // matters right after a fresh extraction (before the parent has
  // re-rendered with the new savedGoals) and when there's no
  // conversationId yet, so nothing can be saved to the store.
  const extractionReflectedInSavedGoals =
    pendingExtractionIds.current === null ||
    pendingExtractionIds.current.every((id) => savedGoals.some((goal) => goal.id === id));
  const displayedGoals =
    status === "success" && savedGoals.length > 0 && extractionReflectedInSavedGoals
      ? savedGoals
      : goals;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="plan-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(44,40,72,0.16)] px-4 py-6 backdrop-blur-[6px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-modal-title"
            className="flex max-h-[min(80dvh,640px)] w-full min-w-0 max-w-135 flex-col gap-4 overflow-y-auto rounded-[28px] border border-white/50 bg-white/45 p-5 text-[rgba(33,36,51,0.92)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_24px_48px_rgba(110,104,160,0.18)] backdrop-blur-[22px] max-[760px]:p-4"
            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 14, scale: prefersReducedMotion ? 1 : 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: prefersReducedMotion ? 0 : 10, scale: prefersReducedMotion ? 1 : 0.98 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.28, ease: [0.22, 0.61, 0.36, 1] }}
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-start gap-3">
              <h2
                id="plan-modal-title"
                className="m-0 flex-1 text-2xl font-light tracking-[-0.04em]"
              >
                Your plan
              </h2>
              <button
                ref={closeButton}
                type="button"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/50 bg-white/25 text-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] hover:bg-white/40"
                aria-label="Close plan"
                onClick={onClose}
              >
                <PiXThin aria-hidden="true" />
              </button>
            </div>

            {status === "loading" && (
              <p role="status" className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
                Organizing your plan...
              </p>
            )}

            {status === "error" && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-[18px] border border-rose-200/70 bg-rose-50/40 px-4 py-3 text-sm text-rose-900"
              >
                <p className="m-0 min-w-0 flex-1">{errorMessage}</p>
                <button
                  type="button"
                  className="min-h-9 rounded-full border border-white/60 bg-white/45 px-4 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                  onClick={() => extract()}
                >
                  Retry
                </button>
              </div>
            )}

            {status === "success" && (
              <>
                <div ref={planContent} className="rounded-[20px] bg-white/10 p-4">
                  <GoalTimeline
                    goals={displayedGoals}
                    onToggleMilestone={onToggleMilestone}
                    onUpdateGoal={onUpdateGoal}
                    onDeleteGoal={onDeleteGoal}
                    onAddMilestone={onAddMilestone}
                    onUpdateMilestone={onUpdateMilestone}
                    onDeleteMilestone={onDeleteMilestone}
                    onAddGoal={
                      onAddGoal && conversationId
                        ? (title) => onAddGoal(conversationId, title)
                        : undefined
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-3">
                  {displayedGoals.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="self-start rounded-full border border-white/60 bg-white/45 px-4 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                        onClick={() => {
                          setDownloadError("");
                          downloadPlanAsMarkdown(displayedGoals, "aven-plan.md");
                        }}
                      >
                        Download plan
                      </button>
                      <button
                        type="button"
                        className="self-start rounded-full border border-white/60 bg-white/45 px-4 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                        onClick={() => {
                          setDownloadError("");
                          if (!planContent.current) return;
                          exportElementAsPng(planContent.current, "aven-plan.png").catch(() => {
                            setDownloadError("Couldn't save the image. Please try again.");
                          });
                        }}
                      >
                        Download as image
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="self-start rounded-full border border-white/60 bg-white/45 px-4 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60"
                    onClick={() => extract()}
                  >
                    Re-extract
                  </button>
                </div>
                {downloadError && (
                  <p role="alert" className="m-0 text-sm text-rose-800">
                    {downloadError}
                  </p>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
