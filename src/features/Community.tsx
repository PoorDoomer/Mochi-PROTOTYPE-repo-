import { sharedForum } from "../core/community";
import { CommunityConnection } from "../components/CommunityConnection";
import { useMemo, useState, useEffect, useRef } from "react";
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
  Clock,
  Flame,
  Link2,
} from "lucide-react";
import { useUrlState } from "../core/navigation";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { catalog, sampleThreads } from "../core/catalog";
import { Modal, SignIn, Empty, Cover } from "../components/ui";
import { api } from "../providers";
import type { Media, Thread } from "../core/types";
import { normalizedTitle } from "../../shared/media-identity";
import { canWatchVideo } from "../core/nativeStreaming";

const REPLY_PAGE_SIZE = 50;
interface ForumReply {
  id: string;
  author: string;
  body: string;
  spoiler: number;
  created_at: string;
}
interface ForumThreadResponse {
  thread: Thread;
  replies: ForumReply[];
  total?: number;
  limit?: number;
  hasMore?: boolean;
  nextCursor?: string | null;
}
function replyMeta(response: ForumThreadResponse, fallbackTotal: number) {
  const nextCursor =
    typeof response.nextCursor === "string" && response.nextCursor
      ? response.nextCursor
      : null;
  const candidates = [response.total, response.thread?.replies, fallbackTotal];
  const total = Math.max(
    0,
    Math.floor(
      candidates.find(
        (value): value is number =>
          typeof value === "number" && Number.isFinite(value),
      ) ?? 0,
    ),
  );
  return {
    nextCursor,
    total,
    hasMore: nextCursor !== null && response.hasMore !== false,
  };
}
function mergeReplies(current: ForumReply[], incoming: ForumReply[]) {
  const byId = new Map<string, ForumReply>();
  for (const item of [...current, ...incoming])
    if (item?.id) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => {
    const timeA = a.created_at || "",
      timeB = b.created_at || "";
    if (timeA !== timeB) return timeA < timeB ? -1 : 1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
}

function relativeTime(date: string) {
  const stamp = new Date(date).getTime();
  if (!Number.isFinite(stamp)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - stamp) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  if (seconds < 604800) return Math.floor(seconds / 86400) + "d ago";
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function Spoiler({
  children,
  reason,
}: {
  children: React.ReactNode;
  reason?: string;
}) {
  const [show, setShow] = useState(false);
  return show ? (
    <div>{children}</div>
  ) : (
    <button className="button spoiler-reveal" onClick={() => setShow(true)}>
      {reason ? "Reveal spoiler · " + reason : "Reveal spoiler"}
    </button>
  );
}

function scopeNumber(scope: string) {
  const episode = /^episode:s\d+:e(\d+(?:\.\d+)?)$/i.exec(scope);
  if (episode) return { kind: "episode" as const, number: Number(episode[1]) };
  const chapter = /^chapter:(?:v\d+:)?(\d+(?:\.\d+)?)$/i.exec(scope);
  if (chapter) return { kind: "chapter" as const, number: Number(chapter[1]) };
  return null;
}

const videoCategories = new Set(["Anime", "Movies"]);
export function Community() {
  const app = useApp();
  const tr = translator(app.prefs.language);
  const video = canWatchVideo();
  const [filters, setFilters] = useUrlState(app, {
    category: "All discussions",
    sort: "new",
    q: "",
    media: "",
    title: "",
    scope: "",
    following: false as boolean,
    feed: "all",
    thread: "",
  });
  const {
    category,
    q: query,
    media: mediaFilter,
    title: mediaTitle,
    scope: scopeFilter,
    feed,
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
      thread: "",
    }));
  const [threadLoading, setThreadLoading] = useState(false);
  const [loadingMoreReplies, setLoadingMoreReplies] = useState(false);
  const [replyTotal, setReplyTotal] = useState(0);
  const [replyNextCursor, setReplyNextCursor] = useState<string | null>(null);
  const [replyHasMore, setReplyHasMore] = useState(false);
  const [compose, setCompose] = useState(false),
    [active, setActive] = useState<Thread | null>(null),
    [replies, setReplies] = useState<ForumReply[]>([]),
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
    setScope(scopeFilter);
  }, [scopeFilter]);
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
    }
    return () => controller.abort();
  }, [app.communityUser?.id]);
  useEffect(() => () => threadRequest.current?.abort(), []);
  function closeThread() {
    threadRequest.current?.abort();
    setActive(null);
    setThreadLoading(false);
    setLoadingMoreReplies(false);
    setReplyNextCursor(null);
    setReplyHasMore(false);
    if (filters.thread)
      setFilters((f) => (f.thread ? { ...f, thread: "" } : f));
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
    setReplyTotal(t.replies || 0);
    setReplyNextCursor(null);
    setReplyHasMore(false);
    setLoadingMoreReplies(false);
    setThreadLoading(!t.sample);
    // Record the deep link before the dialog pushes its history entry so the
    // browser state marker and ?thread= query stay in sync.
    setFilters((f) => (f.thread === t.id ? f : { ...f, thread: t.id }));
    if (!t.sample)
      try {
        const d = await api<ForumThreadResponse>("/forum/" + t.id, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const meta = replyMeta(d, t.replies || 0);
        setActive(d.thread);
        setReplies(Array.isArray(d.replies) ? d.replies : []);
        setReplyTotal(meta.total);
        setReplyNextCursor(meta.nextCursor);
        setReplyHasMore(meta.hasMore);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setThreadLoading(false);
      }
  }
  async function loadMoreReplies() {
    if (
      !active ||
      active.sample ||
      !replyNextCursor ||
      loadingMoreReplies
    )
      return;
    const threadId = active.id;
    const cursor = replyNextCursor;
    threadRequest.current?.abort();
    const controller = new AbortController();
    threadRequest.current = controller;
    setLoadingMoreReplies(true);
    setError("");
    try {
      const d = await api<ForumThreadResponse>(
        "/forum/" +
          threadId +
          "?limit=" +
          REPLY_PAGE_SIZE +
          "&cursor=" +
          encodeURIComponent(cursor),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      const meta = replyMeta(d, replyTotal);
      setActive(d.thread || active);
      setReplies((current) =>
        mergeReplies(current, Array.isArray(d.replies) ? d.replies : []),
      );
      setReplyTotal(meta.total);
      setReplyNextCursor(meta.nextCursor);
      setReplyHasMore(meta.hasMore);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoadingMoreReplies(false);
    }
  }
  // Deep links such as /community?thread=<id> open the same conversation once
  // the thread list (or sample list) resolves.
  useEffect(() => {
    const id = filters.thread;
    if (!id || active?.id === id) return;
    const found =
      app.threads.find((t) => t.id === id) ||
      sampleThreads.find((t) => t.id === id);
    if (found) void openThread(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.thread, app.threads]);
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
    const threadId = active.id;
    setLoading(true);
    setError("");
    try {
      const d = await api<{
        ok: boolean;
        id?: string;
        reply?: ForumReply;
        total?: number;
      }>("/forum/" + threadId + "/replies", {
        method: "POST",
        body: JSON.stringify({
          body: reply,
          spoiler: replySpoiler,
          scope: active.scope || scopeFilter || undefined,
        }),
      });
      setReply("");
      setReplySpoiler(false);
      if (d.reply) {
        const nextTotal =
          typeof d.total === "number" && Number.isFinite(d.total)
            ? d.total
            : Math.max(replyTotal, replies.length) + 1;
        setReplies((current) => mergeReplies(current, [d.reply!]));
        setReplyTotal((current) => Math.max(current, nextTotal));
        setActive((current) =>
          current && current.id === threadId
            ? { ...current, replies: nextTotal }
            : current,
        );
      } else {
        // Older servers do not return the created reply; refresh this thread.
        await openThread(active);
      }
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
  const mediaByTitle = useMemo(() => {
    const map = new Map<string, Media>();
    for (const m of catalog) map.set(normalizedTitle(m.title), m);
    for (const e of app.entries) map.set(normalizedTitle(e.media.title), e.media);
    return map;
  }, [app.entries]);
  const entryByTitle = useMemo(() => {
    const map = new Map<string, (typeof app.entries)[number]>();
    for (const e of app.entries) map.set(normalizedTitle(e.media.title), e);
    return map;
  }, [app.entries]);
  function mediaForThread(t: Thread): Media | undefined {
    if (!t.media_title) return undefined;
    return mediaByTitle.get(normalizedTitle(t.media_title));
  }
  function aheadOfProgress(t: Thread) {
    if (!t.spoiler || !t.scope || !t.media_title) return null;
    const entry = entryByTitle.get(normalizedTitle(t.media_title));
    if (!entry) return null;
    const parsed = scopeNumber(t.scope);
    if (!parsed) return null;
    if (parsed.kind === "episode" && ["anime", "series"].includes(entry.media.kind))
      return entry.progress < parsed.number
        ? `You're on episode ${entry.progress}`
        : null;
    return null;
  }
  const shelfTitles = useMemo(
    () =>
      new Set(
        app.entries.map((e) => normalizedTitle(e.media.title)),
      ),
    [app.entries],
  );
  const needle = query.trim().toLowerCase();
  const filtered = app.threads
    .filter((t) => {
      const threadMediaTitle = t.media_title
        ? normalizedTitle(t.media_title)
        : "";
      if (feed === "shelves" && !shelfTitles.has(threadMediaTitle)) return false;
      if (feed === "following" && !subscriptions.includes(t.id)) return false;
      if (
        feed === "chapters" &&
        !/^(chapter|episode):/i.test(t.scope || "")
      )
        return false;
      if (feed === "trending" && (t.votes || 0) <= 0 && (t.replies || 0) < 2)
        return false;
      return (
        (!filters.following || subscriptions.includes(t.id)) &&
        (category === "All discussions" || t.category === category) &&
        (!mediaFilter || t.media_id === mediaFilter) &&
        (!scopeFilter || t.scope === scopeFilter) &&
        (t.title + " " + t.body).toLowerCase().includes(needle)
      );
    })
    .sort((a, b) => {
      if (feed === "trending") return b.votes - a.votes || b.replies - a.replies;
      if (filters.sort === "votes") return b.votes - a.votes;
      if (filters.sort === "replies") return b.replies - a.replies;
      return b.created_at.localeCompare(a.created_at);
    });
  const activeAhead = active ? aheadOfProgress(active) : null;
  const displayedReplyCount = Math.max(replyTotal, replies.length);
  const canLoadMoreReplies = replyHasMore && !!replyNextCursor;
  async function copyThreadLink(t: Thread) {
    try {
      const url = new URL(location.href);
      url.searchParams.set("thread", t.id);
      if (t.media_id) url.searchParams.set("media", t.media_id);
      if (t.media_title) url.searchParams.set("title", t.media_title);
      if (t.scope) url.searchParams.set("scope", t.scope);
      await navigator.clipboard.writeText(url.href);
      app.toast("Conversation link copied ♡");
    } catch {
      app.toast("Couldn't copy the conversation link.");
    }
  }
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
      <div className="intro-banner community-intro">
        {app.prefs.mascot && (
          <img src="/assets/sprouts-5.webp" width="100" height="100" alt="" />
        )}
        <div>
          <h2>{mediaTitle || tr("What are you into lately?")}</h2>
          <p>
            {video
              ? tr(
                  "Discuss a title, chapter or episode with people from every source.",
                )
              : tr(
                  "Discuss a title or chapter with readers from every source.",
                )}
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
          {tr("Start a discussion")}
        </button>
      </div>
      {mediaFilter && (
        <div className="media-discussion-filter">
          <BookOpen size={18} />
          <span>
            Discussing <strong>{mediaTitle || mediaFilter}</strong>
            {scopeFilter ? " · " + scopeFilter.replace(/^chapter:/, "Chapter ").replace(/^episode:s(\d+):e(\d+)/, "S$1 E$2") : ""}
          </span>
          <button className="text-link" onClick={() => setMediaFilter("")}>
            {tr("Show all discussions")}
          </button>
        </div>
      )}
      <div className="community-layout">
        <section>
          <div className="community-feed-tabs" role="tablist" aria-label="Community feeds">
            {[
              ["all", "All discussions", MessageCircle],
              ["shelves", "For your shelves", BookOpen],
              ["trending", "Trending", Flame],
              ["chapters", "Chapter clubs", Sparkles],
              ...(app.communityUser
                ? ([["following", "Following", ArrowRight]] as const)
                : []),
            ].map(([id, label, Icon]) => (
              <button
                key={id as string}
                role="tab"
                aria-selected={feed === id}
                className={feed === id ? "active" : ""}
                onClick={() =>
                  setFilters((f) => ({
                    ...f,
                    feed: id as string,
                    ...(id === "trending" ? { sort: "votes" } : {}),
                  }))
                }
              >
                <Icon size={15} />
                {tr(label as string)}
              </button>
            ))}
          </div>
          <div className="library-tabs community-category-tabs">
            {[
              ["All discussions", "All discussions"],
              ["Anime", "Anime"],
              ["Manga", "Manga"],
              ["Books", "Books"],
              ["Movies", "Movies"],
              ["Research", "Papers"],
              ["General", "General"],
            ].map(([value, label]) => {
              const nativeOnly = !video && videoCategories.has(value);
              return (
                <button
                  key={value}
                  className={
                    (category === value ? "active " : "") +
                    (nativeOnly ? "native-only" : "")
                  }
                  aria-pressed={category === value}
                  aria-label={tr(label)}
                  aria-description={
                    nativeOnly ? tr("Native apps only") : undefined
                  }
                  title={
                    nativeOnly ? tr("Watch in the Mochi apps") : undefined
                  }
                  onClick={() => setCategory(value)}
                >
                  {tr(label)}
                  {nativeOnly && (
                    <span
                      className="native-only-tag"
                      aria-hidden="true"
                    >
                      {tr("In apps")}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="filter-bar community-filter-bar">
            <div className="inline-search">
              <Search size={17} />
              <input
                placeholder={tr("Find a conversation…")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tr("Search discussions")}
              />
            </div>
            <select
              aria-label={tr("Sort discussions")}
              value={filters.sort}
              onChange={(e) =>
                setFilters((f) => ({ ...f, sort: e.target.value }))
              }
            >
              <option value="new">{tr("Newest first")}</option>
              <option value="replies">{tr("Most replies")}</option>
              <option value="votes">{tr("Most votes")}</option>
            </select>
          </div>
          <div className="thread-list">
            {filtered.map((t) => {
              const media = mediaForThread(t);
              const blocked = aheadOfProgress(t);
              return (
                <article className="thread-card" key={t.id}>
                  <button
                    className="vote-button"
                    aria-label={"Vote for " + t.title}
                    onClick={() => vote(t)}
                  >
                    <ArrowUp size={17} />
                    <span>{t.votes}</span>
                  </button>
                  <div className="thread-cover" aria-hidden="true">
                    {media ? (
                      <Cover media={media} />
                    ) : (
                      <span className="thread-cover-fallback">
                        {(t.media_title || t.category || "M").slice(0, 1)}
                      </span>
                    )}
                  </div>
                  <div className="thread-main">
                    <div className="row thread-badges">
                      <span className="pill">{t.category}</span>
                      {t.scope && (
                        <span className="pill scope-pill">
                          {t.scope
                            .replace(/^chapter:/, "Ch. ")
                            .replace(/^episode:s(\d+):e(\d+)/, "S$1 E$2")}
                        </span>
                      )}
                      {!!t.spoiler && (
                        <span className="spoiler-pill">{tr("Spoilers")}</span>
                      )}
                      {!!t.locked && (
                        <span className="pill">
                          <Lock size={11} />
                          {tr("Locked")}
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
                      <span className="thread-media">
                        {media ? media.title : t.media_title}
                      </span>
                    )}
                    <p className="thread-excerpt">
                      {t.spoiler || blocked
                        ? blocked
                          ? "Spoiler hidden · " + blocked
                          : "Spoiler hidden · open to reveal"
                        : t.body.length > 180
                          ? t.body.slice(0, 180) + "…"
                          : t.body}
                    </p>
                    <div className="thread-meta">
                      <span className="mini-avatar">
                        {t.author.slice(0, 1).toUpperCase()}
                      </span>
                      <span>{t.author}</span>
                      <span>·</span>
                      <time dateTime={t.created_at} title={new Date(t.created_at).toLocaleString()}>
                        {relativeTime(t.created_at)}
                      </time>
                      <button
                        className="text-link"
                        onClick={() => openThread(t)}
                      >
                        <MessageCircle size={13} />
                        {t.replies} {t.replies === 1 ? "reply" : "replies"}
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
              );
            })}
          </div>
          {!filtered.length && !app.forumError && (
            <Empty
              icon={MessageCircle}
              title={
                mediaFilter
                  ? "A first conversation is a special thing"
                  : feed === "shelves"
                    ? "Save a title to see its conversations"
                    : "A little quiet before the conversation"
              }
              body={
                feed === "shelves"
                  ? "Titles in your library will surface their threads here."
                  : "Start a discussion, ask a question, or share something that stayed with you."
              }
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
                      ["General", "General"],
                      ...(video
                        ? [
                            ["Anime", "Anime"],
                            ["Movies", "Movies"],
                          ]
                        : []),
                      ["Manga", "Manga"],
                      ["Books", "Books"],
                      ["Research", "Papers"],
                    ].map(([value, label]) => (
                      <option key={value} value={value}>
                        {tr(label)}
                      </option>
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
            {(() => {
              const media = mediaForThread(active);
              return media ? (
                <div className="thread-detail-media">
                  <div className="thread-detail-cover">
                    <Cover media={media} />
                  </div>
                  <div>
                    <strong>{media.title}</strong>
                    <small>
                      {[media.creator, media.year || "", media.source]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                </div>
              ) : active.media_title ? (
                <div className="quiet-note">
                  One conversation for {active.media_title}, wherever you found
                  it.
                </div>
              ) : null;
            })()}
            <div className="row">
              <span className="pill">{active.category}</span>
              {active.scope && (
                <span className="pill">
                  {active.scope
                    .replace(/^chapter:/, "Chapter ")
                    .replace(/^episode:s(\d+):e(\d+)/, "Season $1 · Episode $2")}
                </span>
              )}
              {!!active.spoiler && (
                <span className="spoiler-pill">Spoilers ahead</span>
              )}
              {active.sample && (
                <span className="pill">Conversation example</span>
              )}
            </div>
            {active.sample && <h2>{active.title}</h2>}
            {active.spoiler ? (
              <Spoiler reason={activeAhead || undefined}>
                <p className="thread-body">{active.body}</p>
              </Spoiler>
            ) : (
              <p className="thread-body">{active.body}</p>
            )}
            {activeAhead && (
              <div className="spoiler-shield-note" role="note">
                <Clock size={14} /> {activeAhead} — spoilers stay hidden until
                you catch up.
              </div>
            )}
            <div className="thread-detail-meta">
              {!active.sample && (
                <span className="muted">Shared by {active.author}</span>
              )}
              {!active.sample && (
                <time dateTime={active.created_at} title={new Date(active.created_at).toLocaleString()}>
                  {relativeTime(active.created_at)}
                </time>
              )}
            </div>
            <div className="thread-detail-actions">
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
                <button
                  className="button"
                  onClick={() => void copyThreadLink(active)}
                >
                  <Link2 size={14} /> Copy link
                </button>
              )}
            </div>
            {active.sample ? (
              <button
                className="button primary"
                onClick={() => {
                  setTitle(active.title);
                  setBody("");
                  setActive(null);
                  if (filters.thread)
                    setFilters((f) => ({ ...f, thread: "" }));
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
                    {displayedReplyCount}{" "}
                    {displayedReplyCount === 1 ? "reply" : "replies"}
                  </h3>
                  {replies.map((r) => (
                    <div className="reply" key={r.id}>
                      <span className="mini-avatar">
                        {r.author.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <strong>{r.author}</strong>
                        {r.created_at && (
                          <small className="reply-time">
                            {relativeTime(r.created_at)}
                          </small>
                        )}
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
                  {canLoadMoreReplies && (
                    <div className="reply-pagination">
                      <button
                        type="button"
                        className="button"
                        disabled={loadingMoreReplies}
                        aria-busy={loadingMoreReplies}
                        onClick={() => void loadMoreReplies()}
                      >
                        {loadingMoreReplies
                          ? "Loading more replies…"
                          : "Load more replies"}
                      </button>
                      {displayedReplyCount > replies.length && (
                        <span className="muted" role="status">
                          Showing {replies.length} of {displayedReplyCount}{" "}
                          replies
                        </span>
                      )}
                    </div>
                  )}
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
