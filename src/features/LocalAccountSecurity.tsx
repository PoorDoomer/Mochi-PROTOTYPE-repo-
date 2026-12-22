import { useEffect, useState } from "react";
import { api } from "../providers";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";

type LocalSession = {
  id: string;
  createdAt: number;
  expiresAt: number;
  current: boolean;
};

function formatTime(value: number) {
  try {
    return new Date(value).toLocaleString();
  } catch {
    return "";
  }
}

/** Local/desktop account security controls. Hidden in hosted or OIDC modes. */
export function LocalAccountSecurity({ isOwner = false }: { isOwner?: boolean }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const [sessions, setSessions] = useState<LocalSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function loadSessions() {
    setLoadingSessions(true);
    try {
      const result = await api<{ sessions: LocalSession[] }>(
        "/local-auth/sessions",
      );
      setSessions(
        Array.isArray(result.sessions)
          ? result.sessions.filter(
              (item) =>
                item &&
                typeof item.id === "string" &&
                typeof item.createdAt === "number" &&
                typeof item.expiresAt === "number",
            )
          : [],
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingSessions(false);
    }
  }

  useEffect(() => {
    void loadSessions();
  }, []);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword !== confirmPassword) {
      setError(t("The new passwords do not match."));
      return;
    }
    setBusy("password");
    try {
      const result = await api<{ revokedSessions?: number }>(
        "/local-auth/password",
        {
          method: "POST",
          body: JSON.stringify({ currentPassword, newPassword }),
        },
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice(
        result.revokedSessions
          ? t("Password updated. Other sessions were signed out.")
          : t("Password updated."),
      );
      await loadSessions();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function revokeSession(id: string) {
    setBusy("session:" + id);
    setError("");
    setNotice("");
    try {
      const result = await api<{ currentRevoked?: boolean }>(
        "/local-auth/sessions/revoke",
        {
          method: "POST",
          body: JSON.stringify({ id }),
        },
      );
      if (result.currentRevoked) {
        location.assign("/");
        return;
      }
      setNotice(t("Session signed out."));
      await loadSessions();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function revokeOtherSessions() {
    setBusy("others");
    setError("");
    setNotice("");
    try {
      const result = await api<{ revokedSessions?: number }>(
        "/local-auth/sessions/revoke-others",
        { method: "POST", body: "{}" },
      );
      setNotice(
        result.revokedSessions
          ? t("{count} other sessions signed out.", {
              count: result.revokedSessions,
            })
          : t("No other sessions to sign out."),
      );
      await loadSessions();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function exportAccount() {
    setBusy("export");
    setError("");
    setNotice("");
    try {
      const data = await api<Record<string, unknown>>(
        "/local-auth/account/export",
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "mochi-account-export.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice(t("Account export downloaded."));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function deleteAccount(event: React.FormEvent) {
    event.preventDefault();
    if (!confirmDelete || !deletePassword) return;
    setBusy("delete");
    setError("");
    setNotice("");
    try {
      await api("/local-auth/account/delete", {
        method: "POST",
        body: JSON.stringify({ password: deletePassword }),
      });
      location.assign("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <section className="settings-section">
        <h2>{t("Password")}</h2>
        <p>
          {t(
            "Change the password for this local Mochi account. Other devices will be signed out.",
          )}
        </p>
        <form onSubmit={changePassword}>
          <label className="field-label">
            {t("Current password")}
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              maxLength={256}
              autoComplete="current-password"
            />
          </label>
          <label className="field-label">
            {t("New password")}
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={12}
              maxLength={256}
              autoComplete="new-password"
            />
          </label>
          <label className="field-label">
            {t("Confirm new password")}
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={12}
              maxLength={256}
              autoComplete="new-password"
            />
          </label>
          <button className="button primary" disabled={busy !== ""}>
            {busy === "password" ? t("Saving…") : t("Update password")}
          </button>
        </form>
      </section>
      <section className="settings-section">
        <h2>{t("Active sessions")}</h2>
        <p>
          {t(
            "Sessions signed in to this local account. Revoke any you no longer recognize.",
          )}
        </p>
        {loadingSessions ? (
          <p>{t("Loading sessions…")}</p>
        ) : sessions.length === 0 ? (
          <p>{t("No active sessions.")}</p>
        ) : (
          <div>
            {sessions.map((session) => (
              <div className="setting-row" key={session.id}>
                <div>
                  <strong>
                    {session.current
                      ? t("This device")
                      : t("Signed-in session")}
                  </strong>
                  <p>
                    {t("Created {created} · Expires {expires}", {
                      created: formatTime(session.createdAt),
                      expires: formatTime(session.expiresAt),
                    })}
                  </p>
                </div>
                {session.current ? (
                  <span className="pill">{t("Current")}</span>
                ) : (
                  <button
                    type="button"
                    className="button"
                    disabled={busy !== ""}
                    onClick={() => void revokeSession(session.id)}
                  >
                    {t("Sign out")}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            marginTop: 14,
          }}
        >
          <button
            type="button"
            className="button"
            disabled={
              busy !== "" || !sessions.some((session) => !session.current)
            }
            onClick={() => void revokeOtherSessions()}
          >
            {t("Sign out other sessions")}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy !== ""}
            onClick={() => void exportAccount()}
          >
            {t("Export account data")}
          </button>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("Delete local account")}</h2>
        <p>
          {t(
            "Deleting your account removes its sessions, connections, synced workspace and subscriptions. Shared posts stay readable as “Deleted member”.",
          )}
        </p>
        {isOwner ? (
          <p className="account-warning" role="note">
            {t(
              "The configured local owner account cannot be deleted while it owns this Mochi instance.",
            )}
          </p>
        ) : (
          <form onSubmit={deleteAccount}>
            <label className="field-label">
              {t("Confirm your password")}
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                required
                maxLength={256}
                autoComplete="current-password"
              />
            </label>
            <label
              className="field-label"
              style={{ display: "flex", alignItems: "center", gap: 8 }}
            >
              <input
                type="checkbox"
                checked={confirmDelete}
                onChange={(e) => setConfirmDelete(e.target.checked)}
              />
              {t("I understand this permanently deletes my local account.")}
            </label>
            <button
              className="button danger"
              disabled={busy !== "" || !confirmDelete || !deletePassword}
            >
              {busy === "delete" ? t("Deleting…") : t("Delete account")}
            </button>
          </form>
        )}
      </section>
    </>
  );
}
