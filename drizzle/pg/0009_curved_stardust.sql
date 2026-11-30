CREATE TABLE "entretiens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"candidature_id" integer,
	"statut" text DEFAULT 'en_cours' NOT NULL,
	"preparation" text NOT NULL,
	"echanges" text DEFAULT '[]' NOT NULL,
	"bilan" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entretiens" ADD CONSTRAINT "entretiens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entretiens" ADD CONSTRAINT "entretiens_candidature_id_candidatures_id_fk" FOREIGN KEY ("candidature_id") REFERENCES "public"."candidatures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entretiens_user_idx" ON "entretiens" USING btree ("user_id","statut");