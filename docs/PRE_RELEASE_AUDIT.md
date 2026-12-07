# Pre-release code health audit — Study Room ↔ My Plan integration

**Audit date:** 2026-12-05
**Scope:** migrations `0001`–`0008`, all Study Room / My Plan frontend code, tests, build configuration, and the complete Git diff.
**Restrictions observed:** read-only audit; no file modifications except this report; no Supabase/database connection; no migrations applied; no secrets accessed; no commit, push, or deployment.

## Method and evidence legend

- **[STATIC]** — Verified by reading source SQL/TypeScript in the repository.
- **[TEST]** — Verified by the automated Vitest suite run during this audit.
- **[LIVE-ONLY]** — Cannot be verified without a live PostgreSQL/Supabase instance and two independent database connections.
- **[ASSUMPTION]** — Relies on external configuration not present in the repository.

### Validation performed

| Command | Result |
|---|---|
| `npm test` | 24 files, 176 tests passed |
| `npm run typecheck` | Clean (`tsc --noEmit`) |
| `npm run build` | Successful; pre-existing Vite chunk-size warning only |
| `git status --short` / `git diff --stat` | 16 modified tracked files, 6 new files; 847 insertions, 141 deletions |

Passing unit tests are **not** treated as proof of database concurrency correctness.

---

## 1. Verified architecture (static/test)

### 1.1 Schema and migration chain

| Migration | Effect verified |
|---|---|
| `0001_initial_schema.sql` | Core tables; RLS on all business tables; `SECURITY DEFINER` workspace helpers with fixed `search_path`; column-level grants; workspace two-member trigger. |
| `0002_profile_backfill_and_repair.sql` | Idempotent profile backfill and `ensure_profile()` using `auth.uid()`. |
| `0003_planned_session_logging.sql` | `planned_sessions.logged_at`, `activities.planned_session_id` FK (`ON DELETE SET NULL`), original unique index `activities_one_per_planned_session`, `validate_activity_plan_link()` claim trigger, `protect_logged_plan()` update trigger, column-level UPDATE grants excluding `logged_at`. |
| `0004_study_room.sql` | `study_sessions` table and CHECK constraints, two partial unique indexes (`one_active_per_user`, `one_unresolved_per_user`), `activities_one_per_study_session`, `validate_activity_study_link()` trigger, RPCs start/stop/recover/save/server_now, SELECT-only RLS for study sessions, realtime publication. |
| `0005_study_session_cancel.sql` | `study_session_cancel(uuid)`, activity-delete cleanup trigger, `REPLICA IDENTITY FULL`. |
| `0006_protect_plan_logged_at_insert.sql` | INSERT-time protection for `logged_at`. |
| `0007_study_session_pause.sql` | Adds `paused_at`, `running_since`, `accumulated_ms` (NOT NULL DEFAULT 0); guarded backfill; two CHECK constraints; pause/resume RPCs; revised stop RPC; grants. |
| `0008_study_from_plan.sql` | Adds `study_sessions.planned_session_id` FK (`ON DELETE SET NULL`); drops the unique planned-session activity index and adds a non-unique progress index; replaces `validate_activity_plan_link()` with a no-claim branch; new `study_session_start(uuid)` and 6-argument `study_session_save(...)`; drops old signatures and recreates them as compatibility wrappers in the same transaction; grants. |
| `0009_study_room_rpc_acl.sql` | **Post-audit addition (2026-12-07); not part of the original 2026-12-05 audit.** Applies after 0008: revokes direct `EXECUTE` from `PUBLIC`, `anon` and `service_role` and grants `EXECUTE` to `authenticated` on the ten Study Room RPC signatures (including both legacy wrappers). Function definitions, ownership, `SECURITY DEFINER` and `search_path` are unchanged. Reviewed and ready for approval; **NOT applied remotely**. |

**Ordering [STATIC]:** README lists 0007 before 0008, and both before frontend deployment. Each of 0003–0008 uses guarded/idempotent operations (`IF NOT EXISTS`, `CREATE OR REPLACE`, guarded `DROP TRIGGER`/`DROP FUNCTION`); 0001 is explicitly apply-once. Migration 0008 now includes the legacy RPC wrappers in the same transaction as the signature change; no separate *wrapper* migration is part of the design. The post-audit `0009_study_room_rpc_acl.sql` is an ACL-only migration (not a wrapper migration) and belongs after 0008.

**Post-audit ACL review (2026-12-07):** all ten signatures in 0009 match functions actually present on the disposable project. Current privileges there are `anon = false`, `authenticated = true`, `service_role = false`, no `PUBLIC` grant for every signature, which already matches 0009's intended end-state despite the empty migration ledger. 0009 is idempotent, does not break Free Study, Study from Plan, pause/resume/stop/recover/save/cancel, manual logging or the `study_server_now` preflight, and is **ready for explicit approval**. It has **not** been applied remotely. Verify privileges independently of signatures:

```sql
select p.oid::regprocedure::text as signature,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec,
       has_function_privilege('public', p.oid, 'EXECUTE') as public_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'study_session_start', 'study_session_save', 'study_session_stop',
    'study_session_recover', 'study_session_pause', 'study_session_resume',
    'study_session_cancel', 'study_server_now')
order by 1;
```

Expected: ten rows; `anon_exec = false`, `authenticated_exec = true`, `service_exec = false`, `public_exec = false` on every row. Applying 0009 to any project and migrating/deploying Production remain separate, explicitly authorized operations.

**0007 re-run fix [STATIC]:** the backfill now requires `ended_at IS NULL AND running_since IS NULL AND paused_at IS NULL`, so a paused session is never converted to a running one and `study_sessions_pause_check` cannot be violated on re-run.

### 1.2 Frontend/backend signature parity [STATIC]

| RPC | SQL signature | TypeScript / call site |
|---|---|---|
| `study_session_start` | `(uuid)` no default | `{ p_planned_session_id: string \| null }`; call passes `null` for Free Study |
| `study_session_start` (legacy wrapper) | `()` | Zero-argument cached clients; delegates with `NULL::uuid` |
| `study_session_pause` | `(uuid)` | `{ p_session_id }` |
| `study_session_resume` | `(uuid)` | `{ p_session_id }` |
| `study_session_stop` | `(uuid)` | `{ p_session_id }` |
| `study_session_recover` | `()` | no args |
| `study_session_save` | `(uuid, text, text, date, integer, boolean)` no defaults | all six args passed explicitly, including `p_mark_completed` |
| `study_session_save` (legacy wrapper) | `(uuid, text, text, date)` | Four-argument cached clients; uses stored duration and `p_mark_completed = false` |
| `study_session_cancel` | `(uuid)` | unchanged |
| `study_server_now` | `()` | unchanged |

Manual logging remains a direct `INSERT` into `activities` with `planned_session_id` (granted in 0004), and the claim trigger still fires.

### 1.3 Product behaviors verified by unit tests [TEST]

- Free Study start path and start-decision rules.
- Eligibility ignores `completed` and dates, excludes logged/other-user plans.
- Pause-aware focused elapsed time across multiple cycles; paused time frozen.
- Phase derivation including `paused`, recovery mapping, cancellation targeting.
- Save validation including positive integer duration; confirmed minutes → seconds.
- Cumulative plan progress across multiple activities, other-user/other-plan exclusion, >100% percentage and beyond-target minutes.
- Error mapping including the new start-mismatch message.
- RPC response normalization with all new columns.

---

## 2. Findings

### HIGH — H1: Concurrency after dropping `activities_one_per_planned_session` is not proven

- **Location:** `0008_study_from_plan.sql` lines 44–49, 78–99, 313–352; README "Concurrency verification" section.
- **Failure scenario:** if the plan-row `SELECT … FOR UPDATE` does not serialize the three writer paths as assumed, two manual logs—or a manual log concurrent with Save Yes—could both observe `logged_at IS NULL` and create two claimed Activities, or leave `completed`/`logged_at` inconsistent.
- **Evidence:** **[STATIC]** the trigger locks the plan row before reading `logged_at`, and the save RPC locks the session and plan rows before inserting; PostgreSQL row locks are held to transaction end. **[TEST]** no database concurrency test exists. **[LIVE-ONLY]** actual isolation behavior and blocking/serialization must be demonstrated.
- **Recommended action:** run the two-independent-connection tests (Manual/Manual, Save Yes/Manual, Save No/Manual) on a disposable database before release. If any test fails, do not rely on the unique index (it forbids required multiple activities); add a server-side claim marker that permits many linked activities but only one claim.

### HIGH — H2: GUC non-exposure is an external assumption

- **Location:** `0008` line 97 (`et.internal_study_no_claim`), inherited from `0004` line 113 (`et.internal_study_save`) and `0003` line 94 (`et.internal_log_claim`).
- **Failure scenario:** if `pg_catalog.set_config` is callable through PostgREST by `authenticated`, a client could set a GUC to `'on'` and bypass the plan-claim or Study Room-save guard, allowing forged/unlogged plan links.
- **Evidence:** **[STATIC]** no exposed wrapper function sets these GUCs; all uses are hardcoded inside `SECURITY DEFINER` functions with `is_local = true`. **[ASSUMPTION]** PostgREST does not expose `pg_catalog` in its configured schemas. **[LIVE-ONLY]** must be confirmed.
- **Recommended action:** verify `POST /rest/v1/rpc/set_config` is rejected for the anon/authenticated role. If reachable, remove the exposure or replace the GUC mechanism with a database-owned claim token.

