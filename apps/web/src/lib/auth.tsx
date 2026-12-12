import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { signInWithUsername } from '../../../../packages/shared/login';

export type Role = 'ADMIN' | 'ACCOUNTS' | 'MANAGER' | 'CASHIER' | 'SALESMAN' | 'STOREKEEPER' | 'EXPORTER' | 'FINANCE' | 'OPERATIONS';

export interface Profile {
  id: string;
  username: string | null;
  full_name: string;
  role: Role;
  location_id: number | null;
  /** Locations this user may access; null / empty = all */
  location_ids?: number[] | null;
  is_active: boolean;
}

interface AuthState {
  /** Menu paths switched off for this user's role */
  menuHidden: Set<string>;
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  /** Database error while loading the profile (e.g. missing grants). */
  profileError: string | null;
  permissions: Set<string>;
  /** Working location for new documents (defaults to the user's location). */
  locationId: number | null;
  setLocationId: (id: number) => void;
  can: (area: string) => boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const LOC_KEY = 'amoka.location';
const USER_KEY = 'amoka.user';
/** Per-user choices kept in this browser; cleared when a different person signs in. */
const PER_USER_KEYS = [LOC_KEY, 'amoka.region'];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [permissions, setPermissions] = useState<Set<string>>(new Set());
  const [menuHidden, setMenuHidden] = useState<Set<string>>(new Set());
  const [profileError, setProfileError] = useState<string | null>(null);
  const [locationId, setLoc] = useState<number | null>(() => Number(localStorage.getItem(LOC_KEY)) || null);

  /** background = periodic re-check: a failure there keeps the current profile instead of logging out. */
  async function loadProfile(s: Session | null, background = false, retried = false): Promise<void> {
    if (!s) {
      setProfile(null);
      setPermissions(new Set());
      setMenuHidden(new Set());
      return;
    }
    const [{ data: p, error: pErr }, { data: perms, error: permErr }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.rpc('my_permissions'),
    ]);
    const err = pErr ?? permErr;
    if (err && !retried && (err.code === 'PGRST303' || /jwt expired/i.test(err.message))) {
      // Token ran out (computer asleep / tab in background): renew it and try once more.
      const { data: r } = await supabase.auth.refreshSession();
      if (r.session) return loadProfile(r.session, background, true);
    }
    if (err && background) return; // keep what we have; the next check will try again
    setProfileError(err ? `${err.message}${err.code ? ` (${err.code})` : ''}` : null);
    setProfile((p as Profile) ?? null);
    setPermissions(new Set((perms as string[]) ?? []));
    if (p?.role) {
      // single menus switched off for this role (Roles & Menu Access); table missing = none
      const { data: h } = await supabase.from('role_menu_hidden').select('path').eq('role', p.role);
      setMenuHidden(new Set((h ?? []).map((x: { path: string }) => x.path)));
    }
    if (p && !localStorage.getItem(LOC_KEY) && p.location_id) setLoc(p.location_id);
  }

  const qc = useQueryClient();
  /** Another person signed in (or signed out) on this browser: forget the previous user's cached data
   *  (locations, companies, lists), working location and India / Singapore side. */
  const switchUser = (uid: string | null) => {
    const last = localStorage.getItem(USER_KEY);
    if (last === (uid ?? '')) return;
    qc.clear();
    for (const k of PER_USER_KEYS) localStorage.removeItem(k);
    setLoc(null);
    if (uid) localStorage.setItem(USER_KEY, uid); else localStorage.removeItem(USER_KEY);
  };

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) switchUser(data.session.user.id);
      setSession(data.session);
      await loadProfile(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_IN') switchUser(s?.user.id ?? null);
      if (event === 'SIGNED_OUT') switchUser(null);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer: Supabase recommends not awaiting other calls inside this callback.
        setTimeout(() => loadProfile(s), 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Access changed by the admin (User Roles) reaches people already logged in: re-read on return to the tab and every minute.
  const uid = session?.user.id;
  useEffect(() => {
    if (!uid) return;
    const refresh = () => { if (document.visibilityState === 'visible') supabase.auth.getSession().then(({ data }) => data.session && loadProfile(data.session, true)); };
    const t = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); };
  }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const value: AuthState = {
    menuHidden,
    loading,
    session,
    profile,
    profileError,
    permissions,
    locationId: locationId ?? profile?.location_id ?? null,
    setLocationId: (id) => {
      localStorage.setItem(LOC_KEY, String(id));
      setLoc(id);
    },
    can: (area) => permissions.has(area),
    signIn: async (username, password) => {
      await signInWithUsername(supabase, username, password);
    },
    signOut: async () => {
      await supabase.auth.signOut();
    },
    reload: () => loadProfile(session),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}

/** Store keeper etc.: cost, margin, prices and sales money are hidden ("hide_prices"; never for ADMIN). */
export function useHidePrices() {
  const { can, profile } = useAuth();
  return can('hide_prices') && String(profile?.role ?? '').toUpperCase() !== 'ADMIN';
}
