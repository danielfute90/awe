CREATE TABLE `analyses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`candidature_id` integer NOT NULL,
	`contenu` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`candidature_id`) REFERENCES `candidatures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analyses_candidature_id_unique` ON `analyses` (`candidature_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `cv_texte` text;--> statement-breakpoint
ALTER TABLE `users` ADD `cv_mis_a_jour` integer;