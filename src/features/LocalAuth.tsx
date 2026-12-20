import { useEffect, useState } from "react";
import { api } from "../providers";
export function LocalAuth() {
  const [configured, setConfigured] = useState<boolean | null>(null),
    [mode, setMode] = useState("login"),
    [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).has("signout"))
      api("/local-auth/logout", { method: "POST", body: "{}" })
        .then(() => location.assign("/"))
        .catch((e) =>
          setError((e as Error).message || "Could not sign out right now."),
        );
    else
      api<{ configured: boolean }>("/local-auth/status")
        .then((r) => {
          setConfigured(r.configured);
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
        body: JSON.stringify({ email, name, password, setupCode: code }),
      });
      const dest =
        new URLSearchParams(location.search).get("return_to") || "/community";
      location.assign(
        dest.startsWith("/") && !dest.startsWith("//") ? dest : "/",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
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
        Your library works as a guest. Sign in to post, reply and manage your
        own local forum.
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
          <button className="button primary" disabled={busy}>
            {busy
              ? "One little moment…"
              : mode === "setup"
                ? "Create owner account"
                : mode === "register"
                  ? "Create forum account"
                  : "Sign in"}
          </button>
          {configured && (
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
