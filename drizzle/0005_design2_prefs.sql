-- ─── Design 2.0 preferences ───
-- D1: three density levels. Before this migration "comfortable" was the
-- default look, which Design 2.0 calls "balanced"; it is renamed so nobody's
-- screen changes. The new "comfortable" is the roomier level. Only this one
-- preference value is rewritten; no record is deleted.
-- D3: mobile bottom-bar destinations. Nullable (null = defaults), owner-scoped
-- by the existing user_settings RLS policies; shape bounded by a CHECK.
ALTER TABLE "user_settings" DROP CONSTRAINT "user_settings_density_chk";--> statement-breakpoint
UPDATE "user_settings" SET "density" = 'balanced' WHERE "density" = 'comfortable';--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "density" SET DEFAULT 'balanced';--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_density_chk" CHECK (density IN ('compact', 'balanced', 'comfortable'));--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "mobile_nav" jsonb;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_mobile_nav_chk" CHECK (mobile_nav IS NULL OR (jsonb_typeof(mobile_nav) = 'array' AND jsonb_array_length(mobile_nav) BETWEEN 1 AND 3 AND octet_length(mobile_nav::text) <= 200));
