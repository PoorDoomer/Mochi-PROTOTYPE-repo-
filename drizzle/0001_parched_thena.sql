CREATE TABLE `rate_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rate_key_created` ON `rate_limits` (`key`,`created_at`);--> statement-breakpoint
CREATE INDEX `rate_created` ON `rate_limits` (`created_at`);--> statement-breakpoint
CREATE INDEX `replies_thread_created` ON `replies` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `reports_thread` ON `reports` (`thread_id`);--> statement-breakpoint
CREATE INDEX `threads_created` ON `threads` (`created_at`);--> statement-breakpoint
CREATE INDEX `threads_author_created` ON `threads` (`author_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `threads_media` ON `threads` (`media_id`);--> statement-breakpoint
CREATE INDEX `votes_thread` ON `votes` (`thread_id`);