import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = !!url && !!anonKey && !url.includes('YOUR-PROJECT');
// The login lasts only while the app is open: it is kept in sessionStorage, which the phone clears
// when the app is closed, so the salesman logs in again next time. (A reload keeps the login.)
try { localStorage.removeItem('amoka-sales-auth'); } catch { /* old permanent login from earlier versions */ }
export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'amoka-sales-auth', storage: typeof window !== 'undefined' ? window.sessionStorage : undefined },
});

export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
