/**
 * Motion budget and pure layout for the feed celebrations (Direction A, D4). Every animation that
 * uses these runs on the native driver (transform and opacity only) and goes through
 * useReducedMotion(): with reduced motion each change is instant and there is no confetti.
 */

export const MOTION = {
  /** Correct option's check icon pops from this scale to 1. */
  popFrom: 0.8,
  /** Wrong pick nudges sideways twice by this much, over nudgeMs. */
  nudgePx: 4,
  nudgeMs: 160,
  /** Answer feedback rises this far while fading in, over riseMs. */
  risePx: 8,
  riseMs: 200,
  /** Header flame pulse peak scale (once, on the first answer of the day). */
  pulseTo: 1.15,
  confettiMs: 1200,
  barMs: 500,
} as const;

/** One burst never renders more views than this. */
export const CONFETTI_MAX = 14;

export interface ConfettiPiece {
  /** Horizontal start, as a fraction of the width from the centre (-0.5 .. 0.55). */
  x: number;
  color: string;
  /** Final rotation is rot * 4 degrees. */
  rot: number;
  size: number;
}

const LAYOUT: readonly Omit<ConfettiPiece, 'color'>[] = [
  { x: -0.35, rot: 30, size: 9 },
  { x: -0.2, rot: -40, size: 7 },
  { x: -0.05, rot: 20, size: 10 },
  { x: 0.1, rot: -25, size: 8 },
  { x: 0.25, rot: 45, size: 9 },
  { x: 0.4, rot: -35, size: 7 },
  { x: -0.45, rot: 60, size: 6 },
  { x: 0.5, rot: -50, size: 8 },
  { x: -0.3, rot: 15, size: 6 },
  { x: 0.15, rot: -15, size: 7 },
  { x: -0.15, rot: 55, size: 6 },
  { x: 0.35, rot: 10, size: 6 },
  { x: -0.4, rot: -60, size: 5 },
  { x: 0.55, rot: 25, size: 5 },
];

/** The burst's pieces in the given colours (cycled); no colours, no pieces. */
export function confettiPieces(colors: readonly string[]): ConfettiPiece[] {
  if (colors.length === 0) return [];
  return LAYOUT.slice(0, CONFETTI_MAX).map((p, i) => ({ ...p, color: colors[i % colors.length]! }));
}

/**
 * translateX of a full-width progress fill inside an `overflow: hidden` track, so the bar animates
 * on the native driver (a width animation cannot) and both caps stay round. Progress is clamped to
 * 0..1 (reviews can push answered past the target); an unmeasured track gives 0.
 */
export function barOffset(pct: number, width: number): number {
  if (!(width > 0)) return 0;
  const p = Number.isFinite(pct) ? Math.min(1, Math.max(0, pct)) : 0;
  return (p - 1) * width;
}
