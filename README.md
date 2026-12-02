# English Together

A small responsive PWA for two people learning English together. It tracks focused learning in four skills — reading, listening, speaking and writing — and gives both members a shared view of weekly progress.

Scope: Dashboard, My Plan, Activity Log and Shared Progress. No chat, no AI, no vocabulary journal, no gamification, no supplementary podcast/series tracking.

## How it works

- Each person has their own email/password account.
- One person creates a workspace and shares a single-use invitation code; the other person joins with it.
- **My Plan** holds planned sessions with any duration and an optional date. Completing a plan does **not** add learning time.
- **Activity Log** holds completed activities. It is the only source of weekly progress.
- **Shared Progress** shows both members' weekly totals, targets, skill breakdowns and the last eight weeks. Notes and source URLs are never displayed there. If the workspace has only one member, an **Invite your partner** card there generates and copies a single-use code and shows its expiry. The other person signs in and chooses **Join with a code** (or opens `#/join`).

A week runs Monday–Sunday in the local calendar. The default weekly target is 270 minutes and each person can change their own target on the Dashboard.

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
3. Then run [`supabase/migrations/0002_profile_backfill_and_repair.sql`](supabase/migrations/0002_profile_backfill_and_repair.sql). It backfills profiles for accounts that existed before the trigger and adds the idempotent `ensure_profile` RPC. It never overwrites an existing display name or weekly target. On an already-configured project, running only this file is enough.
4. In **Authentication → Providers → Email**, keep email confirmation **enabled**.
5. In **Authentication → URL Configuration**, set:
   - Site URL: `http://localhost:5173/` for local development (change to the GitHub Pages URL in production).
   - Redirect URLs: `http://localhost:5173/` and `https://<owner>.github.io/english-together/`.
6. Both people sign up and confirm their email addresses. The first creates a workspace; the second enters the invitation code.
7. Never put the Supabase service-role key in this repository, the frontend, or CI. Only the anon/publishable key is used, and RLS is the security boundary.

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
```

## Testing status

Unit tests cover local Monday–Sunday boundaries, year rollover, weekly totals, per-skill grouping, percentage handling and the eight-week series. Live authentication, invitation redemption, two-member limits and RLS authorization require a configured Supabase project and two real accounts; they are not simulated locally.
