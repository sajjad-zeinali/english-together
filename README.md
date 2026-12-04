# English Together

A small responsive PWA for two people learning English together. It tracks focused learning in four skills — reading, listening, speaking and writing — and gives both members a shared view of weekly progress.

Scope: Dashboard, My Plan, Activity Log, Shared Progress and Study Room. No chat, no AI integration (the Weekly Planner only generates a prompt locally), no vocabulary journal, no gamification, no supplementary podcast/series tracking.

## How it works

- Each person has their own email/password account.
- One person creates a workspace and shares a single-use invitation code; the other person joins with it.
- **My Plan** holds planned sessions with any duration and an optional date. Marking a plan complete does **not** add learning time; logging it creates one activity and cannot be repeated.
- **Weekly Planner** lives inside My Plan. It summarises only your own completed activities, generates a prompt you copy into any external AI tool, and imports a version-1 JSON plan as new planned sessions only. It uses the same saved weekly target as the Dashboard, never creates Activity Log records, and never deletes or replaces existing plans.
- **Activity Log** holds completed activities. It is the only source of weekly progress.
- **Shared Progress** shows both members' weekly totals, targets, skill breakdowns and the last eight weeks. Notes and source URLs are never displayed there. If the workspace has only one member, an **Invite your partner** card there generates and copies a single-use code and shows its expiry. The other person signs in and chooses **Join with a code** (or opens `#/join`).
- **Study Room** is a shared space with an independent timer for each member. Start Study creates a persistent session; only Stop ends it. Closing the browser, refreshing, locking the device, switching devices or losing the network never stops the timer. After stopping, enter a title and skill and save exactly one Activity. Both members see each other's status (`Studying`, `Online`, `Offline — Session Running`, `Offline`) and the 10 most recent sessions. **Cancel session / Discard session** removes an unresolved session without saving an Activity and hides it from both members' history; a confirmation dialog prevents accidental discards. Deleting a saved Study Room Activity from Activity Log also removes its Study Room history entry. Online Presence and study state are deliberately separate.

A week runs Saturday–Friday in the local calendar. Dates are selected and displayed in the Jalali (Solar Hijri) calendar using English weekday abbreviations and month names; the database continues to store Gregorian ISO dates. The default weekly target is 270 minutes and each person can change their own target on the Dashboard.

### Notes and Source URL visibility

Notes and Source URL are hidden from your partner throughout the current application interface (including Shared Progress). This is a **UI-level visibility restriction, not database-level confidentiality**: under the current RLS policies, any authenticated workspace member can query `activities.notes` and `activities.source_url` for both members directly through the Supabase API. Do not store sensitive or confidential information in these fields; they are not private or owner-only.

## Local setup

Requirements: Node.js 20.19+ (Node 24 recommended) and npm.

```powershell
npm install
copy .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local
npm run dev
```

Open <http://localhost:5173/>. Without Supabase values the app still renders, but sign-in and data features will not work.

Scripts:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local development server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the built app locally |
| `npm run typecheck` | TypeScript check only |
| `npm test` | Unit tests for date and progress calculations |
| `python scripts/generate_icons.py` | Regenerate PWA icons (Pillow required, dev only) |

## Supabase setup (required for live use)

1. Create a Supabase project (Free tier is fine to start).
2. In the SQL Editor, run [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql). It creates all tables, indexes, triggers, RPC functions and RLS policies. Run it once on a fresh project.
3. Then run [`supabase/migrations/0002_profile_backfill_and_repair.sql`](supabase/migrations/0002_profile_backfill_and_repair.sql). It backfills profiles for accounts that existed before the trigger and adds the idempotent `ensure_profile` RPC. It never overwrites an existing display name or weekly target. On an already-configured project, running only files 0002 and 0003 is enough.
4. Then run [`supabase/migrations/0003_planned_session_logging.sql`](supabase/migrations/0003_planned_session_logging.sql). It adds the nullable link from activities to planned sessions, guarantees one activity per planned session, and marks a logged plan complete automatically. It is additive and safe to re-run. **Apply it before deploying the frontend that sends `planned_session_id`.** Do not deploy the new frontend first.
5. Then run [`supabase/migrations/0004_study_room.sql`](supabase/migrations/0004_study_room.sql). It adds the Study Room table, the activity link, RLS policies, secure RPCs, and adds `study_sessions` to the `supabase_realtime` publication. It is additive and safe to re-run. **Apply it before deploying the frontend that calls `study_session_*` RPCs.**
6. Then run [`supabase/migrations/0005_study_session_cancel.sql`](supabase/migrations/0005_study_session_cancel.sql). It adds the `study_session_cancel(uuid)` RPC for discarding an active or stopped-but-unsaved session, an Activity-delete trigger that removes the linked Study Room history entry, and `REPLICA IDENTITY FULL` so Realtime DELETE events reach the partner. It is additive and safe to re-run. **Apply it before deploying the frontend that calls `study_session_cancel`.**
7. Then run [`supabase/migrations/0006_protect_plan_logged_at_insert.sql`](supabase/migrations/0006_protect_plan_logged_at_insert.sql). It rejects a direct INSERT of a planned session with a non-null `logged_at`, closing the bypass of the database-controlled plan-logging flow. It is additive and safe to re-run. **Apply it before relying on the `logged_at` invariant.**
8. In **Authentication → Providers → Email**, keep email confirmation **enabled**.
9. In **Authentication → URL Configuration**, set:
   - Site URL: `http://localhost:5173/` for local development (change to the GitHub Pages URL in production).
   - Redirect URLs: `http://localhost:5173/` and `https://<owner>.github.io/english-together/`.
