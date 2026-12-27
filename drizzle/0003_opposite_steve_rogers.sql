CREATE TABLE `portfolio_backups` (
	`id` text PRIMARY KEY NOT NULL,
	`epoch` integer NOT NULL,
	`version` integer NOT NULL,
	`day` text NOT NULL,
	`saved` integer NOT NULL,
	`kind` text NOT NULL,
	`digest` text NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `portfolio_history` (
	`epoch` integer PRIMARY KEY NOT NULL,
	`payload` text NOT NULL
);
