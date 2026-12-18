/**
 * Shipping Instruction (draft bill) — after the export vessel sails from India.
 * Pick the export invoice: shipper, consignee, ports, invoice / SB no, HS code and weights fill in;
 * type the vessel & voyage, container no, customs seal no, net and gross weight.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, FileSpreadsheet, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { dateFmt, isoDate } from '../lib/format';
import { Empty, ErrorBox, Field, Loading, PageHeader, SearchInput, useToast } from '../components/ui';
import { containerCount, defaultMarks, siTotals, type SiContainer } from './shippingInstructionPdf';

const blankC = (): SiContainer => ({ container_no: '', size: "20'", seal_no: '', packages: '', gross_kg: '', net_kg: '' });
const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
const kg = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 3 });
const dmy = (d: unknown) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const SIZES = ["20'", "40'", "40'HC", "45'"];

const TEXT_KEYS = ['si_date', 'export_invoice_id', 'invoice_no', 'shipper', 'consignee', 'notify_party', 'bl_no', 'place_of_receipt', 'place_of_delivery',
  'vessel_voyage', 'port_of_loading', 'port_of_discharge', 'final_destination', 'marks', 'description', 'measurement', 'movement', 'freight', 'package_kind', 'notes', 'shipping_bill_no', 'shipping_bill_date'] as const;

/** Description of goods with the shipping bill lines placed right under "INV.NO:" (old SB lines replaced). */
export function withSbLines(descr: string, sbNo: string, sbDate: string) {
  const ls = String(descr ?? '').split('\n').filter((l) => !/^\s*SB\s*(NO|DATE)\s*[:.]/i.test(l));
  const sb = [sbNo.trim() && `SB NO: ${sbNo.trim().toUpperCase()}`, sbDate && `SB DATE: ${dmy(sbDate)}`].filter(Boolean) as string[];
  const at = ls.findIndex((l) => /^\s*INV\.?\s*NO/i.test(l));
  if (at >= 0) ls.splice(at + 1, 0, ...sb);
  else {
    while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
    ls.push(...sb);
  }
  return ls.join('\n');
}