10. Both people sign up and confirm their email addresses. The first creates a workspace; the second enters the invitation code.
11. Never put the Supabase service-role key in this repository, the frontend, or CI. Only the anon/publishable key is used, and RLS is the security boundary.

### Realtime requirement (Study Room)

Migration 0004 adds `public.study_sessions` to the `supabase_realtime` publication, but it cannot enable Realtime at the project level. Before using Study Room, confirm in the Supabase dashboard that **Realtime** is enabled for this project (hosted projects enable it by default; self-hosted projects require their own Realtime configuration). Presence uses one channel per workspace, keyed by the authenticated user id. Presence is best effort: a dropped connection may briefly show `Offline`, but an active study session is always read from PostgreSQL and is never stopped by Presence. The app still recovers state on refresh and reconnect if Realtime is temporarily unavailable.

The client uses the PKCE auth flow so tokens do not appear in the URL fragment used by HashRouter. Password reset redirects to the app root; the app detects the recovery session and opens the "new password" screen.

The `on_auth_user_created` trigger runs on `auth.users` INSERT, so every signup receives a profile immediately — email confirmation is not required for profile creation. Accounts created before that trigger existed have no profile; the backfill migration fixes them, and `ensure_profile()` repairs any remaining case at sign-in without overwriting existing data.

**Free-tier limitation:** Supabase pauses free projects after a period of inactivity (commonly about seven days). A paused project makes the app appear offline until it is resumed in the Supabase dashboard. This is documented rather than guaranteed away — do not rely on a scheduled ping as a certified fix. Upgrade to a paid plan if uninterrupted availability matters.

## GitHub Pages deployment

1. Create a GitHub repository named `english-together` and push `main` to it.
2. In repository **Settings → Pages**, set Source to **GitHub Actions**.
3. Add repository secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Update the Supabase Site URL and redirect URLs to `https://<owner>.github.io/english-together/`.
5. Push to `main`; `.github/workflows/deploy.yml` builds and deploys `dist/`.

Vite uses `base: './'` and the app uses `HashRouter`, so no server-side SPA fallback or `404.html` workaround is needed. Replace `<owner>` with the actual GitHub account name; no owner is assumed here.

## PWA notes

The app has a web app manifest, icons and a service worker (`vite-plugin-pwa`) that caches the built app shell. It can be installed to a phone home screen and will load its cached shell when the network is unavailable, with data errors shown in the interface. This is **not** full offline support: recording or reading activities requires a reachable Supabase project.

## Project structure

```text
.github/workflows/deploy.yml
public/favicon.svg, public/icons/       # PWA icons
scripts/generate_icons.py
src/
  main.tsx, App.tsx, index.css
  components/
    activity/   ActivityForm, ActivityRow
    layout/     AppShell, Header, Nav
    plan/       PlanForm, PlanRow
    planner/    WeeklyPlannerPanel, PromptSection, ImportSection, ImportedSessionRow, WeeklyTargetEditor
    progress/   SkillBreakdown, MemberSummaryCard, WeeklyBars, RecentActivities
    study/      MemberPresence, StudyTimer, SessionSaveForm, RecentStudySessions
    ui/         Button, Card, Field, Modal, ProgressBar, EmptyState, Icons
  context/      SessionContext, ToastContext, StudyRoomContext
  lib/          supabase, dates, progress, constants, errors, clipboard, theme, studyRoom,
                weeklyPlanActivity, weeklyPlanPrompt, weeklyPlanJson
  pages/        AuthPage, OnboardingPage, DashboardPage, PlanPage,
                ActivityLogPage, SharedProgressPage, StudyRoomPage
  types/        database.ts
  lib/*.test.ts
supabase/migrations/0001_initial_schema.sql
supabase/migrations/0002_profile_backfill_and_repair.sql
supabase/migrations/0003_planned_session_logging.sql
supabase/migrations/0004_study_room.sql
supabase/migrations/0005_study_session_cancel.sql
supabase/migrations/0006_protect_plan_logged_at_insert.sql
```

