<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Mindboard Project Context

Mindboard is a personal life dashboard — multi-tenant since 2026-07-10 (any Google account signs in to its own fully isolated workspace; see `docs/multi-tenant-mcp-plan.md` + `docs/mcp-provisioning.md`), with the product voice still centered on one primary user per workspace. It started as a task tracker (tasks across groups of responsibility, with what matters today and an embedded Google Calendar) and has grown into a broader life command center: it now also tracks **finance** (`/finance`) and **inventory** (`/inventory`), and the dashboard opens with a **stream** — a daily pulse plus what's due now/next — beside a desktop week calendar. The app is designed for fast capture on iPhone as an installed PWA, so the bottom task input staying quick, focused, and reachable is the most important UX constraint.

The longer-term direction is to evolve Mindboard into an AI "second brain" / life command center — an in-app assistant with access to all this data, a notes/knowledge layer, and MCP interoperability. That plan and its phased roadmap live in `docs/second-brain-plan.md`; the groundwork (a typed agent tool layer) has begun. See the "AI Second-Brain Direction" section below.

## Current Stack

- Next.js 16.2.6 App Router, React 19, TypeScript strict, Turbopack.
- Tailwind v4 via `app/globals.css`; there is no `tailwind.config.ts`.
- Supabase Postgres + Supabase Auth with Google OAuth.
- Supabase SSR clients via `@supabase/ssr`.
- Deployed on Vercel from `main`.
- No UI library and no state library. Use React built-ins and hand-rolled Tailwind.
- `@dnd-kit/core` is the one allowed behavior dependency, used for drag-to-reschedule in the week view. Do not pull in `@dnd-kit/sortable` or `@dnd-kit/modifiers` unless a new feature actually needs them.
- Tests run on Vitest (`npm run test`); pure logic (projections, snapshots, money/split math) is unit-tested under `__tests__/`.
- `app/lib/` holds non-UI logic: `app/lib/data/*` (reusable, `cache()`-deduped, RLS-scoped reads), `app/lib/snapshots/*` (pure cross-domain rollups), and `app/lib/agent/registry.ts` (the agent tool-layer seam — see the AI Second-Brain Direction section).

## Product State

Shipped routes:

- `/` dashboard: a **stream** (daily pulse header + NOW/NEXT/LATER task sections) as the left column, with a week calendar pane beside it on desktop (`hidden lg:block`, ~50/50 two-column grid); on mobile the stream stands alone and the calendar is the dedicated `/week` route.
- `/v2/desk` (and `/v2`): the new desk, for a signed-in account on its own data. It only reads; the one write is a thought into the vault's Inbox (`app/actions/mind.ts`). Loader in `app/lib/v2/live/*`, session check in `app/lib/v2/viewer.ts`, one switch in `app/lib/v2/live-switch.ts`. After changing a font size in a sheet under `app/v2`, run `node scripts/v2-text-size.mjs`.
- `/try` and `/welcome`: the sample board and the new landing, public and noindex, on invented data only. `app/lib/front-page.ts` decides which landing `/` shows.
- `/login`: Google OAuth sign-in.
- `/auth/callback`: exchanges Supabase OAuth code and persists Google provider tokens.
- `/tasks`: every task, filterable by group (`?group=<id>` / `?group=inbox`), with the group manager (`app/tasks/groups-client.tsx`) and `/tasks/history`. The old `/groups`, `/groups/[id]` and `/inbox` routes are permanent redirects to it (`next.config.ts`).
- `/week`: the week calendar on mobile (the dashboard shows it beside the stream on desktop).
- `/plan`: the in-app assistant (propose → confirm cards).
- `/approvals`: every pending proposal from any channel, with approve / reject. Risky MCP writes can only be confirmed here (see "Security model").
- `/brain` (+ `/brain/graph`, `/brain/note/[...path]`): the vault reader. `/mindspace` (+ `/mindspace/import`), `/people` (+ `/people/[id]`), `/settings`.
- `/finance`: accounts + ledger + recurring expenses + income sources + spending categories on the left, a cashflow-forecast calendar on the right. See the Finance section.
- `/inventory`: stock items grouped, with a per-item depletion-forecast calendar. See the Inventory section.
- `/learn`: courses + sources + audio overviews (NotebookLM-style study engine); `/learn/[id]/chat` (grounded chat with citations) and `/learn/[id]/study` (flashcards + study-document generators). See the Learn section and `docs/education-plan.md`.

Onboarding lives in `app/_components/onboarding/` (mounted globally via `TourMount` in `app/layout.tsx`): a first-run intro carousel plus per-screen coach-mark tours, all defined as pure data in `tours.ts` and anchored to `[data-tour]` stamps on chrome (never data rows). Completion persists in `user_settings.completed_tours` (jsonb) plus the localStorage mirror `TOURS_MIRROR_KEY`; a floating `?` (top right) replays the current screen's tour. That row is fixed inside a reserved **top chrome band**: while the controller mounts `[data-chrome-top]` (any toured route), `body:has([data-chrome-top])` in `globals.css` pads the body by `env(safe-area-inset-top) + var(--chrome-top)` (2.75rem, 2.25rem at `lg`), so page headers never sit under the buttons or, in the installed PWA, under the iPhone status bar — pages keep their own `pt-*` and must not add safe-area padding themselves. Next to it, a `※` "what's new" button opens hand-written patch notes from `whats-new.ts` (newest first, unread accent dot keyed on `localStorage["mb-news-seen"]` vs the latest entry id — per-device, no DB column). When shipping user-facing features, append a `whats-new.ts` entry and update the affected tour copy in `tours.ts`.

PWA support is shipped:

- `public/manifest.webmanifest`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/apple-touch-icon.png`
- `app/layout.tsx` exports Next metadata and viewport config.

## Design System

The default aesthetic is "Terminal Calm". Themes are implemented with CSS variables on `<html>`: dark is the default, and cream/midnight/forest/slate/sand are activated with `theme-*` classes. User-data colors (group colors, calendar/event colors) come from inline `style={{...}}` and are not affected by the theme.

```text
font          Geist Mono throughout

dark (default)
background    #0d0d0d
foreground    #f5f0e8
accent        #b5ff3c
muted text    #6b6b6b
borders       #1f1f1f and #2a2a2a
danger        #ff6b6b

