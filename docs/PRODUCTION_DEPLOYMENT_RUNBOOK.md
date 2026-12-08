# Production deployment runbook — Study Room ↔ My Plan

**Current status note (added 2026-12-08):** per known deployment history, migration `0009_study_room_rpc_acl.sql` and `0010_reconcile_plan_on_activity_delete.sql` were both applied to Production on 2026-12-07. The "pending 0009 / pre-migration" language below is preserved as the historical planning record and must not be read as the current Production state. No full authorized Production audit was performed by the latest review; only the read-only integrity checks recorded in the final verification stage.

**Scope:** direct deployment to the existing production Supabase project.
**Assumption supplied for this review:** no staging project will be created.
**Restrictions observed:** read-only review; no SQL or HTTP executed; no migrations applied; no secrets accessed; no commit, push, or deployment.

This runbook incorporates `docs/PRE_RELEASE_AUDIT.md` and `docs/PRE_RELEASE_DATABASE_VERIFICATION.md`. Static inspection and 176 passing unit tests are **not** treated as sufficient evidence for production readiness.

---

## 1. Final decision

**NO-GO for the stated plan: direct deployment to production without a disposable/staging project.**

The two High-severity gates remain unverified:

- **H1** — concurrent plan-claim behavior after dropping `activities_one_per_planned_session`.
- **H2** — whether `pg_catalog.set_config` is reachable through PostgREST.

The live procedure that can close those gates is explicitly classified **SAFE FOR DISPOSABLE DATABASE ONLY** because it creates sentinel tables, five test plans, test Activities, and test Study Room sessions. It cannot be executed against production without changing application data. Without a disposable project, there is no safe way to convert the audit's **CONDITIONAL GO** into a production GO.

A **CONDITIONAL GO** is possible only if the conditions in section 9 are met, including creating a disposable project for H1/H2 verification. Nothing in this document authorizes deployment.

---

## 2. Remaining risks not resolvable by static inspection

| ID | Risk | Why static inspection is insufficient | Data impact of verification |
|---|---|---|---|
| H1a | Manual Log vs Manual Log after unique-index removal | Need to observe blocking and post-wait `logged_at` re-check on two independent connections | Requires test plans and test Activities |
| H1b | Save Yes vs Manual Log (both commit orders) | Need to observe lock ordering and claim/reject behavior | Requires test plans, sessions, and Activities |
| H1c | Save No vs Manual Log (both commit orders) | Need to prove Save No leaves `logged_at` NULL while still serializing | Requires test plans, sessions, and Activities |
| H2 | PostgREST exposure of `pg_catalog.set_config` | Depends on external PostgREST exposed-schema configuration | Preflight is read-only; `set_config` probe may change connection-level GUC state but not application data |
| M3 | Migration partial application | Depends on how the SQL is executed (statement-by-statement vs single transaction) | Migration itself changes schema |
| Rollback | No down migrations; 0008 drops a unique index and old function signatures | Need a real restore test to prove recovery | Destructive if attempted on production without backup |
| Locking | 0007 CHECK constraint and 0008 index/DDL locks under live load | Need real table size and concurrency observation | Migration changes schema |
| Frontend transition | Old cached PWA clients call removed RPC signatures | Needs real browser/service-worker testing | No DB data change, but user-visible breakage |

---

## 3. Checks safe on production without changing application data

These are read-only and may be run on production during preflight/postflight:

- `select current_setting('server_version');`
- `select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname = 'set_config';`
- Dashboard: exposed schemas do not include `pg_catalog`.
- Function signature checks (the query below checks signatures only; it does not verify grants):

```sql
select p.oid::regprocedure as signature
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'study_session_start','study_session_pause','study_session_resume',
    'study_session_stop','study_session_recover','study_session_save',
    'study_session_cancel','study_server_now'
  )
order by 1;
```

- Index/constraint checks:

