/**
 * Sign in with the username the admin set (the "login" edge function looks up the email on the server),
 * and "forgot password" by username (a reset link goes to the user's email).
 * An email typed in instead of a username still signs in directly.
 * Typed structurally so this file needs no supabase-js import.
 */
type Err = { message: string; context?: unknown } | null;
type Client = {
  functions: { invoke: (name: string, opts: { body: Record<string, unknown> }) => Promise<{ data: unknown; error: Err }> };
  auth: {
    setSession: (s: { access_token: string; refresh_token: string }) => Promise<{ data: { session: unknown }; error: Err }>;
    signInWithPassword: (c: { email: string; password: string }) => Promise<{ data: { session: unknown }; error: Err }>;
  };
};

const offline = () => typeof navigator !== 'undefined' && !navigator.onLine;

async function call(client: Client, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await client.functions.invoke('login', { body });
  if (error) {
    // Non-2xx: the function's own message is in the response body
    const ctx = error.context as { json?: () => Promise<{ error?: string }> } | undefined;
    const msg = ctx?.json ? await ctx.json().then((j) => j?.error).catch(() => undefined) : undefined;
    throw new Error(msg || (offline() ? 'You are offline. Connect to the internet and try again.' : 'Could not reach the server. Try again.'));
  }
  return (data ?? {}) as Record<string, unknown>;
}

export async function signInWithUsername<S>(client: Client, username: string, password: string): Promise<S> {
  const name = username.trim();
  if (name.includes('@')) {
    const { data, error } = await client.auth.signInWithPassword({ email: name, password });
    if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong username or password' : error.message);
    return data.session as S;
  }
  const r = await call(client, { action: 'login', username: name, password });
  const { data, error } = await client.auth.setSession({ access_token: String(r.access_token), refresh_token: String(r.refresh_token) });
  if (error) throw new Error(error.message);
  return data.session as S;
}

/**
 * Forgot password. Result:
 *  - sent: a reset link went to the user's email
 *  - needs_email: no email on file — ask for one and call again with it
 *  - pending: the admin approves that email in User Master, then the link is sent
 */
export async function forgotPassword(client: Client, username: string, app: string, email?: string): Promise<'sent' | 'needs_email' | 'pending'> {
  const r = await call(client, { action: 'forgot', username: username.trim(), app, ...(email ? { email: email.trim() } : {}) });
  return r.needs_email ? 'needs_email' : r.pending ? 'pending' : 'sent';
}