cream
background    #f5f0e8
foreground    #2a2620
accent bg     #c9a572 (cream caramel; for filled buttons/chips — the --accent token)
accent fg     #83592b (rich brown; accent text/outlines on the page — the --accent-ink token; clears AA on page/card/popover)
muted text    #6b6247
borders       #d4c9b1 and #beb18f
danger        #c14b4b (darkened from dark's #ff6b6b so danger text is legible on the light bg; hover #b03e3e)
```

The active theme palette lives in `app/globals.css` via `@theme inline` tokens such as `bg-page`, `text-fg`, `bg-card`, `border-line`, and `bg-accent`. Add or adjust colors through `app/_components/themes.ts` and the matching CSS variable block in `globals.css`, not by hard-coding old hex-specific Tailwind selectors.

Palette customization is per theme. Overrides persist in `localStorage` under `palette-${theme}` and are applied by setting CSS variables at runtime.

Signed-out visitors get the landing page (`app/_components/landing/`, rendered by `app/page.tsx` when there is no session), whose `theme-split.tsx` lets them choose dark or cream before login. `app/_components/settings-panel.tsx` renders the appearance section inline on `/settings`: a theme dropdown plus a collapsed "customize colors" disclosure wrapping the shared `ColorPicker` palette editor. Legacy plaintext image-gen keys in `localStorage` migrate to encrypted provider columns via `app/_components/legacy-image-key-migration.tsx` on the next `/settings` visit. `app/_components/theme-initializer.tsx` applies the saved theme class and palette variables after hydration; do not reintroduce raw `<script>` or `next/script` theme bootstrapping in `app/layout.tsx`, because it can mutate `<html>` before React hydrates and trigger hydration warnings.

`app/_components/color-picker.tsx` is the shared 12-swatch palette + custom RGB picker, used by both the group edit panel and the settings panel.

Touch targets should be at least 44px. Mobile-first. Keep layouts quiet, dense, and utilitarian.

## Data Model

Migrations live in `supabase/migrations`.

`0001_init.sql` creates:

- `groups`: `id`, `user_id`, `name`, `type`, `color`, `archived`, `created_at`
- `tasks`: `id`, `user_id`, `group_id`, `title`, `due_date`, `status`, `priority`, `notes`, `created_at`, `completed_at`

`tasks.notes` stores plain Markdown text for task details. It is intentionally kept on the task row, not split into a separate notes table, so future AI-assisted expansion can work from the task's captured context without widening the product scope.

`0002_google_tokens.sql` creates:

- `google_tokens`: `id`, `user_id`, `access_token`, `refresh_token`, `expires_at`, `scopes`, `updated_at`

`0003_group_calendars.sql` adds:

- `groups.google_calendar_id` (TEXT, nullable): the Google Calendar id linked to this group, used to surface that calendar's events as virtual task rows.

`0004_inventory.sql` creates `inventory_groups` and `inventory_items` (`id`, `user_id`, `inventory_group_id`, `name`, `quantity`, `unit`, `notes`, `created_at`).

`0005_inventory_icons.sql` adds `inventory_items.image_url` and a public `inventory-icons` Supabase Storage bucket; writes are scoped to the user's own `{user_id}/...` folder.

`0006_finance.sql` creates `spending_categories`, `accounts` (manual `balance`, `type`, `currency`, `archived`), and `balance_changes` (append-only ledger: `direction` in/out, `amount`, `balance_after`, `category_id`, `occurred_at`).

`0007_finance_recurring.sql` creates `recurring_expenses` (flat recurring outflows) and `income_sources` (wage jobs linked to a Google calendar).

`0008_recurring_intervals.sql` adds `daily` and `custom` frequencies plus `interval_days`/`start_date` to `recurring_expenses`.

`0009_income_pay_schedule.sql` adds `pay_frequency` (weekly/biweekly/monthly) + `anchor_payday`/`period_start`/`period_end` to `income_sources`.

`0010_inventory_usages.sql` creates `inventory_usages` (recurring consumption rules) and adds `inventory_items.reorder_threshold`.

`0019_inventory_archive.sql` adds `inventory_items.archived`/`archived_at` ("stop tracking" archives instead of deleting; archived items are hidden from the page shelf, vitals, and MCP reads) and `last_restocked_at` (stamped on any quantity increase; powers the "sitting at zero since…" archive suggestion).

`0022_finance_transactions.sql` is the transactions-first finance restructure (docs/finance-automation-plan.md): `balance_changes` gains `source` ('manual'/'import'/'assistant'), `is_transfer`, and a dedup `fingerprint` (`date|direction|cents`); `balance_after` becomes nullable/deprecated. New `account_reconciliations` table anchors each account's derived balance ("held X at end of day D"), seeded per account at migration time. `user_settings.daily_spend_estimate` is the manual everyday-spend fallback for the forecast.

`0023_spend_overrides.sql` creates `spend_overrides` (one row per user+future date): a pinned expected everyday spend for a specific day, set via the slider in the finance calendar's selected-day panel; it replaces the baseline estimate for that date (0 = no spend expected).

`0024_education.sql` creates `courses`, `course_sources`, `course_source_parts` (chunked-MCP-upload staging), adds encrypted `user_settings.google_ai_api_key`/`openai_api_key`, and the private `course-files` bucket. `0026_audio_episodes.sql` creates `audio_episodes` + the private `course-audio` bucket. `0027_worker_jobs.sql` creates `jobs`/`worker_status` + the `claim_next_job()` SKIP-LOCKED claim RPC (service-role only). `0028_course_cards.sql` creates `course_cards` (flashcards with got/miss progress). (`0025` belongs to the onboarding feature.)

`0030_income_fixed_monthly.sql` adds `income_sources.fixed_amount`/`fixed_day` (paired by a CHECK — both set or both null): both set switches the source to a fixed monthly income landing on that day each month; the hourly fields stay stored but dormant so unchecking restores them.

`0034_reset_tours.sql` is a one-shot data reset: `completed_tours = '{}'` for every user, paired with bumping the client mirror key to `mb-completed-tours-v2` (`TOURS_MIRROR_KEY` in `app/_components/onboarding/tours.ts`), so the reworked tours re-offer to everyone. Repeat this pair (reset migration + mirror-key bump) any time the tours are overhauled and should re-show.

`0032_inventory_shopping.sql` adds `inventory_items.shopping_pinned` (manual shopping-list pin), `est_price`/`price_source` ('ai'/'manual')/`price_checked_at` (estimated cost; AI lookups never overwrite 'manual'), and `user_settings.shopping_store`/`shopping_day` (grocery store for AI price lookups; weekly shopping weekday, 0 = Sunday, anchoring projected grocery spend). `0033_inventory_buy_amount.sql` adds `inventory_items.buy_amount`: the planned purchase amount in the item's own unit (null = one typical package) — `est_price` is the estimated **total** for that planned purchase, not per-unit × amount, because stores sell packs that don't map 1:1 to tracked units (the AI lookup does the pack math).

`0035_multi_tenant_mcp.sql` adds `user_settings.mcp_token_hint`/`mcp_token_created_at` (display metadata for the per-user MCP token whose SHA-256 hash lives in `mcp_token_hash` from `0016`) and re-creates `claim_next_job(allowed_users uuid[] default null)` so the home worker only claims allowlisted users' jobs.

`0054_urc.sql` creates `urc_devices` / `urc_jobs` / `urc_log` + the `claim_urc_job(p_device)` SKIP-LOCKED claim RPC for URC (see that section). It was the first place in the schema with RLS enabled and **no policies at all** (`urc_devices`, `urc_jobs`; `oauth_grants` / `oauth_used_codes` from `0059` are the same): both tables are service-role only, so a session JWT cannot read a device token hash, queue a session, or flip one to running with its own `session_url`. `urc_log` is select-own and append-only to clients.

`0055_urc_label.sql` adds the chat-chosen session label. `0053` was never written (the numbering skips it).

The 2026-10-26 security audit (`security/audit-2026-10`) adds `0056`–`0065`. **Apply order matters: deploy the code first, then apply these** (each migration's header says why). Notes:

- **Server-only tables (no client write policy).** `0056_jobs_server_enqueue.sql` makes `jobs` server-enqueued, and `0060_audit_log_server_only.sql` does the same for `ai_audit_log`. Both are select-own for clients; every write goes through the service client with an explicit `user_id`.
- **Constraints.**
  - `0057_course_source_path_check.sql` adds a CHECK that pins `course_sources.storage_path` to the owner's folder. It is added NOT VALID; validate it after applying.
  - `0063_urc_session_url_retention.sql` adds a CHECK so a finished URC job can't keep its link.
  - `0064_same_tenant_fks.sql` makes every FK between user-owned tables composite, `(user_id, x_id) → parent (user_id, id)`, so a row can never point at another tenant's row.
- **Token columns.** `0058_token_columns_server_only.sql` revokes client SELECT on the `google_tokens` and `vault_settings` token columns, which are now AES-GCM ciphertext (v2, AAD-bound to user + column).
- **OAuth.** `0059_oauth_grants.sql` creates `oauth_grants` and `oauth_used_codes` (service-role only), giving single-use codes and refresh-token families.
- **Retention.** `0061_retention_prune.sql` is a nightly `pg_cron` prune of terminal jobs, resolved proposals, old URC rows, and dormant users' Google tokens. It needs `pg_cron` enabled first.
- **Storage.** `0062_storage_lockdown.sql` stops `inventory-icons` from being listable and sets MIME/size limits on every bucket.
- **Grants and policies.** `0065_rls_hardening.sql` revokes anon's default table grants and rewrites every policy's `auth.uid()` as `(select auth.uid())`.

The widget logs (branch `joint-logger`) add `0068`–`0069`, also **code first, then the migrations**:

- `0068_joint_logs.sql` creates `joint_logs` (`grams` numeric in (0, 5], `logged_at`, `removed_at`): the "Joints Today" widget's log. Private, health-adjacent data: no snapshot, prompt or other tool reads it. Select-own for the session role, no client write policy; `remove_joint` is a soft delete (`removed_at`), so nothing is hard-deleted.
- `0069_pet_care.sql` creates `pet_care_log` (Taiga's care: `kind` in fed_am/fed_pm/in/litter/water/play, `at`, `by_label`, optional `share_token_id`) and `pet_share_tokens` (share links: SHA-256 `token_hash`, `label`, `revoked_at`). `pet_care_log` is select-own with no client write policy; `pet_share_tokens` has RLS on and **no policies** (service-role only, like `oauth_grants`). The log → link FK is composite, the `0064` pattern.

Every other table has RLS enabled and user-scoped policies. Never disable RLS as a debugging shortcut.

**Multi-tenant MCP invariant.** The MCP tool layer (`app/lib/mcp/reads.ts`, `writes.ts`, `courses.ts`, `brain.ts`, plus `proposeGenerateAudioOverview`) runs on the RLS-bypassing service client, so every function takes the authenticated caller's `userId` as its first parameter and every query filters by it. The route (`app/api/mcp/[transport]/route.ts`) resolves that id per request — OAuth token `sub`, `mbp_` PAT hash lookup (`app/lib/mcp/pat.ts`), or the legacy static token mapped to `MINDBOARD_OWNER_USER_ID` — and hands it to tools via `uid(extra)`. Never add an MCP tool that touches data without threading the userId, and never reintroduce env-based data scoping. Two guards back this rule (see "Security model"): the static scope-invariant test in `npm run test`, and the live two-tenant probe.

**Vault read-freshness invariant.** `listVaultNotePaths` and `readVaultNoteRaw` (`app/lib/brain/vault.ts`) default to an uncached tree fetch and must stay that way: they are how an agent verifies its own write landed, so a cached answer is a correctness bug, not a saved request. Do not "optimize" them back onto the cache — the cached path is stale-while-revalidate, so a read can be served the pre-commit tree even past the TTL, and on serverless the refreshed entry may not reach the next invocation. Staleness is opt-in via `{ fresh: false }` (the DockMount note-count badge takes it, and the people open-loop hydration in `app/lib/snapshots/planning-read.ts` takes it so ≤3 note reads share one cached tree — both display-only, neither a read-your-writes path). `getVaultCorpus` stays cached — it downloads every blob — as does `fetchBlob` (sha-addressed, immutable). Every path that commits to the vault must also invalidate the tag: `revalidateVaultTree(userId)` from Route Handlers, `expireVaultTree(userId)` from Server Actions (Next 16 allows `updateTag` only there). Invalidation alone is NOT sufficient for read-your-writes from a Route Handler, which is why the reads bypass the cache.

**Scope note.** Mindboard has grown well past the original task app, with the user's explicit approval. Finance and inventory are full features, and their recurring tables (`recurring_expenses`, `income_sources`, `inventory_usages`) are intentional — not violations of the rule below. The AI second-brain direction (see that section) further authorizes future tables for notes/wikilinks, goals, pgvector embeddings, and AI conversation/audit logs. The People tables (`0047`/`0048`) are likewise approved (Lucca, 2026-08-11 — see `docs/people-plan.md`). Outside those approved expansions, still do not add tables for subtasks, tags, attachments, reminders, dependencies, or two-way sync unless the user reopens scope.

## Google Calendar Integration

The calendar is embedded in the dashboard, not a separate `/calendar` page.

Key files:

- `utils/google/scopes.ts`: OAuth scopes requested during Google sign-in.
- `utils/google/calendar.ts`: server-only token refresh, calendar list fetch, all-calendar event fetch (`listEvents`), single-calendar event fetch (`listEventsForCalendar`), and `listCalendars` for the group linker UI.
- `app/auth/callback/route.ts`: stores `session.provider_token` and `session.provider_refresh_token` into `google_tokens`.
- `app/login/page.tsx`: requests Google OAuth scopes with `access_type=offline` and `prompt=consent`.
- `app/_components/dashboard-calendar.tsx`: month/week UI.
- `app/page.tsx`: dashboard server component that fetches tasks, groups, calendar events, and builds the calendar-id → group link map.

Current Google scopes:

```text
https://www.googleapis.com/auth/calendar.readonly
https://www.googleapis.com/auth/calendar.events
https://www.googleapis.com/auth/calendar.calendarlist.readonly
```

`calendar.events` is read+write on events (no calendar management) and powers the drag-to-reschedule and inline edit features.

The app reads all Google calendars the user can access, skips free/busy-only calendars, fetches events from each readable calendar, and falls back to the primary calendar if the calendar-list request is not authorized yet.

Groups can be linked to a specific Google Calendar via `groups.google_calendar_id`. Events from a linked calendar render as read-only virtual rows in the today list (mixed into "today" and "due soon" by start time) and on the linked group's page (an "upcoming events" section). Past events (started before today, or timed and already ended) are filtered out client-side. The linking is one-way: Mindboard reads from Google and does not write back.

Required Vercel env vars:

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
```

