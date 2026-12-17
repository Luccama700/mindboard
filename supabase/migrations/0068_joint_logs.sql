-- ============================================================================
-- Joint usage log (the "Joints Today" iPhone widget).
--
-- One row per joint: how many grams and when. Private, health-adjacent data
-- (legal in BC, still nobody else's business), so it lives in its own
-- per-user table and is never folded into a cross-domain snapshot.
--
-- Writes come only from the MCP tools log_joint / remove_joint, which run on
-- the service client and filter user_id explicitly (the multi-tenant MCP
-- invariant). They are single-call writes on purpose: the widget makes one
-- tool call per tap and cannot do a confirm_action round trip. So the session
-- role gets SELECT on its own rows and nothing else; there is no client write
-- policy at all.
--
-- removed_at: remove_joint is a soft delete. A minus tap is an undo of a
-- mis-tap, it must be reversible, and only a reversible remove can honestly
-- carry destructiveHint: false. Every read filters removed_at is null.
--
-- Deploy order: code first, then this migration (the new tools error cleanly
-- with "relation does not exist" until it is applied; nothing else reads it).
-- ============================================================================

create table public.joint_logs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  grams       numeric(4, 2) not null check (grams > 0 and grams <= 5),
  logged_at   timestamptz not null default now(),
  removed_at  timestamptz,
  created_at  timestamptz not null default now()
);

-- Every read is "this user's live rows in a time window, newest first".
create index joint_logs_user_logged_idx
  on public.joint_logs (user_id, logged_at desc)
  where removed_at is null;

alter table public.joint_logs enable row level security;

create policy "joint_logs_select_own"
  on public.joint_logs for select
  using ((select auth.uid()) = user_id);
