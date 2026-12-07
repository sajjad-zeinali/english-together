# Final Study Room ↔ My Plan release gate

**Date:** 2026-12-07
**Scope:** disposable Supabase project `nbndulhchfbehopldrok` only; local source/tests/migrations in `D:\English Together MVP`. No Production access, no commit, push, publish, or deploy.

## 1. Overall result: **PASS**

All feasible verification is complete. H1 genuinely passed on two independent PostgreSQL backends, H2's previously verified API paths are recorded (the invalid `public.set_config` probe is excluded), ACL migration 0009 is reviewed and ready for approval, and all regression checks are green. One verified frontend defect (D-1) was fixed locally with a regression test and retested.

This is **not** a deployment authorization. Migration 0009 has not been applied remotely, and nothing has been deployed.

## 2. MCP identity and database verification

- MCP connection active. `get_project_url()` → `https://nbndulhchfbehopldrok.supabase.co` — exact required ref.
- `execute_sql` runs as role `postgres`, **non-superuser**, PostgreSQL 17.12. `current_database()` returns `postgres` (normal on Supabase) and was **not** used as project identity.
- `list_migrations()` returns an empty list: migrations 0001–0008 were applied manually, so the migration ledger is empty; schema state was verified directly instead.
- Migrations 0001–0008 are reflected in the schema:
  - Columns: `planned_sessions.logged_at`; `activities.planned_session_id`, `study_session_id`; `study_sessions.paused_at`, `running_since`, `accumulated_ms`, `planned_session_id`.
  - Indexes: `activities_one_per_study_session` (unique, preserved), non-unique `activities_planned_session_progress_idx`, `study_sessions_one_active_per_user`, `study_sessions_one_unresolved_per_user`, `study_sessions_plan_idx`.
  - Triggers: `validate_activity_plan_link` (INSERT/UPDATE), `validate_activity_study_link` (INSERT/UPDATE), `protect_logged_plan`, `protect_logged_plan_insert`, `activities_cleanup_study_session`.
  - Functions: all 10 Study Room RPC signatures including legacy wrappers `study_session_start()` and `study_session_save(uuid,text,text,date)`; `SECURITY DEFINER` with fixed `search_path`; `study_session_save(uuid,text,text,date,integer,boolean)` requires an explicit non-NULL completion decision.
  - RLS policies on all four business tables; `study_sessions` in `supabase_realtime` publication with `REPLICA IDENTITY FULL` (`relreplident=f`).
- Prior fixtures understood and preserved: two H2 plans/activities and one saved session; no `AUDIT-H1-%`, `et_audit_context`, or `et_disposable_guard` rows existed. No duplicate fixtures were created.

### Actual connection capability (important)

No local `psql`, `DATABASE_URL`, `PGPASSWORD`, or `PGSERVICEFILE` exists, and no secret file was read. A temporary `dblink` self-connection probe was attempted and failed with SQLSTATE `2F003` (password required for non-superusers); the extension was dropped again. **However**, the Supabase MCP server serves concurrent calls on genuinely distinct backends: a probe returned `pid 66185` and `pid 66186` while one backend was inside `pg_sleep(4)`. Therefore two genuinely independent sessions were available without credentials, and all H1 scenarios used two concurrent `execute_sql` transactions plus a third concurrent observer.

## 3. H1 — five concurrency scenarios (all PASS)

Method: two concurrent writer transactions, each setting `request.jwt.claim.sub` to the same workspace owner. Deterministic barriers: the committing writer holds the plan row lock for ~2 s (`pg_sleep` after its write); the competing writer waits 0.3 s, then executes. A third concurrent call observed `pg_stat_activity.wait_event_type = 'Lock'` on the loser and distinct backend PIDs in every scenario. No timeouts occurred; no REST calls or simulated concurrency were used.

