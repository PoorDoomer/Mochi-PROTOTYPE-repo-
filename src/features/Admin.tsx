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
import { translator } from "../core/i18n";
export function Admin() {
  const app = useApp(),
    t = translator(app.prefs.language),
    [stats, setStats] = useState<any>(null),
    [error, setError] = useState(""),
    [forumEnabled, setForumEnabled] = useState(true),
    [confirm, setConfirm] = useState(""),
    [confirmReply, setConfirmReply] = useState(""),
    [banTarget, setBanTarget] = useState<{ id: string; name: string } | null>(
      null,
    ),
    [banReason, setBanReason] = useState(""),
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
  async function moderate(
    id: string,
    action: string,
    locked?: boolean,
    reason?: string,
  ) {
    try {
      await api("/admin/moderate", {
        method: "POST",
        body: JSON.stringify({ id, action, locked, reason }),
      });
      app.toast(t("Moderation saved."));
      setConfirm("");
      setConfirmReply("");
      setBanTarget(null);
      setBanReason("");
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
            <span className="eyebrow">
              {t("YOUR GARDEN, WELL LOOKED AFTER")}
            </span>
            <h2>{t("A little care behind the scenes.")}</h2>
            <p>{t("The owner dashboard is protected on the server.")}</p>
          </div>
          <ShieldCheck size={56} strokeWidth={1} />
        </div>
        <Empty
          icon={ShieldCheck}
          title={
            claiming
              ? t("Setting up your owner account…")
              : app.user
                ? t("Owner access required")
                : t("Welcome to your dashboard")
          }
          body={
            setup
              ? t(
                  "Sign in to securely claim this app’s owner dashboard. This setup link can only be used once.",
                )
              : app.adminConfigured
                ? t(
                    "Sign in with the configured owner account to manage the community.",
                  )
                : t(
                    "Use your private owner setup link to connect your account. Guest visitors cannot access admin actions.",
                  )
          }
        >
          {!app.user && (
            <a
              className="button primary"
              href={
                "/auth/signin?return_to=" +
                encodeURIComponent("/admin" + (setup ? "?setup=" + setup : ""))
              }
              target="_top"
            >
              {t("Sign in as owner")} <ArrowUpRight size={15} />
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
          <span className="eyebrow">
            {t("OWNER ACCESS · {email}", { email: app.user.email })}
          </span>
          <h2>{t("Your little universe, looked after.")}</h2>
          <p>
            {t(
              "Manage discussions, review reports, and keep the community kind.",
            )}
          </p>
        </div>
        <span className="pill">
          <ShieldCheck size={15} />
          {t("Owner")}
        </span>
      </div>
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      <div className="admin-stats">
        {[
          [t("Forum members"), stats?.profiles || 0, Users],
          [t("Discussions"), stats?.threads || 0, MessageCircle],
          [t("Replies"), stats?.replies || 0, Activity],
          [t("Open reports"), stats?.reports || 0, Flag],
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
        <h2>{t("Community controls")}</h2>
        <div className="setting-row">
          <div>
            <strong>{t("New discussions & replies")}</strong>
            <p>{t("Switch off to place the forum in read-only mode.")}</p>
          </div>
          <button
            className={"switch " + (forumEnabled ? "on" : "")}
            role="switch"
            aria-label={t("Allow new discussions and replies")}
            aria-checked={forumEnabled}
            onClick={async () => {
              try {
                await api("/admin/settings", {
                  method: "POST",
                  body: JSON.stringify({ forumEnabled: !forumEnabled }),
                });
                setForumEnabled(!forumEnabled);
                app.toast(t("Community settings saved."));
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
        <h2>{t("Reports to review")}</h2>
        {stats?.reportList?.length ? (
          stats.reportList.map((r: any) => (
            <div className="report-row" key={r.id}>
              <Flag size={20} />
              <div>
                <strong>{r.title || t("Removed discussion")}</strong>
                <p>{r.reason}</p>
              </div>
              <button
                className="button small"
                onClick={() => moderate(r.id, "resolve")}
              >
                <Check size={14} />
                {t("Resolve")}
              </button>
            </div>
          ))
        ) : (
          <p className="quiet-note">
            {t("No open reports. A peaceful little garden ♡")}
          </p>
        )}
      </section>
      <section className="settings-section">
        <h2>{t("Discussion moderation")}</h2>
        {app.threads.length ? (
          app.threads.map((thread) => (
            <div className="moderation-row" key={thread.id}>
              <div>
                <strong>{thread.title}</strong>
                <p>
                  {t("By {author} · {category} · {replies} replies", {
                    author: thread.author,
                    category: t(thread.category),
                    replies: thread.replies,
                  })}
                </p>
              </div>
              <button
                className="button small"
                onClick={() => moderate(thread.id, "lock", !thread.locked)}
              >
                <Lock size={14} />
                {thread.locked ? t("Unlock") : t("Lock")}
              </button>
              <button
                className="icon-button danger-text"
                aria-label={t("Delete {title}", { title: thread.title })}
                onClick={() => setConfirm(thread.id)}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))
        ) : (
          <p className="quiet-note">
            {t("The first discussion hasn’t been posted yet.")}
          </p>
        )}
      </section>
      <section className="settings-section">
        <h2>{t("Community members")}</h2>
        {stats?.members?.length ? (
          stats.members.map((member: any) => (
            <div className="member-row" key={member.id}>
              <div>
                <strong>{member.name}</strong>
                <p>
                  {member.banned
                    ? t("Suspended") +
                      (member.ban_reason ? " · " + member.ban_reason : "")
                    : t("Active member")}
                </p>
              </div>
              {member.banned ? (
                <button
                  className="button small"
                  aria-label={t("Restore access for {name}", {
                    name: member.name,
                  })}
                  onClick={() => moderate(member.id, "unban")}
                >
                  <Check size={14} />
                  {t("Restore access")}
                </button>
              ) : (
                <button
                  className="button small danger"
                  aria-label={t("Suspend {name}", { name: member.name })}
                  onClick={() => {
                    setBanReason("");
                    setBanTarget({ id: member.id, name: member.name });
                  }}
                >
                  {t("Suspend")}
                </button>
              )}
            </div>
          ))
        ) : (
          <p className="quiet-note">
            {t("Members appear here after they post in the community.")}
          </p>
        )}
      </section>
      <section className="settings-section">
        <h2>{t("Recent replies & comments")}</h2>
        {stats?.replyList?.length ? (
          stats.replyList.map((reply: any) => (
            <div className="reply-moderation-row" key={reply.id}>
              <div>
                <strong>
                  {reply.author}
                  {reply.thread_title ? " · " + reply.thread_title : ""}
                </strong>
                <p>
                  {reply.body.length > 200
                    ? reply.body.slice(0, 200) + "…"
                    : reply.body}
                </p>
              </div>
              <button
                className="icon-button danger-text"
                aria-label={t("Delete reply by {author}", {
                  author: reply.author,
                })}
                onClick={() => setConfirmReply(reply.id)}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))
        ) : (
          <p className="quiet-note">{t("No replies or comments yet.")}</p>
        )}
      </section>
      <div className="admin-runtime">
        <span>
          <HardDrive size={17} />
          {t("Durable community storage")}
        </span>
        <span>
          <ShieldCheck size={17} />
          {t("Server-side owner checks")}
        </span>
        <span>
          <Blocks size={17} />
          {t("Independent provider modules")}
        </span>
      </div>
      {confirm && (
        <div className="confirm-bar">
          <span>
            {t(
              "Permanently delete this discussion, replies, votes, and reports?",
            )}
          </span>
          <button className="button" onClick={() => setConfirm("")}>
            {t("Cancel")}
          </button>
          <button
            className="button danger"
            onClick={() => moderate(confirm, "delete")}
          >
            {t("Delete discussion")}
          </button>
        </div>
      )}
      {confirmReply && (
        <div className="confirm-bar">
          <span>{t("Permanently delete this reply?")}</span>
          <button className="button" onClick={() => setConfirmReply("")}>
            {t("Cancel")}
          </button>
          <button
            className="button danger"
            onClick={() => moderate(confirmReply, "delete-reply")}
          >
            {t("Delete reply")}
          </button>
        </div>
      )}
      {banTarget && (
        <div className="confirm-bar">
          <span>
            {t("Suspend {name} from posting? You can restore access later.", {
              name: banTarget.name,
            })}
          </span>
          <input
            aria-label={t("Reason for suspension")}
            placeholder={t("Optional reason")}
            maxLength={500}
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
          />
          <button className="button" onClick={() => setBanTarget(null)}>
            {t("Cancel")}
          </button>
          <button
            className="button danger"
            onClick={() => moderate(banTarget.id, "ban", false, banReason)}
          >
            {t("Suspend member")}
          </button>
        </div>
      )}
    </>
  );
}
