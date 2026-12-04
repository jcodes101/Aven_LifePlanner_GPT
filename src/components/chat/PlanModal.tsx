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
import type { ExtractedGoal } from "../../types";
import { exportElementAsPng } from "../../utils/exportPlanImage";
import { GoalTimeline } from "./GoalTimeline";

type Status = "idle" | "loading" | "error" | "success";

function describeError(error: unknown): string {
  if (error instanceof GoalExtractionApiError) return error.message;
  return "Aven couldn't organize your plan right now. Please try again.";
}

export function PlanModal({
  open,
  apiMessages,
  onClose,
}: {
  open: boolean;
  apiMessages: ApiChatMessage[];
  onClose: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const planContent = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [goals, setGoals] = useState<ExtractedGoal[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [downloadError, setDownloadError] = useState("");

  const load = (signal?: AbortSignal) => {
    setStatus("loading");
    setErrorMessage("");
    extractGoals(apiMessages, { signal })
      .then((result) => {
        if (signal?.aborted) return;
        setGoals(result);
        setStatus("success");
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
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
    // apiMessages is a fresh array every render; only re-fetch when the modal
    // opens, not on every parent re-render. Retry is manual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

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
                  onClick={() => load()}
                >
                  Retry
                </button>
              </div>
            )}

            {status === "success" && (
              <>
                <div ref={planContent} className="rounded-[20px] bg-white/10 p-4">
                  <GoalTimeline goals={goals} />
                </div>
                {goals.length > 0 && (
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
                    Download plan
                  </button>
                )}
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