## Testing status

Unit tests cover Gregorian↔Jalali conversion (including Nowruz and leap years), Saturday–Friday boundaries and week labels, Today/Tomorrow date keys, weekly totals, per-skill grouping, percentage handling, the eight-week series, both single-activity insert builders, the Weekly Planner's completed-week windows, activity aggregation, prompt generation, version-1 JSON validation and additive duplicate detection, and the pure Study Room logic (four derived statuses, timestamp-based elapsed time, suspension/clock skew, ceiling-to-minutes rule, ownership check, recovery selection, activity shape, the one-unresolved-session Start decision and the final-duration check). Live authentication, invitation redemption, two-member limits, RLS authorization, the database duplicate guards, presence delivery and ownership triggers require a configured Supabase project and two real accounts; they are not simulated locally.

### SQL-level verification of planned-session logging

The triggers depend on `auth.uid()`, so set a real user id as the JWT claim and wrap the checks in a transaction you roll back. Replace the placeholders with test-user UUIDs; never run this against production data.

```sql
begin;
set local request.jwt.claim.sub = '<AUTH_USER_UUID>';

-- 1) First linked activity succeeds; the plan becomes logged and completed.
--    (Create a plan first and capture its id as <PLAN_ID>.)
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values ('<AUTH_USER_UUID>', 'reading', 'Verify logging', 30, '<PLAN_ID>');
select logged_at is not null, completed from public.planned_sessions where id = '<PLAN_ID>'; -- true, true

-- 2) A second linked insert is rejected: "already been logged".
-- insert into public.activities (...) values (..., '<PLAN_ID>');

-- 3) Delete the activity: logged_at remains, so re-logging is still rejected.
delete from public.activities where planned_session_id = '<PLAN_ID>';
-- repeat the insert from (2): still rejected

-- 4) Unlinking while the plan exists is rejected; so is changing user_id.
-- update public.activities set planned_session_id = null where planned_session_id = '<PLAN_ID>';

-- 5) Reopening or clearing logged_at is rejected, and an ordinary user cannot
--    set logged_at directly at all (no UPDATE privilege on that column):
-- update public.planned_sessions set completed = false where id = '<PLAN_ID>';
-- update public.planned_sessions set logged_at = null where id = '<PLAN_ID>';
-- update public.planned_sessions set logged_at = now() where id = '<UNLOGGED_PLAN_ID>';

-- 6) Concurrency: run two linked inserts in two separate sessions for one
--    fresh plan; exactly one commits, the other fails (row lock + unique index).

-- 7) Independent activities (NULL link) are unrestricted, even when identical.
insert into public.activities (user_id, skill, title, duration_minutes)
values ('<AUTH_USER_UUID>', 'reading', 'Same title', 30);
insert into public.activities (user_id, skill, title, duration_minutes)
values ('<AUTH_USER_UUID>', 'reading', 'Same title', 30); -- succeeds

-- 8) Deleting a plan sets its activity link to NULL but keeps the activity.
delete from public.planned_sessions where id = '<PLAN2_ID>';
select planned_session_id is null from public.activities where id = '<ACTIVITY_ID>'; -- true

-- 9) A manually completed but never-logged plan keeps normal behaviour:
--    it can be unchecked and logged exactly once.

rollback;
```

### SQL-level verification of Study Room

Same rules as above: use two real test-user UUIDs, set the JWT claim, wrap everything in a transaction you roll back, and never run this against production data.

