-- ============================================================================
-- Pet care log (Taiga's feeding log) + share links for a roommate.
--
-- pet_care_log: one row per thing done for the pet (fed_am, fed_pm, in,
-- litter, water, play). Written by the MCP tool log_pet_care (the owner) and
-- by the public share page /share/taiga/<token> (whoever holds a share link).
-- Both writers run on the service client and set user_id themselves, so the
-- session role gets SELECT on its own rows and no write policy.
--
-- pet_share_tokens: a share link's credential. Only the SHA-256 hex of the
-- token is stored (the plaintext is shown once, at creation). RLS is on with
-- NO policies, like oauth_grants and urc_devices: a session JWT can neither
-- read a hash nor mint or un-revoke a link. The settings actions and the share
-- page reach it through the service client, every statement filtered by the
-- signed-in user's id or by the presented token's hash.
--
-- A token reaches exactly one pet of exactly one user: the share page derives
-- user_id and pet from the token row and touches pet_care_log only.
--
-- by_label is the short display label ("Lucca", or the link's label); the
-- column cannot be called "by", which is a reserved word.
--
-- Deploy order: code first, then this migration. The share route is
-- INTERNET-FACING once deployed (no login, the token is the only access).
-- ============================================================================

create table public.pet_share_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  pet           text not null default 'taiga' check (pet in ('taiga')),
  label         text not null check (char_length(label) between 1 and 40),
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  -- composite FK target, so a log row can only name its own user's link
  constraint pet_share_tokens_user_id_id_key unique (user_id, id)
);

create index pet_share_tokens_user_idx on public.pet_share_tokens (user_id, created_at desc);

alter table public.pet_share_tokens enable row level security;
-- No policies on purpose: service-role only.

create table public.pet_care_log (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  pet             text not null default 'taiga' check (pet in ('taiga')),
  kind            text not null
    check (kind in ('fed_am', 'fed_pm', 'in', 'litter', 'water', 'play')),
  at              timestamptz not null default now(),
  by_label        text not null check (char_length(by_label) between 1 and 40),
  share_token_id  uuid,
  created_at      timestamptz not null default now(),
  -- Same-tenant FK (the 0064 pattern): the link must belong to the same user.
  -- Revoking a link never deletes it, so its rows keep their attribution;
  -- deleting one (only ever by account deletion) nulls just the link column.
  constraint pet_care_log_share_token_fkey
    foreign key (user_id, share_token_id)
    references public.pet_share_tokens (user_id, id)
    on delete set null (share_token_id)
);

create index pet_care_log_user_pet_at_idx on public.pet_care_log (user_id, pet, at desc);
-- The share page's rate limit counts one link's recent writes.
create index pet_care_log_share_token_idx
  on public.pet_care_log (share_token_id, created_at desc)
  where share_token_id is not null;

alter table public.pet_care_log enable row level security;

create policy "pet_care_log_select_own"
  on public.pet_care_log for select
  using ((select auth.uid()) = user_id);