```sql
select indexname from pg_indexes
where schemaname = 'public'
  and indexname in (
    'study_sessions_one_active_per_user',
    'study_sessions_one_unresolved_per_user',
    'activities_one_per_study_session',
    'activities_planned_session_progress_idx'
  );

select conname from pg_constraint
where connamespace = 'public'::regnamespace
  and conname in (
    'study_sessions_pause_check',
    'study_sessions_accumulated_ms_check',
    'study_sessions_planned_session_fkey'
  );
```

- Column checks:

```sql
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'study_sessions'
  and column_name in ('paused_at','running_since','accumulated_ms','planned_session_id')
order by column_name;
```

- RLS/policy and publication checks:

```sql
select tablename, policyname, cmd from pg_policies
where schemaname = 'public'
  and tablename in ('study_sessions','planned_sessions','activities')
order by tablename, policyname;

select tablename from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public';

select relname, relreplident from pg_class
where relname = 'study_sessions' and relnamespace = 'public'::regnamespace;
```

- Unresolved-session check before maintenance:

```sql
select count(*) as unresolved_sessions
from public.study_sessions
where saved_at is null;
```

- H2 preflight `study_server_now` is read-only and safe, but the `set_config` probe is not part of a production-safe gate because a positive result would itself demonstrate the vulnerability and may affect a pooled connection's GUC state.

### Checks that require creating or changing data

- All H1 concurrency scenarios.
- Any smoke test that starts/stops/saves a study session or logs an Activity.
- Any test that creates planned sessions or modifies `logged_at`.
- The sentinel/context tables from the verification procedure.

These require a disposable project. They must not be run on production.

---

## 4. Migration sequence for production

### 4.0 Migration-history verification (mandatory, before any DDL)

Schema-object existence is **not** proof of migration-history consistency. A database can contain expected columns/functions while the ledger is missing rows, or contain ledger rows whose DDL was never fully applied. Inspect migration history and actual schema as **separate** checks.

**Primary method — Supabase CLI:**

```powershell
supabase migration list --remote
```

Do not execute it during this documentation task; it is provided for the operator to run during preflight. This command compares remote migration history with the local migration files. It **does not** prove that the actual remote schema, functions, constraints, triggers, or policies match the intended definitions. The independent schema and RPC checks in section 6 remain mandatory.

**Local filename compatibility:** this repository uses identifiers such as `0001_initial_schema.sql`, not the timestamp-style names commonly shown in Supabase documentation. Do **not** rename migration files or modify migration contents. Require confirmation that the installed Supabase CLI version recognizes this naming convention and correctly lists the local migrations. If compatibility cannot be established from available evidence, it must be confirmed from the actual CLI output before proceeding. A successful command does **not** by itself prove that the migrations are correctly ordered or safe to apply.

**Manual ledger inspection only if the CLI method is unavailable:** first inspect the actual table columns; do not assume columns such as `statement` or `applied_at` exist:

```sql
select column_name, data_type
from information_schema.columns
where table_schema = 'supabase_migrations' and table_name = 'schema_migrations'
order by ordinal_position;
```

Only after verifying the column names, adapt a query using columns that actually exist. If a `version`-like column is confirmed, a minimal example is:

```sql
select version
from supabase_migrations.schema_migrations
order by version;
```

Treat this as an example to adapt, not a guaranteed schema.

**Pre-migration expectation:** versions `0001`–`0006` are recorded as applied, and versions `0007`–`0009` are pending. If `0007` or `0008` is already recorded as applied, **STOP**. Do not blindly reapply or skip it. Inspect the actual remote schema and migration history through an explicitly authorized verification process first. `0009_study_room_rpc_acl.sql` is **reviewed and ready for approval but has NOT been applied remotely** (including to the disposable project); it must not be applied to any project without explicit approval. Note that disposable verification applied 0001–0008 manually, so its migration ledger is empty; ledger checks on that project cannot prove those versions were applied.

**Post-migration expectation:** versions `0001`–`0009` are all recorded as applied, with `0009` recorded only if it was explicitly approved and applied. Then perform the independent schema and RPC checks in section 6.2, including the ACL privilege query there.

