-- English Together MVP — at most one unredeemed invitation per workspace.
-- Apply AFTER 0010_reconcile_plan_on_activity_delete.sql.
--
-- PREPARED, NOT APPLIED: this repository change does not apply any migration
-- or modify Production data. Apply only through the normal approved release
-- process, on a disposable project first.
--
-- Rationale: 0001's create_invitation() deletes unused invitations and then
-- inserts a fresh code. Two concurrent calls can both pass the unlocked member
-- count and leave two usable codes for the same workspace. redeem_invitation()
-- locks the invitation it redeems, but two DIFFERENT codes can be redeemed
-- concurrently; both callers can then see count = 1 and create a third member,
-- breaking the two-member invariant that RLS and partner selection rely on.
--
-- A partial unique index closes that path without rewriting either function:
-- there can be only one unused invitation per workspace at a time, and the
-- existing FOR UPDATE lock on that invitation serializes its redemption.
-- The two-member trigger in 0001 remains the second line of defence.
--
-- Test note: two concurrent create_invitation() calls can both return a code
-- (the second deletes the first caller's unused row before inserting its own),
-- but only one unredeemed code remains in the workspace. That is a copy/UX
-- quirk, not a three-member race; the index does not serialize the calls.
--
-- No existing row is read, rewritten or deleted. If a project already has
-- duplicate unused invitations, index creation fails by design: review those
-- rows manually before retrying rather than silently dropping an invitation.

create unique index if not exists invitations_one_active_per_workspace
  on public.invitations (workspace_id)
  where used_at is null;

notify pgrst, 'reload schema';
