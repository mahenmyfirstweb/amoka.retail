/**
 * Salesman Rewards
 *  - Targets: sales + collection target per salesman per month (copy last month / same for the rest of the year).
 *  - Monthly Results: live % and points; lock the month at month end (points frozen, adjust with a note).
 *  - Year Bonus: points per month, year total, point value (decided at year end) and amount; mark paid.
 * Points = % of target (max 150%), weighted 40% sales + 60% collection (set per year).
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Lock, Save, Unlock } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { dateFmt, money } from '../lib/format';
import { Badge, Empty, ErrorBox, Loading, PageHeader, Tabs, useToast } from '../components/ui';
import { ExportButtons } from '../components/ExportButtons';
import { useUrlState } from '../lib/urlState';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const first = (ym: string) => `${ym}-01`;
const addMonths = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthName = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const num = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0;
const pts = (v: unknown) => Number(v ?? 0).toLocaleString('en-SG', { maximumFractionDigits: 2 });

function useProgress(year: number) {
  return useQuery({
    queryKey: ['rewards', 'progress', year],
    queryFn: () => rpc<Row[]>('reward_progress', { p_year: year, p_user: null }),
  });
}

export default function Rewards() {
  const [tab, setTab] = useUrlState('tab', 'results');
  const [ym, setYm] = useUrlState('month', thisMonth());
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Salesman Rewards" subtitle="Monthly sales & collection targets → points → year-end bonus" />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'results', label: 'Monthly Results' }, { key: 'targets', label: 'Targets' }, { key: 'year', label: 'Year Bonus' }]} />
      {tab !== 'year' && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button className="btn-secondary btn-sm" onClick={() => setYm(addMonths(ym, -1))}>‹</button>
          <input type="month" className="input w-44" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} />
          <button className="btn-secondary btn-sm" onClick={() => setYm(addMonths(ym, 1))}>›</button>
          <span className="text-sm font-semibold text-ink-700">{monthName(ym)}</span>
        </div>
      )}
      {tab === 'targets' && <Targets ym={ym} />}
      {tab === 'results' && <Results ym={ym} />}
      {tab === 'year' && <YearBonus defaultYear={Number(ym.slice(0, 4))} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function Targets({ ym }: { ym: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [rows, setRows] = useState<Record<string, { s: string; c: string }>>({});
  const [busy, setBusy] = useState(false);
  const people = useQuery({
    queryKey: ['rewards', 'people'],
    queryFn: async () => ((await supabase.from('profiles').select('id, full_name, role, is_active').order('full_name')).data ?? []) as Row[],
  });
  const targets = useQuery({
    queryKey: ['rewards', 'targets', ym],
    queryFn: async () => ((await supabase.from('reward_targets').select('*').in('month', [first(ym), first(addMonths(ym, -1))])).data ?? []) as Row[],
  });
  const cur = useMemo(() => (targets.data ?? []).filter((t) => t.month === first(ym)), [targets.data, ym]);
  const prev = useMemo(() => (targets.data ?? []).filter((t) => t.month === first(addMonths(ym, -1))), [targets.data, ym]);
  useEffect(() => {
    const r: Record<string, { s: string; c: string }> = {};
    for (const t of cur) r[t.user_id] = { s: String(Number(t.sales_target) || ''), c: String(Number(t.collection_target) || '') };
    setRows(r);
  }, [cur]);
  // salesmen (active SALESMAN role) + anyone who already has a target
  const list = (people.data ?? []).filter((p) => (p.is_active && String(p.role).toUpperCase() === 'SALESMAN') || cur.some((t) => t.user_id === p.id));
  const set = (id: string, k: 's' | 'c', v: string) => setRows((r) => ({ ...r, [id]: { s: r[id]?.s ?? '', c: r[id]?.c ?? '', [k]: v.replace(/[^0-9.]/g, '') } }));

  async function save(toYearEnd = false) {
    const months = [ym];
    if (toYearEnd) for (let m = addMonths(ym, 1); m.slice(0, 4) === ym.slice(0, 4); m = addMonths(m, 1)) months.push(m);
    const up: Row[] = [], del: string[] = [];
    for (const p of list) {
      const r = rows[p.id];
      if (r && (num(r.s) > 0 || num(r.c) > 0)) for (const m of months) up.push({ user_id: p.id, month: first(m), sales_target: num(r.s), collection_target: num(r.c) });
      else del.push(p.id);
    }
    setBusy(true);
    try {
      if (up.length) { const { error } = await supabase.from('reward_targets').upsert(up, { onConflict: 'user_id,month' }); if (error) throw error; }
      if (del.length) { const { error } = await supabase.from('reward_targets').delete().eq('month', first(ym)).in('user_id', del); if (error) throw error; }
      toast('ok', toYearEnd ? `Targets saved for ${monthName(ym)} to Dec` : `Targets saved for ${monthName(ym)}`);
      qc.invalidateQueries({ queryKey: ['rewards'] });
    } catch (e) { toast('err', errorMessage(e)); } finally { setBusy(false); }
  }

  if (people.isLoading || targets.isLoading) return <div className="card"><Loading /></div>;
  const tot = list.reduce((a, p) => ({ s: a.s + num(rows[p.id]?.s), c: a.c + num(rows[p.id]?.c) }), { s: 0, c: 0 });
  return (
    <div className="card mx-auto max-w-3xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
        <div className="text-sm font-semibold text-ink-800">Targets · {monthName(ym)}</div>
        <button className="btn-secondary btn-sm" disabled={!prev.length}
          onClick={() => { const r: Record<string, { s: string; c: string }> = {}; for (const t of prev) r[t.user_id] = { s: String(Number(t.sales_target) || ''), c: String(Number(t.collection_target) || '') }; setRows(r); }}>
          <Copy size={14} /> Copy last month
        </button>
      </div>
      <table className="table">
        <thead><tr><th>Salesman</th><th className="num w-48">Sales target</th><th className="num w-48">Collection target</th></tr></thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id}>
              <td className="font-medium text-ink-900">{p.full_name}{!p.is_active && <span className="ml-2 text-xs text-ink-400">(inactive)</span>}</td>
              <td className="py-1.5"><input className="input num" inputMode="decimal" placeholder="0" value={rows[p.id]?.s ?? ''} onChange={(e) => set(p.id, 's', e.target.value)} /></td>
              <td className="py-1.5"><input className="input num" inputMode="decimal" placeholder="0" value={rows[p.id]?.c ?? ''} onChange={(e) => set(p.id, 'c', e.target.value)} /></td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={3} className="text-center text-ink-400">No active salesmen</td></tr>}
        </tbody>
        <tfoot><tr className="font-semibold"><td className="text-right">Total</td><td className="num">{money(tot.s)}</td><td className="num">{money(tot.c)}</td></tr></tfoot>
      </table>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 px-4 py-3">
        <span className="mr-auto text-xs text-ink-400">Empty = no target (not counted for that month).</span>
        <button className="btn-secondary" disabled={busy} onClick={() => save(true)}>Save {monthName(ym)} → Dec</button>
        <button className="btn-primary" disabled={busy} onClick={() => save(false)}><Save size={15} /> Save</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function Bar({ pct }: { pct: number | null }) {
  if (pct === null || pct === undefined) return <span className="text-xs text-ink-300">no target</span>;
  const p = Number(pct);
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-ink-100"><div className={`h-full rounded-full ${p >= 100 ? 'bg-emerald-500' : p >= 80 ? 'bg-amber-400' : 'bg-rose-400'}`} style={{ width: `${Math.min(100, p)}%` }} /></div>
      <span className={`text-xs font-semibold tabular-nums ${p >= 100 ? 'text-emerald-700' : p >= 80 ? 'text-amber-700' : 'text-rose-600'}`}>{p.toFixed(1)}%</span>
    </div>
  );
}

function Results({ ym }: { ym: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const year = Number(ym.slice(0, 4));
  const prog = useProgress(year);
  const [edit, setEdit] = useState<Record<number | string, { adjust: string; note: string }>>({});
  const rows = (prog.data ?? []).filter((r) => String(r.month).slice(0, 7) === ym);
  const locked = rows.length > 0 && rows.every((r) => r.locked);
  const months = useQuery({
    queryKey: ['rewards', 'locked-rows', ym],
    queryFn: async () => ((await supabase.from('reward_months').select('id, user_id, adjust, note').eq('month', first(ym))).data ?? []) as Row[],
  });
  const future = ym > thisMonth();

  async function lock() {
    if (!confirm(`Lock ${monthName(ym)}? The points are frozen as they are now (you can still adjust them with a note, or unlock).`)) return;
    try { const n = await rpc<number>('reward_lock_month', { p_month: first(ym) }); toast('ok', `${monthName(ym)} locked · ${n} salesmen`); qc.invalidateQueries({ queryKey: ['rewards'] }); }
    catch (e) { toast('err', (e as Error).message); }
  }
  async function unlock() {
    if (!confirm(`Unlock ${monthName(ym)}? Points are worked out live again and adjustments are removed.`)) return;
    try { await rpc('reward_unlock_month', { p_month: first(ym) }); toast('ok', `${monthName(ym)} unlocked`); qc.invalidateQueries({ queryKey: ['rewards'] }); }
    catch (e) { toast('err', (e as Error).message); }
  }
  async function saveAdjust(userId: string) {
    const rec = (months.data ?? []).find((m) => m.user_id === userId);
    const e = edit[userId];
    if (!rec || !e) return;
    const { error } = await supabase.from('reward_months').update({ adjust: num(e.adjust), note: e.note.trim() || null }).eq('id', rec.id);
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'Adjustment saved');
    setEdit((x) => { const n = { ...x }; delete n[userId]; return n; });
    qc.invalidateQueries({ queryKey: ['rewards'] });
  }

  if (prog.isLoading) return <div className="card"><Loading /></div>;
  return (
    <div className="space-y-3">
      <ErrorBox error={prog.error} />
      <div className="flex flex-wrap items-center gap-3">
        {locked ? <Badge color="green"><Lock size={11} className="mr-1 inline" /> Locked — points frozen</Badge> : rows.length ? <Badge color="amber">Open — live figures, changes as invoices and payments come in</Badge> : null}
        <div className="ml-auto flex gap-2">
          <ExportButtons title={`Salesman Rewards · ${monthName(ym)}`} landscape />
          {rows.length > 0 && !future && (locked
            ? <button className="btn-secondary" onClick={unlock}><Unlock size={15} /> Unlock month</button>
            : <button className="btn-primary" onClick={lock}><Lock size={15} /> Lock month</button>)}
        </div>
      </div>
      <div className="card overflow-x-auto" data-report>
        {!rows.length ? <Empty>No targets for {monthName(ym)}. Set them on the Targets tab.</Empty> : (
          <table className="table">
            <thead><tr>
              <th>Salesman</th><th className="num">Sales target</th><th className="num">Sales</th><th>Sales %</th>
              <th className="num">Collection target</th><th className="num">Collected</th><th>Collection %</th>
              <th className="num">Points</th><th className="num">Adjust</th><th className="num">Total</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const e = edit[r.user_id];
                return (
                  <tr key={r.user_id}>
                    <td className="font-medium text-ink-900">{r.name}{r.note && <div className="text-[11px] text-ink-400">{r.note}</div>}</td>
                    <td className="num text-ink-500">{money(r.sales_target)}</td>
                    <td className="num font-medium">{money(r.sales)}</td>
                    <td><Bar pct={r.sales_pct} /></td>
                    <td className="num text-ink-500">{money(r.collection_target)}</td>
                    <td className="num font-medium">{money(r.collection)}</td>
                    <td><Bar pct={r.collection_pct} /></td>
                    <td className="num">{pts(r.points)}</td>
                    <td className="num">
                      {r.locked ? (e ? (
                        <div className="flex items-center justify-end gap-1">
                          <input className="input num w-20 py-1" value={e.adjust} onChange={(ev) => setEdit((x) => ({ ...x, [r.user_id]: { ...e, adjust: ev.target.value } }))} />
                          <input className="input w-36 py-1" placeholder="reason" value={e.note} onChange={(ev) => setEdit((x) => ({ ...x, [r.user_id]: { ...e, note: ev.target.value } }))} />
                          <button className="btn-primary btn-sm" onClick={() => saveAdjust(r.user_id)}>OK</button>
                        </div>
                      ) : (
                        <button className="text-sm text-brand-700 hover:underline" onClick={() => setEdit((x) => ({ ...x, [r.user_id]: { adjust: String(Number(r.adjust) || ''), note: r.note ?? '' } }))}>
                          {Number(r.adjust) ? pts(r.adjust) : 'adjust'}
                        </button>
                      )) : <span className="text-xs text-ink-300">lock first</span>}
                    </td>
                    <td className="num text-base font-bold text-brand-700">{pts(r.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-ink-400">
        Sales = invoices made by the salesman minus his sales returns (not cancelled) in the month. Collection = payments he collected in the month, for any invoice (this month or earlier).
        Points = % of target (max 150%) — 40% weight on sales, 60% on collection (change on the Year Bonus tab). Lock the month at month end so the points don't change later.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function YearBonus({ defaultYear }: { defaultYear: number }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [year, setYear] = useState(defaultYear);
  const prog = useProgress(year);
  const rules = useQuery({
    queryKey: ['rewards', 'rules', year],
    queryFn: async () => (await supabase.from('reward_rules').select('*').eq('year', year).maybeSingle()).data as Row | null,
  });
  const payouts = useQuery({
    queryKey: ['rewards', 'payouts', year],
    queryFn: async () => ((await supabase.from('reward_payouts').select('*').eq('year', year)).data ?? []) as Row[],
  });
  const [r, setR] = useState<Row>({});
  useEffect(() => { setR({ sales_weight: '40', collection_weight: '60', max_pct: '150', point_value: '', ...Object.fromEntries(Object.entries(rules.data ?? {}).map(([k, v]) => [k, v === null ? '' : String(Number(v) || v)])) }); }, [rules.data]);

  const people = useMemo(() => {
    const m = new Map<string, { name: string; months: (number | null)[]; locked: boolean[]; total: number }>();
    for (const x of prog.data ?? []) {
      const p = m.get(x.user_id) ?? { name: x.name, months: Array(12).fill(null), locked: Array(12).fill(false), total: 0 };
      const i = Number(String(x.month).slice(5, 7)) - 1;
      p.months[i] = Number(x.total); p.locked[i] = !!x.locked; p.total += Number(x.total);
      m.set(x.user_id, p);
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [prog.data]);
  const value = num(r.point_value);

  async function saveRules() {
    const sw = num(r.sales_weight), cw = num(r.collection_weight);
    if (sw + cw <= 0) return toast('err', 'Weights must add up to more than 0');
    const { error } = await supabase.from('reward_rules').upsert({ year, sales_weight: sw, collection_weight: cw, max_pct: num(r.max_pct) || 150, point_value: r.point_value === '' ? null : num(r.point_value), updated_at: new Date().toISOString() });
    if (error) return toast('err', errorMessage(error));
    toast('ok', `Rules saved for ${year}`);
    qc.invalidateQueries({ queryKey: ['rewards'] });
  }
  async function markPaid(userId: string, total: number) {
    if (!value) return toast('err', 'Set the point value first');
    if (!confirm(`Mark the ${year} bonus as paid: ${pts(total)} points × ${value} = ${money(total * value)}?`)) return;
    const { error } = await supabase.from('reward_payouts').upsert({ year, user_id: userId, points: total, point_value: value, amount: Math.round(total * value * 100) / 100, paid_at: new Date().toISOString(), paid_by: (await supabase.auth.getUser()).data.user?.id });
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'Marked as paid');
    qc.invalidateQueries({ queryKey: ['rewards'] });
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-4 p-4">
        <label className="block"><span className="label">Year</span>
          <select className="input w-28" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 3 + i).map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Sales weight %</span><input className="input num w-24" value={r.sales_weight ?? ''} onChange={(e) => setR({ ...r, sales_weight: e.target.value })} /></label>
        <label className="block"><span className="label">Collection weight %</span><input className="input num w-24" value={r.collection_weight ?? ''} onChange={(e) => setR({ ...r, collection_weight: e.target.value })} /></label>
        <label className="block"><span className="label">Max % counted</span><input className="input num w-24" value={r.max_pct ?? ''} onChange={(e) => setR({ ...r, max_pct: e.target.value })} /></label>
        <label className="block"><span className="label">Value of 1 point (SGD)</span><input className="input num w-32" placeholder="decide at year end" value={r.point_value ?? ''} onChange={(e) => setR({ ...r, point_value: e.target.value.replace(/[^0-9.]/g, '') })} /></label>
        <button className="btn-primary" onClick={saveRules}><Save size={15} /> Save rules</button>
        <div className="ml-auto"><ExportButtons title={`Salesman Rewards ${year}`} landscape /></div>
      </div>
      <ErrorBox error={prog.error} />
      <div className="card overflow-x-auto" data-report>
        {prog.isLoading ? <Loading /> : !people.length ? <Empty>No targets in {year} yet.</Empty> : (
          <table className="table">
            <thead><tr>
              <th>Salesman</th>{MONTHS.map((m) => <th key={m} className="num">{m}</th>)}
              <th className="num">Year points</th><th className="num">Bonus</th><th>Paid</th>
            </tr></thead>
            <tbody>
              {people.map(([id, p]) => {
                const paid = (payouts.data ?? []).find((x) => x.user_id === id);
                return (
                  <tr key={id}>
                    <td className="font-medium text-ink-900">{p.name}</td>
                    {p.months.map((v, i) => <td key={i} className={`num ${v === null ? 'text-ink-200' : p.locked[i] ? 'text-ink-800' : 'italic text-ink-400'}`} title={v !== null && !p.locked[i] ? 'Not locked yet (live)' : ''}>{v === null ? '—' : pts(v)}</td>)}
                    <td className="num text-base font-bold text-brand-700">{pts(p.total)}</td>
                    <td className="num font-semibold">{value ? money(p.total * value) : <span className="text-xs font-normal text-ink-400">set point value</span>}</td>
                    <td>{paid?.paid_at
                      ? <span className="text-xs text-emerald-700"><CheckCircle2 size={13} className="mr-1 inline" />{money(paid.amount)} · {dateFmt(paid.paid_at)}</span>
                      : <button className="btn-secondary btn-sm" disabled={!value} onClick={() => markPaid(id, p.total)}>Mark paid</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-ink-400">Grey italic = month not locked yet (live figures). Bonus = year points × value of 1 point. Salesmen see their own points (and the bonus estimate once the point value is set) in the sales app under “My Rewards”.</p>
    </div>
  );
}
