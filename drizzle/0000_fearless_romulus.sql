CREATE TABLE `attempts` (
	`slot` text PRIMARY KEY NOT NULL,
	`until` integer NOT NULL,
	`n` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tickets` (
	`digest` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL,
	`seen` integer NOT NULL,
	`epoch` integer NOT NULL,
	`remembered` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `vault` (
	`id` integer PRIMARY KEY NOT NULL,
	`salt` text NOT NULL,
	`verifier` text NOT NULL,
	`version` integer NOT NULL,
	`payload` text NOT NULL,
	`epoch` integer NOT NULL
);