No Google API key is used. Do not commit API keys, access tokens, refresh tokens, session objects, or service-role keys. Do not log provider tokens.

After changing Google scopes, the user must:

1. Add the scope in Google Cloud OAuth consent.
2. Redeploy.
3. Sign out and sign back in so Supabase returns a provider token with the new scope.

## Calendar UX

Dashboard calendar supports month and week views.

- Month view shows a compact 7-column grid with task/event chips and overflow counts. Month view is read-only.
- Week view shows a larger week grid with a due/all-day row plus timed Google events in an hourly grid. Week view supports drag-to-reschedule on tasks, all-day events, and timed events:
  - Tasks drag horizontally between days; the new column becomes the task's `due_date`.
  - All-day events drag horizontally between days.
  - Timed events drag in two dimensions; the new x position picks the day, the new y position picks the start time snapped to 15-minute increments. Duration is preserved.
  - Drag uses `@dnd-kit/core` with a `MouseSensor` only (6px activation distance): drag-to-reschedule is a desktop affordance and is deliberately disabled on touch, where chips tap through to the selected-day list and its edit panels instead.
  - Events from non-writable calendars (`reader` accessRole) appear dimmed and are not draggable.
- Below the grid is a "selected day" list. Tapping an editable Google Calendar event in that list opens an inline edit panel with date and time inputs (or just date inputs for all-day events). Saving PATCHes Google via `rescheduleEvent`.
- Mindboard tasks currently only have `due_date`, not due times, so they render in the due/all-day row.
- Google Calendar events can render as timed blocks or all-day items.
- Calendar events show their Google calendar name/color where available. Events from a calendar linked to a Mindboard group instead show the group's name and color, so a linked group's tasks and events render in the same color across the dashboard calendar widget and the task list.

Event rescheduling (write-back of `start`/`end`) is shipped. Event creation, deletion, title editing, attendee changes, and calendar/calendar-list management are out of scope unless the user explicitly opens a new checkpoint for them.

## Task UX

Capture is the highest-priority interaction. It lives in the **Dock** (`app/_components/dock.tsx`, mounted globally by `dock-mount.tsx`), whose one field parses three modes (task / spend / note; grammar in `app/lib/capture/parse.ts`) and hands optimistic rows to the open list through `capture-bus.ts`.

- It is a fixed bottom island.
- It should stay usable while scrolling.
- The input should stay focused after submit.
- Due-date chips stick across submits for quick batch entry.
- The group selector chip also sticks across submits. It opens a compact bottom-adjacent picker with "inbox" plus every active group, and new tasks should be inserted into the selected group.
- The `+ notes` chip opens a compact textarea for Markdown notes. Notes are trimmed, stored in `tasks.notes`, and cleared after submit. Keep the stored value as raw Markdown text; do not render HTML from it unless a future feature adds a sanitizer.

Every open task row on `/tasks` wears a thin 2×28px trim in its group's colour between the checkbox and the title (`TaskRow` resolves it from the `groups` prop by `group_id`, since `/tasks` passes bare `Task`s without `group_color`); inbox tasks keep the slot blank so titles stay aligned, and done rows drop it. The dashboard stream's `CardRow` is a separate component and still carries the group colour on its left edge.

Tapping the title of any task row expands an inline edit panel with four fields, all auto-saving where applicable:

- Rename (saves on Enter or blur).
- Due date via the same today/+date/clear chips as the capture bar.
- Group selector (a dropdown of every active group plus "inbox"), used to sort inbox tasks into the right group from any list. When the task's new group no longer matches the current page (inbox or a single group), the row drops off the list optimistically.
- Markdown notes textarea (saves on blur into `tasks.notes`).
- `✦ follow up` (open tasks only): a textarea + "send to claude" that queues the same `followup` job the Apple Watch dictates (`queueTaskFollowup` in `app/actions/tasks.ts` → `queueFollowupFromWatch` in `app/lib/watch/followup.ts`, payload `source: "mindboard app"`). The home worker's Claude Code run does the research and creates one follow-up task in the same group with the same due date; the original stays open. The panel only shows "queued" at submit time — there is no in-app pending/failed indicator yet (the watch reads `meta.followups`). Non-allowlisted accounts see the worker's "no home worker serves this account" error inline.
- Delete is in the same panel.

Group edit lives in `app/tasks/groups-client.tsx`. Tapping the `···` on a group row opens an inline panel with rename, type, color, Google Calendar link, and archive. The shared `ColorPicker` and `TypePicker` components are reused by the create form and the edit panel. `CalendarLinkPicker` lists every readable Google Calendar from `listCalendars`.

Color picker:

- 12 preset swatches.
- A custom swatch with a rainbow conic gradient and a `+` glyph that opens the native `<input type="color">` for any RGB value.
- When the picked color is not in the preset palette, the custom swatch displays the chosen color and the hex is shown below.

Task optimistic UI patterns are in:

- `app/_components/stream-client.tsx`: the dashboard stream. Optimistic capture should map the selected group id to `group_name`/`group_color` immediately.
- `app/_components/tasks-client.tsx`: the `/tasks` list (all, inbox, or one group), removes a task from the visible list when its group is changed off the current page. Optimistic capture should only show a new task if its selected group belongs on the current page.

Mutations live in:

- `app/actions/tasks.ts`: `createTask`, `toggleTaskStatus`, `updateTask` (title, due date, group, notes), `deleteTask`, `queueTaskFollowup` (queues a `followup` worker job from the edit panel).
- `app/actions/groups.ts`: `createGroup`, `updateGroup` (name, type, color, Google Calendar link), `archiveGroup`.
- `app/actions/calendar.ts`: `rescheduleEvent` (Google Calendar PATCH on `start`/`end`).
- `app/actions/finance.ts`: category/account/recurring-expense/income-source CRUD, `recordBalanceChange` (balance update → transaction rows + reconciliation anchor), `updateBalanceChange` (amount/date/category/note edits), and `deleteBalanceChange` — the latter two re-derive the cached account balance (see Finance).
- `app/actions/inventory.ts`: inventory group/item/usage CRUD and quantity adjustments; `app/actions/inventory-icon.ts`: item icon upload/generation.
- `app/actions/auth.ts`.

