import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { KeyRound, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ErrorBox } from '../components/ui';

/** Opened from the password reset email: set a new password. */
export default function ResetPassword() {
  const nav = useNavigate();
  const [ok, setOk] = useState(false);
  const [waited, setWaited] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkError] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('error_description'));
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { if (data.session) setOk(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { if (s) setOk(true); });
    const t = setTimeout(() => setWaited(true), 5000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(t); };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return setError('Password must be at least 8 characters');
    if (pw !== pw2) return setError('The two passwords do not match');
    setBusy(true); setError(null);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (err) return setError(err.message);
    nav('/', { replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-100 via-ink-50 to-grape-400/20 p-6">
      <form onSubmit={save} className="card w-full max-w-sm space-y-4 p-8">
        <div className="flex justify-center"><div className="rounded-full bg-brand-50 p-3"><KeyRound size={28} className="text-brand-700" /></div></div>
        <h2 className="text-center font-display text-2xl text-ink-900">Set a new password</h2>
        {linkError || (waited && !ok) ? (
          <>
            <ErrorBox error={`${linkError ?? 'This reset link is not valid or has expired.'} Ask for a new link with “Forgot password?”.`} />
            <button type="button" className="btn-primary w-full" onClick={() => nav('/login', { replace: true })}>Back to sign in</button>
          </>
        ) : !ok ? (
          <p className="text-center text-sm text-ink-500">Checking the link…</p>
        ) : (
          <>
            <ErrorBox error={error} />
            <label className="block"><span className="label">New password (min 8)</span>
              <input className="input py-2.5" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></label>
            <label className="block"><span className="label">Type it again</span>
              <input className="input py-2.5" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
            <button className="btn-primary w-full py-2.5" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Save new password</button>
          </>
        )}
      </form>
    </div>
  );
}
