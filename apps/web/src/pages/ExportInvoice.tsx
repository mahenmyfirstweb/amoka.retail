/**
 * Export Commercial Invoice & Packing List (exporter team).
 *  List -> New / Edit (header + goods grid, paste from Excel) -> View (A4 sheet in the exporter's format, Print / PDF / Excel).
 *  Box numbers (001 TO 024, 025 TO 035 …) and totals are calculated automatically.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste, Copy, Download, FileSpreadsheet, Lock, Pencil, Plus, Printer, RefreshCw, Save, Ship, Trash2, Unlock, X } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import { type Row } from '../lib/data';
import { dateFmt, isoDate, qtyFmt, round2 } from '../lib/format';
import { BackButton, Badge, Empty, ErrorBox, Field, Loading, PageHeader, useToast } from '../components/ui';

// ---------------------------------------------------------------------------------------------
// Data + calculations
// ---------------------------------------------------------------------------------------------
export type Basis = 'KG' | 'BOX' | 'CTN' | 'BAG' | 'PCS';
/** Prices charged per box / carton / bag use the number of packages on the line. */
export const byPackage = (b: Basis) => b === 'BOX' || b === 'CTN' || b === 'BAG';
export const PER: Record<Basis, string> = { KG: '/kg', BOX: '/box', CTN: '/ctn', BAG: '/bag', PCS: '/pc' };
export interface ExLine {
  description: string; brand: string; boxes: string; net_kg: string; gross_kg: string;
  price: string; basis: Basis; pcs: string; hsn: string;
  product_id?: string;   // linked product (Products master) — selling price comes from / goes back to it
  group?: string;        // "Merge as": lines with the same name print as one row (e.g. DHALL ITEMS)
  stk_pcs?: string;      // sticker pieces used (not printed) -> Sticker Outward for this invoice
  sticker_id?: string;   // which sticker (india_items, category STICKER)
}
const blankLine = (): ExLine => ({ description: '', brand: '', boxes: '', net_kg: '', gross_kg: '', price: '', basis: 'KG', pcs: '', hsn: '' });
export const num = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;

/** Quantity the unit price is multiplied by. */
export const lineQty = (l: ExLine) => (byPackage(l.basis) ? num(l.boxes) : l.basis === 'PCS' ? num(l.pcs) : num(l.net_kg));
/** Unit price in the invoice currency. Prices are typed in INR; rate = INR for 1 unit of the invoice currency. */
export const unitPrice = (l: ExLine, rate = 1) => (rate === 1 ? num(l.price) : round2(num(l.price) / rate));
export const lineAmount = (l: ExLine, rate = 1) => round2(lineQty(l) * unitPrice(l, rate));
const BASIS_LABEL: Record<Basis, string> = { KG: 'per kg (net weight)', BOX: 'per box', CTN: 'per carton', BAG: 'per bag', PCS: 'per piece' };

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

/** A row as printed: merged lines ("Merge as") become one row with summed boxes / weights / amount. */
export interface PLine extends ExLine { box: string; amount: number; unit: number; varieties: string; merged: boolean }
export function printLines(raw: ExLine[], first: number, rate = 1): PLine[] {
  const total = raw.reduce((s, l) => s + Math.max(0, Math.round(num(l.boxes))), 0);
  const width = Math.max(3, String(first + total - 1).length);
  const pad = (n: number) => String(n).padStart(width, '0');
  const label = (rs: [number, number][]) => rs.map(([a, b]) => (a === b ? pad(a) : `${pad(a)} TO ${pad(b)}`)).join(', ');
  const out: (PLine & { _r: [number, number][]; _names: string[]; _brands: string[]; _hsn: string[] })[] = [];
  const byKey = new Map<string, (typeof out)[number]>();
  let cur = first;
  for (const l of raw) {
    const n = Math.max(0, Math.round(num(l.boxes)));
    const range: [number, number] | null = n ? [cur, cur + n - 1] : null;
    cur += n;
    const g = String(l.group ?? '').trim().toUpperCase();
    const amount = lineAmount(l, rate);
    if (!g) { out.push({ ...l, box: range ? label([range]) : '', amount, unit: unitPrice(l, rate), varieties: '', merged: false, _r: [], _names: [], _brands: [], _hsn: [] }); continue; }
    const key = `${g}|${l.basis}`;
    let m = byKey.get(key);
    if (!m) {
      m = { ...l, description: g, brand: '', boxes: '0', net_kg: '0', gross_kg: '0', pcs: '0', hsn: '', box: '', amount: 0, unit: 0, varieties: '', merged: true, _r: [], _names: [], _brands: [], _hsn: [] };
      byKey.set(key, m); out.push(m);
    }
    m.boxes = String(num(m.boxes) + num(l.boxes));
    m.net_kg = String(round2(num(m.net_kg) + num(l.net_kg)));
    m.gross_kg = String(round2(num(m.gross_kg) + num(l.gross_kg)));
    m.pcs = String(num(m.pcs) + num(l.pcs));
    m.amount = round2(m.amount + amount);
    if (range) { const last = m._r[m._r.length - 1]; if (last && last[1] + 1 === range[0]) last[1] = range[1]; else m._r.push(range); }
    if (l.description.trim() && !m._names.includes(l.description.trim())) m._names.push(l.description.trim());
    if (l.brand.trim() && !m._brands.includes(l.brand.trim())) m._brands.push(l.brand.trim());
    if (l.hsn.trim() && !m._hsn.includes(l.hsn.trim())) m._hsn.push(l.hsn.trim());
  }
  return out.map(({ _r, _names, _brands, _hsn, ...p }) => {
    if (!p.merged) return p;
    const q = lineQty(p);
    return { ...p, box: label(_r), varieties: _names.join(', '), brand: _brands.join(', '), hsn: _hsn.join(', '), unit: q ? round2(p.amount / q) : 0 };
  });
}

export function totalsOf(lines: ExLine[], rate = 1) {
  return {
    boxes: lines.reduce((s, l) => s + num(l.boxes), 0),
    net: round2(lines.reduce((s, l) => s + num(l.net_kg), 0)),
    gross: round2(lines.reduce((s, l) => s + num(l.gross_kg), 0)),
    amount: round2(lines.reduce((s, l) => s + lineAmount(l, rate), 0)),
  };
}
export const rateOf = (h: Row | null | undefined) => (String(h?.currency ?? 'INR') === 'INR' ? 1 : Number(h?.exchange_rate) || 1);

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
  EXPORTER: ['exporter_name', 'exporter_address', 'gst_no', 'fssai_no', 'ie_code', 'lut_no', 'invoice_prefix', 'signatory', 'exporter_phone', 'exporter_email', 'bank_name', 'bank_beneficiary', 'bank_account', 'bank_branch_ifsc', 'exporter_logo'],
  CONSIGNEE: ['consignee_name', 'consignee_address', 'consignee_phone', 'buyer', 'consignee_reg_no', 'consignee_logo'],
  SHIPMENT: ['pre_carriage', 'place_of_receipt', 'port_of_loading', 'port_of_discharge', 'final_destination', 'country_origin', 'terms', 'marks', 'declaration', 'dispatch_from', 'deliver_to', 'vessel_voyage', 'freight_term', 'ew_loading', 'ew_discharge', 'ew_destination', 'from_pincode', 'to_pincode', 'trans_distance', 'trans_type', 'trans_mode', 'vehicle_type', 'transporter_name', 'transporter_id'],
} as const;
type MasterKind = keyof typeof MASTER_KEYS;
const masterName = (kind: MasterKind, h: Row) =>
  kind === 'EXPORTER' ? String(h.exporter_name ?? '').trim()
    : kind === 'CONSIGNEE' ? String(h.consignee_name ?? '').trim()
      : [h.port_of_loading, h.port_of_discharge].filter(Boolean).join(' → ') + (h.terms ? ` · ${h.terms}` : '');

