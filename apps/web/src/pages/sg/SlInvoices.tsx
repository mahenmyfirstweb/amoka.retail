/**
 * Customer tax invoices (Star Lucents Pte Ltd): LCL cargo, freight, delivery and other charges.
 * Free-text lines with a GST code per line, own customers, payments received, print in the company's format.
 * Every invoice / payment posts to the Singapore ledger and is counted in GST F5.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, Plus, Printer, Trash2, Wallet, X } from 'lucide-react';
import { rpc, supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { useAuth } from '../../lib/auth';
import { usePageCan } from '../../lib/pageCan';
import { useActiveCompany } from '../../lib/company';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, SearchInput, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import { num, sgToday, sgd, useSgSettings } from './sgLib';
import { DISC_LABEL, dmy, downloadSlInvoice, isDiscLine, printSlInvoice, printSlReceipt, receiptNo, splitDiscount, TAX_NAMES, termsText } from './slInvoicePdf';

const amt = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
const balance = (i: Row) => Math.round((num(i.total) - num(i.paid)) * 100) / 100;
function statusOf(i: Row): [string, 'green' | 'amber' | 'red' | 'gray'] {
  if (i.status === 'VOID') return ['Deleted', 'gray'];
  const b = balance(i);
  if (b <= 0.004) return ['Paid', 'green'];
  if (String(i.due_date ?? '') < sgToday()) return ['Overdue', 'red'];
  return [num(i.paid) > 0 ? 'Part paid' : 'Unpaid', 'amber'];
}

function useSgCustomers(companyId: number | null) {
  return useQuery({
    queryKey: ['sl-customers', companyId],
    enabled: !!companyId,
    queryFn: async () => ((await supabase.from('sg_customers').select('*').eq('company_id', companyId!).order('name')).data ?? []) as Row[],
  });
}
function useIncomeAccounts(companyId: number | null) {
  return useQuery({
    queryKey: ['sl-income-accs', companyId],
    enabled: !!companyId,
    queryFn: async () => ((await supabase.from('sg_accounts').select('id, code, name, sub_type').eq('company_id', companyId!).eq('type', 'INCOME').eq('is_active', true).order('code')).data ?? []) as Row[],
  });
}
async function loadInvoice(id: number) {
  const { data, error } = await supabase.from('sg_invoices').select('*, lines:sg_invoice_lines(*), payments:sg_invoice_payments(*, acc:sg_accounts(name))').eq('id', id).single();
  if (error) throw error;
  const r = data as Row;
  r.lines = ((r.lines ?? []) as Row[]).sort((a, b) => a.line_no - b.line_no);
  r.payments = ((r.payments ?? []) as Row[]).sort((a, b) => String(a.pay_date).localeCompare(String(b.pay_date)));
  return r;
}

/** Payment terms: COD (cash on delivery, stored as 0 days) or a number of days. */
export function TermsInput({ value, onChange }: { value: unknown; onChange: (v: string) => void }) {
  const n = Number(value ?? 0) || 0;
  const days = n > 0 || String(value ?? '0') === '';   // '' = days being typed
  return (
    <div className="flex gap-2">
      <select className="input w-56" value={days ? 'DAYS' : 'COD'} onChange={(e) => onChange(e.target.value === 'DAYS' ? String(n > 0 ? n : 30) : '0')}>
        <option value="COD">COD (Cash on Delivery)</option>
        <option value="DAYS">Credit (number of days)</option>
      </select>
      {days && <input className="input w-24" inputMode="numeric" value={n > 0 ? String(n) : ''} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />}
      {days && <span className="self-center text-sm text-ink-500">days</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------------------------
export function SlInvoiceList() {
  const { company, companyId } = useActiveCompany();
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const nav = useNavigate();
  const [from, setFrom] = useState(`${sgToday().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(sgToday());
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'open' | 'paid' | 'void'>('all');
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['sl-invoices', companyId, from, to],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from('sg_invoices').select('*').eq('company_id', companyId!).gte('inv_date', from).lte('inv_date', to).order('inv_date', { ascending: false }).order('id', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const rows = data.filter((i) => {
    const s = q.trim().toLowerCase();
    if (s && ![i.invoice_no, i.cust_name, i.cust_code, i.subject, i.cargo, i.container_no].some((v) => String(v ?? '').toLowerCase().includes(s))) return false;
    if (show === 'void') return i.status === 'VOID';
    if (i.status === 'VOID') return false;
    if (show === 'open') return balance(i) > 0.004;
    if (show === 'paid') return balance(i) <= 0.004;
    return true;
  });
  const tot = rows.filter((i) => i.status !== 'VOID').reduce((a, i) => ({ sub: a.sub + num(i.subtotal), gst: a.gst + num(i.gst), total: a.total + num(i.total), paid: a.paid + num(i.paid) }), { sub: 0, gst: 0, total: 0, paid: 0 });
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Customer Invoices" subtitle={`${company?.name ?? ''} · cargo, freight & delivery tax invoices`}
        actions={<><ExportButtons title="Customer Invoices" subtitle={`${dmy(from)} – ${dmy(to)}`} landscape />
          <Link to="/sl/customers" className="btn-secondary">Customers</Link>
          {canDo('add', 'sg_invoices') && <Link to="/sl/invoices/new" className="btn-primary"><Plus size={15} /> New invoice</Link>}</>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Show">
          <select className="input" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
            <option value="all">All invoices</option><option value="open">Not fully paid</option><option value="paid">Paid</option><option value="void">Deleted</option>
          </select>
        </Field>
        <div className="min-w-[220px] flex-1"><SearchInput value={q} onChange={setQ} placeholder="Search invoice no, customer, subject, cargo…" /></div>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !rows.length ? <Empty>No invoices in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Invoice no</th><th>Customer</th><th>Subject / cargo</th><th className="num">Before GST</th><th className="num">GST</th><th className="num">Total</th><th className="num">Received</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((i) => { const [st, c] = statusOf(i); return (
                <tr key={i.id} className={`cursor-pointer hover:bg-ink-50 ${i.status === 'VOID' ? 'text-ink-300 line-through' : ''}`} onClick={() => nav(`/sl/invoices/${i.id}`)}>
                  <td>{dmy(i.inv_date)}</td><td className="font-medium">{i.invoice_no}</td><td>{i.cust_name}</td>
                  <td>{[i.subject, i.cargo].filter(Boolean).join(' · ')}</td>
                  <td className="num">{sgd(i.subtotal)}</td><td className="num">{sgd(i.gst)}</td><td className="num font-medium">{sgd(i.total)}</td>
                  <td className="num">{sgd(i.paid)}</td><td className="num">{i.status === 'VOID' ? '' : sgd(balance(i))}</td><td><Badge color={c}>{st}</Badge></td>
                </tr>); })}
              <tr className="font-semibold"><td colSpan={4}>Total ({rows.filter((i) => i.status !== 'VOID').length} invoices)</td>
                <td className="num">{sgd(tot.sub)}</td><td className="num">{sgd(tot.gst)}</td><td className="num">{sgd(tot.total)}</td><td className="num">{sgd(tot.paid)}</td><td className="num">{sgd(tot.total - tot.paid)}</td><td /></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// New / edit
// ---------------------------------------------------------------------------------------------
interface Line { description: string; tax_code: string; amount: string; account_id: number | null }
const blank = (): Line => ({ description: '', tax_code: 'ST', amount: '', account_id: null });

export function SlInvoiceEdit() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const { company, companyId } = useActiveCompany();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const customers = useSgCustomers(companyId);
  const accounts = useIncomeAccounts(companyId);
  const [f, setF] = useState<Row | null>(editId ? null : { inv_date: sgToday(), invoice_no: '', customer_id: null, terms_days: '', subject: '', cargo: '', container_no: '', notes: '' });
  const [lines, setLines] = useState<Line[]>(editId ? [] : [blank()]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCust, setNewCust] = useState(false);
  const [noTouched, setNoTouched] = useState(false);
  const [disc, setDisc] = useState('');                 // discount amount (SGD, before GST)
  const [discTax, setDiscTax] = useState('ST');         // tax code of the lines the discount is on
  const [adv, setAdv] = useState<Row>({ amount: '', account_id: null, reference: '' }); // advance received (new invoice)
  const moneyAccs = useQuery({
    queryKey: ['sl-money-accs', companyId],
    enabled: !!companyId && !editId,
    queryFn: async () => ((await supabase.from('sg_accounts').select('id, name, sub_type').eq('company_id', companyId!).in('sub_type', ['BANK', 'CASH']).eq('is_active', true).order('code')).data ?? []) as Row[],
  });
  // Charge names used on earlier invoices (latest first): suggested while typing, fill the tax code and income account.
  const pastQ = useQuery({
    queryKey: ['sl-past-lines', companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase.from('sg_invoice_lines').select('description, tax_code, account_id, inv:sg_invoices!inner(company_id, status)')
        .eq('inv.company_id', companyId!).neq('inv.status', 'VOID').order('id', { ascending: false }).limit(1000);
      const seen = new Map<string, Row>();
      for (const l of (data ?? []) as Row[]) {
        const d = String(l.description ?? '').trim();
        if (!d || d.startsWith(DISC_LABEL)) continue;
        if (!seen.has(d.toUpperCase())) seen.set(d.toUpperCase(), { description: d, tax_code: l.tax_code, account_id: l.account_id });
      }
      return [...seen.values()];
    },
  });
  const [sugAt, setSugAt] = useState<number | null>(null);
  const suggestions = (text: string) => {
    const t = text.trim().toUpperCase();
    return (pastQ.data ?? []).filter((p) => (!t || p.description.toUpperCase().includes(t)) && p.description.toUpperCase() !== t).slice(0, 8);
  };
  const sgSettings = useSgSettings(companyId);
  const defTerms = String(sgSettings.data?.default_terms_days ?? 0);
  // Always load fresh for editing (own key, no cache), then fill the form once
  const existing = useQuery({
    queryKey: ['sl-invoice-edit', editId],
    enabled: !!editId,
    gcTime: 0,
    staleTime: 0,
    queryFn: () => loadInvoice(editId!),
  });
  useEffect(() => {
    const r = existing.data;
    if (!r) return;
    setF({ ...r, terms_days: String(r.terms_days ?? '') });
    const d = (r.lines as Row[]).find(isDiscLine);
    setDisc(d ? String(splitDiscount(r.lines as Row[]).discount) : ''); setDiscTax(d ? String(d.tax_code) : 'ST');
    setLines((r.lines as Row[]).filter((l) => !isDiscLine(l)).map((l) => ({ description: l.description, tax_code: l.tax_code, amount: String(l.amount), account_id: l.account_id })));
  }, [existing.data]);
  const nextNo = useQuery({
    queryKey: ['sl-next-no', companyId, f?.inv_date],
    enabled: !editId && !!companyId && !!f?.inv_date,
    queryFn: () => rpc<string>('sg_next_invoice_no', { p_company: companyId, p_date: f!.inv_date }),
    staleTime: 0,
  });
  // New invoice: fill in the next running number and the default payment terms (both can be changed)
  useEffect(() => { if (!editId && !noTouched && nextNo.data) setF((p) => (p ? { ...p, invoice_no: nextNo.data } : p)); }, [editId, noTouched, nextNo.data]);
  useEffect(() => { if (!editId && sgSettings.isSuccess) setF((p) => (p && p.terms_days === '' && !p.customer_id ? { ...p, terms_days: defTerms } : p)); }, [editId, sgSettings.isSuccess, defTerms]);
  const rate = company?.gst_registered === false ? 0 : num(company?.tax_rate) || 9;
  const gross = lines.reduce((s, l) => s + amt(l.amount), 0);
  const dAmt = Math.round(amt(disc) * 100) / 100;
  const sub = gross - dAmt;
  const stBase = lines.filter((l) => l.tax_code === 'ST').reduce((s, l) => s + amt(l.amount), 0) - (discTax === 'ST' ? dAmt : 0);
  const gst = Math.round(stBase * rate) / 100;
  const advAmt = editId ? 0 : Math.round(amt(adv.amount) * 100) / 100;
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const setLine = (i: number, k: keyof Line, v: unknown) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const cust = (customers.data ?? []).find((c) => c.id === f?.customer_id);
  const showAcc = (accounts.data ?? []).length > 1;

  async function save() {
    if (!f) return;
    setErr(null);
    const ls = lines.filter((l) => l.description.trim() || amt(l.amount));
    if (!f.customer_id) return setErr('Choose the customer');
    if (!ls.length) return setErr('Add at least one line');
    if (ls.some((l) => !l.description.trim())) return setErr('Every line needs a description');
    const discBase = ls.filter((l) => l.tax_code === discTax).reduce((s, l) => s + amt(l.amount), 0);
    if (dAmt < 0) return setErr('Discount cannot be negative');
    if (dAmt > 0 && dAmt > discBase + 0.004) return setErr(`Discount is more than the ${discTax} lines (${sgd(discBase)})`);
    if (advAmt > 0 && !adv.account_id) return setErr('Choose where the advance was received (bank / cash)');
    if (advAmt > Math.round((sub + gst) * 100) / 100 + 0.004) return setErr('Advance is more than the invoice total');
    const discLine = dAmt > 0 ? [{ description: DISC_LABEL, tax_code: discTax, amount: -dAmt, account_id: ls.find((l) => l.tax_code === discTax)?.account_id ?? null }] : [];
    setBusy(true);
    try {
      const r = await rpc<Row>('sg_save_invoice', { p: {
        id: editId, company_id: companyId, invoice_no: f.invoice_no, inv_date: f.inv_date, customer_id: f.customer_id,
        terms_days: f.terms_days === '' ? null : Number(f.terms_days), subject: f.subject, cargo: f.cargo, container_no: f.container_no, notes: f.notes,
        lines: [...ls.map((l) => ({ description: l.description, tax_code: l.tax_code, amount: amt(l.amount), account_id: l.account_id })), ...discLine],
      } });
      if (advAmt > 0) {
        try {
          await rpc('sg_add_invoice_payment', { p: { invoice_id: r.id, pay_date: f.inv_date, amount: advAmt, account_id: adv.account_id, reference: adv.reference || 'Advance' } });
        } catch (e) { toast('err', `Invoice saved, but the advance was not recorded: ${errorMessage(e)} — use Record payment`); }
      }
      toast('ok', `Invoice ${r.invoice_no} saved`);
      qc.invalidateQueries({ queryKey: ['sl-invoices'] }); qc.invalidateQueries({ queryKey: ['sl-invoice'] }); qc.invalidateQueries({ queryKey: ['sl-next-no'] }); qc.invalidateQueries({ queryKey: ['sl-past-lines'] }); qc.invalidateQueries({ queryKey: ['sg-sync'] });
      nav(`/sl/invoices/${r.id}`, { replace: true });
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  if (editId && existing.error) return <ErrorBox error={existing.error} />;
  if (editId && (existing.isLoading || !f)) return <Loading />;
  if (!f) return null;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={editId ? `Edit invoice ${f.invoice_no}` : 'New customer invoice'} subtitle={company?.name} back={editId ? `/sl/invoices/${editId}` : '/sl/invoices'} />
      <div className="card mb-4 grid gap-4 p-5 md:grid-cols-3">
        <Field label="Invoice date"><input type="date" className="input" value={f.inv_date} onChange={(e) => set('inv_date', e.target.value)} /></Field>
        <Field label="Invoice no" hint={editId ? undefined : 'Next running number — filled in automatically'}>
          <input className="input" value={f.invoice_no ?? ''} onChange={(e) => { setNoTouched(true); set('invoice_no', e.target.value); }} />
        </Field>
        <Field label="Payment terms" hint={cust ? `Customer default: ${termsText(cust.terms_days)}` : undefined}>
          <TermsInput value={f.terms_days} onChange={(v) => set('terms_days', v)} />
        </Field>
        <Field label="Bill to (customer) *" className="md:col-span-2">
          <div className="flex gap-2">
            <select className="input flex-1" value={f.customer_id ?? ''} onChange={(e) => { const id = Number(e.target.value) || null; const c = (customers.data ?? []).find((x) => x.id === id); setF((p) => ({ ...p, customer_id: id, terms_days: c ? String(c.terms_days) : (p?.terms_days ?? defTerms) })); }}>
              <option value="">Choose…</option>
              {(customers.data ?? []).filter((c) => c.is_active || c.id === f.customer_id).map((c) => <option key={c.id} value={c.id}>{c.name} (ID {c.code})</option>)}
            </select>
            <button type="button" className="btn-secondary whitespace-nowrap" onClick={() => setNewCust(true)}><Plus size={14} /> New customer</button>
          </div>
          {cust && <p className="mt-1 whitespace-pre-line text-xs text-ink-500">{[cust.uen && `UEN: ${cust.uen}`, cust.address, cust.phone && `Phone: ${cust.phone}`, cust.email && `Email: ${cust.email}`].filter(Boolean).join('\n')}</p>}
        </Field>
        <Field label="Container no"><input className="input" value={f.container_no ?? ''} onChange={(e) => set('container_no', e.target.value)} /></Field>
        <Field label="Subject" className="md:col-span-2"><input className="input" placeholder="e.g. LCL From Madurai to Singapore" value={f.subject ?? ''} onChange={(e) => set('subject', e.target.value)} /></Field>
        <Field label="Cargo"><input className="input" placeholder="e.g. Garments" value={f.cargo ?? ''} onChange={(e) => set('cargo', e.target.value)} /></Field>
      </div>

      <div className="card mb-4 overflow-x-auto md:overflow-visible p-0">
        <table className="table">
          <thead><tr><th className="w-10">Item</th><th>Description</th><th className="w-48">Tax</th>{showAcc && <th className="w-48">Income account</th>}<th className="num w-36">Amount (SGD)</th><th className="w-8" /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="align-top">
                <td className="pt-4 text-center">{i + 1}</td>
                <td className="relative">
                  <textarea className="input min-h-[2.6rem]" rows={l.description.includes('\n') ? 2 : 1} placeholder="Type or pick a charge used before (Enter = second line)" value={l.description}
                    onFocus={() => setSugAt(i)} onBlur={() => setTimeout(() => setSugAt((s) => (s === i ? null : s)), 150)}
                    onChange={(e) => { setLine(i, 'description', e.target.value); setSugAt(i); }} />
                  {sugAt === i && suggestions(l.description).length > 0 && (
                    <div className="absolute left-2 right-2 top-full z-20 -mt-1 max-h-64 overflow-auto rounded-lg border border-ink-200 bg-white py-1 shadow-lg">
                      <div className="px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-400">Used on earlier invoices</div>
                      {suggestions(l.description).map((p) => (
                        <button key={p.description} type="button" className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm hover:bg-ink-50"
                          onMouseDown={(e) => { e.preventDefault(); setLines((ls) => ls.map((x, j) => (j === i ? { ...x, description: p.description, tax_code: p.tax_code || x.tax_code, account_id: p.account_id ?? x.account_id } : x))); setSugAt(null); }}>
                          <span className="whitespace-pre-line">{p.description}</span><span className="shrink-0 text-xs text-ink-400">{p.tax_code}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </td>
                <td><select className="input" value={l.tax_code} onChange={(e) => setLine(i, 'tax_code', e.target.value)}>
                  {Object.entries(TAX_NAMES).map(([k, v]) => <option key={k} value={k}>{k} — {k === 'ST' ? `${rate}% GST` : v}</option>)}
                </select></td>
                {showAcc && <td><select className="input" value={l.account_id ?? ''} onChange={(e) => setLine(i, 'account_id', Number(e.target.value) || null)}>
                  <option value="">4200 Freight, cargo & delivery</option>
                  {(accounts.data ?? []).filter((a) => a.sub_type !== 'SERVICE_INCOME').map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                </select></td>}
                <td><input className="input text-right" inputMode="decimal" value={l.amount} onChange={(e) => setLine(i, 'amount', e.target.value)} /></td>
                <td className="pt-3"><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" title="Remove line" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]))}><X size={15} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-ink-100 p-4">
          <button className="btn-secondary" onClick={() => setLines((ls) => [...ls, blank()])}><Plus size={14} /> Add line</button>
          <div className="min-w-[260px] space-y-1 text-sm">
            <div className="flex justify-between"><span>SubTotal</span><span>{sgd(gross)}</span></div>
            <div className="flex items-center justify-between gap-2"><span>Less: Discount</span>
              <span className="flex items-center gap-1">
                <select className="input w-20 px-1.5 py-1 text-xs" title="Which lines the discount is on (ST lowers the GST)" value={discTax} onChange={(e) => setDiscTax(e.target.value)}>
                  {Object.keys(TAX_NAMES).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <input className="input w-28 py-1 text-right" inputMode="decimal" placeholder="0.00" value={disc} onChange={(e) => setDisc(e.target.value)} />
              </span></div>
            {dAmt > 0 && <div className="flex justify-between text-ink-500"><span>After discount</span><span>{sgd(sub)}</span></div>}
            <div className="flex justify-between font-medium"><span>GST {rate}% (only ST items)</span><span>{sgd(gst)}</span></div>
            <div className="flex justify-between border-t border-ink-100 pt-1 text-base font-semibold"><span>Total Amount</span><span>{sgd(sub + gst)}</span></div>
            {!editId && <>
              <div className="flex items-center justify-between gap-2 pt-1"><span>Advance received</span>
                <input className="input w-28 py-1 text-right" inputMode="decimal" placeholder="0.00" value={adv.amount} onChange={(e) => setAdv({ ...adv, amount: e.target.value })} /></div>
              {advAmt > 0 && <div className="flex gap-1">
                <select className="input flex-1 py-1 text-xs" value={adv.account_id ?? ''} onChange={(e) => setAdv({ ...adv, account_id: Number(e.target.value) || null })}>
                  <option value="">Received in…</option>{(moneyAccs.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <input className="input w-28 py-1 text-xs" placeholder="Ref (PayNow…)" value={adv.reference ?? ''} onChange={(e) => setAdv({ ...adv, reference: e.target.value })} />
              </div>}
              <div className="flex justify-between font-semibold"><span>Balance due</span><span>{sgd(sub + gst - advAmt)}</span></div>
            </>}
            {editId && <p className="pt-1 text-xs text-ink-400">Advance / payments: use <b>Record payment</b> on the invoice.</p>}
          </div>
        </div>
      </div>
      <div className="card mb-4 p-5"><Field label="Notes (printed under the table)"><textarea className="input" rows={2} value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field></div>
      <ErrorBox error={err} />
      <div className="flex justify-end gap-2">
        <button className="btn-secondary" onClick={() => (editId ? nav(`/sl/invoices/${editId}`, { replace: true }) : nav(-1))}>Cancel</button>
        <button className="btn-gold" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save invoice'}</button>
      </div>
      <CustomerModal open={newCust} companyId={companyId} onClose={() => setNewCust(false)} onSaved={(c) => { setF((p) => ({ ...p, customer_id: c.id, terms_days: String(c.terms_days ?? defTerms) })); setNewCust(false); }} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------------------------
export function SlInvoiceView() {
  const id = Number(useParams().id);
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const { companies } = useActiveCompany();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: inv, isLoading, error } = useQuery({ queryKey: ['sl-invoice', id], queryFn: () => loadInvoice(id) });
  const sgSet = useSgSettings(inv?.company_id ?? null);
  const co = { ...(companies.find((c) => c.id === inv?.company_id) ?? {}), inv_footer: sgSet.data?.inv_footer };
  const money = useQuery({
    queryKey: ['sl-money-accs', inv?.company_id],
    enabled: !!inv?.company_id,
    queryFn: async () => ((await supabase.from('sg_accounts').select('id, name, sub_type').eq('company_id', inv!.company_id).in('sub_type', ['BANK', 'CASH']).eq('is_active', true).order('code')).data ?? []) as Row[],
  });
  const [pay, setPay] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['sl-invoice', id] }); qc.invalidateQueries({ queryKey: ['sl-invoices'] }); qc.invalidateQueries({ queryKey: ['sg-sync'] }); };
  async function run(kind: string, f: () => Promise<unknown>) {
    setBusy(kind);
    try { await f(); } catch (e) { toast('err', errorMessage(e)); } finally { setBusy(''); }
  }
  async function savePay() {
    setErr(null);
    if (!(amt(pay?.amount) > 0)) return setErr('Enter the amount received');
    if (!pay?.account_id) return setErr('Choose where the money was received');
    try {
      await rpc('sg_add_invoice_payment', { p: { invoice_id: id, pay_date: pay.pay_date, amount: amt(pay.amount), account_id: pay.account_id, reference: pay.reference } });
      toast('ok', 'Payment recorded'); setPay(null); refresh();
    } catch (e) { setErr(errorMessage(e)); }
  }
  if (isLoading) return <Loading />;
  if (error || !inv) return <ErrorBox error={error ?? 'Invoice not found'} />;
  const [st, color] = statusOf(inv);
  const bal = balance(inv);
  const isVoid = inv.status === 'VOID';
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={`Invoice ${inv.invoice_no}`} subtitle={<><Badge color={color}>{st}</Badge> {inv.cust_name} · {dmy(inv.inv_date)}{inv.created_by_name ? ` · by ${inv.created_by_name}` : ''}</>} back="/sl/invoices"
        actions={<>
          <button className="btn-secondary" disabled={!!busy} onClick={() => run('print', () => printSlInvoice(inv, co))}><Printer size={15} /> {busy === 'print' ? 'Preparing…' : 'Print'}</button>
          <button className="btn-secondary" disabled={!!busy} onClick={() => run('pdf', () => downloadSlInvoice(inv, co))}><Download size={15} /> {busy === 'pdf' ? 'Preparing…' : 'PDF'}</button>
          {!isVoid && canDo('edit', 'sg_invoices_edit') && <Link to={`/sl/invoices/${id}/edit`} replace className="btn-secondary"><Pencil size={15} /> Edit</Link>}
          {!isVoid && canDo('delete', 'sg_invoices_delete') && <button className="btn-secondary text-rose-600" onClick={() => {
            const reason = prompt(`Delete (void) invoice ${inv.invoice_no}? It stays in the list as "Deleted" and is removed from the accounts and GST.\n\nReason:`);
            if (reason === null) return;
            run('void', async () => { await rpc('sg_void_invoice', { p_id: id, p_reason: reason }); toast('ok', 'Invoice deleted (void)'); refresh(); });
          }}><Trash2 size={15} /> Delete</button>}
          {!isVoid && bal > 0.004 && can('sg_invoices') && <button className="btn-primary" onClick={() => { setErr(null); setPay({ pay_date: sgToday(), amount: String(bal), account_id: (money.data ?? []).find((a) => a.sub_type === 'BANK')?.id ?? null, reference: '' }); }}><Wallet size={15} /> Record payment</button>}
        </>} />
      {isVoid && <div className="mb-4 rounded-lg bg-ink-100 px-4 py-2 text-sm text-ink-600">This invoice was deleted (void){inv.void_reason ? `: ${inv.void_reason}` : ''}. It is not in the accounts or GST F5.</div>}
      <div className="card mb-4 grid gap-4 p-5 text-sm md:grid-cols-3">
        <div><div className="label">Bill to</div><div className="font-medium">{inv.cust_name}</div>{inv.cust_uen && <div className="text-ink-500">UEN: {inv.cust_uen}</div>}<div className="whitespace-pre-line text-ink-500">{inv.cust_address}</div>
          <div className="text-ink-500">{[inv.cust_phone && `Phone: ${inv.cust_phone}`, inv.cust_email && `Email: ${inv.cust_email}`].filter(Boolean).join(' · ')}</div></div>
        <div className="space-y-0.5"><div><span className="text-ink-400">Customer ID:</span> {inv.cust_code}</div><div><span className="text-ink-400">Terms:</span> {termsText(inv.terms_days)}</div><div><span className="text-ink-400">Due:</span> {dmy(inv.due_date)}</div>{inv.container_no && <div><span className="text-ink-400">Container:</span> {inv.container_no}</div>}</div>
        <div>{inv.subject && <div><span className="text-ink-400">Subject:</span> <b>{inv.subject}</b></div>}{inv.cargo && <div><span className="text-ink-400">Cargo:</span> <b>{inv.cargo}</b></div>}</div>
      </div>
      <div className="card mb-4 overflow-x-auto">
        <table className="table">
          <thead><tr><th className="w-12">Item</th><th>Description</th><th>Tax</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {splitDiscount(inv.lines as Row[]).items.map((l, i) => <tr key={l.id}><td>{i + 1}</td><td className="whitespace-pre-line">{l.description}</td><td>{l.tax_code}</td><td className="num">{sgd(l.amount)}</td></tr>)}
            <tr><td colSpan={3} className="text-right">SubTotal</td><td className="num">{sgd(num(inv.subtotal) + splitDiscount(inv.lines as Row[]).discount)}</td></tr>
            {splitDiscount(inv.lines as Row[]).discount > 0 && <tr><td colSpan={3} className="text-right">Less: Discount ({(inv.lines as Row[]).find(isDiscLine)?.tax_code})</td><td className="num">- {sgd(splitDiscount(inv.lines as Row[]).discount)}</td></tr>}
            <tr className="font-medium"><td colSpan={3} className="text-right">GST {num(inv.gst_rate)}% Only ST Items</td><td className="num">{sgd(inv.gst)}</td></tr>
            <tr className="font-semibold"><td colSpan={3} className="text-right">Total Amount</td><td className="num">{sgd(inv.total)}</td></tr>
            <tr><td colSpan={3} className="text-right">Advance / payment received</td><td className="num">{sgd(inv.paid)}</td></tr>
            <tr className="font-semibold"><td colSpan={3} className="text-right">Balance Outstanding</td><td className="num">{sgd(bal)}</td></tr>
          </tbody>
        </table>
        {inv.notes && <p className="whitespace-pre-line border-t border-ink-100 p-4 text-sm text-ink-600">{inv.notes}</p>}
        {co.inv_footer && <p className="whitespace-pre-line border-t border-ink-100 p-4 text-xs text-ink-500">{co.inv_footer}</p>}
      </div>
      <div className="card p-5">
        <h3 className="mb-2 font-semibold">Payments received</h3>
        {!(inv.payments as Row[]).length ? <p className="text-sm text-ink-400">No payments yet.</p> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Receipt no</th><th>Received in</th><th>Reference</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>{(inv.payments as Row[]).map((p) => (
              <tr key={p.id}><td>{dmy(p.pay_date)}</td><td>{receiptNo(p)}</td><td>{p.acc?.name}</td><td>{p.reference}</td><td className="num">{sgd(p.amount)}</td>
                <td className="whitespace-nowrap"><button className="btn-ghost p-1.5" title="Print receipt" onClick={() => run('rcpt', () => printSlReceipt(p, inv, co))}><Printer size={14} /></button>{canDo('delete', 'sg_invoices_delete') && <button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" title="Remove payment" onClick={() => {
                  if (!confirm(`Remove payment of ${sgd(p.amount)} on ${dmy(p.pay_date)}?`)) return;
                  run('delpay', async () => { await rpc('sg_delete_invoice_payment', { p_id: p.id }); refresh(); });
                }}><Trash2 size={14} /></button>}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Payment for ${inv.invoice_no}`} footer={<><button className="btn-secondary" onClick={() => setPay(null)}>Cancel</button><button className="btn-gold" onClick={savePay}>Save payment</button></>}>
        {pay && <div className="grid gap-4 md:grid-cols-2">
          <ErrorBox error={err} />
          <Field label="Date received"><input type="date" className="input" value={pay.pay_date} onChange={(e) => setPay({ ...pay, pay_date: e.target.value })} /></Field>
          <Field label="Amount (SGD)" hint={`Balance ${sgd(bal)}`}><input className="input" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Received in"><select className="input" value={pay.account_id ?? ''} onChange={(e) => setPay({ ...pay, account_id: Number(e.target.value) || null })}>
            <option value="">Choose…</option>{(money.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></Field>
          <Field label="Reference (PayNow / cheque no)"><input className="input" value={pay.reference ?? ''} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------------------------
function CustomerModal({ open, companyId, customer, onClose, onSaved }: { open: boolean; companyId: number | null; customer?: Row | null; onClose: () => void; onSaved: (c: Row) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const customers = useSgCustomers(companyId);
  const sgSettings = useSgSettings(companyId);
  const nextCode = useMemo(() => String(Math.max(0, ...(customers.data ?? []).map((c) => Number(c.code) || 0)) + 1), [customers.data]);
  const [f, setF] = useState<Row>({});
  const [err, setErr] = useState<string | null>(null);
  const [key, setKey] = useState<unknown>(null);
  if (open && key !== (customer ?? 'new')) { setKey(customer ?? 'new'); setErr(null); setF(customer ? { ...customer, terms_days: String(customer.terms_days) } : { code: '', name: '', address: '', phone: '', email: '', terms_days: String(sgSettings.data?.default_terms_days ?? 0), is_active: true }); }
  if (!open && key !== null) setKey(null);
  async function save() {
    setErr(null);
    if (!String(f.name ?? '').trim()) return setErr('Enter the customer name');
    const rec = { company_id: companyId, code: String(f.code ?? '').trim() || nextCode, name: String(f.name).trim(), uen: String(f.uen ?? '').trim().toUpperCase() || null, address: f.address || null, phone: f.phone || null, email: f.email || null, terms_days: Number(f.terms_days) || 0, is_active: f.is_active !== false };
    const { data, error } = customer ? await supabase.from('sg_customers').update(rec).eq('id', customer.id).select().single() : await supabase.from('sg_customers').insert(rec).select().single();
    if (error) return setErr(error.code === '23505' ? `Customer ID ${rec.code} is already used` : errorMessage(error));
    toast('ok', 'Customer saved'); qc.invalidateQueries({ queryKey: ['sl-customers'] }); onSaved(data as Row);
  }
  return (
    <Modal open={open} onClose={onClose} title={customer ? `Edit customer ${customer.name}` : 'New customer'} size="lg" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-gold" onClick={save}>Save</button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <ErrorBox error={err} />
        <Field label="Customer name *" className="md:col-span-2"><input className="input" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="UEN (optional)" className="md:col-span-2"><input className="input" placeholder="e.g. 201912345K" value={f.uen ?? ''} onChange={(e) => setF({ ...f, uen: e.target.value })} /></Field>
        <Field label="Customer ID" hint={customer ? undefined : `Leave empty for ${nextCode}`}><input className="input" placeholder={nextCode} value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Payment terms"><TermsInput value={f.terms_days} onChange={(v) => setF({ ...f, terms_days: v })} /></Field>
        <Field label="Address" className="md:col-span-2"><textarea className="input" rows={3} placeholder={'Block / street, #unit\nSingapore 123456'} value={f.address ?? ''} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={f.phone ?? ''} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Email"><input className="input" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        {customer && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is_active !== false} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active</label>}
      </div>
    </Modal>
  );
}

export function SlCustomers() {
  const { company, companyId } = useActiveCompany();
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const qc = useQueryClient();
  const toast = useToast();
  const customers = useSgCustomers(companyId);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Row | null | undefined>(undefined);
  const owed = useQuery({
    queryKey: ['sl-cust-owed', companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase.from('sg_invoices').select('customer_id, total, paid').eq('company_id', companyId!).eq('status', 'ACTIVE');
      const m = new Map<number, { n: number; bal: number }>();
      for (const r of (data ?? []) as Row[]) { const x = m.get(r.customer_id) ?? { n: 0, bal: 0 }; x.n += 1; x.bal += num(r.total) - num(r.paid); m.set(r.customer_id, x); }
      return m;
    },
  });
  const rows = (customers.data ?? []).filter((c) => !q.trim() || [c.name, c.code, c.uen, c.phone, c.email].some((v) => String(v ?? '').toLowerCase().includes(q.trim().toLowerCase())));
  async function remove(c: Row) {
    if (!confirm(`Delete customer ${c.name}?`)) return;
    const { error } = await supabase.from('sg_customers').delete().eq('id', c.id);
    if (error) return toast('err', error.code === '23503' ? 'This customer has invoices — untick "Active" instead' : errorMessage(error));
    qc.invalidateQueries({ queryKey: ['sl-customers'] });
  }
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Invoice Customers" subtitle={company?.name} back="/sl/invoices"
        actions={<>{canDo('add', 'sg_invoices') && <button className="btn-primary" onClick={() => setEdit(null)}><Plus size={15} /> New customer</button>}</>} />
      <div className="mb-4 max-w-md"><SearchInput value={q} onChange={setQ} placeholder="Search name, ID, phone…" /></div>
      <div className="card overflow-x-auto">
        {customers.isLoading ? <Loading /> : !rows.length ? <Empty>No customers yet.</Empty> : (
          <table className="table">
            <thead><tr><th>ID</th><th>Customer</th><th>UEN</th><th>Address</th><th>Phone</th><th>Terms</th><th className="num">Invoices</th><th className="num">Balance owed</th><th /></tr></thead>
            <tbody>{rows.map((c) => { const o = owed.data?.get(c.id); return (
              <tr key={c.id} className={`${canDo('edit', 'sg_invoices_edit') ? 'cursor-pointer hover:bg-ink-50' : ''} ${c.is_active ? '' : 'text-ink-300'}`} onClick={() => canDo('edit', 'sg_invoices_edit') && setEdit(c)}>
                <td>{c.code}</td><td className="font-medium">{c.name}</td><td>{c.uen}</td><td className="whitespace-pre-line text-xs">{c.address}</td><td>{c.phone}</td><td>{termsText(c.terms_days)}</td>
                <td className="num">{o?.n ?? 0}</td><td className="num">{o && o.bal > 0.004 ? sgd(o.bal) : ''}</td>
                <td>{canDo('delete', 'sg_invoices_delete') && <button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={(e) => { e.stopPropagation(); remove(c); }}><Trash2 size={14} /></button>}</td>
              </tr>); })}</tbody>
          </table>
        )}
      </div>
      <CustomerModal open={edit !== undefined} companyId={companyId} customer={edit} onClose={() => setEdit(undefined)} onSaved={() => setEdit(undefined)} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Internal invoices: containers sold to the group company (Amoka) — made from an approved stock intake
// ---------------------------------------------------------------------------------------------
export function SlInternalInvoices() {
  const { company, companyId } = useActiveCompany();
  const nav = useNavigate();
  const [from, setFrom] = useState(`${sgToday().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(sgToday());
  const { data, isLoading, error } = useQuery({
    queryKey: ['sl-internal', companyId, from, to],
    enabled: !!companyId,
    queryFn: async () => {
      const [docs, ready] = await Promise.all([
        supabase.from('sales_docs').select('id, doc_no, doc_date, total, tax, paid, credited, status, customer:customers(name)')
          .eq('company_id', companyId!).eq('type', 'INVOICE').not('linked_purchase_id', 'is', null)
          .gte('doc_date', `${from}T00:00:00+08:00`).lte('doc_date', `${to}T23:59:59+08:00`).order('doc_date', { ascending: false }),
        supabase.from('stock_intakes').select('id, intake_no, container_no, arrival_date, sold_invoice_id, status').eq('status', 'APPROVED').order('arrival_date', { ascending: false }),
      ]);
      const err = docs.error ?? ready.error;
      if (err) throw err;
      const intakes = (ready.data ?? []) as Row[];
      const byInv = new Map(intakes.filter((i) => i.sold_invoice_id).map((i) => [i.sold_invoice_id, i]));
      const voided = new Set(((docs.data ?? []) as Row[]).filter((d) => d.status === 'VOID').map((d) => d.id));
      return {
        docs: ((docs.data ?? []) as Row[]).map((d): Row => ({ ...d, intake: byInv.get(d.id) })),
        pending: intakes.filter((i) => !i.sold_invoice_id || voided.has(i.sold_invoice_id)),
      };
    },
  });
  const docs = data?.docs ?? [];
  const live = docs.filter((d) => d.status !== 'VOID');
  const sum = (k: string) => live.reduce((s, d) => s + num(d[k]), 0);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Internal Invoices" subtitle={`${company?.name ?? ''} · containers sold to the group company`}
        actions={<ExportButtons title="Internal Invoices" subtitle={`${dmy(from)} – ${dmy(to)}`} landscape />} />
      {company?.is_default && <div className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">Switch the working location (top right) to Star Lucents Pte Ltd to see its internal invoices.</div>}
      <ErrorBox error={error} />
      {!!data?.pending.length && (
        <div className="card mb-4 p-4">
          <div className="mb-2 text-sm font-semibold text-ink-900">Containers received, not invoiced yet</div>
          <div className="flex flex-wrap gap-2">
            {data.pending.map((i) => (
              <Link key={i.id} to={`/intake/${i.id}`} className="btn-secondary">{i.intake_no}{i.container_no ? ` · ${i.container_no}` : ''} → Invoice</Link>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-400">Open the container and click “Invoice container to Amoka”.</p>
        </div>
      )}
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !docs.length ? <Empty>No internal invoices in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Invoice no</th><th>Sold to</th><th>Container</th><th className="num">Before GST</th><th className="num">GST</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {docs.map((d) => { const bal = num(d.total) - num(d.paid) - num(d.credited); return (
                <tr key={d.id} className={`cursor-pointer hover:bg-ink-50 ${d.status === 'VOID' ? 'text-ink-300 line-through' : ''}`} onClick={() => nav(`/sales/INVOICE/${d.id}`)}>
                  <td>{dmy(d.doc_date)}</td><td className="font-medium">{d.doc_no}</td><td>{d.customer?.name}</td>
                  <td>{d.intake ? `${d.intake.intake_no}${d.intake.container_no ? ` · ${d.intake.container_no}` : ''}` : ''}</td>
                  <td className="num">{sgd(num(d.total) - num(d.tax))}</td><td className="num">{sgd(d.tax)}</td><td className="num font-medium">{sgd(d.total)}</td>
                  <td className="num">{sgd(d.paid)}</td><td className="num">{d.status === 'VOID' ? '' : sgd(bal)}</td>
                  <td><Badge color={d.status === 'VOID' ? 'gray' : bal <= 0.004 ? 'green' : 'amber'}>{d.status === 'VOID' ? 'Deleted' : bal <= 0.004 ? 'Paid' : 'Unpaid'}</Badge></td>
                </tr>); })}
              <tr className="font-semibold"><td colSpan={4}>Total ({live.length})</td><td className="num">{sgd(sum('total') - sum('tax'))}</td><td className="num">{sgd(sum('tax'))}</td><td className="num">{sgd(sum('total'))}</td><td className="num">{sgd(sum('paid'))}</td><td className="num">{sgd(sum('total') - sum('paid') - sum('credited'))}</td><td /></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
