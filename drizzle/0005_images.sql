CREATE TABLE "image" (
	"surface_id" text NOT NULL,
	"id" text NOT NULL,
	"type" text NOT NULL,
	"data" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "image_surface_id_id_pk" PRIMARY KEY("surface_id","id")
);
--> statement-breakpoint
ALTER TABLE "image" ADD CONSTRAINT "image_surface_id_surface_id_fk" FOREIGN KEY ("surface_id") REFERENCES "public"."surface"("id") ON DELETE cascade ON UPDATE no action;