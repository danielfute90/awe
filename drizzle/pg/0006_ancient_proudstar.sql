CREATE TABLE "candidature_historique" (
	"id" serial PRIMARY KEY NOT NULL,
	"candidature_id" integer NOT NULL,
	"texte" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "candidatures" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"opportunite_id" integer,
	"titre" text NOT NULL,
	"organisme" text,
	"lien" text,
	"date_limite" text,
	"statut" text DEFAULT 'a_preparer' NOT NULL,
	"envoyee_le" timestamp with time zone,
	"reponse_le" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "candidature_id" integer;--> statement-breakpoint
ALTER TABLE "candidature_historique" ADD CONSTRAINT "candidature_historique_candidature_id_candidatures_id_fk" FOREIGN KEY ("candidature_id") REFERENCES "public"."candidatures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidatures" ADD CONSTRAINT "candidatures_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidatures" ADD CONSTRAINT "candidatures_opportunite_id_opportunites_id_fk" FOREIGN KEY ("opportunite_id") REFERENCES "public"."opportunites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidatures_user_idx" ON "candidatures" USING btree ("user_id","statut");