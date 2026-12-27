CREATE TYPE "public"."goal_progress_method" AS ENUM('manual', 'milestones', 'tasks');--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "progress_method" "goal_progress_method" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
ALTER TABLE "weekly_items" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "weekly_items" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
CREATE INDEX "goal_milestones_user_idx" ON "goal_milestones" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tasks_user_day_idx" ON "tasks" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "tasks_parent_idx" ON "tasks" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "tasks_user_goal_idx" ON "tasks" USING btree ("user_id","goal_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_id_user_uq" UNIQUE("id","user_id");--> statement-breakpoint
-- ─── Refinement 1.3: links between modules, and one level of subtasks ──────
-- Additive only: new nullable columns, keys, indexes and one trigger. No
-- existing row is changed. Every link is a composite (id, user_id) key, so a
-- record can only ever point at the SAME owner's record (FK checks bypass RLS;
-- this is what keeps them from crossing accounts, as with task categories).
ALTER TABLE public.tasks ADD CONSTRAINT tasks_parent_same_owner_fk FOREIGN KEY (parent_id, user_id) REFERENCES public.tasks (id, user_id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE public.tasks ADD CONSTRAINT tasks_goal_same_owner_fk FOREIGN KEY (goal_id, user_id) REFERENCES public.goals (id, user_id) ON DELETE SET NULL (goal_id);--> statement-breakpoint
ALTER TABLE public.tasks ADD CONSTRAINT tasks_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id);--> statement-breakpoint
ALTER TABLE public.weekly_items ADD CONSTRAINT weekly_items_task_same_owner_fk FOREIGN KEY (task_id, user_id) REFERENCES public.tasks (id, user_id) ON DELETE SET NULL (task_id);--> statement-breakpoint
ALTER TABLE public.weekly_items ADD CONSTRAINT weekly_items_goal_same_owner_fk FOREIGN KEY (goal_id, user_id) REFERENCES public.goals (id, user_id) ON DELETE SET NULL (goal_id);--> statement-breakpoint
CREATE INDEX weekly_items_task_idx ON public.weekly_items (task_id) WHERE task_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX weekly_items_goal_idx ON public.weekly_items (goal_id) WHERE goal_id IS NOT NULL;--> statement-breakpoint
-- One level of subtasks: a subtask's parent must be a top-level task, and a
-- task that has subtasks can't become a subtask. Runs as the caller, under
-- RLS (it can only see the caller's own rows; the FK above rejects others').
CREATE OR REPLACE FUNCTION public.tasks_one_level_subtasks() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.tasks p WHERE p.id = NEW.parent_id AND p.parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A subtask can''t have subtasks of its own.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tasks c WHERE c.parent_id = NEW.id) THEN
    RAISE EXCEPTION 'A task with subtasks can''t become a subtask.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER tasks_one_level_subtasks BEFORE INSERT OR UPDATE OF parent_id ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tasks_one_level_subtasks();
