/**
 * Reading-velocity prefetch planner.
 *
 * Tracks dwell time per page and scroll velocity (exponential moving averages)
 * so fast page flippers widen forward speculation while slow readers settle on
 * a tight budget. Always bounded and disabled under Save-Data.
 */

export interface PrefetchPlan {
  mode: "flow" | "balanced" | "settled";
  ahead: number;
  behind: number;
}

export interface PrefetchConstraints {
  saveData?: boolean;
  constrained?: boolean;
  maxAhead?: number;
}

export class PrefetchBrain {
  private lastPage = -1;
  private lastChange = 0;
  private dwellEma = 2600;
  private velocityEma = 0;
  private transitions = 0;

  recordPage(page: number, now = performance.now()) {
    if (this.lastPage < 0) {
      this.lastPage = page;
      this.lastChange = now;
      return;
    }
    if (page === this.lastPage) return;
    const dwell = Math.max(0, now - this.lastChange);
    // Very large gaps (tab hidden / idle) should not distort the average.
    if (dwell > 0 && dwell < 30_000) {
      this.dwellEma = this.dwellEma * 0.65 + dwell * 0.35;
      this.transitions++;
    }
    this.lastPage = page;
    this.lastChange = now;
  }

  recordScroll(velocityPxPerSecond: number) {
    if (!Number.isFinite(velocityPxPerSecond)) return;
    this.velocityEma =
      this.velocityEma * 0.7 + Math.min(20_000, Math.abs(velocityPxPerSecond)) * 0.3;
  }

  recommend(now = performance.now()): PrefetchPlan {
    const dwell = Math.max(0, now - this.lastChange);
    const flowing =
      (this.transitions >= 2 && this.dwellEma < 1800) ||
      (this.transitions >= 1 && dwell > 200 && dwell < 900) ||
      this.velocityEma > 1800;
    if (flowing) return { mode: "flow", ahead: 4, behind: 0 };
    const settled =
      this.transitions >= 2 && this.dwellEma > 5200 && dwell > 5200;
    if (settled) return { mode: "settled", ahead: 2, behind: 1 };
    return { mode: "balanced", ahead: 2, behind: 1 };
  }

  reset() {
    this.lastPage = -1;
    this.lastChange = 0;
    this.dwellEma = 2600;
    this.velocityEma = 0;
    this.transitions = 0;
  }

  stats() {
    return {
      lastPage: this.lastPage,
      dwellEma: Math.round(this.dwellEma),
      velocityEma: Math.round(this.velocityEma),
      transitions: this.transitions,
    };
  }
}

/** Combine the brain plan with adaptive network/device budgets. */
export function plannedPrefetchDistance(
  adaptiveDistance: number,
  plan: PrefetchPlan,
  constraints: PrefetchConstraints = {},
) {
  if (!(adaptiveDistance > 0) || constraints.saveData) return 0;
  const cap = Math.max(1, Math.min(6, constraints.maxAhead ?? 4));
  if (constraints.constrained)
    return Math.min(cap, Math.max(1, plan.mode === "flow" ? 2 : adaptiveDistance));
  return Math.min(
    cap,
    Math.max(adaptiveDistance, plan.mode === "flow" ? plan.ahead : 0),
  );
}

export function adaptiveBehindDistance(
  adaptiveDistance: number,
  plan: PrefetchPlan,
  constraints: PrefetchConstraints = {},
) {
  if (!(adaptiveDistance > 0) || constraints.saveData) return 0;
  if (constraints.constrained) return plan.behind > 0 ? 1 : 0;
  return plan.mode === "flow" ? 0 : 1;
}
