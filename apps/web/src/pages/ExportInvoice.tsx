/**
 * Export Commercial Invoice & Packing List (exporter team).
 *  List -> New / Edit (header + goods grid, paste from Excel) -> View (A4 sheet in the exporter's format, Print / PDF / Excel).
 *  Box numbers (001 TO 024, 025 TO 035 …) and totals are calculated automatically.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste, Copy, FileSpreadsheet, Lock, Pencil, Plus, Printer, RefreshCw, Save, Trash2, Unlock, X } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import { type Row } from '../lib/data';
import { dateFmt, isoDate, qtyFmt, round2 } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, PageHeader, useToast } from '../components/ui';

// ---------------------------------------------------------------------------------------------
// Data + calculations
// ---------------------------------------------------------------------------------------------
export type Basis = 'KG' | 'BOX' | 'PCS';
export interface ExLine {
  description: string; brand: string; boxes: string; net_kg: string; gross_kg: string;
  price: string; basis: Basis; pcs: string;
}
const blankLine = (): ExLine => ({ description: '', brand: '', boxes: '', net_kg: '', gross_kg: '', price: '', basis: 'KG', pcs: '' });
const num = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;

/** Quantity the unit price is multiplied by. */
export const lineQty = (l: ExLine) => (l.basis === 'BOX' ? num(l.boxes) : l.basis === 'PCS' ? num(l.pcs) : num(l.net_kg));
/** Unit price in the invoice currency. Prices are typed in INR; rate = INR for 1 unit of the invoice currency. */
export const unitPrice = (l: ExLine, rate = 1) => (rate === 1 ? num(l.price) : round2(num(l.price) / rate));
export const lineAmount = (l: ExLine, rate = 1) => round2(lineQty(l) * unitPrice(l, rate));
const BASIS_LABEL: Record<Basis, string> = { KG: 'per kg (net weight)', BOX: 'per box / carton', PCS: 'per piece' };

/** "001 TO 024" style box numbers, running on from the first box number. */
export function boxRanges(lines: ExLine[], first: number) {
  const total = lines.reduce((s, l) => s + Math.max(0, Math.round(num(l.boxes))), 0);
  const width = Math.max(3, String(first + total - 1).length);
  const pad = (n: number) => String(n).padStart(width, '0');
  let cur = first;
  const labels = lines.map((l) => {
    const n = Math.max(0, Math.round(num(l.boxes)));
    if (!n) return '';
    const from = cur;
    cur += n;
    return n === 1 ? pad(from) : `${pad(from)} TO ${pad(from + n - 1)}`;
  });
  return { labels, all: total ? (total === 1 ? pad(first) : `${pad(first)} TO ${pad(first + total - 1)}`) : '', total };
}

export function totalsOf(lines: ExLine[], rate = 1) {
  return {
    boxes: lines.reduce((s, l) => s + num(l.boxes), 0),
    net: round2(lines.reduce((s, l) => s + num(l.net_kg), 0)),
    gross: round2(lines.reduce((s, l) => s + num(l.gross_kg), 0)),
    amount: round2(lines.reduce((s, l) => s + lineAmount(l, rate), 0)),
  };
}
const rateOf = (h: Row | null | undefined) => (String(h?.currency ?? 'INR') === 'INR' ? 1 : Number(h?.exchange_rate) || 1);

/** Indian financial year of a yyyy-mm-dd date: 2026-12-02 -> "26-27". */
export function finYear(date: string) {
  const [y, m] = date.split('-').map(Number);
  const s = m >= 4 ? y : y - 1;
  return `${String(s % 100).padStart(2, '0')}-${String((s + 1) % 100).padStart(2, '0')}`;
}
const prefixFor = (h: Row) =>
  String(h.invoice_prefix || `${String(h.exporter_name ?? 'EXP').trim().split(/\s+/)[0].replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}INV`).toUpperCase();

/** Running number: PREFIX + financial year + "/" + next number, e.g. STARINV26-27/29. */
async function nextInvoiceNo(prefix: string, date: string) {
  const base = `${prefix}${finYear(date)}/`;
  const { data } = await supabase.from('export_invoices').select('invoice_no').ilike('invoice_no', `${base}%`).limit(5000);
  let max = 0;
  for (const r of data ?? []) {
    const n = Number(String(r.invoice_no).slice(base.length));
    if (Number.isFinite(n)) max = Math.max(max, n);
  }
  return `${base}${max + 1}`;
}

// Fields kept in the saved lists (masters).
const MASTER_KEYS = {
  EXPORTER: ['exporter_name', 'exporter_address', 'gst_no', 'fssai_no', 'ie_code', 'lut_no', 'invoice_prefix', 'signatory'],
  CONSIGNEE: ['consignee_name', 'consignee_address', 'consignee_phone', 'buyer'],
  SHIPMENT: ['pre_carriage', 'place_of_receipt', 'port_of_loading', 'port_of_discharge', 'final_destination', 'country_origin', 'terms', 'marks', 'declaration'],
} as const;
type MasterKind = keyof typeof MASTER_KEYS;
const masterName = (kind: MasterKind, h: Row) =>
  kind === 'EXPORTER' ? String(h.exporter_name ?? '').trim()
    : kind === 'CONSIGNEE' ? String(h.consignee_name ?? '').trim()
      : [h.port_of_loading, h.port_of_discharge].filter(Boolean).join(' → ') + (h.terms ? ` · ${h.terms}` : '');

const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', SGD: 'S$', EUR: '€', GBP: '£' };
const amt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const dmy = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '');