// ---------------------------------------------------------------- list
export function ShippingInstructionList() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['shipping-instructions'],
    queryFn: async () => {
      const { data, error } = await supabase.from('shipping_instructions')
        .select('id, doc_no, si_date, invoice_no, vessel_voyage, port_of_discharge, containers, bl_no').order('si_date', { ascending: false }).order('id', { ascending: false }).limit(500);
      if (error) throw new Error(errorMessage(error));
      return data as Row[];
    },
  });
  const rows = data.filter((r) => !q || JSON.stringify([r.doc_no, r.invoice_no, r.vessel_voyage, r.bl_no, r.containers]).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Shipping Instruction" subtitle="Draft bill for the shipping line, after the vessel sails from India"
        actions={<button className="btn-primary" onClick={() => nav('/shipping-instructions/new')}><Plus size={16} /> New Shipping Instruction</button>} />
      <div className="card mb-4 p-4"><div className="max-w-sm"><SearchInput value={q} onChange={setQ} placeholder="Invoice, vessel, container, BL no…" /></div></div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? <Loading /> : !rows.length ? <Empty>No shipping instructions yet.</Empty> : (
          <table className="table">
            <thead><tr><th>No</th><th>Date</th><th>Invoice No</th><th>Vessel / Voyage</th><th>Containers</th><th>Port of discharge</th><th>BL No</th><th className="num">Gross wt (kg)</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const cs = (r.containers as SiContainer[]) ?? [];
                return (
                  <tr key={r.id} className="cursor-pointer" onClick={() => nav(`/shipping-instructions/${r.id}`)}>
                    <td className="font-medium text-ink-900">{r.doc_no}</td>
                    <td>{dateFmt(r.si_date)}</td>
                    <td>{r.invoice_no}</td>
                    <td>{r.vessel_voyage}</td>
                    <td>{cs.map((c) => c.container_no).filter(Boolean).join(', ')}</td>
                    <td>{r.port_of_discharge}</td>
                    <td>{r.bl_no}</td>
                    <td className="num">{kg(siTotals(cs).gross)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- add / edit
function fromInvoice(inv: Row): Row {
  const lines = (inv.lines as Row[]) ?? [];
  const hs = [...new Set(lines.map((l) => String(l.hsn ?? '').trim()).filter(Boolean))].join(', ');
  const shipper = [inv.exporter_name, inv.exporter_address, inv.exporter_phone && `Phone: ${inv.exporter_phone}`, inv.exporter_email && `E-mail ID: ${inv.exporter_email}`].filter(Boolean).join('\n');
  const consignee = [inv.consignee_name, inv.consignee_address, inv.consignee_reg_no && `Co.Regn.no: ${inv.consignee_reg_no}`, inv.consignee_phone && `HP: ${inv.consignee_phone}`].filter(Boolean).join('\n');
  const descr = [
    String(inv.freight_term || 'FREIGHT PREPAID').toUpperCase(),
    "(1X20')",
    'FOOD ITEMS',
    hs && `HS CODE - ${hs}`,
    `INV.NO: ${inv.invoice_no}`,
    inv.shipping_bill_no && `SB NO: ${inv.shipping_bill_no}`,
    inv.shipping_bill_date && `SB DATE: ${dmy(inv.shipping_bill_date)}`,
  ].filter(Boolean).join('\n');
  return {
    shipping_bill_no: inv.shipping_bill_no || '', shipping_bill_date: inv.shipping_bill_date || '',
    export_invoice_id: inv.id, invoice_no: inv.invoice_no, shipper, consignee, notify_party: consignee,
    place_of_receipt: inv.place_of_receipt || inv.port_of_loading || '', place_of_delivery: inv.final_destination || inv.port_of_discharge || '',
    vessel_voyage: inv.vessel_voyage || '', port_of_loading: inv.port_of_loading || '', port_of_discharge: inv.port_of_discharge || '',
    final_destination: inv.final_destination || '', description: descr, freight: String(inv.freight_term || 'FREIGHT PREPAID').toUpperCase(),
    containers: [{ ...blankC(), packages: String(n(inv.total_boxes) || ''), gross_kg: String(n(inv.gross_weight) || ''), net_kg: String(n(inv.net_weight) || '') }],
  };
}

export function ShippingInstructionEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [h, setH] = useState<Row>({ si_date: isoDate(), measurement: 'CBM', movement: 'FCL / FCL', freight: 'FREIGHT PREPAID', package_kind: 'BOX', notify_party: '' });
  const [cs, setCs] = useState<SiContainer[]>([blankC()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: string, v: unknown) => setH((x) => ({ ...x, [k]: v }));
  const setC = (i: number, patch: Partial<SiContainer>) => setCs((l) => l.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const invoices = useQuery({
    queryKey: ['si-invoices'],
    queryFn: async () => ((await supabase.from('export_invoices').select('id, invoice_no, invoice_date, consignee_name').order('invoice_date', { ascending: false }).limit(300)).data ?? []) as Row[],
  });
  const existing = useQuery({
    queryKey: ['shipping-instruction-edit', id],
    enabled: !!id, gcTime: 0, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('shipping_instructions').select('*').eq('id', Number(id)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  useEffect(() => {
    if (!existing.data) return;
    setH(existing.data);
    const c = (existing.data.containers as SiContainer[]) ?? [];
    setCs(c.length ? c : [blankC()]);
  }, [existing.data]);

  async function pickInvoice(invId: number) {
    if (!invId) return set('export_invoice_id', null);
    const { data, error } = await supabase.from('export_invoices').select('*').eq('id', invId).single();
    if (error) return toast('err', errorMessage(error));
    const f = fromInvoice(data as Row);
    setH((x) => {
      const sbNo = String(f.shipping_bill_no || x.shipping_bill_no || ''), sbDate = String(f.shipping_bill_date || x.shipping_bill_date || '');
      return { ...x, ...f, containers: undefined, shipping_bill_no: sbNo, shipping_bill_date: sbDate, description: withSbLines(String(f.description ?? ''), sbNo, sbDate) };
    });
    setCs(f.containers as SiContainer[]);
  }

  async function save() {
    setError(null);
    if (!String(h.shipping_bill_no ?? '').trim()) return setError('Enter the shipping bill number');
    if (!h.shipping_bill_date) return setError('Enter the shipping bill date');
    if (!String(h.vessel_voyage ?? '').trim()) return setError('Enter the vessel name and voyage number');
    const list = cs.filter((c) => c.container_no || c.seal_no || c.packages || c.gross_kg || c.net_kg);
    if (!list.length || list.some((c) => !c.container_no.trim())) return setError('Enter the container number');
    if (list.some((c) => !c.seal_no.trim())) return setError('Enter the customs seal number for every container');
    if (list.some((c) => n(c.net_kg) > n(c.gross_kg))) return setError('Net weight cannot be more than the gross weight');
    setSaving(true);
    try {
      const rec: Row = { containers: list.map((c) => ({ ...c, container_no: c.container_no.trim().toUpperCase(), seal_no: c.seal_no.trim().toUpperCase() })) };
      for (const k of TEXT_KEYS) rec[k] = typeof h[k] === 'string' ? (h[k] as string).trim() || null : h[k] ?? null;
      rec.si_date = h.si_date || isoDate();
      const q = id ? supabase.from('shipping_instructions').update(rec).eq('id', Number(id)).select('id').single()
        : supabase.from('shipping_instructions').insert(rec).select('id').single();
      const { data, error } = await q;
      if (error) throw new Error(errorMessage(error));
      qc.invalidateQueries({ queryKey: ['shipping-instructions'] });
      qc.invalidateQueries({ queryKey: ['shipping-instruction', String(data.id)] });
      toast('ok', 'Shipping instruction saved');
      nav(`/shipping-instructions/${data.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (id && existing.isLoading) return <Loading />;
  const t = siTotals(cs);
  const ta = (k: string, rows = 5, ph?: string) => <textarea className="input font-mono text-[13px]" rows={rows} placeholder={ph} value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} />;
  const inp = (k: string, ph?: string) => <input className="input" placeholder={ph} value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} />;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={id ? `Edit Shipping Instruction ${h.doc_no ?? ''}` : 'New Shipping Instruction'} back={id ? `/shipping-instructions/${id}` : '/shipping-instructions'}
        actions={<><button className="btn-secondary" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></>} />
      <div className="space-y-5">
        <ErrorBox error={error} />
        <div className="card grid gap-4 p-5 md:grid-cols-3">
          <Field label="Export invoice (fills the details)">
            <select className="input" value={(h.export_invoice_id as number) ?? ''} onChange={(e) => pickInvoice(Number(e.target.value))}>
              <option value="">Select invoice…</option>
              {invoices.data?.map((i) => <option key={i.id} value={i.id}>{i.invoice_no} · {dmy(i.invoice_date)} · {i.consignee_name}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" className="input" value={(h.si_date as string) ?? ''} onChange={(e) => set('si_date', e.target.value)} /></Field>
          <Field label="BL No (if known)">{inp('bl_no')}</Field>
          <Field label="Shipping bill no *">
            <input className="input" value={(h.shipping_bill_no as string) ?? ''} placeholder="e.g. 1234567"
              onChange={(e) => { const v = e.target.value.toUpperCase(); setH((x) => ({ ...x, shipping_bill_no: v, description: withSbLines(String(x.description ?? ''), v, String(x.shipping_bill_date ?? '')) })); }} />
          </Field>
          <Field label="Shipping bill date *">
            <input type="date" className="input" value={(h.shipping_bill_date as string) ?? ''}
              onChange={(e) => { const v = e.target.value; setH((x) => ({ ...x, shipping_bill_date: v, description: withSbLines(String(x.description ?? ''), String(x.shipping_bill_no ?? ''), v) })); }} />
          </Field>
          <p className="self-end pb-2 text-xs text-ink-400">Shown in the description of goods, under the invoice number.</p>
        </div>

        <div className="card space-y-4 p-5">
          <div className="inline-block rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">Vessel & containers</div>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Vessel name and voyage no *" className="md:col-span-2">{inp('vessel_voyage', "e.g. XIN HANG ZHOU / V. 219E")}</Field>
            <Field label="Packages are">
              <select className="input" value={(h.package_kind as string) ?? 'BOX'} onChange={(e) => set('package_kind', e.target.value)}>
                {['BOX', 'BALE', 'BAG', 'CARTON', 'PALLET', 'PACKAGE'].map((k) => <option key={k}>{k}</option>)}
              </select>
            </Field>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead className="[&_th]:bg-brand-700 [&_th]:text-white">
                <tr><th>#</th><th>Container no *</th><th>Size</th><th>Customs seal no *</th><th className="num">No. of {String(h.package_kind ?? 'box').toLowerCase()}es</th><th className="num">Gross wt (kg)</th><th className="num">Net wt (kg)</th><th /></tr>
              </thead>
              <tbody>
                {cs.map((c, i) => (
                  <tr key={i}>
                    <td className="text-ink-400">{i + 1}</td>
                    <td className="px-1 py-1"><input className="input py-1.5 uppercase" placeholder="OOLU1817707" value={c.container_no} onChange={(e) => setC(i, { container_no: e.target.value })} /></td>
                    <td className="px-1 py-1"><select className="input w-24 py-1.5" value={c.size} onChange={(e) => setC(i, { size: e.target.value })}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select></td>
                    <td className="px-1 py-1"><input className="input py-1.5 uppercase" placeholder="TI2 12792" value={c.seal_no} onChange={(e) => setC(i, { seal_no: e.target.value })} /></td>
                    <td className="px-1 py-1"><input className="input num w-28 py-1.5" inputMode="decimal" value={c.packages} onChange={(e) => setC(i, { packages: e.target.value })} /></td>
                    <td className="px-1 py-1"><input className="input num w-32 py-1.5" inputMode="decimal" value={c.gross_kg} onChange={(e) => setC(i, { gross_kg: e.target.value })} /></td>
                    <td className="px-1 py-1"><input className={`input num w-32 py-1.5 ${n(c.net_kg) > n(c.gross_kg) ? 'border-rose-400 text-rose-700' : ''}`} inputMode="decimal" value={c.net_kg} onChange={(e) => setC(i, { net_kg: e.target.value })} /></td>
                    <td><button className="btn-ghost p-1.5 text-ink-400 hover:text-rose-600" title="Remove" onClick={() => setCs((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [blankC()]))}><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold"><td colSpan={4} className="text-right">Total {containerCount(cs)}</td><td className="num">{kg(t.packages)}</td><td className="num">{kg(t.gross)}</td><td className="num">{kg(t.net)}</td><td /></tr>
              </tfoot>
            </table>
          </div>
          <button className="btn-secondary btn-sm" onClick={() => setCs((l) => [...l, blankC()])}><Plus size={14} /> Add container</button>
        </div>

        <div className="card grid gap-4 p-5 md:grid-cols-3">
          <Field label="Shipper">{ta('shipper', 6)}</Field>
          <Field label="Consignee">{ta('consignee', 6)}</Field>
          <Field label="Notify party">{ta('notify_party', 6, 'Empty = same as consignee')}</Field>
        </div>

        <div className="card grid gap-4 p-5 md:grid-cols-3">
          <Field label="Place of receipt">{inp('place_of_receipt', 'CHENNAI, INDIA')}</Field>
          <Field label="Port of loading">{inp('port_of_loading', 'CHENNAI, INDIA')}</Field>
          <Field label="Port of discharge">{inp('port_of_discharge', 'SINGAPORE (SGSIN)')}</Field>
          <Field label="Place of delivery">{inp('place_of_delivery', 'SINGAPORE (SGSIN)')}</Field>
          <Field label="Final destination">{inp('final_destination')}</Field>
          <Field label="Invoice no">{inp('invoice_no')}</Field>
          <Field label="Movement">{inp('movement', 'FCL / FCL')}</Field>
          <Field label="Freight">{inp('freight', 'FREIGHT PREPAID')}</Field>
          <Field label="Measurement">{inp('measurement', 'CBM')}</Field>
        </div>

        <div className="card grid gap-4 p-5 md:grid-cols-3">
          <Field label="Number and kind of packages / Description of goods" className="md:col-span-2">{ta('description', 8)}</Field>
          <Field label="Marks & numbers" hint="Empty = container no / seal no">{ta('marks', 8, defaultMarks(cs))}</Field>
          <Field label="Remarks (printed at the bottom)" className="md:col-span-3">{ta('notes', 2)}</Field>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- view
export function ShippingInstructionView() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<'' | 'pdf' | 'print' | 'xlsx'>('');
  const { data: si, isLoading, error } = useQuery({
    queryKey: ['shipping-instruction', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('shipping_instructions').select('*').eq('id', Number(id)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  async function out(kind: 'pdf' | 'print' | 'xlsx') {
    if (!si) return;
    setBusy(kind);
    try {
      const m = await import('./shippingInstructionPdf');
      await (kind === 'pdf' ? m.downloadShippingInstruction(si) : kind === 'xlsx' ? m.downloadShippingInstructionExcel(si) : m.printShippingInstruction(si));
    } catch (e) { toast('err', `Could not make the ${kind === 'xlsx' ? 'Excel file' : 'PDF'}: ${(e as Error).message}`); } finally { setBusy(''); }
  }
  async function remove() {
    if (!si || !confirm(`Delete shipping instruction ${si.doc_no}?`)) return;
    const { error } = await supabase.from('shipping_instructions').delete().eq('id', si.id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['shipping-instructions'] });
    toast('ok', `${si.doc_no} deleted`);
    nav('/shipping-instructions', { replace: true });
  }
  if (isLoading) return <Loading />;
  if (error || !si) return <ErrorBox error={error ?? 'Not found'} />;
  const cs = (si.containers as SiContainer[]) ?? [];
  const t = siTotals(cs);
  const kind = String(si.package_kind || 'BOX');
  const box = (label: string, value: unknown, cls = '') => (
    <div className={cls}><div className="label">{label}</div><div className="whitespace-pre-wrap text-sm font-medium text-ink-900">{(value as string) || '—'}</div></div>
  );
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`Shipping Instruction ${si.doc_no}`} subtitle={`${dmy(si.si_date)}${si.invoice_no ? ` · Invoice ${si.invoice_no}` : ''}`} back="/shipping-instructions"
        actions={<>
          <button className="btn-ghost text-rose-600" onClick={remove}><Trash2 size={15} /> Delete</button>
          <button className="btn-secondary" disabled={!!busy} onClick={() => out('print')}><Printer size={15} /> {busy === 'print' ? 'Preparing…' : 'Print'}</button>
          <button className="btn-secondary" disabled={!!busy} onClick={() => out('pdf')}><FileDown size={15} /> {busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
          <button className="btn-secondary" disabled={!!busy} onClick={() => out('xlsx')}><FileSpreadsheet size={15} /> {busy === 'xlsx' ? 'Preparing…' : 'Excel'}</button>
          <Link className="btn-primary" to={`/shipping-instructions/${si.id}/edit`}><Pencil size={15} /> Edit</Link>
        </>} />
      <div className="space-y-5">
        <div className="card grid gap-5 p-5 md:grid-cols-3">
          {box('Vessel and voyage no', si.vessel_voyage)}
          {box('BL no', si.bl_no)}
          {box('Invoice no', si.invoice_no)}
          {box('Shipping bill', [si.shipping_bill_no, si.shipping_bill_date && dmy(si.shipping_bill_date)].filter(Boolean).join(' · '))}
          {box('Shipper', si.shipper)}
          {box('Consignee', si.consignee)}
          {box('Notify party', si.notify_party || 'SAME AS CONSIGNEE')}
          {box('Place of receipt', si.place_of_receipt)}
          {box('Port of loading', si.port_of_loading)}
          {box('Port of discharge', si.port_of_discharge)}
          {box('Place of delivery', si.place_of_delivery)}
          {box('Movement', si.movement)}
          {box('Freight', si.freight)}
          {box('Description of goods', si.description, 'md:col-span-2')}
          {box('Marks & numbers', si.marks || defaultMarks(cs))}
          {si.notes && box('Remarks', si.notes, 'md:col-span-3')}
        </div>
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>Container no</th><th>Size</th><th>Seal no</th><th className="num">No. of {kind.toLowerCase()}es</th><th className="num">Gross wt (kg)</th><th className="num">Net wt (kg)</th></tr></thead>
            <tbody>
              {cs.map((c, i) => (
                <tr key={i}><td className="font-semibold text-ink-900">{c.container_no}</td><td>{c.size}</td><td>{c.seal_no}</td><td className="num">{kg(n(c.packages))}</td><td className="num">{kg(n(c.gross_kg))}</td><td className="num">{kg(n(c.net_kg))}</td></tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={3}>Total {containerCount(cs)}</td><td className="num">{kg(t.packages)}</td><td className="num">{kg(t.gross)}</td><td className="num">{kg(t.net)}</td></tr></tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
