# Pre-release database verification — H1 and H2

This procedure closes the two High-severity live-verification gates from `docs/PRE_RELEASE_AUDIT.md`:

- **H1** — concurrent plan claims after dropping `activities_one_per_planned_session`.
- **H2** — whether `pg_catalog.set_config` is reachable through PostgREST.

**Classification: SAFE FOR DISPOSABLE DATABASE ONLY.** It is not safe for production, and it is not safe to treat results as valid until every guard, timeout, and H2 preflight below is executed exactly as written.

**Nothing in this document has been executed by the agent.** No database connection, SQL statement, or HTTP request was made while preparing or revising it.

`current_database()` is **not** used to distinguish Supabase projects: on Supabase it is normally `postgres` for every project. Project identity is enforced by a fail-closed sentinel table and an explicit project-ref confirmation, described below.

---

## 0. Windows local setup and credential handling

Never paste credentials, tokens, or connection strings into chat, OpenCode prompts, repositories, or tracked files. Create a local secret file outside the repository and dot-source it in your own PowerShell session.

### 0.1 Create local secrets outside the repository

In PowerShell, create a local file such as `$env:USERPROFILE\et-verify-secrets.ps1` using an editor, not this document as a storage location:

```powershell
# Contents of $env:USERPROFILE\et-verify-secrets.ps1 (fill locally; never commit)
$env:DATABASE_URL      = 'postgresql://postgres.<project-ref>:<password>@<host>:5432/postgres'
$env:SUPABASE_URL      = 'https://<project-ref>.supabase.co'
$env:SUPABASE_ANON_KEY = '<anon-or-publishable-key>'
$env:USER_ACCESS_TOKEN = '<valid-user-jwt-for-an-authenticated-test-user>'
$env:ET_PROJECT_REF    = '<project-ref>'
$env:ET_GUARD_TOKEN    = '<locally-chosen-token-for-this-disposable-project>'
```

Dot-source it locally in every PowerShell session used for this procedure:

```powershell
. "$env:USERPROFILE\et-verify-secrets.ps1"
```

`ET_PROJECT_REF` and `ET_GUARD_TOKEN` are locally chosen identifiers, not credentials; they may also be passed with psql `-v` if you prefer.

### 0.2 Create restricted local config files

Use a temporary directory with restrictive ACLs. psql connection details go into a libpq service file; curl headers go into a curl config file. This keeps secrets out of process arguments and shell history.

```powershell
$auditTmp = Join-Path $env:TEMP 'et-db-verification'
New-Item -ItemType Directory -Force -Path $auditTmp | Out-Null
$acl = "$env:USERNAME:F"
icacls $auditTmp /inheritance:r /grant:r $acl | Out-Null
```

Write the psql service file. Connection details are supplied locally from `$env:DATABASE_URL`; the example below assumes the standard Supabase direct connection fields. If your connection string uses different parsing, fill the service fields manually from it.

```powershell
$svc = Join-Path $auditTmp 'pg_service.conf'
$svcText = @"
[et_audit]
host=<host-from-DATABASE_URL>
port=5432
dbname=postgres
user=postgres.<project-ref>
password=<password-from-DATABASE_URL>
"@
[System.IO.File]::WriteAllText($svc, $svcText, (New-Object System.Text.UTF8Encoding($false)))
icacls $svc /inheritance:r /grant:r $acl | Out-Null
$env:PGSERVICEFILE = $svc
```

Connect with:

```powershell
psql "service=et_audit"
```

Write curl config files as needed (examples are given in section 7):

```powershell
$curlCfg = Join-Path $auditTmp 'curl-et.cfg'
# content written locally with WriteAllText and icacls as shown in section 7
curl --config $curlCfg
```

Clean up at the end of the procedure:

```powershell
Remove-Item -Recurse -Force $auditTmp
Remove-Item Env:PGSERVICEFILE -ErrorAction SilentlyContinue
```

### 0.3 psql availability on Windows

