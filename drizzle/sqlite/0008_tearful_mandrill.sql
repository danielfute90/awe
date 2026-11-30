CREATE TABLE `brouillons` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`candidature_id` integer NOT NULL,
	`contenu` text NOT NULL,
	`verification` text,
	`document_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`candidature_id`) REFERENCES `candidatures`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brouillons_candidature_id_unique` ON `brouillons` (`candidature_id`);