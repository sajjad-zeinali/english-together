import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { useNavigate } from 'react-router-dom';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import type { Profile } from '../types/database';
import { useToast } from './ToastContext';

interface SessionValue {
  session: Session | null;
  profile: Profile | null;
  workspaceId: string | null;
  partner: Profile | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [partner, setPartner] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const navigate = useNavigate();
  const { showToast } = useToast();

  const loadUserData = useCallback(
    async (userId: string) => {
      setLoading(true);
      try {
        const { data: profileRow, error: profileError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();
        if (profileError) throw profileError;
        setProfile(profileRow ?? null);

        if (!profileRow) {
          setWorkspaceId(null);
          setPartner(null);
          return;
        }

        const { data: membership, error: membershipError } = await supabase
          .from('workspace_members')
          .select('workspace_id')
          .eq('user_id', userId)
          .maybeSingle();
        if (membershipError) throw membershipError;

        if (!membership) {
          setWorkspaceId(null);
          setPartner(null);
          return;
        }

        setWorkspaceId(membership.workspace_id);
        const { data: members, error: membersError } = await supabase
          .from('workspace_members')
          .select('user_id')
          .eq('workspace_id', membership.workspace_id);
        if (membersError) throw membersError;

        const otherIds = (members ?? []).map((m) => m.user_id).filter((id) => id !== userId);
        if (otherIds.length === 0) {
          setPartner(null);
          return;
        }

        const { data: partnerRows, error: partnerError } = await supabase
          .from('profiles')
          .select('*')
          .in('id', otherIds);
        if (partnerError) throw partnerError;
        setPartner(partnerRows?.[0] ?? null);
      } catch (error) {
        showToast(friendlyMessage(error), 'error');
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let active = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (data.session) void loadUserData(data.session.user.id);
      else setLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);

      if (event === 'PASSWORD_RECOVERY') {
        navigate('/update-password');
        if (nextSession) void loadUserData(nextSession.user.id);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        if (nextSession) void loadUserData(nextSession.user.id);
        return;
      }
      if (event === 'SIGNED_OUT') {
        setProfile(null);
        setWorkspaceId(null);
        setPartner(null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [loadUserData, navigate]);

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) await loadUserData(data.session.user.id);
  }, [loadUserData]);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      showToast(friendlyMessage(error), 'error');
      return;
    }
    setSession(null);
    setProfile(null);
    setWorkspaceId(null);
    setPartner(null);
    navigate('/login', { replace: true });
  }, [navigate, showToast]);

  const value = useMemo(
    () => ({ session, profile, workspaceId, partner, loading, refresh, signOut }),
    [session, profile, workspaceId, partner, loading, refresh, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
