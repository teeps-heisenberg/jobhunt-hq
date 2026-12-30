CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`company` text NOT NULL,
	`linkedin` text,
	`why` text DEFAULT '' NOT NULL,
	`verify` text DEFAULT '' NOT NULL,
	`invite` text DEFAULT '' NOT NULL,
	`send_day` text NOT NULL,
	`steps` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