You need a PostgreSQL client (`psql`) that can open two long-lived, independent connections. If it is not installed on Windows, use WSL or Git Bash with a Linux `psql` and the same service file concept (`PGSERVICEFILE` works there too). Do **not** substitute the Supabase SQL Editor for the writer sessions: it cannot provide the two independent open transactions required by H1.

---

## 1. One-time sentinel setup — disposable project only

Create a **new** table used only as a guard. This does not modify any application table. If a table with this name already exists with a different shape, drop that table manually first; it is not part of the application schema.

Run once, as `postgres`, on the disposable project only:

```sql
\set ON_ERROR_STOP on

create table if not exists public.et_disposable_guard (
  label boolean primary key default true check (label),
  project_ref text not null,
  token text not null
);

delete from public.et_disposable_guard;

insert into public.et_disposable_guard (label, project_ref, token)
values (true, '<the same project ref you confirmed locally>', '<the same locally chosen token>');

select project_ref, token from public.et_disposable_guard;
```

The values must match `ET_PROJECT_REF` and `ET_GUARD_TOKEN` in your local secret file. Do not proceed unless exactly one row is returned and both values match.

### 1.1 Record baseline counts

Before any setup or test statement, run and record these three numbers locally:

```sql
select (select count(*) from public.planned_sessions) as baseline_plans,
       (select count(*) from public.activities) as baseline_activities,
       (select count(*) from public.study_sessions) as baseline_sessions;
```

Section 8 requires these exact values to be restored after cleanup.

---

## 2. Fail-closed guard — run at the start of every script and writer session

This guard replaces any reliance on `current_database()`. It aborts before setup, reset, test, or cleanup statements if the sentinel table, project ref, or token is missing or wrong.

For psql invocations, pass the locally chosen identifiers with `-v`:

```powershell
psql "service=et_audit" -v ON_ERROR_STOP=1 `
  -v project_ref="$env:ET_PROJECT_REF" `
  -v guard_token="$env:ET_GUARD_TOKEN" `
  -f .\guard-and-setup.sql
```

Guard SQL (copy at the very top of setup, reset, cleanup, and each writer session):

```sql
\set ON_ERROR_STOP on

select 1 / case
  when to_regclass('public.et_disposable_guard') is not null
   and (select count(*) from public.et_disposable_guard) = 1
   and exists (
     select 1 from public.et_disposable_guard
      where project_ref = :'project_ref'
        and token = :'guard_token'
   )
  then 1 else 0 end as disposable_guard_ok;
```

A `division by zero` error means the guard failed. With `ON_ERROR_STOP=1`, psql exits immediately. **Do not continue.**

---

## 3. Setup — run once as `postgres`

Setup must prove there is exactly one workspace with exactly two members, and that those two users share that workspace.

```sql
\set ON_ERROR_STOP on

-- Guard from section 2 must have run successfully.

begin;

drop table if exists public.et_audit_context;

create table public.et_audit_context (
  id boolean primary key default true check (id),
  user_a uuid not null,
  user_b uuid not null,
  workspace_id uuid not null
);

-- Exactly one workspace, exactly two members.
insert into public.et_audit_context (user_a, user_b, workspace_id)
select min(user_id), max(user_id), workspace_id
from public.workspace_members
group by workspace_id
having count(*) = 2;

select 1 / case
  when (select count(*) from public.et_audit_context) = 1
   and (select count(*) from (
          select workspace_id from public.workspace_members group by workspace_id
        )) = 1
  then 1 else 0 end as workspace_guard_ok;

-- Verify the chosen users share that workspace, using auth.uid() semantics.
do $$
declare
  v_a uuid;
  v_b uuid;
begin
  select user_a, user_b into v_a, v_b from public.et_audit_context;
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  if not public.shares_workspace_with(v_b) then
    raise exception 'SETUP FAIL: chosen users do not share a workspace';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

do $$
declare
  v_a uuid;
  v_b uuid;