### MEDIUM — M1: No automated database or component tests for the new state machine

- **Location:** `vitest.config.ts` (`environment: 'node'`, `src/**/*.test.ts`); all new SQL and UI flows.
- **Failure scenario:** regressions in trigger behavior, GUC flags, pause arithmetic at the database boundary, modal/radio behavior, or Realtime recovery would not be caught by CI.
- **Evidence:** **[TEST]** 176 pure-function tests pass, but they do not exercise SQL or React rendering. **[LIVE-ONLY]** DB tests remain manual.
- **Recommended action:** keep the documented SQL verification checklist as a release gate; add component/integration tests only if a jsdom/RTL or DB harness dependency is acceptable in a later change.

### MEDIUM — M2: Save retry when saved Activity was deleted

- **Location:** `0008` lines 292–300; `src/context/StudyRoomContext.tsx` lines 454–459; `0005` `cleanup_study_session_on_activity_delete()`.
- **Failure scenario:** if `saved_at` is set but the linked Activity no longer exists, the RPC returns NULL and the client reports "Invalid response…". In the normal path the 0005 cleanup trigger deletes the session when its Activity is deleted, so the branch is largely unreachable; if it is reached, the user sees an unclear failure.
- **Evidence:** **[STATIC]** code paths traced; **[ASSUMPTION]** trigger always fires on Activity deletion.
- **Recommended action:** return a distinguishable status for "already saved, Activity missing", or document that deletion removes the session and retry is impossible. Low priority; pre-existing design.

### MEDIUM — M3: Migration partial-application if run statement-by-statement

- **Location:** `0008` lines 44–49 (index drop before new index/functions and grants).
- **Failure scenario:** if a failure occurs after dropping the unique index but before creating replacement objects, the guard is missing until the migration is re-run. All steps are individually idempotent, so re-running repairs it.
- **Evidence:** **[STATIC]** guarded DDL confirmed.
- **Recommended action:** apply each migration wrapped in an explicit `begin; … commit;` and verify completion before proceeding.

### LOW — L1: Start reuse does not revalidate plan eligibility

- **Location:** `0008` `study_session_start()` lines 188–197.
- **Failure scenario:** if the plan is logged on another device after the session started, a same-plan Start returns the active session; the eventual Save fails with "already been logged". No data corruption.
- **Evidence:** **[STATIC]**
- **Recommended action (optional):** recheck `logged_at` in the reuse branch.

### LOW — L2: CHECK constraints added without `NOT VALID`

- **Location:** `0007` lines 40–55.
- **Failure scenario:** on a large `study_sessions` table, `ADD CONSTRAINT … CHECK` takes `ACCESS EXCLUSIVE` and scans the table, briefly blocking writes.
- **Evidence:** **[STATIC]**
- **Recommended action (optional):** `NOT VALID` followed by `VALIDATE CONSTRAINT` if deployment windows are sensitive.

### LOW — L3: Test-only exports in production module

- **Location:** `src/lib/studyRoom.ts` — `isPlanSelectable` (line 136), `confirmedDurationSeconds` (line 266), `pickRecoverySession` (line 126).
- **Failure scenario:** none at runtime; dead exports add maintenance noise. Their behavior is mirrored but not enforced in production queries/RPCs.
- **Evidence:** **[STATIC]** grep shows references only in `*.test.ts`.
- **Recommended action (optional):** either use them in production validation or move them to a test helper module.

### LOW — L4: Documentation drift

- **Location:** `README.md` scripts table still describes `npm test` as "Unit tests for date and progress calculations"; the later testing section is updated and accurate.
- **Failure scenario:** misleading contributor documentation only.
- **Evidence:** **[STATIC]**
- **Recommended action:** refresh the scripts table description in a future docs-only change.

### LOW — L5: Simultaneous manual log against a plan-linked pending Study Room session

- **Location:** `src/pages/PlanPage.tsx` `logActivity`; `0008` save RPC plan re-check.
- **Failure scenario:** user starts from a plan, stops (pending save), then manually logs the same plan in My Plan; the manual log claims the plan, and the pending Save fails. No corruption; the user must discard the pending session.
- **Evidence:** **[STATIC]**
- **Recommended action (optional):** disable the manual Log button while an unresolved session references the plan, or surface a clearer message.

### INFORMATIONAL

