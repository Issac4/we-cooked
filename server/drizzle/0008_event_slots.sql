ALTER TABLE `plan_events` ADD `kind` text DEFAULT 'days' NOT NULL;--> statement-breakpoint
ALTER TABLE `plan_events` ADD `after_row_id` integer REFERENCES plan_rows(id);--> statement-breakpoint
ALTER TABLE `plan_events` ADD `time` text;--> statement-breakpoint
ALTER TABLE `plan_events` ADD `color` text DEFAULT 'lavender' NOT NULL;