export const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', SGD: 'S$', EUR: '€', GBP: '£' };
export const amt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const wt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
export const dmy = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '');

const HEADER_KEYS = [
  'invoice_no', 'invoice_date', 'exporter_name', 'exporter_address', 'gst_no', 'fssai_no', 'ie_code', 'lut_no', 'other_ref',
  'consignee_name', 'consignee_address', 'consignee_phone', 'buyer', 'country_origin', 'pre_carriage', 'place_of_receipt',
  'port_of_loading', 'port_of_discharge', 'final_destination', 'terms', 'currency', 'marks', 'first_box', 'declaration', 'signatory',
  'exchange_rate', 'invoice_prefix', 'exporter_phone', 'exporter_email', 'consignee_reg_no', 'delivery_note', 'dispatch_from', 'deliver_to',
  'vessel_voyage', 'freight_term', 'ew_loading', 'ew_discharge', 'ew_destination', 'bank_name', 'bank_beneficiary', 'bank_account', 'bank_branch_ifsc',
  'exporter_logo', 'consignee_logo', 'export_type', 'shipping_bill_no', 'shipping_bill_date', 'port_code', 'fob_inr', 'from_pincode', 'to_pincode', 'trans_distance', 'trans_type', 'trans_mode', 'vehicle_no', 'vehicle_type',
  'transporter_name', 'transporter_id', 'trans_doc_no', 'trans_doc_date', 'ewb_no', 'ewb_date', 'ewb_valid_upto',
] as const;
// Kept from the last invoice when a new one is started (everything except number, date and goods).
const CARRY_KEYS = HEADER_KEYS.filter((k) => !['invoice_no', 'invoice_date', 'other_ref', 'first_box', 'delivery_note', 'trans_doc_no', 'trans_doc_date', 'ewb_no', 'ewb_date', 'ewb_valid_upto', 'shipping_bill_no', 'shipping_bill_date', 'fob_inr'].includes(k));

const DEFAULTS: Row = {
  country_origin: 'INDIA', pre_carriage: 'BY SEA', place_of_receipt: 'NA', port_of_loading: 'CHENNAI (INMAA)',
  port_of_discharge: 'SINGAPORE (SGSIN)', final_destination: 'SINGAPORE', terms: 'C&F (100% advance payment)', currency: 'INR',
  first_box: 1, export_type: 'WOPAY', freight_term: 'C&F', ew_loading: 'MADURAI', ew_discharge: 'CHENNAI', ew_destination: 'CHENNAI',
  declaration: 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
};


