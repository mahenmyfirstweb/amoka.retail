import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Plus, Printer, Trash2, Upload, UserPlus } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import { useLookup, usePaymodes, useBanks, useSettings, useTable, type Row } from '../lib/data';
import { useAuth } from '../lib/auth';
import { usePageCan } from '../lib/pageCan';
import { dateFmt, dateTimeFmt, isoDate, money } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Pager, useToast } from '../components/ui';
import { PartyPicker, ProductPicker } from '../components/Pickers';
import { CompanyHeader } from './docs/DocView';
import { SettlementReport } from './Pos';
import { nextProductCodes } from './ProductBulk';

const PAGE = 50;
const VOUCHER_LABEL: Record<string, string> = { PAYMENT: 'Payment Voucher', RECEIPT: 'Receipt Voucher', EXPENSE: 'Expense Voucher' };

// =====================================================================
// Vouchers
// =====================================================================
export function VoucherList() {
  const { type = 'PAYMENT' } = useParams();
  const nav = useNavigate();
  const [page, setPage] = useState(1);
  const list = useTable('vouchers', {
    select: '*, paymode:paymodes(name)',
    key: [type, page],
    build: (q) => q.eq('type', type).order('id', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
  });
  return (
    <div>
      <PageHeader title={`${VOUCHER_LABEL[type]}s`} actions={<button className="btn-primary" onClick={() => nav(`/vouchers/new/${type}`)}><Plus size={16} /> New voucher</button>} />
      <div className="card overflow-hidden">
        {list.isLoading ? <Loading /> : !list.data?.items.length ? <Empty /> : (
          <table className="table">
            <thead><tr><th>No.</th><th>Date</th><th>Payee / payer</th><th>Paymode</th><th>Reference</th><th className="num">Amount</th><th>Status</th></tr></thead>
            <tbody>
              {list.data.items.map((v) => (
                <tr key={v.id}>
                  <td><Link to={`/vouchers/view/${v.id}`} className="font-medium hover:text-gold-600">{v.voucher_no}</Link></td>
                  <td>{dateFmt(v.voucher_date)}</td>
                  <td>{v.party_name}</td>
                  <td>{v.paymode?.name}</td>
                  <td>{v.reference}</td>
                  <td className="num font-medium">{money(v.amount)}</td>
                  <td>{v.status === 'VOID' ? <Badge color="red">Void</Badge> : <Badge color="green">Active</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager page={page} pageSize={PAGE} count={list.data?.count ?? 0} onPage={setPage} />
      </div>
    </div>
  );
}

export function VoucherNew() {
  const { type = 'PAYMENT' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: paymodes } = usePaymodes();
  const { data: banks } = useBanks();
  const { data: accounts } = useLookup('accounts', 'id, code, name, type');
  const [h, setH] = useState<Row>({ voucher_date: isoDate(), paymode_id: '', bank_id: '', party_name: '', reference: '', cheque_no: '', notes: '' });
  const [lines, setLines] = useState<Row[]>([{ account_id: '', description: '', amount: 0 }]);
  const [error, setError] = useState<string | null>(null);
  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const acctFilter = type === 'RECEIPT' ? ['INCOME', 'LIABILITY', 'EQUITY', 'ASSET'] : ['EXPENSE', 'ASSET', 'LIABILITY'];

  async function save() {
    setError(null);
    try {
      const v = await rpc<Row>('create_voucher', {
        p: {
          type, ...h,
          voucher_date: new Date(`${h.voucher_date}T12:00:00`).toISOString(),
          paymode_id: h.paymode_id || null, bank_id: h.bank_id || null,
          lines: lines.filter((l) => l.account_id && l.amount > 0).map((l) => ({ account_id: Number(l.account_id), description: l.description, amount: Number(l.amount) })),
        },
      });
      qc.invalidateQueries();
      toast('ok', `${v.voucher_no} saved`);
      nav(`/vouchers/view/${v.id}`, { replace: true });
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={`New ${VOUCHER_LABEL[type]}`} back={`/vouchers/${type}`} actions={<button className="btn-primary" onClick={save}>Save voucher</button>} />
      <ErrorBox error={error} />
      <div className="card mt-4 grid gap-4 p-5 md:grid-cols-3">
        <Field label="Date"><input type="date" className="input" value={h.voucher_date} onChange={(e) => setH({ ...h, voucher_date: e.target.value })} /></Field>
        <Field label={type === 'RECEIPT' ? 'Received from' : 'Paid to'}><input className="input" value={h.party_name} onChange={(e) => setH({ ...h, party_name: e.target.value })} /></Field>
        <Field label="Paymode">
          <select className="input" value={h.paymode_id} onChange={(e) => setH({ ...h, paymode_id: e.target.value ? Number(e.target.value) : '' })}>
            <option value="">—</option>{paymodes?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Bank">
          <select className="input" value={h.bank_id} onChange={(e) => setH({ ...h, bank_id: e.target.value ? Number(e.target.value) : '' })}>
            <option value="">—</option>{banks?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Cheque no."><input className="input" value={h.cheque_no} onChange={(e) => setH({ ...h, cheque_no: e.target.value })} /></Field>
        <Field label="Reference"><input className="input" value={h.reference} onChange={(e) => setH({ ...h, reference: e.target.value })} /></Field>
        <Field label="Notes" className="md:col-span-3"><input className="input" value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} /></Field>
      </div>
      <div className="card mt-4 overflow-hidden">
        <table className="table">
          <thead><tr><th>Account</th><th>Description</th><th className="w-40 num">Amount</th><th className="w-10" /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  <select className="input" value={l.account_id} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, account_id: e.target.value } : x)))}>
                    <option value="">Select account…</option>
                    {accounts?.filter((a) => acctFilter.includes(a.type)).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                  </select>
                </td>
                <td><input className="input" value={l.description} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} /></td>
                <td><input type="number" step="any" min="0" className="input num" value={l.amount || ''} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) } : x)))} /></td>
                <td>{lines.length > 1 && <button className="btn-ghost p-1.5 text-ink-300" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={15} /></button>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td><button className="btn-ghost btn-sm m-2" onClick={() => setLines([...lines, { account_id: '', description: '', amount: 0 }])}><Plus size={14} /> Add line</button></td><td className="px-3 text-right font-semibold">Total</td><td className="num px-3 font-semibold">{money(total)}</td><td /></tr></tfoot>
        </table>
      </div>
    </div>
  );
}

