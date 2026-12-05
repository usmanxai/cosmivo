'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Workspace } from '@cosmivo/types';
import { apiFetch } from '@/lib/api';
import { ensureSupabaseClient, getSupabaseClient } from '@/lib/supabase';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  email_verified: boolean;
  is_platform_admin: boolean;
  mfa_enabled?: boolean;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  loading: boolean;
  setSession: (token: string, user: AuthUser, workspaces: Workspace[]) => void;
  setActiveWorkspaceId: (workspaceId: string) => void;
  refreshMe: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = 'cosmivo.access_token';
const WORKSPACE_KEY = 'cosmivo.workspace_id';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    const supabase = getSupabaseClient();
    if (supabase) {
      void supabase.auth.signOut();
    }
    setToken(null);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceIdState(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(WORKSPACE_KEY);
    }
  }, []);

  const refreshMeWithToken = useCallback(
    async (bearer: string) => {
      try {
        const res = await apiFetch<{ user: AuthUser; workspaces: Workspace[] }>('/auth/me', {
          token: bearer,
        });
        setUser(res.user);
        setWorkspaces(res.workspaces);
        const storedWs =
          typeof window !== 'undefined' ? window.localStorage.getItem(WORKSPACE_KEY) : null;
        const matched = res.workspaces.find((w) => w.id === storedWs);
        const nextId = matched?.id ?? res.workspaces[0]?.id ?? null;
        setActiveWorkspaceIdState(nextId);
        if (nextId && typeof window !== 'undefined') {
          window.localStorage.setItem(WORKSPACE_KEY, nextId);
        }
      } catch {
        logout();
      } finally {
        setLoading(false);
      }
    },
    [logout],
  );

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function initAuth() {
      const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
      if (!active) return;

      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        const accessToken = data.session?.access_token ?? null;
        if (!accessToken) {
          setLoading(false);
        } else {
          setToken(accessToken);
          await refreshMeWithToken(accessToken);
        }

        const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
          const nextToken = session?.access_token ?? null;
          if (!nextToken) {
            setToken(null);
            setUser(null);
            setWorkspaces([]);
            setActiveWorkspaceIdState(null);
            setLoading(false);
            return;
          }
          setToken(nextToken);
          void refreshMeWithToken(nextToken);
        });
        unsubscribe = () => sub.subscription.unsubscribe();
        return;
      }

      const storedToken =
        typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_KEY) : null;
      if (!storedToken) {
        setLoading(false);
        return;
      }
      setToken(storedToken);
      await refreshMeWithToken(storedToken);
    }

    void initAuth();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [refreshMeWithToken]);

  const setSession = useCallback(
    (nextToken: string, nextUser: AuthUser, nextWorkspaces: Workspace[]) => {
      setToken(nextToken);
      setUser(nextUser);
      setWorkspaces(nextWorkspaces);
      const nextWs = nextWorkspaces[0]?.id ?? null;
      setActiveWorkspaceIdState(nextWs);
      if (typeof window !== 'undefined' && nextToken) {
        if (!getSupabaseClient()) {
          window.localStorage.setItem(TOKEN_KEY, nextToken);
        }
        if (nextWs) {
          window.localStorage.setItem(WORKSPACE_KEY, nextWs);
        }
      }
    },
    [],
  );

  const setActiveWorkspaceId = useCallback((workspaceId: string) => {
    setActiveWorkspaceIdState(workspaceId);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(WORKSPACE_KEY, workspaceId);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    if (!token) return;
    await refreshMeWithToken(token);
  }, [token, refreshMeWithToken]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null,
    [workspaces, activeWorkspaceId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      workspaces,
      activeWorkspace,
      loading,
      setSession,
      setActiveWorkspaceId,
      refreshMe,
      logout,
    }),
    [token, user, workspaces, activeWorkspace, loading, setSession, setActiveWorkspaceId, refreshMe, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