export const toLines = (v: unknown): ExLine[] => (Array.isArray(v) ? v.map((x) => ({ ...blankLine(), ...Object.fromEntries(Object.entries(x as Row).map(([k, val]) => [k, k === 'basis' ? (val || 'KG') : String(val ?? '')])) }) as ExLine) : []);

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
  { key: 'description', label: 'Description of goods *', cls: 'w-full min-w-52' },
  { key: 'brand', label: 'Brand', cls: 'w-28' },
  { key: 'boxes', label: 'Boxes', cls: 'w-16', numeric: true },
  { key: 'net_kg', label: 'Net kg', cls: 'w-20', numeric: true },
  { key: 'gross_kg', label: 'Gross kg', cls: 'w-20', numeric: true },
  { key: 'price', label: 'Unit price', cls: 'w-20', numeric: true },
  { key: 'hsn', label: 'HSN code', cls: 'w-24' },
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
        const { data, error } = await supabase.from('export_invoices').select('*').eq('id', Number(id)).maybeSingle();
        if (error) return setError(errorMessage(error));
        if (!data) return setError('This invoice no longer exists (it was deleted).');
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
  // Products master: selling price / unit / HSN for the goods lines
  /** Lines from earlier invoices (latest first): a product typed once comes back with its brand, HSN, unit and merge name. */
  const pastQ = useQuery({
    queryKey: ['ci-past-lines'],
    queryFn: async () => {
      const rows = ((await supabase.from('export_invoices').select('lines').order('id', { ascending: false }).limit(200)).data ?? []) as Row[];
      const seen = new Map<string, ExLine>();
      for (const r of rows) for (const x of toLines(r.lines)) {
        const k = x.description.trim().toLowerCase();
        if (k && !seen.has(k)) seen.set(k, { ...x, description: x.description.trim() });
      }
      return [...seen.values()];
    },
  });
  const past = pastQ.data ?? [];
  const products = useQuery({
    queryKey: ['india-products-sell'],
    queryFn: async () => ((await supabase.from('india_items').select('id, name, unit, hsn, sell_price, product_id').eq('category', 'GOODS').eq('is_active', true).order('name')).data ?? []) as Row[],
  });
  const stickers = useQuery({
    queryKey: ['india-items-cat', 'STICKER'],
    queryFn: async () => ((await supabase.from('india_items').select('*').eq('category', 'STICKER').order('name')).data ?? []) as Row[],
  });
  /** Sticker for a product name: "TAMARIND 500GM" -> sticker "Tamarind" (weights / brackets ignored, longest match wins). */
  const stickerFor = (desc: string): string => {
    const nz = (x: unknown) => String(x ?? '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\d+(\.\d+)?\s*(gm|gms|g|kg|kgs|ml|ltr|l)\b/g, ' ').replace(/sticker/g, ' ').replace(/[^a-z0-9]/g, '');
    const d = nz(desc);
    if (d.length < 3) return '';
    let best: Row | null = null, bestLen = 0;
    for (const st of stickers.data ?? []) {
      if (st.is_active === false) continue;
      const n2 = nz(st.for_product || st.name);
      if (n2.length >= 3 && (d === n2 || d.startsWith(n2) || n2.startsWith(d)) && n2.length > bestLen) { best = st; bestLen = n2.length; }
    }
    return best ? String(best.id) : '';
  };
  const stickerOf = (l: ExLine) => (l.sticker_id === undefined || l.sticker_id === '' && !num(l.stk_pcs) ? stickerFor(l.description) : l.sticker_id);
  const UNIT_BASIS: Record<string, Basis> = { KG: 'KG', CTN: 'CTN', BAG: 'BAG', BOX: 'BOX', PCS: 'PCS', NOS: 'PCS', PKT: 'PCS' };
  /** Typing / picking a product name fills its selling price (INR), unit basis and HSN. */
  function setDescription(i: number, v: string) {
    const p = (products.data ?? []).find((x) => String(x.name).trim().toLowerCase() === v.trim().toLowerCase());
    const prev = past.find((x) => x.description.toLowerCase() === v.trim().toLowerCase());
    setLines((ls) => ls.map((l0, j) => {
      if (j !== i) return l0;
      // same product as on an earlier invoice: bring back brand, HSN, merge name (and unit / price when not in Products)
      const l = prev ? {
        ...l0, brand: l0.brand || prev.brand, hsn: l0.hsn || prev.hsn, group: l0.group || prev.group, sticker_id: l0.sticker_id || prev.sticker_id || undefined,
        ...(p ? {} : { basis: l0.price ? l0.basis : prev.basis, price: l0.price || prev.price, pcs: l0.pcs || prev.pcs }),
      } : l0;
      if (!p) return { ...l, description: v, product_id: l.product_id && v.trim() ? l.product_id : undefined };
      const fresh = String(p.id) !== l.product_id;
      return {
        ...l, description: v, product_id: String(p.id),
        price: fresh && Number(p.sell_price) ? String(Number(p.sell_price)) : l.price,
        basis: fresh && !p.product_id ? UNIT_BASIS[String(p.unit)] ?? l.basis : l.basis,   // Sales products: keep the line's own basis (per kg etc.)
        hsn: l.hsn || String(p.hsn ?? ''),
      };
    }));
  }
  /** Linked product — also matched by name for lines pasted from Excel. */
  const pidOf = (l: ExLine) => l.product_id || String((products.data ?? []).find((x) => String(x.name).trim().toLowerCase() === l.description.trim().toLowerCase())?.id ?? '');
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
  // "Merge as" names: the ones on this invoice + ones used on earlier invoices
  const groupNames = [...new Set([...lines.map((l) => String(l.group ?? '').trim()), ...past.map((x) => x.group ?? '')].filter(Boolean))].sort();
  const brandNames = [...new Set([...lines.map((l) => l.brand.trim().toUpperCase()), ...past.map((x) => x.brand.trim().toUpperCase())].filter(Boolean))].sort();
  const pastNames = past.filter((x) => !(products.data ?? []).some((p) => String(p.name).trim().toLowerCase() === x.description.toLowerCase()));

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
    const noStk = filled.findIndex((l) => num(l.stk_pcs) > 0 && !stickerOf(l) && !pidOf(l));
    if (noStk >= 0) return setError(`Line ${noStk + 1} (${filled[noStk].description}): pick the product from the list (or choose its sticker) for the ${num(filled[noStk].stk_pcs)} pcs`);
    setSaving(true);
    const rec: Row = {};
    for (const k of HEADER_KEYS) rec[k] = typeof h[k] === 'string' ? (h[k] as string).trim() || null : h[k] ?? null;
    rec.invoice_no = String(h.invoice_no).trim().toUpperCase();
    rec.currency = rec.currency || 'INR';
    rec.export_type = rec.export_type || 'WOPAY'; // shown as "without payment of IGST" when not chosen
    rec.exchange_rate = rec.currency === 'INR' ? 1 : Number(h.exchange_rate) || 0;
    if (rec.exchange_rate <= 0) { setSaving(false); return setError(`Enter the exchange rate (1 ${rec.currency} = ? INR)`); }
    rec.invoice_prefix = prefixFor(h);
    rec.first_box = Number(h.first_box) || 1;
    rec.trans_distance = Number(String(h.trans_distance ?? '').replace(/\D/g, '')) || null;
    rec.lines = filled.map((l) => ({
      description: l.description.trim(), brand: l.brand.trim(), boxes: num(l.boxes), net_kg: num(l.net_kg), gross_kg: num(l.gross_kg),
      price: num(l.price), basis: l.basis, pcs: num(l.pcs), hsn: l.hsn.replace(/\D/g, ''), product_id: Number(pidOf(l)) || null,
      ...(String(l.group ?? '').trim() ? { group: String(l.group).trim().toUpperCase() } : {}),
      ...(num(l.stk_pcs) > 0 ? { stk_pcs: num(l.stk_pcs), sticker_id: Number(stickerOf(l)) || null } : stickerOf(l) ? { sticker_id: Number(stickerOf(l)) } : {}),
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
    qc.invalidateQueries({ queryKey: ['ci-past-lines'] });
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
    // Changed selling prices go back to the Products master (prices on the invoice are in INR)
    const priceChanges = new Map<number, number>();
    for (const l of filled) {
      const p = (products.data ?? []).find((x) => String(x.id) === pidOf(l));
      if (p && num(l.price) > 0 && Math.abs(num(l.price) - Number(p.sell_price)) > 0.0001) priceChanges.set(p.id, num(l.price));
    }
    for (const [pid, price] of priceChanges) await supabase.from('india_items').update({ sell_price: price }).eq('id', pid);
    if (priceChanges.size) { products.refetch(); qc.invalidateQueries({ queryKey: ['india-items-cat'] }); }
    toast('ok', priceChanges.size ? `Invoice saved · selling price updated for ${priceChanges.size} product(s)` : 'Invoice saved');
    // Sticker pcs -> the invoice's Sticker Outward (created / updated / removed to match)
    try {
      const r = await rpc<Row>('india_sync_invoice_stickers', { p_invoice: res.data.id });
      if (r?.doc_no) toast('ok', `Outward ${r.doc_no}: ${qtyFmt(Number(r.pcs))} product pcs · ${qtyFmt(Number(r.stickers ?? 0))} stickers`);
      const short = (r?.short ?? []) as Row[];
      if (short.length) toast('err', `Short in India stock (saved anyway, outward only what is in stock): ${short.map((x) => `${x.name} ${qtyFmt(Number(x.asked))} asked, ${qtyFmt(Number(x.available))} in stock`).join(' · ')}`);
      for (const k of ['india-balance', 'india-items-cat', 'india-releases', 'india-ledger']) qc.invalidateQueries({ queryKey: [k] });
    } catch (e) {
      toast('err', `Invoice saved, but the sticker outward was not updated: ${errorMessage(e)}`);
    }
    if (view) nav(`/export-invoices/${res.data.id}`, { replace: true });
    else if (!id) nav(`/export-invoices/${res.data.id}/edit`, { replace: true });
  }

  if (!h) return error ? <div className="mx-auto max-w-3xl"><ErrorBox error={error} /><Link className="btn-secondary mt-3" to="/export-invoices">Back to invoices</Link></div> : <Loading />;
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
    <div className="w-full">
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
            <LogoField label="Exporter logo" value={h.exporter_logo as string} onChange={(v) => set('exporter_logo', v)} className="md:col-span-2" />
            {area('exporter_address', 'Address', 3, 'md:col-span-2')}
            {text('gst_no', 'GST no')}
            {text('fssai_no', 'FSSAI no')}
            {text('ie_code', 'IE code')}
            {text('lut_no', 'LUT no')}
            <Field label="Invoice no prefix" hint={`Numbers: ${prefix}${finYear(String(h.invoice_date ?? isoDate()))}/1, /2 …`}>
              <input className="input" value={(h.invoice_prefix as string) ?? ''} placeholder={prefix} onChange={(e) => set('invoice_prefix', e.target.value.toUpperCase().replace(/\s/g, ''))} />
            </Field>
            {text('signatory', 'Signed for (name under signature)')}
            {text('exporter_phone', 'Phone')}
            {text('exporter_email', 'Email')}
            <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-ink-400 md:col-span-2">Bank account (printed on the E-way bill invoice)</div>
            {text('bank_name', 'Bank name')}
            {text('bank_beneficiary', 'Beneficiary name')}
            {text('bank_account', 'A/C no')}
            {text('bank_branch_ifsc', 'Branch & IFSC code')}
          </div>
          <div className="card grid gap-4 p-5 md:grid-cols-2">
            <MasterBar kind="CONSIGNEE" title="Consignee" list={masters.data} onPick={pickMaster} onDelete={deleteMaster} className="md:col-span-2" />
            {text('consignee_name', 'Consignee name', 'md:col-span-2')}
            <LogoField label="Consignee logo" value={h.consignee_logo as string} onChange={(v) => set('consignee_logo', v)} className="md:col-span-2" />
            {area('consignee_address', 'Address', 3, 'md:col-span-2')}
            {text('consignee_phone', 'Phone')}
            {text('buyer', 'Buyer (if other than consignee)')}
            {text('consignee_reg_no', 'Co. Regn. no (UEN)')}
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

        <div className="card grid gap-4 p-5 md:grid-cols-5">
          <div className="md:col-span-5">
            <div className="text-sm font-semibold text-ink-900">Shipping bill (for GST — GSTR-1 table 6A & export refund)</div>
            <div className="text-xs text-ink-400">Add when the shipping bill is issued by customs. Leave empty until then.</div>
          </div>
          <Field label="Export type">
            <select className="input" value={(h.export_type as string) ?? 'WOPAY'} onChange={(e) => set('export_type', e.target.value)}>
              <option value="WOPAY">Under LUT — without IGST</option><option value="WPAY">With payment of IGST</option>
            </select>
          </Field>
          {text('shipping_bill_no', 'Shipping bill no')}
          <Field label="Shipping bill date"><input type="date" className="input" value={(h.shipping_bill_date as string) ?? ''} onChange={(e) => set('shipping_bill_date', e.target.value || null)} /></Field>
          <Field label="Port code" hint="e.g. INMAA1 (Chennai sea)"><input className="input uppercase" value={(h.port_code as string) ?? ''} onChange={(e) => set('port_code', e.target.value.toUpperCase())} /></Field>
          <Field label="FOB value ₹ (optional)" hint="Empty = invoice value"><input className="input" inputMode="decimal" value={(h.fob_inr as string) ?? ''} onChange={(e) => set('fob_inr', e.target.value.replace(/[^0-9.]/g, '') || null)} /></Field>
        </div>


        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 text-ink-500"><ClipboardPaste size={16} /> Type or pick a product in Description — its selling price, unit and HSN come from Products (a changed price is saved back to the product). Paste from Excel: <b>Description, Brand, Boxes, Net kg, Gross kg, Unit price, HSN</b>.</span>
            <div className="flex gap-2">
              <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blankLine()])}><Plus size={14} /> Row</button>
              <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, ...Array.from({ length: 5 }, blankLine)])}><Plus size={14} /> 5 rows</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <datalist id="ci-brands">{brandNames.map((b) => <option key={b} value={b} />)}</datalist>
            <datalist id="ci-groups">{groupNames.map((g) => <option key={g} value={g} />)}</datalist>
            <datalist id="ci-products">
              {(products.data ?? []).map((p) => <option key={p.id} value={p.name}>{Number(p.sell_price) ? `₹ ${Number(p.sell_price)} / ${p.unit}` : p.unit}</option>)}
              {pastNames.map((x) => <option key={`p-${x.description}`} value={x.description}>{[x.brand, x.hsn && `HSN ${x.hsn}`, 'earlier invoice'].filter(Boolean).join(' · ')}</option>)}
            </datalist>
            <table className="table w-full [&_td]:px-1 [&_th]:px-1.5">
              <thead>
                <tr>
                  <th className="w-8">#</th><th className="w-24 whitespace-nowrap">Box no</th>
                  {GRID.map((c) => <Fragment key={c.key}><th className={c.numeric ? 'num' : ''}>{c.key === 'price' ? 'Unit price (INR)' : c.label}</th>{c.key === 'description' && <th title="Lines with the same name print as one row on the invoice and packing list">Print together as<div className="text-[10px] font-normal normal-case text-ink-400">same name = one row · empty = own row</div></th>}</Fragment>)}
                  <th className="num" title="Not printed. Used for the Sticker Outward of this invoice.">Product pcs<div className="text-[10px] font-normal normal-case text-ink-400">optional · not printed</div></th>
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
                      <Fragment key={c.key}>
                      <td className="px-1 py-1">
                        <input className={`input py-1.5 ${c.cls} ${c.numeric ? 'num' : ''}`} inputMode={c.numeric ? 'decimal' : undefined}
                          value={l[c.key] ?? ''} list={c.key === 'description' ? 'ci-products' : c.key === 'brand' ? 'ci-brands' : undefined}
                          onChange={(e) => (c.key === 'description' ? setDescription(i, e.target.value) : setCell(i, c.key, e.target.value))} onPaste={(e) => onPaste(e, i, ci)} />
                      </td>
                      {c.key === 'description' && (
                        <td className="px-1 py-1">
                          <input className="input w-32 py-1.5 uppercase" list="ci-groups" placeholder="e.g. DAL ITEMS" value={l.group ?? ''}
                            title="Pick or type a name: lines with the same name print as one row (varieties listed under it)"
                            onChange={(e) => setCell(i, 'group', e.target.value.toUpperCase())} />
                        </td>
                      )}
                      </Fragment>
                    ))}
                    <td className="px-1 py-1 align-top">
                      <input className="input num w-24 py-1.5" inputMode="numeric" placeholder="pcs" value={l.stk_pcs ?? ''} onChange={(e) => setCell(i, 'stk_pcs', e.target.value.replace(/[^0-9]/g, ''))} />
                      {num(l.stk_pcs) > 0 && !pidOf(l) && <div className="mt-1 w-24 text-[10px] leading-tight text-amber-700" title="Pick the product name from the list so the pcs go out of India stock and to Singapore">Not a listed product</div>}
                      {num(l.stk_pcs) > 0 && (
                        <select className={`input mt-1 w-24 px-1 py-1 text-[11px] ${stickerOf(l) ? '' : 'border-rose-400 text-rose-700'}`} title="Sticker used for this line" value={stickerOf(l)} onChange={(e) => setCell(i, 'sticker_id', e.target.value)}>
                          <option value="">Choose sticker…</option>
                          {(stickers.data ?? []).filter((x) => x.is_active !== false || String(x.id) === stickerOf(l)).map((x) => <option key={x.id} value={x.id}>{x.for_product || x.name}{x.size ? ` · ${x.size}` : ''}</option>)}
                        </select>
                      )}
                    </td>
                    <td className="px-1 py-1">
                      <div className="flex items-center gap-1">
                        <select className="input w-24 py-1.5" value={l.basis} onChange={(e) => setCell(i, 'basis', e.target.value)} title={BASIS_LABEL[l.basis]}>
                          <option value="KG">per kg</option><option value="BOX">per box</option><option value="CTN">per ctn</option><option value="BAG">per bag</option><option value="PCS">per pc</option>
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
                  <td colSpan={5} className="text-right">Totals</td>
                  <td className="num">{qtyFmt(t.boxes)}</td>
                  <td className="num">{wt(t.net)}</td>
                  <td className="num">{wt(t.gross)}</td>
                  <td colSpan={2} />
                  <td className="num">{(() => { const sp = filled.reduce((a, l) => a + num(l.stk_pcs), 0); return sp ? qtyFmt(sp) : ''; })()}</td>
                  <td colSpan={foreign ? 2 : 1} />
                  <td className="num whitespace-nowrap">{h.currency} {amt(t.amount)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 p-3">
            <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blankLine()])}><Plus size={14} /> Row</button>
            <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, ...Array.from({ length: 5 }, blankLine)])}><Plus size={14} /> 5 rows</button>
            <span className="mr-auto text-xs text-ink-400">Save = keep editing · Save &amp; view = open the invoice &amp; packing list to print</span>
            <button className="btn-secondary" disabled={saving} onClick={() => save(false)}><Save size={15} /> Save</button>
            <button className="btn-gold" disabled={saving} onClick={() => save(true)}><Printer size={15} /> {saving ? 'Saving…' : 'Save & view'}</button>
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
  const [pdfBusy, setPdfBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [withHsn, setWithHsn] = useState(() => localStorage.getItem('ci-print-hsn') === '1');
  const [sending, setSending] = useState(false);
  const intake = useQuery({
    queryKey: ['export-invoice-intake', id],
    queryFn: async () => ((await supabase.from('stock_intakes').select('id, intake_no, status').eq('export_invoice_id', Number(id)).order('id', { ascending: false }).limit(1).maybeSingle()).data ?? null) as Row | null,
  });
  const { data: inv, isLoading, error } = useQuery({
    queryKey: ['export-invoice', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('export_invoices').select('*').eq('id', Number(id)).maybeSingle();
      if (error) throw new Error(errorMessage(error));
      if (!data) throw new Error('This invoice no longer exists (it was deleted).');
      return data as Row;
    },
  });
  if (isLoading) return <Loading />;
  if (error || !inv) return <div className="mx-auto max-w-3xl"><ErrorBox error={error ?? 'Not found'} /><Link className="btn-secondary mt-3" to="/export-invoices">Back to invoices</Link></div>;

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
  async function printPdf() {
    setPrinting(true);
    try {
      const { printExportInvoicePdf } = await import('./exportInvoicePdf');
      await printExportInvoicePdf({ ...inv!, _hsn: withHsn }, 'CI');
    } catch (e) {
      toast('err', `Could not print: ${(e as Error).message}`);
    } finally {
      setPrinting(false);
    }
  }
  async function pdf() {
    setPdfBusy(true);
    try {
      const { downloadExportInvoicePdf } = await import('./exportInvoicePdf');
      await downloadExportInvoicePdf({ ...inv!, _hsn: withHsn }, 'CI');
    } catch (e) {
      toast('err', `Could not create the PDF: ${(e as Error).message}`);
    } finally {
      setPdfBusy(false);
    }
  }
  /** Invoice -> Stock Intake for SG Star Lucents (SG products, pcs, cost per pc in SGD). Re-sending updates it until it is approved. */
  async function sendToSg() {
    const ls = toLines(inv!.lines).filter((l) => l.product_id && num(l.stk_pcs) > 0);
    if (!ls.length) return toast('err', 'No line has a product from the list with Product pcs — edit the invoice and enter the Product pcs first');
    const cur = String(inv!.currency ?? 'INR');
    let sgd = cur === 'SGD' ? Number(inv!.exchange_rate) || 0 : 0;   // INR for 1 SGD
    if (!sgd) {
      const ans = prompt('Exchange rate for the Singapore cost — 1 SGD = how many INR?', localStorage.getItem('ci-sgd-inr') ?? '');
      if (ans === null) return;
      sgd = num(ans);
      if (!(sgd > 0)) return toast('err', 'Enter the INR value of 1 SGD');
      localStorage.setItem('ci-sgd-inr', String(sgd));
    }
    const pcs = ls.reduce((a, l) => a + num(l.stk_pcs), 0);
    if (!confirm(`Send ${inv!.invoice_no} to SG Star Lucents as a stock intake?\n\n${ls.length} line(s), ${qtyFmt(pcs)} pcs · 1 SGD = ${sgd} INR\n\nSingapore approves the intake when the container arrives — then the stock goes in.`)) return;
    setSending(true);
    try {
      const r = await rpc<Row>('send_invoice_to_sg', { p: { invoice_id: inv!.id, lines: ls.map((l) => ({ item_id: Number(l.product_id), qty: num(l.stk_pcs), amount_sgd: round2(lineAmount(l, 1) / sgd) })) } });
      toast('ok', `Stock intake ${r.intake_no} sent to SG Star Lucents`);
      intake.refetch();
      qc.invalidateQueries({ queryKey: ['stock-intakes'] });
    } catch (e) {
      toast('err', errorMessage(e));
    } finally {
      setSending(false);
    }
  }
  async function excel() {
    try { await downloadExcel(inv!); } catch (e) { toast('err', (e as Error).message); }
  }
  const final = inv.status === 'FINAL';

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-semibold text-ink-900"><BackButton fallback="/export-invoices" />{inv.invoice_no} <Badge color={final ? 'green' : 'gray'}>{final ? 'Final' : 'Draft'}</Badge></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {!final && <button className="btn-secondary" onClick={() => nav(`/export-invoices/${inv.id}/edit`, { replace: true })}><Pencil size={15} /> Edit</button>}
          <button className="btn-secondary" onClick={() => nav(`/export-invoices/new?copy=${inv.id}`)}><Copy size={15} /> Copy as new</button>
          {final
            ? <button className="btn-secondary" onClick={() => setStatus('DRAFT')}><Unlock size={15} /> Reopen</button>
            : <button className="btn-secondary" onClick={() => setStatus('FINAL')}><Lock size={15} /> Mark final</button>}
          {!final && <button className="btn-ghost text-rose-600" onClick={remove}><Trash2 size={15} /></button>}
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 text-sm font-medium text-ink-700" title="Show the HSN code column on the invoice & packing list">
            <input type="checkbox" checked={withHsn} onChange={(e) => { setWithHsn(e.target.checked); localStorage.setItem('ci-print-hsn', e.target.checked ? '1' : '0'); }} /> With HSN code
          </label>
          <button className="btn-secondary" onClick={excel}><FileSpreadsheet size={15} /> Excel</button>
          <button className="btn-secondary" disabled={printing} onClick={printPdf}><Printer size={15} /> {printing ? 'Preparing…' : 'Print'}</button>
          <button className="btn-gold" disabled={pdfBusy} onClick={pdf}><Download size={15} /> {pdfBusy ? 'Preparing PDF…' : 'Download PDF'}</button>
        </div>
      </div>
      <div className="no-print mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm">
        <Ship size={16} className="text-gold-700" />
        {intake.data?.status === 'APPROVED'
          ? <span>Received in SG Star Lucents — stock intake <b>{intake.data.intake_no}</b> approved.</span>
          : intake.data && intake.data.status !== 'REJECTED'
            ? <span>Sent to SG Star Lucents as stock intake <b>{intake.data.intake_no}</b> ({String(intake.data.status).toLowerCase()}). Changed the pcs? Send again to update it.</span>
            : <span className="text-ink-500">Not sent to Singapore yet.</span>}
        {intake.data?.status !== 'APPROVED' && <button className="btn-secondary ml-auto py-1.5" disabled={sending} onClick={sendToSg}><Ship size={15} /> {sending ? 'Sending…' : intake.data && intake.data.status !== 'REJECTED' ? 'Send again' : 'Send to SG Star Lucents'}</button>}
      </div>
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-3">
        <Link to={`/eway-invoices/${inv.id}`} className="text-sm font-medium text-gold-700 hover:underline">Open the E-way Bill Invoice for this invoice →</Link>
        <p className="text-xs text-ink-400"><b>Download PDF</b> saves an A4 PDF file — open it and print any time.</p>
      </div>
      <div className="card print-area overflow-x-auto bg-white p-4 print:overflow-visible">
        <ExportInvoiceSheet inv={{ ...inv, _hsn: withHsn }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Amount in words (Indian system for INR: lakh / crore)
// ---------------------------------------------------------------------------------------------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function upTo999(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const tail = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ''}`;
  return [h ? `${ONES[h]} Hundred` : '', tail].filter(Boolean).join(' ');
}
function intWords(n: number, indian: boolean): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const units: [number, string][] = indian
    ? [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand']]
    : [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']];
  for (const [size, name] of units) {
    if (n >= size) {
      const q = Math.floor(n / size);
      parts.push(`${indian && size === 1e7 ? intWords(q, true) : upTo999(q)} ${name}`);
      n %= size;
    }
  }
  if (n) parts.push(upTo999(n));
  return parts.join(' ');
}
const MONEY_NAMES: Record<string, [string, string]> = {
  INR: ['Indian Rupees', 'Paise'], SGD: ['Singapore Dollars', 'Cents'], USD: ['US Dollars', 'Cents'], EUR: ['Euros', 'Cents'], GBP: ['Pounds Sterling', 'Pence'],
};
export function amountInWords(amount: number, cur: string) {
  const [main, sub] = MONEY_NAMES[cur] ?? [cur, 'Cents'];
  const whole = Math.floor(Math.round(amount * 100) / 100);
  const cents = Math.round((amount - whole) * 100);
  const indian = cur === 'INR';
  return `${main} ${intWords(whole, indian)}${cents ? ` and ${sub} ${intWords(cents, indian)}` : ''} Only`;
}

/** The document itself: A4 portrait commercial invoice & packing list. */
export function ExportInvoiceSheet({ inv }: { inv: Row }) {
  const lines = useMemo(() => toLines(inv.lines), [inv.lines]);
  const rate = rateOf(inv);
  const t = totalsOf(lines, rate);
  const r = boxRanges(lines, Number(inv.first_box ?? 1));
  const cur = String(inv.currency ?? 'INR');
  const multi = (s: unknown) => String(s ?? '').split('\n').filter((x) => x.trim()).map((x, i) => <div key={i}>{x}</div>);
  // Label + value box used across the header.
  const F = ({ label, children, className = '' }: { label: string; children?: React.ReactNode; className?: string }) => (
    <div className={`ci-box ${className}`}>
      <div className="ci-label">{label}</div>
      <div className="ci-value">{children || ' '}</div>
    </div>
  );
  const hsn = !!inv._hsn; // optional HSN code column
  const fill = Math.max(0, 6 - lines.length); // keep the goods table a sensible height on short invoices

  return (
    <div className="export-sheet">
      <style>{`
        .export-sheet { width: 190mm; margin: 0 auto; color: #000; background: #fff; font-family: 'Inter', Arial, sans-serif; font-size: 8.3pt; line-height: 1.3; font-weight: 400; -webkit-font-smoothing: antialiased; }
        .export-sheet * { box-sizing: border-box; }
        .ci-title { border: 1px solid #000; text-align: center; font-weight: 700; font-size: 12.5pt; letter-spacing: 1px; padding: 6px 0; background: #f0f0f0; }
        .ci-grid { display: grid; grid-template-columns: 52% 48%; border-left: 1px solid #000; border-right: 1px solid #000; }
        .ci-col { display: grid; align-content: stretch; }
        .ci-col + .ci-col { border-left: 1px solid #000; }
        .ci-row { display: grid; border-bottom: 1px solid #000; }
        .ci-row.two { grid-template-columns: 1fr 1fr; }
        .ci-row.two > .ci-box + .ci-box { border-left: 1px solid #000; }
        .ci-box { padding: 2px 5px 3px; min-height: 8mm; position: relative; }
        .ci-haslogo { padding-right: 19mm; }
        .ci-logo { position: absolute; top: 3px; right: 5px; height: 15mm; width: auto; }
        .ci-label { font-size: 6.6pt; font-weight: 600; text-transform: uppercase; color: #555; letter-spacing: .5px; margin-bottom: 1px; }
        .ci-value { font-size: 8.3pt; font-weight: 400; }
        .ci-party .ci-value > div:first-of-type { font-weight: 600; font-size: 9.5pt; }
        .ci-strong { font-weight: 600; }
        table.ci-goods { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .ci-goods th, .ci-goods td { border: 1px solid #000; padding: 2px 4px; vertical-align: top; }
        .ci-goods th { background: #f0f0f0; font-size: 6.8pt; font-weight: 600; letter-spacing: .3px; text-transform: uppercase; text-align: center; vertical-align: middle; line-height: 1.2; }
        .ci-goods td.c { text-align: center; }
        .ci-goods td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .ci-goods tr.blank td { height: 6mm; border-top: none; border-bottom: none; }
        .ci-goods tr.ci-total td { font-weight: 600; background: #f0f0f0; border-top: 1.5px solid #000; }
        .ci-goods tr { page-break-inside: avoid; }
        .ci-goods.ci-hsn td { font-size: 7.8pt; padding: 2px 3px; }
        .ci-goods.ci-hsn th { padding: 2px 2px; }
        .ci-sub { font-size: 7pt; color: #444; }
        .ci-sum { display: grid; grid-template-columns: 1fr 62mm; border: 1px solid #000; border-top: none; page-break-inside: avoid; }
        .ci-sum > div + div { border-left: 1px solid #000; }
        .ci-kv { display: grid; grid-template-columns: 30mm 1fr; padding: 2px 5px; }
        .ci-kv b { font-weight: 600; }
        .ci-foot { display: grid; grid-template-columns: 1fr 62mm; border: 1px solid #000; border-top: none; page-break-inside: avoid; }
        .ci-foot > div + div { border-left: 1px solid #000; }
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          .export-sheet { width: 100%; }
          .export-sheet .ci-title, .export-sheet th, .export-sheet .ci-total td { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <div className="ci-title">TAX INVOICE &amp; PACKING LIST</div>

      {/* Exporter / consignee / shipment (left)  —  invoice details (right) */}
      <div className="ci-grid">
        <div className="ci-col">
          <div className="ci-row">
            <F label="Exporter" className={`ci-party${inv.exporter_logo ? ' ci-haslogo' : ''}`}>
              {inv.exporter_logo && <img className="ci-logo" src={String(inv.exporter_logo)} alt="" />}
              <div>{inv.exporter_name}</div>
              {multi(inv.exporter_address)}
            </F>
          </div>
          <div className="ci-row">
            <F label="Consignee" className={`ci-party${inv.consignee_logo ? ' ci-haslogo' : ''}`}>
              {inv.consignee_logo && <img className="ci-logo" src={String(inv.consignee_logo)} alt="" />}
              <div>{inv.consignee_name}</div>
              {multi(inv.consignee_address)}
              {inv.consignee_phone && <div>Ph: {inv.consignee_phone}</div>}
            </F>
          </div>
          <div className="ci-row two"><F label="Pre-carriage by">{inv.pre_carriage}</F><F label="Place of receipt">{inv.place_of_receipt}</F></div>
          <div className="ci-row two"><F label="Port of loading"><span className="ci-strong">{inv.port_of_loading}</span></F><F label="Port of discharge"><span className="ci-strong">{inv.port_of_discharge}</span></F></div>
          <div className="ci-row two"><F label="Final destination"><span className="ci-strong">{inv.final_destination}</span></F><F label="Country of origin of goods"><span className="ci-strong">{inv.country_origin}</span></F></div>
        </div>
        <div className="ci-col">
          <div className="ci-row two"><F label="Invoice no."><span className="ci-strong" style={{ fontSize: '10pt' }}>{inv.invoice_no}</span></F><F label="Invoice date"><span className="ci-strong" style={{ fontSize: '10pt' }}>{dmy(inv.invoice_date)}</span></F></div>
          <div className="ci-row two"><F label="GST no.">{inv.gst_no}</F><F label="FSSAI no.">{inv.fssai_no}</F></div>
          <div className="ci-row two"><F label="IE code">{inv.ie_code}</F><F label="LUT no.">{inv.lut_no}</F></div>
          <div className="ci-row"><F label="Other reference(s)">{inv.other_ref}</F></div>
          <div className="ci-row"><F label="Buyer (if other than consignee)">{inv.buyer}</F></div>
          <div className="ci-row"><F label="Terms of delivery and payment">{inv.terms}</F></div>
          <div className="ci-row two">
            <F label="Currency"><span className="ci-strong">{cur}</span>{cur !== 'INR' && <div className="ci-sub">1 {cur} = {Number(inv.exchange_rate)} INR</div>}</F>
            <F label="Marks & Nos">{inv.marks}</F>
          </div>
          <div className="ci-row"><F label="No. & kind of packages"><span className="ci-strong">{qtyFmt(t.boxes)} packages</span> ({r.all})</F></div>
        </div>
      </div>

      {/* Goods */}
      <table className={`ci-goods${hsn ? ' ci-hsn' : ''}`}>
        <colgroup>
          {(hsn ? [4, 9.5, 24, 8.5, 7.5, 6, 8, 8, 11, 13.5] : [4.5, 11, 26, 10, 6.5, 8.5, 8.5, 12, 13]).map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}
        </colgroup>
        <thead>
          <tr>
            <th>S.No</th><th>Box No.</th><th>Description of goods</th><th>Brand</th>{hsn && <th>HSN code</th>}<th>Box / Ctn / Bag</th>
            <th>Net wt (kg)</th><th>Gross wt (kg)</th><th>Unit price ({cur})</th><th>Amount ({cur})</th>
          </tr>
        </thead>
        <tbody>
          {printLines(lines, Number(inv.first_box ?? 1), rate).map((l, i) => (
            <tr key={i}>
              <td className="c">{i + 1}</td>
              <td className="c">{l.box}</td>
              <td>{l.description}{l.varieties && <div className="ci-sub">{l.varieties}</div>}</td>
              <td className="c">{l.brand}</td>
              {hsn && <td className="c">{l.hsn}</td>}
              <td className="n">{qtyFmt(num(l.boxes))}</td>
              <td className="n">{wt(num(l.net_kg))}</td>
              <td className="n">{wt(num(l.gross_kg))}</td>
              <td className="n">
                <div>{amt(l.unit)}</div>
                <div className="ci-sub">{PER[l.basis]}{l.basis === 'PCS' && ` × ${qtyFmt(num(l.pcs))} pcs`}</div>
              </td>
              <td className="n">{amt(l.amount)}</td>
            </tr>
          ))}
          {Array.from({ length: fill }).map((_, i) => (
            <tr key={`b${i}`} className="blank">{Array.from({ length: hsn ? 10 : 9 }).map((__, j) => <td key={j} />)}</tr>
          ))}
          <tr className="ci-total">
            <td colSpan={hsn ? 5 : 4} style={{ textAlign: 'right' }}>TOTAL</td>
            <td className="n">{qtyFmt(t.boxes)}</td>
            <td className="n">{wt(t.net)}</td>
            <td className="n">{wt(t.gross)}</td>
            <td />
            <td className="n">{amt(t.amount)}</td>
          </tr>
        </tbody>
      </table>

      {/* Totals summary */}
      <div className="ci-sum">
        <div style={{ padding: '4px 5px' }}>
          <div className="ci-label">Amount chargeable (in words)</div>
          <div className="ci-strong" style={{ marginTop: 2 }}>{amountInWords(t.amount, cur)}</div>
          <div className="ci-label" style={{ marginTop: 6 }}>Declaration</div>
          <div>{inv.declaration}</div>
        </div>
        <div style={{ padding: '3px 0' }}>
          <div className="ci-kv"><span>Total packages</span><b>{qtyFmt(t.boxes)} CTNS</b></div>
          <div className="ci-kv"><span>Net weight</span><b>{wt(t.net)} KG</b></div>
          <div className="ci-kv"><span>Gross weight</span><b>{wt(t.gross)} KG</b></div>
          <div className="ci-kv" style={{ borderTop: '1px solid #000', marginTop: 2, paddingTop: 4 }}><span className="ci-strong">Total amount</span><b style={{ fontSize: '10.5pt' }}>{cur} {amt(t.amount)}</b></div>
        </div>
      </div>

      {/* Place / date + signature */}
      <div className="ci-foot">
        <div style={{ padding: '4px 5px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
          <div><span className="ci-label">Place: </span>{inv.ew_loading || inv.port_of_loading}</div>
          <div><span className="ci-label">Date: </span>{dmy(inv.invoice_date)}</div>
        </div>
        <div style={{ padding: '4px 5px', display: 'flex', flexDirection: 'column', minHeight: '22mm' }}>
          <div className="ci-strong" style={{ textAlign: 'right' }}>For {inv.signatory || inv.exporter_name}</div>
          <div style={{ flex: 1 }} />
          <div style={{ borderTop: '1px solid #000', paddingTop: 2, textAlign: 'center' }}>Authorised Signatory</div>
        </div>
      </div>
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

  put('A', 'I', 'TAX INVOICE & PACKING LIST', { bold: true, size: 13, align: 'center' }); row++;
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
  printLines(lines, Number(inv.first_box ?? 1), rateOf(inv)).forEach((l, i) => {
    const qtyCol = byPackage(l.basis) ? 'E' : l.basis === 'KG' ? 'F' : null;
    const vals: (string | number | { formula: string; result: number })[] = [
      i + 1, l.box, l.description + (l.varieties ? `\n${l.varieties}` : '') + (l.basis === 'PCS' ? ` (${num(l.pcs)} PCS)` : ''), l.brand, num(l.boxes), num(l.net_kg), num(l.gross_kg), l.unit,
      l.merged ? l.amount : qtyCol ? { formula: `${qtyCol}${row}*H${row}`, result: l.amount } : { formula: `${num(l.pcs)}*H${row}`, result: l.amount },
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

// ---------------------------------------------------------------------------------------------
// E-way bill invoice ("COMMERCIAL INVOICE (Original)") – same data, domestic movement layout with bank details
// ---------------------------------------------------------------------------------------------
export const EW_UNIT: Record<Basis, string> = { KG: 'KGS', BOX: 'BOXES', CTN: 'CTNS', BAG: 'BAGS', PCS: 'PCS' };
export const ewQty = (l: ExLine) => (byPackage(l.basis) ? num(l.boxes) : l.basis === 'PCS' ? num(l.pcs) : num(l.net_kg));

export function EwayInvoiceSheet({ inv }: { inv: Row }) {
  const lines = useMemo(() => toLines(inv.lines), [inv.lines]);
  const rate = rateOf(inv);
  const t = totalsOf(lines, rate);
  const cur = String(inv.currency ?? 'INR');
  const sym = SYMBOL[cur] ?? cur;
  const money = (n: number) => `${sym} ${amt(n)}`;
  const fy = (() => { const [a, b] = finYear(String(inv.invoice_date ?? isoDate())).split('-'); return `20${a}-${b}`; })();
  const multi = (s: unknown) => String(s ?? '').split('\n').filter((x) => x.trim()).map((x, i) => <div key={i}>{x}</div>);
  const fill = Math.max(0, 16 - lines.length);
  const L = ({ children }: { children: React.ReactNode }) => <div className="ew-label">{children}</div>;

  return (
    <div className="eway-sheet">
      <style>{`
        .eway-sheet { width: 190mm; margin: 0 auto; color: #000; background: #fff; font-family: 'Inter', Arial, sans-serif; font-size: 8.3pt; line-height: 1.3; font-weight: 400; -webkit-font-smoothing: antialiased; }
        .eway-sheet * { box-sizing: border-box; }
        .eway-sheet table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .eway-sheet td, .eway-sheet th { border: 1px solid #000; padding: 2px 5px; vertical-align: top; }
        .ew-title { text-align: center; font-weight: 700; font-size: 12.5pt; letter-spacing: 1px; padding: 6px 0 !important; background: #f0f0f0; }
        .ew-label { font-weight: 600; font-size: 6.6pt; text-transform: uppercase; color: #555; letter-spacing: .5px; }
        .ew-stack { padding: 0 !important; }
        .ew-stack > div { padding: 2px 5px 3px; }
        .ew-stack > div + div { border-top: 1px solid #000; }
        .ew-name { font-weight: 600; font-size: 9.5pt; }
        .ew-logo { float: right; height: 15mm; width: auto; margin: 1px 0 2px 6px; }
        .ew-b { font-weight: 600; }
        .ew-goods th { background: #f0f0f0; font-size: 6.8pt; font-weight: 600; letter-spacing: .3px; text-transform: uppercase; text-align: center; padding: 4px; }
        .ew-goods td.c { text-align: center; }
        .ew-goods td.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .ew-goods tr.blank td { height: 4.5mm; border-top: none; border-bottom: none; }
        .eway-sheet tr { page-break-inside: avoid; }
        .ew-goods tr { page-break-inside: avoid; }
        .ew-tot td { font-size: 10pt; }
        .ew-bank td { border: none; padding: 1px 5px; }
        .ew-nobt { border-top: none !important; }
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          .eway-sheet { width: 100%; }
          .ew-title, .ew-goods th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      {/* Header */}
      <table>
        <colgroup><col style={{ width: '19%' }} /><col style={{ width: '19%' }} /><col style={{ width: '34%' }} /><col style={{ width: '28%' }} /></colgroup>
        <tbody>
          <tr><td colSpan={4} className="ew-title">TAX INVOICE (Original)</td></tr>
          <tr>
            <td colSpan={2}>
              {inv.exporter_logo && <img className="ew-logo" src={String(inv.exporter_logo)} alt="" />}
              <L>Invoice From</L>
              <div className="ew-name">{inv.exporter_name}</div>
              {multi(inv.exporter_address)}
              {(inv.exporter_phone || inv.exporter_email) && (
                <div style={{ fontSize: '7.5pt' }}>{[inv.exporter_phone && `Phone No: ${inv.exporter_phone}`, inv.exporter_email && `Email: ${inv.exporter_email}`].filter(Boolean).join(', ')}</div>
              )}
            </td>
            <td className="ew-stack">
              <div><L>Invoice Number</L><div className="ew-b">{inv.invoice_no}</div></div>
              <div><L>Delivery Note</L><div>{inv.delivery_note || inv.invoice_no}</div></div>
              <div><div className="ew-b">GST NO: {inv.gst_no}</div><div>IE CODE: {inv.ie_code}</div></div>
            </td>
            <td className="ew-stack">
              <div><L>Invoice Date</L><div className="ew-b">{dmy(inv.invoice_date)}</div></div>
              <div>
                <div>Freight Term: <b>{inv.freight_term}</b></div>
                <div>FSSAI: {inv.fssai_no}</div>
                <div className="ew-b">LUT No: {inv.lut_no}</div>
                <div>Date: {fy}</div>
                {inv.ewb_no && <div className="ew-b">E-way Bill No: {inv.ewb_no}</div>}
                {inv.ewb_valid_upto && <div>Valid upto: {dmy(inv.ewb_valid_upto)}</div>}
                {inv.vehicle_no && <div>Vehicle No: {inv.vehicle_no}</div>}
              </div>
            </td>
          </tr>
          <tr>
            <td colSpan={2}>
              {inv.consignee_logo && <img className="ew-logo" src={String(inv.consignee_logo)} alt="" />}
              <L>Consignee</L>
              <div className="ew-name">{inv.consignee_name}</div>
              {multi(inv.consignee_address)}
              {inv.consignee_reg_no && <div>Co.Regn.no: {inv.consignee_reg_no}</div>}
              {inv.consignee_phone && <div>HP: {inv.consignee_phone}</div>}
            </td>
            <td>
              <L>Place of Dispatch:</L>
              <div>{multi(inv.dispatch_from)}</div>
              <div style={{ marginTop: 4 }}><L>Place of Delivery:</L></div>
              <div>{multi(inv.deliver_to)}</div>
            </td>
            <td className="ew-stack">
              <div><L>Country of Origin</L><div className="ew-b">{inv.country_origin}</div></div>
              <div><L>Country of Final Destination</L><div className="ew-b">{inv.final_destination}</div></div>
            </td>
          </tr>
          <tr>
            <td><L>Pre-Carriage by</L><div>{inv.pre_carriage}</div></td>
            <td><L>Vessel / Voyage No</L><div>{inv.vessel_voyage}</div></td>
            <td><L>Terms of Delivery and Payments</L><div className="ew-b" style={{ textAlign: 'center' }}>{inv.terms}</div></td>
            <td rowSpan={2} style={{ verticalAlign: 'middle' }}><span className="ew-label">Currency</span><span className="ew-b" style={{ marginLeft: 24 }}>{cur}</span>
              {cur !== 'INR' && <div style={{ fontSize: '7.5pt' }}>1 {cur} = {Number(inv.exchange_rate)} INR</div>}
            </td>
          </tr>
          <tr>
            <td><L>Place of Loading</L><div className="ew-b">{inv.ew_loading}</div></td>
            <td><L>Place of Discharge</L><div className="ew-b">{inv.ew_discharge}</div></td>
            <td style={{ textAlign: 'center' }}><L>Final Destination</L><div>{inv.ew_destination}</div></td>
          </tr>
        </tbody>
      </table>

      {/* Goods */}
      <table className="ew-goods">
        <colgroup><col style={{ width: '7%' }} /><col style={{ width: '47%' }} /><col style={{ width: '10%' }} /><col style={{ width: '9%' }} /><col style={{ width: '12%' }} /><col style={{ width: '15%' }} /></colgroup>
        <thead><tr><th className="ew-nobt">S.No</th><th className="ew-nobt">Description of Product</th><th className="ew-nobt">Qty</th><th className="ew-nobt">Unit</th><th className="ew-nobt">Unit Rate</th><th className="ew-nobt">Total</th></tr></thead>
        <tbody>
          {printLines(lines, Number(inv.first_box ?? 1), rate).map((l, i) => (
            <tr key={i}>
              <td className="c">{i + 1}</td>
              <td>{l.description}{l.varieties && <div style={{ fontSize: '8pt' }}>{l.varieties}</div>}</td>
              <td className="c">{qtyFmt(ewQty(l))}</td>
              <td className="c">{EW_UNIT[l.basis]}</td>
              <td className="n">{money(l.unit)}</td>
              <td className="n">{money(l.amount)}</td>
            </tr>
          ))}
          {Array.from({ length: fill }).map((_, i) => <tr key={`b${i}`} className="blank">{Array.from({ length: 6 }).map((__, j) => <td key={j} />)}</tr>)}
          <tr className="ew-tot"><td colSpan={5} style={{ textAlign: 'right', fontSize: '11pt' }}>Total Invoice Amount</td><td className="n ew-b">{money(t.amount)}</td></tr>
          <tr className="ew-tot"><td colSpan={5} style={{ textAlign: 'right', fontSize: '11pt' }}>Total no of box</td><td className="n ew-b">{qtyFmt(t.boxes)}</td></tr>
          <tr><td colSpan={6} style={{ textAlign: 'right', fontStyle: 'italic', height: '5mm', verticalAlign: 'bottom' }}>E &amp; O.E</td></tr>
        </tbody>
      </table>

      {/* Bank + declaration + signature */}
      <table>
        <colgroup><col style={{ width: '30%' }} /><col style={{ width: '70%' }} /></colgroup>
        <tbody>
          <tr>
            <td className="ew-nobt" style={{ borderRight: 'none' }}>
              <div>Form to Receive:</div>
              <div>GSTIN: {inv.gst_no}</div>
            </td>
            <td className="ew-nobt" style={{ borderLeft: 'none', padding: '2px 0' }}>
              <table className="ew-bank">
                <colgroup><col style={{ width: '45%' }} /><col style={{ width: '55%' }} /></colgroup>
                <tbody>
                  <tr><td className="ew-b">Company&apos;s Bank Detail</td><td /></tr>
                  <tr><td>Bank Name</td><td>: {inv.bank_name}</td></tr>
                  <tr><td>Beneficiary Name</td><td>: {inv.bank_beneficiary || inv.exporter_name}</td></tr>
                  <tr><td>A/C No.</td><td>: {inv.bank_account}</td></tr>
                  <tr><td>Branch and IFSC Code</td><td>: {inv.bank_branch_ifsc}</td></tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr><td colSpan={2} className="ew-nobt"><div>Declaration</div><div>{inv.declaration}</div></td></tr>
          <tr>
            <td className="ew-nobt" style={{ textAlign: 'center' }}>
              <div>Total Number of Box: <b>{qtyFmt(t.boxes)}</b></div>
              <div>Total GRS. Weight: <b>{wt(t.gross)} KGS</b></div>
              <div>Total Net Weight: <b>{wt(t.net)} KGS</b></div>
            </td>
            <td className="ew-nobt" style={{ textAlign: 'right', height: '18mm' }}>
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '16mm', justifyContent: 'space-between' }}>
                <div>For {inv.signatory || inv.exporter_name}</div>
                <div>Authorised Signatory</div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}


/** Logo picker: shows the current logo, upload a new one (stored small, as an image inside the record) or remove it. */
function LogoField({ label, value, onChange, className = '' }: { label: string; value?: string | null; onChange: (v: string | null) => void; className?: string }) {
  const toast = useToast();
  async function pick(file: File) {
    if (!file.type.startsWith('image/')) return toast('err', 'Choose an image file (PNG or JPG)');
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode();
    const s = Math.min(1, 300 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    onChange(c.toDataURL('image/png'));
  }
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-ink-100 bg-white">
        {value ? <img src={value} alt="" className="max-h-12 max-w-12 object-contain" /> : <span className="text-[10px] text-ink-300">No logo</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs font-medium text-ink-500">{label}</span>
        <label className="btn-secondary btn-sm cursor-pointer">
          {value ? 'Change' : 'Upload'}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
        </label>
        {value && <button className="btn-ghost btn-sm text-rose-600" onClick={() => onChange(null)}>Remove</button>}
      </div>
    </div>
  );
}
