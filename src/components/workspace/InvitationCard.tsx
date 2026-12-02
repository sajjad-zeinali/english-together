import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { supabase } from '../../lib/supabase';
import { friendlyMessage } from '../../lib/errors';
import { formatDateTime } from '../../lib/dates';
import { isInvitationExpired, isValidInvitationCode } from '../../lib/invitation';
import { copyText } from '../../lib/clipboard';
import { CREATE_INVITATION_RPC, invitationCodeFromRpc } from '../../lib/workspace';
import type { Invitation } from '../../types/database';
import { Button } from '../ui/Button';
import { Card, CardTitle } from '../ui/Card';
import { CopyIcon, PlusIcon } from '../ui/Icons';

type ActiveInvitation = { code: Invitation['code']; expires_at: string | null };

/** Invitation management for a workspace that does not yet have two members. */
export function InvitationCard() {
  const { session, workspaceId } = useSession();
  const { showToast } = useToast();
  const [invitation, setInvitation] = useState<ActiveInvitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);

  const fetchActiveInvitation = useCallback(async (): Promise<ActiveInvitation | null> => {
    if (!workspaceId) return null;
    // RLS permits members to read their workspace's invitations.
    const { data, error: queryError } = await supabase
      .from('invitations')
      .select('code, expires_at')
      .eq('workspace_id', workspaceId)
      .is('used_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (queryError) throw queryError;
    return data ? { code: data.code, expires_at: data.expires_at } : null;
  }, [workspaceId]);

  useEffect(() => {
    if (!workspaceId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchActiveInvitation()
      .then((row) => {
        if (!active) return;
        setInvitation(row);
        setError('');
      })
      .catch((cause) => {
        if (active) setError(friendlyMessage(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchActiveInvitation, workspaceId]);

  const generate = async () => {
    if (submitting.current || !session || !workspaceId) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc(CREATE_INVITATION_RPC);
      if (rpcError) throw rpcError;
      const code = invitationCodeFromRpc(data);
      if (!code || !isValidInvitationCode(code)) {
        throw new Error('We couldn\'t create an invitation code. Please try again.');
      }
      showToast('Invitation code created.', 'success');

      try {
        const row = await fetchActiveInvitation();
        setInvitation({ code, expires_at: row?.expires_at ?? null });
      } catch {
        // The code is still valid; simply show it without a precise expiry time.
        setInvitation({ code, expires_at: null });
      }
    } catch (cause) {
      const message = friendlyMessage(cause);
      setError(message);
      showToast(message, 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!invitation) return;
    const ok = await copyText(invitation.code);
    showToast(ok ? 'Code copied.' : 'Could not copy the code.', ok ? 'success' : 'error');
  };

  return (
    <Card className="border-dashed bg-slate-50/50 dark:bg-slate-900/40">
      <CardTitle>Invite your partner</CardTitle>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        Share a single-use code so the other person can sign in and choose{' '}
        <span className="font-medium text-slate-600 dark:text-slate-300">Join with a code</span>.
        Codes expire after 7 days.
      </p>

      {error && (
        <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Checking invitation…</p>
      ) : invitation ? (
        <div className="mt-4 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Invitation code
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded bg-slate-100 px-3 py-2 text-lg font-semibold tracking-widest text-slate-900 dark:bg-slate-800 dark:text-slate-100">
              {invitation.code}
            </code>
            <Button variant="secondary" size="sm" onClick={() => void copy()}>
              <CopyIcon className="h-4 w-4" />
              Copy
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {isInvitationExpired(invitation.expires_at)
              ? 'This code has expired. Generate a new one.'
              : invitation.expires_at
                ? `Expires ${formatDateTime(invitation.expires_at)}.`
                : 'Expires 7 days after it was created.'}
          </p>
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          No active invitation code yet.
        </p>
      )}

      <div className="mt-4">
        <Button variant={invitation ? 'secondary' : 'primary'} size="sm" onClick={() => void generate()} loading={busy}>
          <PlusIcon className="h-4 w-4" />
          {invitation ? 'Generate a new code' : 'Generate Invite Code'}
        </Button>
      </div>
    </Card>
  );
}