```sql
begin;
set local request.jwt.claim.sub = '<AUTH_USER_A_UUID>';

-- 1) Start returns a row with a server-generated timestamp. Calling it again
--    (or concurrently from two sessions) returns the SAME id, never two rows.
select id, started_at, ended_at from public.study_session_start();
select id, started_at from public.study_session_start();

-- 2) A second UNRESOLVED row (active or completed-but-unsaved) cannot be
--    inserted directly for the same user: the partial index where saved_at is
--    NULL is the database-level guard, stronger than the active-only index.
-- insert into public.study_sessions (workspace_id, user_id, started_at)
-- values ('<WORKSPACE_ID>', '<AUTH_USER_A_UUID>', now()); -- unique violation

-- 3) User B can start their own session at the same time.
set local request.jwt.claim.sub = '<AUTH_USER_B_UUID>';
select id from public.study_session_start();

-- 4) B cannot stop or save A's session.
-- select * from public.study_session_stop('<A_SESSION_ID>'); -- not found
-- select public.study_session_save('<A_SESSION_ID>', 'x', 'reading', current_date); -- not found

-- 5) Stop computes the final duration from database timestamps. Repeating it
--    returns the same row with unchanged timestamps.
set local request.jwt.claim.sub = '<AUTH_USER_A_UUID>';
select * from public.study_session_stop('<A_SESSION_ID>');
select ended_at, duration_seconds, duration_minutes from public.study_sessions
  where id = '<A_SESSION_ID>';
select * from public.study_session_stop('<A_SESSION_ID>');

-- 6) A stopped but unsaved session is still recoverable after any refresh.
select id, saved_at from public.study_session_recover(); -- the stopped row

-- 6b) Start is rejected while that session is unresolved, including from
--     another device or a concurrent request. The error names the fix.
-- select public.study_session_start(); -- 'Save your previous study session before starting a new one.'

-- 6c) A completed session with NULL duration_minutes violates the CHECK.
--     Use a third test user with a profile so no unique index interferes.
-- insert into public.study_sessions
--   (workspace_id, user_id, started_at, ended_at, duration_seconds, duration_minutes)
-- values ('<WORKSPACE_ID>', '<AUTH_USER_C_UUID>', now(), now(), 60, null);
--   -- check constraint violation (NULL is not accepted as a duration)

-- 7) Save creates exactly one ordinary activity and sets the durable flag.
select public.study_session_save('<A_SESSION_ID>', 'Read an article', 'reading', current_date);
select id, user_id, study_session_id, duration_minutes from public.activities
  where study_session_id = '<A_SESSION_ID>';
select saved_at is not null from public.study_sessions where id = '<A_SESSION_ID>'; -- true

-- 7b) Once the previous session is saved, a new Start succeeds again.
select id from public.study_session_start();

-- 8) Repeating Save (double click, retry, second device) returns the existing
--    activity id and creates nothing. Two concurrent saves do the same.
select public.study_session_save('<A_SESSION_ID>', 'Different title', 'writing', current_date);
select count(*) from public.activities where study_session_id = '<A_SESSION_ID>'; -- 1

-- 9) Deleting the activity keeps saved_at, so the session cannot be saved again.
delete from public.activities where study_session_id = '<A_SESSION_ID>';
select public.study_session_save('<A_SESSION_ID>', 'Again', 'reading', current_date); -- null
select count(*) from public.activities where study_session_id = '<A_SESSION_ID>'; -- 0
select saved_at is not null from public.study_sessions where id = '<A_SESSION_ID>'; -- true

-- 10) A direct client insert cannot forge the study-session link.
-- insert into public.activities
--   (user_id, skill, title, duration_minutes, study_session_id)
-- values ('<AUTH_USER_A_UUID>', 'reading', 'Forged', 10, '<OTHER_SESSION_ID>');
--   -- rejected by column privileges / trigger

-- 11) The table is published for Realtime Postgres Changes.
select tablename from pg_publication_tables
 where pubname = 'supabase_realtime' and schemaname = 'public';

rollback;
```

Manual browser checks (two accounts): refresh and switch devices during a session; close the tab while studying — the partner must see `Offline — Session Running`; reconnect — status returns to `Studying`; lose the network mid-session; double-click Stop and Save; navigate between pages and confirm only one presence channel exists.

### SQL-level verification of Cancel & Discard (migration 0005)

Use the same rollback-only pattern with two real test users. Never run these destructive checks against production data.

