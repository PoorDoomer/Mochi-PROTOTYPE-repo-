/** Critically-dampable spring + swipe gesture math shared by touch surfaces. */

export interface SpringConfig {
  stiffness: number;
  damping: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

export const PAGE_SPRING: SpringConfig = { stiffness: 280, damping: 30 };

/** Advance a spring by `dtSeconds`; stable for frame times up to 64 ms. */
export function stepSpring(
  state: SpringState,
  target: number,
  dtSeconds: number,
  config: SpringConfig = PAGE_SPRING,
): SpringState {
  const dt = Math.max(0, Math.min(0.064, dtSeconds));
  if (dt === 0) return { ...state };
  const displacement = state.value - target;
  const force = -config.stiffness * displacement - config.damping * state.velocity;
  const velocity = state.velocity + force * dt;
  const value = state.value + velocity * dt;
  return { value, velocity };
}

/** Damp drag translation with rubber-band resistance past the viewport edge. */
export function rubberBand(delta: number, viewportWidth: number, factor = 0.55) {
  const limit = Math.max(1, viewportWidth);
  if (Math.abs(delta) <= limit) return delta;
  const overflow = delta - Math.sign(delta) * limit;
  return Math.sign(delta) * limit + overflow * factor;
}

export interface SwipeRelease {
  direction: -1 | 0 | 1;
  /** Carry-over distance for the settle animation. */
  settleOffset: number;
}

/**
 * Decide whether a horizontal swipe turns a page. Requires either a
 * distance threshold or a fast flick; combines position and velocity so the
 * gesture feels responsive before the finger reaches the far edge.
 */
export function swipeRelease(input: {
  dx: number;
  velocity: number;
  viewportWidth: number;
  direction: "rtl" | "ltr";
  threshold?: number;
}): SwipeRelease {
  const { dx, velocity, viewportWidth, direction } = input;
  const threshold = input.threshold ?? Math.min(110, Math.max(42, viewportWidth * 0.16));
  const flick = Math.abs(velocity) > 0.55;
  const shouldTurn = Math.abs(dx) >= threshold || flick;
  if (!shouldTurn || Math.abs(dx) < 12 && !flick)
    return { direction: 0, settleOffset: 0 };
  // Swipe left (dx<0) advances in LTR; swipe right advances in RTL.
  const forward = direction === "rtl" ? dx > 0 : dx < 0;
  return {
    direction: forward ? 1 : -1,
    settleOffset: Math.max(-1, Math.min(1, dx / Math.max(1, viewportWidth))),
  };
}

/** Normalize a page drag offset into [-1, 1] for edge-progress hints. */
export function swipeProgress(dx: number, viewportWidth: number) {
  return Math.max(-1, Math.min(1, dx / Math.max(1, viewportWidth)));
}