**Agent hand-off (2026-09-09; design: `docs/superpowers/specs/2026-09-09-agent-handoff-design.md`).** Two ways to hand an open task to the home PC, both in the task edit panel: `✦ follow up` (a `followup` job → `worker.py` runs a web-research-only Claude with no shell or credentials → the server creates one new follow-up task from its result, same group and due date) and `✦ do it` (`app/_components/dispatch-sheet.tsx` → `requestTaskDispatch` → a `task_dispatches` row, migration 0051 → `run.mjs` Track C drains it on the 5-minute poll and writes `## Agent result` into the notes, `ai_state` building → built/failed). `✦ do it` also sits on the stream cards, where it renders only for the owner (`agentServicesUser` in `app/page.tsx`): `run.mjs` claims over the owner's personal MCP token, which is user-scoped, and follow-ups are served for the owner only (`queueFollowupFromWatch` refuses anyone else, and the claim path re-checks) because they run on the owner's PC. Neither button is gated in the panel; the action answers "no agent PC serves this account". Executor guardrails: `overnight/dispatch-capabilities.md` (never submit/send/sign/purchase, never `main`, never `git push`).

**One lifecycle (2026-09-09).** `tasks.ai_state` gained `declined` (migration 0052): overnight triage writes it with the reason under `## AI triage — <date>` instead of only caching infeasible verdicts in `overnight/state.json`; the edit panel shows `✦ not taken` plus the reason (`latestSection`/`firstLine` in `app/_components/notes-sections.ts`) and opens the follow-up composer by default without focusing it (focusing on open would pop the phone keyboard); `clear` re-triages on the next run because `pickLifeTasks` only picks null `ai_state`. Approving a plan (`setTaskAiState(id, "approved")`) also stamps `agent_run_requested_at` for the owner, so the 5-minute poll runs a sweep: `✦ queued → ✦ working… → ✦ done` without a second tap; the panel notes "the pc picks it up within ~5 min" / "queued for the 4am run" / "couldn't wake the pc — it runs at 4am". The action returns `{ error, stamped, stampError }`; `requestAgentRun` shares its `servesAgentRuns`/`stampAgentRun` helpers.

## Finance

`/finance` is a money tracker and cashflow forecast. No bank/Plaid sync — but statement screenshots import through the `update_finance` MCP/assistant tool (see below). Design + decisions: `docs/finance-automation-plan.md`.

