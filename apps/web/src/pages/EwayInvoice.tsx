/**
 * E-way Bill Invoice — its own menu (Stock Update → E-way Bill Invoice).
 * Uses the same export invoice record as the Commercial Invoice & Packing List; here only the
 * domestic movement / e-way bill details are edited, printed, downloaded and generated.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Pencil, Printer, Save } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { dateFmt } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, PageHeader, useToast } from '../components/ui';
import { EwayInvoiceSheet, toLines, type ExLine } from './ExportInvoice';
import { EwbPanel } from './EwayBill';
import { findPincode } from './ewayBillJson';

const useInvoice = (id?: string) => useQuery({
  queryKey: ['export-invoice', id],
  queryFn: async () => {
    const { data, error } = await supabase.from('export_invoices').select('*').eq('id', Number(id)).single();
    if (error) throw new Error(errorMessage(error));
    return data as Row;
  },
});

function EwbStatus({ r }: { r: Row }) {
  if (!r.ewb_no) return <Badge color="gray">Not generated</Badge>;
  if (r.ewb_status === 'CANCELLED') return <Badge color="red">Cancelled</Badge>;
  const expired = r.ewb_valid_upto && r.ewb_valid_upto < new Date().toISOString().slice(0, 10);
  return expired ? <Badge color="gold">Expired</Badge> : <Badge color="green">Active</Badge>;
}

// ---------------------------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------------------------
export function EwayInvoiceList() {
  const nav = useNavigate();
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['export-invoices', 'eway'],
    queryFn: async () => {
      const { data, error } = await supabase.from('export_invoices')
        .select('id, invoice_no, invoice_date, consignee_name, ew_loading, ew_destination, vehicle_no, ewb_no, ewb_date, ewb_valid_upto, ewb_status, total_amount, currency')
        .order('invoice_date', { ascending: false }).order('id', { ascending: false }).limit(500);
      if (error) throw new Error(errorMessage(error));
      return data as Row[];
    },
  });
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="E-way Bill Invoice" subtitle="Movement inside India (dispatch → port) and GST e-way bills for each export invoice" />
      <ErrorBox error={error} />
      <p className="mb-3 text-xs text-ink-400">Every Commercial Invoice appears here automatically. Open one to add the e-way details, print / download the E-way Bill Invoice and generate the e-way bill.</p>
      <div className="card overflow-x-auto">
        {isLoading ? <Loading /> : !data.length ? <Empty>No invoices yet. Create one in “Commercial Invoice & Packing List”.</Empty> : (
          <table className="table">
            <thead><tr><th>Invoice no</th><th>Date</th><th>Consignee</th><th>From → To</th><th>Vehicle</th><th>E-way bill no</th><th>Valid upto</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-ink-50" onClick={() => nav(`/eway-invoices/${r.id}`)}>
                  <td className="font-medium text-ink-900">{r.invoice_no}</td>
                  <td>{dateFmt(r.invoice_date)}</td>
                  <td>{r.consignee_name}</td>
                  <td>{[r.ew_loading, r.ew_destination].filter(Boolean).join(' → ')}</td>
                  <td>{r.vehicle_no}</td>
                  <td className="font-medium">{r.ewb_no}</td>
                  <td>{dateFmt(r.ewb_valid_upto)}</td>
                  <td><EwbStatus r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------------------------
export function EwayInvoiceView() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data: inv, isLoading, error } = useInvoice(id);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  if (isLoading) return <Loading />;
  if (error || !inv) return <ErrorBox error={error ?? 'Not found'} />;

  async function printPdf() {
    setPrinting(true);
    try {
      const { printExportInvoicePdf } = await import('./exportInvoicePdf');
      await printExportInvoicePdf(inv!, 'EWAY');
    } catch (e) {
      toast('err', `Could not print: ${(e as Error).message}`);
    } finally {
      setPrinting(false);
    }
  }
  async function pdf() {
    setBusy(true);
    try {
      const { downloadExportInvoicePdf } = await import('./exportInvoicePdf');
      await downloadExportInvoicePdf(inv!, 'EWAY');
    } catch (e) {
      toast('err', `Could not create the PDF: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/eway-invoices" className="mb-1 inline-flex text-xs font-medium text-ink-400 hover:text-ink-700">← E-way Bill Invoices</Link>
          <h1 className="flex items-center gap-3 text-2xl font-semibold text-ink-900">{inv.invoice_no} <EwbStatus r={inv} /></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => nav(`/eway-invoices/${inv.id}/edit`)}><Pencil size={15} /> Edit e-way details</button>
          <Link className="btn-secondary" to={`/export-invoices/${inv.id}`}><FileText size={15} /> Commercial invoice</Link>
          <button className="btn-secondary" disabled={printing} onClick={printPdf}><Printer size={15} /> {printing ? 'Preparing…' : 'Print'}</button>
          <button className="btn-gold" disabled={busy} onClick={pdf}><Download size={15} /> {busy ? 'Preparing PDF…' : 'Download PDF'}</button>
        </div>
      </div>
      <EwbPanel inv={inv} />
      <div className="card print-area overflow-x-auto bg-white p-4 print:overflow-visible">
        <EwayInvoiceSheet inv={inv} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Edit e-way details (only the e-way columns + HSN per goods line are saved here)
// ---------------------------------------------------------------------------------------------
const EW_KEYS = [
  'dispatch_from', 'deliver_to', 'ew_loading', 'ew_discharge', 'ew_destination', 'freight_term', 'vessel_voyage', 'delivery_note',
  'from_pincode', 'to_pincode', 'trans_distance', 'trans_type', 'trans_mode', 'vehicle_no', 'vehicle_type', 'transporter_name',
  'transporter_id', 'trans_doc_no', 'trans_doc_date', 'ewb_no', 'ewb_date', 'ewb_valid_upto',
] as const;

export function EwayInvoiceEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: inv, isLoading, error } = useInvoice(id);
  const [h, setH] = useState<Row | null>(null);
  const [lines, setLines] = useState<ExLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!inv) return;
    const start: Row = {};
    for (const k of EW_KEYS) start[k] = inv[k] ?? '';
    start.trans_type ||= '1';
    start.trans_mode ||= '1';
    start.vehicle_type ||= 'R';
    start.from_pincode ||= findPincode(inv.dispatch_from);
    start.to_pincode ||= findPincode(inv.deliver_to);
    setH(start);
    setLines(toLines(inv.lines));
  }, [inv]);

  if (isLoading || (!h && !error)) return <Loading />;
  if (error || !inv || !h) return <ErrorBox error={error ?? 'Not found'} />;

  const set = (k: string, v: unknown) => setH((p) => ({ ...p, [k]: v }));
  const text = (k: string, label: string, extra = '', hint?: string) => (
    <Field label={label} className={extra} hint={hint}><input className="input" value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  const area = (k: string, label: string, extra = '') => (
    <Field label={label} className={extra}><textarea className="input" rows={3} value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  const date = (k: string, label: string) => (
    <Field label={label}><input type="date" className="input" value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );

  async function save() {
    setErr(null);
    setSaving(true);
    const rec: Row = {};
    for (const k of EW_KEYS) {
      const v = h![k];
      rec[k] = typeof v === 'string' ? v.trim() || null : v ?? null;
    }
    rec.trans_distance = Number(String(h!.trans_distance ?? '').replace(/\D/g, '')) || null;
    rec.vehicle_no = String(h!.vehicle_no ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null;
    // HSN per goods line (everything else on the lines stays as it is)
    const stored = Array.isArray(inv!.lines) ? (inv!.lines as Row[]) : [];
    rec.lines = stored.map((l, i) => ({ ...l, hsn: String(lines[i]?.hsn ?? '').replace(/\D/g, '') }));
    rec.updated_at = new Date().toISOString();
    const { error: e } = await supabase.from('export_invoices').update(rec).eq('id', inv!.id);
    setSaving(false);
    if (e) return setErr(errorMessage(e));
    qc.invalidateQueries({ queryKey: ['export-invoice'] });
    qc.invalidateQueries({ queryKey: ['export-invoices'] });
    toast('ok', 'E-way details saved');
    nav(`/eway-invoices/${inv!.id}`);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`E-way details · ${inv.invoice_no}`} subtitle={inv.consignee_name} back={`/eway-invoices/${inv.id}`}
        actions={<button className="btn-gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : 'Save'}</button>} />
      <div className="space-y-4">
        <ErrorBox error={err} />

        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <div className="text-sm font-semibold text-ink-900 md:col-span-4">Movement inside India</div>
          {area('dispatch_from', 'Place of dispatch (address)', 'md:col-span-2')}
          {area('deliver_to', 'Place of delivery (address)', 'md:col-span-2')}
          {text('ew_loading', 'Place of loading', '', 'Also printed as the signing PLACE')}
          {text('ew_discharge', 'Place of discharge')}
          {text('ew_destination', 'Final destination')}
          {text('freight_term', 'Freight term')}
          {text('vessel_voyage', 'Vessel / Voyage no')}
          <Field label="Delivery note" hint="Empty = same as invoice no">
            <input className="input" value={(h.delivery_note as string) ?? ''} placeholder={String(inv.invoice_no ?? '')} onChange={(e) => set('delivery_note', e.target.value)} />
          </Field>
        </div>

        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <div className="md:col-span-4">
            <div className="text-sm font-semibold text-ink-900">GST e-way bill — transport</div>
            <div className="text-xs text-ink-400">Used when generating the e-way bill (and for the JSON upload file).</div>
          </div>
          {text('from_pincode', 'Dispatch pincode')}
          {text('to_pincode', 'Delivery pincode')}
          {text('trans_distance', 'Distance (km)')}
          <Field label="Transaction type">
            <select className="input" value={String(h.trans_type)} onChange={(e) => set('trans_type', e.target.value)}>
              <option value="1">1 · Regular</option><option value="2">2 · Bill to – Ship to</option>
              <option value="3">3 · Bill from – Dispatch from</option><option value="4">4 · Combination of 2 and 3</option>
            </select>
          </Field>
          <Field label="Transport mode">
            <select className="input" value={String(h.trans_mode)} onChange={(e) => set('trans_mode', e.target.value)}>
              <option value="1">Road</option><option value="2">Rail</option><option value="3">Air</option><option value="4">Ship</option>
            </select>
          </Field>
          <Field label="Vehicle no">
            <input className="input uppercase" value={(h.vehicle_no as string) ?? ''} placeholder="TN59AB1234" onChange={(e) => set('vehicle_no', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          </Field>
          <Field label="Vehicle type">
            <select className="input" value={String(h.vehicle_type)} onChange={(e) => set('vehicle_type', e.target.value)}>
              <option value="R">Regular</option><option value="O">Over dimensional cargo</option>
            </select>
          </Field>
          {text('transporter_name', 'Transporter name')}
          {text('transporter_id', 'Transporter ID / GSTIN')}
          {text('trans_doc_no', 'Transport doc no (LR / RR / AWB / BL)')}
          {date('trans_doc_date', 'Transport doc date')}
        </div>

        <div className="card overflow-hidden">
          <div className="border-b border-ink-100 px-5 py-3">
            <div className="text-sm font-semibold text-ink-900">HSN code for each item</div>
            <div className="text-xs text-ink-400">4, 6 or 8 digits. Goods, quantities and prices are changed in the Commercial Invoice.</div>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th className="w-10">#</th><th>Description</th><th>Brand</th><th className="num">Boxes</th><th className="num">Net kg</th><th className="w-40">HSN code</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="text-ink-400">{i + 1}</td>
                    <td>{l.description}</td>
                    <td>{l.brand}</td>
                    <td className="num">{l.boxes}</td>
                    <td className="num">{l.net_kg}</td>
                    <td className="px-1 py-1">
                      <input className={`input py-1.5 ${l.hsn && !/^(\d{4}|\d{6}|\d{8})$/.test(l.hsn) ? 'border-rose-400' : ''}`} inputMode="numeric" value={l.hsn}
                        onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, hsn: e.target.value.replace(/\D/g, '').slice(0, 8) } : x)))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <div className="md:col-span-4">
            <div className="text-sm font-semibold text-ink-900">E-way bill number</div>
            <div className="text-xs text-ink-400">Filled automatically when you use “Generate e-way bill”. Type it here only if the e-way bill was made on the government portal.</div>
          </div>
          <Field label="E-way bill no"><input className="input" inputMode="numeric" value={(h.ewb_no as string) ?? ''} placeholder="12 digits" onChange={(e) => set('ewb_no', e.target.value.replace(/\D/g, '').slice(0, 12))} /></Field>
          {date('ewb_date', 'E-way bill date')}
          {date('ewb_valid_upto', 'Valid upto')}
        </div>
      </div>
    </div>
  );
}
