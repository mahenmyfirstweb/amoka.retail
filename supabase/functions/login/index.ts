// Supabase Edge Function: login
// Sign in with the USERNAME set by the admin (not the email), and "forgot password" by username.
//   { action: 'login',  username, password }  -> { access_token, refresh_token }
//   { action: 'forgot', username }            -> { ok: true }   (reset link sent to the user's email)
// The email behind a username never leaves the server.
// Deploy:  supabase functions deploy login --no-verify-jwt
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const WRONG = 'Wrong username or password';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });

  const body = await req.json().catch(() => ({}));
  const name = String(body.username ?? '').trim().toLowerCase();
  if (!name || name.length > 120) return json({ error: 'Enter your username' }, 400);

  /** Username -> login email (an email typed in still works). */
  async function emailOf(u: string): Promise<string | null> {
    if (u.includes('@')) return u;
    const { data: p } = await admin.from('profiles').select('id').eq('username', u).maybeSingle();
    if (!p) return null;
    const { data } = await admin.auth.admin.getUserById(p.id);
    return data?.user?.email ?? null;
  }

  if (body.action === 'login') {
    const password = String(body.password ?? '');
    if (!password) return json({ error: WRONG }, 400);
    const email = await emailOf(name);
    if (!email) return json({ error: WRONG }, 400);
    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    if (error || !data.session) return json({ error: error?.message === 'Invalid login credentials' || !error ? WRONG : error.message }, 400);
    return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  }

  if (body.action === 'forgot') {
    const email = await emailOf(name);
    const typed = String(body.email ?? '').trim().toLowerCase();
    const okTyped = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(typed) && typed.length <= 120;
    if (typed && !okTyped) return json({ error: 'Enter a valid email' }, 400);
    // Unknown username: the same answers as a user without an email.
    if (!email) return json(okTyped ? { ok: true, pending: true } : { ok: true, needs_email: true });
    if (email.endsWith('@no-email.amoka.online')) {
      // No email on file: ask for one; the admin approves it in User Master, then the link is sent.
      if (!okTyped) return json({ ok: true, needs_email: true });
      const { data: u } = await admin.from('profiles').select('id').eq('username', name).maybeSingle();
      if (u) {
        const { data: open } = await admin.from('password_reset_requests').select('id').eq('user_id', u.id).eq('status', 'OPEN').maybeSingle();
        if (open) {
          await admin.from('password_reset_requests').update({ new_email: typed, created_at: new Date().toISOString() }).eq('id', open.id);
        } else {
          const since = new Date(Date.now() - 86400000).toISOString();
          const { count } = await admin.from('password_reset_requests').select('id', { count: 'exact', head: true }).eq('user_id', u.id).gte('created_at', since);
          if ((count ?? 0) < 3) {
            await admin.from('password_reset_requests').insert({ email, user_id: u.id, new_email: typed, note: 'Asks for a reset link at this email', app: String(body.app ?? '').slice(0, 20) });
          }
        }
      }
      return json({ ok: true, pending: true });
    }
    const origin = req.headers.get('origin') ?? '';
    const redirectTo = /^https?:\/\/[a-z0-9.:-]+$/i.test(origin) ? `${origin}/reset-password` : undefined;
    const { error } = await anon.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      // Email could not be sent (mail not set up / too many requests): the office gets the request instead.
      await admin.rpc('request_password_reset', { p_email: email, p_note: 'Reset email failed: ' + error.message, p_app: String(body.app ?? '') });
    }
    return json({ ok: true });
  }

  return json({ error: 'Unknown action' }, 400);
});
