CREATE TYPE "public"."goal_category" AS ENUM('career', 'education', 'health', 'personal', 'creative', 'finance', 'other');--> statement-breakpoint
CREATE TYPE "public"."goal_kind" AS ENUM('completion', 'quantity');--> statement-breakpoint
CREATE TYPE "public"."goal_status" AS ENUM('active', 'completed', 'archived');--> statement-breakpoint
CREATE TYPE "public"."goal_timeframe" AS ENUM('year', 'quarter', 'open');--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"location" text,
	"all_day" boolean DEFAULT false NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"start_date" date,
	"end_date" date,
	"timezone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dashboard_layouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"config" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_layouts_id_user_uq" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "dashboard_layouts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "goal_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	"title" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "goal_milestones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"category" "goal_category" DEFAULT 'personal' NOT NULL,
	"timeframe" "goal_timeframe" DEFAULT 'open' NOT NULL,
	"period_year" integer,
	"period_quarter" smallint,
	"kind" "goal_kind" DEFAULT 'completion' NOT NULL,
	"progress" smallint DEFAULT 0 NOT NULL,
	"current_value" numeric(14, 2),
	"target_value" numeric(14, 2),
	"unit" text,
	"deadline" date,
	"status" "goal_status" DEFAULT 'active' NOT NULL,
	"completed_at" timestamp with time zone,
	"notes" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goals_id_user_uq" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "habit_checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"habit_id" uuid NOT NULL,
	"date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "habit_checkins" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "habits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"color" text NOT NULL,
	"schedule" smallint NOT NULL,
	"schedule_history" jsonb NOT NULL,
	"notes" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habits_id_user_uq" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "habits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "week_start" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "theme" SET DEFAULT 'dark';--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "accent" SET DEFAULT 'neutral';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "due_time" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "accent_custom" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "active_layout_id" uuid;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_layouts" ADD CONSTRAINT "dashboard_layouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habit_checkins" ADD CONSTRAINT "habit_checkins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_events_user_starts_idx" ON "calendar_events" USING btree ("user_id","starts_at");--> statement-breakpoint
