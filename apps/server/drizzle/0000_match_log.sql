CREATE TABLE `match_excluded` (
	`match_id` text NOT NULL,
	`game_id` text NOT NULL,
	PRIMARY KEY(`match_id`, `game_id`),
	FOREIGN KEY (`match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `match_players` (
	`match_id` text NOT NULL,
	`player_ref` text NOT NULL,
	`player_kind` text NOT NULL,
	`nickname` text NOT NULL,
	`device` text NOT NULL,
	`in_app` text NOT NULL,
	`is_host` integer NOT NULL,
	`left_at` integer,
	`end_reason` text,
	`final_rank` integer,
	`score` integer,
	PRIMARY KEY(`match_id`, `player_ref`),
	FOREIGN KEY (`match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `match_players_player_ref` ON `match_players` (`player_ref`);--> statement-breakpoint
CREATE TABLE `match_rounds` (
	`match_id` text NOT NULL,
	`round_no` integer NOT NULL,
	`game_id` text NOT NULL,
	`game_version` integer NOT NULL,
	`source` text NOT NULL,
	`difficulty` text NOT NULL,
	`player_count` integer,
	PRIMARY KEY(`match_id`, `round_no`),
	FOREIGN KEY (`match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `matches` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`room_code` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`status` text NOT NULL,
	`host_ref` text NOT NULL,
	`player_count` integer NOT NULL,
	`round_count` integer NOT NULL,
	`difficulty` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `matches_started_at` ON `matches` (`started_at`);