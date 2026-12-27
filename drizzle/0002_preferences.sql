ALTER TABLE "user_settings" ADD COLUMN "modules" jsonb;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "theme" text DEFAULT 'system' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "accent" text DEFAULT 'clay' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "density" text DEFAULT 'comfortable' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "reduced_motion" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "landing_page" text DEFAULT 'home' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "workspace_preset" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "onboarded_at" timestamp with time zone;--> statement-breakpoint
-- Defence in depth: allowed values mirror src/lib/schemas.ts (hand-written; Drizzle does not generate CHECKs).
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_theme_chk" CHECK (theme IN ('system', 'light', 'dark'));--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_accent_fmt" CHECK (accent ~ '^[a-z]{2,20}$');--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_density_chk" CHECK (density IN ('comfortable', 'compact'));--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_landing_fmt" CHECK (landing_page ~ '^[a-z][a-z-]{0,39}$');--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_preset_fmt" CHECK (workspace_preset IS NULL OR workspace_preset ~ '^[a-z][a-z-]{0,39}$');--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_modules_shape" CHECK (modules IS NULL OR (jsonb_typeof(modules) = 'array' AND pg_column_size(modules) <= 16384));--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_layout_shape" CHECK (dashboard_layout IS NULL OR (jsonb_typeof(dashboard_layout) = 'array' AND pg_column_size(dashboard_layout) <= 16384));