CREATE INDEX "calendar_events_user_start_date_idx" ON "calendar_events" USING btree ("user_id","start_date");--> statement-breakpoint
CREATE INDEX "dashboard_layouts_user_idx" ON "dashboard_layouts" USING btree ("user_id","sort_order");--> statement-breakpoint
CREATE INDEX "goal_milestones_goal_idx" ON "goal_milestones" USING btree ("goal_id");--> statement-breakpoint
CREATE INDEX "goals_user_status_idx" ON "goals" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "habit_checkins_habit_date_uq" ON "habit_checkins" USING btree ("habit_id","date");--> statement-breakpoint
CREATE INDEX "habit_checkins_user_date_idx" ON "habit_checkins" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "habits_user_idx" ON "habits" USING btree ("user_id","sort_order");--> statement-breakpoint
CREATE POLICY "calendar_events_select_own" ON "calendar_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "calendar_events"."user_id");--> statement-breakpoint
CREATE POLICY "calendar_events_insert_own" ON "calendar_events" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "calendar_events"."user_id");--> statement-breakpoint
CREATE POLICY "calendar_events_update_own" ON "calendar_events" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "calendar_events"."user_id") WITH CHECK ((select auth.uid()) = "calendar_events"."user_id");--> statement-breakpoint
CREATE POLICY "calendar_events_delete_own" ON "calendar_events" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "calendar_events"."user_id");--> statement-breakpoint
CREATE POLICY "dashboard_layouts_select_own" ON "dashboard_layouts" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "dashboard_layouts"."user_id");--> statement-breakpoint
CREATE POLICY "dashboard_layouts_insert_own" ON "dashboard_layouts" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "dashboard_layouts"."user_id");--> statement-breakpoint
CREATE POLICY "dashboard_layouts_update_own" ON "dashboard_layouts" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "dashboard_layouts"."user_id") WITH CHECK ((select auth.uid()) = "dashboard_layouts"."user_id");--> statement-breakpoint
CREATE POLICY "dashboard_layouts_delete_own" ON "dashboard_layouts" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "dashboard_layouts"."user_id");--> statement-breakpoint
CREATE POLICY "goal_milestones_select_own" ON "goal_milestones" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "goal_milestones"."user_id");--> statement-breakpoint
CREATE POLICY "goal_milestones_insert_own" ON "goal_milestones" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "goal_milestones"."user_id");--> statement-breakpoint
CREATE POLICY "goal_milestones_update_own" ON "goal_milestones" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "goal_milestones"."user_id") WITH CHECK ((select auth.uid()) = "goal_milestones"."user_id");--> statement-breakpoint
CREATE POLICY "goal_milestones_delete_own" ON "goal_milestones" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "goal_milestones"."user_id");--> statement-breakpoint
CREATE POLICY "goals_select_own" ON "goals" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "goals"."user_id");--> statement-breakpoint
CREATE POLICY "goals_insert_own" ON "goals" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "goals"."user_id");--> statement-breakpoint
CREATE POLICY "goals_update_own" ON "goals" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "goals"."user_id") WITH CHECK ((select auth.uid()) = "goals"."user_id");--> statement-breakpoint
CREATE POLICY "goals_delete_own" ON "goals" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "goals"."user_id");--> statement-breakpoint
CREATE POLICY "habit_checkins_select_own" ON "habit_checkins" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "habit_checkins"."user_id");--> statement-breakpoint
CREATE POLICY "habit_checkins_insert_own" ON "habit_checkins" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "habit_checkins"."user_id");--> statement-breakpoint
CREATE POLICY "habit_checkins_update_own" ON "habit_checkins" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "habit_checkins"."user_id") WITH CHECK ((select auth.uid()) = "habit_checkins"."user_id");--> statement-breakpoint
CREATE POLICY "habit_checkins_delete_own" ON "habit_checkins" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "habit_checkins"."user_id");--> statement-breakpoint
CREATE POLICY "habits_select_own" ON "habits" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "habits"."user_id");--> statement-breakpoint
CREATE POLICY "habits_insert_own" ON "habits" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "habits"."user_id");--> statement-breakpoint
CREATE POLICY "habits_update_own" ON "habits" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "habits"."user_id") WITH CHECK ((select auth.uid()) = "habits"."user_id");--> statement-breakpoint
CREATE POLICY "habits_delete_own" ON "habits" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "habits"."user_id");--> statement-breakpoint
-- ═══ Hand-written: grants, same-owner integrity, bounds ═══
-- Least privilege: plain CRUD for authenticated (RLS filters rows); nothing for anon.
REVOKE ALL ON public.calendar_events, public.habits, public.habit_checkins, public.goals, public.goal_milestones, public.dashboard_layouts FROM anon, authenticated, PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_events, public.habits, public.habit_checkins, public.goals, public.goal_milestones, public.dashboard_layouts TO authenticated;--> statement-breakpoint
-- Same-owner references (FK checks bypass RLS; composite keys stop cross-account links).
ALTER TABLE public.habit_checkins ADD CONSTRAINT habit_checkins_habit_same_owner_fk FOREIGN KEY (habit_id, user_id) REFERENCES public.habits (id, user_id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE public.goal_milestones ADD CONSTRAINT goal_milestones_goal_same_owner_fk FOREIGN KEY (goal_id, user_id) REFERENCES public.goals (id, user_id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_active_layout_same_owner_fk FOREIGN KEY (active_layout_id, user_id) REFERENCES public.dashboard_layouts (id, user_id) ON DELETE SET NULL (active_layout_id);--> statement-breakpoint
-- Tasks: planning invariants and due time.
ALTER TABLE public.tasks ADD CONSTRAINT tasks_day_needs_week CHECK (day IS NULL OR week_start IS NOT NULL);--> statement-breakpoint
ALTER TABLE public.tasks ADD CONSTRAINT tasks_due_time_fmt CHECK (due_time IS NULL OR (deadline IS NOT NULL AND due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));--> statement-breakpoint
-- Settings: custom accent.
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_accent_custom_fmt CHECK (accent_custom IS NULL OR accent_custom ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
-- Calendar: exactly one of the two shapes; bounded lengths and durations.
ALTER TABLE public.calendar_events ADD CONSTRAINT calendar_events_shape CHECK (
  (all_day AND start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date AND end_date - start_date <= 366 AND starts_at IS NULL AND ends_at IS NULL)
  OR (NOT all_day AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at AND ends_at - starts_at <= interval '31 days' AND start_date IS NULL AND end_date IS NULL)
);--> statement-breakpoint
ALTER TABLE public.calendar_events ADD CONSTRAINT calendar_events_len CHECK (
  char_length(title) BETWEEN 1 AND 200 AND coalesce(char_length(description), 0) <= 4000
  AND coalesce(char_length(location), 0) <= 300 AND char_length(timezone) BETWEEN 1 AND 64
);--> statement-breakpoint
-- Habits.
ALTER TABLE public.habits ADD CONSTRAINT habits_len CHECK (char_length(name) BETWEEN 1 AND 80 AND coalesce(char_length(notes), 0) <= 1000);--> statement-breakpoint
ALTER TABLE public.habits ADD CONSTRAINT habits_icon_fmt CHECK (icon ~ '^[a-z][a-z0-9-]{0,39}$');--> statement-breakpoint
ALTER TABLE public.habits ADD CONSTRAINT habits_color_fmt CHECK (color ~ '^[a-z]{2,20}$');--> statement-breakpoint
ALTER TABLE public.habits ADD CONSTRAINT habits_schedule CHECK (schedule BETWEEN 1 AND 127);--> statement-breakpoint
ALTER TABLE public.habits ADD CONSTRAINT habits_schedule_history_shape CHECK (jsonb_typeof(schedule_history) = 'array' AND jsonb_array_length(schedule_history) BETWEEN 1 AND 500 AND pg_column_size(schedule_history) <= 32768);--> statement-breakpoint
-- Goals.
ALTER TABLE public.goals ADD CONSTRAINT goals_len CHECK (
  char_length(title) BETWEEN 1 AND 200 AND coalesce(char_length(description), 0) <= 4000
  AND coalesce(char_length(notes), 0) <= 4000 AND coalesce(char_length(unit), 0) <= 20
);--> statement-breakpoint
ALTER TABLE public.goals ADD CONSTRAINT goals_progress CHECK (progress BETWEEN 0 AND 100);--> statement-breakpoint
ALTER TABLE public.goals ADD CONSTRAINT goals_quantity CHECK (
  kind = 'completion' OR (target_value IS NOT NULL AND target_value > 0 AND current_value IS NOT NULL AND current_value >= 0)
);--> statement-breakpoint
ALTER TABLE public.goals ADD CONSTRAINT goals_period CHECK (
  (timeframe = 'open' AND period_year IS NULL AND period_quarter IS NULL)
  OR (timeframe = 'year' AND period_year IS NOT NULL AND period_year BETWEEN 2000 AND 2200 AND period_quarter IS NULL)
  OR (timeframe = 'quarter' AND period_year IS NOT NULL AND period_quarter IS NOT NULL AND period_year BETWEEN 2000 AND 2200 AND period_quarter BETWEEN 1 AND 4)
);--> statement-breakpoint
ALTER TABLE public.goal_milestones ADD CONSTRAINT goal_milestones_len CHECK (char_length(title) BETWEEN 1 AND 200);--> statement-breakpoint
-- Dashboard layouts.
ALTER TABLE public.dashboard_layouts ADD CONSTRAINT dashboard_layouts_name_len CHECK (char_length(name) BETWEEN 1 AND 60);--> statement-breakpoint
ALTER TABLE public.dashboard_layouts ADD CONSTRAINT dashboard_layouts_config_shape CHECK (jsonb_typeof(config) = 'object' AND pg_column_size(config) <= 32768);--> statement-breakpoint
ALTER TABLE public.dashboard_layouts ADD CONSTRAINT dashboard_layouts_revision CHECK (revision >= 1);--> statement-breakpoint
-- Map the original accent ids to the new palette (theme mode is left untouched).
UPDATE public.user_settings SET accent = CASE accent
  WHEN 'ink' THEN 'neutral' WHEN 'stone' THEN 'neutral'
  WHEN 'slate' THEN 'ocean' WHEN 'moss' THEN 'forest' WHEN 'sage' THEN 'forest'
  WHEN 'dusk' THEN 'lavender' WHEN 'clay' THEN 'sunset' WHEN 'ochre' THEN 'sunset' WHEN 'sand' THEN 'sunset'
  ELSE accent END
WHERE accent IN ('ink', 'stone', 'slate', 'moss', 'sage', 'dusk', 'clay', 'ochre', 'sand');