If migration history and schema state disagree, STOP. Do not automatically run `supabase migration repair`. Investigate the actual database state first; any repair action must be explicitly authorized.

### 4.1 Exact order

1. Using section 4.0, verify that `0001`–`0006` are recorded as applied and that `0007`–`0009` are pending. If `0007` or `0008` is already recorded, STOP and investigate; do not proceed on schema-object inspection alone.
2. Apply `0007_study_session_pause.sql`.
3. Apply `0008_study_from_plan.sql`.
4. Apply `0009_study_room_rpc_acl.sql` **only after explicit approval**. It follows 0008 and is ACL-only: revoke direct `EXECUTE` from `PUBLIC`, `anon` and `service_role`, grant `EXECUTE` to `authenticated` on the ten Study Room RPC signatures. It changes no function definition, is idempotent, and has NOT been applied remotely to date. If approval is withheld, leave 0009 pending and record that decision; do not silently skip or apply it.
5. Confirm PostgREST schema reload (`notify pgrst, 'reload schema'` at the end of migrations 0007, 0008 and 0009 when applied).
6. Deploy frontend only after steps 1–5 succeed and the section 6.2 checks pass. Production migration and frontend deployment are separate, explicitly authorized operations.

### 4.2 Transactional application

The migration files are not wrapped in explicit `begin; … commit;`. Apply each file as a single transaction.

The `et_audit` service name in the example below is **illustrative** and comes from the disposable verification procedure. It is **not** a configured or verified production connection, and no production credentials or connection strings are provided here. Do not present this example as a production command.

Before executing any migration command, the operator must verify the connection target against the project dashboard and local connection configuration, and explicitly confirm that it is the intended production project. `current_database()` / `inet_server_addr()` may be supporting evidence but do not by themselves distinguish Supabase projects.

Illustrative transaction wrapper (adapt only after the connection target is verified):

```powershell
(Get-Content .\supabase\migrations\0007_study_session_pause.sql -Raw) |
  ForEach-Object { "begin;`n$_`ncommit;" } |
  psql "service=<verified-production-service>" -v ON_ERROR_STOP=1
```

Do the same for `0008`, and for `0009` only after explicit approval. Alternatively use Supabase SQL Editor with an explicit `begin;` before and `commit;` after each file, after confirming the editor is connected to the intended project. Never apply 0008 statement-by-statement: a failure between `drop index` and the replacement objects leaves the DB without the guard until diagnosed. No production connection, credential or authorization is provided by this document.

### 4.3 Retryability

- `0002`–`0009` use guarded/idempotent constructs (`IF NOT EXISTS`, `CREATE OR REPLACE`, guarded `DROP`, guarded constraints/indexes; for `0009`, repeatable `REVOKE`/`GRANT`). A retry is acceptable only after confirming the actual ledger state and schema state as required in section 4.0 and section 10.2; do not retry an ambiguous outcome blindly. `0009` must not be retried or applied at all without explicit approval.
- `0001` is apply-once and not guarded; do not re-run it on an existing project.
- `0007` backfill is now guarded with `paused_at IS NULL`, so re-run with paused sessions cannot violate `study_sessions_pause_check`.
- `0008` contains guarded/idempotent constructs, but that does **not** independently establish operational retry safety. A retry requires actual migration-ledger inspection, actual schema inspection, review of the effects on existing data, and explicit confirmation that the migration is safe to retry in the observed state. Never recommend a blind retry.

### 4.4 Locking and user interruption

| Statement | Lock / impact |
|---|---|
| `0007` `add column ... accumulated_ms bigint not null default 0` | Brief `ACCESS EXCLUSIVE`; metadata-only on modern PostgreSQL but still blocks writes briefly |
| `0007` `update study_sessions set running_since = started_at where ended_at is null …` | Row locks on active sessions; safe if no active sessions |
| `0007` `add constraint ... check` | `ACCESS EXCLUSIVE` and full scan of `study_sessions`; can block reads/writes briefly |
| `0008` `add column planned_session_id` | Brief `ACCESS EXCLUSIVE` |
| `0008` FK addition | Validates existing rows; new column is all-NULL so no violations, but takes locks |
| `0008` `create index` / `drop index` | Brief write-blocking DDL; not `CONCURRENTLY` |
| `0008` function/trigger replacement | Brief metadata locks; PostgREST cache reload |
| `notify pgrst, 'reload schema'` | Brief schema-cache reload |

