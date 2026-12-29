import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { PiXThin } from "react-icons/pi";
import {
  LifePlanningApiError,
  sendLifePlanningMessage,
} from "../../services/lifePlanningApi";
import type { ChatMessage } from "../../types";
import { buildWhatIfRequests } from "../../utils/whatIf";

type ColumnState = { status: "idle" | "loading" | "done" | "error"; content: string; error: string };

const IDLE_COLUMN: ColumnState = { status: "idle", content: "", error: "" };

function describeError(error: unknown): string {
  if (error instanceof LifePlanningApiError) return error.message;
  return "Something went wrong. Please try again.";
}

function ResultColumn({ label, state }: { label: string; state: ColumnState }) {
  return (
    <div
      aria-label={`${label} result`}
      className="flex min-h-24 flex-1 flex-col gap-2 rounded-[18px] border border-white/40 bg-white/15 p-3.5"
    >
      <h3 className="m-0 text-sm font-normal text-[rgba(33,36,51,0.9)]">{label}</h3>
      {state.status === "loading" && (
        <p role="status" className="m-0 text-sm font-light text-[rgba(53,57,74,0.78)]">
          Thinking...
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="m-0 text-sm text-rose-800">
          {state.error}
        </p>
      )}
      {state.status === "done" && (
        <p className="m-0 whitespace-pre-wrap text-sm leading-[1.45] text-[rgba(35,39,54,0.9)]">
          {state.content}
        </p>
      )}
    </div>
  );
}

export function WhatIfModal({
  open,
  history,
  onClose,
}: {
  open: boolean;
  history: ChatMessage[];
  onClose: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const [optionA, setOptionA] = useState("");
  const [optionB, setOptionB] = useState("");
  const [columnA, setColumnA] = useState<ColumnState>(IDLE_COLUMN);
  const [columnB, setColumnB] = useState<ColumnState>(IDLE_COLUMN);
  const controllersRef = useRef<{ a: AbortController | null; b: AbortController | null }>({
    a: null,
    b: null,
  });

  const canCompare = optionA.trim().length > 0 && optionB.trim().length > 0;
  const isLoading = columnA.status === "loading" || columnB.status === "loading";

  const abortInFlight = () => {
    controllersRef.current.a?.abort();
    controllersRef.current.b?.abort();
    controllersRef.current = { a: null, b: null };
  };

  const handleCompare = () => {
    if (!canCompare) return;
    const { a, b } = buildWhatIfRequests(history, optionA, optionB);
    setColumnA({ status: "loading", content: "", error: "" });
    setColumnB({ status: "loading", content: "", error: "" });

    const controllerA = new AbortController();
    const controllerB = new AbortController();
    controllersRef.current = { a: controllerA, b: controllerB };

    sendLifePlanningMessage(a, { task:"compare",mode:"lifePlanning",signal: controllerA.signal })
      .then((result) => {
        if (controllerA.signal.aborted) return;
        setColumnA({ status: "done", content: result.content, error: "" });
      })
      .catch((error: unknown) => {
        if (controllerA.signal.aborted) return;
        setColumnA({ status: "error", content: "", error: describeError(error) });
      });

    sendLifePlanningMessage(b, { task:"compare",mode:"lifePlanning",signal: controllerB.signal })
      .then((result) => {
        if (controllerB.signal.aborted) return;
        setColumnB({ status: "done", content: result.content, error: "" });
      })
      .catch((error: unknown) => {
        if (controllerB.signal.aborted) return;
        setColumnB({ status: "error", content: "", error: describeError(error) });
      });
  };

  useEffect(() => {
    if (!open) {
      abortInFlight();
      // Resetting on close (not deriving state from props/state during
      // render), so this is intentionally a plain effect, not a derived
      // value.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOptionA("");
      setOptionB("");
      setColumnA(IDLE_COLUMN);
      setColumnB(IDLE_COLUMN);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      abortInFlight();
    };
  }, []);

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
          key="what-if-modal"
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
            aria-labelledby="what-if-modal-title"
            className="flex max-h-[min(80dvh,640px)] w-full min-w-0 max-w-170 flex-col gap-4 overflow-y-auto rounded-[28px] border border-white/50 bg-white/45 p-5 text-[rgba(33,36,51,0.92)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_24px_48px_rgba(110,104,160,0.18)] backdrop-blur-[22px] max-[760px]:p-4"
            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 14, scale: prefersReducedMotion ? 1 : 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: prefersReducedMotion ? 0 : 10, scale: prefersReducedMotion ? 1 : 0.98 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.28, ease: [0.22, 0.61, 0.36, 1] }}
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-start gap-3">
              <h2
                id="what-if-modal-title"
                className="m-0 flex-1 text-2xl font-light tracking-[-0.04em]"
              >
                Compare two paths
              </h2>
              <button
                type="button"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/50 bg-white/25 text-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] hover:bg-white/40"
                aria-label="Close compare paths"
                onClick={onClose}
              >
                <PiXThin aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-light text-[rgba(53,57,74,0.85)]">
                Path A
                <input
                  type="text"
                  value={optionA}
                  onChange={(event) => setOptionA(event.target.value)}
                  placeholder="e.g. Take the startup job"
                  className="min-h-10 rounded-xl border border-white/50 bg-white/30 px-3 text-sm text-[rgba(32,34,47,0.9)]"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-light text-[rgba(53,57,74,0.85)]">
                Path B
                <input
                  type="text"
                  value={optionB}
                  onChange={(event) => setOptionB(event.target.value)}
                  placeholder="e.g. Stay at my current job"
                  className="min-h-10 rounded-xl border border-white/50 bg-white/30 px-3 text-sm text-[rgba(32,34,47,0.9)]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={!canCompare || isLoading}
              onClick={handleCompare}
              className="self-start rounded-full border border-white/60 bg-white/45 px-5 py-2 text-sm font-light text-[rgba(32,34,47,0.9)] hover:bg-white/60 disabled:cursor-not-allowed disabled:opacity-55"
            >
              Compare
            </button>

            <div className="flex flex-col gap-3 sm:flex-row">
              <ResultColumn label="Path A" state={columnA} />
              <ResultColumn label="Path B" state={columnB} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
