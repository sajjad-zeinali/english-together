# English Together

A small responsive PWA for two people learning English together. It tracks focused learning in four skills — reading, listening, speaking and writing — and gives both members a shared view of weekly progress.

Scope: Dashboard, My Plan, Activity Log and Shared Progress. No chat, no AI, no vocabulary journal, no gamification, no supplementary podcast/series tracking.

## How it works

- Each person has their own email/password account.
- One person creates a workspace and shares a single-use invitation code; the other person joins with it.
- **My Plan** holds planned sessions with any duration and an optional date. Marking a plan complete does **not** add learning time; logging it creates one activity and cannot be repeated.
- **Activity Log** holds completed activities. It is the only source of weekly progress.
- **Shared Progress** shows both members' weekly totals, targets, skill breakdowns and the last eight weeks. Notes and source URLs are never displayed there. If the workspace has only one member, an **Invite your partner** card there generates and copies a single-use code and shows its expiry. The other person signs in and chooses **Join with a code** (or opens `#/join`).

A week runs Saturday–Friday in the local calendar. Dates are selected and displayed in the Jalali (Solar Hijri) calendar using English weekday abbreviations and month names; the database continues to store Gregorian ISO dates. The default weekly target is 270 minutes and each person can change their own target on the Dashboard.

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
5. In **Authentication → Providers → Email**, keep email confirmation **enabled**.
6. In **Authentication → URL Configuration**, set:
   - Site URL: `http://localhost:5173/` for local development (change to the GitHub Pages URL in production).
   - Redirect URLs: `http://localhost:5173/` and `https://<owner>.github.io/english-together/`.
7. Both people sign up and confirm their email addresses. The first creates a workspace; the second enters the invitation code.
8. Never put the Supabase service-role key in this repository, the frontend, or CI. Only the anon/publishable key is used, and RLS is the security boundary.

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
    progress/   SkillBreakdown, MemberSummaryCard, WeeklyBars, RecentActivities
    ui/         Button, Card, Field, Modal, ProgressBar, EmptyState, Icons
  context/      SessionContext, ToastContext
  lib/          supabase, dates, progress, constants, errors, clipboard, theme
  pages/        AuthPage, OnboardingPage, DashboardPage, PlanPage,
                ActivityLogPage, SharedProgressPage
  types/        database.ts
  lib/*.test.ts
supabase/migrations/0001_initial_schema.sql
supabase/migrations/0002_profile_backfill_and_repair.sql
supabase/migrations/0003_planned_session_logging.sql
```

## Testing status

Unit tests cover Gregorian↔Jalali conversion (including Nowruz and leap years), Saturday–Friday boundaries and week labels, Today/Tomorrow date keys, weekly totals, per-skill grouping, percentage handling, the eight-week series, and building the single linked activity insert. Live authentication, invitation redemption, two-member limits, RLS authorization, the database duplicate guard, and ownership triggers require a configured Supabase project and two real accounts; they are not simulated locally.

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
