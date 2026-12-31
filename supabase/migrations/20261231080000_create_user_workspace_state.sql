/*
# Full user workspace state & preferences table

1. New Table: `public.user_workspace_state`
- One row per authenticated user, keyed by `user_id` (FK -> auth.users ON DELETE CASCADE).
- Stores `email` alongside all structured workspace collections so every record
  is permanently linked to the user's unique ID and email and restores cleanly
  across sessions, browsers, and devices:
  - `tasks` (jsonb array)
  - `time_blocks` (jsonb array)
  - `routines` (jsonb array)
  - `study_activities` (jsonb array)
  - `responsibilities` (jsonb array)
  - `reminders` (jsonb array)
  - `habits` (jsonb array)
  - `goals` (jsonb array)
  - `chat_threads` (jsonb array)
  - `daily_limit_hours` (integer 4-12, default 8)
  - `preferences` (jsonb object: notifications, weeklyDigest, aiMemory, assistantHistoryOpen, sidebarCollapsed)

2. Security
- RLS enabled.
- Strict owner-scoped SELECT / INSERT / UPDATE / DELETE policies `TO authenticated`
  enforcing `auth.uid() = user_id`. Zero `anon` access.
- GRANT SELECT, INSERT, UPDATE, DELETE to `authenticated` only.

3. Notes
- Safe to re-run (IF NOT EXISTS / DROP POLICY IF EXISTS).
- Complements existing `profiles`, `projects`, and `notes` tables.
*/

CREATE TABLE IF NOT EXISTS public.user_workspace_state (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  tasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  time_blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  routines jsonb NOT NULL DEFAULT '[]'::jsonb,
  study_activities jsonb NOT NULL DEFAULT '[]'::jsonb,
  responsibilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
  habits jsonb NOT NULL DEFAULT '[]'::jsonb,
  goals jsonb NOT NULL DEFAULT '[]'::jsonb,
  chat_threads jsonb NOT NULL DEFAULT '[]'::jsonb,
  daily_limit_hours integer NOT NULL DEFAULT 8 CHECK (daily_limit_hours BETWEEN 4 AND 12),
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_workspace_state_email
  ON public.user_workspace_state (email);

DROP TRIGGER IF EXISTS set_updated_at ON public.user_workspace_state;
CREATE TRIGGER set_updated_at
BEFORE UPDATE ON public.user_workspace_state
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_workspace_state ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_workspace_state TO authenticated;

DROP POLICY IF EXISTS "select_own_workspace_state" ON public.user_workspace_state;
CREATE POLICY "select_own_workspace_state" ON public.user_workspace_state FOR SELECT
TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_workspace_state" ON public.user_workspace_state;
CREATE POLICY "insert_own_workspace_state" ON public.user_workspace_state FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_workspace_state" ON public.user_workspace_state;
CREATE POLICY "update_own_workspace_state" ON public.user_workspace_state FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_workspace_state" ON public.user_workspace_state;
CREATE POLICY "delete_own_workspace_state" ON public.user_workspace_state FOR DELETE
TO authenticated USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