export function VoucherView() {
  const { id } = useParams();
  const toast = useToast();
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const { data: settings } = useSettings();
  const { data: v, refetch } = useQuery({
    queryKey: ['voucher', id],
    queryFn: async () => (await supabase.from('vouchers').select('*, paymode:paymodes(name), bank:banks(name), user:profiles(full_name), lines:voucher_lines(*, account:accounts(code, name))').eq('id', Number(id)).single()).data as Row,
  });
  if (!v) return <Loading />;
  return (
    <div className="mx-auto max-w-3xl">
      <div className="no-print mb-5 flex justify-between">
        <Link to={`/vouchers/${v.type}`} className="text-xs font-medium text-ink-400">← {VOUCHER_LABEL[v.type]}s</Link>
        <div className="flex gap-2">
          <button className="btn-primary" onClick={() => window.print()}><Printer size={15} /> Print</button>
          {v.status !== 'VOID' && canDo('delete', 'void_docs') && <button className="btn-ghost text-rose-600" onClick={async () => { try { await rpc('void_voucher', { p_id: v.id }); refetch(); } catch (e) { toast('err', (e as Error).message); } }}><Ban size={15} /> Void</button>}
        </div>
      </div>
      <div className="card print-area p-8">
        <CompanyHeader settings={settings} title={VOUCHER_LABEL[v.type].toUpperCase()} />
        {v.status === 'VOID' && <div className="mt-3"><Badge color="red">VOID</Badge></div>}
        <div className="mt-5 grid grid-cols-2 text-sm">
          <div><div className="text-ink-400">{v.type === 'RECEIPT' ? 'Received from' : 'Paid to'}</div><div className="font-semibold">{v.party_name}</div></div>
          <div className="text-right"><div><b>{v.voucher_no}</b></div><div>{dateFmt(v.voucher_date)}</div><div>{v.paymode?.name}{v.bank ? ` · ${v.bank.name}` : ''}{v.cheque_no ? ` · Chq ${v.cheque_no}` : ''}</div></div>
        </div>
        <table className="mt-6 w-full text-sm">
          <thead><tr className="border-y border-ink-200 text-[11px] uppercase text-ink-500"><th className="py-2 text-left">Account</th><th className="py-2 text-left">Description</th><th className="py-2 text-right">Amount</th></tr></thead>
          <tbody>{v.lines.map((l: Row) => <tr key={l.id} className="border-b border-ink-100"><td className="py-2">{l.account.code} · {l.account.name}</td><td className="py-2">{l.description}</td><td className="py-2 text-right tabular-nums">{money(l.amount)}</td></tr>)}</tbody>
        </table>
        <div className="mt-4 text-right text-lg font-semibold">Total {settings?.currency} {money(v.amount)}</div>
        <div className="mt-16 grid grid-cols-3 gap-10 text-xs text-ink-500">
          <div className="border-t border-ink-300 pt-2">Prepared by {v.user?.full_name}</div>
          <div className="border-t border-ink-300 pt-2">Approved by</div>
          <div className="border-t border-ink-300 pt-2">{v.type === 'RECEIPT' ? 'Paid by' : 'Received by'}</div>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Users & roles
// =====================================================================
export const ROLES = ['ADMIN', 'ACCOUNTS', 'MANAGER', 'CASHIER', 'SALESMAN', 'STOREKEEPER', 'EXPORTER', 'FINANCE', 'OPERATIONS'];
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const USERNAME_HINT = 'Username: 3–30 characters — small letters, numbers, dot, dash or underscore (no spaces)';
/** Locations a user may access: "All locations" or a ticked list. */
function LocationAccess({ all, value, onChange, className = '' }: { all: Row[]; value: number[] | null; onChange: (v: number[] | null) => void; className?: string }) {
  const isAll = !value || value.length === 0;
  const tick = (id: number) => {
    const cur = isAll ? [] : value!;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    onChange(next.length === 0 || next.length === all.length ? null : next);
  };
  return (
    <div className={`rounded-xl border border-ink-200 bg-ink-50 p-3 ${className}`}>
      <div className="label">Locations this user can access</div>
      <label className="flex items-center gap-2 py-1 text-sm font-semibold">
        <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={isAll} onChange={() => onChange(isAll ? [all[0]?.id].filter(Boolean) as number[] : null)} /> All locations
      </label>
      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
        {all.map((l) => (
          <label key={l.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={isAll || value!.includes(l.id)} onChange={() => tick(l.id)} /> {l.name}
          </label>
        ))}
      </div>
      <div className="mt-1 text-xs text-ink-500">{isAll ? 'Sees every location.' : 'Sees only the ticked locations — their documents, stock and receipts.'} Admins always see all.</div>
    </div>
  );
}

/** The message an edge function sent back with a non-2xx status. */
async function fnError(error: unknown): Promise<string> {
  const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } } | null)?.context;
  const msg = ctx?.json ? await ctx.json().then((j) => j?.error).catch(() => undefined) : undefined;
  return msg || (error as Error | null)?.message || 'Failed';
}
const cleanUsername = (v: string) => v.toLowerCase().replace(/\s+/g, '');

