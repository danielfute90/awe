CREATE TABLE "brouillons" (
	"id" serial PRIMARY KEY NOT NULL,
	"candidature_id" integer NOT NULL,
	"contenu" text NOT NULL,
	"verification" text,
	"document_id" integer,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "brouillons_candidature_id_unique" UNIQUE("candidature_id")
);
--> statement-breakpoint
ALTER TABLE "brouillons" ADD CONSTRAINT "brouillons_candidature_id_candidatures_id_fk" FOREIGN KEY ("candidature_id") REFERENCES "public"."candidatures"("id") ON DELETE cascade ON UPDATE no action;