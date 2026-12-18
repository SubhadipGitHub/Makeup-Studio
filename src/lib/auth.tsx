import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Role } from './types';

export type Level = 'F' | 'E' | 'V' | 'O' | '-';
const RANK: Record<Level, number> = { F: 4, E: 3, V: 2, O: 1, '-': 0 };

export interface StaffRow { id: string; email: string; name: string | null; roles: Role[]; active: boolean; last_login: string | null }

interface AuthState {
  ready: boolean;
  session: Session | null;
  staff: StaffRow | null;
  perms: Record<string, number>;
  /** level: 4 full, 3 edit, 2 view, 1 own */
  can: (area: string, min?: number) => boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const LAST_LOGIN_KEY = 'studio-last-login';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [staff, setStaff] = useState<StaffRow | null>(null);
  const [perms, setPerms] = useState<Record<string, number>>({});

  const load = useCallback(async (s: Session | null) => {
    if (!s) { setStaff(null); setPerms({}); setReady(true); return; }
    const { data: me } = await supabase.from('staff').select('*').eq('id', s.user.id).maybeSingle();
    const row = (me as StaffRow) ?? null;
    setStaff(row);
    if (row && row.active && row.roles.length) {
      const { data: rp } = await supabase.from('role_permissions').select('role,area,level').in('role', row.roles);
      const map: Record<string, number> = {};
      (rp ?? []).forEach((r: { area: string; level: Level }) => { map[r.area] = Math.max(map[r.area] ?? 0, RANK[r.level]); });
      setPerms(map);
    } else setPerms({});
    setReady(true);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); void load(data.session); });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s); void load(s);
      // Record each sign-in once, whichever method was used (password, email link or Google).
      const at = s?.user.last_sign_in_at;
      if (event === 'SIGNED_IN' && at && localStorage.getItem(LAST_LOGIN_KEY) !== at) {
        localStorage.setItem(LAST_LOGIN_KEY, at);
        // Deferred: calling Supabase inside this callback can deadlock the auth client.
        setTimeout(() => { void supabase.rpc('log_action', { p_action: 'login', p_entity: 'staff' }); }, 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const value = useMemo<AuthState>(() => ({
    ready, session, staff, perms,
    can: (area, min = 2) => (perms[area] ?? 0) >= min,
    refresh: () => load(session),
    signOut: async () => { await supabase.auth.signOut(); },
  }), [ready, session, staff, perms, load]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
