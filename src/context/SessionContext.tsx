import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { useNavigate } from 'react-router-dom';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { clearAuthUrlParameters, readAuthUrlProblem } from '../lib/authCallback';
import { decideAuthEvent, isStaleRequest } from '../lib/authEvents';
import { decideInitialSession } from '../lib/authInit';
import {
  ENSURE_PROFILE_RPC,
  needsProfileRepair,
  profileFromRpc,
  resolveProfile,
} from '../lib/profileRecovery';
import type { Profile } from '../types/database';
import { useToast } from './ToastContext';

export interface AuthSnapshot {
  userId: string;
  profile: Profile | null;
  workspaceId: string | null;
}

interface SessionValue {
  session: Session | null;
  profile: Profile | null;
  workspaceId: string | null;
  partner: Profile | null;
  loading: boolean;
  initError: string | null;
  refresh: () => Promise<AuthSnapshot | null>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [partner, setPartner] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [initError, setInitError] = useState<string | null>(null);
  const loadSequence = useRef(0);
  const pendingLoad = useRef<{ userId: string; promise: Promise<AuthSnapshot> } | null>(null);
  const loadedUserIdRef = useRef<string | null>(null);
  const navigate = useNavigate();
  // useNavigate changes identity on route changes with HashRouter. Keeping it in
  // a ref prevents the auth subscription from being recreated on navigation.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const { showToast } = useToast();

  const clearSessionState = useCallback(() => {
    // Invalidates any in-flight request from a previous user.
    loadSequence.current += 1;
    pendingLoad.current = null;
    loadedUserIdRef.current = null;
    setSession(null);
    setProfile(null);
    setWorkspaceId(null);
    setPartner(null);
    setLoading(false);
    setInitError(null);
  }, []);