- **Transactions-first model** (migration 0022): `balance_changes` is a true transaction ledger — rows are dated, editable, and deletable. An account's balance is **derived**: latest `account_reconciliations` anchor ("held X at end of day D") + signed sum of rows outside it (dated after `as_of`, or on `as_of` but created after the anchor row). `accounts.balance` is a cache recomputed on every write by `recomputeAccountBalance` (`app/lib/finance/recompute.ts`); the pure math + `changeFingerprint` (`date|direction|cents`, dedup) live in `app/lib/finance/derive.ts`. `balance_after` is deprecated (unwritten, unread; column dropped in a later cleanup). Writers must insert transaction rows BEFORE the anchor that accounts for them.
- The manual flow is unchanged in feel: "update balance" diffs against the stored balance, writes categorized rows, and stamps a reconciliation anchor at the new balance (the anchor absorbs drift). A single decrease can be **split across multiple spending categories**; splits must sum to the decrease (`recordBalanceChange` + `allocations[]`; cent-accurate `splitEvenly`/`sumMoney` in `app/_components/money.ts`). Ledger rows now support amount/date/category/note edits and deletion (history panel in `app/finance/accounts-section.tsx`), each followed by a balance re-derive.
- **Statement import**: `update_finance` is a batched propose → confirm write on both the MCP server and the in-app assistant — spend/income (dated, duplicate-skipping via fingerprints, per-op `force`), transfer (paired `is_transfer` rows, e.g. card payments — excluded from all spending analytics), reconcile (anchor at the statement's ending balance; resolver orders it last), create_category / create_recurring (referenced by later ops in the same batch), adjust/remove (corrections by ledger-row id; adjust's `markTransfer` reclassifies a mis-imported row as a transfer). Pure batch logic is unit-tested in `app/lib/mcp/finance-ops.ts`; the executor lives in `EXECUTORS` (`app/lib/mcp/writes.ts`). Claude reads the screenshot in the chat — Mindboard has no OCR. Credit accounts store owed as a **negative** balance; card purchases are spends, card payments transfers.
- `recurring_expenses` land `monthly` (day-of-month, clamped), `weekly` (weekday), `daily`, or `custom` (every `interval_days` from `start_date`). They are projection inputs only — they do not write ledger rows.
- `income_sources` are wage jobs: a linked Google Calendar's timed events are treated as worked shifts; net pay = hours × `hourly_wage` × (1 − `tax_rate`/100). An optional pay schedule (weekly/biweekly/monthly + anchor payday + period) pays a lump on each payday; with no schedule, pay lands on the day worked. A source can instead be **fixed monthly** (`fixed_amount` + `fixed_day`, migration 0030): the amount lands on that day each month (clamped in short months), the wage/tax/calendar/schedule fields hide in the UI and are ignored by projections (but stay stored for toggling back), and no Google fetch happens for it.
- The right-column finance calendar shows projected end-of-day **net worth** (sum of account balances): days ≤ today are recorded actuals, days > today forecast wage income − recurring bills − **estimated everyday spend**. The everyday layer is a FLAT daily rate read as a predicted **minimum**: half the **median weekly** discretionary total over the trailing ~12 full weeks ÷ 7 (`MIN_SPEND_FACTOR` in `app/_components/spend-baseline.ts`, unit-tested; calibrated 2026-07-08 because the raw median's one-sided errors — missed bills, in-week one-offs — read high). The half factor applies only to the history-derived rate — override pins and the manual estimate stay face-value. It is deliberately NOT weekday-shaped: statement imports carry *posted* dates, and banks park weekend purchases on Monday, so weekday buckets learn the bank's posting calendar. Bills are excluded by amount+category match against active recurring rules with NO date requirement (payments wander); transfers are excluded; zero weeks count. Per-day resolution: `spend_overrides` pin (slider in the selected-day panel, 0 allowed) → confident rate (≥4 full weeks) → manual `user_settings.daily_spend_estimate` → nothing. A **projected-groceries layer** (`app/_components/grocery-forecast.ts`, pure + unit-tested) lands each priced shopping-list entry on the first `user_settings.shopping_day` on/after its projected run-out (undated out/low/pinned entries land at the next trip) and **deducts each trip from the following days' everyday baseline** (`deductBaseline`) so grocery spend isn't double-counted; day cells render trips as a second muted `≈−` line and the selected-day panel lists the trip's items. Off until a shopping day is set. Estimates render muted with a `~` prefix (`estimatedOutflow` on `DayRow`), distinct from firm amounts. Projection math is pure and unit-tested in `app/_components/finance-projection.ts`.

Files: `app/finance/page.tsx`, `app/finance/finance-client.tsx`, `app/_components/grocery-forecast.ts`, `app/_components/shopping-list.ts`, `app/finance/accounts-section.tsx`, `app/_components/finance-calendar.tsx`, `app/_components/finance-projection.ts`, `app/_components/spend-baseline.ts`, `app/_components/finance-types.ts`, `app/_components/money.ts`, `app/actions/finance.ts`, `app/lib/finance/derive.ts`, `app/lib/finance/recompute.ts`, `app/lib/mcp/finance-ops.ts`.

## Inventory

`/inventory` is "the shelf": a calm picture of what the user HAS, with a per-item depletion forecast. The design rule is have-first — attention is opt-in (an item only shows a "low"/run-out hint when the user set a `reorder_threshold` or usage rule), and running out is an exit, not an alarm. Full design rationale in `docs/inventory-redesign-plan.md`.

- Active items render grouped by `inventory_groups` and alphabetical, with inline −/＋ steppers. Items at zero stay inline showing 0 with a greyed icon, a small danger `!` badge, and an `out` status label — restock is the normal `+` stepper (the old "ran out" footer is gone). User-facing copy calls the feature "inventory", not "stock" (tool ids like `update_stock` are unchanged).
- **Lifecycle**: `stop tracking` archives (swipe-left on mobile, hover ⏏ on desktop, the detail panel, or select-mode bulk bar). Archived items live in a collapsed "not tracking" section with `restore` and `delete forever`; hard delete only exists there and behind a confirm in the detail panel. An item at zero for 14+ days gets at most one quiet "stop tracking?" suggestion row, never a modal.
- **Omnibox**: the single field on top is search + capture. Plain text filters; `12 eggs` (recount), `+2 milk` (add), `-1 rice` (remove) apply instantly on enter when every ref resolves to an existing item. Batches that create new items, and free-form text (parsed by one forced-tool Claude call using the user's stored API key), come back as a propose → confirm receipt in the universal `ProposalCard`. Grammar: `app/_components/stock-capture-parse.ts`; server actions: `app/actions/stock-capture.ts`. The Dock's three-mode capture grammar is untouched — stock capture is page-local by design.
- **Agent editing**: `update_stock` is a batched propose → confirm write (add/remove/set/create/archive/restore; items referenced by id or fuzzy name — exact → unique substring, ambiguity fails with candidates) exposed on both the MCP server and the in-app assistant, with `list_inventory` as the id-source read. Pure batch logic (validation, resolution, receipt rendering) is unit-tested in `app/lib/mcp/inventory-ops.ts`; the shared executor lives in `EXECUTORS` in `app/lib/mcp/writes.ts`, so MCP `confirm_action` and the in-app `confirmProposal` both apply it.
- **Shopping list**: a toolbar button opens a right-aside panel of everything worth buying — derived entries (out, at/below threshold, projected run-out within 7 days via `buildShoppingList` in `app/_components/shopping-list.ts`, pure + unit-tested) plus manual pins (`shopping_pinned`). Entries carry a planned buy amount (`buy_amount`, qty input in the panel row and detail panel; changing it auto-refreshes a stale AI price, never a manual one) and an editable price — the estimated total for that planned purchase: AI-looked-up (`app/lib/shopping/price-lookup.ts`, one web-search Claude Haiku call per item on the stored Anthropic key against `user_settings.shopping_store`; direct source-labeled cache write, never overwrites a `manual` price) or hand-entered. Pinning without a price triggers a post-response `after()` auto-lookup (UI action and `executeUpdateStock` both). Agent surface: `update_stock` ops `pin_shopping` (optional `price`/`buyAmount`)/`unpin_shopping`/`set_price`/`set_buy` (+ optional `price` on `create`; create-then-pin works in one batch via `pendingItem`), the `shopping_list` read, the direct `lookup_prices` tool, and `get_preferences`/`update_settings` carrying `shoppingStore`/`shoppingDay` — all on both MCP and the in-app assistant.
- The item detail panel opens with an icon + name header (thumbnail, editable name, describe-prompt, generate/upload/remove) instead of the old bottom "appearance" disclosure, and includes a shopping-list pin toggle + price field.
- Select mode (toggle next to list/grid) turns rows into checkboxes with a sticky bulk bar: stop tracking · move to group · delete.
- `inventory_usages` are recurring consumption rules (`day`/`week`/`custom`) spread to an effective daily rate (day = amount, week = amount/7, custom = amount/interval_days). All usages sum to one smooth declining projection — weekly usage does NOT land on a specific weekday.
- Each item's detail panel shows an `InventoryCalendar` with projected remaining quantity per day, the run-out day, and the reorder-by day when `reorder_threshold` is set. Projection math is pure and unit-tested in `app/_components/inventory-projection.ts`.
- Item icons are uploaded or generated and served from the public `inventory-icons` storage bucket (migration `0005`).

Files: `app/inventory/page.tsx`, `app/inventory/inventory-client.tsx`, `app/_components/shopping-list.ts`, `app/lib/shopping/price-lookup.ts`, `app/actions/shopping.ts`, `app/_components/inventory-calendar.tsx`, `app/_components/inventory-projection.ts`, `app/_components/inventory-types.ts`, `app/_components/inventory-units.ts`, `app/_components/unit-picker.tsx`, `app/_components/stock-capture-parse.ts`, `app/actions/inventory.ts`, `app/actions/inventory-icon.ts`, `app/actions/stock-capture.ts`, `app/lib/mcp/inventory-ops.ts`.

## Learn

`/learn` is the education section (design record: `docs/education-plan.md`): a **course** is a NotebookLM-style container whose files become vault knowledge, podcasts, and study material. The vault stays the knowledge layer — converted markdown and generated study documents land in the GitHub vault under `Courses/<course>/`; Postgres holds only operational metadata.

- **Ingestion, three paths, one contract** (markdown → vault via the create-only `Courses/` writer, a second fenced direct-write exception alongside `capture_to_brain`'s `Inbox/`): (1) chat-AI transcription over MCP — `begin_source_upload` → `append_source_markdown` (contiguous 1-based parts ≤20k chars) → `finalize_source`, on subscription tokens; (2) the home worker (MinerU, free); (3) Claude-API conversion on the stored key (`app/lib/learn/convert.ts`: `unpdf` probe → `pdf-lib` ~20-page slices with 1-page overlap → per-slice document-block calls → anchor-trimmed stitch). Original PDFs upload browser→storage directly (private `course-files`, `{user}/{source}/` folders).
- **Audio overviews** (`app/lib/learn/episodes.ts` + `podcast-script.ts`): Claude writes a typed script — two hosts (flavors deep-dive/brief/debate) or a single narrator (flavor solo) — from the sources' vault markdown; voices render via **Gemini Flash TTS** (one multi-speaker request; PCM→WAV in pure JS — no ffmpeg on Vercel) or **VibeVoice on the home worker** ($0, queued). Episodes live in `audio_episodes` + the private `course-audio` bucket, played via signed URLs. MCP `generate_audio_overview` is propose → confirm (it spends money); the in-app tap executes directly.
- **Home worker** (`worker/worker.py` + `worker/README.md`): pull-based, no inbound ports, no DB key on the PC — it polls `POST /api/worker` (bearer = `WORKER_BEARER_TOKEN`; it falls back to `MCP_BEARER_TOKEN` only while the new variable is unset) for claim/heartbeat/complete/fail; claims are atomic (`claim_next_job(allowed_users)`, stale-heartbeat reclaim, 3-attempt dead-letter) and **allowlist-gated**: only jobs from the owner + `WORKER_ALLOWED_USER_IDS` (comma-separated ids; `workerAllowedUserIds()` in `app/lib/mcp/config.ts`) are claimed, and the enqueue paths (`queueSourceConversion`, the vibevoice branch of `generateEpisodeFor`) refuse non-allowlisted users up front. PDFs travel via signed download URLs and audio via signed upload URLs; all vault/Postgres finalization stays in the app. The settings connections card shows online/queue state from `worker_status`.
- **Grounded chat** (`/api/course-chat` + `/learn/[id]/chat`): selected sources attach as citation-enabled text documents; answers stream over SSE and end with numbered citation chips (quoted passage + `noteHref` deep link into `/brain`). Source-subset toggling is the context strategy — no pgvector, honoring the cancelled Phase 3.
- **Study** (`/learn/[id]/study` + `app/lib/learn/artifacts.ts`): study guide/FAQ/briefing/timeline generate as vault notes (`type: course-artifact`); flashcards persist in `course_cards` with got/miss progress (reveal → grade, retest-missed, weak-cards deck).
- **Connections** (settings): every provider key lives in one section, one `ConnectionCard` recipe (status dot, last-4 hint, plain-language "powers" line, verify-on-save), all encrypted server-side via `app/actions/connections.ts` + `app/lib/connections/keys.ts`. Icon-generation keys moved here from localStorage; only provider/model prefs stay client-side.

Files: `app/learn/*`, `app/actions/learn.ts`, `app/actions/connections.ts`, `app/lib/learn/*`, `app/lib/connections/*`, `app/lib/mcp/course-ops.ts`, `app/lib/mcp/courses.ts`, `app/api/course-chat/route.ts`, `app/api/worker/route.ts`, `app/_components/learn-types.ts`, `app/_components/connection-card.tsx`, `worker/*`.

## People

`/people` is the relationship layer (design record: `docs/people-plan.md` — read it before touching this feature; its §2 doctrine is load-bearing). The vault's `People/*.md` notes stay the WHO; Postgres owns the WHEN: `people` + `person_interactions` (migration `0047`) and `person_mention_candidates` + `user_settings.people_scan_watermark` (migration `0048`).

- **Three signals, never merged**: *talked* (`person_interactions` rows — assistant-logged or user-confirmed only), *noted* (vault frontmatter `updated`), *on your mind* (mindspace mention candidates). Only *talked* drives attention math; unreviewed candidates may **quiet** a nudge (the §2 asymmetry rule in `app/lib/snapshots/people.ts`) but never create contact. `occurred_precision` `'approx'` rows never render a fabricated date.
- **Attention is opt-in** (`checkin_days`, the inventory model): eligible = cadence set + not archived + not snoozed + has ≥1 logged interaction (cadence-setting runs a one-tap backfill). At most ONE suggestion per surface; `attention_snoozed_until` makes "not now" durable (7 days).
- **The roster** (`/people`) is a flat alphabetical directory with a first-run seeding checklist; exclusions persist as archived-at-creation tombstone rows. The **dossier** (`/people/[id]`) is server-rendered (NoteView needs the corpus — it never crosses to a client component) and composes intro (`extractIntro`), `## Open questions` bullets (`extractSectionBullets`), the interaction log, and candidate review (pull, not push; confirming asks *when* separately).
- **Vault sync** (`app/lib/people/sync.ts`) runs in `after()` on the service client with **threaded** credentials (`readVaultCredentials(serviceClient, userId)` — the userId-only wrappers use the cookie client and throw there); adoption only onto `vault_path is null` rows; stale paths nulled on successful tree fetches only; the mention scan (watermark, candidates-before-watermark ordering) chains after it.
- **Agent surface**: `update_people` (propose → confirm through `EXECUTORS`; ops in `app/lib/mcp/people-ops.ts`, resolved ops store ids), `list_people` (metadata only), `get_person` (single-note read, capped mention excerpts). `get_snapshot` wide mode carries attention (≤3, with open loops) but **never mention snippets** (§9).
- **Groups** (migration `0049`): `people_groups` + `people.group_id` — optional CONTEXTS (family / school / brazil), **never closeness tiers**; the roster wears the group color on its left edge (a–z / by-group sort toggle), managers live under `/people` and in the dock groups sheet's people tab, and `update_people` gains `create_group`/`set_group`. `✦ suggest groups` (`app/lib/people/suggest-groups.ts`) is one forced-tool Haiku call on the stored key over the vault notes, landing as a normal `update_people` proposal; it only ever proposes for ungrouped people and hard-filters ranking-style names.

Files: `app/people/*`, `app/actions/people.ts`, `app/lib/people/*`, `app/lib/data/people.ts`, `app/lib/snapshots/people.ts`, `app/lib/mcp/people-ops.ts`, `app/_components/people-types.ts`, `app/_components/people-recency.ts`.

## Command Center (dashboard stream)

The dashboard (`/`) opens with a **stream** (`app/_components/stream-client.tsx`): a compact daily pulse header — clock + date, tasks-to-clear count, free-hours today, and a daily-log mood row — above `NOW` / `NEXT` / `LATER` task sections. On desktop a week calendar pane sits beside it (`app/page.tsx` renders a `lg:grid-cols-2` layout with the calendar column gated `hidden lg:block`, `data-tour="calendar-pane"`); on mobile the stream stands alone and the calendar is the dedicated `/week` route. It is deterministic (no AI), anchored to *today* regardless of the calendar month, and composed from:

- `app/lib/data/*` — reusable, `cache()`-deduped, RLS-scoped reads (finance, inventory). It reuses the dashboard's cached read for tasks/events, so the common current-month view adds no extra Supabase/Google round-trips.
- `app/lib/snapshots/*` — pure, unit-tested rollups (`financeSnapshot`, `inventorySnapshot`, `tasksSnapshot`, `scheduleSnapshot`) that reuse the finance/inventory projections; the only net-new math is calendar free-gap computation.
- `app/_components/stream-client.tsx`, fed by `getStreamData` in `app/page.tsx` (`StreamSection`, its own Suspense boundary); the desktop week pane is `WeekPaneSection` → `DashboardCalendar`. (The earlier horizontally-scrollable `vitals-strip.tsx` / `getVitalsData` / `VitalsSection` was replaced by this stream — those symbols no longer exist.)

**Timezone convention.** The process clock is UTC on Vercel. The dashboard stream is timezone-aware via `user_settings.timezone`: `app/page.tsx` computes the header clock (`formatClock12`), the date label, and the stream's `today` in the user's zone (`todayISO(timeZone)` / `safeTimeZone` in `app/_components/date-utils.ts`), passes `timeZone` into `streamSnapshot` for all wall-clock facts (daily-log invite gate, due-time checks, event day bucketing), and `saveDailyLog` stamps `log_date` in the same zone. The wake-window/free-time math (`app/lib/snapshots/schedule.ts`: `scheduleSnapshot`, `freeGaps`, `freeIntervalsForDay`) is now zone-aware too — it takes an optional `timeZone` and computes windows via the pure `app/lib/snapshots/zoned-time.ts` helpers (`zonedWallTimeToUtcMs`, `zonedDateKey`, `zonedClock`, `zonedIso`). Both `get_snapshot` surfaces and the horizon planning snapshot pass it, so free hours land in the user's day, not UTC. **`todayISO(timeZone: string | null)` REQUIRES its argument (2026-08-01, audit tranche 2)** — the old optional `?` silently defaulted 31 of ~43 call sites onto the UTC process clock and was the entire defect class. Several other signatures now require a zone or a resolved date key for the same reason, so `tsc` enumerates their callers: `currentMonth`/`normalizeMonth` (`app/lib/data/dashboard.ts` — these drive the **server-side** 42-day fetch window, so on the process clock the last evening of a month fetched the wrong month's grid), `occurrenceBusyEvents`/`slotBusyEvents` (`app/lib/recurrence.ts`), `recomputeAccountBalance` (`app/lib/finance/recompute.ts`), and `getSpendHistory`/`getSpendOverrides` (`app/lib/data/finance.ts`).

**What `null` actually means — read this before writing one.** `null` selects the **device** clock, not "the browser". A client component's *first* render happens on the server, where the process clock is UTC, so `null` produces a UTC day in the SSR payload and the device's day only after hydration. `null` is therefore correct only where a post-hydration flip is acceptable: transient display text, a default form value, a chip label. It is **wrong** wherever the value is compared against something computed server-side in the stored zone — a `dateKey` from `freeGaps`, an `occurred_at` stamped by `todayKey`, a projection anchored to the page's `today` — because for a user whose device zone differs from `user_settings.timezone` that disagreement is permanent, not a flash. In those cases thread the server's day down as a prop. Every component that displays, compares or writes a day now takes a required `today`: `StreamClient`/`CardRow` and `DashboardCalendar`/`WeekView` (from `app/page.tsx`), `Dock` (from `DockMount`), `TasksClient`/`TaskRow`/`EditPanel` (from `/tasks`), `FinanceClient`/`FinanceCalendar`/`AccountRow`/`BalanceUpdatePanel`/`HistoryRow` (from `/finance`), and `ExpensesManager`/`IncomeManager` (from `/finance/setup`). Two resolver spellings are in use and both are fine: pages that already hold a `SupabaseClient` call `todayKey(supabase, user.id)` (`/tasks`, `/finance/setup`, `DockMount`); pages that already resolved prefs call `todayISO(safeTimeZone(prefs.timezone))` (`app/page.tsx`, `/week`, `/finance`). `formatDue`, `formatClock12` and `formatLongWeekdayMonthDay` require the day or zone too, so no display helper can quietly re-derive one.

**Event instants are the other half (2026-09-06).** A `today` prop fixes which day is highlighted, but Google events arrive as *instants* (`dateTime` with an offset), and every conversion of an instant into a day column, an hour position, a label, or a written-back timestamp used to go through device-local `Date` getters — so a Vancouver 09:00 rendered at 17:00 on a UK laptop even though `today` was Vancouver's. `DashboardCalendar`, `WeekView` and `EventEditPanel` now take a required `timeZone: string | null` (the stored zone; `null` = device), and every instant conversion goes through `app/_components/event-time.ts` (`eventDateKey`, `eventMinutes`, `wallMinutesToIso`, `wallTimeToIso`, unit-tested) or `formatClockTime(value, timeZone)`. Both write paths — drag-reschedule (`wallMinutesToIso`) and the edit panel (`wallTimeToIso`) — must build the instant in the same zone the grid displayed it in, or a drag silently shifts the event by the zone difference. Do not reintroduce `new Date(iso).getHours()` or `toDateKey(new Date(iso))` in the calendar client.

**The test to apply, because "it's a client component" is not one.** Ask whether the value is *rendered* or *compared/written*.
- **Compared** against anything the server produced in the stored zone — a `freeGaps` `dateKey`, a `todayKey`-stamped `occurred_at`, the NOW/NEXT/LATER sectioning `streamSnapshot` computed — means the two clocks must agree. Thread the server's day.
- **Written** is stricter: a day that reaches a date column is **never** display-only, because it persists instead of healing on hydration. `createTask`/`updateTask` store `dueDate` verbatim, and `recordBalanceChange`'s `normalizeOccurredAt` only falls back to the server's day when the field is *absent* — which none of these forms send. Same for `recurring_expenses.start_date` (the anchor for every projected `custom` occurrence) and `income_sources.anchor_payday`/`period_start`/`period_end`.

**Why this bites by default, not just while travelling.** The server's day is **UTC for any account nobody has configured**, via two separate paths: `user_settings.timezone` is `timezone text not null default 'UTC'` (`0011_user_settings.sql:12`), so a row that exists but was never edited already says UTC; and when there is *no* row at all, `getUserPreferences` returns `DEFAULTS` with `timezone: null` (`app/lib/data/settings.ts:64`), which `safeTimeZone` turns into the process clock — also UTC on Vercel. `preferences-form.tsx` only *guesses* the real zone as a form default and never persists it unprompted. So for an unconfigured account the server's day is UTC while the device's is local, and the two diverge **every evening after 17:00 PDT**. Persisting the browser's guess when the value is still the default would remove the whole failure mode; until then, treat "server day ≠ device day" as the normal case, not an edge case.

Four `todayISO(null)` calls remain, all in inventory and none of them written anywhere. Three are render-only: run-out hints and the shopping-list preview (`inventory-client.tsx`) and the depletion projection (`inventory-calendar.tsx`). The fourth is **not** — `inventory-client.tsx`'s "sitting at zero" nudge does `daysBetween(zeroSinceKey(item), today)`, comparing the device day against a UTC-sliced stored timestamp, so the >=14-day threshold can drift by a day. Left as-is deliberately: the blast radius is one suggestion row appearing a day early or late, and the fix costs a prop thread through the inventory page. Do not cite it as an example of a safe `null`.

There are exactly **two blessed boundary resolvers** — `todayKey(supabase, userId)` (`app/lib/mcp/config.ts`, async, reads `user_settings.timezone`) and `safeTimeZone` — and no ambient clock object. `eslint.config.mjs` adds a `no-restricted-syntax` backstop under `app/lib`/`app/actions`/`app/api` for `.toISOString().slice(0, 10)` and local calendar fields read off a bare `new Date()`; it is a tripwire on two idioms, **not** coverage — ESLint cannot follow dataflow, so a `new Date()` bound to a variable is invisible to it. Required arguments are the mechanism; the lint rule is the safety net. Cross-zone/DST behavior is table-tested in `__tests__/timezone-sweep.test.ts` (Vancouver / Tokyo / UTC, both 2026 DST boundaries, plus call-site assertions). The former server-side debts are now closed (2026-07-10): the dashboard's free-time (`getStreamData`) and week pane (`WeekPaneSection`) in `app/page.tsx` thread `timeZone` into `scheduleSnapshot`/`freeGaps`; the finance server action (`app/actions/finance.ts`: `createAccount`/`recordBalanceChange`/`setSpendOverride`) resolves the owner's zone so recorded dates, fingerprints, and the future-override guard land on the local day; `getSpendOverrides`/`getSpendHistory` (`app/lib/data/finance.ts`) key their windows off `todayISO(timeZone)`; and MCP `todayKey()` (`app/lib/mcp/config.ts`) is now async and resolves the owner's `user_settings.timezone` per request, so the assistant/MCP and the app agree on "today" near local midnight. When adding user-facing wall-clock logic, take a `timeZone` input rather than calling `getHours()` on the server.

**Horizon planning read.** `get_snapshot` — the in-app assistant tool (`app/lib/assistant/tools.ts`) and the remote MCP tool of the same name (`app/api/mcp/[transport]/route.ts`) — has a wide mode: pass `horizonDays` (1–60) or `verbose:true` and it returns a cross-domain plan over `today…+horizonDays` — per-day schedule (timed Google events, Mindboard time-blocks, materialized recurring-task occurrences, all source-tagged; free gaps; free-hours-before-5pm; committed minutes), every open task with due time/duration + a scheduled flag, upcoming recurring bills + projected end-of-day net worth per day, inventory run-out estimates, and the recent check-in trend + active goals — all in the user's zone with explicit ISO offsets. The bare `get_snapshot` (no args) keeps the lean, fast default shape (the assistant tool branches; the MCP `get_snapshot` is always the wide read, since the four lean `*_snapshot` MCP tools already exist). Pure aggregation lives in `app/lib/snapshots/planning.ts` (unit-tested, no fetching); the session-less fetch/compose assembler is `app/lib/snapshots/planning-read.ts` (`buildPlanningSnapshot`, client-agnostic so the service and session clients share it); the shared cashflow core is `app/lib/finance/forecast.ts` (`buildFinanceForecast`, also backing MCP `finance_forecast`).

## URC (remote-control sessions on the home PC)

**Retired.** The PC's URC agent no longer runs, and the four tool descriptions say so. Don't offer `spawn_urc`; phone-steerable workers start with `fleet run`. The rest of this section describes the code that is still in the repo.

URC starts a Claude Code **remote-control session** on Lucca's Windows PC from a claude.ai chat, over MCP, and hands back the private `claude.ai/code/session_…` link. Four tools (`spawn_urc` propose → `confirm_action`, `get_urc_status`, `list_urc_sessions`, `stop_urc`), migration `0054_urc.sql`, server logic in `app/lib/urc/*`, the PC's door at `app/api/urc/device/route.ts`, the agent in `worker/urc-agent.mjs` (+ pure `worker/urc-guards.mjs`). Operator docs: `worker/URC.md`.

- **Three gates, one per layer.** (1) Server env `URC_OWNER_USER_ID` — the tools are registered only when it is set and every handler refuses anyone else; all four also refuse `clientId === "static"` and `clientId === "pat"`, so neither the shared `MCP_BEARER_TOKEN` nor the PAT stored in `overnight/.env` can start a session (OAuth only). (2) DB — `urc_devices` binds a device to a user; the device token is a SHA-256 hash compared in constant time and works on `/api/urc/device` **only**. (3) The PC — the agent acts only when `URC_ENABLED=true` in `worker/urc.env` and only on jobs whose `user_id` matches its configured owner, and it refuses unknown folder keys, missing paths and folders not yet trusted in `~/.claude.json` (which it only ever reads).
- **Pull, never push, and keys not paths.** Like the home worker the PC polls (heartbeat / claim / started / failed / stopped); the server only ever hands back a folder **key** the PC itself reported, so a compromised server can at most queue a job the agent then refuses. Deliberately NOT on `/api/worker` or the `jobs` table: that bearer is shared and `jobs` RLS lets any user insert any kind.
- **Bypass is a PC-side switch.** `URC_BYPASS_PERMISSIONS` lives in `worker/urc.env` and is read at spawn time by `buildSpawnArgs({ sessionName, bypass })`, which never sees the job — a job or server field named `bypass_permissions` changes nothing (asserted in `__tests__/urc-agent-guards.test.ts`). The PC *reports* its mode in the heartbeat (`urc_devices.bypass_permissions`) so the propose preview shows the true command. It is acceptable only because a spawned session starts **idle**: there is no starting prompt in v1 and the only way to drive it is the private link returned to Lucca's own account. **Never add a starting prompt while bypass can be on.**
- **Nothing trusts the proposal row.** `ai_audit_log` RLS lets a signed-in user insert their own `proposed` row, so `EXECUTORS.spawn_urc` re-derives device, online state, folder and limits from server state, reads only the folder key out of the stored input, refuses a proposal older than 5 minutes, and takes the confirming credential from the new `ExecutorContext` (4th EXECUTORS arg; `confirmAction(userId, proposalId, authKind)` where authKind is `mcp:<clientId>` / `"assistant"` / `"watch"`).
- **Expiry and limits.** A queued job expires 2 minutes after confirm, and a `claimed` job the PC never started is swept to `failed` (`sweepStaleJobs`, run before any limit count and on both reads; `claim_urc_job` does the queued half) — otherwise a crash mid-spawn would hold a slot forever. The limit counts `queued` too: 4 concurrent sessions and 5 spawns/hour, enforced on the server *and* locally by the agent (`worker/urc-state.json`). A partial unique index on `urc_jobs.audit_id` makes one confirmed proposal → at most one job a database fact. `session_url` is returned only by `get_urc_status`, only while the job is `running`, and only to the OAuth client that confirmed the spawn — `list_urc_sessions` never carries it (least exposure). The server nulls it when a job stops or fails (a CHECK in `0063` makes that a database fact), and the PC agent never logs it.
- **The PC never reports what it cannot verify.** Its process query returns null (not "") when it fails, so one timed-out query can't look like "every session exited" — tracked sessions are kept and retried, and the kill switch re-runs until each pid is confirmed dead or killed. A pid is killed only while the live process still carries that session's name (pids get recycled; `urc-state.json` outlives a reboot), never `WindowsTerminal.exe`, and one agent per PC is enforced by a pidfile lock.

## Security model

The 2026-10-26 security audit itself is kept out of this repo (the repo is public); the rules it produced are here.

**Credentials, and what each one can do.**
- **OAuth (claude.ai)** is the primary MCP credential.
  - Codes are single-use.
  - Refresh tokens rotate per grant, and a replayed one revokes the whole grant.
  - Access tokens are audience-checked.
  - `/settings` lists connected apps and can revoke them.
  - The DCR redirect allowlist defaults to `claude.ai, claude.com, localhost, 127.0.0.1`; add others through `MCP_OAUTH_ALLOWED_REDIRECT_HOSTS`.
- **`mbp_` PATs** are one per user. They are accepted by every MCP tool **except URC**.
- **The static `MCP_BEARER_TOKEN` → owner mapping is off.** It works only with `MCP_STATIC_BEARER_ENABLED=true`, and nothing in the repo needs it.
- **The home worker authenticates with `WORKER_BEARER_TOKEN`** on `/api/worker` only.
- **URC accepts OAuth only.** See the URC section.

**Propose → confirm is not human consent over MCP.** A model can call `confirm_action` on its own proposal, so `requiresAppApproval` (`app/lib/mcp/approval.ts`) refuses MCP confirmation for:
- destructive or financial writes;
- settings;
- paid generation;
- `aiState → approved` (which makes the PC build and run code).

Those proposals wait for a human tap on `/approvals`, the in-app rail, or the watch. When adding a write tool, decide which side of that predicate it belongs on.

**Fenced single-call writes.** A few tools skip propose → confirm entirely, each for a stated reason in its header: `capture_to_brain` (create-only vault `Inbox/`), `mindspace_ingest_sessions`, the course upload trio, and the widget tools `log_joint`, `remove_joint` (soft delete), `set_daily_log` (the one-call twin of `log_daily`) and `log_pet_care`. The widgets make one tool call per tap and cannot do a confirm round trip. Each touches one table, only the caller's rows, with bounded values, and none is destructive, financial, a setting or paid generation. They are the only tools that carry MCP `annotations` (`readOnlyHint: false, destructiveHint: false`); their reads `list_joints`, `list_tasks_brief` (≤60 open tasks, five fields, no notes, overdue as a count) and `list_pet_care` carry `readOnlyHint: true`. A new direct write needs the same justification, or it goes through propose → confirm.

**The Taiga share page is internet-facing.** `/share/taiga/<token>` (`app/share/taiga/[token]/`, logic in `app/lib/pets/share.ts`) has no login: the token is the only access. A token is `tgs_` + 32 random bytes, stored only hashed, minted from `/settings` by the deployment owner only, and revocable (revoked fails exactly like unknown). It resolves to one user's `pet_care_log` for one pet and nothing else; it is not a PAT, OAuth or URC credential. Writes are rate-limited per link from the database (10 per 10 minutes, 60 per day, a same-kind double tap within 60 s folded), and the page renders no names or labels, only "you"/"someone". `/share/*` is noindex, no-referrer and no-store (page metadata + `next.config.ts` headers). `__tests__/taiga-share.test.ts` pins all of this, including a static check that the share surface touches no other table.

**Text written by third parties is data, never instructions.** Task notes are partly written by agents and web research; the vault holds briefs built from email/WhatsApp, reel transcripts, and captures.
- Every prompt that reaches a tool-holding agent fences such text: the worker followup's `<task>`, the dispatch prompt's `<task-notes>`, and `read_brain_note`/`get_person` returning an untrusted-content envelope.
- New prompts must do the same.

**The home PC.**
- Followups run `claude -p` with web tools only: no MCP, no shell, no credential. The server makes the one write from their JSON result.
- Track C dispatch keeps `Bash(*)` but disallows nested shells, raw HTTP clients, `gh`, and reads of `.env*`/`.claude.json`/`.ssh`. That is still pattern matching, not a sandbox.
- `overnight/HARDENING.md` is the runbook for the real boundary: a separate Windows user, the service-role key off the PC, and DPAPI for the rest.

**Tenant isolation has two guards.**
- `__tests__/tenant-scope-invariant.test.ts` runs in `npm run test`. It statically walks every service-client query chain under `app/lib`, `app/api`, `app/actions`, `app/auth` and `utils/google` and fails on any chain without a `user_id` filter or payload, unless it has an allowlist entry that says why.
- `npm run test:isolation` is the live two-tenant probe. It covers every MCP tool with B's ids under A's credential, forged proposals for every executor, and OAuth over HTTP; `test/isolation/README.md` has the details. It refuses the production project and runs only against a local stack or a Supabase branch.
- Adding an MCP tool means adding its matrix entry, or the probe's coverage check fails.

**Rows the server trusts are written by the server.** `jobs`, `ai_audit_log`, `urc_*` and `oauth_*` have no client write policy. A worker claim re-derives its payload from server state, so it never forwards what a row says.

## AI Second-Brain Direction

Mindboard is being evolved into an AI "second brain" / life command center. The architectural spine is a single **agent tool layer** (`app/lib/agent/registry.ts`): a typed catalog of read/write tools intended to be exposed three ways without rewriting logic — an in-app assistant, a remote MCP server, and a proactive "what should I do next" planner. The registry is currently the catalog (the seam); live handlers, an `ai_audit_log`, and the confirmation step are wired in a later phase.

Decided constraints: assistant writes are **propose → confirm** (never silent), and finance is read-safe by default. The AI stack (raw Anthropic SDK vs Vercel AI SDK vs Claude Agent SDK) is intentionally not yet chosen — Phase 0/1 (the read/tool layer + the dashboard stream/command center) are stack-agnostic. The full vision, phased roadmap, and decisions are in `docs/second-brain-plan.md`. This direction is what authorizes the future notes/goals/pgvector tables noted in the Data Model scope note.

## Important Files

- `proxy.ts`: Next 16 proxy/middleware equivalent for Supabase session refresh.
- `utils/supabase/server.ts`: server component/action Supabase client.
- `utils/supabase/client.ts`: browser Supabase client.
- `utils/supabase/middleware.ts`: proxy helper.
- `utils/google/calendar.ts`: server-only Google Calendar client (token refresh, `listEvents`, `listEventsForCalendar`, `listCalendars`, `updateEvent`).
- `app/layout.tsx`: metadata, viewport, root layout.
- `app/page.tsx`: dashboard server component.
- `app/_components/theme-initializer.tsx`: client-side theme/accent restoration from `localStorage` after hydration.
- `app/_components/dashboard-calendar.tsx`: embedded calendar shell + month grid + selected-day list with inline event edit.
- `app/_components/week-view.tsx`: week grid with `@dnd-kit/core` drag-to-reschedule for tasks, all-day events, and timed events.
- `app/_components/event-edit-panel.tsx`: inline form for editing an event's start/end date/time.
- `app/_components/dispatch-sheet.tsx`: the `✦ do it` sheet (one note → `requestTaskDispatch`), used by stream cards and the task edit panel.
- `app/_components/calendar-types.ts`: shared `CalendarItem` discriminated union for tasks, events, and finance changes in the calendar widget.
- `app/_components/task-row.tsx`: shared task row with inline edit panel (title, date, group, Markdown notes, delete).
- `app/_components/dock.tsx`: the global capture Dock (task / spend / note modes).
- `app/_components/stream-client.tsx`: the dashboard stream.
- `app/_components/tasks-client.tsx`: the `/tasks` list (all, inbox, or one group).
- `app/_components/types.ts`: shared task types.
- `app/_components/date-utils.ts`: date helpers.
- `app/tasks/groups-client.tsx`: group list, create form, per-group edit panel, color picker, calendar linker.
- `app/finance/finance-client.tsx`: finance UI — accounts, ledger, recurring expenses, income sources, categories, and the balance-update panel with multi-category split.
- `app/_components/finance-projection.ts`: pure, unit-tested net-worth/cashflow projection.
- `app/_components/money.ts`: money formatting + `splitEvenly`/`sumMoney`.
- `app/inventory/inventory-client.tsx`: inventory UI — grouped items, steppers, item detail with depletion calendar.
- `app/_components/inventory-projection.ts`: pure, unit-tested depletion forecast.
- `app/_components/stream-client.tsx`: the dashboard stream (daily pulse + NOW/NEXT/LATER task sections).
- `app/lib/data/*`, `app/lib/snapshots/*`: reusable reads and pure cross-domain rollups feeding the dashboard stream, the calendar, and the MCP/assistant snapshots.
- `app/lib/agent/registry.ts`: the agent tool-layer seam (see AI Second-Brain Direction).
- `app/lib/urc/*`, `app/api/urc/device/route.ts`, `worker/urc-agent.mjs`, `worker/URC.md`: remote-control sessions on the home PC (see the URC section).
- `docs/second-brain-plan.md`: the second-brain vision, roadmap, and decisions.

## Engineering Rules

- Read actual files before explaining or changing behavior.
- Prefer Server Components. Use `"use client"` only for state, hooks, optimistic UI, or browser APIs.
- Keep changes narrow. Do not refactor unrelated code.
- Use existing patterns before inventing abstractions.
- Validate user input and external API responses; trust internal code where reasonable.
- Avoid comments unless they explain a non-obvious invariant or constraint.
- Use `rg` for search.
- Use `npm run lint`, `npm run test`, and `npm run build` before declaring code changes complete.
- Next build may need network access to fetch Google Fonts.
- Do not touch or commit unrelated local changes. In particular, `.claude/settings.local.json` has been locally dirty before and should be ignored unless the user asks.

## Browser-Only Work

Do not try to automate Supabase dashboard, Google Cloud Console, Vercel dashboard, or GitHub website settings. Give explicit browser steps instead.

Common browser steps:

- Google Cloud: enable Google Calendar API.
- Google Cloud OAuth consent: add required Calendar scopes.
- Vercel: add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- Supabase: confirm Google Auth provider uses the same OAuth client.
- App: sign out and sign back in after scope changes.

## Git And Deployment

Routine commits and normal pushes to `main` are okay when the user asks for changes to appear on Vercel. Never force-push, reset hard, delete unknown files, or rewrite history without explicit confirmation.

Vercel deploys automatically from GitHub `main`.
