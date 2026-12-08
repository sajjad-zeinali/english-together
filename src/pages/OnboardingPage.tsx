import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { copyText } from '../lib/clipboard';
import { isValidInvitationCode, normalizeInvitationCode } from '../lib/invitation';
import {
  CREATE_INVITATION_RPC,
  CREATE_WORKSPACE_RPC,
  REDEEM_INVITATION_RPC,
  createWorkspaceArgs,
  invitationCodeFromRpc,
  redeemInvitationArgs,
  workspaceIdFromRpc,
} from '../lib/workspace';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field, inputClass } from '../components/ui/Field';
import { CopyIcon } from '../components/ui/Icons';

export function OnboardingPage({ initialMode = 'create' }: { initialMode?: 'create' | 'join' }) {
  const [mode, setMode] = useState<'create' | 'join'>(initialMode);
  const [workspaceName, setWorkspaceName] = useState('English Together');
  const [code, setCode] = useState('');
  const [createdCode, setCreatedCode] = useState('');
  const [workspaceCreated, setWorkspaceCreated] = useState(false);
  const [confirmationError, setConfirmationError] = useState('');
  const [inlineError, setInlineError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const { session, refresh, signOut } = useSession();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setInlineError('');
    setConfirmationError('');
    try {
      if (!session) {
        setInlineError('Your session is no longer available. Please sign in again.');
        return;
      }

      const { data, error } = await supabase.rpc(
        CREATE_WORKSPACE_RPC,
        createWorkspaceArgs(workspaceName),
      );
      if (error) throw error;
      if (!workspaceIdFromRpc(data)) {
        throw new Error('We couldn\'t create your workspace. Please try again.');
      }

      setWorkspaceCreated(true);
      showToast('Workspace created.', 'success');

      // Wait for membership to be confirmed before leaving onboarding.
      const snapshot = await refresh();
      if (!snapshot?.workspaceId) {
        setConfirmationError(
          'Your workspace was created, but we could not confirm your membership. Please check again.',
        );
        return;
      }

      try {
        const { data: invitation, error: invitationError } = await supabase.rpc(
          CREATE_INVITATION_RPC,
        );
        if (invitationError) throw invitationError;
        const generatedCode = invitationCodeFromRpc(invitation);
        if (generatedCode) setCreatedCode(generatedCode);
      } catch (error) {
        showToast(friendlyMessage(error), 'error');
      }
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const checkAgain = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const snapshot = await refresh();
      if (snapshot?.workspaceId) {
        setConfirmationError('');
        navigate('/', { replace: true });
      } else {
        setConfirmationError('We still could not confirm your workspace. Check again in a moment.');
      }
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const join = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    setInlineError('');
    if (!isValidInvitationCode(code)) {
      setInlineError('Enter the 12-character invitation code.');
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc(
        REDEEM_INVITATION_RPC,
        redeemInvitationArgs(code),
      );
      if (error) throw error;
      if (!workspaceIdFromRpc(data)) {
        throw new Error('We couldn\'t confirm the workspace. Please try again.');
      }
      const snapshot = await refresh();
      if (!snapshot?.workspaceId) {
        throw new Error('We couldn\'t confirm your workspace. Please try again.');
      }
      showToast('You joined the workspace.', 'success');
      navigate('/', { replace: true });
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="et-auth-bg flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              ET
            </span>
            <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              English Together
            </span>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            Log out
          </Button>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Supabase is not configured yet. See README.md for setup instructions.
          </div>
        )}

        <Card className="et-rise p-6 sm:p-7">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
            Getting started
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Set up your shared space
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            One of you creates a workspace; the other joins with an invitation code.
          </p>

          {workspaceCreated ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-lg bg-emerald-50 p-4 dark:bg-emerald-950">
                <p className="text-sm font-medium text-emerald-900 dark:text-emerald-100">
                  Your workspace is ready.
                </p>
                {createdCode ? (
                  <>
                    <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-200">
                      Share this single-use code with the other person. It expires after 7 days.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <code className="rounded bg-white px-3 py-2 text-lg font-semibold tracking-widest text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                        {createdCode}
                      </code>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const ok = await copyText(createdCode);
                          showToast(ok ? 'Code copied.' : 'Could not copy the code.', ok ? 'success' : 'error');
                        }}
                      >
                        <CopyIcon className="h-4 w-4" />
                        Copy
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-200">
                    You can continue now. An invitation code could not be generated; you can try again later.
                  </p>
                )}
              </div>

              {confirmationError && (
                <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  {confirmationError}
                </div>
              )}

              <Button
                variant={confirmationError ? 'secondary' : 'primary'}
                loading={busy}
                onClick={() => {
                  // Membership was already confirmed after the create RPC;
                  // only retry explicitly when that confirmation failed.
                  if (confirmationError) void checkAgain();
                  else navigate('/', { replace: true });
                }}
              >
                {confirmationError ? 'Check again' : 'Continue to dashboard'}
              </Button>
            </div>
          ) : (
            <>
              <div className="mt-5 flex gap-2 border-b border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  aria-pressed={mode === 'create'}
                  onClick={() => {
                    setMode('create');
                    setInlineError('');
                  }}
                  className={`border-b-2 px-3 py-2 text-sm font-medium transition-all duration-200 ${
                    mode === 'create'
                      ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                      : 'border-transparent text-slate-500'
                  }`}
                >
                  Create a workspace
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'join'}
                  onClick={() => {
                    setMode('join');
                    setInlineError('');
                  }}
                  className={`border-b-2 px-3 py-2 text-sm font-medium transition-all duration-200 ${
                    mode === 'join'
                      ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                      : 'border-transparent text-slate-500'
                  }`}
                >
                  Join with a code
                </button>
              </div>

              {inlineError && (
                <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100">
                  {inlineError}
                </p>
              )}

              {mode === 'create' ? (
                <form key="create" onSubmit={(event) => void create(event)} className="et-fade-in mt-5 space-y-4">
                  <Field label="Workspace name" htmlFor="workspace-name">
                    <input
                      id="workspace-name"
                      type="text"
                      maxLength={80}
                      className={inputClass}
                      value={workspaceName}
                      onChange={(event) => setWorkspaceName(event.target.value)}
                    />
                  </Field>
                  <Button type="submit" loading={busy}>
                    Create workspace
                  </Button>
                </form>
              ) : (
                <form key="join" onSubmit={(event) => void join(event)} className="et-fade-in mt-5 space-y-4">
                  <Field
                    label="Invitation code"
                    htmlFor="invite-code"
                    hint="Ask the other person for the code they received."
                  >
                    <input
                      id="invite-code"
                      type="text"
                      autoCapitalize="characters"
                      maxLength={12}
                      className={`${inputClass} uppercase tracking-widest`}
                      value={code}
                      onChange={(event) =>
                        setCode(normalizeInvitationCode(event.target.value))
                      }
                      placeholder="0123456789AB"
                    />
                  </Field>
                  <Button type="submit" loading={busy}>
                    Join workspace
                  </Button>
                </form>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
