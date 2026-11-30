CREATE TABLE "programmes_suivis" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"nom" text NOT NULL,
	"organisme" text,
	"lien" text,
	"derniere_info" text,
	"verifie_le" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidatures" ADD COLUMN "instantane" text;--> statement-breakpoint
ALTER TABLE "candidatures" ADD COLUMN "verifiee_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "programmes_suivis" ADD CONSTRAINT "programmes_suivis_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;