export function Users() {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: locations } = useLookup('locations');
  const { profile } = useAuth();
  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await supabase.from('profiles').select('*, location:locations(name)').order('full_name')).data ?? [],
  });
  const [editing, setEditing] = useState<Row | null>(null);
  const [adding, setAdding] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newPw, setNewPw] = useState('');
  // Login emails (kept in auth, read through the admin-users function); null = no email on file
  const { data: emails = {} } = useQuery({
    queryKey: ['user-emails'],
    queryFn: async () => {
      const { data } = await supabase.functions.invoke('admin-users', { body: { action: 'emails' } });
      return ((data as { emails?: Record<string, string | null> } | null)?.emails ?? {}) as Record<string, string | null>;
    },
  });
  async function approveEmail(r: Row) {
    const { data, error } = await supabase.functions.invoke('admin-users', { body: { action: 'set_email', user_id: r.user_id, email: r.new_email, send_link: true } });
    if (error || data?.error) return toast('err', data?.error ?? (await fnError(error)));
    toast('ok', `Email saved and reset link sent to ${r.new_email}`);
    qc.invalidateQueries({ queryKey: ['password-resets'] });
    qc.invalidateQueries({ queryKey: ['user-emails'] });
  }
  const { data: resets = [] } = useQuery({
    queryKey: ['password-resets'],
    queryFn: async () => ((await supabase.from('password_reset_requests').select('*').eq('status', 'OPEN').order('created_at', { ascending: false })).data ?? []) as Row[],
  });

  async function setPassword(userId: string) {
    if (newPw.length < 8) return toast('err', 'New password must be at least 8 characters');
    const { data, error } = await supabase.functions.invoke('admin-users', { body: { action: 'set_password', user_id: userId, password: newPw } });
    if (error || data?.error) return toast('err', data?.error ?? (await fnError(error)));
    toast('ok', 'New password set. Tell the user the new password.');
    setNewPw('');
    qc.invalidateQueries({ queryKey: ['password-resets'] });
  }
  async function dismissReset(id: number) {
    const { error } = await supabase.from('password_reset_requests').update({ status: 'DISMISSED', done_at: new Date().toISOString(), done_by: profile?.id }).eq('id', id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['password-resets'] });
  }

  async function saveUser() {
    const { id, username, full_name, phone, role, location_id, is_active } = editing!;
    const location_ids = (editing!.location_ids as number[] | null)?.length ? editing!.location_ids as number[] : null;
    if (location_ids && location_id && !location_ids.includes(location_id)) return toast('err', 'The default location must be one of the ticked locations');
    if (id === profile?.id && (!is_active || role !== 'ADMIN')) return toast('err', 'You cannot deactivate or demote yourself');
    if (!USERNAME_RE.test(username ?? '')) return toast('err', USERNAME_HINT);
    const newEmail = String(editing!.email ?? '').trim().toLowerCase();
    if (newEmail !== (emails[id] ?? '')) {
      if (newEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) return toast('err', 'Enter a valid email, or leave it empty');
      const { data, error: e1 } = await supabase.functions.invoke('admin-users', { body: { action: 'set_email', user_id: id, email: newEmail } });
      if (e1 || data?.error) return toast('err', data?.error ?? (await fnError(e1)));
      qc.invalidateQueries({ queryKey: ['user-emails'] });
    }
    const { error } = await supabase.from('profiles').update({ username, full_name, phone, role, location_id: location_id || null, location_ids, is_active }).eq('id', id);
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'User updated');
    setEditing(null);
    qc.invalidateQueries({ queryKey: ['users'] });
  }

  async function createUser() {
    setError(null);
    if (!USERNAME_RE.test(adding?.username ?? '')) return setError(USERNAME_HINT);
    const { data, error } = await supabase.functions.invoke('admin-users', { body: adding ?? {} });
    if (error || data?.error) return setError(data?.error ?? (await fnError(error)));
    const ids = (adding?.location_ids as number[] | undefined) ?? [];
    if (ids.length && data?.id) {
      const { error: e2 } = await supabase.from('profiles').update({ location_ids: ids }).eq('id', data.id);
      if (e2) toast('err', 'User created, but locations not saved: ' + errorMessage(e2));
    }
    toast('ok', 'User created');
    setAdding(null);
    qc.invalidateQueries({ queryKey: ['users'] });
  }

  return (
    <div>
      <PageHeader title="User Master" subtitle="New sign-ups are inactive until you activate them" actions={<button className="btn-primary" onClick={() => setAdding({ role: 'SALESMAN', location_id: locations?.[0]?.id })}><UserPlus size={16} /> New user</button>} />
      {resets.length > 0 && (
        <div className="card mb-4 border-amber-300 bg-amber-50 p-4">
          <div className="mb-2 font-semibold text-amber-900">Password reset requests ({resets.length})</div>
          <div className="divide-y divide-amber-200">
            {resets.map((r) => {
              const u = users.find((x: Row) => x.id === r.user_id);
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-ink-900">{u?.full_name ?? r.email} <span className="font-normal text-ink-500">· {r.email.endsWith('@no-email.amoka.online') ? 'no email' : r.email}{r.app ? ` · from ${r.app}` : ''}</span></div>
                    <div className="text-xs text-ink-500">{new Date(r.created_at).toLocaleString('en-GB')}{r.note && !r.new_email ? ` · “${r.note}”` : ''}</div>
                    {r.new_email && <div className="mt-1 text-amber-900">Has no email — asks for the reset link at <b>{r.new_email}</b>. Approve only if this is really their email.</div>}
                  </div>
                  {r.new_email && <button className="btn-primary btn-sm" onClick={() => approveEmail(r)}>Approve & send link</button>}
                  {u && <button className={r.new_email ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'} onClick={() => { setNewPw(''); setEditing({ ...u, email: emails[u.id] ?? '' }); }}>Set new password</button>}
                  <button className="btn-ghost btn-sm" onClick={() => dismissReset(r.id)}>Dismiss</button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="card overflow-hidden">
        {isLoading ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Username</th><th>Email</th><th>Role</th><th>Location</th><th>Phone</th><th>Status</th></tr></thead>
            <tbody>
              {users.map((u: Row) => (
                <tr key={u.id} className="cursor-pointer" onClick={() => setEditing({ ...u, email: emails[u.id] ?? '' })}>
                  <td className="font-medium text-ink-900">{u.full_name}</td>
                  <td>{u.username}</td>
                  <td className="text-ink-500">{emails[u.id] ?? '—'}</td>
                  <td><Badge color={u.role === 'ADMIN' ? 'gold' : u.role === 'SALESMAN' ? 'blue' : 'gray'}>{u.role}</Badge></td>
                  <td>{u.location?.name}</td>
                  <td>{u.phone}</td>
                  <td>{u.is_active ? <Badge color="green">Active</Badge> : <Badge color="amber">Pending / inactive</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit user" footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button><button className="btn-primary" onClick={saveUser}>Save</button></>}>
        {editing && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name"><input className="input" value={editing.full_name} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} /></Field>
            <Field label="Username (login)"><input className="input" autoCapitalize="none" spellCheck={false} value={editing.username ?? ''} onChange={(e) => setEditing({ ...editing, username: cleanUsername(e.target.value) })} /></Field>
            <Field label="Email (for password reset link)"><input className="input" type="email" placeholder="No email" value={editing.email ?? ''} onChange={(e) => setEditing({ ...editing, email: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" value={editing.phone ?? ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></Field>
            <Field label="Role"><select className="input" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <LocationAccess className="sm:col-span-2" all={locations ?? []} value={editing.location_ids ?? null} onChange={(v) => setEditing({ ...editing, location_ids: v })} />
            <Field label="Default location"><select className="input" value={editing.location_id ?? ''} onChange={(e) => setEditing({ ...editing, location_id: Number(e.target.value) || null })}><option value="">—</option>{locations?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.is_active} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} /> Active (can log in)</label>
            <div className="rounded-xl border border-ink-200 bg-ink-50 p-3 sm:col-span-2">
              <div className="label">Set new password (forgot password)</div>
              <div className="flex gap-2">
                <input className="input" type="text" placeholder="At least 8 characters" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                <button type="button" className="btn-gold shrink-0" onClick={() => setPassword(editing.id)}>Set password</button>
              </div>
              <div className="mt-1 text-xs text-ink-500">Then tell the user the new password. They can change it later in My account.</div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!adding} onClose={() => setAdding(null)} title="New user" footer={<><button className="btn-secondary" onClick={() => setAdding(null)}>Cancel</button><button className="btn-primary" onClick={createUser}>Create user</button></>}>
        {adding && (
          <div className="space-y-4">
            <ErrorBox error={error} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name"><input className="input" value={adding.full_name ?? ''} onChange={(e) => setAdding({ ...adding, full_name: e.target.value })} /></Field>
              <Field label="Username (login)"><input className="input" autoCapitalize="none" spellCheck={false} placeholder="e.g. ravi" value={adding.username ?? ''} onChange={(e) => setAdding({ ...adding, username: cleanUsername(e.target.value) })} /></Field>
              <Field label="Email (optional — for password reset)"><input className="input" type="email" value={adding.email ?? ''} onChange={(e) => setAdding({ ...adding, email: e.target.value })} /></Field>
              <Field label="Password (min 8)"><input className="input" type="text" value={adding.password ?? ''} onChange={(e) => setAdding({ ...adding, password: e.target.value })} /></Field>
              <Field label="Phone"><input className="input" value={adding.phone ?? ''} onChange={(e) => setAdding({ ...adding, phone: e.target.value })} /></Field>
              <Field label="Role"><select className="input" value={adding.role} onChange={(e) => setAdding({ ...adding, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field>
              <Field label="Default location"><select className="input" value={adding.location_id ?? ''} onChange={(e) => setAdding({ ...adding, location_id: Number(e.target.value) })}>{locations?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
              <LocationAccess className="sm:col-span-2" all={locations ?? []} value={adding.location_ids ?? null} onChange={(v) => setAdding({ ...adding, location_ids: v ?? undefined, location_id: v?.length && !v.includes(adding.location_id) ? v[0] : adding.location_id })} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export const AREAS: [string, string][] = [
  ['web_portal', 'Can log in to web portal'], ['export_invoice', 'Export invoice & packing list'], ['india_stock', 'Product inventory (India)'], ['india_packing', 'Sticker & cover inventory'], ['india_accounts', 'India accounts & GST'], ['sg_accounts', 'Singapore finance & GST (F5, corporate tax)'], ['sg_invoices', 'Customer invoices (cargo / freight) – add'], ['sg_invoices_edit', 'Customer invoices – edit'], ['sg_invoices_delete', 'Customer invoices – delete (void)'], ['loa', 'LOA – authorisation letters (import)'],['gst_lock', 'GST filing / period lock'], ['mobile_app', 'Can log in to salesman app'], ['sales_team', 'Sales app: see all salesmen (figures, orders, receipts, report)'], ['rewards', 'Salesman rewards – targets, lock month, year bonus'], ['product_photos', 'Product photos – upload / change only (no other product changes)'], ['hide_prices', 'Hide cost, margin & prices (store keeper — not for admin)'],
  ['settings', 'Company settings'], ['users', 'Users & roles'], ['masters', 'General masters'], ['products', 'Products'],
  ['prices', 'Customer / supplier prices'], ['customers', 'Customers – add'], ['customers_edit', 'Customers – edit'], ['customers_delete', 'Customers – delete'], ['suppliers', 'Suppliers'], ['stock', 'Stock adjust / take / transfer'],
  ['pos', 'Web POS'], ['sales_quote', 'Sales quote'], ['sales_order', 'Sales order'], ['sales_invoice', 'Sales invoice – add'], ['sales_invoice_edit', 'Sales invoice – edit'], ['sales_invoice_delete', 'Sales invoice – delete (void)'],
  ['sales_delivery', 'Delivery order'], ['sales_return', 'Sales return'], ['receipts', 'Receipts – add'], ['receipts_edit', 'Receipts – edit'], ['receipts_delete', 'Receipts – delete (void)'], ['purchase', 'Purchase'],
  ['payments', 'Supplier payments'], ['vouchers', 'Accounts & vouchers'], ['opening_balance', 'Opening balances'],
  ['void_docs', 'Void other documents (quotes, orders, DOs, returns, purchases, payments)'], ['reports', 'Reports'],
  ['credit_override', 'Override credit limit'], ['expense_approve', 'Approve expense claims / view fuel'],
  ['stock_intake', 'Stock intake (export) – create / submit'], ['stock_intake_approve', 'Stock intake – approve'],
  ['track_staff', 'Live map – track salesmen'],
];

export function Roles() {
  const toast = useToast();
  const { reload } = useAuth();
  const { data = [], refetch } = useQuery({
    queryKey: ['role_permissions'],
    queryFn: async () => (await supabase.from('role_permissions').select('*')).data ?? [],
  });
  const has = (area: string, role: string) => data.some((p: Row) => p.area === area && p.role === role);
  async function toggle(area: string, role: string) {
    if (role === 'ADMIN' && (area === 'users' || area === 'web_portal')) return toast('err', 'Admin must keep user management and portal access');
    const q = has(area, role)
      ? supabase.from('role_permissions').delete().eq('area', area).eq('role', role)
      : supabase.from('role_permissions').insert({ area, role });
    const { error } = await q;
    if (error) toast('err', errorMessage(error));
    refetch();
    reload();
  }
  return (
    <div>
      <PageHeader title="User Roles & Permissions" subtitle="Tick what each role may create / edit. Everyone signed in can view data (salesmen see only their own sales)." />
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Permission</th>{ROLES.map((r) => <th key={r} className="text-center">{r}</th>)}</tr></thead>
          <tbody>
            {AREAS.map(([a, label]) => (
              <tr key={a}>
                <td className="font-medium">{label}</td>
                {ROLES.map((r) => (
                  <td key={r} className="text-center"><input type="checkbox" className="h-4 w-4 cursor-pointer accent-ink-900" checked={has(a, r)} onChange={() => toggle(a, r)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =====================================================================
// Company settings & my account
// =====================================================================
export function Settings() {
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useSettings();
  const [s, setS] = useState<Row | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <Loading />;
  const f = (k: string, label: string, type = 'text', cls = '') => (
    <Field label={label} className={cls}>
      {type === 'textarea'
        ? <textarea className="input" rows={3} value={s[k] ?? ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
        : <input className="input" type={type} step="any" value={s[k] ?? ''} onChange={(e) => setS({ ...s, [k]: type === 'number' ? Number(e.target.value) : e.target.value })} />}
    </Field>
  );
  async function save() {
    const { id, updated_at, ...rest } = s!;
    void id; void updated_at;
    const { error } = await supabase.from('settings').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', 1);
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'Settings saved');
    setEditing(false);
    qc.invalidateQueries();
  }
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={editing ? 'Edit Company Settings' : 'Company Settings'} actions={editing
        ? <><button className="btn-secondary" onClick={() => { setS(data ?? null); setEditing(false); }}>Cancel</button><button className="btn-primary" onClick={save}>Save</button></>
        : <button className="btn-primary" onClick={() => setEditing(true)}>Edit</button>} />
      <fieldset disabled={!editing} className="card grid gap-4 p-6 md:grid-cols-2">
        {f('company_name', 'Company name', 'text', 'md:col-span-2')}
        {f('address', 'Address', 'textarea', 'md:col-span-2')}
        {f('phone', 'Phone')}
        {f('email', 'Email')}
        {f('website', 'Website')}
        {f('reg_no', 'UEN / CO REG NO (printed on invoices)')}
        {f('tax_reg_no', 'GST registration no.')}
        <div className="md:col-span-2"><LogoUpload value={s.logo_url} onChange={(url) => setS({ ...s, logo_url: url })} /></div>
        {f('currency', 'Base currency')}
        {f('tax_name', 'Tax name')}
        {f('tax_rate', 'Tax rate %', 'number')}
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={!!s.tax_inclusive} onChange={(e) => setS({ ...s, tax_inclusive: e.target.checked })} /> Selling prices include tax</label>
        <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={!!s.show_tax} onChange={(e) => setS({ ...s, show_tax: e.target.checked })} /> Show GST separately on invoices &amp; receipts <span className="text-xs text-ink-400">(off = only the total is shown, title "INVOICE")</span></label>
        <div className="text-sm md:col-span-2">
          <div className="label">Sales app product catalog shows</div>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <label className="flex items-center gap-2"><input type="radio" name="stockonly" checked={!s.sales_stock_only} onChange={() => setS({ ...s, sales_stock_only: false })} /> All products (with and without stock) — salesman can tick "with stock only"</label>
            <label className="flex items-center gap-2"><input type="radio" name="stockonly" checked={!!s.sales_stock_only} onChange={() => setS({ ...s, sales_stock_only: true })} /> Only products with stock (out-of-stock products are hidden from salesmen)</label>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={s.track_location !== false} onChange={(e) => setS({ ...s, track_location: e.target.checked })} /> Share salesman location with the Live Map while the salesman app is open</label>
        {f('receipt_footer', 'POS receipt footer', 'textarea', 'md:col-span-2')}
        {f('invoice_terms', 'Invoice terms & conditions', 'textarea', 'md:col-span-2')}
      </fieldset>
    </div>
  );
}

export function Account() {
  const toast = useToast();
  const { profile } = useAuth();
  const [pw, setPw] = useState('');
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="My account" subtitle={`${profile?.full_name} · Username: ${profile?.username ?? '—'} · ${profile?.role}`} />
      <div className="card space-y-4 p-6">
        <Field label="New password (min 8 characters)"><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <button className="btn-primary" disabled={pw.length < 8} onClick={async () => {
          const { error } = await supabase.auth.updateUser({ password: pw });
          if (error) toast('err', error.message); else { toast('ok', 'Password changed'); setPw(''); }
        }}>Change password</button>
      </div>
    </div>
  );
}

// =====================================================================
// Customer / supplier price lists
// =====================================================================
export function PriceList({ kind }: { kind: 'customer' | 'supplier' }) {
  const toast = useToast();
  const table = kind === 'customer' ? 'customer_prices' : 'supplier_prices';
  const [party, setParty] = useState<Row | null>(null);
  const { data = [], refetch } = useQuery({
    queryKey: [table, party?.id],
    enabled: !!party,
    queryFn: async () => (await supabase.from(table).select('*, product:products(code, name, sell_price, cost_price)').eq(`${kind}_id`, party!.id).order('id')).data ?? [],
  });
  async function add(p: Row) {
    const { error } = await supabase.from(table).upsert({ [`${kind}_id`]: party!.id, product_id: p.id, price: kind === 'customer' ? p.sell_price : p.cost_price }, { onConflict: `${kind}_id,product_id` });
    if (error) toast('err', errorMessage(error));
    refetch();
  }
  async function setPrice(id: number, price: number) {
    const { error } = await supabase.from(table).update({ price }).eq('id', id);
    if (error) toast('err', errorMessage(error));
  }
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={kind === 'customer' ? 'Customer Price' : 'Supplier Price'} subtitle={kind === 'customer' ? 'Special selling prices per customer (used automatically on quotes, orders, invoices, POS and the salesman app)' : 'Agreed purchase prices per supplier (used automatically on purchase documents)'} />
      <div className="card mb-4 grid gap-3 p-4 md:grid-cols-2">
        <Field label={kind === 'customer' ? 'Customer' : 'Supplier'}><PartyPicker table={kind === 'customer' ? 'customers' : 'suppliers'} value={party} onChange={setParty} /></Field>
        {party && <Field label="Add product"><ProductPicker onPick={add} /></Field>}
      </div>
      {party && (
        <div className="card overflow-hidden">
          {!data.length ? <Empty>No special prices yet</Empty> : (
            <table className="table">
              <thead><tr><th>Product</th><th className="num">{kind === 'customer' ? 'List price' : 'Last cost'}</th><th className="w-40 num">Special price</th><th className="w-10" /></tr></thead>
              <tbody>
                {data.map((r: Row) => (
                  <tr key={r.id}>
                    <td>{r.product.code} · {r.product.name}</td>
                    <td className="num text-ink-400">{money(kind === 'customer' ? r.product.sell_price : r.product.cost_price)}</td>
                    <td><input type="number" step="any" min="0" className="input num py-1.5" defaultValue={r.price} onBlur={(e) => setPrice(r.id, Number(e.target.value))} /></td>
                    <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={async () => { await supabase.from(table).delete().eq('id', r.id); refetch(); }}><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

// =====================================================================
// Data import (CSV)
// =====================================================================
const IMPORTS: Record<string, { label: string; table: string; columns: string[]; numeric: string[] }> = {
  products: { label: 'Products', table: 'products', columns: ['code', 'barcode', 'name', 'category', 'sub_category', 'brand', 'uom', 'pcs_per_carton', 'cost_price', 'sell_price', 'wholesale_price', 'min_stock'], numeric: ['pcs_per_carton', 'cost_price', 'sell_price', 'wholesale_price', 'min_stock'] },
  customers: { label: 'Customers', table: 'customers', columns: ['code', 'name', 'contact_person', 'phone', 'email', 'address', 'postal_code', 'terms_days', 'credit_limit'], numeric: ['terms_days', 'credit_limit'] },
  suppliers: { label: 'Suppliers', table: 'suppliers', columns: ['code', 'name', 'contact_person', 'phone', 'email', 'address', 'terms_days'], numeric: ['terms_days'] },
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** Unique short code for a new lookup row, e.g. "Soft Drinks" -> "SOF", "SOF2"… */
function makeCode(name: string, taken: Set<string>) {
  const base = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'X';
  let code = base;
  for (let n = 2; taken.has(code); n++) code = `${base}${n}`;
  taken.add(code);
  return code;
}

/**
 * Products CSV: turn category / sub_category / brand / uom names (or codes) into ids,
 * creating any that do not exist yet, and number products that have no code.
 */
async function resolveProductRows(rows: Row[]): Promise<Row[]> {
  const load = async (t: string) => ((await supabase.from(t).select('id, code, name, parent_id').limit(10000)).data ?? []) as Row[];
  const loadSimple = async (t: string) => ((await supabase.from(t).select('id, code, name').limit(10000)).data ?? []) as Row[];
  const [cats, brands, uoms] = await Promise.all([load('categories'), loadSimple('brands'), loadSimple('uoms')]);
  const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
  const find = (list: Row[], v: string, parent?: number | null) =>
    list.find((x) => (parent === undefined || (x.parent_id ?? null) === parent) && (norm(x.name) === norm(v) || norm(x.code) === norm(v)));

  async function ensure(table: string, list: Row[], name: string, parent?: number | null): Promise<Row> {
    const hit = find(list, name, parent);
    if (hit) return hit;
    const taken = new Set(list.map((x) => String(x.code).toUpperCase()));
    const rec: Row = { code: makeCode(name, taken), name: name.trim() };
    if (parent !== undefined) rec.parent_id = parent;
    const { data, error } = await supabase.from(table).insert(rec).select(parent !== undefined ? 'id, code, name, parent_id' : 'id, code, name').single();
    if (error) throw new Error(`Could not create ${table.replace(/s$/, '')} "${name}": ${errorMessage(error)}`);
    list.push(data as unknown as Row);
    return data as unknown as Row;
  }

  const out: Row[] = [];
  const needCode = new Map<string, Row[]>(); // prefix -> rows without code
  for (const r of rows) {
    const o: Row = { ...r };
    const catName = String(r.category ?? '').trim();
    const subName = String(r.sub_category ?? '').trim();
    let prefix = 'P';
    if ('category' in r) o.category_id = null;
    if (catName) {
      const main = await ensure('categories', cats, catName, null);
      prefix = main.code;
      o.category_id = main.id;
      if (subName) o.category_id = (await ensure('categories', cats, subName, main.id)).id;
    }
    if ('brand' in r) o.brand_id = null;
    if (r.brand) o.brand_id = (await ensure('brands', brands, String(r.brand))).id;
    if ('uom' in r) o.uom_id = null;
    if (r.uom) o.uom_id = (await ensure('uoms', uoms, String(r.uom))).id;
    delete o.category; delete o.sub_category; delete o.brand; delete o.uom;
    if ('pcs_per_carton' in o) o.pcs_per_carton = Number(o.pcs_per_carton) || 1;
    if (!o.code) needCode.set(prefix, [...(needCode.get(prefix) ?? []), o]);
    out.push(o);
  }
  for (const [prefix, list] of needCode) {
    const codes = await nextProductCodes(prefix, list.length);
    list.forEach((o, i) => { o.code = codes[i]; });
  }
  return out;
}

export function DataImport() {
  const toast = useToast();
  const [kind, setKind] = useState('products');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const cfg = IMPORTS[kind];

  function onFile(f: File) {
    f.text().then((t) => {
      const [header, ...data] = parseCsv(t);
      const keys = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
      setRows(data.map((r) => {
        const o: Row = {};
        keys.forEach((k, i) => { if (cfg.columns.includes(k)) o[k] = cfg.numeric.includes(k) ? Number(r[i] || 0) : (r[i]?.trim() || null); });
        if (o.code) o.code = String(o.code).toUpperCase();
        return o;
      }).filter((o) => o.name && (o.code || kind === 'products')));
    });
  }
  async function run() {
    setBusy(true);
    let done = 0;
    let data = rows;
    if (kind === 'products') {
      try { data = await resolveProductRows(rows); }
      catch (e) { toast('err', (e as Error).message); setBusy(false); return; }
    }
    for (let i = 0; i < data.length; i += 200) {
      const { error } = await supabase.from(cfg.table).upsert(data.slice(i, i + 200), { onConflict: 'code' });
      if (error) { toast('err', `Row ${i + 1}+: ${errorMessage(error)}`); break; }
      done += Math.min(200, rows.length - i);
    }
    toast('ok', `Imported ${done} ${cfg.label.toLowerCase()}`);
    setBusy(false);
    setRows([]);
  }
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(cfg.columns.join(',') + '\n')}`;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Data Import" subtitle="Bring products, customers or suppliers from Excel (save as CSV). Existing codes are updated." />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Import"><select className="input w-48" value={kind} onChange={(e) => { setKind(e.target.value); setRows([]); }}>{Object.entries(IMPORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        <a className="btn-secondary" href={template} download={`${kind}-template.csv`}>Download template</a>
        <label className="btn-primary cursor-pointer"><Upload size={15} /> Choose CSV<input type="file" accept=".csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></label>
        {rows.length > 0 && <button className="btn-gold" onClick={run} disabled={busy}>{busy ? 'Importing…' : `Import ${rows.length} rows`}</button>}
      </div>
      <p className="mb-3 text-xs text-ink-400">
        Columns: {cfg.columns.join(', ')}.{' '}
        {kind === 'products'
          ? <>Only <b>name</b> is required. Leave <b>code</b> empty to auto-number by category (e.g. BEV-0001). Category, sub category, brand and UOM can be names or codes — missing ones are created automatically.</>
          : <>Only <b>code</b> and <b>name</b> are required.</>}
      </p>
      {rows.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table"><thead><tr>{cfg.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 100).map((r, i) => <tr key={i}>{cfg.columns.map((c) => <td key={c}>{r[c] ?? ''}</td>)}</tr>)}</tbody></table>
          {rows.length > 100 && <div className="p-3 text-xs text-ink-400">…and {rows.length - 100} more</div>}
        </div>
      )}
    </div>
  );
}

// =====================================================================
// Opening balances
// =====================================================================
export function OpeningBalances() {
  const toast = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [party, setParty] = useState<Row | null>(null);
  const [amount, setAmount] = useState(0);
  const [asOf, setAsOf] = useState(isoDate());
  const list = useTable('opening_balances', { build: (q) => q.order('id', { ascending: false }).limit(200) });
  const { data: names = {} } = useQuery({
    queryKey: ['ob-names', list.data?.items.length],
    queryFn: async () => {
      const [c, s] = await Promise.all([supabase.from('customers').select('id, name'), supabase.from('suppliers').select('id, name')]);
      return { CUSTOMER: Object.fromEntries((c.data ?? []).map((x) => [x.id, x.name])), SUPPLIER: Object.fromEntries((s.data ?? []).map((x) => [x.id, x.name])) } as Record<string, Record<number, string>>;
    },
  });
  async function save() {
    try {
      await rpc('create_opening_balance', { p_party_type: type, p_party_id: party!.id, p_amount: amount, p_as_of: asOf });
      toast('ok', 'Opening balance saved');
      setParty(null); setAmount(0);
      qc.invalidateQueries();
    } catch (e) { toast('err', (e as Error).message); }
  }
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Opening Balance" subtitle="Carry forward unpaid balances from your old system. Each entry becomes an invoice / GRN that can be paid normally." />
      <div className="card mb-4 grid items-end gap-3 p-4 md:grid-cols-5">
        <Field label="Type"><select className="input" value={type} onChange={(e) => { setType(e.target.value as 'CUSTOMER'); setParty(null); }}><option value="CUSTOMER">Customer</option><option value="SUPPLIER">Supplier</option></select></Field>
        <Field label={type === 'CUSTOMER' ? 'Customer' : 'Supplier'} className="md:col-span-2"><PartyPicker table={type === 'CUSTOMER' ? 'customers' : 'suppliers'} value={party} onChange={setParty} /></Field>
        <Field label="Amount"><input type="number" step="any" min="0" className="input num" value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
        <Field label="As of"><input type="date" className="input" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
        <button className="btn-primary md:col-start-5" disabled={!party || !(amount > 0)} onClick={save}>Add balance</button>
      </div>
      <div className="card overflow-hidden">
        {!list.data?.items.length ? <Empty>No opening balances</Empty> : (
          <table className="table"><thead><tr><th>Type</th><th>Party</th><th>As of</th><th className="num">Amount</th><th>Document</th></tr></thead>
            <tbody>{list.data.items.map((o) => (
              <tr key={o.id}><td>{o.party_type}</td><td>{names[o.party_type]?.[o.party_id]}</td><td>{dateFmt(o.as_of)}</td><td className="num">{money(o.amount)}</td>
                <td><Link className="text-gold-600" to={`${o.party_type === 'CUSTOMER' ? '/sales' : '/purchase'}/doc/${o.doc_id}`}>View</Link></td></tr>
            ))}</tbody></table>
        )}
      </div>
    </div>
  );
}

// =====================================================================
// POS settlements
// =====================================================================
export function PosSessions() {
  const [view, setView] = useState<number | null>(null);
  const list = useTable('cash_sessions', {
    select: '*, user:profiles(full_name), location:locations(name)',
    build: (q) => q.order('id', { ascending: false }).limit(200),
  });
  const { data: sum } = useQuery({ queryKey: ['settle', view], enabled: !!view, queryFn: () => rpc<Row>('pos_session_summary', { p_session: view }) });
  return (
    <div>
      <PageHeader title="POS Settlements" subtitle="Cash register shifts with expected vs counted cash" />
      <div className="card overflow-hidden">
        {list.isLoading ? <Loading /> : !list.data?.items.length ? <Empty /> : (
          <table className="table">
            <thead><tr><th>#</th><th>Cashier</th><th>Location</th><th>Opened</th><th>Closed</th><th className="num">Expected</th><th className="num">Counted</th><th className="num">Diff</th><th /></tr></thead>
            <tbody>
              {list.data.items.map((s) => {
                const diff = s.counted_cash != null ? s.counted_cash - s.expected_cash : null;
                return (
                  <tr key={s.id} className="cursor-pointer" onClick={() => setView(s.id)}>
                    <td>{s.id}</td><td>{s.user?.full_name}</td><td>{s.location?.name}</td>
                    <td>{dateTimeFmt(s.opened_at)}</td><td>{s.closed_at ? dateTimeFmt(s.closed_at) : <Badge color="green">Open</Badge>}</td>
                    <td className="num">{s.expected_cash != null ? money(s.expected_cash) : ''}</td>
                    <td className="num">{s.counted_cash != null ? money(s.counted_cash) : ''}</td>
                    <td className={`num font-medium ${diff && Math.abs(diff) > 0.004 ? 'text-rose-600' : ''}`}>{diff != null ? money(diff) : ''}</td>
                    <td className="text-xs text-gold-600">View</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <Modal open={!!view} onClose={() => setView(null)} title={`Settlement #${view}`} footer={<button className="btn-secondary" onClick={() => window.print()}><Printer size={15} /> Print</button>}>
        {sum ? <SettlementReport sum={sum} /> : <Loading />}
      </Modal>
    </div>
  );
}

// =====================================================================
// Logo upload (Settings)
// =====================================================================
function LogoUpload({ value, onChange }: { value: string | null; onChange: (url: string | null) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function upload(file: File) {
    setBusy(true);
    try {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `_brand/logo-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('product-images').upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(error.message);
      onChange(supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl);
      toast('ok', 'Logo uploaded — click Save');
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <span className="label">Company logo (PNG with transparent background looks best)</span>
      <div className="flex items-center gap-4 rounded-xl border border-dashed border-ink-200 p-3">
        <div className="flex h-20 w-36 items-center justify-center rounded-lg bg-brand-800 p-2">
          {value ? <img src={value} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-brand-200">No logo</span>}
        </div>
        <div className="flex gap-2">
          <label className="btn-secondary cursor-pointer">{busy ? 'Uploading…' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
          {value && <button type="button" className="btn-ghost text-rose-600" onClick={() => onChange(null)}>Remove</button>}
        </div>
      </div>
    </div>
  );
}
