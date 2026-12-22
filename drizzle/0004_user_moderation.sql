CREATE TABLE `user_bans` (
	`user_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`reason` text NOT NULL DEFAULT '',
	`created_at` text NOT NULL
);