| Scenario | Writer PIDs (A, B, observer) | Commit order | A outcome | B outcome | Final-state assertion |
|---|---|---|---|---|---|
| 1 Manual vs Manual | 66230, 66232, 66231 | A first | SUCCESS (0.004 s) | ERROR `P0001` "This planned session has already been logged." after 1.971 s blocked | logged=true, completed=true, 1 activity (30 min), 0 sessions — **PASS** |
| 2a Save Yes vs Manual, Save first | 66243, 66244, 66242 | A first | SUCCESS (0.015 s); session 1800 s / 30 min | ERROR `P0001` "This planned session has already been logged." after 2.020 s blocked | logged=true, completed=true, 1 activity (30 min, Save Yes), 1 saved session — **PASS** |
| 2b Save Yes vs Manual, Manual first | 66250, 66251, 66249 | B first | ERROR `P0001` "This planned session has already been logged or is no longer available." after 2.314 s blocked | SUCCESS (0.304 s) | logged=true, completed=true, 1 activity (30 min, manual), 0 sessions — **PASS** |
| 3a Save No vs Manual, Save first | 66256, 66255, 66257 | A first | SUCCESS (0.010 s) | SUCCESS after 1.980 s blocked | logged=true, completed=true, 2 activities, total 62 min (32 + 30), 1 saved session (1920 s / 32 min) — **PASS** |
| 3b Save No vs Manual, Manual first | 66262, 66263, 66261 | B first | ERROR `P0001` "This planned session has already been logged or is no longer available." after 2.325 s blocked | SUCCESS (0.305 s) | logged=true, completed=true, 1 activity (30 min), 0 sessions — **PASS** |

Invariants derived from the actual trigger/RPC code (plan row `SELECT … FOR UPDATE` held to transaction end) and confirmed by the observations: at most one *claim* per plan; Save Yes claims; Save No leaves `logged_at` NULL while still creating a linked Activity; a losing writer fails rather than producing an inconsistent plan; multiple Activities are allowed after Save No, and cumulative time is their sum.

Reproduction program (Code Mode, not in the main repo): `%TEMP%\english-together-h1\h1-code-mode-harness.js`. The existing empty `pg`-based harness directory was reused rather than adding dependencies to the main repository.

Cleanup: guarded deletion of only `H1G-%` fixtures at fixed IDs, dropped `public.et_h1_results` and `public.et_h1_context` and the temporary `dblink` extension. Baseline restored exactly: **2 plans, 2 activities, 1 session**; no leftover `H1G-%` rows.

## 4. Duplicate-save test (PASS)

- Calling `study_session_save` twice on the same session returned the **same** Activity ID (`39c3135c-…`); no second Activity, and the second call's different title/duration (99 min, Yes) was ignored.
- Direct `INSERT` of a second Activity with the same `study_session_id` was rejected with `P0001` "This study session has already been saved." (the `validate_activity_study_link` guard; the unique `activities_one_per_study_session` index remains as defense in depth). Final state: 1 Activity (20 min), plan unlogged/incomplete as required by Save No, 1 saved session.

## 5. H2 status

Previously verified API paths, confirmed from preserved disposable fixtures:

- Manual Activity insert: plan `H2 manual-link verification` → `logged=true`, `completed=true`, one linked 5-minute Activity.
- Study Room Save No: plan `H2 Study Room No verification` → `logged=false`, `completed=false`, one linked 1-minute Activity and one saved 1-minute session.

The earlier `public.set_config` probe is **excluded as invalid evidence** and was not repeated. A valid `set_config` exposure check (with a working authenticated preflight) has not been performed in this phase; it remains an external PostgREST configuration assumption.

## 6. ACL review — `0009_study_room_rpc_acl.sql`: **READY FOR APPROVAL**

All 10 signatures named in 0009 exist exactly in the disposable DB (including both legacy wrappers). Current privileges for all 10: `anon = false`, `authenticated = true`, `service_role = false`, no PUBLIC grant. This already matches 0009's intended end-state on the disposable project even though 0009 is not in the (empty) migration ledger — the earlier migrations' `REVOKE ... FROM PUBLIC` left direct `anon`/`service_role` grants from the default ACL, which 0009 correctly removes.

