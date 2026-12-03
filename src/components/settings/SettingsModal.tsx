import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef } from "react";
import { PiXThin } from "react-icons/pi";

export type AppSettings = {
  appearance: "system" | "light" | "dark";
  textSize: "small" | "default" | "large";
  reduceMotion: boolean;
};

const APPEARANCE_OPTIONS: Array<{
  value: AppSettings["appearance"];
  label: string;
  description: string;
}> = [
  { value: "system", label: "System", description: "Follow your device" },
  { value: "light", label: "Light", description: "Soft and bright" },
  { value: "dark", label: "Dark", description: "Easy on the eyes" },
];

const TEXT_SIZE_OPTIONS: Array<{
  value: AppSettings["textSize"];
  label: string;
}> = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
];

export function SettingsModal({
  open,
  settings,
  saveError,
  onChange,
  onClose,
  onReset,
}: {
  open: boolean;
  settings: AppSettings;
  saveError: string;
  onChange: (settings: AppSettings) => void;
  onClose: () => void;
  onReset: () => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const firstOption = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) firstOption.current?.focus();
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="settings"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(44,40,72,0.16)] px-4 py-6 backdrop-blur-[6px]"
          data-testid="settings-backdrop"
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
            aria-labelledby="settings-title"
            aria-describedby="settings-description"
            className="max-h-[min(85dvh,720px)] w-full max-w-140 overflow-y-auto rounded-[28px] border border-white/50 bg-white/55 p-6 text-[rgba(33,36,51,0.92)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_24px_48px_rgba(110,104,160,0.18)] backdrop-blur-[22px] max-[760px]:p-4"
            initial={{
              opacity: 0,
              y: prefersReducedMotion ? 0 : 14,
              scale: prefersReducedMotion ? 1 : 0.98,
            }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: prefersReducedMotion ? 0 : 10,
              scale: prefersReducedMotion ? 1 : 0.98,
            }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.28,
              ease: [0.22, 0.61, 0.36, 1],
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                onClose();
              }
              if (event.key === "Tab") {
                const focusable =
                  dialog.current?.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
                  ) ?? [];
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last?.focus();
                } else if (
                  !event.shiftKey &&
                  document.activeElement === last
                ) {
                  event.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <div className="mb-6 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2
                  id="settings-title"
                  className="m-0 text-2xl font-light tracking-[-0.04em]"
                >
                  Settings
                </h2>
                <p
                  id="settings-description"
                  className="m-0 mt-1 text-sm font-light text-[rgba(53,57,74,0.72)]"
                >
                  Personalize how Aven looks and feels.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close settings"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/50 bg-white/30 text-xl hover:bg-white/50"
                onClick={onClose}
              >
                <PiXThin aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <section className="border-t border-white/50 py-5">
              <h3 className="m-0 text-base font-medium">Appearance</h3>
              <p className="mb-3 mt-1 text-sm font-light text-[rgba(53,57,74,0.72)]">
                Choose a light or dark interface.
              </p>
              <div
                className="grid grid-cols-3 gap-2"
                role="radiogroup"
                aria-label="Appearance"
              >
                {APPEARANCE_OPTIONS.map((option, index) => (
                  <button
                    key={option.value}
                    ref={index === 0 ? firstOption : undefined}
                    type="button"
                    role="radio"
                    aria-checked={settings.appearance === option.value}
                    className={`min-h-16 rounded-2xl border px-3 py-2 text-left transition-colors ${settings.appearance === option.value ? "border-violet-300/80 bg-white/60 shadow-sm" : "border-white/45 bg-white/20 hover:bg-white/40"}`}
                    onClick={() =>
                      onChange({ ...settings, appearance: option.value })
                    }
                  >
                    <span className="block text-sm font-medium">
                      {option.label}
                    </span>
                    <span className="block text-xs font-light opacity-75">
                      {option.description}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="border-t border-white/50 py-5">
              <h3 className="m-0 text-base font-medium">Text size</h3>
              <p className="mb-3 mt-1 text-sm font-light text-[rgba(53,57,74,0.72)]">
                Adjust text throughout the app.
              </p>
              <div
                className="grid grid-cols-3 gap-2"
                role="radiogroup"
                aria-label="Text size"
              >
                {TEXT_SIZE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={settings.textSize === option.value}
                    className={`min-h-11 rounded-xl border px-3 text-sm transition-colors ${settings.textSize === option.value ? "border-violet-300/80 bg-white/60 shadow-sm" : "border-white/45 bg-white/20 hover:bg-white/40"}`}
                    onClick={() =>
                      onChange({ ...settings, textSize: option.value })
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="flex items-center justify-between gap-4 border-y border-white/50 py-5">
              <div>
                <h3 className="m-0 text-base font-medium">Reduce motion</h3>
                <p className="mb-0 mt-1 text-sm font-light text-[rgba(53,57,74,0.72)]">
                  Minimize interface animations.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Reduce motion"
                aria-checked={settings.reduceMotion}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-white/60 transition-colors ${settings.reduceMotion ? "bg-violet-400/80" : "bg-white/35"}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    reduceMotion: !settings.reduceMotion,
                  })
                }
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${settings.reduceMotion ? "translate-x-5" : "translate-x-0"}`}
                />
              </button>
            </section>

            <section className="py-5">
              <h3 className="m-0 text-base font-medium">Your data</h3>
              <p className="mb-0 mt-1 text-sm font-light leading-relaxed text-[rgba(53,57,74,0.72)]">
                Recent chats are saved in this browser only. They are not
                synced to an account. Appearance and accessibility preferences
                are also stored on this device.
              </p>
            </section>

            {saveError && (
              <p className="mb-3 mt-0 text-sm text-rose-800" role="alert">
                {saveError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-white/50 pt-4">
              <button
                type="button"
                className="min-h-10 rounded-full border border-white/55 bg-white/25 px-4 text-sm hover:bg-white/45"
                onClick={onReset}
              >
                Reset preferences
              </button>
              <button
                type="button"
                className="min-h-10 rounded-full border border-white/55 bg-white/45 px-5 text-sm hover:bg-white/65"
                onClick={onClose}
              >
                Done
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
