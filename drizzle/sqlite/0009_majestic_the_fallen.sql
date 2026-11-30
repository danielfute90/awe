CREATE TABLE `entretiens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`candidature_id` integer,
	`statut` text DEFAULT 'en_cours' NOT NULL,
	`preparation` text NOT NULL,
	`echanges` text DEFAULT '[]' NOT NULL,
	`bilan` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`candidature_id`) REFERENCES `candidatures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `entretiens_user_idx` ON `entretiens` (`user_id`,`statut`);