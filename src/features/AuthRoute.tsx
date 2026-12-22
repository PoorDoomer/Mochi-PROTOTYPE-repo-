import { useEffect, useState } from "react";
import { api } from "../providers";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";

function safeReturnTo(raw: string | null, fallback: string) {
  if (
    !raw ||
    raw.length > 500 ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/.test(raw)
  )
    return fallback;
  try {
    const resolved = new URL(raw, location.origin);
    return resolved.origin === location.origin
      ? resolved.pathname + resolved.search + resolved.hash
      : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Client-side fallback for auth entry links. Newer local servers redirect
 * /auth/signin and /auth/signout before the app loads; this keeps older local
 * servers and static previews from showing the "Unknown page" screen.
 */
export function AuthRoute({ action }: { action: "signin" | "signout" }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const [message, setMessage] = useState(t("One little moment…"));
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const returnTo = safeReturnTo(query.get("return_to"), "/");
    let cancelled = false;
    const go = (url: string) => {
      if (!cancelled) location.replace(url);
    };
    if (action === "signout") {
      api("/local-auth/logout", { method: "POST", body: "{}" })
        .catch(() => {})
        .finally(() => go(returnTo));
      return () => {
        cancelled = true;
      };
    }
    const target = "/local-auth?return_to=" + encodeURIComponent(returnTo);
    api<{ mode?: string }>("/local-auth/status")
      .then((status) => {
        if (status.mode === "identity")
          go(
            "/api/auth/identity/login?return_to=" +
              encodeURIComponent(returnTo),
          );
        else go(target);
      })
      .catch(() => {
        if (!cancelled) setMessage("Opening the sign-in page…");
        go(target);
      });
    return () => {
      cancelled = true;
    };
  }, [action]);
  return (
    <section className="settings-section auth-card">
      <span className="eyebrow">{t("YOUR COZY COMMUNITY")}</span>
      <h2>
        {action === "signout"
          ? t("Signing you out…")
          : t("Taking you to sign in…")}
      </h2>
      <p role="status">{message}</p>
      <a className="button" href={action === "signout" ? "/" : "/local-auth"}>
        {t("Continue")}
      </a>
    </section>
  );
}
