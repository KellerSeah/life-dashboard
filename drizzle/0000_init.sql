CREATE TYPE "public"."book_status" AS ENUM('want', 'reading', 'completed');--> statement-breakpoint
CREATE TYPE "public"."task_priority" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."weekly_item_kind" AS ENUM('priority', 'goal');--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"type" text NOT NULL,
	"duration_min" integer,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "books" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"cover_url" text,
	"status" "book_status" DEFAULT 'want' NOT NULL,
	"current_page" integer,
	"total_pages" integer,
	"rating" integer,
	"notes" text,
	"started_at" date,
	"finished_at" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "books" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rate_limits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "task_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_categories_id_user_uq" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "task_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"notes" text,
	"week_start" date NOT NULL,
	"day" date,
	"deadline" date,
	"priority" "task_priority" DEFAULT 'medium' NOT NULL,
	"category_id" uuid,
	"completed_at" timestamp with time zone,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"currency" text DEFAULT 'SGD' NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"dashboard_layout" jsonb,
	"reminder" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "weekly_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"kind" "weekly_item_kind" NOT NULL,
	"title" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "weekly_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "weekly_reflections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"went_well" text,
	"improve" text,
	"learned" text,
	"grateful" text,
	"next_focus" text,
	"rating" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "weekly_reflections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_categories" ADD CONSTRAINT "task_categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_items" ADD CONSTRAINT "weekly_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_reflections" ADD CONSTRAINT "weekly_reflections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_user_date_idx" ON "activities" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "books_user_status_idx" ON "books" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "task_categories_user_name_uq" ON "task_categories" USING btree ("user_id","name");--> statement-breakpoint
CREATE INDEX "tasks_user_week_idx" ON "tasks" USING btree ("user_id","week_start");--> statement-breakpoint
CREATE INDEX "tasks_user_deadline_idx" ON "tasks" USING btree ("user_id","deadline");--> statement-breakpoint
CREATE INDEX "weekly_items_user_week_idx" ON "weekly_items" USING btree ("user_id","week_start");--> statement-breakpoint
CREATE UNIQUE INDEX "weekly_reflections_user_week_uq" ON "weekly_reflections" USING btree ("user_id","week_start");--> statement-breakpoint
CREATE POLICY "activities_select_own" ON "activities" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "activities"."user_id");--> statement-breakpoint
CREATE POLICY "activities_insert_own" ON "activities" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "activities"."user_id");--> statement-breakpoint
CREATE POLICY "activities_update_own" ON "activities" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "activities"."user_id") WITH CHECK ((select auth.uid()) = "activities"."user_id");--> statement-breakpoint
CREATE POLICY "activities_delete_own" ON "activities" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "activities"."user_id");--> statement-breakpoint
CREATE POLICY "books_select_own" ON "books" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "books"."user_id");--> statement-breakpoint
CREATE POLICY "books_insert_own" ON "books" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "books"."user_id");--> statement-breakpoint
CREATE POLICY "books_update_own" ON "books" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "books"."user_id") WITH CHECK ((select auth.uid()) = "books"."user_id");--> statement-breakpoint
CREATE POLICY "books_delete_own" ON "books" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "books"."user_id");--> statement-breakpoint
CREATE POLICY "profiles_select_own" ON "profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "profiles"."id");--> statement-breakpoint
CREATE POLICY "profiles_insert_own" ON "profiles" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "profiles"."id");--> statement-breakpoint
CREATE POLICY "profiles_update_own" ON "profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "profiles"."id") WITH CHECK ((select auth.uid()) = "profiles"."id");--> statement-breakpoint
CREATE POLICY "profiles_delete_own" ON "profiles" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "profiles"."id");--> statement-breakpoint
CREATE POLICY "task_categories_select_own" ON "task_categories" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "task_categories"."user_id");--> statement-breakpoint
CREATE POLICY "task_categories_insert_own" ON "task_categories" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "task_categories"."user_id");--> statement-breakpoint
CREATE POLICY "task_categories_update_own" ON "task_categories" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "task_categories"."user_id") WITH CHECK ((select auth.uid()) = "task_categories"."user_id");--> statement-breakpoint
CREATE POLICY "task_categories_delete_own" ON "task_categories" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "task_categories"."user_id");--> statement-breakpoint
CREATE POLICY "tasks_select_own" ON "tasks" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "tasks"."user_id");--> statement-breakpoint
CREATE POLICY "tasks_insert_own" ON "tasks" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "tasks"."user_id");--> statement-breakpoint
CREATE POLICY "tasks_update_own" ON "tasks" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "tasks"."user_id") WITH CHECK ((select auth.uid()) = "tasks"."user_id");--> statement-breakpoint
CREATE POLICY "tasks_delete_own" ON "tasks" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "tasks"."user_id");--> statement-breakpoint
CREATE POLICY "user_settings_select_own" ON "user_settings" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "user_settings"."user_id");--> statement-breakpoint
CREATE POLICY "user_settings_insert_own" ON "user_settings" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "user_settings"."user_id");--> statement-breakpoint
CREATE POLICY "user_settings_update_own" ON "user_settings" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "user_settings"."user_id") WITH CHECK ((select auth.uid()) = "user_settings"."user_id");--> statement-breakpoint
CREATE POLICY "user_settings_delete_own" ON "user_settings" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "user_settings"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_items_select_own" ON "weekly_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "weekly_items"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_items_insert_own" ON "weekly_items" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "weekly_items"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_items_update_own" ON "weekly_items" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "weekly_items"."user_id") WITH CHECK ((select auth.uid()) = "weekly_items"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_items_delete_own" ON "weekly_items" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "weekly_items"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_reflections_select_own" ON "weekly_reflections" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select auth.uid()) = "weekly_reflections"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_reflections_insert_own" ON "weekly_reflections" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) = "weekly_reflections"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_reflections_update_own" ON "weekly_reflections" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "weekly_reflections"."user_id") WITH CHECK ((select auth.uid()) = "weekly_reflections"."user_id");--> statement-breakpoint
CREATE POLICY "weekly_reflections_delete_own" ON "weekly_reflections" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((select auth.uid()) = "weekly_reflections"."user_id");