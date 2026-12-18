-- The migrator runs this inside a transaction, where PRAGMA foreign_keys has no
-- effect, so there is none here. No other table references the four rebuilt
-- tables, so dropping and renaming them breaks no link.
CREATE TABLE `__new_api_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`prefix` text NOT NULL,
	`key_hash` text NOT NULL,
	`scope` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "api_keys_scope_check" CHECK(scope in ('read', 'write'))
);
--> statement-breakpoint
INSERT INTO `__new_api_keys`("id", "user_id", "name", "prefix", "key_hash", "scope", "created_at", "last_used_at") SELECT "id", "user_id", "name", "prefix", "key_hash", "scope", "created_at", "last_used_at" FROM `api_keys`;--> statement-breakpoint
DROP TABLE `api_keys`;--> statement-breakpoint
ALTER TABLE `__new_api_keys` RENAME TO `api_keys`;--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_key_hash_unique` ON `api_keys` (`key_hash`);--> statement-breakpoint
CREATE INDEX `api_keys_user_idx` ON `api_keys` (`user_id`);--> statement-breakpoint
CREATE INDEX `recipes_cover_photo_idx` ON `recipes` (`cover_photo`);--> statement-breakpoint
CREATE INDEX `reset_tokens_user_idx` ON `reset_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `__new_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recipe_id` integer NOT NULL,
	`author_id` integer,
	`body` text NOT NULL,
	`rating` integer,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "comments_rating_check" CHECK(rating is null or rating between 1 and 5)
);
--> statement-breakpoint
INSERT INTO `__new_comments`("id", "recipe_id", "author_id", "body", "rating", "created_at", "edited_at") SELECT "id", "recipe_id", "author_id", "body", "rating", "created_at", "edited_at" FROM `comments`;--> statement-breakpoint
DROP TABLE `comments`;--> statement-breakpoint
ALTER TABLE `__new_comments` RENAME TO `comments`;--> statement-breakpoint
CREATE INDEX `comments_recipe_idx` ON `comments` (`recipe_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_plan_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`row_id` integer NOT NULL,
	`recipe_id` integer,
	`label` text NOT NULL,
	`place_id` integer,
	`position` integer NOT NULL,
	`created_by` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`row_id`) REFERENCES `plan_rows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "plan_entries_recipe_or_place_check" CHECK(recipe_id is null or place_id is null)
);
--> statement-breakpoint
INSERT INTO `__new_plan_entries`("id", "date", "row_id", "recipe_id", "label", "place_id", "position", "created_by", "created_at") SELECT "id", "date", "row_id", "recipe_id", "label", "place_id", "position", "created_by", "created_at" FROM `plan_entries`;--> statement-breakpoint
DROP TABLE `plan_entries`;--> statement-breakpoint
ALTER TABLE `__new_plan_entries` RENAME TO `plan_entries`;--> statement-breakpoint
CREATE INDEX `plan_entries_date_idx` ON `plan_entries` (`date`);--> statement-breakpoint
CREATE INDEX `plan_entries_recipe_idx` ON `plan_entries` (`recipe_id`,`date`);--> statement-breakpoint
CREATE INDEX `plan_entries_place_idx` ON `plan_entries` (`place_id`,`date`);--> statement-breakpoint
CREATE TABLE `__new_plan_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`away` integer NOT NULL,
	`kind` text DEFAULT 'days' NOT NULL,
	`after_row_id` integer,
	`time` text,
	`duration_min` integer,
	`color` text DEFAULT 'lavender' NOT NULL,
	`created_by` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`after_row_id`) REFERENCES `plan_rows`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "plan_events_kind_check" CHECK(kind in ('days', 'between'))
);
--> statement-breakpoint
INSERT INTO `__new_plan_events`("id", "name", "from_date", "to_date", "away", "kind", "after_row_id", "time", "duration_min", "color", "created_by", "created_at") SELECT "id", "name", "from_date", "to_date", "away", "kind", "after_row_id", "time", "duration_min", "color", "created_by", "created_at" FROM `plan_events`;--> statement-breakpoint
DROP TABLE `plan_events`;--> statement-breakpoint
ALTER TABLE `__new_plan_events` RENAME TO `plan_events`;--> statement-breakpoint
CREATE INDEX `plan_events_range_idx` ON `plan_events` (`from_date`,`to_date`);