- No signature mismatch, no wrong role, no missing `authenticated` grant, no ordering problem (0008 creates the wrappers first).
- Idempotent: repeated REVOKE/GRANT and `notify pgrst, 'reload schema'` are safe; function bodies, owners, `SECURITY DEFINER` and `search_path` are untouched.
- No legitimate flow broken: all Study Room RPCs run under `authenticated`; `study_server_now` calibration is best-effort; manual logging is a direct INSERT; no code uses `service_role`; SECURITY DEFINER wrappers call their inner functions as owner.
- **No SQL defect found; no local migration change was made.** 0009 has not been applied remotely.

Process note (non-blocking): README, `PRE_RELEASE_AUDIT.md`, and `PRODUCTION_DEPLOYMENT_RUNBOOK.md` still describe migration order as 0001–0008 and do not list 0009. This should be updated when 0009 is approved/deployed.

## 7. Regression checks

| Check | Before fix | After fix |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | clean | clean |
| `npm test` (`vitest run`) | 24 files, 176 tests passed | 24 files, **177 tests passed** |
| `npm run build` | success (pre-existing >500 kB chunk warning) | success (same warning only) |

A baseline was recorded before any edit, so the green results are attributable to the current working tree, not the historical audit.

## 8. Verified defect fixed

**D-1 — plan-linked save silently became "No" when the plan-details lookup failed.** `SessionSaveForm` gated the mandatory Yes/No decision on the fetched `PlannedSession`; a network/RLS error in `StudyRoomPage` set `linkedPlan = null`, hiding the radios and submitting `markCompleted = false` implicitly. This violated approved behaviors 4 and 8 and misreported a lookup failure as "plan removed".

Fix (smallest appropriate):
- `src/lib/studyRoom.ts` — added `needsCompletionDecision(session)`, derived from the authoritative `session.planned_session_id`.
- `src/components/study/SessionSaveForm.tsx` — uses that helper for the guard, radio rendering, and submitted boolean; legend falls back to "this planned session".
- `src/pages/StudyRoomPage.tsx` — added `planLookupError` state, an accurate banner, and a Retry button in the save modal; a failed lookup is no longer reported as deletion.
- `src/lib/studyRoom.test.ts` — regression test: a pending-save row with `planned_session_id` requires a decision even with no plan object; a Free Study row does not.

## 9. Exact files changed by this phase

| File | Why |
|---|---|
| `src/lib/studyRoom.ts` | Add `needsCompletionDecision` (D-1). |
| `src/components/study/SessionSaveForm.tsx` | Gate the explicit Yes/No decision on the session link, not a fetched plan. |
| `src/pages/StudyRoomPage.tsx` | Distinguish plan-lookup failure from deletion; add Retry. |
| `src/lib/studyRoom.test.ts` | Regression test for the mandatory decision. |
| `docs/FINAL_STUDY_ROOM_RELEASE_GATE.md` | This report. |
| `%TEMP%\english-together-h1\h1-code-mode-harness.js` | Durable H1 reproduction program, outside the main repo. |

No migration file was edited. All other uncommitted changes in the working tree were left untouched. Remote operations were read/inspection plus the isolated H1 fixtures listed in §3 (all cleaned up); no remote migration was applied.

## 10. Unresolved risks / blockers and next actions

1. **Review the four changed source files** listed in §9 plus this report; the change is ready to merge into the ongoing feature branch (no commit made by this phase).
2. **Approve migration 0009 explicitly** before it is applied anywhere. It is READY; on the disposable project its end-state is already present, so applying it there is optional verification. Do not apply it to Production without separate approval.
3. **Refresh deployment docs** to add 0009 to the migration order and ACL verification query.
4. **If the H2 `set_config` gate is still required**, run it with a valid authenticated preflight (HTTP 200 on `study_server_now`) and the four documented variants, preferably on the disposable project. Do not use the invalid `public.set_config` result as evidence.
5. **Before any production release**: back up, apply 0001–0008 (if not already present) then 0009 with `notify pgrst, 'reload schema'`, run the documented smoke tests, and deploy the frontend only after the schema reload. H1 and the API-path H2 evidence above support this step; they do not authorize it.
6. **Optional follow-up:** add a jsdom/RTL component test for `SessionSaveForm` so the failed-lookup path is tested at the UI level; the current regression test pins the decision rule at the pure-helper level.
