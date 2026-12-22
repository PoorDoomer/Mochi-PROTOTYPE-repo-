import { sharedForum } from "../core/community";
import { CommunityConnection } from "../components/CommunityConnection";
import { useEffect, useRef, useState } from "react";
import { MessageCircle, ChevronDown } from "lucide-react";
import { useApp } from "../core/Store";
import { api } from "../providers";
import { discussionWork, scopeLabel } from "../../shared/media-identity";
import { SignIn } from "./ui";
import { translator } from "../core/i18n";
import type { Media } from "../core/types";

type Translate = (
  text: string,
  vars?: Record<string, string | number>,
) => string;

function localizedScopeLabel(t: Translate, scope: string) {
  if (scope === "work") return t("Whole work");
  if (/^chapter:v/.test(scope)) {
    const [volume, chapter] = scope.replace(/^chapter:v/, "").split(":");
    if (volume && chapter)
      return t("Volume {volume} · Chapter {chapter}", { volume, chapter });
  }
  if (scope.startsWith("chapter:"))
    return t("Chapter {number}", { number: scope.slice(8) });
  if (scope.startsWith("episode:")) {
    const match = scope.match(/^episode:s([^:]+):e(.+)$/);
    if (match)
      return t("Season {season} · Episode {episode}", {
        season: match[1],
        episode: match[2],
      });
  }
  if (scope.startsWith("chapter:") || scope.startsWith("episode:"))
    return scopeLabel(scope);
  return t("This section");
}
interface Comment {
  id: string;
  author: string;
  mine?: number;
  body: string;
  spoiler: number;
  created_at: string;
}
interface Result {
  thread: { id: string; locked: number } | null;
  comments: Comment[];
  next: string | null;
}
export function MediaComments({
  media,
  scope = "work",
  defaultOpen = false,
  embedded = false,
}: {
  media: Media;
  scope?: string;
  defaultOpen?: boolean;
  /** Drawer mode: show the discussion straight away without the toggle card. */
  embedded?: boolean;
}) {
  const app = useApp(),
    work = discussionWork(media, app.workspace.editionLinks);
  return (
    <Discussion
      key={JSON.stringify([work, scope, app.communityUser?.id])}
      media={media}
      work={work}
      scope={scope}
      defaultOpen={defaultOpen}
      embedded={embedded}
    />
  );
}
type RoomProps = { media: Media; work: string; scope: string };
function Discussion({
  media,
  work,
  scope,
  defaultOpen,
  embedded,
}: RoomProps & { defaultOpen: boolean; embedded: boolean }) {
  const app = useApp(),
    t = translator(app.prefs.language),
    showMascot = app.prefs.mascot;
  const [opened, setOpened] = useState(defaultOpen || embedded);
  const [selected, select] = useState(scope);
  const label = localizedScopeLabel(t, scope);
  return (
    <section
      className={"media-comments" + (embedded ? " is-embedded" : "")}
      aria-label={t("{scope} comments", { scope: label })}
    >
      {!embedded && (
        <button
          className="comments-heading"
          aria-expanded={opened}
          onClick={() => setOpened((v) => !v)}
        >
          {showMascot ? (
            <img src="/assets/sprouts-5.webp" alt="" width={52} height={52} />
          ) : (
            <MessageCircle size={22} />
          )}
          <span>
            <strong>{t("{scope} comments", { scope: label })}</strong>
            <small>
              {opened
                ? t("Hide discussion — stay on this page")
                : t("Join readers and viewers across sources")}
            </small>
          </span>
          <ChevronDown size={20} />
        </button>
      )}
      {opened && scope !== "work" && (
        <div
          className="category-tabs room-tabs"
          role="group"
          aria-label={t("Discussion scope")}
        >
          {[scope, "work"].map((value) => (
            <button
              key={value}
              className={selected === value ? "active" : ""}
              aria-pressed={selected === value}
              onClick={() => select(value)}
            >
              {localizedScopeLabel(t, value)}
            </button>
          ))}
        </div>
      )}
      <Room
        media={media}
        work={work}
        scope={scope}
        active={opened && selected === scope}
      />
      {scope !== "work" && (
        <Room
          media={media}
          work={work}
          scope="work"
          active={opened && selected === "work"}
        />
      )}
    </section>
  );
}
function Room({ media, work, scope, active }: RoomProps & { active: boolean }) {
  const app = useApp(),
    t = translator(app.prefs.language);
  const [comments, setComments] = useState<Comment[]>([]),
    [thread, setThread] = useState<Result["thread"]>(null),
    [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false),
    [sending, setSending] = useState(false),
    [error, setError] = useState(""),
    [draft, setDraft] = useState(""),
    [spoiler, setSpoiler] = useState(false),
    [revealed, setRevealed] = useState<string[]>([]);
  const [editing, setEditing] = useState(""),
    [removing, setRemoving] = useState(""),
    [report, setReport] = useState(""),
    [reason, setReason] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const [sharedId, setSharedId] = useState(work);
  useEffect(() => setSharedId(work), [work]);
  const mutation = useRef({ signature: "", id: "" });
  const visible = useRef(active);
  visible.current = active;
  const request = useRef<AbortController | null>(null),
    posting = useRef(false);
  async function load(cursor = "") {
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setLoading(true);
    setError("");
    try {
      const d = await api<Result>(
        "/discussions?" +
          new URLSearchParams({ work, scope, ...(cursor ? { cursor } : {}) }),
        { signal: c.signal },
      );
      if (c.signal.aborted) return;
      setThread(d.thread);
      setNext(d.next);
      setComments((v) =>
        cursor
          ? [...new Map([...v, ...d.comments].map((c) => [c.id, c])).values()]
          : d.comments,
      );
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    visible.current = active;
    if (active) void load();
    return () => {
      visible.current = false;
      request.current?.abort();
    };
  }, [active]);
  async function commentAction(id: string, mode: "report" | "delete") {
    if (posting.current || !thread) return;
    posting.current = true;
    setSending(true);
    setError("");
    try {
      if (mode === "report") {
        await api("/forum/" + thread.id + "/report", {
          method: "POST",
          body: JSON.stringify({
            reason: "Comment " + id + " · " + reason.trim(),
          }),
        });
        app.toast(t("Report sent for review."));
        setReport("");
        setReason("");
      } else {
        await api("/discussions/change", {
          method: "POST",
          body: JSON.stringify({ work, scope, id, action: "delete" }),
        });
        request.current?.abort();
        setLoading(false);
        setRemoving("");
        setComments((list) => list.filter((c) => c.id !== id));
        if (editing === id) {
          setDraft("");
          setEditing("");
          setSpoiler(false);
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      posting.current = false;
      setSending(false);
    }
  }
  async function send() {
    if (posting.current || draft.trim().length < 2 || !app.online) return;
    posting.current = true;
    setSending(true);
    setError("");

    try {
      const signature = JSON.stringify([draft, spoiler, editing]);
      if (mutation.current.signature !== signature || !mutation.current.id)
        mutation.current = { signature, id: crypto.randomUUID() };
      await api(editing ? "/discussions/change" : "/discussions", {
        method: "POST",
        body: JSON.stringify({
          work,
          scope,
          title: media.title,
          body: draft,
          spoiler,
          ...(editing
            ? { id: editing, action: "edit" }
            : { requestId: mutation.current.id }),
        }),
      });
      // Each work, scope and account owns its draft and retry token.
      mutation.current = { signature: "", id: "" };
      setDraft("");
      setEditing("");
      setSpoiler(false);
      if (visible.current) await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      posting.current = false;
      setSending(false);
    }
  }
  if (!active) return null;
  return (
    <div className="comments-content">
      <p className="quiet-note">
        {media.title} · {localizedScopeLabel(t, scope)}.{" "}
        {scope === "work"
          ? t("Mark plot details as spoilers.")
          : t("Please hide spoilers from later parts.")}
      </p>
      {loading && !comments.length && (
        <div
          className="comment-skeleton"
          role="status"
          aria-label={t("Mochi is bringing the conversation…")}
        >
          <span className="comment-skeleton-row" aria-hidden="true">
            <i className="comment-skeleton-avatar" />
            <span>
              <i />
              <i />
            </span>
          </span>
          <span className="comment-skeleton-row" aria-hidden="true">
            <i className="comment-skeleton-avatar" />
            <span>
              <i />
              <i />
            </span>
          </span>
        </div>
      )}
      {error && (
        <div className="error-box" role="alert">
          <p>{error}</p>
          <button
            className="button"
            disabled={loading}
            onClick={() => void load()}
          >
            {t("Retry comments")}
          </button>
        </div>
      )}
      {!loading && !error && !comments.length && (
        <p className="comments-empty-note">
          {t("No comments here yet. Start the conversation and stay on this page ♡")}
        </p>
      )}
      {comments.map((c) => (
        <article className="media-comment" key={c.id}>
          <div className="row">
            <span className="comment-avatar" aria-hidden="true">
              {Array.from(c.author)[0]}
            </span>
            <strong>{c.author}</strong>
            <time dateTime={c.created_at}>
              {new Date(c.created_at).toLocaleDateString()}
            </time>
          </div>
          {c.spoiler && !revealed.includes(c.id) ? (
            <button
              className="button"
              onClick={() => setRevealed((v) => [...v, c.id])}
            >
              {t("Reveal spoiler comment")}
            </button>
          ) : (
            <p>{c.body}</p>
          )}
          {app.communityUser && (
            <div className="comment-tools">
              {!thread?.locked && (
                <button
                  className="text-link"
                  disabled={sending || !!editing}
                  onClick={() => {
                    setDraft((v) => ("@" + c.author + " " + v).slice(0, 8000));
                    if (c.spoiler) setSpoiler(true);
                    composer.current?.focus();
                  }}
                >
                  {t("Reply")}
                </button>
              )}
              {!!c.mine && !thread?.locked && (
                <>
                  <button
                    className="text-link"
                    disabled={sending || !!draft || !!editing}
                    onClick={() => {
                      setEditing(c.id);
                      setDraft(c.body);
                      setSpoiler(!!c.spoiler);
                      composer.current?.focus();
                    }}
                  >
                    {t("Edit")}
                  </button>
                  {removing === c.id ? (
                    <>
                      <button
                        className="text-link danger-text"
                        disabled={sending}
                        onClick={() => void commentAction(c.id, "delete")}
                      >
                        {t("Confirm delete")}
                      </button>
                      <button
                        className="text-link"
                        onClick={() => setRemoving("")}
                      >
                        {t("Keep")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="text-link"
                      onClick={() => setRemoving(c.id)}
                    >
                      {t("Delete")}
                    </button>
                  )}
                </>
              )}
              {!c.mine &&
                (report === c.id ? (
                  <>
                    <input
                      aria-label={t("Reason for reporting this comment")}
                      placeholder={t("What should moderators know?")}
                      value={reason}
                      maxLength={900}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <button
                      className="button"
                      disabled={sending || reason.trim().length < 5}
                      onClick={() => void commentAction(c.id, "report")}
                    >
                      {t("Send report")}
                    </button>
                    <button className="text-link" onClick={() => setReport("")}>
                      {t("Cancel")}
                    </button>
                  </>
                ) : (
                  <button
                    className="text-link"
                    onClick={() => {
                      setReport(c.id);
                      setReason("");
                    }}
                  >
                    {t("Report")}
                  </button>
                ))}
            </div>
          )}
        </article>
      ))}
      {next && (
        <button
          className="button"
          disabled={loading}
          onClick={() => void load(next)}
        >
          {t("Load older comments")}
        </button>
      )}
      {thread && (
        <button
          className="text-link"
          onClick={() =>
            app.navigate(
              "/community?" +
                new URLSearchParams({
                  media: work,
                  title: media.title,
                  scope,
                }),
            )
          }
        >
          {t("Open in community · vote or report")}
        </button>
      )}
      {thread?.locked ? (
        <p role="status">
          {t("A moderator has locked comments on this part.")}
        </p>
      ) : !app.communityUser ? (
        sharedForum() ? (
          <CommunityConnection />
        ) : (
          <SignIn />
        )
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="field-label">
            {t("Your comment")}
            <textarea
              ref={composer}
              aria-label={t("Your comment")}
              value={draft}
              minLength={2}
              maxLength={8000}
              required
              placeholder={t("What stayed with you?")}
              rows={3}
              disabled={sending}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              disabled={sending}
              checked={spoiler}
              onChange={(e) => setSpoiler(e.target.checked)}
            />{" "}
            {t("Contains spoilers")}
          </label>
          <button
            className="button primary"
            disabled={sending || !app.online || draft.trim().length < 2}
          >
            {sending
              ? t("Saving…")
              : editing
                ? t("Save edit")
                : t("Post comment")}
          </button>
          {editing && (
            <button
              type="button"
              className="button"
              disabled={sending}
              onClick={() => {
                setDraft("");
                setEditing("");
                setSpoiler(false);
              }}
            >
              {t("Cancel edit")}
            </button>
          )}
          {!app.online && (
            <p>{t("Connect to post. Your draft stays here while you retry.")}</p>
          )}
        </form>
      )}
      <details className="comment-identity">
        <summary>
          {t("Link another edition or distinguish a same-name work")}
        </summary>
        <p>
          {t(
            "Use the same explicit work ID on matching editions. Chapter and episode scopes stay separate. Linking affects this device’s edition mapping.",
          )}
        </p>
        <label className="field-label">
          {t("Shared work ID")}
          <input
            aria-label={t("Shared work ID")}
            value={sharedId}
            maxLength={300}
            onChange={(e) => setSharedId(e.target.value)}
          />
        </label>
        <button
          className="button"
          disabled={!sharedId.trim()}
          onClick={() =>
            app.setWorkspace((w) => ({
              ...w,
              editionLinks: {
                ...w.editionLinks,
                [media.id]: sharedId.trim(),
              },
            }))
          }
        >
          {t("Use shared work ID")}
        </button>
        <button
          className="text-link"
          onClick={() =>
            app.setWorkspace((w) => {
              const links = { ...w.editionLinks };
              delete links[media.id];
              return { ...w, editionLinks: links };
            })
          }
        >
          {t("Use automatic identity")}
        </button>
      </details>
    </div>
  );
}
