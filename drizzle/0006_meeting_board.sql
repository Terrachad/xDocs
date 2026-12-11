CREATE TABLE "meeting_board" (
	"meeting_code" text PRIMARY KEY NOT NULL,
	"surface_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meeting_board" ADD CONSTRAINT "meeting_board_surface_id_surface_id_fk" FOREIGN KEY ("surface_id") REFERENCES "public"."surface"("id") ON DELETE cascade ON UPDATE no action;