const HEADER_KEYS = [
  'invoice_no', 'invoice_date', 'exporter_name', 'exporter_address', 'gst_no', 'fssai_no', 'ie_code', 'lut_no', 'other_ref',
  'consignee_name', 'consignee_address', 'consignee_phone', 'buyer', 'country_origin', 'pre_carriage', 'place_of_receipt',
  'port_of_loading', 'port_of_discharge', 'final_destination', 'terms', 'currency', 'marks', 'first_box', 'declaration', 'signatory',
  'exchange_rate', 'invoice_prefix',
] as const;
// Kept from the last invoice when a new one is started (everything except number, date and goods).
const CARRY_KEYS = HEADER_KEYS.filter((k) => !['invoice_no', 'invoice_date', 'other_ref', 'first_box'].includes(k));

const DEFAULTS: Row = {
  country_origin: 'INDIA', pre_carriage: 'BY SEA', place_of_receipt: 'NA', port_of_loading: 'CHENNAI (INMAA)',
  port_of_discharge: 'SINGAPORE (SGSIN)', final_destination: 'SINGAPORE', terms: 'C&F (100% advance payment)', currency: 'INR',
  first_box: 1,
  declaration: 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
};


const toLines = (v: unknown): ExLine[] => (Array.isArray(v) ? v.map((x) => ({ ...blankLine(), ...Object.fromEntries(Object.entries(x as Row).map(([k, val]) => [k, k === 'basis' ? (val || 'KG') : String(val ?? '')])) }) as ExLine) : []);

