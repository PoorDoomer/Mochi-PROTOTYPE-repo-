import { json, clean } from "./security.mjs";
import { chapterScope, episodeScope } from "../shared/media-identity.ts";
export function discussionTarget(input) {
  const work = typeof input.work === "string" ? input.work.trim() : "";
  let scope = typeof input.scope === "string" ? input.scope : "work";
  if (!work || work.length > 300 || /[\u0000-\u001f]/.test(work))
    throw Error("Invalid discussion work identity.");
  if (
    !/^(?:work|chapter:(?:v\d+(?:\.\d+)?:)?\d+(?:\.\d+)?|episode:s\d+:e\d+|section:[a-z0-9-]{1,80})$/.test(
      scope,
    ) ||
    scope.length > 100
  )
    throw Error("Invalid chapter or episode scope.");
  const chapter = scope.match(/^chapter:(?:v([\d.]+):)?([\d.]+)$/);
  const episode = scope.match(/^episode:s(\d+):e(\d+)$/);
  if (chapter) scope = chapterScope(chapter[2], chapter[1]);
  if (episode) scope = episodeScope(episode[1], episode[2]);
  if (!scope) throw Error("Invalid chapter or episode scope.");
  return { work, scope };
}
export async function readDiscussion(u, db, user) {
  const { work, scope } = discussionTarget(Object.fromEntries(u.searchParams));
  const thread = await db
    .prepare(
      "SELECT id,title,locked FROM threads WHERE media_id=? AND scope=? AND channel='comments'",
    )
    .bind(work, scope)
    .first();
  if (!thread) return json({ thread: null, comments: [], next: null });
  const cursor = u.searchParams.get("cursor");
  let boundary = [];
  if (cursor) {
    const parts = cursor.split("|");
    if (
      parts.length !== 2 ||
      !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(parts[0]) ||
      !/^[\w-]{1,100}$/.test(parts[1])
    )
      throw Error("Invalid comments cursor.");
    boundary = parts;
  }
  const r = await db
    .prepare(
      "SELECT id,author,body,spoiler,created_at,author_id=? AS mine FROM replies WHERE thread_id=?" +
        (cursor ? " AND (created_at,id)<(?,?)" : "") +
        " ORDER BY created_at DESC,id DESC LIMIT 31",
    )
    .bind(user?.id || "", thread.id, ...boundary)
    .all();
  const comments = r.results.slice(0, 30),
    last = comments.at(-1);
  return json({
    thread,
    comments,
    next: r.results.length > 30 ? last.created_at + "|" + last.id : null,
  });
}
export async function postComment(p, db, user) {
  const { work, scope } = discussionTarget(p),
    content = clean(p.body, 8000),
    title = clean(p.title, 200);
  if (content.length < 2)
    throw Error("Write a comment of at least two characters.");
  const id = p.requestId || crypto.randomUUID();
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id))
    throw Error("Invalid comment request identity.");
  // The partial unique index, not a client-side lookup, makes creation atomic.
  await db
    .prepare(
      "INSERT OR IGNORE INTO threads(id,media_id,media_title,title,body,author_id,author,category,spoiler,scope,channel,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      crypto.randomUUID(),
      work,
      title,
      title + " · " + scope,
      "Shared reader comments",
      user.id,
      user.name,
      "General",
      0,
      scope,
      "comments",
      new Date().toISOString(),
    )
    .run();
  const thread = await db
    .prepare(
      "SELECT id,locked FROM threads WHERE media_id=? AND scope=? AND channel='comments'",
    )
    .bind(work, scope)
    .first();
  if (thread.locked)
    return json(
      { error: "Comments on this part are locked by a moderator." },
      403,
    );
  const prior = await db
    .prepare("SELECT author_id,thread_id,body,spoiler FROM replies WHERE id=?")
    .bind(id)
    .first();
  if (prior)
    return prior.author_id === user.id &&
      prior.thread_id === thread.id &&
      prior.body === content &&
      prior.spoiler === (p.spoiler ? 1 : 0)
      ? json({ id, threadId: thread.id }, 201)
      : json(
          {
            error:
              "This comment request was already used. Write a new comment.",
          },
          409,
        );
  const inserted = await db
    .prepare(
      "INSERT OR IGNORE INTO replies(id,thread_id,author_id,author,body,spoiler,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM threads WHERE id=? AND locked=0) RETURNING id",
    )
    .bind(
      id,
      thread.id,
      user.id,
      user.name,
      content,
      p.spoiler ? 1 : 0,
      new Date().toISOString(),
      thread.id,
    )
    .first();
  if (!inserted) {
    const prior = await db
      .prepare(
        "SELECT author_id,thread_id,body,spoiler FROM replies WHERE id=?",
      )
      .bind(id)
      .first();
    if (
      prior?.author_id === user.id &&
      prior.thread_id === thread.id &&
      prior.body === content &&
      prior.spoiler === (p.spoiler ? 1 : 0)
    )
      return json({ id, threadId: thread.id }, 201);
    if (prior)
      return json(
        { error: "This comment request id was already used." },
        409,
      );
    return json(
      { error: "Comments on this part are locked by a moderator." },
      403,
    );
  }
  return json({ id, threadId: thread.id }, 201);
}

export async function changeComment(p, db, user) {
  const { work, scope } = discussionTarget(p);
  if (
    !["edit", "delete"].includes(p.action) ||
    typeof p.id !== "string" ||
    p.id.length > 100
  )
    throw Error("Invalid comment change.");
  const remove = p.action === "delete";
  const text = clean(p.body, 8000);
  if (!remove && text.length < 2)
    throw Error("Write a comment of at least two characters.");
  const statement = remove
    ? "DELETE FROM replies"
    : "UPDATE replies SET body=?,spoiler=?";
  const changed = await db
    .prepare(
      statement +
        " WHERE id=? AND author_id=? AND thread_id IN (SELECT id FROM threads WHERE channel='comments' AND media_id=? AND scope=? AND locked=0) RETURNING id",
    )
    .bind(
      ...(remove ? [] : [text, p.spoiler ? 1 : 0]),
      p.id,
      user.id,
      work,
      scope,
    )
    .first();
  return changed
    ? json({ ok: true })
    : json(
        {
          error: "Only your own comments in an open discussion can be changed.",
        },
        403,
      );
}
