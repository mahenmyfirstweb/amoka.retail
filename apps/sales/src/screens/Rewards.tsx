/**
 * My Rewards — the salesman's monthly sales & collection targets, live progress, points per month,
 * the year total and (once the office sets the value of a point) the estimated year-end bonus.
 * Admin / manager with the "rewards" permission see every salesman.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, Lock } from 'lucide-react';
import { supabase, rpc } from '../lib/supabase';
import { useStore } from '../lib/store';
import { money } from '../lib/format';
import { TopBar } from '../ui';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pts = (v: unknown) => Number(v ?? 0).toLocaleString('en-SG', { maximumFractionDigits: 1 });

function Progress({ label, actual, target, pct, cur }: { label: string; actual: number; target: number; pct: number | null; cur: string }) {
  const p = pct === null || pct === undefined ? null : Number(pct);
  const color = p === null ? 'bg-ink-200' : p >= 100 ? 'bg-emerald-500' : p >= 80 ? 'bg-amber-400' : 'bg-rose-400';
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-semibold text-ink-800">{label}</span>
        <span className={`text-base font-bold tabular-nums ${p === null ? 'text-ink-400' : p >= 100 ? 'text-emerald-700' : p >= 80 ? 'text-amber-700' : 'text-rose-600'}`}>{p === null ? 'no target' : `${p.toFixed(1)}%`}</span>
      </div>
      <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-ink-100"><div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, p ?? 0)}%` }} /></div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-ink-500">
        <span>{cur} {money(actual)}</span><span>target {cur} {money(target)}</span>
      </div>
      {p !== null && p < 100 && target > 0 && <div className="text-[11px] text-ink-400">{cur} {money(target - actual)} more to reach 100%</div>}
    </div>
  );
}

export function Rewards() {
  const { profile, settings, online } = useStore();
  const [year, setYear] = useState(new Date().getFullYear());
  const cur = settings?.currency ?? '';
  const ym = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['my-rewards', year],
    enabled: online,
    queryFn: () => rpc<Row[]>('reward_progress', { p_year: year, p_user: null }),
  });
  const { data: rule } = useQuery({
    queryKey: ['reward-rule', year],
    enabled: online,
    queryFn: async () => (await supabase.from('reward_rules').select('*').eq('year', year).maybeSingle()).data as Row | null,
  });
  const value = Number(rule?.point_value ?? 0);
  const team = data.some((r) => r.user_id !== profile?.id);   // admin / manager: everyone

  if (!online) return <div><TopBar title="My Rewards" back /><div className="p-6 text-center text-sm text-ink-400">Connect to the internet to see your rewards.</div></div>;

  const header = (
    <div className="flex items-center justify-between px-1">
      <select className="input w-28 py-1.5" value={year} onChange={(e) => setYear(Number(e.target.value))}>
        {[0, 1, 2].map((i) => new Date().getFullYear() - i).map((y) => <option key={y}>{y}</option>)}
      </select>
      <span className="text-xs text-ink-400">Points = % of target · {Number(rule?.sales_weight ?? 40)}% sales + {Number(rule?.collection_weight ?? 60)}% collection</span>
    </div>
  );

  if (team) {
    const people = new Map<string, { name: string; total: number; now: Row | null }>();
    for (const r of data) {
      const p = people.get(r.user_id) ?? { name: r.name, total: 0, now: null };
      p.total += Number(r.total);
      if (String(r.month).slice(0, 7) === ym) p.now = r;
      people.set(r.user_id, p);
    }
    return (
      <div className="pb-6">
        <TopBar title="Salesman Rewards" back />
        <div className="space-y-3 p-3">
          {header}
          {isLoading ? <div className="p-6 text-center text-sm text-ink-400">Loading…</div> : error ? <div className="p-4 text-sm text-rose-600">{(error as Error).message}</div>
            : ![...people.keys()].length ? <div className="card p-6 text-center text-sm text-ink-400">No targets set for {year}.</div>
            : [...people.entries()].sort((a, b) => b[1].total - a[1].total).map(([id, p]) => (
              <div key={id} className="card space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-ink-900">{p.name}</div>
                  <div className="text-right"><div className="text-lg font-bold text-brand-700">{pts(p.total)} pts</div>{value > 0 && <div className="text-xs text-ink-500">≈ {cur} {money(p.total * value)}</div>}</div>
                </div>
                {p.now && <>
                  <Progress label="Sales this month" actual={Number(p.now.sales)} target={Number(p.now.sales_target)} pct={p.now.sales_pct} cur={cur} />
                  <Progress label="Collection this month" actual={Number(p.now.collection)} target={Number(p.now.collection_target)} pct={p.now.collection_pct} cur={cur} />
                </>}
              </div>
            ))}
        </div>
      </div>
    );
  }

  const now = data.find((r) => String(r.month).slice(0, 7) === ym);
  const total = data.reduce((s, r) => s + Number(r.total), 0);
  const byMonth = [...data].sort((a, b) => String(b.month).localeCompare(String(a.month)));
  return (
    <div className="pb-6">
      <TopBar title="My Rewards" back />
      <div className="space-y-3 p-3">
        {header}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 to-brand-500 p-5 text-white">
          <Award className="absolute -right-3 -top-3 h-24 w-24 text-white/10" />
          <div className="text-xs uppercase tracking-wider text-gold-300">Total points {year}</div>
          <div className="mt-1 text-4xl font-bold tabular-nums">{pts(total)}</div>
          <div className="mt-1 text-sm text-white/80">{value > 0 ? <>Estimated bonus <b className="text-white">{cur} {money(total * value)}</b> ({cur} {value} per point)</> : 'Bonus is worked out at year end from your total points'}</div>
        </div>

        {isLoading ? <div className="p-6 text-center text-sm text-ink-400">Loading…</div> : error ? <div className="p-4 text-sm text-rose-600">{(error as Error).message}</div> : <>
          {year === new Date().getFullYear() && (now ? (
            <div className="card space-y-4 p-4">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-ink-900">This month · {MONTHS[new Date().getMonth()]}</div>
                <div className="rounded-full bg-brand-50 px-3 py-1 text-sm font-bold text-brand-700">{pts(now.total)} pts</div>
              </div>
              <Progress label="Sales" actual={Number(now.sales)} target={Number(now.sales_target)} pct={now.sales_pct} cur={cur} />
              <Progress label="Collection" actual={Number(now.collection)} target={Number(now.collection_target)} pct={now.collection_pct} cur={cur} />
              <div className="text-[11px] text-ink-400">Updates as you make invoices and collect payments. Collection counts every payment you collect this month (old or new invoices).</div>
            </div>
          ) : <div className="card p-4 text-center text-sm text-ink-400">No target set for this month yet.</div>)}

          {byMonth.length > 0 && (
            <div className="card divide-y divide-ink-100">
              <div className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink-400">Month by month</div>
              {byMonth.map((r) => (
                <div key={String(r.month)} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <div>
                    <div className="font-medium text-ink-900">{MONTHS[Number(String(r.month).slice(5, 7)) - 1]} {String(r.month).slice(0, 4)} {r.locked && <Lock size={12} className="ml-1 inline text-ink-400" />}</div>
                    <div className="text-xs text-ink-400">Sales {r.sales_pct === null ? '—' : `${Number(r.sales_pct).toFixed(0)}%`} · Collection {r.collection_pct === null ? '—' : `${Number(r.collection_pct).toFixed(0)}%`}{Number(r.adjust) ? ` · adj ${pts(r.adjust)}` : ''}</div>
                    {r.note && <div className="text-[11px] text-ink-400">{r.note}</div>}
                  </div>
                  <div className={`text-base font-bold tabular-nums ${r.locked ? 'text-ink-900' : 'text-ink-400'}`}>{pts(r.total)}</div>
                </div>
              ))}
              <div className="px-4 py-2 text-[11px] text-ink-400"><Lock size={10} className="inline" /> = final (locked by the office). Grey = still changing.</div>
            </div>
          )}
        </>}
      </div>
    </div>
  );
}