**Maintenance requirement:** announce a maintenance window. Ask both members to stop active Study Room sessions and avoid starting new ones. Verify `unresolved_sessions = 0` immediately before migration. Keep both members out of the application through the frontend deployment and client-transition sequence in section 7.0; do not reopen normal access until that sequence is complete.

**Duration is not yet known.** The earlier 5–10 minute suggestion is an unverified estimate, not a measured value. Measure the actual migration duration on a disposable database with a schema and data volume comparable to production before treating any duration as an estimate. If no such measurement exists, state that the maintenance duration is unknown and plan conservatively, including time for post-migration checks and rollback decision-making.

### 4.5 Operations not safely reversible after real data exists

- Dropping `activities_one_per_planned_session`: recreating it would reject the required multiple Study Room Activities per plan.
- Dropping `study_session_start()` and old `study_session_save(...)` inside 0008: the migration recreates both as wrappers in the same transaction. Recreating them outside a transaction would leave a break window; no separate *wrapper* migration is required or authorized. The separate `0009_study_room_rpc_acl.sql` file is ACL-only (no wrapper definitions), awaits explicit approval, and has not been applied remotely.
- Replacing trigger functions: old definitions exist in migration files but would reintroduce the one-log-per-plan restriction.
- Adding `logged_at`-related protections and new CHECK constraints: dropping them is possible but would weaken invariants.
- Any data created by smoke tests after migration is real production data.

There are no down-migration scripts. Rollback beyond re-running guarded migrations requires backup/PITR restore.

---

## 5. Pre-deployment backup and recovery requirements

Backup creation, recovery-point availability, and verified restore are three different things. Do not treat one as proof of the others.

1. **Confirm PITR availability.** Verify in the Supabase dashboard whether Point-in-Time Recovery is enabled on the current plan. If it is not available on this plan, record that PITR is unavailable and rely on the logical backup plus a verified restore test. Do **not** assume a manual PITR checkpoint can be created; only create one if the platform/plan explicitly offers that capability.
2. **Record the latest valid recovery point and retention window, if PITR is enabled.** Note the most recent restore point currently available and the retention period. The retention window must include the planned maintenance window plus a conservative margin. If PITR is enabled but no valid recovery point exists, STOP. If PITR is unavailable, record that explicitly and follow the logical-backup path in items 3–7; do not treat a nonexistent recovery point as a blocker for that path, but do treat an unverified restore as a known risk.
3. **Create a separate logical backup.** Take a `pg_dump`/Supabase logical backup of the production database including schema and data. Store it outside the repository and outside any deployment artifact.
4. **Verify the logical backup is readable.** Confirm it can be inspected without errors (for example, list its table of contents or restore it into a scratch schema). A written backup file is not verified merely because it exists.
5. **Export a schema snapshot** for comparison: functions, triggers, policies, grants, indexes, constraints, publication membership, and replica identity.
6. **Record baseline row counts** for `planned_sessions`, `activities`, `study_sessions`, and `workspace_members`.
7. **Perform a restore test on a separate project where feasible.** Restore the logical backup into a separate project/schema and confirm key rows and schema objects are present. If no separate project is allowed, explicitly waive restore verification as a known risk; backup creation alone is not evidence of recoverability.

---

## 6. Pre-migration and post-migration SQL checks

### 6.1 Pre-migration

First repeat the migration-history check from section 4.0 using the primary CLI method, or the column-verified manual method. Do not reuse an unverified ledger column list.

**Pre-migration expectation:** versions `0001`–`0006` recorded as applied; versions `0007`–`0009` pending (`0009` requires explicit approval and has not been applied remotely). If `0007` or `0008` is already recorded as applied, STOP and investigate through the authorized verification process. Do not proceed on schema-object evidence alone.

