CREATE TABLE `opportunites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`categorie` text NOT NULL,
	`titre` text NOT NULL,
	`organisme` text,
	`lien` text NOT NULL,
	`date_limite` text,
	`resume` text NOT NULL,
	`envoyee` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `opportunites_user_lien_idx` ON `opportunites` (`user_id`,`lien`);--> statement-breakpoint
CREATE INDEX `opportunites_user_date_idx` ON `opportunites` (`user_id`,`created_at`);