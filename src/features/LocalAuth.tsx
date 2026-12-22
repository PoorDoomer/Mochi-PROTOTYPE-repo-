import { useEffect, useState } from "react";
import { api } from "../providers";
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
export function LocalAuth() {
  const [configured, setConfigured] = useState<boolean | null>(null),
    [identityMode, setIdentityMode] = useState(false),
    [inviteRequired, setInviteRequired] = useState(false),
    [registrationEnabled, setRegistrationEnabled] = useState(true),
    [mode, setMode] = useState("login"),
    [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [invite, setInvite] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const query = new URLSearchParams(location.search);
  const returnTo = safeReturnTo(query.get("return_to"), "/community");
  useEffect(() => {
    if (query.get("error") === "identity")
      setError("Sign-in could not be completed. Please try again.");
    if (query.has("signout"))
      api("/local-auth/logout", { method: "POST", body: "{}" })
        .then(() => location.assign("/"))
        .catch((e) =>
          setError((e as Error).message || "Could not sign out right now."),
        );
    else
      api<{
        configured: boolean;
        mode?: string;
        inviteRequired?: boolean;
        registrationEnabled?: boolean;
      }>("/local-auth/status")
        .then((r) => {
          if (r.mode === "identity") {
            setIdentityMode(true);
            setConfigured(true);
            return;
          }
          setConfigured(r.configured);
          setInviteRequired(!!r.inviteRequired);
          setRegistrationEnabled(r.registrationEnabled !== false);
          if (!r.configured) setMode("setup");
        })
        .catch(() =>
          setError(
            "Local account setup is available in Mochi Desktop or the local server.",
          ),
        );
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/local-auth/" + mode, {
        method: "POST",
        body: JSON.stringify({
          email,
          name,
          password,
          setupCode: code,
          inviteCode: invite,
        }),
      });
      location.assign(returnTo);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (identityMode)
    return (
      <section className="settings-section auth-card">
        <span className="eyebrow">YOUR COZY COMMUNITY</span>
        <h2>Continue with Mochi Identity</h2>
        <p>
          This community uses Mochi's dedicated secure identity service for
          sign-in. Your library always stays yours, account or not.
        </p>
        <a
          className="button primary"
          href={"/auth/signin?return_to=" + encodeURIComponent(returnTo)}
          target="_top"
        >
          Sign in with Mochi Identity
        </a>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
      </section>
    );
  return (
    <section className="settings-section auth-card">
      <span className="eyebrow">YOUR COZY COMMUNITY</span>
      <h2>
        {mode === "setup"
          ? "Make yourself the Mochi owner"
          : mode === "register"
            ? "A little hello to the community"
            : "Welcome back, friend"}
      </h2>
      <p>
        Your library works as a guest. Sign in to join the community, comment,
        and keep your reading in sync across devices.
      </p>
      {configured !== null && (
        <form onSubmit={submit}>
          {mode !== "login" && (
            <label className="field-label">
              Display name
              <input
                aria-label="Display name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={80}
                autoComplete="nickname"
              />
            </label>
          )}
          <label className="field-label">
            Email
            <input
              type="email"
              aria-label="Account email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
            />
          </label>
          <label className="field-label">
            Password
            <input
              type="password"
              aria-label="Account password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={12}
              maxLength={256}
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
            />
          </label>
          {mode === "setup" && (
            <label className="field-label">
              Owner setup code
              <input
                aria-label="Owner setup code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
              <small>
                Open owner-setup.txt in the data directory printed when Mochi
                starts. Desktop: the app’s user data directory.
              </small>
            </label>
          )}
          {mode === "register" && inviteRequired && (
            <label className="field-label">
              Invite code
              <input
                aria-label="Invite code"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                required
                autoComplete="off"
              />
              <small>This community requires an invite code to join.</small>
            </label>
          )}
          <button className="button primary" disabled={busy}>
            {busy
              ? "One little moment…"
              : mode === "setup"
                ? "Create owner account"
                : mode === "register"
                  ? "Create account"
                  : "Sign in"}
          </button>
          {configured && (registrationEnabled || mode === "register") && (
            <button
              type="button"
              className="text-link"
              onClick={() => setMode(mode === "login" ? "register" : "login")}
            >
              {mode === "login"
                ? "New here? Create an account"
                : "Already a friend? Sign in"}
            </button>
          )}
        </form>
      )}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
