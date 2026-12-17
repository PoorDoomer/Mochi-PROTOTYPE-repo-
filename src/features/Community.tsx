import { sharedForum } from "../core/community";
import { CommunityConnection } from "../components/CommunityConnection";
import { useState, useEffect, useRef } from "react";
import {
  Plus,
  MessageCircle,
  ArrowUp,
  Search,
  Lock,
  Flag,
  ArrowRight,
  Sparkles,
  BookOpen,
  Send,
} from "lucide-react";
import { useUrlState } from "../core/navigation";
import { useApp } from "../core/Store";
import { sampleThreads } from "../core/catalog";
import { Modal, SignIn, Empty } from "../components/ui";
import { api } from "../providers";
import type { Thread } from "../core/types";
function Spoiler({ children }: { children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  return show ? (
    <div>{children}</div>
  ) : (
    <button className="button" onClick={() => setShow(true)}>
      Reveal spoiler
    </button>
  );
}
export function Community() {
  const app = useApp();
  const [filters, setFilters] = useUrlState(app, {
    category: "All discussions",
    sort: "new",
    q: "",
    media: "",
    title: "",
    scope: "",
    following: false as boolean,
  });
  const {
    category,
    q: query,
    media: mediaFilter,
    title: mediaTitle,
    following,
    scope: scopeFilter,
  } = filters;
  const setCategory = (category: string) =>
    setFilters((f) => ({ ...f, category }));
  const setQuery = (q: string) => setFilters((f) => ({ ...f, q }));
  const setMediaFilter = (media: string) =>
    setFilters((f) => ({
      ...f,
      media,
      title: media ? f.title : "",
      scope: media ? f.scope : "",
    }));
  const setFollowing = (following: boolean) =>
    setFilters((f) => ({ ...f, following }));
  const [threadLoading, setThreadLoading] = useState(false);
  const [compose, setCompose] = useState(false),
    [active, setActive] = useState<Thread | null>(null),
    [replies, setReplies] = useState<any[]>([]),
    [reply, setReply] = useState(""),
    [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [topic, setTopic] = useState("General"),
    [spoiler, setSpoiler] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [report, setReport] = useState(false),
    [reason, setReason] = useState("");
  const [scope, setScope] = useState(scopeFilter),
    [replySpoiler, setReplySpoiler] = useState(false),
    [subscriptions, setSubscriptions] = useState<string[]>([]);
  const threadRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setSubscriptions([]);
    if (app.communityUser)
      void api<{ ids: string[] }>("/forum/subscriptions", {
        signal: controller.signal,
      })
        .then((d) => {
          if (!controller.signal.aborted) setSubscriptions(d.ids);
        })
        .catch(() => {});
    else {
      setReply("");
      setFollowing(false);
    }
    return () => controller.abort();
  }, [app.communityUser?.id]);
  useEffect(() => () => threadRequest.current?.abort(), []);
  function closeThread() {
    threadRequest.current?.abort();
    setActive(null);
  }

  async function openThread(t: Thread) {
    threadRequest.current?.abort();
    const controller = new AbortController();
    threadRequest.current = controller;
    setReply("");
    setReplySpoiler(false);
    setActive(t);
    setError("");
    setReplies([]);
    setThreadLoading(!t.sample);
    if (!t.sample)
      try {
        const d = await api<{ thread: Thread; replies: any[] }>(
          "/forum/" + t.id,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setActive(d.thread);
        setReplies(d.replies);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setThreadLoading(false);
      }
  }
  async function post() {
    setLoading(true);
    setError("");
    try {
      await api("/forum", {
        method: "POST",
        body: JSON.stringify({
          title,
          body,
          category: topic,
          spoiler,
          scope,
          mediaId: mediaFilter || undefined,
          mediaTitle: mediaTitle || undefined,
        }),
      });
      setCompose(false);
      setTitle("");
      setBody("");
      app.toast("Your conversation is blooming ♡");
      await app.refreshThreads();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function sendReply() {
    if (!active) return;
    setLoading(true);
    setError("");
    try {
      await api("/forum/" + active.id + "/replies", {
        method: "POST",
        body: JSON.stringify({ body: reply, spoiler: replySpoiler }),
      });
      setReply("");
      await openThread(active);
      await app.refreshThreads();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function vote(t: Thread) {
    if (!app.communityUser) {
      app.toast("Sign in to vote and join the conversation.");
      return;
    }
    try {
      await api("/forum/" + t.id + "/vote", { method: "POST", body: "{}" });
      app.refreshThreads();
    } catch (e) {
      app.toast((e as Error).message);
    }
  }
  const needle = query.trim().toLowerCase();
  const filtered = app.threads.filter(
    (t) =>
      (!following || subscriptions.includes(t.id)) &&
      (category === "All discussions" || t.category === category) &&
      (!mediaFilter || t.media_id === mediaFilter) &&
      (!scopeFilter || t.scope === scopeFilter) &&
      (t.title + " " + t.body).toLowerCase().includes(needle),
  );
  if (filters.sort === "votes") filtered.sort((a, b) => b.votes - a.votes);
  if (filters.sort === "replies")
    filtered.sort((a, b) => b.replies - a.replies);
  return (
    <>
      {window.mochiDesktop || sharedForum() ? <CommunityConnection /> : null}
      {app.forumError && (
        <div className="error-box" role="status">
          {app.forumError}{" "}
          <button className="button" onClick={() => void app.refreshThreads()}>
            Retry forum
          </button>
        </div>
      )}
      {app.communityUser && (
        <label className="row">
          <input
            type="checkbox"
            checked={following}
            onChange={(e) => setFollowing(e.target.checked)}
          />{" "}
          Following discussions
        </label>
      )}
      <div className="intro-banner community-intro">
        {app.prefs.mascot && (
          <img src="/assets/sprouts-5.webp" width="100" height="100" alt="" />
        )}
        <div>
          <h2>{mediaTitle || "What are you into lately?"}</h2>
          <p>
            Discuss a title, chapter or episode with people from every source.
          </p>
        </div>
        <button
          className="button primary"
          onClick={() => {
            setCompose(true);
            setError("");
          }}
        >
          <Plus size={16} />
          Start a discussion
        </button>
      </div>
      {!app.communityUser && !sharedForum() && <SignIn />}
      {mediaFilter && (
        <div className="media-discussion-filter">
          <BookOpen size={18} />
          <span>
            Discussing <strong>{mediaTitle || mediaFilter}</strong> · all
            sources welcome {scopeFilter && " · " + scopeFilter}
          </span>
          <button className="text-link" onClick={() => setMediaFilter("")}>
            Show all discussions
          </button>
        </div>
      )}
      <div className="community-layout">
        <section>
          <div className="library-tabs">
            {[
              "All discussions",
              "Anime",
              "Manga",
              "Books",
              "Movies",
              "Research",
              "General",
            ].map((c) => (
              <button
                key={c}
                className={category === c ? "active" : ""}
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="filter-bar">
            <div className="inline-search">
              <Search size={17} />
              <input
                placeholder="Find a conversation…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search discussions"
              />
            </div>
            <select
              aria-label="Sort discussions"
              value={filters.sort}
              onChange={(e) =>
                setFilters((f) => ({ ...f, sort: e.target.value }))
              }
            >
              <option value="new">Newest first</option>
              <option value="replies">Most replies</option>
              <option value="votes">Most votes</option>
            </select>
          </div>
          <div className="thread-list">
            {filtered.map((t) => (
              <article className="thread-card" key={t.id}>
                <button
                  className="vote-button"
                  aria-label={"Vote for " + t.title}
                  onClick={() => vote(t)}
                >
                  <ArrowUp size={17} />
                  <span>{t.votes}</span>
                </button>
                <div className="thread-main">
                  <div className="row">
                    <span className="pill">{t.category}</span>
                    {!!t.spoiler && (
                      <span className="spoiler-pill">Spoilers</span>
                    )}
                    {!!t.locked && (
                      <span className="pill">
                        <Lock size={11} />
                        Locked
                      </span>
                    )}
                  </div>
                  <button
                    className="text-button thread-title"
                    onClick={() => openThread(t)}
                  >
                    {t.title}
                  </button>
                  {t.media_title && (
                    <span className="thread-media">{t.media_title}</span>
                  )}
                  <div className="thread-meta">
                    <span className="mini-avatar">
                      {t.author.slice(0, 1).toUpperCase()}
                    </span>
                    <span>{t.author}</span>
                    <span>·</span>
                    <span>
                      {new Date(t.created_at).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                    <button className="text-link" onClick={() => openThread(t)}>
                      <MessageCircle size={13} />
                      {t.replies} replies
                    </button>
                  </div>
                </div>
                <button
                  className="icon-button"
                  aria-label={"Open discussion " + t.title}
                  onClick={() => openThread(t)}
                >
                  <ArrowRight size={17} />
                </button>
              </article>
            ))}
          </div>
          {!filtered.length && !app.forumError && (
            <Empty
              icon={MessageCircle}
              title={
                mediaFilter
                  ? "A first conversation is a special thing"
                  : "A little quiet before the conversation"
              }
              body="Start a discussion, ask a question, or share something that stayed with you."
            />
          )}
          {!app.forumError && !app.threads.length && !mediaFilter && !query && (
            <section className="conversation-starters">
              <h3>
                A few conversation starters <span>EXAMPLES</span>
              </h3>
              {sampleThreads
                .filter(
                  (t) =>
                    category === "All discussions" || t.category === category,
                )
                .map((t) => (
                  <button
                    key={t.id}
                    className="starter-card"
                    onClick={() => openThread(t)}
                  >
                    <span>✧</span>
                    <div>
                      <strong>{t.title}</strong>
                      <p>
                        {t.category} · Start your own version of this
                        conversation
                      </p>
                    </div>
                    <ArrowRight size={16} />
                  </button>
                ))}
            </section>
          )}
        </section>
        <aside>
          <div className="guidelines-card">
            <span className="guidelines-flower">✿</span>
            <h3>A kind little corner</h3>
            <p>A few things that make this place feel like home.</p>
            <ul>
              <li>Be kind to the person behind the avatar.</li>
              <li>Mark spoilers. Let people have their first time.</li>
              <li>Discuss the story, whatever the source.</li>
              <li>Respect creators and each other.</li>
            </ul>
            <span>Many worlds. One community. ♡</span>
          </div>
          <button
            className="accounts-cta"
            onClick={() => app.navigate("/accounts")}
          >
            <Sparkles size={20} />
            <div>
              <strong>Bring your reading history</strong>
              <p>Import MAL, Goodreads, or AniList.</p>
            </div>
            <ArrowRight size={16} />
          </button>
        </aside>
      </div>
      {compose && (
        <Modal
          title="Let’s start a little conversation"
          onClose={() => setCompose(false)}
        >
          <div className="modal-body">
            {!app.communityUser ? (
              sharedForum() ? (
                <CommunityConnection />
              ) : (
                <SignIn />
              )
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  post();
                }}
              >
                {mediaTitle && <div className="pill">About {mediaTitle}</div>}
                <label className="field-label">
                  Discussion title
                  <input
                    required
                    minLength={5}
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="What’s on your mind?"
                  />
                </label>
                <label className="field-label">
                  Category
                  <select
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                  >
                    {[
                      "General",
                      "Anime",
                      "Manga",
                      "Books",
                      "Movies",
                      "Research",
                    ].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  Your message
                  <textarea
                    required
                    minLength={10}
                    maxLength={8000}
                    rows={6}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Share a thought, ask a question, or make a little reading club…"
                  />
                </label>
                <label className="field-label">
                  Chapter / episode scope
                  <input
                    aria-label="Discussion chapter or episode"
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                    maxLength={100}
                    placeholder="Chapter 12, Episode 3, or whole work"
                  />
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={spoiler}
                    onChange={(e) => setSpoiler(e.target.checked)}
                  />
                  This discussion contains spoilers
                </label>
                {error && (
                  <div className="error-box" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button
                    className="button"
                    type="button"
                    onClick={() => setCompose(false)}
                  >
                    Cancel
                  </button>
                  <button className="button primary" disabled={loading}>
                    {loading ? "Planting a conversation…" : "Post discussion"}
                    <Send size={15} />
                  </button>
                </div>
              </form>
            )}
          </div>
        </Modal>
      )}
      {active && (
        <Modal
          title={active.sample ? "A little inspiration" : active.title}
          onClose={closeThread}
          wide
        >
          <div className="modal-body thread-detail">
            {threadLoading && <p role="status">Loading this conversation…</p>}
            <div className="row">
              <span className="pill">{active.category}</span>
              {!!active.spoiler && (
                <span className="spoiler-pill">Spoilers ahead</span>
              )}
              {active.sample && (
                <span className="pill">Conversation example</span>
              )}
            </div>
            {active.sample && <h2>{active.title}</h2>}
            {active.scope && <span className="pill">{active.scope}</span>}
            {active.spoiler ? (
              <Spoiler>
                <p className="thread-body">{active.body}</p>
              </Spoiler>
            ) : (
              <p className="thread-body">{active.body}</p>
            )}
            {app.communityUser && !active.sample && (
              <button
                className="button"
                onClick={async () => {
                  try {
                    const follow = !subscriptions.includes(active.id);
                    await api("/forum/subscriptions", {
                      method: "POST",
                      body: JSON.stringify({ id: active.id, follow }),
                    });
                    setSubscriptions((s) =>
                      follow
                        ? [...s, active.id]
                        : s.filter((id) => id !== active.id),
                    );
                  } catch (e) {
                    app.toast((e as Error).message);
                  }
                }}
              >
                {subscriptions.includes(active.id)
                  ? "Unfollow discussion"
                  : "Follow discussion"}
              </button>
            )}
            {!active.sample && (
              <p className="muted">Shared by {active.author}</p>
            )}
            {active.media_title && (
              <div className="quiet-note">
                One conversation for {active.media_title}, wherever you found
                it.
              </div>
            )}
            {active.sample ? (
              <button
                className="button primary"
                onClick={() => {
                  setTitle(active.title);
                  setBody("");
                  setActive(null);
                  setCompose(true);
                }}
              >
                Start this conversation
                <Plus size={15} />
              </button>
            ) : (
              <>
                <div className="reply-list">
                  <h3>
                    {replies.length}{" "}
                    {replies.length === 1 ? "reply" : "replies"}
                  </h3>
                  {replies.map((r) => (
                    <div className="reply" key={r.id}>
                      <span className="mini-avatar">
                        {r.author.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <strong>{r.author}</strong>
                        {r.spoiler ? (
                          <Spoiler>
                            <p>{r.body}</p>
                          </Spoiler>
                        ) : (
                          <p>{r.body}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {active.locked ? (
                  <div className="quiet-note">
                    <Lock size={16} />
                    This discussion is locked.
                  </div>
                ) : !app.communityUser ? (
                  sharedForum() ? (
                    <CommunityConnection />
                  ) : (
                    <SignIn />
                  )
                ) : (
                  <form
                    className="reply-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendReply();
                    }}
                  >
                    <label className="field-label">
                      Add a little thought
                      <textarea
                        required
                        minLength={2}
                        maxLength={8000}
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        rows={3}
                        placeholder="Join the conversation…"
                      />
                    </label>
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={replySpoiler}
                        onChange={(e) => setReplySpoiler(e.target.checked)}
                      />{" "}
                      Reply contains spoilers
                    </label>
                    <button className="button primary" disabled={loading}>
                      Post reply
                      <Send size={15} />
                    </button>
                  </form>
                )}
                {app.communityUser && (
                  <button
                    className="text-link report-link"
                    onClick={() => setReport(true)}
                  >
                    <Flag size={13} />
                    Report a concern
                  </button>
                )}
              </>
            )}
            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
          </div>
        </Modal>
      )}
      {report && active && (
        <Modal
          title="Help keep this corner kind"
          onClose={() => setReport(false)}
        >
          <form
            className="modal-body"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("/forum/" + active.id + "/report", {
                  method: "POST",
                  body: JSON.stringify({ reason }),
                });
                setReport(false);
                setReason("");
                app.toast("Report sent to the owner for review.");
              } catch (err) {
                app.toast((err as Error).message);
              }
            }}
          >
            <label className="field-label">
              What happened?
              <textarea
                required
                minLength={5}
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <button className="button primary">Send report</button>
          </form>
        </Modal>
      )}
    </>
  );
}
