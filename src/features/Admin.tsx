import { useEffect, useState } from "react";
import {
  ShieldCheck,
  Users,
  MessageCircle,
  Flag,
  Lock,
  Trash2,
  Check,
  Activity,
  ArrowUpRight,
  Blocks,
  HardDrive,
} from "lucide-react";
import { useApp } from "../core/Store";
import { api } from "../providers";
import { Empty, SignIn } from "../components/ui";
export function Admin() {
  const app = useApp(),
    [stats, setStats] = useState<any>(null),
    [error, setError] = useState(""),
    [forumEnabled, setForumEnabled] = useState(true),
    [confirm, setConfirm] = useState(""),
    [claiming, setClaiming] = useState(false);
  const setup = new URLSearchParams(location.search).get("setup");
  async function load() {
    try {
      setStats(await api("/admin"));
      const s = await api<{ forumEnabled: boolean }>("/community/settings");
      setForumEnabled(s.forumEnabled);
      await app.refreshThreads();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (app.user?.admin) load();
    else if (app.user && setup && !claiming) {
      setClaiming(true);
      api("/admin/claim", {
        method: "POST",
        body: JSON.stringify({ token: setup }),
      })
        .then(() => {
          history.replaceState({}, "", "/admin");
          location.reload();
        })
        .catch((e) => {
          setError(e.message);
          setClaiming(false);
        });
    }
  }, [app.user]);
  async function moderate(id: string, action: string, locked?: boolean) {
    try {
      await api("/admin/moderate", {
        method: "POST",
        body: JSON.stringify({ id, action, locked }),
      });
      app.toast("Moderation saved.");
      setConfirm("");
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!app.user?.admin)
    return (
      <>
        <div className="intro-banner">
          <div>
            <span className="eyebrow">YOUR GARDEN, WELL LOOKED AFTER</span>
            <h2>A little care behind the scenes.</h2>
            <p>The owner dashboard is protected on the server.</p>
          </div>
          <ShieldCheck size={56} strokeWidth={1} />
        </div>
        <Empty
          icon={ShieldCheck}
          title={
            claiming
              ? "Setting up your owner account…"
              : app.user
                ? "Owner access required"
                : "Welcome to your dashboard"
          }
          body={
            setup
              ? "Sign in to securely claim this app’s owner dashboard. This setup link can only be used once."
              : app.adminConfigured
                ? "Sign in with the configured owner account to manage the community."
                : "Use your private owner setup link to connect your account. Guest visitors cannot access admin actions."
          }
        >
          {!app.user && (
            <a
              className="button primary"
              href={
                "/signin-with-chatgpt?return_to=" +
                encodeURIComponent("/admin" + (setup ? "?setup=" + setup : ""))
              }
              target="_top"
            >
              Sign in as owner <ArrowUpRight size={15} />
            </a>
          )}
        </Empty>
        {error && <div className="error-box">{error}</div>}
      </>
    );
  return (
    <>
      <div className="intro-banner mint">
        <div>
          <span className="eyebrow">OWNER ACCESS · {app.user.email}</span>
          <h2>Your little universe, looked after.</h2>
          <p>
            Manage discussions, review reports, and keep the community kind.
          </p>
        </div>
        <span className="pill">
          <ShieldCheck size={15} />
          Owner
        </span>
      </div>
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      <div className="admin-stats">
        {[
          ["Forum members", stats?.profiles || 0, Users],
          ["Discussions", stats?.threads || 0, MessageCircle],
          ["Replies", stats?.replies || 0, Activity],
          ["Open reports", stats?.reports || 0, Flag],
        ].map(([label, value, Icon]) => {
          const I = Icon as typeof Users;
          return (
            <div className="admin-stat" key={String(label)}>
              <I size={22} />
              <strong>{String(value)}</strong>
              <span>{String(label)}</span>
            </div>
          );
        })}
      </div>
      <section className="settings-section">
        <h2>Community controls</h2>
        <div className="setting-row">
          <div>
            <strong>New discussions & replies</strong>
            <p>Switch off to place the forum in read-only mode.</p>
          </div>
          <button
            className={"switch " + (forumEnabled ? "on" : "")}
            role="switch"
            aria-label="Allow new discussions and replies"
            aria-checked={forumEnabled}
            onClick={async () => {
              try {
                await api("/admin/settings", {
                  method: "POST",
                  body: JSON.stringify({ forumEnabled: !forumEnabled }),
                });
                setForumEnabled(!forumEnabled);
                app.toast("Community settings saved.");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <span />
          </button>
        </div>
      </section>
      <section className="settings-section">
        <h2>Reports to review</h2>
        {stats?.reportList?.length ? (
          stats.reportList.map((r: any) => (
            <div className="report-row" key={r.id}>
              <Flag size={20} />
              <div>
                <strong>{r.title || "Removed discussion"}</strong>
                <p>{r.reason}</p>
              </div>
              <button
                className="button small"
                onClick={() => moderate(r.id, "resolve")}
              >
                <Check size={14} />
                Resolve
              </button>
            </div>
          ))
        ) : (
          <p className="quiet-note">
            No open reports. A peaceful little garden ♡
          </p>
        )}
      </section>
      <section className="settings-section">
        <h2>Discussion moderation</h2>
        {app.threads.length ? (
          app.threads.map((t) => (
            <div className="moderation-row" key={t.id}>
              <div>
                <strong>{t.title}</strong>
                <p>
                  By {t.author} · {t.category} · {t.replies} replies
                </p>
              </div>
              <button
                className="button small"
                onClick={() => moderate(t.id, "lock", !t.locked)}
              >
                <Lock size={14} />
                {t.locked ? "Unlock" : "Lock"}
              </button>
              <button
                className="icon-button danger-text"
                aria-label={"Delete " + t.title}
                onClick={() => setConfirm(t.id)}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))
        ) : (
          <p className="quiet-note">
            The first discussion hasn’t been posted yet.
          </p>
        )}
      </section>
      <div className="admin-runtime">
        <span>
          <HardDrive size={17} />
          Durable community storage
        </span>
        <span>
          <ShieldCheck size={17} />
          Server-side owner checks
        </span>
        <span>
          <Blocks size={17} />
          Independent provider modules
        </span>
      </div>
      {confirm && (
        <div className="confirm-bar">
          <span>
            Permanently delete this discussion, replies, votes, and reports?
          </span>
          <button className="button" onClick={() => setConfirm("")}>
            Cancel
          </button>
          <button
            className="button danger"
            onClick={() => moderate(confirm, "delete")}
          >
            Delete discussion
          </button>
        </div>
      )}
    </>
  );
}
