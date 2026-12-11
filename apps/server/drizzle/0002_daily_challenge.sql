CREATE TABLE `daily_challenges` (
	`date` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`seed` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `daily_records` (
	`date` text NOT NULL,
	`game_id` text NOT NULL,
	`player_ref` text NOT NULL,
	`nickname` text NOT NULL,
	`started_at` integer NOT NULL,
	`time_ms` integer,
	`finished_at` integer,
	PRIMARY KEY(`date`, `player_ref`)
);
--> statement-breakpoint
CREATE INDEX `daily_records_rank` ON `daily_records` (`date`,`time_ms`,`finished_at`);--> statement-breakpoint
CREATE INDEX `daily_records_started_at` ON `daily_records` (`started_at`);