CREATE TABLE `candidature_historique` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`candidature_id` integer NOT NULL,
	`texte` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`candidature_id`) REFERENCES `candidatures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `candidatures` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`opportunite_id` integer,
	`titre` text NOT NULL,
	`organisme` text,
	`lien` text,
	`date_limite` text,
	`statut` text DEFAULT 'a_preparer' NOT NULL,
	`envoyee_le` integer,
	`reponse_le` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`opportunite_id`) REFERENCES `opportunites`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `candidatures_user_idx` ON `candidatures` (`user_id`,`statut`);--> statement-breakpoint
ALTER TABLE `reminders` ADD `candidature_id` integer;