-- ════════════════════════════════════════════════════════════════════════════
-- Security migration: least-privilege roles, grants, cross-owner integrity,
-- rate limiting and private storage.
-- Must be idempotent enough to re-run safely and must work on Supabase and on
-- the PGlite test harness (which provides an equivalent auth shim).
-- ════════════════════════════════════════════════════════════════════════════

-- ─── 1. Restricted application role ────────────────────────────────────────
-- The Next.js server logs in as `dashboard_app`. NOINHERIT + no direct table
-- grants means it can do nothing until it explicitly `SET LOCAL ROLE
-- authenticated` inside a transaction that carries the verified user id, at
-- which point RLS applies. A query that skips that wrapper fails closed.
-- Its LOGIN password is set out-of-band by `npm run db:setup` (never in SQL files).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dashboard_app') THEN
    CREATE ROLE dashboard_app NOLOGIN NOINHERIT;
  END IF;
END $$;--> statement-breakpoint
GRANT authenticated TO dashboard_app;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO dashboard_app;--> statement-breakpoint

-- ─── 2. Least-privilege grants on app tables ───────────────────────────────
-- Supabase grants ALL on new public tables to anon/authenticated by default.
-- Revoke everything, then grant only plain CRUD to authenticated (RLS filters it).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, PUBLIC;--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, PUBLIC;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO authenticated;--> statement-breakpoint
-- Only the migration owner may create objects in public.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated, dashboard_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles,
  public.user_settings,
  public.task_categories,
  public.tasks,
  public.weekly_items,
  public.weekly_reflections,
  public.activities,
  public.books
TO authenticated;--> statement-breakpoint

-- Future objects created by the migration owner don't get anon grants either.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, PUBLIC;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, PUBLIC;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, PUBLIC;--> statement-breakpoint

-- ─── 3. Same-owner referential integrity ───────────────────────────────────
-- FK checks bypass RLS, so a plain FK on category_id would let one account
-- reference another account's category id. A composite FK on (id, user_id)
-- guarantees a task can only point at a category owned by the same user.
-- On category delete only category_id is cleared (the task is kept).
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_category_same_owner_fk
  FOREIGN KEY (category_id, user_id)
  REFERENCES public.task_categories (id, user_id)
  ON DELETE SET NULL (category_id);--> statement-breakpoint

-- ─── 4. Input bounds enforced by the database (defence in depth) ───────────
ALTER TABLE public.profiles ADD CONSTRAINT profiles_name_len CHECK (char_length(name) BETWEEN 1 AND 80);--> statement-breakpoint
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_reminder_len CHECK (reminder IS NULL OR char_length(reminder) <= 500);--> statement-breakpoint
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_currency_fmt CHECK (currency ~ '^[A-Z]{3}$');--> statement-breakpoint
ALTER TABLE public.task_categories ADD CONSTRAINT task_categories_name_len CHECK (char_length(name) BETWEEN 1 AND 40);--> statement-breakpoint
ALTER TABLE public.task_categories ADD CONSTRAINT task_categories_color_fmt CHECK (color ~ '^#[0-9a-fA-F]{6}$');--> statement-breakpoint
ALTER TABLE public.tasks ADD CONSTRAINT tasks_title_len CHECK (char_length(title) BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE public.tasks ADD CONSTRAINT tasks_notes_len CHECK (notes IS NULL OR char_length(notes) <= 4000);--> statement-breakpoint
ALTER TABLE public.weekly_items ADD CONSTRAINT weekly_items_title_len CHECK (char_length(title) BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE public.weekly_reflections ADD CONSTRAINT weekly_reflections_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);--> statement-breakpoint
ALTER TABLE public.weekly_reflections ADD CONSTRAINT weekly_reflections_len CHECK (
  coalesce(char_length(went_well), 0) <= 5000 AND coalesce(char_length(improve), 0) <= 5000 AND
  coalesce(char_length(learned), 0) <= 5000 AND coalesce(char_length(grateful), 0) <= 5000 AND
  coalesce(char_length(next_focus), 0) <= 5000
);--> statement-breakpoint
ALTER TABLE public.activities ADD CONSTRAINT activities_type_len CHECK (char_length(type) BETWEEN 1 AND 60);--> statement-breakpoint
ALTER TABLE public.activities ADD CONSTRAINT activities_duration CHECK (duration_min IS NULL OR duration_min BETWEEN 1 AND 1440);--> statement-breakpoint
ALTER TABLE public.books ADD CONSTRAINT books_title_len CHECK (char_length(title) BETWEEN 1 AND 300);--> statement-breakpoint
ALTER TABLE public.books ADD CONSTRAINT books_pages CHECK (
  (current_page IS NULL OR current_page BETWEEN 0 AND 100000) AND
  (total_pages IS NULL OR total_pages BETWEEN 0 AND 100000)
);--> statement-breakpoint
ALTER TABLE public.books ADD CONSTRAINT books_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);--> statement-breakpoint

-- ─── 5. Distributed rate limiting ──────────────────────────────────────────
-- Fixed-window counter shared by all server instances. SECURITY DEFINER with an
-- empty search_path; callable only by the app role. Keys are hashes.
CREATE OR REPLACE FUNCTION public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
  v_reset timestamptz;
BEGIN
  IF p_key IS NULL OR char_length(p_key) > 200 OR p_limit < 1 OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'invalid rate limit arguments';
  END IF;

  INSERT INTO public.rate_limits AS r (key, count, reset_at)
  VALUES (p_key, 1, now() + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE
    SET count    = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.count + 1 END,
        reset_at = CASE WHEN r.reset_at <= now() THEN now() + make_interval(secs => p_window_seconds) ELSE r.reset_at END
  RETURNING r.count, r.reset_at INTO v_count, v_reset;

  -- Opportunistic cleanup of expired buckets.
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limits WHERE reset_at < now() - interval '1 day';
  END IF;

  allowed := v_count <= p_limit;
  retry_after_seconds := CASE WHEN allowed THEN 0 ELSE greatest(1, ceil(extract(epoch FROM v_reset - now()))::integer) END;
  RETURN NEXT;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer) TO dashboard_app;--> statement-breakpoint

-- ─── 6. Private storage for attachments (Supabase only) ────────────────────
-- Objects must be stored under "<auth.uid()>/<random-name>". Policies are
-- independent of the table policies above. Skipped where Storage isn't present.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'storage')
     AND EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'storage' AND tablename = 'buckets') THEN

    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('attachments', 'attachments', false, 10485760,
            ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf', 'text/plain'])
    ON CONFLICT (id) DO UPDATE
      SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

    DROP POLICY IF EXISTS attachments_select_own ON storage.objects;
    DROP POLICY IF EXISTS attachments_insert_own ON storage.objects;
    DROP POLICY IF EXISTS attachments_update_own ON storage.objects;
    DROP POLICY IF EXISTS attachments_delete_own ON storage.objects;

    CREATE POLICY attachments_select_own ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text);
    CREATE POLICY attachments_insert_own ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text);
    CREATE POLICY attachments_update_own ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text)
      WITH CHECK (bucket_id = 'attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text);
    CREATE POLICY attachments_delete_own ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text);
  END IF;
END $$;