// ---------------------------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------------------------
export function ExportInvoiceList() {
  const nav = useNavigate();
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['export-invoices'],
    queryFn: async () => {
      const { data, error } = await supabase.from('export_invoices')
        .select('id, invoice_no, invoice_date, status, consignee_name, final_destination, total_boxes, net_weight, gross_weight, total_amount, currency')
        .order('invoice_date', { ascending: false }).order('id', { ascending: false }).limit(500);
      if (error) throw new Error(errorMessage(error));
      return data as Row[];
    },
  });
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Commercial Invoice & Packing List" subtitle="Export shipments — print, PDF or Excel in the customs format"
        actions={<button className="btn-primary" onClick={() => nav('/export-invoices/new')}><Plus size={16} /> New Invoice</button>} />
      <ErrorBox error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? <Loading /> : !data.length ? <Empty>No export invoices yet. Click “New Invoice”.</Empty> : (
          <table className="table">
            <thead><tr><th>Invoice no</th><th>Date</th><th>Consignee</th><th>Destination</th><th className="num">Pkgs</th><th className="num">Net kg</th><th className="num">Gross kg</th><th className="num">Total</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-ink-50" onClick={() => nav(`/export-invoices/${r.id}`)}>
                  <td className="font-medium text-ink-900">{r.invoice_no}</td>
                  <td>{dateFmt(r.invoice_date)}</td>
                  <td>{r.consignee_name}</td>
                  <td>{r.final_destination}</td>
                  <td className="num">{qtyFmt(r.total_boxes)}</td>
                  <td className="num">{wt(Number(r.net_weight))}</td>
                  <td className="num">{wt(Number(r.gross_weight))}</td>
                  <td className="num font-medium">{r.currency} {amt(Number(r.total_amount))}</td>
                  <td><Badge color={r.status === 'FINAL' ? 'green' : 'gray'}>{r.status === 'FINAL' ? 'Final' : 'Draft'}</Badge></td>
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
// Editor
// ---------------------------------------------------------------------------------------------
const GRID: { key: keyof ExLine; label: string; cls: string; numeric?: boolean }[] = [
  { key: 'description', label: 'Description of goods *', cls: 'min-w-72' },
  { key: 'brand', label: 'Brand', cls: 'w-32' },
  { key: 'boxes', label: 'Boxes / Ctn / Bag', cls: 'w-24', numeric: true },
  { key: 'net_kg', label: 'Net wt kg', cls: 'w-24', numeric: true },
  { key: 'gross_kg', label: 'Gross wt kg', cls: 'w-24', numeric: true },
  { key: 'price', label: 'Unit price', cls: 'w-24', numeric: true },
];

export function ExportInvoiceEdit() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const copyId = search.get('copy');
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [h, setH] = useState<Row | null>(null);
  const [lines, setLines] = useState<ExLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Load the invoice (edit), the one being copied, or the latest one (to carry exporter / consignee details).
  useEffect(() => {
    (async () => {
      if (id) {
        const { data, error } = await supabase.from('export_invoices').select('*').eq('id', Number(id)).single();
        if (error) return setError(errorMessage(error));
        setH(data);
        setLines([...toLines(data.lines), ...Array.from({ length: 3 }, blankLine)]);
        return;
      }
      const src = copyId
        ? (await supabase.from('export_invoices').select('*').eq('id', Number(copyId)).maybeSingle()).data
        : (await supabase.from('export_invoices').select('*').order('id', { ascending: false }).limit(1).maybeSingle()).data;
      const start: Row = { ...DEFAULTS };
      if (src) for (const k of CARRY_KEYS) if (src[k] !== null && src[k] !== undefined && src[k] !== '') start[k] = src[k];
      start.invoice_date = isoDate();
      start.invoice_no = await nextInvoiceNo(prefixFor(start), start.invoice_date);
      setH(start);
      setLines(copyId && src ? [...toLines(src.lines), ...Array.from({ length: 3 }, blankLine)] : Array.from({ length: 10 }, blankLine));
    })();
  }, [id, copyId]);

  const set = (k: string, v: unknown) => setH((p) => ({ ...p, [k]: v }));
  const setCell = (i: number, k: keyof ExLine, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const filled = lines.filter((l) => l.description.trim());
  const rate = rateOf(h);
  const t = totalsOf(filled, rate);

  // Saved exporters / consignees / shipment details.
  const masters = useQuery({
    queryKey: ['export-masters'],
    queryFn: async () => ((await supabase.from('export_masters').select('*').order('name')).data ?? []) as Row[],
  });
  const pickMaster = (m: Row) => setH((p) => ({ ...p, ...(m.data as Row) }));
  async function deleteMaster(m: Row) {
    if (!confirm(`Remove "${m.name}" from the saved list?`)) return;
    await supabase.from('export_masters').delete().eq('id', m.id);
    masters.refetch();
  }

  // New invoice: running number follows the exporter prefix and the invoice date (until typed by hand).
  const [numTyped, setNumTyped] = useState(false);
  const prefix = h ? prefixFor(h) : '';
  useEffect(() => {
    if (id || numTyped || !h?.invoice_date) return;
    let live = true;
    nextInvoiceNo(prefix, String(h.invoice_date)).then((n) => live && setH((p) => ({ ...p, invoice_no: n })));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix, h?.invoice_date, id, numTyped]);

  // Currency: remember the last rate used for that currency, otherwise fetch today's rate.
  const [rateBusy, setRateBusy] = useState(false);
  async function fetchRate(cur: string) {
    setRateBusy(true);
    try {
      const res = await fetch(`https://api.frankfurter.dev/v1/latest?from=${cur}&to=INR`);
      const j = await res.json();
      const r = Number(j?.rates?.INR);
      if (!r) throw new Error();
      set('exchange_rate', String(r));
      toast('ok', `Today's rate: 1 ${cur} = ${r} INR`);
    } catch {
      toast('err', 'Could not get today’s rate — please type it');
    } finally {
      setRateBusy(false);
    }
  }
  async function changeCurrency(cur: string) {
    set('currency', cur);
    if (cur === 'INR') return set('exchange_rate', 1);
    const { data } = await supabase.from('export_invoices').select('exchange_rate').eq('currency', cur).order('id', { ascending: false }).limit(1).maybeSingle();
    if (data?.exchange_rate && Number(data.exchange_rate) !== 1) set('exchange_rate', String(Number(data.exchange_rate)));
    else fetchRate(cur);
  }
  const ranges = boxRanges(lines, Number(h?.first_box ?? 1));

  function onPaste(e: React.ClipboardEvent<HTMLInputElement>, row: number, col: number) {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    const rows = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    setLines((ls) => {
      const next = [...ls];
      while (next.length < row + rows.length) next.push(blankLine());
      rows.forEach((line, ri) => {
        const r = { ...next[row + ri] };
        line.split('\t').forEach((v, ci) => {
          const c = GRID[col + ci];
          if (c) (r as Record<string, string>)[c.key] = c.numeric ? v.replace(/[^0-9.\-]/g, '') : v.trim();
        });
        next[row + ri] = r;
      });
      return next;
    });
    toast('ok', `Pasted ${rows.length} row(s)`);
  }

  async function save(view: boolean) {
    setError(null);
    if (!h) return;
    if (!String(h.invoice_no ?? '').trim()) return setError('Enter the invoice number');
    if (!h.invoice_date) return setError('Enter the invoice date');
    if (!filled.length) return setError('Add at least one line of goods');
    const bad = filled.findIndex((l) => num(l.boxes) <= 0);
    if (bad >= 0) return setError(`Line ${bad + 1} (${filled[bad].description}): enter the number of boxes`);
    setSaving(true);
    const rec: Row = {};
    for (const k of HEADER_KEYS) rec[k] = typeof h[k] === 'string' ? (h[k] as string).trim() || null : h[k] ?? null;
    rec.invoice_no = String(h.invoice_no).trim().toUpperCase();
    rec.currency = rec.currency || 'INR';
    rec.exchange_rate = rec.currency === 'INR' ? 1 : Number(h.exchange_rate) || 0;
    if (rec.exchange_rate <= 0) { setSaving(false); return setError(`Enter the exchange rate (1 ${rec.currency} = ? INR)`); }
    rec.invoice_prefix = prefixFor(h);
    rec.first_box = Number(h.first_box) || 1;
    rec.lines = filled.map((l) => ({
      description: l.description.trim(), brand: l.brand.trim(), boxes: num(l.boxes), net_kg: num(l.net_kg), gross_kg: num(l.gross_kg),
      price: num(l.price), basis: l.basis, pcs: num(l.pcs),
    }));
    rec.total_boxes = t.boxes; rec.net_weight = t.net; rec.gross_weight = t.gross; rec.total_amount = t.amount;
    rec.updated_at = new Date().toISOString();
    const res = id
      ? await supabase.from('export_invoices').update(rec).eq('id', Number(id)).select('id').single()
      : await supabase.from('export_invoices').insert(rec).select('id').single();
    setSaving(false);
    if (res.error) {
      const m = errorMessage(res.error);
      return setError(/duplicate|unique/i.test(m) ? `Invoice number ${rec.invoice_no} already exists` : m);
    }
    qc.invalidateQueries({ queryKey: ['export-invoices'] });
    qc.invalidateQueries({ queryKey: ['export-invoice'] });
    // Remember exporter / consignee / shipment details for next time.
    const saved = (Object.keys(MASTER_KEYS) as MasterKind[])
      .map((kind) => ({ kind, name: masterName(kind, rec), data: Object.fromEntries(MASTER_KEYS[kind].map((k) => [k, rec[k] ?? null])), updated_at: rec.updated_at }))
      .filter((m) => m.name);
    if (saved.length) {
      const { error: me } = await supabase.from('export_masters').upsert(saved, { onConflict: 'kind,name' });
      if (me) toast('err', `Invoice saved, but the saved lists were not updated: ${errorMessage(me)}`);
      else masters.refetch();
    }
    toast('ok', 'Invoice saved');
    if (view) nav(`/export-invoices/${res.data.id}`);
    else if (!id) nav(`/export-invoices/${res.data.id}/edit`, { replace: true });
  }

  if (!h) return error ? <ErrorBox error={error} /> : <Loading />;
  if (h.status === 'FINAL') return <div className="mx-auto max-w-3xl"><ErrorBox error="This invoice is final. Open it and click “Reopen” to change it." /><Link className="btn-secondary mt-3" to={`/export-invoices/${id}`}>Open invoice</Link></div>;

  const text = (k: string, label: string, extra = '') => (
    <Field label={label} className={extra}><input className="input" value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  const area = (k: string, label: string, rows = 3, extra = '') => (
    <Field label={label} className={extra}><textarea className="input" rows={rows} value={(h[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  const sym = SYMBOL[String(h.currency ?? 'INR')] ?? '';
  const foreign = String(h.currency ?? 'INR') !== 'INR';

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={id ? `Edit ${h.invoice_no}` : 'New Commercial Invoice & Packing List'}
        back="/export-invoices"
        actions={<>
          <button className="btn-secondary" disabled={saving} onClick={() => save(false)}><Save size={15} /> Save</button>
          <button className="btn-gold" disabled={saving} onClick={() => save(true)}><Printer size={15} /> {saving ? 'Saving…' : 'Save & view'}</button>
        </>}
      />
      <div className="space-y-4">
        <ErrorBox error={error} />

        <div className="card grid gap-4 p-5 md:grid-cols-5">
          <Field label="Invoice no *" hint={id ? undefined : numTyped ? 'Typed by hand' : 'Running number (automatic)'}>
            <input className="input" value={(h.invoice_no as string) ?? ''} onChange={(e) => { setNumTyped(true); set('invoice_no', e.target.value); }} />
          </Field>
          <Field label="Invoice date *"><input type="date" className="input" value={(h.invoice_date as string) ?? ''} onChange={(e) => set('invoice_date', e.target.value)} /></Field>
          {text('other_ref', 'Other reference(s)')}
          <Field label="Currency">
            <select className="input" value={(h.currency as string) ?? 'INR'} onChange={(e) => changeCurrency(e.target.value)}>
              {Object.keys(SYMBOL).map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          {foreign ? (
            <Field label={`Rate: 1 ${h.currency} = ? INR`} hint={rate > 1 ? `INR prices ÷ ${rate}` : undefined}>
              <div className="flex gap-1">
                <input className="input num" inputMode="decimal" value={String(h.exchange_rate ?? '')} onChange={(e) => set('exchange_rate', e.target.value.replace(/[^0-9.]/g, ''))} />
                <button className="btn-secondary btn-sm shrink-0" disabled={rateBusy} title="Get today's rate" onClick={() => fetchRate(String(h.currency))}><RefreshCw size={14} className={rateBusy ? 'animate-spin' : ''} /></button>
              </div>
            </Field>
          ) : <div className="hidden md:block" />}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card grid gap-4 p-5 md:grid-cols-2">
            <MasterBar kind="EXPORTER" title="Exporter" list={masters.data} onPick={pickMaster} onDelete={deleteMaster} className="md:col-span-2" />
            {text('exporter_name', 'Exporter name', 'md:col-span-2')}
            {area('exporter_address', 'Address', 3, 'md:col-span-2')}
            {text('gst_no', 'GST no')}
            {text('fssai_no', 'FSSAI no')}
            {text('ie_code', 'IE code')}
            {text('lut_no', 'LUT no')}
            <Field label="Invoice no prefix" hint={`Numbers: ${prefix}${finYear(String(h.invoice_date ?? isoDate()))}/1, /2 …`}>
              <input className="input" value={(h.invoice_prefix as string) ?? ''} placeholder={prefix} onChange={(e) => set('invoice_prefix', e.target.value.toUpperCase().replace(/\s/g, ''))} />
            </Field>
            {text('signatory', 'Signed for (name under signature)')}
          </div>
          <div className="card grid gap-4 p-5 md:grid-cols-2">
            <MasterBar kind="CONSIGNEE" title="Consignee" list={masters.data} onPick={pickMaster} onDelete={deleteMaster} className="md:col-span-2" />
            {text('consignee_name', 'Consignee name', 'md:col-span-2')}
            {area('consignee_address', 'Address', 3, 'md:col-span-2')}
            {text('consignee_phone', 'Phone')}
            {text('buyer', 'Buyer (if other than consignee)')}
          </div>
        </div>

        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <MasterBar kind="SHIPMENT" title="Shipment" list={masters.data} onPick={pickMaster} onDelete={deleteMaster} className="md:col-span-4" />
          {text('pre_carriage', 'Pre-carriage by')}
          {text('place_of_receipt', 'Place of receipt')}
          {text('port_of_loading', 'Port of loading')}
          {text('port_of_discharge', 'Port of discharge')}
          {text('final_destination', 'Final destination')}
          {text('country_origin', 'Country of origin')}
          {text('terms', 'Terms of delivery & payment', 'md:col-span-2')}
          {text('marks', 'Marks & Nos')}
          <Field label="First box number" hint={ranges.all ? `Packages: ${ranges.all}` : undefined}>
            <input className="input" inputMode="numeric" value={String(h.first_box ?? 1)} onChange={(e) => set('first_box', e.target.value.replace(/[^0-9]/g, ''))} />
          </Field>
          {area('declaration', 'Declaration', 2, 'md:col-span-2')}
        </div>

        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 text-ink-500"><ClipboardPaste size={16} /> Paste from Excel in this order: <b>Description, Brand, Boxes, Net kg, Gross kg, Unit price</b> (click a Description cell, Ctrl+V). Box numbers are filled in automatically.</span>
            <div className="flex gap-2">
              <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blankLine()])}><Plus size={14} /> Row</button>
              <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, ...Array.from({ length: 5 }, blankLine)])}><Plus size={14} /> 5 rows</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-8">#</th><th className="w-32">Box no</th>
                  {GRID.map((c) => <th key={c.key} className={c.numeric ? 'num' : ''}>{c.key === 'price' ? 'Unit price (INR)' : c.label}</th>)}
                  <th>Price is</th>
                  {foreign && <th className="num">Price in {h.currency}</th>}
                  <th className="num">Total ({h.currency})</th><th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className={l.description.trim() ? '' : 'opacity-70'}>
                    <td className="text-ink-400">{i + 1}</td>
                    <td className="whitespace-nowrap text-xs text-ink-500">{ranges.labels[i]}</td>
                    {GRID.map((c, ci) => (
                      <td key={c.key} className="px-1 py-1">
                        <input className={`input py-1.5 ${c.cls} ${c.numeric ? 'num' : ''}`} inputMode={c.numeric ? 'decimal' : undefined}
                          value={l[c.key]} onChange={(e) => setCell(i, c.key, e.target.value)} onPaste={(e) => onPaste(e, i, ci)} />
                      </td>
                    ))}
                    <td className="px-1 py-1">
                      <div className="flex items-center gap-1">
                        <select className="input w-24 py-1.5" value={l.basis} onChange={(e) => setCell(i, 'basis', e.target.value)} title={BASIS_LABEL[l.basis]}>
                          <option value="KG">per kg</option><option value="BOX">per box</option><option value="PCS">per pc</option>
                        </select>
                        {l.basis === 'PCS' && <input className="input num w-20 py-1.5" placeholder="pcs" inputMode="numeric" value={l.pcs} onChange={(e) => setCell(i, 'pcs', e.target.value)} />}
                      </div>
                    </td>
                    {foreign && <td className="num whitespace-nowrap text-ink-600">{num(l.price) ? `${sym} ${amt(unitPrice(l, rate))}` : ''}</td>}
                    <td className="num whitespace-nowrap font-medium">{l.description.trim() || lineAmount(l, rate) ? amt(lineAmount(l, rate)) : ''}</td>
                    <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blankLine()]))}><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td colSpan={4} className="text-right">Totals</td>
                  <td className="num">{qtyFmt(t.boxes)}</td>
                  <td className="num">{wt(t.net)}</td>
                  <td className="num">{wt(t.gross)}</td>
                  <td colSpan={foreign ? 3 : 2} />
                  <td className="num whitespace-nowrap">{h.currency} {amt(t.amount)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// View / print
// ---------------------------------------------------------------------------------------------
export function ExportInvoiceView() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: inv, isLoading, error } = useQuery({
    queryKey: ['export-invoice', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('export_invoices').select('*').eq('id', Number(id)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  if (isLoading) return <Loading />;
  if (error || !inv) return <ErrorBox error={error ?? 'Not found'} />;

  async function setStatus(status: 'DRAFT' | 'FINAL') {
    const { error } = await supabase.from('export_invoices').update({ status, updated_at: new Date().toISOString() }).eq('id', inv!.id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['export-invoice'] });
    qc.invalidateQueries({ queryKey: ['export-invoices'] });
    toast('ok', status === 'FINAL' ? 'Marked as final' : 'Reopened for editing');
  }
  async function remove() {
    if (!confirm(`Delete invoice ${inv!.invoice_no}?`)) return;
    const { error } = await supabase.from('export_invoices').delete().eq('id', inv!.id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['export-invoices'] });
    nav('/export-invoices');
  }
  async function excel() {
    try { await downloadExcel(inv!); } catch (e) { toast('err', (e as Error).message); }
  }
  const final = inv.status === 'FINAL';

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/export-invoices" className="mb-1 inline-flex text-xs font-medium text-ink-400 hover:text-ink-700">← Commercial invoices</Link>
          <h1 className="flex items-center gap-3 text-2xl font-semibold text-ink-900">{inv.invoice_no} <Badge color={final ? 'green' : 'gray'}>{final ? 'Final' : 'Draft'}</Badge></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {!final && <button className="btn-secondary" onClick={() => nav(`/export-invoices/${inv.id}/edit`)}><Pencil size={15} /> Edit</button>}
          <button className="btn-secondary" onClick={() => nav(`/export-invoices/new?copy=${inv.id}`)}><Copy size={15} /> Copy as new</button>
          {final
            ? <button className="btn-secondary" onClick={() => setStatus('DRAFT')}><Unlock size={15} /> Reopen</button>
            : <button className="btn-secondary" onClick={() => setStatus('FINAL')}><Lock size={15} /> Mark final</button>}
          {!final && <button className="btn-ghost text-rose-600" onClick={remove}><Trash2 size={15} /></button>}
          <button className="btn-secondary" onClick={excel}><FileSpreadsheet size={15} /> Excel</button>
          <button className="btn-gold" onClick={() => window.print()}><Printer size={15} /> Print / PDF</button>
        </div>
      </div>
      <p className="no-print mb-3 text-xs text-ink-400">For a PDF, click “Print / PDF” and choose <b>Save as PDF</b> as the printer (A4, portrait).</p>
      <div className="card print-area overflow-x-auto bg-white p-4">
        <ExportInvoiceSheet inv={inv} />
      </div>
    </div>
  );
}

