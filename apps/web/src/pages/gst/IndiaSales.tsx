/**
 * Domestic GST tax invoices (India). Intra-state (Tamil Nadu) = CGST + SGST, other state = IGST.
 * Saving releases the stock (FIFO) and updates the product selling price. A4 tax invoice PDF.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Download, Plus, Save, Trash2 } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { dateFmt, isoDate, round2 } from '../../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import { amountInWords } from '../ExportInvoice';
import { HOME_STATE, STATES, inr, num, stateCode, stateOfGstin, validGstin } from './gstLib';

const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;

export function IndiaSalesList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - 60 * 86400_000)));
  const [to, setTo] = useState(isoDate());
  const [open, setOpen] = useState<Row | null>(null);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['india-sales', from, to],
    queryFn: async () => {
      const { data, error } = await supabase.from('india_sales').select('*, lines:india_sale_lines(*)').gte('invoice_date', from).lte('invoice_date', to).order('invoice_date', { ascending: false }).order('id', { ascending: false });
      if (error) throw new Error(errorMessage(error));
      return data as Row[];
    },
  });
  async function cancel(r: Row) {
    if (!confirm(`Cancel invoice ${r.doc_no}? The stock goes back to the warehouse.`)) return;
    try { await rpc('india_cancel_sale', { p_id: r.id }); toast('ok', 'Invoice cancelled'); setOpen(null); qc.invalidateQueries(); }
    catch (e) { toast('err', (e as Error).message); }
  }
  const live = data.filter((r) => r.status !== 'CANCELLED');
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Sales Invoices (India)" subtitle="GST tax invoices for customers in India"
        actions={<><ExportButtons title="Sales Invoices (India)" subtitle={`${dateFmt(from)} – ${dateFmt(to)}`} landscape /><button className="btn-primary" onClick={() => nav('/gst/sales/new')}><Plus size={16} /> New tax invoice</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No invoices in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>GSTIN</th><th>Place of supply</th><th className="num">Taxable</th><th className="num">GST</th><th className="num">Total</th><th>Status</th></tr></thead>
            <tbody>{data.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setOpen(r)}>
                <td className="font-medium text-ink-900">{r.doc_no}</td><td>{dateFmt(r.invoice_date)}</td><td>{r.customer_name}</td><td>{r.gstin || <span className="text-ink-400">Unregistered</span>}</td>
                <td>{r.place_of_supply}</td><td className="num">{inr(r.taxable)}</td><td className="num">{inr(num(r.cgst) + num(r.sgst) + num(r.igst))}</td><td className="num font-medium">{inr(r.total)}</td>
                <td>{r.status === 'CANCELLED' ? <Badge color="red">Cancelled</Badge> : <Badge color="green">Active</Badge>}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={5} className="text-right">Total (active)</td><td className="num">{inr(live.reduce((s, r) => s + num(r.taxable), 0))}</td><td className="num">{inr(live.reduce((s, r) => s + num(r.cgst) + num(r.sgst) + num(r.igst), 0))}</td><td className="num">{inr(live.reduce((s, r) => s + num(r.total), 0))}</td><td /></tr></tfoot>
          </table>
        )}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title={`Tax invoice ${open?.doc_no ?? ''}`} size="lg"
        footer={<>{open?.status !== 'CANCELLED' && <button className="btn-ghost mr-auto text-rose-600" onClick={() => open && cancel(open)}><Ban size={15} /> Cancel invoice</button>}
          <button className="btn-secondary" onClick={() => setOpen(null)}>Close</button><button className="btn-gold" onClick={() => open && downloadTaxInvoice(open).catch((e) => toast('err', (e as Error).message))}><Download size={15} /> Download PDF</button></>}>
        {open && (
          <div className="space-y-3 text-sm">
            <div className="text-ink-600">{dateFmt(open.invoice_date)} · {open.customer_name} {open.gstin && `· ${open.gstin}`} · {open.place_of_supply}</div>
            <table className="table">
              <thead><tr><th>Item</th><th>HSN</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Taxable</th><th className="num">GST</th><th className="num">Total</th></tr></thead>
              <tbody>{((open.lines ?? []) as Row[]).sort((a, b) => a.line_no - b.line_no).map((l) => (
                <tr key={l.id}><td>{l.description}</td><td>{l.hsn}</td><td className="num">{num(l.qty)} {l.unit}</td><td className="num">{inr(l.rate)}</td><td className="num">{inr(l.taxable)}</td>
                  <td className="num">{inr(num(l.cgst) + num(l.sgst) + num(l.igst))} <span className="text-xs text-ink-400">({num(l.cgst_rate) ? `C ${num(l.cgst_rate)}% + S ${num(l.sgst_rate)}%` : `I ${num(l.igst_rate)}%`})</span></td><td className="num">{inr(l.total)}</td></tr>
              ))}</tbody>
            </table>
            <div className="text-right font-semibold">Total {inr(open.total)}</div>
          </div>
        )}
      </Modal>
    </div>
  );
}

interface SLine { item_id: number | ''; description: string; hsn: string; unit: string; qty: string; rate: string; gst: string }
const blank = (): SLine => ({ item_id: '', description: '', hsn: '', unit: 'KG', qty: '', rate: '', gst: '' });

export function IndiaSaleNew() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const customers = useQuery({ queryKey: ['india-customers'], queryFn: async () => ((await supabase.from('india_customers').select('*').eq('is_active', true).order('name')).data ?? []) as Row[] });
  const products = useQuery({ queryKey: ['india-products-all'], queryFn: async () => ((await supabase.from('india_items').select('*').eq('category', 'GOODS').eq('is_active', true).order('name')).data ?? []) as Row[] });
  const stock = useQuery({ queryKey: ['india-balance', isoDate()], queryFn: () => rpc<Row[]>('india_stock_balance', { p_as_of: isoDate() }) });
  const avail = useMemo(() => new Map((stock.data ?? []).map((b) => [Number(b.item_id), Number(b.available)])), [stock.data]);
  const [h, setH] = useState({ invoice_date: isoDate(), customer_id: '' as number | '', customer_name: '', gstin: '', place_of_supply: HOME_STATE, notes: '', release_stock: true });
  const [lines, setLines] = useState<SLine[]>(() => Array.from({ length: 4 }, blank));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const intra = stateCode(h.place_of_supply) === stateCode(HOME_STATE);
  const setLine = (i: number, p: Partial<SLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const gstOf = (p: Row) => String(intra ? num(p.sell_cgst) + num(p.sell_sgst) || num(p.sell_igst) : num(p.sell_igst) || num(p.sell_cgst) + num(p.sell_sgst));
  const pickProduct = (i: number, id: number | '') => {
    const p = (products.data ?? []).find((x) => x.id === id);
    setLine(i, p ? { item_id: id, description: p.name, hsn: p.hsn ?? '', unit: p.unit, rate: num(p.sell_price) ? String(num(p.sell_price)) : '', gst: gstOf(p) } : { item_id: '' });
  };
  const pickCustomer = (id: number | '') => {
    const c = (customers.data ?? []).find((x) => x.id === id);
    setH({ ...h, customer_id: id, customer_name: c?.name ?? h.customer_name, gstin: c?.gstin ?? '', place_of_supply: c?.state ?? h.place_of_supply });
  };
  const filled = lines.filter((l) => (l.item_id || l.description.trim()) && n(l.qty) > 0);
  const calc = (l: SLine) => {
    const tx = round2(n(l.qty) * n(l.rate));
    const tax = intra ? round2((tx * n(l.gst)) / 200) * 2 : round2((tx * n(l.gst)) / 100);
    return { tx, tax, total: round2(tx + tax) };
  };
  const tot = filled.reduce((a, l) => { const c = calc(l); return { tx: a.tx + c.tx, tax: a.tax + c.tax }; }, { tx: 0, tax: 0 });

  async function save() {
    setError(null);
    if (!h.customer_id && !h.customer_name.trim()) return setError('Select a customer or type the customer name');
    if (h.gstin && !validGstin(h.gstin)) return setError('The customer GSTIN is not valid (15 characters)');
    if (!filled.length) return setError('Enter at least one item with quantity');
    if (h.release_stock) for (const l of filled) if (l.item_id && n(l.qty) > (avail.get(Number(l.item_id)) ?? 0) + 0.0005) return setError(`${l.description}: only ${avail.get(Number(l.item_id)) ?? 0} ${l.unit} in stock`);
    setSaving(true);
    try {
      const r = await rpc<Row>('india_save_sale', { p: { ...h, customer_id: h.customer_id || null, gstin: h.gstin.toUpperCase(),
        lines: filled.map((l) => ({ item_id: l.item_id || null, description: l.description, hsn: l.hsn, unit: l.unit, qty: n(l.qty), rate: n(l.rate), gst_rate: n(l.gst) })) } });
      qc.invalidateQueries();
      toast('ok', `Tax invoice ${r.doc_no} saved`);
      nav('/gst/sales');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="New Tax Invoice (India)" back="/gst/sales" actions={<button className="btn-gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : 'Save invoice'}</button>} />
      <div className="space-y-4">
        <ErrorBox error={error} />
        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <Field label="Invoice date *"><input type="date" className="input" value={h.invoice_date} onChange={(e) => setH({ ...h, invoice_date: e.target.value })} /></Field>
          <Field label="Customer">
            <select className="input" value={h.customer_id} onChange={(e) => pickCustomer(e.target.value ? Number(e.target.value) : '')}>
              <option value="">— walk-in / type below —</option>
              {(customers.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.gstin ? ` · ${c.gstin}` : ''}</option>)}
            </select>
          </Field>
          {!h.customer_id && <Field label="Customer name *"><input className="input" value={h.customer_name} onChange={(e) => setH({ ...h, customer_name: e.target.value })} /></Field>}
          <Field label="Customer GSTIN" hint="Empty = unregistered (B2C)">
            <input className="input uppercase" value={h.gstin} disabled={!!h.customer_id} onChange={(e) => { const g = e.target.value.toUpperCase(); setH({ ...h, gstin: g, place_of_supply: stateOfGstin(g) || h.place_of_supply }); }} />
          </Field>
          <Field label="Place of supply" hint={intra ? 'Tamil Nadu → CGST + SGST' : 'Other state → IGST'}>
            <select className="input" value={h.place_of_supply} onChange={(e) => setH({ ...h, place_of_supply: e.target.value })}>{STATES.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
          <Field label="Notes" className="md:col-span-2"><input className="input" value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} /></Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm"><input type="checkbox" checked={h.release_stock} onChange={(e) => setH({ ...h, release_stock: e.target.checked })} /> Take the goods out of stock</label>
        </div>
        <div className="card overflow-x-auto">
          <table className="table min-w-[1050px] table-fixed">
            <colgroup><col style={{ width: 36 }} /><col style={{ width: 220 }} /><col /><col style={{ width: 100 }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} /><col style={{ width: 80 }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} /><col style={{ width: 40 }} /></colgroup>
            <thead><tr><th>#</th><th>Product</th><th>Description</th><th>HSN</th><th className="num">Qty</th><th className="num">Rate ₹</th><th className="num">GST %</th><th className="num">{intra ? 'CGST+SGST' : 'IGST'}</th><th className="num">Total ₹</th><th /></tr></thead>
            <tbody>{lines.map((l, i) => {
              const c = calc(l);
              const a = l.item_id ? avail.get(Number(l.item_id)) ?? 0 : null;
              return (
                <tr key={i}>
                  <td className="text-ink-400">{i + 1}</td>
                  <td className="px-1 py-1"><select className="input w-full py-1.5" value={l.item_id} onChange={(e) => pickProduct(i, e.target.value ? Number(e.target.value) : '')}><option value="">— other —</option>{(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                    {a !== null && <div className={`px-1 text-[11px] ${a < n(l.qty) ? 'text-rose-600' : 'text-ink-400'}`}>In stock {a} {l.unit}</div>}</td>
                  <td className="px-1 py-1"><input className="input w-full py-1.5" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></td>
                  <td className="px-1 py-1"><input className="input w-full py-1.5" value={l.hsn} onChange={(e) => setLine(i, { hsn: e.target.value.replace(/\D/g, '') })} /></td>
                  <td className="px-1 py-1"><div className="flex items-center gap-1"><input className="input num w-full py-1.5" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /><span className="w-7 shrink-0 text-xs text-ink-400">{l.unit}</span></div></td>
                  <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></td>
                  <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="decimal" value={l.gst} onChange={(e) => setLine(i, { gst: e.target.value })} /></td>
                  <td className="num">{c.tax ? inr(c.tax) : ''}</td>
                  <td className="num font-medium">{c.total ? inr(c.total) : ''}</td>
                  <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]))}><Trash2 size={15} /></button></td>
                </tr>
              );
            })}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={7} className="text-right">Taxable {inr(tot.tx)} · {intra ? 'CGST + SGST' : 'IGST'}</td><td className="num">{inr(tot.tax)}</td><td className="num">{inr(Math.round(tot.tx + tot.tax))}</td><td /></tr></tfoot>
          </table>
          <div className="border-t border-ink-100 px-4 py-3"><button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blank()])}><Plus size={14} /> Row</button></div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// A4 tax invoice PDF
// ---------------------------------------------------------------------------------------------
export async function downloadTaxInvoice(inv: Row) {
  const [{ jsPDF }, { default: autoTable }, { loadNotoFont }] = await Promise.all([import('jspdf'), import('jspdf-autotable'), import('../exportInvoicePdf')]);
  const s = ((await supabase.from('gst_settings').select('*').eq('id', 1).maybeSingle()).data ?? {}) as Row;
  const cust = inv.customer_id ? ((await supabase.from('india_customers').select('*').eq('id', inv.customer_id).maybeSingle()).data ?? {}) as Row : {};
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const noto = await loadNotoFont(pdf);
  const font = noto ? 'Noto' : 'helvetica';
  const rs = (v: unknown) => `${noto ? '₹' : 'Rs.'} ${num(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const M = 12, W = 186;
  const t = (txt: string, x: number, y: number, size = 9, bold = false, align: 'left' | 'right' | 'center' = 'left') => {
    pdf.setFont(font, bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.text(txt, x, y, { align, baseline: 'top' });
  };
  pdf.setDrawColor(0); pdf.setLineWidth(0.25);
  pdf.setFillColor(240, 240, 240); pdf.rect(M, M, W, 9, 'FD');
  t('TAX INVOICE', M + W / 2, M + 2, 13, true, 'center');
  let y = M + 9;
  const boxH = 34;
  pdf.rect(M, y, W / 2, boxH); pdf.rect(M + W / 2, y, W / 2, boxH);
  t(String(s.legal_name ?? ''), M + 2, y + 2, 10, true);
  pdf.setFont(font, 'normal'); pdf.setFontSize(8.5);
  pdf.text(pdf.splitTextToSize(String(s.address ?? ''), W / 2 - 4), M + 2, y + 7, { baseline: 'top' });
  t(`GSTIN: ${s.gstin ?? ''}`, M + 2, y + 22, 8.5, true);
  t(`State: ${s.state ?? ''}`, M + 2, y + 26.5, 8.5);
  const rx = M + W / 2 + 2;
  t(`Invoice No: ${inv.doc_no}`, rx, y + 2, 9.5, true);
  t(`Invoice Date: ${String(inv.invoice_date).split('-').reverse().join('/')}`, rx, y + 7, 9);
  t(`Place of Supply: ${inv.place_of_supply}`, rx, y + 12, 9);
  t(`Reverse Charge: ${inv.reverse_charge ? 'Yes' : 'No'}`, rx, y + 17, 9);
  if (inv.status === 'CANCELLED') t('CANCELLED', rx, y + 23, 12, true);
  y += boxH;
  pdf.rect(M, y, W, 22);
  t('Bill to', M + 2, y + 2, 7.5, true);
  t(String(inv.customer_name), M + 2, y + 6, 10, true);
  pdf.setFont(font, 'normal'); pdf.setFontSize(8.5);
  pdf.text(pdf.splitTextToSize(String(cust.address ?? ''), W - 70), M + 2, y + 11, { baseline: 'top' });
  t(inv.gstin ? `GSTIN: ${inv.gstin}` : 'Unregistered', M + W - 2, y + 6, 9, true, 'right');
  y += 22;
  const lines = ((inv.lines ?? []) as Row[]).sort((a, b) => a.line_no - b.line_no);
  const intra = num(inv.cgst) > 0 || lines.some((l) => num(l.cgst_rate) > 0);
  autoTable(pdf, {
    startY: y, margin: { left: M, right: M }, theme: 'grid',
    styles: { font, fontSize: 8, textColor: 0, lineColor: 0, lineWidth: 0.25, cellPadding: 1.4 },
    headStyles: { font, fontStyle: 'bold', fillColor: 240, textColor: 0, halign: 'center' },
    head: [['#', 'Description', 'HSN', 'Qty', 'Rate', 'Taxable', ...(intra ? ['CGST', 'SGST'] : ['IGST']), 'Total']],
    body: lines.map((l, i) => [String(i + 1), l.description, l.hsn ?? '', `${num(l.qty)} ${l.unit ?? ''}`, rs(l.rate), rs(l.taxable),
      ...(intra ? [`${rs(l.cgst)}\n@${num(l.cgst_rate)}%`, `${rs(l.sgst)}\n@${num(l.sgst_rate)}%`] : [`${rs(l.igst)}\n@${num(l.igst_rate)}%`]), rs(l.total)]),
    columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' } },
  });
  y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const tot: [string, string][] = [['Taxable value', rs(inv.taxable)], ...(intra ? [['CGST', rs(inv.cgst)], ['SGST', rs(inv.sgst)]] as [string, string][] : [['IGST', rs(inv.igst)]] as [string, string][]), ['Round off', rs(inv.round_off)], ['Invoice total', rs(inv.total)]];
  const th = 5.5 * tot.length + 4;
  if (y + th + 40 > 285) { pdf.addPage(); y = M; }
  pdf.rect(M, y, W - 70, th); pdf.rect(M + W - 70, y, 70, th);
  t('Amount in words', M + 2, y + 2, 7.5, true);
  pdf.setFont(font, 'bold'); pdf.setFontSize(9);
  pdf.text(pdf.splitTextToSize(amountInWords(num(inv.total), 'INR'), W - 76), M + 2, y + 6.5, { baseline: 'top' });
  tot.forEach(([k, v], i) => { t(k, M + W - 68, y + 2 + i * 5.5, 9, i === tot.length - 1); t(v, M + W - 2, y + 2 + i * 5.5, 9, i === tot.length - 1, 'right'); });
  y += th;
  pdf.rect(M, y, W - 70, 26); pdf.rect(M + W - 70, y, 70, 26);
  t('Bank details', M + 2, y + 2, 7.5, true);
  t(`${s.bank_name ?? ''}  A/C ${s.bank_account ?? ''}  IFSC ${s.bank_ifsc ?? ''}`, M + 2, y + 6.5, 8.5);
  t('Declaration: We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.', M + 2, y + 13, 7);
  t(`For ${s.legal_name ?? ''}`, M + W - 2, y + 2, 9, true, 'right');
  t('Authorised Signatory', M + W - 2, y + 20, 8.5, false, 'right');
  pdf.save(`${String(inv.doc_no).replace(/[^\w-]+/g, '_')}_TaxInvoice.pdf`);
}
