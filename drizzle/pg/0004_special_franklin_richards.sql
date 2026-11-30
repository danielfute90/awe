CREATE TABLE "opportunites" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"categorie" text NOT NULL,
	"titre" text NOT NULL,
	"organisme" text,
	"lien" text NOT NULL,
	"date_limite" text,
	"resume" text NOT NULL,
	"envoyee" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "opportunites" ADD CONSTRAINT "opportunites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunites_user_lien_idx" ON "opportunites" USING btree ("user_id","lien");--> statement-breakpoint
CREATE INDEX "opportunites_user_date_idx" ON "opportunites" USING btree ("user_id","created_at");