/**
 * Reader failure recovery suggestions.
 *
 * Uses the shared source-health classifier to explain *why* a chapter/stream
 * failed, then proposes bounded next actions: retry the batch, check the
 * source's health, or switch to another edition/source.
 */
import { classifySourceHealth, type SourceHealthVerdict } from "../streamSearch.ts";

export type RecoveryAction =
  | "retry"
  | "batch-retry"
  | "source-health"
  | "healthy-edition"
  | "choose-source"
  | "open-source";

export interface RecoverySuggestion {
  action: RecoveryAction;
  label: string;
  detail: string;
  tone: "primary" | "secondary";
}

export interface ReaderRecoveryInput {
  error?: string;
  /** Number of pages/items that failed and can be retried together. */
  failedCount?: number;
  sourceName?: string;
  /** True when a media.url points at the original source page. */
  hasSourceUrl?: boolean;
  /** True when the title has another edition/source to try. */
  hasEditions?: boolean;
  online?: boolean;
  timedOut?: boolean;
  malformed?: boolean;
  httpStatus?: number;
}

/** Classify an error message with the same rules as the health fixture. */
export function failureVerdict(error: unknown): SourceHealthVerdict {
  if (error && typeof error === "object") {
    return classifySourceHealth(error);
  }
  const message = String(error || "");
  return classifySourceHealth({ message });
}

export function recoverySuggestions(
  input: ReaderRecoveryInput,
): RecoverySuggestion[] {
  const verdict = failureVerdict({
    message: input.error || "",
    ...(input.timedOut ? { timedOut: true } : {}),
    ...(input.malformed ? { malformed: true } : {}),
    ...(typeof input.httpStatus === "number"
      ? { httpStatus: input.httpStatus }
      : {}),
    ...(input.online === false ? { offline: true } : {}),
  });
  const source = input.sourceName ? input.sourceName + " " : "";
  const suggestions: RecoverySuggestion[] = [];
  const failed = Math.max(0, Math.floor(input.failedCount || 0));

  if (input.online === false) {
    suggestions.push({
      action: "source-health",
      label: "Check source health",
      detail: "You are offline. Downloaded chapters stay readable; reconnect to check sources.",
      tone: "secondary",
    });
  } else if (verdict.state === "healthy" && !(failed > 1)) {
    // Unknown/transient failure: retry is the most honest first action.
    suggestions.push({
      action: "retry",
      label: failed > 0 ? `Retry ${failed} failed page${failed === 1 ? "" : "s"}` : "Retry",
      detail: `${source}didn’t report an error state, so a retry may recover it.`,
      tone: "primary",
    });
  } else {
    suggestions.push({
      action: failed > 1 ? "batch-retry" : "retry",
      label:
        failed > 1
          ? `Retry all ${failed} failed pages`
          : failed === 1
            ? "Retry failed page"
            : "Retry",
      detail:
        verdict.reason === "timeout"
          ? `${source}timed out. Retrying in a moment often succeeds.`
          : verdict.reason === "rate-limited"
            ? `${source}is rate limiting requests. Give it a moment, then retry.`
            : verdict.reason === "server-error"
              ? `${source}is having server trouble. Retry, then try another source if it persists.`
              : `${source}returned an error (${verdict.reason}). Retry or switch to a healthy edition.`,
      tone: "primary",
    });
  }

  if (verdict.reason === "timeout" && failed > 1) {
    suggestions.push({
      action: "retry",
      label: "Retry",
      detail: "Retry the current chapter once before switching sources.",
      tone: "secondary",
    });
  }

  suggestions.push({
    action: "source-health",
    label: "Check source health",
    detail: `${source || "This source"} is classified as ${verdict.state} (${verdict.reason}).`,
    tone: "secondary",
  });

  if (input.hasEditions !== false) {
    suggestions.push({
      action: "healthy-edition",
      label: "Find a healthy edition",
      detail: "Search other sources and editions for the same title.",
      tone: "secondary",
    });
  }

  if (input.hasSourceUrl) {
    suggestions.push({
      action: "open-source",
      label: "Open source",
      detail: "Open the original source page in a new tab.",
      tone: "secondary",
    });
  }

  return suggestions;
}

export function recoverySummary(verdict: SourceHealthVerdict): string {
  if (verdict.state === "healthy") return "Source looks healthy";
  if (verdict.state === "degraded")
    return `Source degraded (${verdict.reason})`;
  return `Source unavailable (${verdict.reason})`;
}