Then run the remaining read-only checks:

```sql
select count(*) as unresolved_sessions
from public.study_sessions where saved_at is null;

select count(*) as workspace_count
from (select workspace_id from public.workspace_members group by workspace_id) w;

select indexname from pg_indexes
where schemaname='public' and indexname='activities_one_per_planned_session';
```

Expected: `unresolved_sessions = 0`, one workspace, and the old unique index present.

### 6.2 Post-migration

First verify migration history: versions `0001`–`0009` must all be recorded as applied (`0009` only if it was explicitly approved and applied), using the section 4.0 method. This is a ledger check only.

Then use the independent read-only schema/RPC checks in section 3. Additionally:

```sql
select p.oid::regprocedure::text as signature
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='study_session_start';

select p.oid::regprocedure::text as signature
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='study_session_save';
```

Expected: the new signatures `study_session_start(uuid)` and `study_session_save(uuid,text,text,date,integer,boolean)`, plus the legacy wrappers `study_session_start()` and `study_session_save(uuid,text,text,date)` created inside 0008.

Confirm the old unique index is absent and `activities_planned_session_progress_idx` is present.

Verify RPC privileges separately — signature checks do not prove ACL state. After an approved and applied `0009` (or to record the current state on the disposable project):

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

Expected: ten rows (including the legacy `study_session_start()` and four-argument `study_session_save(...)` wrappers); on every row `anon_exec = false`, `authenticated_exec = true`, `service_exec = false`, `public_exec = false`. Supabase default privileges can grant `EXECUTE` directly to `anon`/`service_role`, so `REVOKE ... FROM PUBLIC` alone is not sufficient; `0009` corrects that. On the disposable verification project this end-state is already present, but 0009 is **reviewed and ready for approval, not applied remotely**. Production migration and frontend deployment remain separate, explicitly authorized operations.

---

## 7. Frontend deployment sequence and old-client behavior

### 7.0 Operational access gate

This is a user-coordination procedure, not an application maintenance-mode feature. No maintenance-mode functionality is assumed.

The required state sequence is:

1. **Before migration:** notify both workspace members, ask them to close all application tabs/windows, and confirm no active or pending Study Room sessions remain.
2. **Migrations:** apply `0007` and `0008` as verified transactions against the confirmed production project. Apply `0009` only after explicit approval; it follows `0008` and has not been applied remotely to date.
3. **Post-migration checks:** complete the independent schema/RPC and ACL privilege verification in section 6.2. Do not deploy the frontend until these checks pass; frontend deployment requires its own explicit authorization.
4. **Frontend and client transition:** while both members remain out of the app, deploy the new `dist/`, complete the cache/PWA update procedure, and execute the transition steps for the chosen Alternative A or B in section 7.2.
5. **Reopen access:** have both members reopen from fresh tabs, confirm the new build is loaded, and complete the section 8 smoke tests.
6. **Restore normal use:** only after smoke tests pass, declare normal application access restored.

Old clients must not continue using incompatible RPC signatures during this transition. Under Alternative B they are kept closed until the new build is confirmed loaded; under Alternative A wrappers preserve the old signatures. Logs and monitoring remain supplemental evidence only, not proof that no old client remains.

### 7.1 Correct order

**Migrations first, frontend second.** Deploying the new frontend before migrations would call missing RPCs (`study_session_pause`, `study_session_resume`, 1-arg `study_session_start`, 6-arg `study_session_save`) and fail.

### 7.2 Old clients after migrations — wrappers included in 0008

Migration 0008 drops the old signatures and recreates them in the same transaction as compatibility wrappers:

- `study_session_start()` delegates to `study_session_start(NULL::uuid)`.
- `study_session_save(uuid,text,text,date)` reads the stored server-measured duration and delegates to the six-argument save with `p_mark_completed = false`.