/** The document itself, laid out like the exporter's Excel format. */
export function ExportInvoiceSheet({ inv }: { inv: Row }) {
  const lines = useMemo(() => toLines(inv.lines), [inv.lines]);
  const t = totalsOf(lines, rateOf(inv));
  const r = boxRanges(lines, Number(inv.first_box ?? 1));
  const cur = String(inv.currency ?? 'INR');
  const sym = SYMBOL[cur] ?? '';
  const B = 'border border-black';
  const lab = 'text-[10px] font-semibold uppercase leading-tight';
  const big = 'text-[13px] font-semibold';
  const multi = (s: unknown) => String(s ?? '').split('\n').map((x, i) => <div key={i}>{x}</div>);

  return (
    <div className="export-sheet min-w-[900px] text-[12px] leading-snug text-black">
      <style>{`@media print { @page { size: A4 portrait; margin: 8mm; } .export-sheet { min-width: 0 !important; font-size: 10px; } }`}</style>
      <table className="w-full border-collapse">
        <colgroup>
          <col style={{ width: '4%' }} /><col style={{ width: '10%' }} /><col style={{ width: '30%' }} /><col style={{ width: '14%' }} />
          <col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '10%' }} />
        </colgroup>
        <tbody>
          <tr><td colSpan={9} className={`${B} py-1 text-center text-[15px] font-bold tracking-wide`}>COMMERCIAL INVOICE &amp; PACKING LIST</td></tr>

          {/* Exporter | invoice no & date */}
          <tr>
            <td colSpan={4} rowSpan={3} className={`${B} align-top px-1.5 py-1`}>
              <div className={big}>EXPORTER</div>
              <div>{inv.exporter_name}</div>
              {multi(inv.exporter_address)}
            </td>
            <td colSpan={3} className={`${B} align-top px-1.5 py-1`}><div className={lab}>Invoice no &amp; date</div><div className="text-[13px]">{inv.invoice_no}</div></td>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1`}><div className={lab}>Date</div><div className="text-[13px]">{dmy(inv.invoice_date)}</div></td>
          </tr>
          <tr>
            <td colSpan={3} className={`${B} px-1.5 py-1 ${lab}`}>GST NO: {inv.gst_no}</td>
            <td colSpan={2} className={`${B} px-1.5 py-1 ${lab}`}>FSSAI NO: <span className="font-normal">{inv.fssai_no}</span></td>
          </tr>
          <tr>
            <td colSpan={3} className={`${B} px-1.5 py-1 text-[10px]`}><div>Other reference(s) {inv.other_ref}</div><div className="font-semibold">IE CODE: {inv.ie_code}</div></td>
            <td colSpan={2} className={`${B} px-1.5 py-1 text-[10px] font-semibold`}>LUT NO: {inv.lut_no}</td>
          </tr>

          {/* Consignee | buyer, origin */}
          <tr>
            <td colSpan={4} rowSpan={2} className={`${B} align-top px-1.5 py-1`}>
              <div className={big}>CONSIGNEE</div>
              <div className="text-[13px]">{inv.consignee_name}</div>
              <div className="text-[13px]">{multi(inv.consignee_address)}</div>
              {inv.consignee_phone && <div className="text-[13px] underline">PH: {inv.consignee_phone}</div>}
            </td>
            <td colSpan={5} className={`${B} align-top px-1.5 py-1 text-[11px]`}>Buyer (if other than consignee)<div>{inv.buyer}</div></td>
          </tr>
          <tr>
            <td colSpan={5} className={`${B} align-top px-1.5 py-1 text-[11px]`}>Country of origin<div className="pt-2 font-semibold">{inv.country_origin}</div></td>
          </tr>

          {/* Shipment */}
          <tr>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1 text-[13px]`}>Pre-carriage by:<div>{inv.pre_carriage}</div></td>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1 text-[13px]`}>Place of receipt<div>{inv.place_of_receipt}</div></td>
            <td colSpan={5} rowSpan={2} className={`${B} align-top px-1.5 py-1 text-[11px]`}>Terms of delivery and payment<div className="pt-3">{inv.terms}</div></td>
          </tr>
          <tr>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1 text-[13px]`}>Port of discharge<div className="font-bold">{inv.port_of_discharge}</div></td>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1 text-[13px]`}>Port of loading<div className="font-bold">{inv.port_of_loading}</div></td>
          </tr>
          <tr>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1`}>
              <div className={big}>MARKS &amp; NO&apos;S</div><div>{inv.marks}</div>
              <div className={`${big} mt-2`}>NO. OF PACKAGES</div><div className="text-[13px]">{r.all}</div>
            </td>
            <td colSpan={2} className={`${B} align-top px-1.5 py-1 text-[13px]`}>Final destination<div className="font-bold">{inv.final_destination}</div></td>
            <td colSpan={5} className={`${B} align-top px-1.5 py-1 text-[11px] font-semibold`}>CURRENCY IN {cur}{cur !== 'INR' && <div className="pt-1 font-normal">Exchange rate: 1 {cur} = {Number(inv.exchange_rate)} INR</div>}</td>
          </tr>

          {/* Goods */}
          <tr className="text-center text-[11px] font-semibold">
            <td className={`${B} px-1 py-1`}>S.No</td>
            <td className={`${B} px-1 py-1`}>Box No</td>
            <td className={`${B} px-1 py-1`}>Descriptions of Goods</td>
            <td className={`${B} px-1 py-1`}>BRAND</td>
            <td className={`${B} px-1 py-1`}>Total No. of BOX/CTN/BAG</td>
            <td className={`${B} px-1 py-1`}>Net Weight Kg</td>
            <td className={`${B} px-1 py-1`}>Gross Weight Kg</td>
            <td className={`${B} px-1 py-1`}>Unit Price In {cur}</td>
            <td className={`${B} px-1 py-1`}>TOTAL PRICE IN {cur}</td>
          </tr>
          {lines.map((l, i) => (
            <tr key={i} className="align-bottom">
              <td className={`${B} px-1 text-center`}>{i + 1}</td>
              <td className={`${B} whitespace-nowrap px-1 text-center`}>{r.labels[i]}</td>
              <td className={`${B} px-1`}>{l.description}</td>
              <td className={`${B} px-1 text-center`}>{l.brand}</td>
              <td className={`${B} px-1 text-center`}>{qtyFmt(num(l.boxes))}</td>
              <td className={`${B} px-1 text-center`}>{qtyFmt(num(l.net_kg))}</td>
              <td className={`${B} px-1 text-center`}>{qtyFmt(num(l.gross_kg))}</td>
              <td className={`${B} whitespace-nowrap px-1 text-right`}>
                {sym} {amt(unitPrice(l, rateOf(inv)))}{l.basis !== 'KG' && <div className="text-[9px] text-gray-600">{l.basis === 'BOX' ? 'per box' : `per pc × ${qtyFmt(num(l.pcs))}`}</div>}
              </td>
              <td className={`${B} whitespace-nowrap px-1 text-right font-bold`}>{sym} {amt(lineAmount(l, rateOf(inv)))}</td>
            </tr>
          ))}
          {Array.from({ length: Math.max(0, 3 - lines.length) + 2 }).map((_, i) => (
            <tr key={`e${i}`} className="h-5">{Array.from({ length: 9 }).map((__, j) => <td key={j} className={B} />)}</tr>
          ))}

          {/* Totals */}
          <tr>
            <td colSpan={7} className={B} />
            <td className={`${B} px-1 text-right text-[11px] font-semibold`}>TOTAL AMOUNT</td>
            <td className={`${B} whitespace-nowrap px-1 text-right text-[14px] font-bold`}>{cur} {amt(t.amount)}</td>
          </tr>
          <tr><td colSpan={2} className={`${B} px-1 text-[10px]`}>NET WEIGHT:</td><td className={`${B} px-1 text-[14px] font-semibold`}>{wt(t.net)}</td><td colSpan={6} className={B} /></tr>
          <tr><td colSpan={2} className={`${B} px-1 text-[10px]`}>GROSS WEIGHT:</td><td className={`${B} px-1 text-[14px] font-semibold`}>{wt(t.gross)}</td><td colSpan={6} className={B} /></tr>
          <tr>
            <td colSpan={2} className={`${B} px-1 text-[10px]`}>TOTAL PKGS: CTNS</td><td className={`${B} px-1 text-[14px] font-semibold`}>{qtyFmt(t.boxes)}</td>
            <td colSpan={4} className={B} /><td colSpan={2} className={`${B} px-1 text-center text-[11px] font-semibold`}>Signature &amp; Date</td>
          </tr>
          <tr className="h-12"><td colSpan={7} className={B} /><td colSpan={2} className={B} /></tr>
          <tr>
            <td colSpan={7} className={`${B} align-top px-1 text-[10px]`}><div>Declaration:</div><div>{inv.declaration}</div></td>
            <td colSpan={2} className={`${B} px-1 text-center text-[11px]`}>{inv.signatory || inv.exporter_name}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Excel (same layout, editable in Excel)