```sql
begin;
set local request.jwt.claim.sub = '<AUTH_USER_A_UUID>';

-- 1) Cancel an active session: the row is gone, no Activity exists, and a new
--    Start succeeds.
select public.study_session_start();
-- select public.study_session_cancel('<ACTIVE_SESSION_ID>');
select count(*) from public.study_sessions where id = '<ACTIVE_SESSION_ID>'; -- 0
select count(*) from public.activities where study_session_id = '<ACTIVE_SESSION_ID>'; -- 0
select id from public.study_session_start();

-- 2) Cancel a stopped-but-unsaved session after a fresh Start/Stop pair.
-- select public.study_session_cancel('<UNSAVED_SESSION_ID>');
select count(*) from public.study_sessions where id = '<UNSAVED_SESSION_ID>'; -- 0

-- 3) A saved session cannot be discarded, and its Activity survives.
-- select public.study_session_cancel('<SAVED_SESSION_ID>');
--   -- 'This study session has already been saved and cannot be discarded.'
select count(*) from public.activities where study_session_id = '<SAVED_SESSION_ID>'; -- 1

-- 4) User B cannot cancel A's session.
set local request.jwt.claim.sub = '<AUTH_USER_B_UUID>';
-- select public.study_session_cancel('<A_SESSION_ID>'); -- Study session not found

-- 5) Deleting a linked Activity removes its Study Room history entry in the
--    same transaction. The cleanup trigger has no auth.uid() early return, so
--    the session cannot be orphaned by a server-side cascade either.
set local request.jwt.claim.sub = '<AUTH_USER_A_UUID>';
delete from public.activities where study_session_id = '<SAVED_SESSION_ID>';
select count(*) from public.study_sessions where id = '<SAVED_SESSION_ID>'; -- 0

-- 6) Ordinary/manual Activity deletion is unaffected: study_session_id is NULL
--    so the cleanup trigger returns before touching any session.
delete from public.activities where id = '<MANUAL_ACTIVITY_ID>';
select count(*) from public.activities where id = '<MANUAL_ACTIVITY_ID>'; -- 0
select count(*) from public.study_sessions; -- unchanged

-- 6b) Planned-session Activity deletion is likewise unaffected (its link is
--     planned_session_id, not study_session_id).
delete from public.activities where id = '<PLANNED_ACTIVITY_ID>';
select count(*) from public.activities where id = '<PLANNED_ACTIVITY_ID>'; -- 0
select logged_at is not null from public.planned_sessions
 where id = '<PLAN_ID>'; -- still true; re-logging still rejected

-- 7) Concurrency: run Cancel vs Stop, Cancel vs Save and double Cancel from
--    two sessions. Exactly one outcome commits; never a cancelled session
--    with an Activity, and never two Activities for one session.

-- 8) Realtime DELETE payloads include workspace_id.
select relname, relreplident from pg_class
 where relname = 'study_sessions' and relnamespace = 'public'::regnamespace; -- 'f'

rollback;
```

Manual browser checks: confirm dismissal leaves the session unchanged; Cancel from one device removes it from both histories; no Activity appears in Activity Log after discarding.

### SQL-level verification of `logged_at` INSERT protection (migration 0006)

Use the same rollback-only pattern with a real test-user UUID. These checks require a configured Supabase project with migration 0006 applied; they cannot be automated locally and have **not** been executed as part of codebase changes. Never run them against production data.

```sql
begin;
set local request.jwt.claim.sub = '<AUTH_USER_UUID>';

-- 1) A normal plan INSERT with logged_at NULL still succeeds.
insert into public.planned_sessions
  (user_id, skill, title, duration_minutes, planned_date, completed)
values ('<AUTH_USER_UUID>', 'reading', 'Verify normal insert', 30, current_date, false)
returning id, logged_at; -- logged_at is NULL
-- Capture the id as <PLAN_ID>.

-- 2) A direct INSERT with non-null logged_at is rejected:
-- insert into public.planned_sessions
--   (user_id, skill, title, duration_minutes, completed, logged_at)
-- values ('<AUTH_USER_UUID>', 'reading', 'Forged', 30, false, now());
--   -- 'The logged state of a planned session cannot be set on insert.'

-- 3) The legitimate logging flow still succeeds: a linked Activity claims the
--    plan and sets logged_at/completed through the trusted UPDATE path.
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values ('<AUTH_USER_UUID>', 'reading', 'Verify logging', 30, '<PLAN_ID>');
select logged_at is not null, completed from public.planned_sessions where id = '<PLAN_ID>'; -- true, true

-- 4) Existing logged plans remain protected from direct modification.
-- update public.planned_sessions set completed = false where id = '<PLAN_ID>';
--   -- rejected by the UPDATE protection from migration 0003
-- update public.planned_sessions set logged_at = null where id = '<PLAN_ID>';
--   -- rejected (no UPDATE privilege / UPDATE protection)

rollback;
```
