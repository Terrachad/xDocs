ALTER TABLE "member" ADD COLUMN "meeting_code" text;--> statement-breakpoint
CREATE INDEX "member_meeting_idx" ON "member" USING btree ("meeting_code");--> statement-breakpoint
-- Access a call gave before this column: everyone on a meeting's own board but its owner, and call-only access to
-- the board a meeting last showed.
UPDATE "member" SET "meeting_code" = "meeting_board"."meeting_code" FROM "meeting_board" WHERE "member"."surface_id" = "meeting_board"."own_surface_id";--> statement-breakpoint
UPDATE "member" SET "meeting_code" = "meeting_board"."meeting_code" FROM "meeting_board" WHERE "member"."surface_id" = "meeting_board"."surface_id" AND "member"."expires_at" IS NOT NULL AND "member"."meeting_code" IS NULL;