This closes the RPC-compatibility break window for already-cached old clients. **No separate *wrapper* migration is required or authorized** — the wrappers live inside 0008. The `0009_study_room_rpc_acl.sql` file that follows 0008 is an unrelated ACL-only correction (privilege revokes/grants only, no wrapper definitions); it is reviewed and ready for approval but has NOT been applied remotely, and it must not be applied without explicit authorization.

Old bundles still have no Pause/Resume UI, and the app is a PWA: previously cached service-worker bundles can persist in already-open tabs. A hard-refresh by one user does not guarantee that all old tabs or cached clients have been replaced. Complete the frontend/PWA update and the smoke tests in section 8; treat logs and monitoring as supplemental evidence only, not proof that every old client has disappeared.

If the wrappers are ever removed, the previously evaluated Alternative B (genuine tab-closure maintenance gate) would apply again. For the current migration, verify the wrappers exist instead.

### 7.3 Frontend deployment steps

1. Run `npm test`, `npm run typecheck`, `npm run build`.
2. Confirm built bundle references `study_session_pause`, `study_session_resume`, 1-arg start, and 6-arg save.
3. Upload `dist/` to the hosting target.
4. Invalidate CDN cache and trigger service-worker update.
5. Execute the client-transition steps from the Alternative A or B decision recorded in section 7.2. Do not rely on hard-refresh alone as proof that old clients are gone.
6. Confirm the served bundle references only the new RPC signatures, then monitor for RPC errors for at least 15 minutes.

---

## 8. Smoke tests for both workspace members

These tests create real production data. Perform only with informed user participation and clean up or accept the test records.

### Member A — Free Study

1. Start Study → confirm timer runs.
2. Pause → refresh page → confirm still paused.
3. Resume → confirm timer advances again.
4. Stop & Save → edit title, skill, duration, date → save.
5. Confirm exactly one Activity appears in Activity Log.

### Member A — Study from My Plan

1. Create an unlogged plan with target 45 minutes.
2. Start from plan → Stop after a short session → choose **Yes**.
3. Confirm plan `completed = true`, `logged_at` set, Activity linked.
4. Create another plan → start → Stop → choose **No**.
5. Confirm plan remains selectable, `logged_at` NULL, `completed = false`, Activity linked.
6. Repeat a No sitting against the same plan → confirm two linked Activities and progress above 100%.

### Member B

1. Start Free Study while Member A is paused/studying → confirm partner status updates.
2. Confirm partner pause displays as Paused without affecting Member B's timer.
3. Discard an unresolved session → confirm no Activity and no plan change.

### Manual logging

1. In My Plan, log an unlogged, uncompleted plan manually → confirm it becomes logged/completed.
2. Attempt a second manual log → confirm rejection.

---

## 9. Conditions required for a CONDITIONAL GO

A CONDITIONAL GO for production requires **all** of the following:

1. Create a disposable Supabase project with migrations 0001–0008 applied. `0009_study_room_rpc_acl.sql` is reviewed and ready for approval but has NOT been applied remotely; record the intended ACL end-state with the query in section 6.2.
2. Run `docs/PRE_RELEASE_DATABASE_VERIFICATION.md` end-to-end and record PASS for all five H1 scenarios and all H2 variants.
3. Verify H2 preflight returned HTTP 200 before evaluating set_config results.
4. Run pause/resume/stop SQL checks, plan-integration checks, cross-user isolation checks, and migration re-run checks on the disposable project.
5. Complete the backup, recovery-point, readable-backup, and restore-verification requirements in section 5. Do not substitute backup creation for verified restore.
6. **Pre-deployment migration-history gate:** before any production migration, verify that `0001`–`0006` are recorded as applied and that `0007`–`0009` are pending. Any unexpected state requires STOP and investigation. This gate authorizes the pre-migration operation only; post-migration success is not a prerequisite for it.
7. **Post-migration verification gate:** after applying `0007` and `0008` (and `0009` only if explicitly approved and applied), verify that the corresponding versions through `0008`/`0009` are all recorded as applied and that the independent schema/RPC and ACL privilege checks in section 6.2 pass. This gate is required before frontend deployment, not before authorizing the pre-migration operation.
8. Measure migration duration on a disposable database with comparable schema/data, or explicitly plan the maintenance window as unknown and conservative as required in section 4.4.
9. Verify the legacy wrappers created inside 0008 are present and execute the section 7.0 access-gate/frontend update sequence; do not treat hard-refresh alone as sufficient. No separate *wrapper* migration is required; `0009_study_room_rpc_acl.sql` is an ACL-only migration and must be applied only after explicit approval.
10. Obtain explicit approval to create smoke-test records in production or accept their persistence.
11. Obtain separate explicit approval for applying `0009` to any project and for migrating/deploying Production. The review finding is READY FOR APPROVAL, not authorization; no remote migration, commit, push or deployment is authorized by this document.

