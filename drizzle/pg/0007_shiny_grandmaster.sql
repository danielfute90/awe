CREATE TABLE "analyses" (
	"id" serial PRIMARY KEY NOT NULL,
	"candidature_id" integer NOT NULL,
	"contenu" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "analyses_candidature_id_unique" UNIQUE("candidature_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "cv_texte" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "cv_mis_a_jour" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_candidature_id_candidatures_id_fk" FOREIGN KEY ("candidature_id") REFERENCES "public"."candidatures"("id") ON DELETE cascade ON UPDATE no action;