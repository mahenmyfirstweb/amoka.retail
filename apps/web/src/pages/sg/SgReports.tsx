/**
 * Singapore accounts — dashboard, journals, general ledger, trial balance, P&L, balance sheet, debtors/creditors ageing.
 * Works on the Singapore company chosen at the top right (Amoka / Star Lucents Pte Ltd).
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { rpc, supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { dateFmt } from '../../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Tabs, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import { finYear, gstQuarter, num, sgToday, sgd, taxForm, useAccounts, useSgBooks, useTrialBalance } from './sgLib';

function Head({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  const { company } = useSgBooks();
  return <PageHeader title={title} subtitle={[company?.name, sub].filter(Boolean).join(' · ')} actions={actions} />;
}
const Amt = ({ v, neg = false }: { v: number; neg?: boolean }) => <span className={(neg ? v > 0 : v < 0) ? 'text-rose-600' : ''}>{sgd(v)}</span>;

// ---------------------------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------------------------
export function SgFinanceDashboard() {
  const { companyId, settings, synced, syncError } = useSgBooks();
  const today = sgToday();
  const fy = finYear(today, settings?.fye_month ?? 12);
  const q = gstQuarter(today, settings?.gst_quarter_start ?? 1);
  const prevQ = gstQuarter(new Date(new Date(`${q.start}T00:00:00Z`).getTime() - 86400_000).toISOString().slice(0, 10), settings?.gst_quarter_start ?? 1);
  const tb = useTrialBalance(companyId, fy.start, today, synced);
  const f5 = useQuery({ queryKey: ['sg-f5', companyId, q.start], enabled: synced, queryFn: () => rpc<Row>('sg_gst_f5', { p_company: companyId, p_from: q.start, p_to: q.end }) });
  const filed = useQuery({ queryKey: ['sg-gst-returns', companyId], enabled: !!companyId, queryFn: async () => ((await supabase.from('sg_gst_returns').select('*').eq('company_id', companyId!)).data ?? []) as Row[] });
  const rows = tb.data ?? [];
  const bal = (sub: string) => rows.filter((r) => r.sub_type === sub).reduce((s, r) => s + num(r.closing), 0);
  const income = -rows.filter((r) => r.type === 'INCOME').reduce((s, r) => s + num(r.closing) - num(r.opening), 0);
  const expense = rows.filter((r) => r.type === 'EXPENSE').reduce((s, r) => s + num(r.closing) - num(r.opening), 0);
  const prevFiled = (filed.data ?? []).find((r) => r.period_start === prevQ.start)?.filed_on;
  const eciDue = (() => { const d = new Date(`${fy.end}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 3); return d.toISOString().slice(0, 10); })();
  const Card = ({ label, value, sub, tone = '' }: { label: string; value: string; sub?: string; tone?: string }) => (
    <div className="card p-4"><div className="text-xs uppercase tracking-wide text-ink-400">{label}</div><div className={`mt-1 text-xl font-semibold ${tone || 'text-ink-900'}`}>{value}</div>{sub && <div className="text-xs text-ink-500">{sub}</div>}</div>
  );
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Head title="Finance Dashboard" sub={`${fy.label} · GST quarter ${q.label}`} />
      <ErrorBox error={syncError} />
      {!tb.data ? <Loading /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card label="Bank & cash" value={sgd(bal('BANK') + bal('CASH'))} />
            <Card label="Trade debtors (to receive)" value={sgd(bal('AR'))} />
            <Card label="Trade creditors (to pay)" value={sgd(-bal('AP'))} />
            <Card label={`Profit ${fy.label} so far`} value={sgd(income - expense)} tone={income - expense < 0 ? 'text-rose-600' : 'text-emerald-700'} sub={`Revenue ${sgd(income)}`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card p-5">
              <div className="mb-2 text-sm font-semibold text-ink-900">GST this quarter (so far)</div>
              {f5.data ? (
                <div className="grid grid-cols-3 gap-3 text-sm">
                  <div><div className="text-xs text-ink-400">Output tax (box 6)</div><div className="font-semibold">{sgd(f5.data.box6)}</div></div>
                  <div><div className="text-xs text-ink-400">Input tax (box 7)</div><div className="font-semibold">{sgd(f5.data.box7)}</div></div>
                  <div><div className="text-xs text-ink-400">{num(f5.data.box8) >= 0 ? 'To pay IRAS' : 'Refund'}</div><div className={`font-semibold ${num(f5.data.box8) >= 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{sgd(Math.abs(num(f5.data.box8)))}</div></div>
                </div>
              ) : <Loading />}
              <Link to="/sg/gst-f5" className="mt-3 inline-block text-xs font-medium text-gold-700 hover:underline">Open GST F5 →</Link>
            </div>
            <div className="card p-5">
              <div className="mb-2 text-sm font-semibold text-ink-900">Due dates</div>
              <ul className="space-y-1.5 text-sm">
                <li className="flex items-center gap-2"><CalendarClock size={14} /> GST F5 {prevQ.label}: due <b>{dateFmt(prevQ.due)}</b> {prevFiled ? <Badge color="green">Filed</Badge> : prevQ.due < today ? <Badge color="red">Overdue</Badge> : <Badge color="gold">To file</Badge>}</li>
                <li className="flex items-center gap-2"><CalendarClock size={14} /> GST F5 {q.label}: due <b>{dateFmt(q.due)}</b></li>
                <li className="flex items-center gap-2"><CalendarClock size={14} /> Estimated Chargeable Income (ECI) {fy.label}: within 3 months after year end — <b>{dateFmt(eciDue)}</b></li>
                <li className="flex items-center gap-2"><CalendarClock size={14} /> Corporate tax return (YA {fy.ya}, {taxForm(income)}): <b>30 Nov {fy.ya}</b></li>
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className="btn-primary" to="/sg/bills"><Plus size={15} /> Bill / expense</Link>
            <Link className="btn-secondary" to="/sg/gst-f5">GST F5</Link>
            <Link className="btn-secondary" to="/sg/pl">Profit & Loss</Link>
            <Link className="btn-secondary" to="/sg/balance-sheet">Balance Sheet</Link>
            <Link className="btn-secondary" to="/sg/bank-rec">Bank reconciliation</Link>
            <Link className="btn-secondary" to="/sg/corporate-tax">Corporate tax</Link>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Trial balance
// ---------------------------------------------------------------------------------------------
export function SgTrialBalance() {
  const { companyId, synced } = useSgBooks();
  const [to, setTo] = useState(sgToday());
  const tb = useTrialBalance(companyId, null, to, synced);
  const rows = (tb.data ?? []).filter((r) => Math.abs(num(r.closing)) > 0.004);
  const dr = rows.reduce((s, r) => s + Math.max(0, num(r.closing)), 0);
  const cr = rows.reduce((s, r) => s + Math.max(0, -num(r.closing)), 0);
  return (
    <div className="mx-auto max-w-5xl">
      <Head title="Trial Balance" sub={`as at ${dateFmt(to)}`} actions={<ExportButtons title="Trial Balance" subtitle={`as at ${dateFmt(to)}`} />} />
      <div className="card mb-4 flex items-end gap-3 p-4"><Field label="As at"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
      <ErrorBox error={tb.error} />
      <div className="card overflow-x-auto" data-report>
        {!tb.data ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Code</th><th>Account</th><th>Type</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.account_id}><td>{r.code}</td><td><Link className="hover:underline" to={`/sg/ledger?account=${r.account_id}`}>{r.name}</Link></td><td className="text-xs text-ink-500">{r.type}</td>
                <td className="num">{num(r.closing) > 0 ? sgd(r.closing) : ''}</td><td className="num">{num(r.closing) < 0 ? sgd(-num(r.closing)) : ''}</td></tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={3} className="text-right">Total</td><td className="num">{sgd(dr)}</td><td className="num">{sgd(cr)}</td></tr></tfoot>
          </table>
        )}
      </div>
      {tb.data && Math.abs(dr - cr) > 0.009 && <ErrorBox error={`Out of balance by ${sgd(dr - cr)}`} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Profit & loss
// ---------------------------------------------------------------------------------------------
export function SgProfitLoss() {
  const { companyId, synced, settings } = useSgBooks();
  const fy = finYear(sgToday(), settings?.fye_month ?? 12);
  const [from, setFrom] = useState(fy.start);
  const [to, setTo] = useState(sgToday());
  const tb = useTrialBalance(companyId, from, to, synced);
  const mv = (r: Row) => num(r.debit) - num(r.credit);
  const inc = (tb.data ?? []).filter((r) => r.type === 'INCOME' && Math.abs(mv(r)) > 0.004);
  const exp = (tb.data ?? []).filter((r) => r.type === 'EXPENSE' && Math.abs(mv(r)) > 0.004);
  const cogs = exp.filter((r) => r.code < '6000');
  const opex = exp.filter((r) => r.code >= '6000');
  const totalInc = -inc.reduce((s, r) => s + mv(r), 0);
  const totalCogs = cogs.reduce((s, r) => s + mv(r), 0);
  const totalOpex = opex.reduce((s, r) => s + mv(r), 0);
  const gross = totalInc - totalCogs;
  const Line = ({ k, v, bold = false, sub = false }: { k: string; v: number; bold?: boolean; sub?: boolean }) => (
    <tr className={bold ? 'font-semibold' : ''}><td className={sub ? 'pl-8 text-ink-600' : ''}>{k}</td><td className="num"><Amt v={v} /></td></tr>
  );
  const sub = `${dateFmt(from)} – ${dateFmt(to)}`;
  return (
    <div className="mx-auto max-w-4xl">
      <Head title="Profit & Loss" sub={sub} actions={<ExportButtons title="Profit & Loss" subtitle={sub} />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="card overflow-x-auto" data-report>
        {!tb.data ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Particulars</th><th className="num">SGD</th></tr></thead>
            <tbody>
              {inc.map((r) => <Line key={r.account_id} k={r.name} v={-mv(r)} sub />)}
              <Line k="Revenue" v={totalInc} bold />
              {cogs.map((r) => <Line key={r.account_id} k={r.name} v={mv(r)} sub />)}
              <Line k="Gross profit" v={gross} bold />
              {opex.map((r) => <Line key={r.account_id} k={r.name} v={mv(r)} sub />)}
              <Line k="Total expenses" v={totalOpex} bold />
              <tr className="bg-ink-50 text-base font-semibold"><td>{gross - totalOpex >= 0 ? 'Net profit' : 'Net loss'}</td><td className="num"><Amt v={gross - totalOpex} /></td></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Balance sheet
// ---------------------------------------------------------------------------------------------
export function SgBalanceSheet() {
  const { companyId, synced, settings } = useSgBooks();
  const [to, setTo] = useState(sgToday());
  const fy = finYear(to, settings?.fye_month ?? 12);
  const tb = useTrialBalance(companyId, fy.start, to, synced);
  const rows = tb.data ?? [];
  const of = (t: string) => rows.filter((r) => r.type === t && Math.abs(num(r.closing)) > 0.004);
  const assets = of('ASSET'), liab = of('LIABILITY'), eq = of('EQUITY');
  // P&L of earlier years sits in retained earnings; this year's profit is shown separately
  const priorPl = -rows.filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE').reduce((s, r) => s + num(r.opening), 0);
  const yearPl = -rows.filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE').reduce((s, r) => s + num(r.closing) - num(r.opening), 0);
  const tA = assets.reduce((s, r) => s + num(r.closing), 0);
  const tL = -liab.reduce((s, r) => s + num(r.closing), 0);
  const tE = -eq.reduce((s, r) => s + num(r.closing), 0) + priorPl + yearPl;
  const Section = ({ title, list, sign, extra }: { title: string; list: Row[]; sign: 1 | -1; extra?: [string, number][] }) => (
    <>
      <tr className="bg-ink-50 font-semibold"><td colSpan={2}>{title}</td></tr>
      {list.map((r) => <tr key={r.account_id}><td className="pl-8">{r.code} {r.name}</td><td className="num"><Amt v={sign * num(r.closing)} /></td></tr>)}
      {(extra ?? []).map(([k, v]) => <tr key={k}><td className="pl-8">{k}</td><td className="num"><Amt v={v} /></td></tr>)}
    </>
  );
  return (
    <div className="mx-auto max-w-4xl">
      <Head title="Balance Sheet" sub={`as at ${dateFmt(to)}`} actions={<ExportButtons title="Balance Sheet" subtitle={`as at ${dateFmt(to)}`} />} />
      <div className="card mb-4 flex items-end gap-3 p-4"><Field label="As at"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
      <div className="card overflow-x-auto" data-report>
        {!tb.data ? <Loading /> : (
          <table className="table">
            <tbody>
              <Section title="Assets" list={assets} sign={1} />
              <tr className="font-semibold"><td>Total assets</td><td className="num">{sgd(tA)}</td></tr>
              <Section title="Liabilities" list={liab} sign={-1} />
              <tr className="font-semibold"><td>Total liabilities</td><td className="num">{sgd(tL)}</td></tr>
              <Section title="Equity" list={eq} sign={-1} extra={[['Profit of earlier years', priorPl], [`Profit for ${fy.label} to date`, yearPl]]} />
              <tr className="font-semibold"><td>Total equity</td><td className="num">{sgd(tE)}</td></tr>
              <tr className="bg-ink-50 font-semibold"><td>Liabilities + equity</td><td className="num">{sgd(tL + tE)}</td></tr>
            </tbody>
          </table>
        )}
      </div>
      {tb.data && Math.abs(tA - tL - tE) > 0.009 && <ErrorBox error={`Does not balance by ${sgd(tA - tL - tE)}`} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// General ledger
// ---------------------------------------------------------------------------------------------
export function SgLedger() {
  const { companyId, synced, settings } = useSgBooks();
  const accounts = useAccounts(companyId);
  const params = new URLSearchParams(location.search);
  const [acc, setAcc] = useState<number | ''>(Number(params.get('account')) || '');
  const fy = finYear(sgToday(), settings?.fye_month ?? 12);
  const [from, setFrom] = useState(fy.start);
  const [to, setTo] = useState(sgToday());
  const a = (accounts.data ?? []).find((x) => x.id === acc);
  const { data, isLoading } = useQuery({
    queryKey: ['sg-ledger', acc, from, to, synced],
    enabled: !!acc && synced,
    queryFn: async () => {
      const [open, lines] = await Promise.all([
        supabase.from('sg_journal_lines').select('debit, credit, j:sg_journals!inner(jdate)').eq('account_id', acc as number).lt('j.jdate', from),
        supabase.from('sg_journal_lines').select('id, debit, credit, memo, j:sg_journals!inner(id, jdate, journal_no, source, ref, narration)').eq('account_id', acc as number).gte('j.jdate', from).lte('j.jdate', to),
      ]);
      const ob = ((open.data ?? []) as Row[]).reduce((s, l) => s + num(l.debit) - num(l.credit), 0);
      const ls = ((lines.data ?? []) as Row[]).sort((x, y) => String(x.j.jdate).localeCompare(String(y.j.jdate)) || x.id - y.id);
      return { ob, ls };
    },
  });
  let bal = data?.ob ?? 0;
  return (
    <div className="mx-auto max-w-6xl">
      <Head title="General Ledger" sub={a ? `${a.code} ${a.name}` : undefined} actions={a ? <ExportButtons title={`Ledger ${a.code} ${a.name}`} subtitle={`${dateFmt(from)} – ${dateFmt(to)}`} /> : undefined} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Account"><select className="input" value={acc} onChange={(e) => setAcc(Number(e.target.value) || '')}><option value="">Choose…</option>{(accounts.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</select></Field>
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {!acc ? <div className="card"><Empty>Choose an account.</Empty></div> : (
        <div className="card overflow-x-auto" data-report>
          {isLoading || !data ? <Loading /> : (
            <table className="table">
              <thead><tr><th>Date</th><th>Journal</th><th>Particulars</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
              <tbody>
                <tr className="bg-ink-50 font-medium"><td>{dateFmt(from)}</td><td /><td>Opening balance</td><td /><td /><td className="num">{sgd(data.ob)}</td></tr>
                {data.ls.map((l) => { bal += num(l.debit) - num(l.credit); return (
                  <tr key={l.id}><td>{dateFmt(l.j.jdate)}</td><td>{l.j.journal_no}</td><td>{[l.j.narration, l.j.ref, l.memo].filter(Boolean).join(' · ')}</td>
                    <td className="num">{num(l.debit) ? sgd(l.debit) : ''}</td><td className="num">{num(l.credit) ? sgd(l.credit) : ''}</td><td className="num font-medium">{sgd(bal)}</td></tr>
                ); })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Journals (all) + manual journal
// ---------------------------------------------------------------------------------------------
export function SgJournals() {
  const { companyId, synced, settings } = useSgBooks();
  const qc = useQueryClient();
  const toast = useToast();
  const accounts = useAccounts(companyId);
  const fy = finYear(sgToday(), settings?.fye_month ?? 12);
  const [from, setFrom] = useState(fy.start);
  const [to, setTo] = useState(sgToday());
  const [source, setSource] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [form, setForm] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ['sg-journals', companyId, from, to, source, synced],
    enabled: !!companyId && synced,
    queryFn: async () => {
      let q = supabase.from('sg_journals').select('*, lines:sg_journal_lines(debit, credit, memo, account:sg_accounts(code, name))').eq('company_id', companyId!).gte('jdate', from).lte('jdate', to).order('jdate', { ascending: false }).order('id', { ascending: false }).limit(1000);
      if (source) q = q.eq('source', source);
      return ((await q).data ?? []) as Row[];
    },
  });
  async function saveManual() {
    setErr(null);
    try {
      await rpc('sg_save_manual_journal', { p: { company_id: companyId, jdate: form!.jdate, narration: form!.narration, ref: form!.ref, opening: !!form!.opening, lines: form!.lines } });
      toast('ok', 'Journal saved'); setForm(null); qc.invalidateQueries({ queryKey: ['sg-journals'] }); qc.invalidateQueries({ queryKey: ['sg-tb'] });
    } catch (e) { setErr((e as Error).message); }
  }
  async function remove(j: Row) {
    if (!confirm(`Delete journal ${j.journal_no}?`)) return;
    try { await rpc('sg_delete_manual_journal', { p_id: j.id }); setOpen(null); qc.invalidateQueries({ queryKey: ['sg-journals'] }); qc.invalidateQueries({ queryKey: ['sg-tb'] }); }
    catch (e) { toast('err', (e as Error).message); }
  }
  const total = (j: Row) => ((j.lines ?? []) as Row[]).reduce((s, l) => s + num(l.debit), 0);
  const fl = (form?.lines ?? []) as Row[];
  const dr = fl.reduce((s, l) => s + num(l.debit), 0), cr = fl.reduce((s, l) => s + num(l.credit), 0);
  const setLine = (i: number, k: string, v: unknown) => setForm((f) => ({ ...f, lines: (f!.lines as Row[]).map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  return (
    <div className="mx-auto max-w-6xl">
      <Head title="Journals" sub="Posted automatically from documents + manual journals"
        actions={<><ExportButtons title="Journals" landscape /><button className="btn-primary" onClick={() => setForm({ jdate: sgToday(), narration: '', lines: Array.from({ length: 4 }, () => ({ account_id: '', debit: '', credit: '', memo: '' })) })}><Plus size={15} /> Manual journal</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Source"><select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All</option>{['SALE', 'RETURN', 'RECEIPT', 'GRN', 'PRETURN', 'SPAY', 'BILL', 'VOUCHER', 'MANUAL', 'OPENING'].map((s) => <option key={s}>{s}</option>)}</select></Field>
      </div>
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No journals in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Journal</th><th>Source</th><th>Narration</th><th className="num">Amount</th></tr></thead>
            <tbody>{data.map((j) => (
              <tr key={j.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setOpen(j)}><td>{dateFmt(j.jdate)}</td><td className="font-medium">{j.journal_no}</td><td><Badge color={['MANUAL', 'OPENING'].includes(j.source) ? 'gold' : 'gray'}>{j.source}</Badge></td><td>{[j.narration, j.ref].filter(Boolean).join(' · ')}</td><td className="num">{sgd(total(j))}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title={`Journal ${open?.journal_no ?? ''}`} size="lg"
        footer={<>{open && ['MANUAL', 'OPENING'].includes(open.source) && <button className="btn-ghost mr-auto text-rose-600" onClick={() => remove(open)}><Trash2 size={14} /> Delete</button>}<button className="btn-secondary" onClick={() => setOpen(null)}>Close</button></>}>
        {open && <table className="table"><thead><tr><th>Account</th><th>Memo</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
          <tbody>{(open.lines as Row[]).map((l, i) => <tr key={i}><td>{l.account?.code} {l.account?.name}</td><td>{l.memo}</td><td className="num">{num(l.debit) ? sgd(l.debit) : ''}</td><td className="num">{num(l.credit) ? sgd(l.credit) : ''}</td></tr>)}</tbody></table>}
      </Modal>
      <Modal open={!!form} onClose={() => setForm(null)} title="Manual journal" size="xl"
        footer={<><span className={`mr-auto text-sm ${Math.abs(dr - cr) > 0.009 ? 'text-rose-600' : 'text-emerald-700'}`}>Debit {sgd(dr)} · Credit {sgd(cr)}</span><button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn-gold" onClick={saveManual}>Save journal</button></>}>
        {form && (
          <div className="space-y-3">
            <ErrorBox error={err} />
            <div className="grid gap-3 md:grid-cols-4">
              <Field label="Date"><input type="date" className="input" value={form.jdate} onChange={(e) => setForm({ ...form, jdate: e.target.value })} /></Field>
              <Field label="Narration" className="md:col-span-2"><input className="input" value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
              <label className="flex items-center gap-2 self-end pb-2.5 text-sm"><input type="checkbox" checked={!!form.opening} onChange={(e) => setForm({ ...form, opening: e.target.checked })} /> Opening balances</label>
            </div>
            <table className="table">
              <thead><tr><th>Account</th><th>Memo</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
              <tbody>{fl.map((l, i) => (
                <tr key={i}>
                  <td className="px-1 py-1"><select className="input w-full py-1.5" value={l.account_id} onChange={(e) => setLine(i, 'account_id', Number(e.target.value) || '')}><option value="">Account…</option>{(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></td>
                  <td className="px-1 py-1"><input className="input w-full py-1.5" value={l.memo} onChange={(e) => setLine(i, 'memo', e.target.value)} /></td>
                  <td className="px-1 py-1"><input className="input num w-28 py-1.5" inputMode="decimal" value={l.debit} onChange={(e) => setLine(i, 'debit', e.target.value.replace(/[^0-9.]/g, ''))} /></td>
                  <td className="px-1 py-1"><input className="input num w-28 py-1.5" inputMode="decimal" value={l.credit} onChange={(e) => setLine(i, 'credit', e.target.value.replace(/[^0-9.]/g, ''))} /></td>
                </tr>
              ))}</tbody>
            </table>
            <button className="btn-secondary btn-sm" onClick={() => setForm({ ...form, lines: [...fl, { account_id: '', debit: '', credit: '', memo: '' }] })}><Plus size={14} /> Line</button>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Debtors / creditors ageing (from the company's documents and bills)
// ---------------------------------------------------------------------------------------------
export function SgAging() {
  const { companyId } = useSgBooks();
  const [tab, setTab] = useState('debtors');
  const today = sgToday();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['sg-aging', companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const [inv, grn, bills, cinv] = await Promise.all([
        supabase.from('sales_docs').select('doc_no, doc_date, due_date, total, paid, credited, party:customers(name)').eq('company_id', companyId!).eq('type', 'INVOICE').neq('status', 'VOID'),
        supabase.from('purchase_docs').select('doc_no, doc_date, due_date, total, paid, credited, party:suppliers(name)').eq('company_id', companyId!).eq('type', 'GRN').neq('status', 'VOID'),
        supabase.from('sg_bills').select('bill_no, bill_date, total, supplier_name, paid_account_id, sup:suppliers(name)').eq('company_id', companyId!).is('paid_account_id', null),
        supabase.from('sg_invoices').select('invoice_no, inv_date, due_date, total, paid, cust_name').eq('company_id', companyId!).eq('status', 'ACTIVE'),
      ]);
      const err = inv.error ?? grn.error ?? bills.error;
      if (err) throw new Error(errorMessage(err));
      const open = (rows: Row[]) => rows.map((r) => ({ party: r.party?.name ?? '—', no: r.doc_no, due: String(r.due_date ?? r.doc_date).slice(0, 10), bal: num(r.total) - num(r.paid) - num(r.credited) })).filter((r) => r.bal > 0.004);
      return {
        debtors: [...open((inv.data ?? []) as Row[]),
          ...((cinv.data ?? []) as Row[]).map((r) => ({ party: r.cust_name ?? '—', no: r.invoice_no, due: String(r.due_date ?? r.inv_date).slice(0, 10), bal: num(r.total) - num(r.paid) })).filter((r) => r.bal > 0.004)],
        creditors: [...open((grn.data ?? []) as Row[]), ...((bills.data ?? []) as Row[]).map((b) => ({ party: b.sup?.name ?? b.supplier_name ?? '—', no: b.bill_no ?? 'Bill', due: b.bill_date, bal: num(b.total) }))],
      };
    },
  });
  const rows = (data?.[tab as 'debtors' | 'creditors'] ?? []);
  const byParty = useMemo(() => {
    const m = new Map<string, { party: string; b: number[]; total: number }>();
    for (const r of rows) {
      const days = Math.floor((new Date(today).getTime() - new Date(r.due).getTime()) / 86400_000);
      const k = days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
      const x = m.get(r.party) ?? { party: r.party, b: [0, 0, 0, 0, 0], total: 0 };
      x.b[k] += r.bal; x.total += r.bal; m.set(r.party, x);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [rows, today]);
  return (
    <div className="mx-auto max-w-6xl">
      <Head title="Debtors & Creditors Ageing" sub={`as at ${dateFmt(today)}`} actions={<><button className="btn-secondary" onClick={() => refetch()}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button><ExportButtons title={tab === 'debtors' ? 'Debtors ageing' : 'Creditors ageing'} /></>} />
      <div className="mb-4"><Tabs tabs={[{ key: 'debtors', label: 'Debtors (to receive)' }, { key: 'creditors', label: 'Creditors (to pay)' }]} value={tab} onChange={setTab} /></div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !byParty.length ? <Empty>Nothing outstanding.</Empty> : (
          <table className="table">
            <thead><tr><th>{tab === 'debtors' ? 'Customer' : 'Supplier'}</th><th className="num">Not due</th><th className="num">1–30</th><th className="num">31–60</th><th className="num">61–90</th><th className="num">90+</th><th className="num">Total</th></tr></thead>
            <tbody>{byParty.map((p) => <tr key={p.party}><td>{p.party}</td>{p.b.map((v, i) => <td key={i} className={`num ${i >= 3 && v > 0 ? 'text-rose-600' : ''}`}>{v ? sgd(v) : ''}</td>)}<td className="num font-semibold">{sgd(p.total)}</td></tr>)}</tbody>
            <tfoot><tr className="font-semibold"><td>Total</td>{[0, 1, 2, 3, 4].map((i) => <td key={i} className="num">{sgd(byParty.reduce((s, p) => s + p.b[i], 0))}</td>)}<td className="num">{sgd(byParty.reduce((s, p) => s + p.total, 0))}</td></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  );
}