If any condition cannot be met, the decision remains **NO-GO**.

---

## 10. Recovery and rollback strategy

1. **Failure before transaction commit:** if the migration was executed through a path that guarantees a single transaction, uncommitted changes should roll back and the prior schema should remain. Do not assume this for every execution path; if the path is not guaranteed transactional, treat the outcome as unclear. After any failure, verify the actual schema and migration history before deciding what to do.
2. **Successful transaction commit:** the migration transaction has committed. Do not describe this as a partially applied migration by default. Keep the old frontend deployed until all independent schema and RPC checks pass; do not reapply a committed migration merely because a later step failed.
3. **Unclear or interrupted outcome:** do not blindly rerun a migration. Inspect the actual schema and migration history through the authorized verification process first, then allow a retry only after confirming it is safe.
4. **Frontend failure after migration:** redeploy the previous frontend bundle only as a temporary measure; it is incompatible with the new RPC signatures, so expect Study Room errors. Prefer rolling forward after fixing the bundle.
5. **Recovery versus production failover:** restoring a backup or using a recovery point into a **separate project** is for recovery and verification. It does **not** automatically restore production service. Redirecting production traffic to a recovered project requires additional operational work: application configuration, credentials, project identifiers, and any host/routing changes. This runbook does **not** contain enough verified information to document a safe production cutover; production cutover is therefore an unresolved operational requirement that must be separately documented, tested, and explicitly authorized before it is relied upon. Do not invent DNS, credential, or project-switching steps.
6. **Data corruption or concurrency failure:** stop writes, use the verified backup/recovery procedure to restore into a separate project for recovery and verification, then treat production cutover per item 5. Do not manually recreate the dropped unique planned-session index; it invalidates the approved product behavior.
7. **Smoke-test data cleanup:** delete only records created by the smoke tests, by ID and user; do not bulk-delete by date or title.

---

## 11. Risk acceptance summary

### Risks that can be accepted knowingly

- **L1** — Start reuse does not revalidate `logged_at`; user may see a later save error, no corruption.
- **L3** — test-only exports in `studyRoom.ts`; maintenance noise only.
- **L4** — README scripts-table wording; documentation only.
- **L5** — manual log against a plan-linked pending session; clear error, no corruption.
- **M2** — deleted-Activity save-retry branch; largely unreachable due to the 0005 cleanup trigger.
- **M3** — partial migration application; acceptable only if migrations are applied as single transactions and re-run is verified.
- **L2** — CHECK validation lock; acceptable within a maintenance window.
- Partner RLS visibility and raw-duration overwrite are confirmed product decisions.

### Risks strongly recommended to resolve before production

- **H1a/H1b/H1c** — all five concurrency scenarios must PASS on a disposable project.
- **H2** — PostgREST `set_config` exposure must be characterized with a valid preflight and all four variants.
- **Verified backup/PITR restore** — no down migrations exist.
- **Legacy wrapper verification** — confirm the wrappers included in 0008 are present and that cached PWA clients are updated.

### Final decision

**NO-GO** for direct production deployment without a staging/disposable verification project.

A **CONDITIONAL GO** may be issued only after every condition in section 9 is satisfied and recorded. Static inspection, unit tests, and a successful build are necessary but not sufficient. No deployment or database operation is authorized by this document.
