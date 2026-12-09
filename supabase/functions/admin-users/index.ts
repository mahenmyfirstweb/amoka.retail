// Supabase Edge Function: admin-users
// Lets an ADMIN create a login (email + password) for staff from the web portal.
// Deploy:  Supabase Dashboard -> Edge Functions -> Deploy a new function -> name "admin-users" -> paste this file
//      or: supabase functions deploy admin-users
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const NO_EMAIL_DOMAIN = 'no-email.amoka.online';
const ROLES = ['ADMIN', 'ACCOUNTS', 'MANAGER', 'CASHIER', 'SALESMAN', 'STOREKEEPER', 'EXPORTER', 'FINANCE', 'OPERATIONS'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') ?? '';

  // 1. The caller must be an active user with the "users" permission.
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
  const { data: allowed, error: permErr } = await asCaller.rpc('can', { p_area: 'users' });
  if (permErr || !allowed) return json({ error: 'Only administrators can create users' }, 403);

  const body = await req.json().catch(() => ({}));

  // Set a new password for an existing user (forgot-password requests in User Master).
  if (body.action === 'set_password') {
    const userId = String(body.user_id ?? '');
    const newPassword = String(body.password ?? '');
    if (!userId) return json({ error: 'Select the user' }, 400);
    if (newPassword.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { error } = await admin.auth.admin.updateUserById(userId, { password: newPassword });
    if (error) return json({ error: error.message }, 400);
    const { data: me } = await asCaller.auth.getUser();
    await admin.from('password_reset_requests').update({ status: 'DONE', done_at: new Date().toISOString(), done_by: me?.user?.id ?? null })
      .eq('user_id', userId).eq('status', 'OPEN');
    return json({ ok: true });
  }

  // 2. Validate input.
  const password = String(body.password ?? '');
  const fullName = String(body.full_name ?? '').trim();
  const role = String(body.role ?? 'SALESMAN');
  const username = String(body.username ?? '').trim().toLowerCase();
  if (!fullName) return json({ error: 'Enter the full name' }, 400);
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) return json({ error: 'Username: 3–30 characters — small letters, numbers, dot, dash or underscore' }, 400);
  // Email is optional (login is by username). Without one, an internal address is used and
  // "forgot password" goes to the office instead of an email.
  const typed = String(body.email ?? '').trim().toLowerCase();
  if (typed && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(typed)) return json({ error: 'Enter a valid email, or leave it empty' }, 400);
  const email = typed || `${username}@${NO_EMAIL_DOMAIN}`;
  if (password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);
  if (!ROLES.includes(role)) return json({ error: 'Invalid role' }, 400);

  // 3. Create the auth user (the database trigger creates the profile), then set role & activate.
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: taken } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
  if (taken) return json({ error: `Username "${username}" is already used — choose another` }, 400);
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, username },
  });
  if (error || !created.user) return json({ error: error?.message ?? 'Could not create user' }, 400);

  const { error: upErr } = await admin
    .from('profiles')
    .update({
      full_name: fullName,
      username,
      role,
      phone: body.phone ?? null,
      location_id: body.location_id ?? null,
      is_active: true,
    })
    .eq('id', created.user.id);
  if (upErr) return json({ error: upErr.message }, 400);

  return json({ id: created.user.id, email });
});