- **Partner RLS visibility [STATIC]:** RLS intentionally exposes plans/activities/study sessions to workspace partners. All user-specific frontend queries include `.eq('user_id', profile.id)` where appropriate; dashboard/shared views intentionally include both members.
- **Raw duration overwrite [STATIC]:** confirmed minutes replace the server measurement in both session duration columns at save; no separate audit column was added by product decision.
- **Plan deletion [STATIC]:** FKs `ON DELETE SET NULL` preserve activities and study sessions; the UI degrades a plan-linked session to Free Study.
- **PWA build warning [TEST]:** the JS chunk exceeds Vite's 500 kB advisory; pre-existing and non-blocking.

---

## 3. State-transition review [STATIC]

| Transition | Implementation verdict |
|---|---|
| idle → active (Free Study) | `start(null)` → `study_session_start(uuid)` with NULL; unchanged Free Study path. |
| idle → active (plan) | Picker lists only `.eq('user_id', id).is('logged_at', null)`; RPC revalidates ownership and `logged_at`, ignoring `completed`. |
| active → paused | `study_session_pause()` banks the open segment and clears `running_since`; explicit only. |
| paused → active | `study_session_resume()` sets a fresh `running_since`; idempotent when already running. |
| active/paused → pending-save | `study_session_stop()` computes focused time from `accumulated_ms` plus the open segment only; clears both segment columns. |
| pending-save → saved | `study_session_save()` locks session and plan, requires explicit boolean, inserts one Activity, applies Yes/No decision, and writes consistent confirmed duration. |
| pending-save → discarded | `study_session_cancel()` deletes only unresolved rows; no Activity or plan change. |
| recovery | `study_session_recover()` returns the active (running or paused) row first, then pending-save; client generation guard prevents stale overwrites; paused state is never auto-resumed. |
| duplicate submissions | Unique indexes plus early-return branches prevent duplicate sessions/Activities; no-claim path intentionally allows multiple Activities across sittings. |

---

## 4. Decision

**CONDITIONAL GO** for applying these migrations to a disposable test database.

No Critical or High *code defect* was found by static inspection. Two High-severity items (H1, H2) are **not verifiable without a live PostgreSQL/Supabase environment** and must be demonstrated before production use. No production deployment is authorized by this audit.

---

## 5. Production deployment checklist

1. **Backup / recovery**
   - Take a full logical backup and a point-in-time-recovery checkpoint of the target database immediately before migration.
   - Record current schema, RLS policies, grants, triggers, indexes, and function definitions; verify a restore on a staging project before touching production.
   - Note that no down-migration scripts exist; a rollback requires restoring the backup or manually recreating the dropped unique index and prior function signatures.
2. **Migration execution order**
   - Confirm 0001–0006 are already present and consistent; on a fresh disposable project apply 0001 → 0008 in order.
   - Apply 0007, then 0008, each wrapped in a single explicit transaction; confirm `notify pgrst, 'reload schema'` completed.
   - `0009_study_room_rpc_acl.sql` follows 0008. It is **reviewed and ready for approval but has NOT been applied remotely**; applying it requires separate explicit approval. It is ACL-only and idempotent (`notify pgrst, 'reload schema'` included).
   - Verify: constraint names, partial index state (unique plan index absent; `activities_one_per_study_session` present), new columns, function signatures, grants, RLS policies, realtime publication membership, and `REPLICA IDENTITY FULL`. Verify `0009` privileges with the query in §1.1; signatures alone are not proof of ACL state.
   - Production migration and frontend deployment are **separate operations, each requiring its own explicit authorization**; nothing in this checklist authorizes either.
3. **Live verification gates (disposable first)**
   - Two-independent-connection tests: Manual Log vs Manual Log; Save Yes vs Manual Log; Save No vs Manual Log.
   - GUC exposure check: `set_config` is not callable via PostgREST by authenticated clients.
   - Pause/resume/stop SQL checks including sub-second sessions, paused stop, idempotent retries, and backfill re-run with a paused row.
   - Plan integration: Save Yes, Save No, repeated sittings, cumulative progress >100%, explicit-NULL rejection, mismatched plan-ID rejection.
   - Cross-user isolation and unauthorized session control attempts.
4. **Post-migration smoke tests**
   - Free Study start → pause → refresh → still paused → resume → stop → save → one Activity.
   - Study from Plan → Stop → choose Yes: plan logged/completed; Activity linked; progress shown.
   - Study from Plan → Stop → choose No: plan open/unlogged; Activity linked; plan selectable again.
   - Manual Log in My Plan still claims a plan once; duplicate manual log is rejected.
   - Delete a plan and an Activity; confirm links clear without data loss.
5. **Frontend deployment order**
   - Deploy the frontend **only after** migrations and PostgREST schema reload succeed.
   - Verify the legacy zero-arg `study_session_start()` and 4-arg `study_session_save(...)` wrappers are present from 0008, and that cached bundles are updated to the new frontend.
   - Monitor RPC error rates and Study Room recovery behavior after rollout.
