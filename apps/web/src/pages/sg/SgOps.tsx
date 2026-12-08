/**
 * Singapore accounts — bills (expenses, import of goods, import GST), bank reconciliation, GST F5 (IRAS),
 * corporate income tax estimate (ECI / Form C-S), chart of accounts, finance settings.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileSpreadsheet, Lock, Pencil, Plus, Trash2, Unlock } from 'lucide-react';
import { rpc, supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { dateFmt } from '../../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import { corporateTax, finYear, lastQuarters, num, sgToday, sgd, taxForm, useAccounts, useSgBooks, useTrialBalance } from './sgLib';
import { termsText } from './slInvoicePdf';
import { TermsInput } from './SlInvoices';

const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
function Head({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  const { company } = useSgBooks();
  return <PageHeader title={title} subtitle={[company?.name, sub].filter(Boolean).join(' · ')} actions={actions} />;
}
const GST_CODES: Record<string, string> = { TX: 'TX — 9% GST, claimable', BL: 'BL — GST not claimable (blocked)', NR: 'NR — supplier not GST registered', ZP: 'ZP — zero-rated purchase', OP: 'OP — out of scope' };

// ---------------------------------------------------------------------------------------------
// Bills
// ---------------------------------------------------------------------------------------------
export function SgBills() {
  const { companyId, company } = useSgBooks();
  const qc = useQueryClient();
  const toast = useToast();
  const accounts = useAccounts(companyId);
  const suppliers = useQuery({ queryKey: ['acc-sg-suppliers'], queryFn: async () => ((await supabase.from('suppliers').select('id, name').eq('is_active', true).order('name')).data ?? []) as Row[] });
  const [from, setFrom] = useState(`${sgToday().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(sgToday());
  const { data = [], isLoading } = useQuery({
    queryKey: ['sg-bills', companyId, from, to],
    enabled: !!companyId,
    queryFn: async () => ((await supabase.from('sg_bills').select('*, acc:sg_accounts!sg_bills_account_id_fkey(code, name), paid:sg_accounts!sg_bills_paid_account_id_fkey(name), sup:suppliers(name)').eq('company_id', companyId!).gte('bill_date', from).lte('bill_date', to).order('bill_date', { ascending: false })).data ?? []) as Row[],
  });
  const [f, setF] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const rate = num(company?.tax_rate) || 9;
  const expenseAccs = (accounts.data ?? []).filter((a) => a.type === 'EXPENSE' || a.type === 'ASSET' && !['AR', 'GST_INPUT', 'BANK', 'CASH'].includes(a.sub_type));
  const moneyAccs = (accounts.data ?? []).filter((a) => ['BANK', 'CASH'].includes(a.sub_type));
  function open(kind: string) {
    setErr(null);
    setF({ kind, bill_date: sgToday(), gst_code: kind === 'IMPORT_GST' ? 'IM' : kind === 'IMPORT_GOODS' ? 'OP' : 'TX', amount: '', gst_amount: '', supplier_name: kind === 'IMPORT_GST' ? 'Singapore Customs' : '' });
  }
  const autoGst = f && f.kind === 'EXPENSE' && f.gst_code === 'TX' && f.gst_amount === '' ? Math.round(n(f.amount) * rate) / 100 : null;
  async function save() {
    setErr(null);
    if (!f) return;
    if (f.kind !== 'IMPORT_GST' && !(n(f.amount) > 0)) return setErr('Enter the amount');
    if (f.kind === 'IMPORT_GST' && !(n(f.gst_amount) > 0)) return setErr('Enter the GST paid on the permit');
    if (f.kind === 'EXPENSE' && !f.account_id) return setErr('Choose the expense account');
    const rec: Row = {
      company_id: companyId, kind: f.kind, bill_no: f.bill_no || null, bill_date: f.bill_date, supplier_id: f.supplier_id || null,
      supplier_name: f.supplier_name || (suppliers.data ?? []).find((s) => s.id === f.supplier_id)?.name || null,
      account_id: f.kind === 'EXPENSE' ? f.account_id : null, amount: n(f.amount), gst_code: f.gst_code,
      gst_amount: autoGst ?? n(f.gst_amount), permit_no: f.permit_no || null, paid_account_id: f.paid_account_id || null, paid_date: f.paid_account_id ? f.bill_date : null, notes: f.notes || null,
    };
    const { error } = f.id ? await supabase.from('sg_bills').update(rec).eq('id', f.id) : await supabase.from('sg_bills').insert(rec);
    if (error) return setErr(errorMessage(error));
    toast('ok', 'Bill saved'); setF(null); qc.invalidateQueries({ queryKey: ['sg-bills'] }); qc.invalidateQueries({ queryKey: ['sg-sync'] });
  }
  async function remove(b: Row) {
    if (!confirm(`Delete bill ${b.bill_no ?? ''}?`)) return;
    const { error } = await supabase.from('sg_bills').delete().eq('id', b.id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['sg-bills'] }); qc.invalidateQueries({ queryKey: ['sg-sync'] });
  }
  const KIND = { EXPENSE: 'Expense', IMPORT_GOODS: 'Import of goods', IMPORT_GST: 'Import GST (permit)' } as Record<string, string>;
  return (
    <div className="mx-auto max-w-7xl">
      <Head title="Bills & Expenses" sub="Supplier bills, import of goods and import GST paid on customs permits"
        actions={<><ExportButtons title="Bills" landscape />
          <button className="btn-secondary" onClick={() => open('IMPORT_GOODS')}><Plus size={15} /> Import of goods</button>
          <button className="btn-secondary" onClick={() => open('IMPORT_GST')}><Plus size={15} /> Import GST (permit)</button>
          <button className="btn-primary" onClick={() => open('EXPENSE')}><Plus size={15} /> Expense bill</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No bills in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Bill / permit</th><th>Type</th><th>Supplier</th><th>Account</th><th>GST</th><th className="num">Amount</th><th className="num">GST</th><th className="num">Total</th><th>Paid</th><th /></tr></thead>
            <tbody>{data.map((b) => (
              <tr key={b.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setF({ ...b, amount: String(b.amount), gst_amount: String(b.gst_amount) })}>
                <td>{dateFmt(b.bill_date)}</td><td>{b.bill_no}{b.permit_no && <div className="text-xs text-ink-400">Permit {b.permit_no}</div>}</td><td>{KIND[b.kind]}</td><td>{b.sup?.name ?? b.supplier_name}</td>
                <td>{b.kind === 'IMPORT_GOODS' ? 'Inventory' : b.kind === 'IMPORT_GST' ? 'GST input tax' : `${b.acc?.code ?? ''} ${b.acc?.name ?? ''}`}</td><td><Badge color={['TX', 'IM'].includes(b.gst_code) ? 'green' : 'gray'}>{b.gst_code}</Badge></td>
                <td className="num">{sgd(b.amount)}</td><td className="num">{sgd(b.gst_amount)}</td><td className="num font-medium">{sgd(b.total)}</td><td>{b.paid?.name ?? <span className="text-amber-600">unpaid</span>}</td>
                <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={(e) => { e.stopPropagation(); remove(b); }}><Trash2 size={14} /></button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!f} onClose={() => setF(null)} title={f ? `${f.id ? 'Edit' : 'New'} — ${KIND[f.kind]}` : ''} size="lg" footer={<><button className="btn-secondary" onClick={() => setF(null)}>Cancel</button><button className="btn-gold" onClick={save}>Save</button></>}>
        {f && (
          <div className="grid gap-4 md:grid-cols-2">
            <ErrorBox error={err} />
            {f.kind === 'IMPORT_GOODS' && <p className="text-xs text-ink-500 md:col-span-2">Value of the goods bought from overseas (e.g. Star Lucents India commercial invoice) in SGD. Adds to inventory and to the amount owed to the supplier. No GST on the supplier invoice — import GST is entered separately from the customs permit.</p>}
            {f.kind === 'IMPORT_GST' && <p className="text-xs text-ink-500 md:col-span-2">GST paid to Singapore Customs on the import permit — claimed as input tax (GST F5 box 7). The permit value goes into box 5.</p>}
            <Field label="Date"><input type="date" className="input" value={f.bill_date} onChange={(e) => set('bill_date', e.target.value)} /></Field>
            <Field label={f.kind === 'IMPORT_GST' ? 'Reference' : 'Bill / invoice no'}><input className="input" value={f.bill_no ?? ''} onChange={(e) => set('bill_no', e.target.value)} /></Field>
            {f.kind === 'IMPORT_GST' && <Field label="Permit no"><input className="input" value={f.permit_no ?? ''} onChange={(e) => set('permit_no', e.target.value)} /></Field>}
            <Field label="Supplier"><select className="input" value={f.supplier_id ?? ''} onChange={(e) => set('supplier_id', Number(e.target.value) || null)}><option value="">— type below —</option>{(suppliers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            {!f.supplier_id && <Field label="Supplier name"><input className="input" value={f.supplier_name ?? ''} onChange={(e) => set('supplier_name', e.target.value)} /></Field>}
            {f.kind === 'EXPENSE' && <Field label="Expense account *"><select className="input" value={f.account_id ?? ''} onChange={(e) => set('account_id', Number(e.target.value) || null)}><option value="">Choose…</option>{expenseAccs.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></Field>}
            <Field label={f.kind === 'IMPORT_GST' ? 'Value on the permit (SGD)' : 'Amount (SGD, without GST) *'}><input className="input" inputMode="decimal" value={f.amount ?? ''} onChange={(e) => set('amount', e.target.value)} /></Field>
            {f.kind === 'EXPENSE' && <Field label="GST code"><select className="input" value={f.gst_code} onChange={(e) => set('gst_code', e.target.value)}>{Object.entries(GST_CODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
            {(f.kind === 'IMPORT_GST' || (f.kind === 'EXPENSE' && ['TX', 'BL'].includes(f.gst_code))) && (
              <Field label={f.kind === 'IMPORT_GST' ? 'GST paid on the permit *' : 'GST amount'} hint={autoGst !== null ? `${rate}% = ${sgd(autoGst)} (type to change)` : undefined}>
                <input className="input" inputMode="decimal" placeholder={autoGst !== null ? String(autoGst) : ''} value={f.gst_amount ?? ''} onChange={(e) => set('gst_amount', e.target.value)} />
              </Field>
            )}
            <Field label="Paid from"><select className="input" value={f.paid_account_id ?? ''} onChange={(e) => set('paid_account_id', Number(e.target.value) || null)}><option value="">Not paid yet (owed to supplier)</option>{moneyAccs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            <Field label="Notes" className="md:col-span-2"><input className="input" value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Bank reconciliation
// ---------------------------------------------------------------------------------------------
export function SgBankRec() {
  const { companyId, synced } = useSgBooks();
  const qc = useQueryClient();
  const accounts = useAccounts(companyId);
  const banks = (accounts.data ?? []).filter((a) => a.sub_type === 'BANK' || (a.type === 'ASSET' && a.bank_id));
  const [acc, setAcc] = useState<number | ''>('');
  const a = banks.find((x) => x.id === acc) ?? banks[0];
  const [stmtDate, setStmtDate] = useState(sgToday());
  const [stmtBal, setStmtBal] = useState('');
  const { data = [], isLoading } = useQuery({
    queryKey: ['sg-bankrec', a?.id, stmtDate, synced],
    enabled: !!a && synced,
    queryFn: async () => ((await supabase.from('sg_journal_lines').select('id, debit, credit, memo, cleared_date, j:sg_journals!inner(jdate, journal_no, narration, ref)').eq('account_id', a!.id).lte('j.jdate', stmtDate)).data ?? []) as Row[],
  });
  const rows = [...data].sort((x, y) => String(x.j.jdate).localeCompare(String(y.j.jdate)));
  const book = rows.reduce((s, l) => s + num(l.debit) - num(l.credit), 0);
  const cleared = rows.filter((l) => l.cleared_date).reduce((s, l) => s + num(l.debit) - num(l.credit), 0);
  const unc = rows.filter((l) => !l.cleared_date);
  async function tick(l: Row, on: boolean) {
    await supabase.from('sg_journal_lines').update({ cleared_date: on ? stmtDate : null }).eq('id', l.id);
    qc.invalidateQueries({ queryKey: ['sg-bankrec'] });
  }
  return (
    <div className="mx-auto max-w-6xl">
      <Head title="Bank Reconciliation" sub={a?.name} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Bank account"><select className="input" value={a?.id ?? ''} onChange={(e) => setAcc(Number(e.target.value) || '')}>{banks.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</select></Field>
        <Field label="Statement date"><input type="date" className="input" value={stmtDate} onChange={(e) => setStmtDate(e.target.value)} /></Field>
        <Field label="Statement closing balance"><input className="input" inputMode="decimal" value={stmtBal} onChange={(e) => setStmtBal(e.target.value)} /></Field>
      </div>
      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <div className="card p-4"><div className="text-xs text-ink-400">Balance in books</div><div className="text-lg font-semibold">{sgd(book)}</div></div>
        <div className="card p-4"><div className="text-xs text-ink-400">Cleared (ticked)</div><div className="text-lg font-semibold">{sgd(cleared)}</div></div>
        <div className="card p-4"><div className="text-xs text-ink-400">Bank statement</div><div className="text-lg font-semibold">{stmtBal ? sgd(n(stmtBal)) : '—'}</div></div>
        <div className="card p-4"><div className="text-xs text-ink-400">Difference</div><div className={`text-lg font-semibold ${stmtBal && Math.abs(n(stmtBal) - cleared) > 0.009 ? 'text-rose-600' : 'text-emerald-700'}`}>{stmtBal ? sgd(n(stmtBal) - cleared) : '—'}</div></div>
      </div>
      <div className="card overflow-x-auto">
        {isLoading ? <Loading /> : !rows.length ? <Empty>No bank entries.</Empty> : (
          <table className="table">
            <thead><tr><th className="w-10">✓</th><th>Date</th><th>Journal</th><th>Particulars</th><th className="num">Money in</th><th className="num">Money out</th><th>Cleared on</th></tr></thead>
            <tbody>{[...unc, ...rows.filter((l) => l.cleared_date).slice(-30)].map((l) => (
              <tr key={l.id} className={l.cleared_date ? 'text-ink-400' : ''}>
                <td><input type="checkbox" checked={!!l.cleared_date} onChange={(e) => tick(l, e.target.checked)} /></td>
                <td>{dateFmt(l.j.jdate)}</td><td>{l.j.journal_no}</td><td>{[l.j.narration, l.j.ref, l.memo].filter(Boolean).join(' · ')}</td>
                <td className="num">{num(l.debit) ? sgd(l.debit) : ''}</td><td className="num">{num(l.credit) ? sgd(l.credit) : ''}</td><td>{dateFmt(l.cleared_date)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-ink-400">Tick each entry that appears on the bank statement. When “Difference” is 0, the bank is reconciled. Unticked entries = cheques / transfers not yet through the bank.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// GST F5
// ---------------------------------------------------------------------------------------------
export function SgGstF5() {
  const { companyId, company, settings, synced } = useSgBooks();
  const qc = useQueryClient();
  const toast = useToast();
  const quarters = lastQuarters(settings?.gst_quarter_start ?? 1, 8);
  const [qi, setQi] = useState(1);
  const q = quarters[qi] ?? quarters[0];
  const filed = useQuery({ queryKey: ['sg-gst-returns', companyId], enabled: !!companyId, queryFn: async () => ((await supabase.from('sg_gst_returns').select('*').eq('company_id', companyId!)).data ?? []) as Row[] });
  const rec = (filed.data ?? []).find((r) => r.period_start === q.start);
  const live = useQuery({ queryKey: ['sg-f5', companyId, q.start, synced], enabled: !!companyId && synced, queryFn: () => rpc<Row>('sg_gst_f5', { p_company: companyId, p_from: q.start, p_to: q.end }) });
  const b = (rec?.locked && rec.boxes ? rec.boxes : live.data) as Row | undefined;
  const [box9, setBox9] = useState('0');
  const [form, setForm] = useState<Row | null>(null);
  async function saveFiled(lock: boolean) {
    const { error } = await supabase.from('sg_gst_returns').upsert({ company_id: companyId, period_start: q.start, period_end: q.end, filed_on: form?.filed_on || null, ack_no: form?.ack_no || null,
      boxes: { ...(live.data ?? {}), box9: n(box9) }, locked: lock });
    if (error) return toast('err', errorMessage(error));
    toast('ok', lock ? 'Quarter filed and locked' : 'Saved'); setForm(null); qc.invalidateQueries({ queryKey: ['sg-gst-returns'] });
  }
  async function unlock() {
    if (!confirm('Unlock this quarter? Changes to its documents become possible again.')) return;
    const { error } = await supabase.from('sg_gst_returns').update({ locked: false }).eq('company_id', companyId!).eq('period_start', q.start);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['sg-gst-returns'] });
  }
  async function excel() {
    if (!b) return;
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('GST F5');
    ws.addRow([company?.name]); ws.addRow([`GST F5 return ${q.label}`]); ws.addRow([`GST Reg No: ${company?.gst_reg_no ?? ''}`]); ws.addRow([]);
    BOXES.forEach(([k, label]) => ws.addRow([`Box ${k.replace('box', '')}`, label, k === 'box9' ? n(box9) : num(b[k])]));
    ws.getColumn(2).width = 70; ws.getColumn(3).width = 18; ws.getColumn(3).numFmt = '#,##0.00';
    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf])); const a = document.createElement('a'); a.href = url; a.download = `GST_F5_${company?.code ?? ''}_${q.start}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  return (
    <div className="mx-auto max-w-4xl">
      <Head title="GST F5 Return" sub={`${q.label} · due ${dateFmt(q.due)}`} actions={<button className="btn-secondary" disabled={!b} onClick={excel}><FileSpreadsheet size={15} /> Excel</button>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Quarter"><select className="input" value={qi} onChange={(e) => setQi(Number(e.target.value))}>{quarters.map((x, i) => <option key={x.start} value={i}>{x.label}</option>)}</select></Field>
        <div className="pb-2 text-sm">{rec?.locked ? <Badge color="gray"><Lock size={12} className="mr-1 inline" />Filed {dateFmt(rec.filed_on)} · {rec.ack_no}</Badge> : rec?.filed_on ? <Badge color="green">Filed {dateFmt(rec.filed_on)}</Badge> : q.due < sgToday() ? <Badge color="red">Overdue</Badge> : <Badge color="gold">Not filed</Badge>}</div>
        <div className="ml-auto flex gap-2 pb-1">
          {rec?.locked ? <button className="btn-secondary" onClick={unlock}><Unlock size={14} /> Unlock</button>
            : <button className="btn-gold" onClick={() => setForm({ filed_on: sgToday(), ack_no: rec?.ack_no ?? '' })}><CheckCircle2 size={15} /> Record filing & lock</button>}
        </div>
      </div>
      {!company?.gst_registered && <ErrorBox error="This company is not marked as GST registered (Company settings)." />}
      <div className="card overflow-x-auto" data-report>
        {!b ? <Loading /> : (
          <table className="table">
            <thead><tr><th className="w-20">Box</th><th>Description</th><th className="num">SGD</th></tr></thead>
            <tbody>{BOXES.map(([k, label]) => (
              <tr key={k} className={['box4', 'box8'].includes(k) ? 'font-semibold' : ''}>
                <td>{k.replace('box', '')}</td><td>{label}</td>
                <td className="num">{k === 'box9' ? (rec?.locked ? sgd(num(b.box9)) : <input className="input num w-32 py-1" value={box9} onChange={(e) => setBox9(e.target.value)} />) : k === 'box8' ? <span className={num(b.box8) >= 0 ? 'text-rose-600' : 'text-emerald-700'}>{sgd(b.box8)}</span> : sgd(b[k])}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-ink-400">From {num(b?.sales_docs)} sales documents, {num(b?.purchase_docs)} goods receipts and {num(b?.bills)} bills of {company?.name}. File on myTax Portal (GST F5) by {dateFmt(q.due)}; then “Record filing & lock” so the figures can no longer change. Box 8 positive = pay IRAS, negative = refund.</p>
      <Modal open={!!form} onClose={() => setForm(null)} title={`Record GST F5 filing — ${q.label}`} footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn-secondary" onClick={() => saveFiled(false)}>Save only</button><button className="btn-gold" onClick={() => saveFiled(true)}><Lock size={14} /> Save & lock</button></>}>
        {form && <div className="grid gap-4 md:grid-cols-2">
          <Field label="Filed on"><input type="date" className="input" value={form.filed_on} onChange={(e) => setForm({ ...form, filed_on: e.target.value })} /></Field>
          <Field label="IRAS acknowledgement no"><input className="input" value={form.ack_no} onChange={(e) => setForm({ ...form, ack_no: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}
const BOXES: [string, string][] = [
  ['box1', 'Total value of standard-rated supplies'], ['box2', 'Total value of zero-rated supplies'], ['box3', 'Total value of exempt supplies'],
  ['box4', 'Total value of (1) + (2) + (3)'], ['box5', 'Total value of taxable purchases (incl. imports)'], ['box6', 'Output tax due'],
  ['box7', 'Less: input tax and refunds claimed (incl. import GST)'], ['box8', 'Equals: net GST to be paid to / claimed from IRAS'],
  ['box9', 'Total value of goods imported under import GST suspension schemes (MES / A3PL / ZGS)'], ['box13', 'Revenue for the accounting period'],
];

// ---------------------------------------------------------------------------------------------
// Corporate income tax (estimate)
// ---------------------------------------------------------------------------------------------
export function SgCorporateTax() {
  const { companyId, company, settings, synced } = useSgBooks();
  const fye = settings?.fye_month ?? 12;
  const years = [0, 1, 2].map((i) => finYear(`${Number(sgToday().slice(0, 4)) - i}-${String(fye).padStart(2, '0')}-15`, fye));
  const [yi, setYi] = useState(1);
  const fy = years[yi];
  const tb = useTrialBalance(companyId, fy.start, fy.end, synced);
  const [adj, setAdj] = useState({ addBack: '', capAllow: '', otherDed: '', donations: '' });
  const mv = (r: Row) => num(r.closing) - num(r.opening);
  const revenue = -(tb.data ?? []).filter((r) => r.type === 'INCOME').reduce((s, r) => s + mv(r), 0);
  const expenses = (tb.data ?? []).filter((r) => r.type === 'EXPENSE' && r.code !== '7000').reduce((s, r) => s + mv(r), 0);
  const profit = revenue - expenses;
  const ci = profit + n(adj.addBack) - n(adj.capAllow) - n(adj.otherDed) - n(adj.donations) * 2.5;
  const t = corporateTax(ci, { startup: settings?.startup_exemption, rebatePct: num(settings?.cit_rebate_pct), rebateCap: num(settings?.cit_rebate_cap) });
  const eciDue = (() => { const d = new Date(`${fy.end}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 3); return d.toISOString().slice(0, 10); })();
  const L = ({ k, v, bold = false }: { k: string; v: string; bold?: boolean }) => <tr className={bold ? 'font-semibold' : ''}><td>{k}</td><td className="num">{v}</td></tr>;
  const input = (k: keyof typeof adj, label: string) => <Field label={label}><input className="input" inputMode="decimal" value={adj[k]} onChange={(e) => setAdj({ ...adj, [k]: e.target.value })} /></Field>;
  return (
    <div className="mx-auto max-w-4xl">
      <Head title="Corporate Income Tax" sub={`${fy.label} → Year of Assessment ${fy.ya}`} actions={<ExportButtons title={`Corporate tax estimate YA ${fy.ya}`} subtitle={company?.name} />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Financial year"><select className="input" value={yi} onChange={(e) => setYi(Number(e.target.value))}>{years.map((y, i) => <option key={y.start} value={i}>{y.label} ({dateFmt(y.start)} – {dateFmt(y.end)})</option>)}</select></Field>
        <div className="pb-2 text-sm text-ink-600">Form: <b>{taxForm(revenue)}</b> · ECI due <b>{dateFmt(eciDue)}</b> · Return due <b>30 Nov {fy.ya}</b></div>
      </div>
      <div className="card mb-4 grid gap-4 p-5 md:grid-cols-4">
        <div className="text-sm font-semibold text-ink-900 md:col-span-4">Tax adjustments (from your accountant)</div>
        {input('addBack', 'Add back: non-deductible expenses')}{input('capAllow', 'Less: capital allowances')}{input('otherDed', 'Less: other deductions / exempt income')}{input('donations', 'Approved donations (250% deduction)')}
      </div>
      <div className="card overflow-x-auto" data-report>
        {!tb.data ? <Loading /> : (
          <table className="table">
            <tbody>
              <L k="Revenue" v={sgd(revenue)} /><L k="Expenses (before income tax)" v={sgd(expenses)} /><L k="Net profit before tax" v={sgd(profit)} bold />
              <L k="Chargeable income (after adjustments)" v={sgd(t.ci)} bold />
              <L k={settings?.startup_exemption ? 'Start-up tax exemption (75% of first $100k, 50% of next $100k)' : 'Partial tax exemption (75% of first $10k, 50% of next $190k)'} v={`– ${sgd(t.exempt)}`} />
              <L k="Taxable after exemption" v={sgd(t.taxable)} /><L k="Tax at 17%" v={sgd(t.gross)} />
              <L k={`Corporate income tax rebate (${num(settings?.cit_rebate_pct)}%${num(settings?.cit_rebate_cap) ? `, cap ${sgd(settings?.cit_rebate_cap, 0)}` : ''})`} v={`– ${sgd(t.rebate)}`} />
              <tr className="bg-ink-50 text-base font-semibold"><td>Estimated tax payable</td><td className="num">{sgd(t.tax)}</td></tr>
            </tbody>
          </table>
        )}
      </div>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-ink-500">
        <li>ECI (Estimated Chargeable Income) must be filed within 3 months after the financial year end, unless revenue is $5 million or less and ECI is nil.</li>
        <li>{taxForm(revenue)} is filed on myTax Portal by 30 November {fy.ya}. Annual return (AR) with ACRA is separate.</li>
        <li>This is an estimate from the books. Rebate % for the YA is set in Finance settings. Your tax agent confirms the final figures.</li>
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Chart of accounts + finance settings
// ---------------------------------------------------------------------------------------------
export function SgChart() {
  const { companyId, synced } = useSgBooks();
  const qc = useQueryClient();
  const toast = useToast();
  const accounts = useAccounts(companyId);
  const banks = useQuery({ queryKey: ['acc-banks'], queryFn: async () => ((await supabase.from('banks').select('id, name').order('name')).data ?? []) as Row[] });
  const tb = useTrialBalance(companyId, null, sgToday(), synced);
  const bal = useMemo(() => new Map((tb.data ?? []).map((r) => [r.account_id, num(r.closing)])), [tb.data]);
  const [f, setF] = useState<Row | null>(null);
  async function save() {
    const rec = { company_id: companyId, code: String(f!.code ?? '').trim(), name: String(f!.name ?? '').trim(), type: f!.type, sub_type: f!.sub_type || null, bank_id: f!.bank_id || null, is_active: f!.is_active !== false };
    if (!rec.code || !rec.name) return toast('err', 'Enter code and name');
    const { error } = f!.id ? await supabase.from('sg_accounts').update(rec).eq('id', f!.id) : await supabase.from('sg_accounts').insert(rec);
    if (error) return toast('err', errorMessage(error));
    setF(null); qc.invalidateQueries({ queryKey: ['sg-accounts'] });
  }
  return (
    <div className="mx-auto max-w-5xl">
      <Head title="Chart of Accounts" actions={<><ExportButtons title="Chart of accounts" /><button className="btn-primary" onClick={() => setF({ type: 'EXPENSE', is_active: true })}><Plus size={15} /> Account</button></>} />
      <div className="card overflow-x-auto" data-report>
        {!accounts.data ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Used for</th><th className="num">Balance</th></tr></thead>
            <tbody>{accounts.data.map((a) => (
              <tr key={a.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setF({ ...a })}><td>{a.code}</td><td>{a.name}{!a.is_active && <span className="ml-2 text-xs text-ink-400">(inactive)</span>}</td><td className="text-xs">{a.type}</td><td className="text-xs text-ink-500">{a.sub_type}</td><td className="num">{sgd(bal.get(a.id) ?? 0)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? 'Edit account' : 'New account'} footer={<><button className="btn-secondary" onClick={() => setF(null)}>Cancel</button><button className="btn-gold" onClick={save}>Save</button></>}>
        {f && <div className="grid gap-4 md:grid-cols-2">
          <Field label="Code"><input className="input" value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="Name"><input className="input" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Type"><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Bank (receipts / payments through this bank post here)"><select className="input" value={f.bank_id ?? ''} onChange={(e) => setF({ ...f, bank_id: Number(e.target.value) || null })}><option value="">—</option>{(banks.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is_active !== false} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active</label>
          {f.sub_type && <p className="text-xs text-ink-400 md:col-span-2">System account ({f.sub_type}) — used by automatic postings.</p>}
        </div>}
      </Modal>
    </div>
  );
}

export function SgSettingsPage() {
  const { companyId, company, settings } = useSgBooks();
  const qc = useQueryClient();
  const toast = useToast();
  const [s, setS] = useState<Row | null>(null);
  const v = s ?? settings ?? {};
  const [c, setC] = useState<Row | null>(null);
  const cv = c ?? company ?? {};
  const [editing, setEditing] = useState(false);
  const nextNo = useQuery({ queryKey: ['sl-next-no', companyId, 'settings', settings?.inv_prefix], enabled: !!companyId, queryFn: () => rpc<string>('sg_next_invoice_no', { p_company: companyId, p_date: sgToday() }) });
  const cancel = () => { setS(null); setC(null); setEditing(false); };
  async function save() {
    const { error } = await supabase.from('sg_settings').upsert({ company_id: companyId, fye_month: Number(v.fye_month) || 12, gst_quarter_start: Number(v.gst_quarter_start) || 1,
      startup_exemption: !!v.startup_exemption, inv_prefix: String(v.inv_prefix ?? "").trim() || "INV", inv_footer: String(v.inv_footer ?? "").trim() || null, default_terms_days: Number(v.default_terms_days ?? 0) || 0, cit_rebate_pct: n(v.cit_rebate_pct), cit_rebate_cap: n(v.cit_rebate_cap), updated_at: new Date().toISOString() });
    if (error) return toast('err', errorMessage(error));
    if (c && !company?.is_default) {
      const { error: e2 } = await supabase.from('companies').update({ name: cv.name, address: cv.address, phone: cv.phone, email: cv.email, reg_no: cv.reg_no, gst_registered: !!cv.gst_registered,
        gst_reg_no: cv.gst_reg_no, tax_rate: n(cv.tax_rate) || 9, bank_name: cv.bank_name, bank_account: cv.bank_account, paynow: cv.paynow, invoice_terms: cv.invoice_terms, signatory_name: cv.signatory_name ?? null, signature_url: cv.signature_url ?? null, logo_url: cv.logo_url ?? null }).eq('id', companyId!);
      if (e2) return toast('err', errorMessage(e2));
    }
    toast('ok', 'Saved'); setS(null); setC(null); setEditing(false); qc.invalidateQueries({ queryKey: ['sg-settings'] }); qc.invalidateQueries({ queryKey: ['sl-next-no'] }); qc.invalidateQueries({ queryKey: ['companies'] });
  }
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const qtrs: Record<number, string> = { 1: 'Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec', 2: 'Feb–Apr, May–Jul, Aug–Oct, Nov–Jan', 3: 'Mar–May, Jun–Aug, Sep–Nov, Dec–Feb' };
  if (!editing) {
    const item = (label: string, value: React.ReactNode, extra = '') => (
      <div className={extra}><div className="label">{label}</div><div className="whitespace-pre-line text-sm text-ink-900">{value === null || value === undefined || value === '' ? <span className="text-ink-300">—</span> : value}</div></div>
    );
    const img = (url: unknown, empty: string) => (url ? <img src={String(url)} alt="" className="max-h-20 max-w-[12rem] object-contain" /> : <span className="text-ink-300">{empty}</span>);
    return (
      <div className="mx-auto max-w-5xl space-y-5">
        <Head title="Finance Settings" actions={<button className="btn-primary" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</button>} />
        {!company?.is_default ? (
          <div className="card grid gap-5 p-5 md:grid-cols-3">
            <div className="text-sm font-semibold text-ink-900 md:col-span-3">Company details (printed on invoices)</div>
            {item('Company name', cv.name)}{item('UEN / Co. Reg. No', cv.reg_no)}{item('GST Reg. No', cv.gst_reg_no)}
            {item('Address', cv.address, 'md:col-span-3')}
            {item('Phone', cv.phone)}{item('Email', cv.email)}{item('GST', cv.gst_registered ? `Registered · ${cv.tax_rate ?? 9}%` : 'Not registered')}
            {item('Bank', cv.bank_name)}{item('Account no', cv.bank_account)}{item('PayNow / UEN', cv.paynow)}
            {item('Invoice terms', cv.invoice_terms, 'md:col-span-2')}{item('Footer note on every customer invoice', v.inv_footer, 'md:col-span-3')}{item('Next customer invoice no', nextNo.data ?? `${v.inv_prefix ?? 'INV'}YYMM001`)}{item('Default payment terms', termsText(v.default_terms_days ?? 0))}
            {item('Signed by', cv.signatory_name)}{item('Company logo', img(cv.logo_url, 'No logo'))}{item('Signature & stamp', img(cv.signature_url, 'No signature'))}
          </div>
        ) : <p className="text-sm text-ink-500">{company?.name}: company details are edited in Master → Company.</p>}
        <div className="card grid gap-5 p-5 md:grid-cols-3">
          <div className="text-sm font-semibold text-ink-900 md:col-span-3">Year end, GST and corporate tax</div>
          {item('Financial year ends in', months[(Number(v.fye_month) || 12) - 1])}{item('GST quarters', qtrs[Number(v.gst_quarter_start) || 1])}
          {item('Start-up tax exemption', v.startup_exemption ? 'Yes (first 3 YAs)' : 'No')}
          {item('CIT rebate % for this YA', v.cit_rebate_pct)}{item('CIT rebate cap (SGD)', v.cit_rebate_cap)}
        </div>
      </div>
    );
  }
  const ct = (k: string, label: string, extra = '') => <Field label={label} className={extra}><input className="input" value={(cv[k] as string) ?? ''} onChange={(e) => setC({ ...cv, [k]: e.target.value })} /></Field>;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Head title="Edit Finance Settings" actions={<><button className="btn-secondary" onClick={cancel}>Cancel</button><button className="btn-gold" onClick={save}><CheckCircle2 size={15} /> Save</button></>} />
      {!company?.is_default ? (
        <div className="card grid gap-4 p-5 md:grid-cols-3">
          <div className="text-sm font-semibold text-ink-900 md:col-span-3">Company details (printed on invoices)</div>
          {ct('name', 'Company name')}{ct('reg_no', 'UEN / Co. Reg. No')}{ct('gst_reg_no', 'GST Reg. No')}
          <Field label="Address" className="md:col-span-3"><textarea className="input" rows={2} value={(cv.address as string) ?? ''} onChange={(e) => setC({ ...cv, address: e.target.value })} /></Field>
          {ct('phone', 'Phone')}{ct('email', 'Email')}{ct('tax_rate', 'GST rate %')}
          {ct('bank_name', 'Bank')}{ct('bank_account', 'Account no')}{ct('paynow', 'PayNow / UEN')}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!cv.gst_registered} onChange={(e) => setC({ ...cv, gst_registered: e.target.checked })} /> GST registered</label>
          {ct('invoice_terms', 'Invoice terms', 'md:col-span-2')}
          <Field label="Customer invoice prefix (letters only)" hint={`Year + month + running number are added: ${String(v.inv_prefix ?? 'INV').trim() || 'INV'}${sgToday().slice(2, 4)}${sgToday().slice(5, 7)}001, 002 …`}><input className="input" value={(v.inv_prefix as string) ?? ''} onChange={(e) => setS({ ...v, inv_prefix: e.target.value })} /></Field>
          <Field label="Footer note on every customer invoice" className="md:col-span-3" hint="Printed automatically at the bottom of all customer invoices"><textarea className="input" rows={4} value={(v.inv_footer as string) ?? ''} onChange={(e) => setS({ ...v, inv_footer: e.target.value })} /></Field>
          <Field label="Default payment terms" hint="For new customers and new invoices"><TermsInput value={v.default_terms_days ?? 0} onChange={(d) => setS({ ...v, default_terms_days: d })} /></Field>
          {ct('signatory_name', 'Signed by (name on invoices)')}
          <ImageUpload label="Company logo (printed on customer invoices)" empty="No logo" value={(cv.logo_url as string) ?? null} onChange={(url) => setC({ ...cv, logo_url: url })} />
          <ImageUpload label="Signature & stamp (printed on customer invoices)" empty="No signature" value={(cv.signature_url as string) ?? null} onChange={(url) => setC({ ...cv, signature_url: url })} />
        </div>
      ) : <p className="text-sm text-ink-500">{company?.name}: company details are edited in Master → Company.</p>}
      <div className="card grid gap-4 p-5 md:grid-cols-3">
        <div className="text-sm font-semibold text-ink-900 md:col-span-3">Year end, GST and corporate tax</div>
        <Field label="Financial year ends in"><select className="input" value={v.fye_month ?? 12} onChange={(e) => setS({ ...v, fye_month: Number(e.target.value) })}>{months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
        <Field label="GST quarters"><select className="input" value={v.gst_quarter_start ?? 1} onChange={(e) => setS({ ...v, gst_quarter_start: Number(e.target.value) })}>
          <option value={1}>Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec</option><option value={2}>Feb–Apr, May–Jul, Aug–Oct, Nov–Jan</option><option value={3}>Mar–May, Jun–Aug, Sep–Nov, Dec–Feb</option></select></Field>
        <label className="flex items-center gap-2 self-end pb-2.5 text-sm"><input type="checkbox" checked={!!v.startup_exemption} onChange={(e) => setS({ ...v, startup_exemption: e.target.checked })} /> Start-up tax exemption (first 3 YAs)</label>
        <Field label="CIT rebate % for this YA"><input className="input" inputMode="decimal" value={v.cit_rebate_pct ?? ''} onChange={(e) => setS({ ...v, cit_rebate_pct: e.target.value })} /></Field>
        <Field label="CIT rebate cap (SGD)"><input className="input" inputMode="decimal" value={v.cit_rebate_cap ?? ''} onChange={(e) => setS({ ...v, cit_rebate_cap: e.target.value })} /></Field>
      </div>
      <p className="text-xs text-ink-400">GST F5 quarters are locked from the GST F5 page after filing. Opening balances: Journals → Manual journal → tick “Opening balances”.</p>
    </div>
  );
}

/** Logo / signature + stamp image for customer invoices. Kept in the database (only logged-in staff can read it), not as a public file. */
function ImageUpload({ label, empty, value, onChange }: { label: string; empty: string; value: string | null; onChange: (url: string | null) => void }) {
  const toast = useToast();
  function pick(file: File) {
    if (file.size > 400_000) return toast('err', 'Image is too large — use one under 400 KB');
    const fr = new FileReader();
    fr.onload = () => { onChange(String(fr.result)); toast('ok', 'Image added — click Save'); };
    fr.readAsDataURL(file);
  }
  return (
    <div className="md:col-span-3">
      <span className="label">{label}</span>
      <div className="flex items-center gap-4 rounded-xl border border-dashed border-ink-200 p-3">
        <div className="flex h-20 w-48 items-center justify-center rounded-lg bg-white p-2 ring-1 ring-ink-100">
          {value ? <img src={value} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-ink-400">{empty}</span>}
        </div>
        <label className="btn-secondary cursor-pointer">Upload image<input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} /></label>
        {value && <button type="button" className="btn-ghost text-rose-600" onClick={() => onChange(null)}>Remove</button>}
      </div>
    </div>
  );
}