begin
  select user_a, user_b into v_a, v_b from public.et_audit_context;

  if v_a is null or v_b is null or v_a = v_b then
    raise exception 'SETUP FAIL: could not identify two distinct workspace members';
  end if;

  if exists (
    select 1 from public.planned_sessions
    where id in (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    )
  ) then
    raise exception 'SETUP FAIL: audit plan IDs already exist; run cleanup first';
  end if;

  if exists (
    select 1 from public.study_sessions
    where user_id in (v_a, v_b) and saved_at is null
  ) then
    raise exception 'SETUP FAIL: an unresolved study session exists for a test user; abort';
  end if;
end $$;

insert into public.planned_sessions
  (id, user_id, skill, title, duration_minutes, planned_date, completed)
select v.id, (select user_a from public.et_audit_context), 'reading', v.title, 45, current_date, false
from (values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'AUDIT-H1-1-manual-manual'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, 'AUDIT-H1-2-save-yes-manual'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid, 'AUDIT-H1-3-save-no-manual'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid, 'AUDIT-H1-2R-manual-first'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid, 'AUDIT-H1-3R-manual-first')
) as v(id, title);

commit;
```

Confirm exactly five unlogged rows with audit titles.

### Reset helper — run before each scenario

The guard from section 2 must have run. All writer sessions must have committed or rolled back.

```sql
\set ON_ERROR_STOP on

begin;

select 1 / case
  when to_regclass('public.et_audit_context') is not null
   and (select count(*) from public.et_audit_context) = 1
  then 1 else 0 end as context_guard_ok;

delete from public.activities
 where planned_session_id in (
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
 )
 and title like 'AUDIT-H1-%';

delete from public.study_sessions
 where planned_session_id in (
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
 )
 and (title is null or title like 'AUDIT-H1-%');

delete from public.planned_sessions
 where id in (
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
 )
 and title like 'AUDIT-H1-%';

insert into public.planned_sessions
  (id, user_id, skill, title, duration_minutes, planned_date, completed)
select v.id, (select user_a from public.et_audit_context), 'reading', v.title, 45, current_date, false
from (values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'AUDIT-H1-1-manual-manual'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, 'AUDIT-H1-2-save-yes-manual'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid, 'AUDIT-H1-3-save-no-manual'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid, 'AUDIT-H1-2R-manual-first'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid, 'AUDIT-H1-3R-manual-first')
) as v(id, title);

commit;
```

If any delete affects a row with an unexpected title, the `title like` predicate will not delete it and the subsequent plan insert will fail on the fixed ID. Stop and investigate; do not remove the row by guesswork.

---

## 4. H1 writer sessions — two independent psql connections

Open two writer terminals and one verifier terminal:

```powershell
psql "service=et_audit" -v ON_ERROR_STOP=1 `
  -v project_ref="$env:ET_PROJECT_REF" `
  -v guard_token="$env:ET_GUARD_TOKEN"
```

Repeat for Terminal 2 and Terminal 3.

### Writer preamble (Terminal 1 and Terminal 2)

Run the guard first with `ON_ERROR_STOP=1`; then disable it so psql stays connected after expected SQL errors, and set transaction-scoped timeouts:

```sql
-- Guard from section 2 here; ensure it returns disposable_guard_ok = 1.

\set ON_ERROR_STOP off

begin;
set local lock_timeout = '2min';
set local statement_timeout = '5min';

select user_a as uid_a, user_b as uid_b
from public.et_audit_context \gset

set local request.jwt.claim.sub = :'uid_a';
set local role authenticated;
```

`ON_ERROR_STOP=1` remains in force for setup, reset, and cleanup. Writer sessions use `OFF` only because expected errors must leave the connection alive so `rollback;` can be run.

### Timeout classification and mandatory rollback

- If either writer reports `canceling statement due to lock timeout` or `statement timeout`, that run is **FAILED/INCONCLUSIVE**, not PASS.
- Immediately run `rollback;` in **both** writer sessions, even in the session that did not time out.
- Do not infer correctness from a timeout. Re-run only after confirming no other transaction is holding the lock; do not increase timeouts merely to force a PASS.

---

## 5. H1 scenarios — five scenarios

There are **five** scenarios: 1, 2a, 2b, 3a, and 3b.

### Scenario 1 — Manual Log vs Manual Log

Plan: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`. Run the reset helper first.

