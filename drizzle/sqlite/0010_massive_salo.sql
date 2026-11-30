CREATE TABLE `programmes_suivis` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`nom` text NOT NULL,
	`organisme` text,
	`lien` text,
	`derniere_info` text,
	`verifie_le` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `candidatures` ADD `instantane` text;--> statement-breakpoint
ALTER TABLE `candidatures` ADD `verifiee_le` integer;