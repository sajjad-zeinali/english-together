import { describe, expect, it } from 'vitest';
import migrationText from '../../supabase/migrations/0010_reconcile_plan_on_activity_delete.sql?raw';

// Assertions about executable SQL ignore comments (which explain the removed GUCs).
const migration = migrationText.replace(/--.*$/gm, '');

/**
 * The behavioural regressions are covered by planReconciliation.test.ts and by
 * the disposable Postgres harness. These assertions keep the database-enforced
 * implementation from being weakened by a later migration edit.
 */
describe('activity-delete reconciliation migration', () => {
  it('records the completion decision on the Activity', () => {
    expect(migration).toContain(
      'add column if not exists marks_plan_completed boolean not null default false',
    );
    expect(migration).toContain('new.marks_plan_completed := true');
    expect(migration).toContain('new.marks_plan_completed := false');
  });

  it('fires a row-level trigger on Activity deletion', () => {
    expect(migration).toContain('after delete on public.activities');
    expect(migration).toContain(
      'for each row execute function public.reconcile_planned_session_after_activity_delete()',
    );
  });

  it('recomputes from remaining marked rows and scopes the update to the owner', () => {
    expect(migration).toContain('and a.marks_plan_completed');
    expect(migration).toContain('and p.user_id = old.user_id');
    expect(migration).toContain('logged_at = null');
    expect(migration).toContain('completed = false');
  });

  it('validates plan state from committed data, never from a client-settable GUC', () => {
    expect(migration).toContain('planned_sessions_logged_consistent');
    expect(migration).toContain('deferrable initially deferred');
    expect(migration).toContain('create constraint trigger planned_sessions_logged_consistent');
    expect(migration).toContain('after update of logged_at, completed');
    expect(migration).toContain('select p.logged_at, p.completed, p.user_id');
    expect(migration).toContain('drop function if exists public.protect_logged_plan()');
    expect(migration).not.toContain('set_config(');
    expect(migration).not.toContain('et.internal_reconcile');
    expect(migration).not.toContain('et.internal_log_claim');
    // The only remaining current_setting is the Study Room "No" path, which
    // never authorizes a change to protected planned_sessions state.
    expect(migration.match(/current_setting\([^)]*\)/g) ?? []).toEqual([
      "current_setting('et.internal_study_no_claim', true)",
    ]);
  });

  it('does not weaken RLS, grants or the study-session uniqueness guard', () => {
    expect(migration).not.toMatch(/create policy|grant (select|insert|update|delete)/i);
    expect(migration).not.toMatch(/drop index|drop constraint activities_|alter table public\.activities\s+drop/i);
  });
});
