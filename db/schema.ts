import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
});
export const threads = sqliteTable(
  "threads",
  {
    id: text("id").primaryKey(),
    mediaId: text("media_id"),
    mediaTitle: text("media_title"),
    scope: text("scope").notNull().default(""),
    channel: text("channel").notNull().default("thread"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    authorId: text("author_id").notNull(),
    author: text("author").notNull(),
    category: text("category").notNull(),
    spoiler: integer("spoiler").notNull().default(0),
    locked: integer("locked").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("threads_created").on(t.createdAt),
    index("threads_author_created").on(t.authorId, t.createdAt),
    index("threads_media").on(t.mediaId),
    uniqueIndex("threads_comment_target")
      .on(t.mediaId, t.scope)
      .where(sql`${t.channel}='comments'`),
  ],
);
export const replies = sqliteTable(
  "replies",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    authorId: text("author_id").notNull(),
    author: text("author").notNull(),
    body: text("body").notNull(),
    spoiler: integer("spoiler").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("replies_thread_created").on(t.threadId, t.createdAt),
    index("replies_thread_cursor").on(t.threadId, t.createdAt, t.id),
  ],
);
export const votes = sqliteTable(
  "votes",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [index("votes_thread").on(t.threadId)],
);
export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    userId: text("user_id").notNull(),
    reason: text("reason").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("reports_thread").on(t.threadId)],
);
export const rateLimits = sqliteTable(
  "rate_limits",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("rate_key_created").on(t.key, t.createdAt),
    index("rate_created").on(t.createdAt),
  ],
);
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
export const workspaces = sqliteTable("workspaces", {
  userId: text("user_id").primaryKey(),
  version: integer("version").notNull(),
  payload: text("payload").notNull(),
  updatedAt: text("updated_at").notNull(),
});
export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    provider: text("provider").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [index("connections_user").on(t.userId)],
);
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    threadId: text("thread_id").notNull(),
  },
  (t) => [index("subscriptions_user").on(t.userId)],
);