// ---------------------------------------------------------------------------------------------
async function downloadExcel(inv: Row) {
  const ExcelJS = (await import('exceljs')).default;
  const lines = toLines(inv.lines);
  const t = totalsOf(lines, rateOf(inv));
  const r = boxRanges(lines, Number(inv.first_box ?? 1));
  const cur = String(inv.currency ?? 'INR');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Invoice & Packing List', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [6, 13, 46, 20, 12, 12, 12, 13, 17].map((width) => ({ width }));
  const thin = { style: 'thin' as const };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  let row = 1;
  const put = (from: string, to: string, value: string | number, opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right'; numFmt?: string; wrap?: boolean } = {}) => {
    const rf = `${from}${row}`, rt = `${to}${row}`;
    if (rf !== rt) ws.mergeCells(`${rf}:${rt}`);
    const c = ws.getCell(rf);
    c.value = value;
    c.font = { bold: !!opts.bold, size: opts.size ?? 10 };
    c.alignment = { horizontal: opts.align ?? 'left', vertical: 'top', wrapText: opts.wrap ?? true };
    if (opts.numFmt) c.numFmt = opts.numFmt;
    const cols = 'ABCDEFGHI';
    for (let i = cols.indexOf(from); i <= cols.indexOf(to); i++) ws.getCell(`${cols[i]}${row}`).border = box;
  };
  const lines2 = (s: unknown) => String(s ?? '');
  const money2 = '#,##0.00';

  put('A', 'I', 'COMMERCIAL INVOICE & PACKING LIST', { bold: true, size: 13, align: 'center' }); row++;
  const exp = ['EXPORTER', lines2(inv.exporter_name), lines2(inv.exporter_address)].filter(Boolean).join('\n');
  const startExp = row;
  put('E', 'G', `INVOICE NO & DATE\n${lines2(inv.invoice_no)}`); put('H', 'I', `DATE\n${dmy(inv.invoice_date)}`); ws.getRow(row).height = 30; row++;
  put('E', 'G', `GST NO: ${lines2(inv.gst_no)}`, { bold: true, size: 9 }); put('H', 'I', `FSSAI NO: ${lines2(inv.fssai_no)}`, { bold: true, size: 9 }); row++;
  put('E', 'G', `Other reference(s) ${lines2(inv.other_ref)}\nIE CODE: ${lines2(inv.ie_code)}`, { size: 9 }); put('H', 'I', `LUT NO: ${lines2(inv.lut_no)}`, { bold: true, size: 9 }); ws.getRow(row).height = 40; row++;
  ws.mergeCells(`A${startExp}:D${row - 1}`); Object.assign(ws.getCell(`A${startExp}`), { value: exp, alignment: { vertical: 'top', wrapText: true }, border: box, font: { size: 10 } });

  const startCon = row;
  const con = ['CONSIGNEE', lines2(inv.consignee_name), lines2(inv.consignee_address), inv.consignee_phone ? `PH: ${inv.consignee_phone}` : ''].filter(Boolean).join('\n');
  put('E', 'I', `Buyer (if other than consignee)\n${lines2(inv.buyer)}`, { size: 9 }); ws.getRow(row).height = 40; row++;
  put('E', 'I', `Country of origin\n${lines2(inv.country_origin)}`, { size: 9 }); ws.getRow(row).height = 40; row++;
  ws.mergeCells(`A${startCon}:D${row - 1}`); Object.assign(ws.getCell(`A${startCon}`), { value: con, alignment: { vertical: 'top', wrapText: true }, border: box, font: { size: 10 } });

  put('A', 'B', `Pre-carriage by:\n${lines2(inv.pre_carriage)}`); put('C', 'D', `Place of receipt\n${lines2(inv.place_of_receipt)}`);
  put('E', 'I', `Terms of delivery and payment\n${lines2(inv.terms)}`, { size: 9 }); ws.getRow(row).height = 30; row++;
  put('A', 'B', `Port of discharge\n${lines2(inv.port_of_discharge)}`, { bold: true }); put('C', 'D', `Port of loading\n${lines2(inv.port_of_loading)}`, { bold: true }); put('E', 'I', ''); ws.getRow(row).height = 30; row++;
  put('A', 'B', `MARKS & NO'S\n${lines2(inv.marks)}\nNO. OF PACKAGES\n${r.all}`, { bold: true }); put('C', 'D', `Final destination\n${lines2(inv.final_destination)}`, { bold: true });
  put('E', 'I', `CURRENCY IN ${cur}`, { bold: true, size: 9 }); ws.getRow(row).height = 60; row++;

  const heads = ['S.No', 'Box No', 'Descriptions of Goods', 'BRAND', 'Total No. of BOX/CTN/BAG', 'Net Weight Kg', 'Gross Weight Kg', `Unit Price In ${cur}`, `TOTAL PRICE IN ${cur}`];
  heads.forEach((hd, i) => { const c = ws.getCell(row, i + 1); c.value = hd; c.font = { bold: true, size: 9 }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = box; });
  ws.getRow(row).height = 30; row++;
  const firstLine = row;
  lines.forEach((l, i) => {
    const qtyCol = l.basis === 'BOX' ? 'E' : l.basis === 'KG' ? 'F' : null;
    const vals: (string | number | { formula: string; result: number })[] = [
      i + 1, r.labels[i], l.description + (l.basis === 'PCS' ? ` (${num(l.pcs)} PCS)` : ''), l.brand, num(l.boxes), num(l.net_kg), num(l.gross_kg), unitPrice(l, rateOf(inv)),
      qtyCol ? { formula: `${qtyCol}${row}*H${row}`, result: lineAmount(l, rateOf(inv)) } : { formula: `${num(l.pcs)}*H${row}`, result: lineAmount(l, rateOf(inv)) },
    ];
    vals.forEach((v, ci) => {
      const c = ws.getCell(row, ci + 1);
      c.value = v as never;
      c.border = box;
      c.alignment = { horizontal: ci === 2 ? 'left' : ci >= 7 ? 'right' : 'center', vertical: 'bottom', wrapText: ci === 2 || ci === 3 };
      if (ci >= 7) c.numFmt = money2;
      if (ci === 8) c.font = { bold: true };
    });
    row++;
  });
  const lastLine = row - 1;
  for (let k = 0; k < 2; k++) { for (let ci = 1; ci <= 9; ci++) ws.getCell(row, ci).border = box; row++; }

  put('A', 'G', ''); put('H', 'H', 'TOTAL AMOUNT', { bold: true, size: 9, align: 'right' });
  const tot = ws.getCell(`I${row}`);
  tot.value = lines.length ? { formula: `SUM(I${firstLine}:I${lastLine})`, result: t.amount } : 0;
  tot.numFmt = `"${cur} "${money2}`; tot.font = { bold: true, size: 12 }; tot.border = box; tot.alignment = { horizontal: 'right' };
  row++;
  put('A', 'B', 'NET WEIGHT:', { size: 9 }); put('C', 'C', t.net, { bold: true, size: 12, numFmt: money2, align: 'left' }); put('D', 'I', ''); row++;
  put('A', 'B', 'GROSS WEIGHT:', { size: 9 }); put('C', 'C', t.gross, { bold: true, size: 12, numFmt: money2, align: 'left' }); put('D', 'I', ''); row++;
  put('A', 'B', 'TOTAL PKGS: CTNS', { size: 9 }); put('C', 'C', t.boxes, { bold: true, size: 12, align: 'left' }); put('D', 'G', ''); put('H', 'I', 'Signature & Date', { bold: true, align: 'center' }); row++;
  put('A', 'G', ''); put('H', 'I', ''); ws.getRow(row).height = 40; row++;
  put('A', 'G', `Declaration:\n${lines2(inv.declaration)}`, { size: 9 }); put('H', 'I', lines2(inv.signatory || inv.exporter_name), { align: 'center' }); ws.getRow(row).height = 36;

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${String(inv.invoice_no).replace(/[^\w-]+/g, '_')}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Saved-list picker shown at the top of the Exporter / Consignee / Shipment boxes. */
function MasterBar({ kind, title, list, onPick, onDelete, className = '' }: {
  kind: MasterKind; title: string; list?: Row[]; onPick: (m: Row) => void; onDelete: (m: Row) => void; className?: string;
}) {
  const items = (list ?? []).filter((m) => m.kind === kind);
  const [sel, setSel] = useState<number | ''>('');
  const chosen = items.find((m) => m.id === sel);
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <div className="text-sm font-semibold text-ink-900">{title}</div>
      <div className="flex items-center gap-1">
        <select className="input w-64 py-1.5 text-sm" value={sel}
          onChange={(e) => { const m = items.find((x) => x.id === Number(e.target.value)); setSel(m ? m.id : ''); if (m) onPick(m); }}>
          <option value="">{items.length ? `Choose saved ${title.toLowerCase()}…` : `No saved ${title.toLowerCase()} yet`}</option>
          {items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {chosen && <button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" title="Remove from saved list" onClick={() => { onDelete(chosen); setSel(''); }}><X size={15} /></button>}
      </div>
    </div>
  );
}