Writer preamble in both terminals, then:

**Terminal 1:**

```sql
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values (:'uid_a', 'reading', 'AUDIT-H1-1-manual-A', 30, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
```

**Terminal 2:**

```sql
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values (:'uid_a', 'reading', 'AUDIT-H1-1-manual-B', 30, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
```

Expected: Terminal 2 blocks until Terminal 1 commits.

**Terminal 1:** `commit;`
**Terminal 2:** expect `ERROR: This planned session has already been logged.`, then `rollback;`

Verifier (Terminal 3):

```sql
select p.logged_at is not null as logged,
       p.completed,
       (select count(*) from public.activities a where a.planned_session_id = p.id) as activity_count
from public.planned_sessions p
where p.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
```

PASS: Terminal 2 blocked, error text matches, `logged = true`, `completed = true`, `activity_count = 1`.

### Scenario 2a — Save Yes commits first

Plan: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`. Run the reset helper first.

**Terminal 1:**

```sql
select id as sid from public.study_session_start('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') \gset
select public.study_session_stop(:'sid');
select public.study_session_save(:'sid', 'AUDIT-H1-2-yes', 'reading', current_date, 30, true);
```

**Terminal 2:**

```sql
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values (:'uid_a', 'reading', 'AUDIT-H1-2-manual', 30, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
```

Expected: Terminal 2 blocks until Terminal 1 commits.

**Terminal 1:** `commit;`
**Terminal 2:** expect `ERROR: This planned session has already been logged.`, then `rollback;`

Verifier:

```sql
select p.logged_at is not null as logged,
       p.completed,
       (select count(*) from public.activities a where a.planned_session_id = p.id) as activity_count,
       (select count(*) from public.study_sessions s
         where s.planned_session_id = p.id and s.saved_at is not null) as saved_sessions
from public.planned_sessions p
where p.id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

select duration_minutes, activity_date from public.activities
where planned_session_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

select duration_seconds, duration_minutes from public.study_sessions
where planned_session_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
```

PASS: `logged = true`, `completed = true`, `activity_count = 1`, `saved_sessions = 1`, activity minutes `30`, session seconds `1800`, session minutes `30`.

### Scenario 2b — Manual Log commits first

Plan: `dddddddd-dddd-4ddd-8ddd-dddddddddddd`. Run the reset helper first.

**Terminal 2 first:**

```sql
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values (:'uid_a', 'reading', 'AUDIT-H1-2R-manual', 30, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
```

**Terminal 1:**

```sql
select id as sid from public.study_session_start('dddddddd-dddd-4ddd-8ddd-dddddddddddd') \gset
select public.study_session_stop(:'sid');
select public.study_session_save(:'sid', 'AUDIT-H1-2R-yes', 'reading', current_date, 30, true);
```

Expected: the save blocks until Terminal 2 commits.

**Terminal 2:** `commit;`
**Terminal 1:** expect `ERROR: This planned session has already been logged or is no longer available.`, then `rollback;`

Verifier:

```sql
select p.logged_at is not null as logged,
       p.completed,
       (select count(*) from public.activities a where a.planned_session_id = p.id) as activity_count,
       (select count(*) from public.study_sessions s where s.planned_session_id = p.id) as session_count
from public.planned_sessions p
where p.id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
```

PASS: `logged = true`, `completed = true`, `activity_count = 1`, `session_count = 0`.

### Scenario 3a — Save No commits first

Plan: `cccccccc-cccc-4ccc-8ccc-cccccccccccc`. Run the reset helper first.

**Terminal 1:**

```sql
select id as sid from public.study_session_start('cccccccc-cccc-4ccc-8ccc-cccccccccccc') \gset
select public.study_session_stop(:'sid');
select public.study_session_save(:'sid', 'AUDIT-H1-3-no', 'reading', current_date, 32, false);
```

**Terminal 2:**

```sql
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values (:'uid_a', 'reading', 'AUDIT-H1-3-manual', 30, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
```

Expected: Terminal 2 blocks until Terminal 1 commits, then succeeds because Save No left `logged_at` NULL.

**Terminal 1:** `commit;`
**Terminal 2:** `commit;`

Verifier:

```sql
select p.logged_at is not null as logged,
       p.completed,
       (select count(*) from public.activities a where a.planned_session_id = p.id) as activity_count,
       (select sum(duration_minutes) from public.activities a where a.planned_session_id = p.id) as total_minutes
from public.planned_sessions p
where p.id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
```

PASS: `logged = true`, `completed = true`, `activity_count = 2`, `total_minutes = 62`.

### Scenario 3b — Manual Log commits first

Plan: `eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee`. Run the reset helper first.

**Terminal 2 first:**

```sql
insert into public.activities (user_id, skill, title, duration_minutes, planned_session_id)
values (:'uid_a', 'reading', 'AUDIT-H1-3R-manual', 30, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
```

**Terminal 1:**

```sql
select id as sid from public.study_session_start('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') \gset
select public.study_session_stop(:'sid');
select public.study_session_save(:'sid', 'AUDIT-H1-3R-no', 'reading', current_date, 32, false);
```

Expected: the save blocks until Terminal 2 commits, then fails.

**Terminal 2:** `commit;`
**Terminal 1:** expect `ERROR: This planned session has already been logged or is no longer available.`, then `rollback;`

Verifier:

```sql
select p.logged_at is not null as logged,
       p.completed,
       (select count(*) from public.activities a where a.planned_session_id = p.id) as activity_count
from public.planned_sessions p
where p.id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
```

PASS: `logged = true`, `completed = true`, `activity_count = 1`.

### H1 decision

All **five** scenarios must match their PASS criteria. Any FAIL or timeout means H1 remains open. Do not restore the unique planned-session index as a workaround; it forbids the required multiple Activities per plan.

---

## 6. Required database checks before H2

In a psql session as `postgres`:

```sql
select n.nspname as schema, p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname = 'set_config';
```

Expected: exactly one row in `pg_catalog`. Any row in `public` or another exposed schema is a FAIL.

Confirm in Supabase Dashboard → Project Settings → API → PostgREST that **Exposed schemas** does not include `pg_catalog`.

---

## 7. H2 — PostgREST exposure of `set_config`

Credentials stay in curl config files with restrictive ACLs. Create one config per request.

### 7.1 Preflight — known-granted RPC

Create `$auditTmp\curl-preflight.cfg` locally:

```powershell
$cfg = Join-Path $auditTmp 'curl-preflight.cfg'
$cfgText = @"
request = "POST"
url = "$env:SUPABASE_URL/rest/v1/rpc/study_server_now"
header = "apikey: $env:SUPABASE_ANON_KEY"
header = "Authorization: Bearer $env:USER_ACCESS_TOKEN"
header = "Content-Type: application/json"
data = "{}"
output = "$auditTmp\preflight.body"
write-out = "%{http_code}\n"
"@
[System.IO.File]::WriteAllText($cfg, $cfgText, (New-Object System.Text.UTF8Encoding($false)))
icacls $cfg /inheritance:r /grant:r $acl | Out-Null
curl --config $cfg
Get-Content "$auditTmp\preflight.body"
```

**INCONCLUSIVE — never PASS** unless this returns HTTP 200. An invalid/expired token or wrong URL invalidates all H2 results.

### 7.2 `set_config` requests

Repeat for both roles and both `is_local` values. Build each config locally; example for authenticated + `is_local=true`:

```powershell
$cfg = Join-Path $auditTmp 'curl-set-config-auth-local.cfg'
$cfgText = @"
request = "POST"
url = "$env:SUPABASE_URL/rest/v1/rpc/set_config"
header = "apikey: $env:SUPABASE_ANON_KEY"
header = "Authorization: Bearer $env:USER_ACCESS_TOKEN"
header = "Content-Type: application/json"
data = "{\"setting\":\"et.internal_study_no_claim\",\"value\":\"on\",\"is_local\":true}"
output = "$auditTmp\set-config-auth-local.body"
write-out = "%{http_code}\n"
"@
[System.IO.File]::WriteAllText($cfg, $cfgText, (New-Object System.Text.UTF8Encoding($false)))
icacls $cfg /inheritance:r /grant:r $acl | Out-Null
curl --config $cfg
Get-Content "$auditTmp\set-config-auth-local.body"
```

Use these four variants:

| Variant | Authorization header | Body `is_local` |
|---|---|---|
| authenticated, local | `Bearer $env:USER_ACCESS_TOKEN` | `true` |
| authenticated, session | `Bearer $env:USER_ACCESS_TOKEN` | `false` |
| anonymous, local | `Bearer $env:SUPABASE_ANON_KEY` | `true` |
| anonymous, session | `Bearer $env:SUPABASE_ANON_KEY` | `false` |

Also repeat for settings `et.internal_study_save` and `et.internal_log_claim` if any `set_config` request returns 200.

### 7.3 H2 classification

| Observed result | Classification |
|---|---|
| Preflight not HTTP 200 | **INCONCLUSIVE** — do not evaluate H2 |
| HTTP 404 / `PGRST202` / schema-cache message such as `Could not find the function public.set_config in the schema cache` | **PASS — not exposed**; report status and body separately |
| HTTP 401 / 403 | **PASS — exposed but denied to that role**; report separately from not-exposed |
| HTTP 200 with body `"on"` for any variant | **FAIL — callable** |
| HTTP 5xx or unexpected body | **INCONCLUSIVE** — investigate |

Both 404/PGRST202 and 401/403 satisfy the access-control condition, but they are different findings and must be recorded separately.

---

## 8. Final cleanup — run as `postgres`

The guard from section 2 must run successfully first. All writer sessions must have committed or rolled back.

```sql
\set ON_ERROR_STOP on

begin;

select 1 / case
  when to_regclass('public.et_audit_context') is not null
   and (select count(*) from public.et_audit_context) = 1
   and exists (
     select 1 from public.et_audit_context c
     where c.user_a in (select user_id from public.workspace_members where workspace_id = c.workspace_id)
       and c.user_b in (select user_id from public.workspace_members where workspace_id = c.workspace_id)
       and c.user_a <> c.user_b
   )
  then 1 else 0 end as cleanup_context_guard_ok;

select 1 / case
  when not exists (
    select 1 from public.planned_sessions
    where id in (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    )
    and title not like 'AUDIT-H1-%'
  )
  and not exists (
    select 1 from public.activities
    where planned_session_id in (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    )
    and title not like 'AUDIT-H1-%'
  )
  and not exists (
    select 1 from public.study_sessions
    where planned_session_id in (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    )
    and title is not null
    and title not like 'AUDIT-H1-%'
  )
  then 1 else 0 end as cleanup_title_guard_ok;

delete from public.activities
 where planned_session_id in (
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
 )
 and title like 'AUDIT-H1-%';

delete from public.study_sessions
 where planned_session_id in (
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
 )
 and (title is null or title like 'AUDIT-H1-%');

delete from public.planned_sessions
 where id in (
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
 )
 and title like 'AUDIT-H1-%';

drop table if exists public.et_audit_context;

commit;
```

If either guard errors, abort; do not delete anything. Only `public.et_audit_context` is dropped, and only rows positively identified by fixed IDs plus the `AUDIT-H1-%` title prefix are deleted.

Verify restoration of the baseline counts recorded before setup, then remove local config files as shown in section 0.2.

---

## 9. Recording results

For each gate, record: guard result, exact command, HTTP status/body or SQL error, blocking behavior, verification values, and PASS / FAIL / INCONCLUSIVE with timestamp and confirmed project ref.

Do **not** mark H1 or H2 PASS based on code inspection or unit tests. Only the live observations described here count.

**A PASS on all five H1 scenarios and all H2 variants is required before production deployment is considered. This document does not authorize deployment.**
