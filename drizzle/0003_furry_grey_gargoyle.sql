ALTER TABLE `threads` ADD `channel` text DEFAULT 'thread' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `threads_comment_target` ON `threads` (`media_id`,`scope`) WHERE "threads"."channel"='comments';--> statement-breakpoint
CREATE INDEX `replies_thread_cursor` ON `replies` (`thread_id`,`created_at`,`id`);