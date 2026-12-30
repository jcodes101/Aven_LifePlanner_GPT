import type { Easing } from "framer-motion";

export type LoopTransition =
  | { duration: number }
  | { duration: number; repeat: number; ease: Easing };

// Animating blur/filter across a full-viewport layer, forever, is one of
// the most expensive things a browser repaints every frame. A user's
// reduced-motion preference and the tab being backgrounded should both stop
// it outright, not just make it invisible while it keeps burning CPU.
export function backgroundLoopTransition(
  durationSeconds: number,
  { reducedMotion, paused }: { reducedMotion: boolean; paused: boolean },
): LoopTransition {
  if (reducedMotion || paused) return { duration: 0 };
  return { duration: durationSeconds, repeat: Infinity, ease: "easeInOut" };
}
