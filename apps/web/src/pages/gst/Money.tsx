/**
 * India Accounts — money: payments & receipts, expenses (with GST / ITC), bank & cash book, ledgers, profit & loss.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { dateFmt, isoDate, round2 } from '../../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Tabs, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import { inr, loadPurchases, loadSales, num } from './gstLib';

const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
const EXP_HEADS = ['Freight / Transport', 'Packing material', 'Loading & unloading', 'Rent', 'Electricity', 'Salary & wages', 'Customs / CHA charges', 'Shipping line charges', 'Bank charges', 'Telephone & internet', 'Office expenses', 'Repairs & maintenance', 'Travel', 'Professional fees', 'Other'];

const useList = (table: string, select = '*') => useQuery({ queryKey: ['acc-list', table], queryFn: async () => ((await supabase.from(table).select(select).order('name')).data ?? []) as Row[] });
function useDates(days = 31) {
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - days * 86400_000)));
  const [to, setTo] = useState(isoDate());
  const ui = (<><Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
    <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field></>);
  return { from, to, ui };
}

// ---------------------------------------------------------------------------------------------
// Payments & receipts
// ---------------------------------------------------------------------------------------------
export function PaymentsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { from, to, ui } = useDates();
  const suppliers = useList('india_suppliers', 'id, name');
  const customers = useList('india_customers', 'id, name');
  const accounts = useList('india_bank_accounts', 'id, name, kind');
  const exports = useQuery({ queryKey: ['acc-exports'], queryFn: async () => ((await supabase.from('export_invoices').select('id, invoice_no, invoice_date, consignee_name, currency, total_amount').order('invoice_date', { ascending: false }).limit(300)).data ?? []) as Row[] });
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['acc-payments', from, to],
    queryFn: async () => ((await supabase.from('india_payments').select('*, sup:india_suppliers(name), cus:india_customers(name), exp:export_invoices(invoice_no), acc:india_bank_accounts(name)').gte('pay_date', from).lte('pay_date', to).order('pay_date', { ascending: false })).data ?? []) as Row[],
  });
  const [f, setF] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  async function save() {
    setErr(null);
    if (!f) return;
    if (!(n(f.amount) > 0)) return setErr('Enter the amount');
    const rec: Row = {
      pay_date: f.pay_date, direction: f.direction, party_type: f.party_type, amount: n(f.amount), account_id: f.account_id || null,
      supplier_id: f.party_type === 'SUPPLIER' ? f.supplier_id || null : null, customer_id: f.party_type === 'CUSTOMER' ? f.customer_id || null : null,
      export_invoice_id: f.party_type === 'EXPORT' ? f.export_invoice_id || null : null, party_name: f.party_name || null,
      currency: f.party_type === 'EXPORT' ? f.currency || null : null, foreign_amount: f.party_type === 'EXPORT' ? n(f.foreign_amount) || null : null,
      mode: f.mode || null, reference: f.reference || null, brc_no: f.brc_no || null, brc_date: f.brc_date || null, notes: f.notes || null,
    };
    const { error: e } = await supabase.from('india_payments').insert(rec);
    if (e) return setErr(errorMessage(e));
    toast('ok', 'Saved'); setF(null); qc.invalidateQueries({ queryKey: ['acc-payments'] });
  }
  async function remove(r: Row) {
    if (!confirm(`Delete ${r.doc_no}?`)) return;
    const { error: e } = await supabase.from('india_payments').delete().eq('id', r.id);
    if (e) return toast('err', errorMessage(e));
    qc.invalidateQueries({ queryKey: ['acc-payments'] });
  }
  const party = (r: Row) => r.sup?.name ?? r.cus?.name ?? (r.exp ? `Export ${r.exp.invoice_no}` : r.party_name ?? '');
  const tIn = data.filter((r) => r.direction === 'IN').reduce((s, r) => s + num(r.amount), 0);
  const tOut = data.filter((r) => r.direction === 'OUT').reduce((s, r) => s + num(r.amount), 0);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Payments & Receipts" subtitle={`Received ${inr(tIn)} · Paid ${inr(tOut)}`}
        actions={<><ExportButtons title="Payments & Receipts" landscape />
          <button className="btn-secondary" onClick={() => setF({ pay_date: isoDate(), direction: 'IN', party_type: 'EXPORT', mode: 'Bank transfer', currency: 'USD' })}><Plus size={15} /> Receipt</button>
          <button className="btn-primary" onClick={() => setF({ pay_date: isoDate(), direction: 'OUT', party_type: 'SUPPLIER', mode: 'NEFT' })}><Plus size={15} /> Payment</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">{ui}</div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No payments or receipts in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>No</th><th>Type</th><th>Party</th><th>Account</th><th>Mode / ref</th><th>e-BRC / FIRC</th><th className="num">Received</th><th className="num">Paid</th><th /></tr></thead>
            <tbody>{data.map((r) => (
              <tr key={r.id}><td>{dateFmt(r.pay_date)}</td><td>{r.doc_no}</td><td>{r.direction === 'IN' ? <Badge color="green">Receipt</Badge> : <Badge color="gold">Payment</Badge>}</td>
                <td>{party(r)}{r.foreign_amount && <div className="text-xs text-ink-400">{r.currency} {num(r.foreign_amount).toLocaleString('en-IN')}</div>}</td>
                <td>{r.acc?.name}</td><td className="text-xs">{[r.mode, r.reference].filter(Boolean).join(' · ')}</td><td className="text-xs">{[r.brc_no, r.brc_date && dateFmt(r.brc_date)].filter(Boolean).join(' · ')}</td>
                <td className="num">{r.direction === 'IN' ? inr(r.amount) : ''}</td><td className="num">{r.direction === 'OUT' ? inr(r.amount) : ''}</td>
                <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => remove(r)}><Trash2 size={14} /></button></td></tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={7} className="text-right">Total</td><td className="num">{inr(tIn)}</td><td className="num">{inr(tOut)}</td><td /></tr></tfoot>
          </table>
        )}
      </div>
      <Modal open={!!f} onClose={() => setF(null)} title={f?.direction === 'IN' ? 'New receipt (money received)' : 'New payment (money paid)'} size="lg"
        footer={<><button className="btn-secondary" onClick={() => setF(null)}>Cancel</button><button className="btn-gold" onClick={save}>Save</button></>}>
        {f && (
          <div className="grid gap-4 md:grid-cols-2">
            <ErrorBox error={err} />
            <Field label="Date"><input type="date" className="input" value={f.pay_date} onChange={(e) => set('pay_date', e.target.value)} /></Field>
            <Field label="For">
              <select className="input" value={f.party_type} onChange={(e) => set('party_type', e.target.value)}>
                {f.direction === 'IN' ? <><option value="EXPORT">Export invoice (realisation)</option><option value="CUSTOMER">Customer in India</option><option value="OTHER">Other</option></>
                  : <><option value="SUPPLIER">Supplier</option><option value="OTHER">Other</option></>}
              </select>
            </Field>
            {f.party_type === 'SUPPLIER' && <Field label="Supplier"><select className="input" value={f.supplier_id ?? ''} onChange={(e) => set('supplier_id', Number(e.target.value) || null)}><option value="">Select…</option>{(suppliers.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
            {f.party_type === 'CUSTOMER' && <Field label="Customer"><select className="input" value={f.customer_id ?? ''} onChange={(e) => set('customer_id', Number(e.target.value) || null)}><option value="">Select…</option>{(customers.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
            {f.party_type === 'EXPORT' && <Field label="Export invoice"><select className="input" value={f.export_invoice_id ?? ''} onChange={(e) => { const x = (exports.data ?? []).find((y) => y.id === Number(e.target.value)); setF({ ...f, export_invoice_id: x?.id ?? null, currency: x?.currency ?? f.currency, foreign_amount: x ? String(num(x.total_amount)) : f.foreign_amount }); }}><option value="">Select…</option>{(exports.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.invoice_no} · {x.consignee_name} · {x.currency} {num(x.total_amount).toLocaleString('en-IN')}</option>)}</select></Field>}
            {f.party_type === 'OTHER' && <Field label="Paid to / received from"><input className="input" value={f.party_name ?? ''} onChange={(e) => set('party_name', e.target.value)} /></Field>}
            <Field label="Amount ₹ (INR) *"><input className="input text-lg font-semibold" inputMode="decimal" value={f.amount ?? ''} onChange={(e) => set('amount', e.target.value)} /></Field>
            <Field label="Bank / cash account"><select className="input" value={f.account_id ?? ''} onChange={(e) => set('account_id', Number(e.target.value) || null)}><option value="">Select…</option>{(accounts.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            {f.party_type === 'EXPORT' && <>
              <Field label="Foreign amount received"><div className="flex gap-2"><input className="input w-24" value={f.currency ?? ''} onChange={(e) => set('currency', e.target.value.toUpperCase())} /><input className="input" inputMode="decimal" value={f.foreign_amount ?? ''} onChange={(e) => set('foreign_amount', e.target.value)} /></div></Field>
              <Field label="e-BRC / FIRC no"><input className="input" value={f.brc_no ?? ''} onChange={(e) => set('brc_no', e.target.value)} /></Field>
              <Field label="e-BRC / FIRC date"><input type="date" className="input" value={f.brc_date ?? ''} onChange={(e) => set('brc_date', e.target.value)} /></Field>
            </>}
            <Field label="Mode"><input className="input" list="pay-modes" value={f.mode ?? ''} onChange={(e) => set('mode', e.target.value)} /><datalist id="pay-modes">{['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash', 'Bank transfer', 'SWIFT'].map((m) => <option key={m} value={m} />)}</datalist></Field>
            <Field label="Reference / UTR / cheque no"><input className="input" value={f.reference ?? ''} onChange={(e) => set('reference', e.target.value)} /></Field>
            <Field label="Notes" className="md:col-span-2"><input className="input" value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Expenses (with GST for ITC)
// ---------------------------------------------------------------------------------------------
export function ExpensesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { from, to, ui } = useDates();
  const suppliers = useList('india_suppliers', 'id, name, gstin, state');
  const accounts = useList('india_bank_accounts', 'id, name');
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['acc-expenses', from, to],
    queryFn: async () => ((await supabase.from('india_expenses').select('*, sup:india_suppliers(name, gstin), acc:india_bank_accounts(name)').gte('exp_date', from).lte('exp_date', to).order('exp_date', { ascending: false })).data ?? []) as Row[],
  });
  const [f, setF] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const gst = f ? n(f.taxable) * (n(f.cgst_rate) + n(f.sgst_rate) + n(f.igst_rate)) / 100 : 0;
  async function save() {
    setErr(null);
    if (!f?.head) return setErr('Choose the expense head');
    if (!(n(f.taxable) > 0)) return setErr('Enter the amount (without GST)');
    const { error: e } = await supabase.from('india_expenses').insert({
      exp_date: f.exp_date, head: f.head, supplier_id: f.supplier_id || null, party_name: f.party_name || null, bill_no: f.bill_no || null,
      taxable: n(f.taxable), cgst_rate: n(f.cgst_rate), sgst_rate: n(f.sgst_rate), igst_rate: n(f.igst_rate), itc_eligible: f.itc_eligible !== false,
      account_id: f.account_id || null, notes: f.notes || null,
    });
    if (e) return setErr(errorMessage(e));
    toast('ok', 'Expense saved'); setF(null); qc.invalidateQueries({ queryKey: ['acc-expenses'] });
  }
  async function remove(r: Row) {
    if (!confirm(`Delete ${r.doc_no}?`)) return;
    const { error: e } = await supabase.from('india_expenses').delete().eq('id', r.id);
    if (e) return toast('err', errorMessage(e));
    qc.invalidateQueries({ queryKey: ['acc-expenses'] });
  }
  const sum = (k: string) => data.reduce((s, r) => s + num(r[k]), 0);
  const pickSupplier = (id: number | null) => {
    const s = (suppliers.data ?? []).find((x) => x.id === id);
    const intra = !s || String(s.state ?? '').startsWith('33');
    setF((p) => ({ ...p, supplier_id: id, ...(p && !n(p.cgst_rate) && !n(p.sgst_rate) && !n(p.igst_rate) ? (intra ? { cgst_rate: '9', sgst_rate: '9', igst_rate: '' } : { cgst_rate: '', sgst_rate: '', igst_rate: '18' }) : {}) }));
  };
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Expenses" subtitle={`${inr(sum('taxable'))} + GST ${inr(sum('cgst') + sum('sgst') + sum('igst'))}`}
        actions={<><ExportButtons title="Expenses" landscape /><button className="btn-primary" onClick={() => setF({ exp_date: isoDate(), itc_eligible: true })}><Plus size={15} /> New expense</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">{ui}</div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No expenses in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>No</th><th>Head</th><th>Supplier</th><th>Bill no</th><th className="num">Amount</th><th className="num">GST</th><th className="num">Total</th><th>ITC</th><th>Paid from</th><th /></tr></thead>
            <tbody>{data.map((r) => (
              <tr key={r.id}><td>{dateFmt(r.exp_date)}</td><td>{r.doc_no}</td><td>{r.head}</td><td>{r.sup?.name ?? r.party_name}{r.sup?.gstin && <div className="text-xs text-ink-400">{r.sup.gstin}</div>}</td><td>{r.bill_no}</td>
                <td className="num">{inr(r.taxable)}</td><td className="num">{inr(num(r.cgst) + num(r.sgst) + num(r.igst))}</td><td className="num font-medium">{inr(r.total)}</td>
                <td>{r.itc_eligible && r.sup?.gstin ? <Badge color="green">Yes</Badge> : <Badge color="gray">No</Badge>}</td><td>{r.acc?.name ?? <span className="text-amber-600">unpaid</span>}</td>
                <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => remove(r)}><Trash2 size={14} /></button></td></tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={5} className="text-right">Total</td><td className="num">{inr(sum('taxable'))}</td><td className="num">{inr(sum('cgst') + sum('sgst') + sum('igst'))}</td><td className="num">{inr(sum('total'))}</td><td colSpan={3} /></tr></tfoot>
          </table>
        )}
      </div>
      <Modal open={!!f} onClose={() => setF(null)} title="New expense" size="lg" footer={<><button className="btn-secondary" onClick={() => setF(null)}>Cancel</button><button className="btn-gold" onClick={save}>Save</button></>}>
        {f && (
          <div className="grid gap-4 md:grid-cols-2">
            <ErrorBox error={err} />
            <Field label="Date"><input type="date" className="input" value={f.exp_date} onChange={(e) => set('exp_date', e.target.value)} /></Field>
            <Field label="Expense head *"><input className="input" list="exp-heads" value={f.head ?? ''} onChange={(e) => set('head', e.target.value)} /><datalist id="exp-heads">{EXP_HEADS.map((h) => <option key={h} value={h} />)}</datalist></Field>
            <Field label="Supplier (with GSTIN for ITC)"><select className="input" value={f.supplier_id ?? ''} onChange={(e) => pickSupplier(Number(e.target.value) || null)}><option value="">— none —</option>{(suppliers.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}{x.gstin ? ` · ${x.gstin}` : ''}</option>)}</select></Field>
            {!f.supplier_id && <Field label="Paid to"><input className="input" value={f.party_name ?? ''} onChange={(e) => set('party_name', e.target.value)} /></Field>}
            <Field label="Bill no"><input className="input" value={f.bill_no ?? ''} onChange={(e) => set('bill_no', e.target.value)} /></Field>
            <Field label="Amount ₹ (without GST) *"><input className="input" inputMode="decimal" value={f.taxable ?? ''} onChange={(e) => set('taxable', e.target.value)} /></Field>
            <div className="grid grid-cols-3 gap-2 md:col-span-2">
              <Field label="CGST %"><input className="input" inputMode="decimal" value={f.cgst_rate ?? ''} onChange={(e) => set('cgst_rate', e.target.value)} /></Field>
              <Field label="SGST %"><input className="input" inputMode="decimal" value={f.sgst_rate ?? ''} onChange={(e) => set('sgst_rate', e.target.value)} /></Field>
              <Field label="IGST %"><input className="input" inputMode="decimal" value={f.igst_rate ?? ''} onChange={(e) => set('igst_rate', e.target.value)} /></Field>
            </div>
            <div className="text-sm text-ink-600 md:col-span-2">GST {inr(gst)} · Total <b>{inr(n(f.taxable) + gst)}</b></div>
            <Field label="Paid from"><select className="input" value={f.account_id ?? ''} onChange={(e) => set('account_id', Number(e.target.value) || null)}><option value="">Not paid yet</option>{(accounts.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <label className="flex items-center gap-2 self-end pb-2.5 text-sm"><input type="checkbox" checked={f.itc_eligible !== false} onChange={(e) => set('itc_eligible', e.target.checked)} /> Claim ITC on this bill</label>
            <Field label="Notes" className="md:col-span-2"><input className="input" value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Bank / cash book
// ---------------------------------------------------------------------------------------------
export function BankBookPage() {
  const accounts = useList('india_bank_accounts', '*');
  const [acc, setAcc] = useState<number | ''>('');
  const { from, to, ui } = useDates(31);
  const a = (accounts.data ?? []).find((x) => x.id === acc) ?? (accounts.data ?? [])[0];
  const { data, isLoading } = useQuery({
    queryKey: ['acc-bankbook', a?.id],
    enabled: !!a,
    queryFn: async () => {
      const [p, e] = await Promise.all([
        supabase.from('india_payments').select('*, sup:india_suppliers(name), cus:india_customers(name), exp:export_invoices(invoice_no)').eq('account_id', a!.id),
        supabase.from('india_expenses').select('id, doc_no, exp_date, head, total, party_name, sup:india_suppliers(name)').eq('account_id', a!.id),
      ]);
      const rows = [
        ...((p.data ?? []) as Row[]).map((r) => ({ date: r.pay_date as string, doc: r.doc_no, text: r.sup?.name ?? r.cus?.name ?? (r.exp ? `Export ${r.exp.invoice_no}` : r.party_name ?? ''), inAmt: r.direction === 'IN' ? num(r.amount) : 0, outAmt: r.direction === 'OUT' ? num(r.amount) : 0 })),
        ...((e.data ?? []) as Row[]).map((r) => ({ date: r.exp_date as string, doc: r.doc_no, text: `${r.head} · ${r.sup?.name ?? r.party_name ?? ''}`, inAmt: 0, outAmt: num(r.total) })),
      ].sort((x, y) => x.date.localeCompare(y.date));
      return rows;
    },
  });
  const opening = num(a?.opening_balance) + (data ?? []).filter((r) => r.date < from).reduce((s, r) => s + r.inAmt - r.outAmt, 0);
  let bal = opening;
  const rows = (data ?? []).filter((r) => r.date >= from && r.date <= to).map((r) => ({ ...r, bal: (bal = round2(bal + r.inAmt - r.outAmt)) }));
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Bank / Cash Book" subtitle={a ? `${a.name} · opening ${inr(opening)} · closing ${inr(bal)}` : 'Add a bank account in Master → Bank Accounts (India)'} actions={<ExportButtons title={`Bank / Cash Book ${a?.name ?? ''}`} />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Account"><select className="input" value={a?.id ?? ''} onChange={(e) => setAcc(Number(e.target.value) || '')}>{(accounts.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        {ui}
      </div>
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Date</th><th>No</th><th>Particulars</th><th className="num">Receipts</th><th className="num">Payments</th><th className="num">Balance</th></tr></thead>
            <tbody>
              <tr className="bg-ink-50 font-medium"><td>{dateFmt(from)}</td><td /><td>Opening balance</td><td /><td /><td className="num">{inr(opening)}</td></tr>
              {rows.map((r, i) => <tr key={i}><td>{dateFmt(r.date)}</td><td>{r.doc}</td><td>{r.text}</td><td className="num">{r.inAmt ? inr(r.inAmt) : ''}</td><td className="num">{r.outAmt ? inr(r.outAmt) : ''}</td><td className="num font-medium">{inr(r.bal)}</td></tr>)}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Ledgers: supplier payables, customer receivables, export realisation
// ---------------------------------------------------------------------------------------------
export function LedgersPage() {
  const [tab, setTab] = useState('suppliers');
  const { data, isLoading, error } = useQuery({
    queryKey: ['acc-ledgers'],
    queryFn: async () => {
      const [sup, pur, exp, pay, cus, sal, exi] = await Promise.all([
        supabase.from('india_suppliers').select('id, name, gstin'),
        supabase.from('india_purchases').select('supplier_id, supplier, total').is('adjustment_id', null),
        supabase.from('india_expenses').select('supplier_id, total'),
        supabase.from('india_payments').select('direction, party_type, supplier_id, customer_id, export_invoice_id, amount, foreign_amount'),
        supabase.from('india_customers').select('id, name, gstin'),
        supabase.from('india_sales').select('customer_id, customer_name, total, status'),
        supabase.from('export_invoices').select('id, invoice_no, invoice_date, consignee_name, currency, total_amount'),
      ]);
      return { sup: sup.data ?? [], pur: pur.data ?? [], exp: exp.data ?? [], pay: pay.data ?? [], cus: cus.data ?? [], sal: sal.data ?? [], exi: exi.data ?? [] } as Record<string, Row[]>;
    },
  });
  const supRows = useMemo(() => (data?.sup ?? []).map((s) => {
    const bills = data!.pur.filter((p) => p.supplier_id === s.id).reduce((a, p) => a + num(p.total), 0) + data!.exp.filter((e) => e.supplier_id === s.id).reduce((a, e) => a + num(e.total), 0);
    const paid = data!.pay.filter((p) => p.direction === 'OUT' && p.supplier_id === s.id).reduce((a, p) => a + num(p.amount), 0);
    return { name: s.name, gstin: s.gstin, bills, paid, bal: round2(bills - paid) };
  }).filter((r) => r.bills || r.paid).sort((a, b) => b.bal - a.bal), [data]);
  const cusRows = useMemo(() => (data?.cus ?? []).map((c) => {
    const billed = data!.sal.filter((s) => s.customer_id === c.id && s.status !== 'CANCELLED').reduce((a, s) => a + num(s.total), 0);
    const recd = data!.pay.filter((p) => p.direction === 'IN' && p.customer_id === c.id).reduce((a, p) => a + num(p.amount), 0);
    return { name: c.name, gstin: c.gstin, billed, recd, bal: round2(billed - recd) };
  }).filter((r) => r.billed || r.recd).sort((a, b) => b.bal - a.bal), [data]);
  const expRows = useMemo(() => (data?.exi ?? []).map((e) => {
    const p = data!.pay.filter((x) => x.direction === 'IN' && x.export_invoice_id === e.id);
    const foreign = p.reduce((a, x) => a + num(x.foreign_amount), 0);
    const inrAmt = p.reduce((a, x) => a + num(x.amount), 0);
    return { no: e.invoice_no, date: e.invoice_date, party: e.consignee_name, cur: e.currency, value: num(e.total_amount), foreign, inr: inrAmt, bal: round2(num(e.total_amount) - foreign) };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date))), [data]);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Ledgers" subtitle="Who owes what" actions={<ExportButtons title={`Ledger — ${tab}`} />} />
      <div className="mb-4"><Tabs tabs={[{ key: 'suppliers', label: 'Suppliers (payable)' }, { key: 'customers', label: 'Customers in India (receivable)' }, { key: 'exports', label: 'Export realisation' }]} value={tab} onChange={setTab} /></div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : tab === 'suppliers' ? (
          <table className="table"><thead><tr><th>Supplier</th><th>GSTIN</th><th className="num">Bills</th><th className="num">Paid</th><th className="num">Balance to pay</th></tr></thead>
            <tbody>{supRows.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.gstin}</td><td className="num">{inr(r.bills)}</td><td className="num">{inr(r.paid)}</td><td className={`num font-semibold ${r.bal > 0 ? 'text-rose-600' : ''}`}>{inr(r.bal)}</td></tr>)}</tbody></table>
        ) : tab === 'customers' ? (
          <table className="table"><thead><tr><th>Customer</th><th>GSTIN</th><th className="num">Invoiced</th><th className="num">Received</th><th className="num">Balance to receive</th></tr></thead>
            <tbody>{cusRows.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.gstin}</td><td className="num">{inr(r.billed)}</td><td className="num">{inr(r.recd)}</td><td className={`num font-semibold ${r.bal > 0 ? 'text-rose-600' : ''}`}>{inr(r.bal)}</td></tr>)}</tbody></table>
        ) : (
          <table className="table"><thead><tr><th>Invoice</th><th>Date</th><th>Consignee</th><th className="num">Invoice value</th><th className="num">Realised</th><th className="num">INR credited</th><th className="num">Pending</th></tr></thead>
            <tbody>{expRows.map((r) => <tr key={r.no}><td>{r.no}</td><td>{dateFmt(r.date)}</td><td>{r.party}</td><td className="num">{r.cur} {r.value.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td><td className="num">{r.cur} {r.foreign.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td><td className="num">{inr(r.inr)}</td>
              <td className={`num font-semibold ${r.bal > 0.01 ? 'text-rose-600' : 'text-emerald-700'}`}>{r.bal > 0.01 ? `${r.cur} ${r.bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : 'Realised'}</td></tr>)}</tbody></table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Profit & loss (simple trading + expenses)
// ---------------------------------------------------------------------------------------------
export function ProfitLossPage() {
  // Indian financial year starts on 1 April
  const [from, setFrom] = useState(() => { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-04-01`; });
  const [to, setTo] = useState(isoDate());
  const { data, isLoading, error } = useQuery({
    queryKey: ['acc-pl', from, to],
    queryFn: async () => {
      const dayBefore = isoDate(new Date(new Date(from).getTime() - 86400_000));
      const [sales, purchases, open, close] = await Promise.all([
        loadSales(from, to), loadPurchases(from, to),
        rpc<Row[]>('india_stock_balance', { p_as_of: dayBefore }), rpc<Row[]>('india_stock_balance', { p_as_of: to }),
      ]);
      return { sales, purchases, open, close };
    },
  });
  if (isLoading || !data) return <div className="mx-auto max-w-4xl"><PageHeader title="Profit & Loss" /><ErrorBox error={error} />{!error && <Loading />}</div>;
  const exportSales = data.sales.filter((s) => s.source === 'EXPORT').reduce((a, s) => a + s.taxable, 0);
  const domSales = data.sales.filter((s) => s.source === 'DOMESTIC' && s.status !== 'CANCELLED').reduce((a, s) => a + s.taxable, 0);
  const goods = data.purchases.filter((p) => p.source === 'INWARD').reduce((a, p) => a + p.taxable + (p.itc ? 0 : p.igst + p.cgst + p.sgst), 0);
  const opening = data.open.reduce((a, r) => a + num(r.value), 0);
  const closing = data.close.reduce((a, r) => a + num(r.value), 0);
  const cogs = opening + goods - closing;
  const gross = exportSales + domSales - cogs;
  const heads = new Map<string, number>();
  for (const p of data.purchases.filter((x) => x.source === 'EXPENSE')) heads.set(p.head, (heads.get(p.head) ?? 0) + p.taxable + (p.itc ? 0 : p.igst + p.cgst + p.sgst));
  const expenses = [...heads.values()].reduce((a, v) => a + v, 0);
  const net = gross - expenses;
  const Line = ({ k, v, bold = false, sub = false }: { k: string; v: number; bold?: boolean; sub?: boolean }) => (
    <tr className={bold ? 'font-semibold' : ''}><td className={sub ? 'pl-8 text-ink-600' : ''}>{k}</td><td className={`num ${v < 0 ? 'text-rose-600' : ''}`}>{inr(v)}</td></tr>
  );
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Profit & Loss" subtitle={`${dateFmt(from)} – ${dateFmt(to)} · amounts without GST`} actions={<ExportButtons title="Profit & Loss" subtitle={`${dateFmt(from)} – ${dateFmt(to)}`} />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="card overflow-x-auto" data-report>
        <table className="table">
          <thead><tr><th>Particulars</th><th className="num">Amount</th></tr></thead>
          <tbody>
            <Line k="Export sales" v={exportSales} sub /><Line k="Domestic sales" v={domSales} sub /><Line k="Total sales" v={exportSales + domSales} bold />
            <Line k="Opening stock" v={opening} sub /><Line k="Add: purchases of goods" v={goods} sub /><Line k="Less: closing stock" v={-closing} sub /><Line k="Cost of goods sold" v={cogs} bold />
            <Line k="Gross profit" v={gross} bold />
            {[...heads.entries()].map(([h, v]) => <Line key={h} k={h} v={v} sub />)}
            <Line k="Total expenses" v={expenses} bold />
            <tr className="bg-ink-50 text-base font-semibold"><td>{net >= 0 ? 'Net profit' : 'Net loss'}</td><td className={`num ${net < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{inr(net)}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-400">Simple management P&L from the app (stock at FIFO cost; GST you can claim as ITC is not a cost). Your CA's books remain the final accounts.</p>
    </div>
  );
}
