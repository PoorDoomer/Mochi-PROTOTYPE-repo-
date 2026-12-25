/**
 * Reader failure recovery suggestions.
 *
 * Uses the shared source-health classifier to explain *why* a chapter/stream
 * failed, then proposes bounded next actions: retry the batch, check the
 * source's health, or switch to another edition/source.
 */
import { translator } from "../i18n.ts";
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
  /** Optional interface language for localizing suggestion text. */
  language?: string;
}

type RecoveryTranslator = (
  text: string,
  vars?: Record<string, string | number>,
) => string;

function savedLanguage(): string | undefined {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("mochi.preferences");
      if (raw) {
        const parsed = JSON.parse(raw) as { language?: unknown };
        if (typeof parsed.language === "string") return parsed.language;
      }
    } catch {}
  }
  try {
    if (
      typeof document !== "undefined" &&
      typeof document.documentElement?.lang === "string" &&
      document.documentElement.lang
    )
      return document.documentElement.lang;
  } catch {}
  return undefined;
}

function resolveTranslator(language?: unknown): RecoveryTranslator {
  if (typeof language === "function")
    return language as RecoveryTranslator;
  return translator(language ?? savedLanguage());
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
  language?: unknown,
): RecoverySuggestion[] {
  const t = resolveTranslator(input.language ?? language);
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
      label: t("Check source health"),
      detail: t(
        "You are offline. Downloaded chapters stay readable; reconnect to check sources.",
      ),
      tone: "secondary",
    });
  } else if (verdict.state === "healthy" && !(failed > 1)) {
    // Unknown/transient failure: retry is the most honest first action.
    suggestions.push({
      action: "retry",
      label:
        failed > 0
          ? failed === 1
            ? t("Retry {count} failed page", { count: failed })
            : t("Retry {count} failed pages", { count: failed })
          : t("Retry"),
      detail: t(
        "{source}didn’t report an error state, so a retry may recover it.",
        { source },
      ),
      tone: "primary",
    });
  } else {
    suggestions.push({
      action: failed > 1 ? "batch-retry" : "retry",
      label:
        failed > 1
          ? t("Retry all {count} failed pages", { count: failed })
          : failed === 1
            ? t("Retry failed page")
            : t("Retry"),
      detail:
        verdict.reason === "timeout"
          ? t("{source}timed out. Retrying in a moment often succeeds.", {
              source,
            })
          : verdict.reason === "rate-limited"
            ? t(
                "{source}is rate limiting requests. Give it a moment, then retry.",
                { source },
              )
            : verdict.reason === "server-error"
              ? t(
                  "{source}is having server trouble. Retry, then try another source if it persists.",
                  { source },
                )
              : t(
                  "{source}returned an error ({reason}). Retry or switch to a healthy edition.",
                  { source, reason: verdict.reason },
                ),
      tone: "primary",
    });
  }

  if (verdict.reason === "timeout" && failed > 1) {
    suggestions.push({
      action: "retry",
      label: t("Retry"),
      detail: t("Retry the current chapter once before switching sources."),
      tone: "secondary",
    });
  }

  suggestions.push({
    action: "source-health",
    label: t("Check source health"),
    detail: t("{source} is classified as {state} ({reason}).", {
      source: source || t("This source"),
      state: verdict.state,
      reason: verdict.reason,
    }),
    tone: "secondary",
  });

  if (input.hasEditions !== false) {
    suggestions.push({
      action: "healthy-edition",
      label: t("Find a healthy edition"),
      detail: t("Search other sources and editions for the same title."),
      tone: "secondary",
    });
  }

  if (input.hasSourceUrl) {
    suggestions.push({
      action: "open-source",
      label: t("Open source"),
      detail: t("Open the original source page in a new tab."),
      tone: "secondary",
    });
  }

  return suggestions;
}

export function recoverySummary(
  verdict: SourceHealthVerdict,
  language?: unknown,
): string {
  const t = resolveTranslator(language);
  if (verdict.state === "healthy") return t("Source looks healthy");
  if (verdict.state === "degraded")
    return t("Source degraded ({reason})", { reason: verdict.reason });
  return t("Source unavailable ({reason})", { reason: verdict.reason });
}
