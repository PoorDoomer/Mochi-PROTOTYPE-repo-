import { useEffect, useState } from "react";
import { api } from "../providers";

/**
 * Client-side fallback for auth entry links. Newer local servers redirect
 * /auth/signin and /auth/signout before the app loads; this keeps older local
 * servers and static previews from showing the "Unknown page" screen.
 */
export function AuthRoute({ action }: { action: "signin" | "signout" }) {
  const [message, setMessage] = useState("One little moment…");
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const raw = query.get("return_to") || "/";
    const returnTo =
      raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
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
      <span className="eyebrow">YOUR COZY COMMUNITY</span>
      <h2>
        {action === "signout" ? "Signing you out…" : "Taking you to sign in…"}
      </h2>
      <p role="status">{message}</p>
      <a className="button" href={action === "signout" ? "/" : "/local-auth"}>
        Continue
      </a>
    </section>
  );
}
