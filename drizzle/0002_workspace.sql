CREATE TABLE workspaces(user_id TEXT PRIMARY KEY NOT NULL,version INTEGER NOT NULL,payload TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE connections(id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,provider TEXT NOT NULL,payload TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX connections_user ON connections(user_id);
--> statement-breakpoint
CREATE TABLE subscriptions(id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,thread_id TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX subscriptions_user ON subscriptions(user_id);
--> statement-breakpoint
ALTER TABLE threads ADD COLUMN scope TEXT NOT NULL DEFAULT '';

--> statement-breakpoint
ALTER TABLE replies ADD COLUMN spoiler INTEGER NOT NULL DEFAULT 0;
