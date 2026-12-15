/** Customer Receipts: every payment / advance received on customer invoices (Star Lucents Pte Ltd), with receipt print. */
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { useActiveCompany } from '../../lib/company';
import { Empty, ErrorBox, Field, Loading, PageHeader, SearchInput, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import { num, sgToday, sgd, useSgSettings } from './sgLib';
import { dmy, downloadSlReceipt, printSlReceipt, receiptNo } from './slInvoicePdf';

export function SlReceiptList() {
  const { company, companyId, companies } = useActiveCompany();
  const toast = useToast();
  const [from, setFrom] = useState(`${sgToday().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(sgToday());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const sgSet = useSgSettings(companyId);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['sl-receipts', companyId, from, to],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from('sg_invoice_payments')
        .select('*, acc:sg_accounts(name), inv:sg_invoices!inner(*)')
        .eq('inv.company_id', companyId!).gte('pay_date', from).lte('pay_date', to)
        .order('pay_date', { ascending: false }).order('id', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const rows = data.filter((p) => {
    const s = q.trim().toLowerCase();
    return !s || [receiptNo(p), p.inv?.invoice_no, p.inv?.cust_name, p.reference, p.acc?.name].some((v) => String(v ?? '').toLowerCase().includes(s));
  });
  const live = rows.filter((p) => p.inv?.status !== 'VOID');
  const co = { ...(companies.find((c) => c.id === companyId) ?? {}), inv_footer: sgSet.data?.inv_footer };
  async function run(p: Row, kind: 'print' | 'pdf') {
    setBusy(p.id);
    try { await (kind === 'print' ? printSlReceipt : downloadSlReceipt)(p, p.inv, co); } catch (e) { toast('err', errorMessage(e)); } finally { setBusy(null); }
  }
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Customer Receipts" subtitle={`${company?.name ?? ''} · advances & payments received on customer invoices`}
        actions={<><ExportButtons title="Customer Receipts" subtitle={`${dmy(from)} – ${dmy(to)}`} landscape /><Link to="/sl/invoices" className="btn-secondary">Customer invoices</Link></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="min-w-[220px] flex-1"><SearchInput value={q} onChange={setQ} placeholder="Search receipt no, customer, invoice, reference…" /></div>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !rows.length ? <Empty>No payments received in this period. Payments are added on the invoice (Advance received, or Record payment).</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Receipt no</th><th>Customer</th><th>Invoice</th><th>Received in</th><th>Reference</th><th className="num">Amount</th><th className="no-print" /></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className={p.inv?.status === 'VOID' ? 'text-ink-300 line-through' : ''}>
                  <td>{dmy(p.pay_date)}</td><td className="font-medium">{receiptNo(p)}</td><td>{p.inv?.cust_name}</td>
                  <td><Link className="text-gold-700 hover:underline" to={`/sl/invoices/${p.invoice_id}`}>{p.inv?.invoice_no}</Link></td>
                  <td>{p.acc?.name}</td><td>{p.reference}</td><td className="num font-medium">{sgd(p.amount)}</td>
                  <td className="no-print whitespace-nowrap text-right">
                    <button className="btn-ghost p-1.5" title="Print receipt" disabled={busy === p.id} onClick={() => run(p, 'print')}><Printer size={15} /></button>
                    <button className="btn-ghost p-1.5" title="Download receipt PDF" disabled={busy === p.id} onClick={() => run(p, 'pdf')}><Download size={15} /></button>
                  </td>
                </tr>
              ))}
              <tr className="font-semibold"><td colSpan={6}>Total ({live.length} receipts)</td><td className="num">{sgd(live.reduce((s, p) => s + num(p.amount), 0))}</td><td className="no-print" /></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
