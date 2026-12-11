ALTER TABLE "meeting_board" ADD COLUMN "role" text DEFAULT 'edit' NOT NULL;--> statement-breakpoint
ALTER TABLE "meeting_board" ADD COLUMN "own_surface_id" text;--> statement-breakpoint
ALTER TABLE "meeting_board" ADD CONSTRAINT "meeting_board_own_surface_id_surface_id_fk" FOREIGN KEY ("own_surface_id") REFERENCES "public"."surface"("id") ON DELETE set null ON UPDATE no action;