CREATE TABLE `places` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`maps_url` text,
	`created_by` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `places_name_key_idx` ON `places` (`name_key`);--> statement-breakpoint
ALTER TABLE `plan_entries` ADD `place_id` integer REFERENCES places(id);--> statement-breakpoint
CREATE INDEX `plan_entries_place_idx` ON `plan_entries` (`place_id`,`date`);