  const fetchUserData = useCallback(
    async (userId: string): Promise<AuthSnapshot> => {
      const sequence = ++loadSequence.current;
      setLoading(true);
      setInitError(null);
      try {
        const { data: profileRow, error: profileError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();
        if (profileError) throw profileError;

        let profileValue = resolveProfile(profileRow ?? null, null);

        // An account created before the profiles trigger existed can still be
        // authenticated with no profile row. Repair it server-side and idempotently.
        if (needsProfileRepair(profileValue)) {
          const { data: repaired, error: repairError } = await supabase.rpc(ENSURE_PROFILE_RPC);
          if (repairError) throw repairError;
          profileValue = resolveProfile(profileRow ?? null, profileFromRpc(repaired));
          if (!profileValue) {
            throw new Error('We could not restore your profile. Please try again.');
          }
        }

        if (!isStaleRequest(sequence, loadSequence.current)) setProfile(profileValue);

        let workspaceValue: string | null = null;
        if (profileValue) {
          const { data: membership, error: membershipError } = await supabase
            .from('workspace_members')
            .select('workspace_id')
            .eq('user_id', userId)
            .maybeSingle();
          if (membershipError) throw membershipError;
          workspaceValue = membership?.workspace_id ?? null;
          if (!isStaleRequest(sequence, loadSequence.current)) setWorkspaceId(workspaceValue);

          let partnerValue: Profile | null = null;
          if (workspaceValue) {
            const { data: members, error: membersError } = await supabase
              .from('workspace_members')
              .select('user_id')
              .eq('workspace_id', workspaceValue);
            if (membersError) throw membersError;

            const otherIds = (members ?? [])
              .map((member) => member.user_id)
              .filter((id) => id !== userId);
            if (otherIds.length > 0) {
              const { data: partnerRows, error: partnerError } = await supabase
                .from('profiles')
                .select('*')
                .in('id', otherIds);
              if (partnerError) throw partnerError;
              partnerValue = partnerRows?.[0] ?? null;
            }
          }
          if (!isStaleRequest(sequence, loadSequence.current)) setPartner(partnerValue);
        } else if (!isStaleRequest(sequence, loadSequence.current)) {
          setWorkspaceId(null);
          setPartner(null);
        }

        if (!isStaleRequest(sequence, loadSequence.current)) loadedUserIdRef.current = userId;
        return { userId, profile: profileValue, workspaceId: workspaceValue };
      } catch (error) {
        // Each caller reports the failure once (initError screen or a toast in
        // refresh()). Toasting here as well produces duplicate error surfaces.
        throw error;
      } finally {
        if (!isStaleRequest(sequence, loadSequence.current)) setLoading(false);
      }
    },
    [],
  );

  // Coalesce the getSession() and SIGNED_IN/USER_UPDATED calls into one request.
  const loadUserData = useCallback(
    (userId: string): Promise<AuthSnapshot> => {
      if (pendingLoad.current?.userId === userId) return pendingLoad.current.promise;
      const promise = fetchUserData(userId);
      pendingLoad.current = { userId, promise };
      void promise
        .catch(() => undefined)
        .finally(() => {
          if (pendingLoad.current?.promise === promise) pendingLoad.current = null;
        });
      return promise;
    },
    [fetchUserData],
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let active = true;
    const urlProblem = readAuthUrlProblem(window.location.search);
    if (urlProblem) {
      // The SDK does not remove these on an error redirect; leaving them in the
      // URL would replay the same failure on every reload.
      window.history.replaceState(
        window.history.state,
        '',
        clearAuthUrlParameters(window.location.href),
      );
      showToast(friendlyMessage(urlProblem), 'error');
    }

    void (async () => {
      try {
        const result = await supabase.auth.getSession();
        if (!active) return;

        const decision = decideInitialSession(
          { session: result.data.session ?? null, error: result.error },
          urlProblem,
        );
        if (decision.failure) setInitError(decision.failure);

        if (decision.session) {
          setSession(decision.session);
          try {
            await loadUserData(decision.session.user.id);
          } catch (error) {
            // A failed profile repair must end in a readable state, not a spinner.
            if (active) setInitError(friendlyMessage(error));
          }
        } else {
          setSession(null);
          setProfile(null);
          setWorkspaceId(null);
          setPartner(null);
          setLoading(false);
        }
      } catch (error) {
        if (!active) return;
        setInitError(friendlyMessage(error));
        setSession(null);
        setProfile(null);
        setWorkspaceId(null);
        setPartner(null);
        setLoading(false);
      }
    })();

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;

      const currentUserId = loadedUserIdRef.current ?? pendingLoad.current?.userId ?? null;
      const decision = decideAuthEvent(event, nextSession?.user.id ?? null, currentUserId);
      if (decision.ignore) return;

      if (decision.clearState) clearSessionState();
      if (decision.updateSession) setSession(nextSession ?? null);
      if (decision.navigateToUpdatePassword) {
        navigateRef.current('/update-password', { replace: true });
      }

      if (decision.reloadData && nextSession) {
        void loadUserData(nextSession.user.id).catch((error) => {
          if (active) setInitError(friendlyMessage(error));
        });
      }
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [clearSessionState, loadUserData, showToast]);

  const refresh = useCallback(async (): Promise<AuthSnapshot | null> => {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) showToast(friendlyMessage(error), 'error');
      const current = data.session ?? null;
      if (!current) {
        clearSessionState();
        return null;
      }
      const currentUserId = loadedUserIdRef.current ?? pendingLoad.current?.userId ?? null;
      if (currentUserId && current.user.id !== currentUserId) {
        clearSessionState();
      }
      setSession(current);
      return await loadUserData(current.user.id);
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
      setLoading(false);
      return null;
    }
  }, [clearSessionState, loadUserData, showToast]);

  const signOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        showToast(friendlyMessage(error), 'error');
        return;
      }
      clearSessionState();
      navigateRef.current('/login', { replace: true });
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    }
  }, [clearSessionState, showToast]);

  const value = useMemo(
    () => ({
      session,
      profile,
      workspaceId,
      partner,
      loading,
      initError,
      refresh,
      signOut,
    }),
    [session, profile, workspaceId, partner, loading, initError, refresh, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
