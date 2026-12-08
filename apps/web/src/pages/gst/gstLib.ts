/**
 * India GST helpers (Tamil Nadu = 33): states, periods, registers built from
 * export invoices, domestic tax invoices, inward purchases and expenses.
 */
import { supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { round2 } from '../../lib/format';
import { ewQty, lineAmount, toLines, EW_UNIT } from '../ExportInvoice';

export const STATES = [
  '01-Jammu and Kashmir', '02-Himachal Pradesh', '03-Punjab', '04-Chandigarh', '05-Uttarakhand', '06-Haryana', '07-Delhi', '08-Rajasthan',
  '09-Uttar Pradesh', '10-Bihar', '11-Sikkim', '12-Arunachal Pradesh', '13-Nagaland', '14-Manipur', '15-Mizoram', '16-Tripura', '17-Meghalaya',
  '18-Assam', '19-West Bengal', '20-Jharkhand', '21-Odisha', '22-Chhattisgarh', '23-Madhya Pradesh', '24-Gujarat',
  '26-Dadra and Nagar Haveli and Daman and Diu', '27-Maharashtra', '29-Karnataka', '30-Goa', '31-Lakshadweep', '32-Kerala', '33-Tamil Nadu',
  '34-Puducherry', '35-Andaman and Nicobar Islands', '36-Telangana', '37-Andhra Pradesh', '38-Ladakh', '97-Other Territory',
];
export const HOME_STATE = '33-Tamil Nadu';
/** B2C (large): inter-state invoice to an unregistered buyer above this value goes to GSTR-1 table 5 (B2CL). */
export const B2CL_LIMIT = 100000;

export const inr = (v: unknown, d = 2) => `₹ ${Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const num = (v: unknown) => Number(v ?? 0) || 0;
export const stateCode = (s: unknown) => String(s ?? '').slice(0, 2);
export const stateOfGstin = (g: unknown) => {
  const c = String(g ?? '').slice(0, 2);
  return STATES.find((s) => s.startsWith(`${c}-`)) ?? '';
};
export const validGstin = (g: unknown) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(g ?? '').toUpperCase());

// ---------------------------------------------------------------- periods
export const monthStart = (period: string) => `${period}-01`;
export const monthEnd = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
export const currentPeriod = () => new Date().toISOString().slice(0, 7);
export const previousPeriod = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); };
export const periodLabel = (p: string) => new Date(`${p}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const fp = (p: string) => `${p.slice(5, 7)}${p.slice(0, 4)}`;           // GSTR "return period" MMYYYY
export const lastMonths = (n = 15) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toISOString().slice(0, 7); });
/** Monthly filer due dates: GSTR-1 on the 11th, GSTR-3B on the 20th of the next month. */
export function dueDates(period: string) {
  const [y, m] = period.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1));
  const ym = next.toISOString().slice(0, 7);
  return { gstr1: `${ym}-11`, gstr3b: `${ym}-20` };
}
export const ddmmyyyy = (iso: unknown) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('-') : '');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ddMonyyyy = (iso: unknown) => { const [y, m, d] = String(iso ?? '').slice(0, 10).split('-'); return y ? `${d}-${MON[Number(m) - 1]}-${y}` : ''; };

// ---------------------------------------------------------------- UQC
const UQC: Record<string, string> = { KG: 'KGS', KGS: 'KGS', PCS: 'PCS', CTN: 'CTN', CTNS: 'CTN', BAG: 'BAG', BAGS: 'BAG', BOX: 'BOX', BOXES: 'BOX', LTR: 'LTR', NOS: 'NOS', PKT: 'PAC' };
export const uqc = (u: unknown) => UQC[String(u ?? '').toUpperCase()] ?? 'OTH';

// ---------------------------------------------------------------- registers
export interface RegLine { hsn: string; desc: string; uqc: string; qty: number; rate: number; taxable: number; igst: number; cgst: number; sgst: number }
export interface SaleRow {
  id: string; source: 'EXPORT' | 'DOMESTIC'; doc_no: string; date: string; party: string; gstin: string; pos: string;
  type: 'EXP' | 'B2B' | 'B2CL' | 'B2CS'; status: string;
  taxable: number; igst: number; cgst: number; sgst: number; total: number; rate: number;
  exp?: { type: string; sbNo: string; sbDate: string; port: string; fob: number; currency: string; foreign: number };
  lines: RegLine[];
}
export interface PurchaseRow {
  id: string; source: 'INWARD' | 'EXPENSE'; doc_no: string; date: string; bill_no: string; bill_date: string; supplier: string; gstin: string; pos: string;
  taxable: number; igst: number; cgst: number; sgst: number; total: number; itc: boolean; head: string;
}

export async function loadSales(from: string, to: string, includeCancelled = false): Promise<SaleRow[]> {
  const [ex, dom] = await Promise.all([
    supabase.from('export_invoices').select('*').gte('invoice_date', from).lte('invoice_date', to).order('invoice_date'),
    supabase.from('india_sales').select('*, lines:india_sale_lines(*)').gte('invoice_date', from).lte('invoice_date', to).order('invoice_date'),
  ]);
  if (ex.error) throw new Error(errorMessage(ex.error));
  if (dom.error) throw new Error(errorMessage(dom.error));
  const rows: SaleRow[] = [];
  for (const inv of (ex.data ?? []) as Row[]) {
    const lines = toLines(inv.lines).filter((l) => l.description.trim());
    const rate = inv.export_type === 'WPAY' ? num(inv.igst_rate) : 0;
    const reg: RegLine[] = lines.map((l) => {
      const taxable = lineAmount(l, 1);               // INR (prices are typed in INR)
      return { hsn: String(l.hsn ?? ''), desc: l.description, uqc: uqc(EW_UNIT[l.basis]), qty: ewQty(l), rate, taxable, igst: round2((taxable * rate) / 100), cgst: 0, sgst: 0 };
    });
    const taxable = round2(reg.reduce((s, l) => s + l.taxable, 0));
    const igst = round2(reg.reduce((s, l) => s + l.igst, 0));
    rows.push({
      id: `E${inv.id}`, source: 'EXPORT', doc_no: inv.invoice_no, date: inv.invoice_date, party: inv.consignee_name ?? '', gstin: '', pos: '96-Other Countries',
      type: 'EXP', status: inv.status, taxable, igst, cgst: 0, sgst: 0, total: round2(taxable + igst), rate,
      exp: { type: inv.export_type ?? 'WOPAY', sbNo: inv.shipping_bill_no ?? '', sbDate: inv.shipping_bill_date ?? '', port: inv.port_code ?? '', fob: num(inv.fob_inr) || taxable, currency: inv.currency, foreign: num(inv.total_amount) },
      lines: reg,
    });
  }
  for (const s of (dom.data ?? []) as Row[]) {
    if (s.status === 'CANCELLED' && !includeCancelled) continue;
    const inter = stateCode(s.place_of_supply) !== stateCode(HOME_STATE);
    const type: SaleRow['type'] = s.gstin ? 'B2B' : inter && num(s.total) > B2CL_LIMIT ? 'B2CL' : 'B2CS';
    const lines = ((s.lines ?? []) as Row[]).sort((a, b) => a.line_no - b.line_no).map((l) => ({
      hsn: String(l.hsn ?? ''), desc: l.description, uqc: uqc(l.unit), qty: num(l.qty), rate: num(l.cgst_rate) + num(l.sgst_rate) + num(l.igst_rate),
      taxable: num(l.taxable), igst: num(l.igst), cgst: num(l.cgst), sgst: num(l.sgst),
    }));
    rows.push({
      id: `D${s.id}`, source: 'DOMESTIC', doc_no: s.doc_no, date: s.invoice_date, party: s.customer_name, gstin: s.gstin ?? '', pos: s.place_of_supply,
      type, status: s.status, taxable: num(s.taxable), igst: num(s.igst), cgst: num(s.cgst), sgst: num(s.sgst), total: num(s.total),
      rate: lines[0]?.rate ?? 0, lines,
    });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.doc_no.localeCompare(b.doc_no));
}

export async function loadPurchases(from: string, to: string): Promise<PurchaseRow[]> {
  const [pu, ex] = await Promise.all([
    supabase.from('india_purchases').select('*, sup:india_suppliers(name, gstin, state)').is('adjustment_id', null).or(`and(bill_date.gte.${from},bill_date.lte.${to}),and(bill_date.is.null,purchase_date.gte.${from},purchase_date.lte.${to})`),
    supabase.from('india_expenses').select('*, sup:india_suppliers(name, gstin, state)').gte('exp_date', from).lte('exp_date', to),
  ]);
  if (pu.error) throw new Error(errorMessage(pu.error));
  if (ex.error) throw new Error(errorMessage(ex.error));
  const rows: PurchaseRow[] = [];
  for (const p of (pu.data ?? []) as Row[]) {
    rows.push({
      id: `P${p.id}`, source: 'INWARD', doc_no: p.doc_no, date: p.bill_date ?? p.purchase_date, bill_no: p.bill_no ?? '', bill_date: p.bill_date ?? p.purchase_date,
      supplier: p.sup?.name ?? p.supplier ?? '', gstin: p.sup?.gstin ?? '', pos: p.sup?.state ?? '',
      taxable: num(p.value), igst: num(p.igst_amount), cgst: num(p.cgst_amount), sgst: num(p.sgst_amount), total: num(p.total),
      itc: p.itc_eligible !== false && !!p.sup?.gstin, head: 'Purchase of goods',
    });
  }
  for (const e of (ex.data ?? []) as Row[]) {
    rows.push({
      id: `X${e.id}`, source: 'EXPENSE', doc_no: e.doc_no, date: e.exp_date, bill_no: e.bill_no ?? '', bill_date: e.exp_date,
      supplier: e.sup?.name ?? e.party_name ?? '', gstin: e.sup?.gstin ?? '', pos: e.sup?.state ?? '',
      taxable: num(e.taxable), igst: num(e.igst), cgst: num(e.cgst), sgst: num(e.sgst), total: num(e.total),
      itc: e.itc_eligible !== false && !!e.sup?.gstin, head: e.head,
    });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

/** Simple key for matching invoice numbers between books and GSTR-2B. */
export const invKey = (gstin: string, inum: string) => `${String(gstin).toUpperCase()}|${String(inum).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '')}`;

/** GSTR-2B (portal JSON) -> flat list of supplier invoices. */
export function parse2b(json: Row): { gstin: string; name: string; inum: string; date: string; value: number; taxable: number; igst: number; cgst: number; sgst: number; itcAvl: string }[] {
  const doc = json?.data?.docdata ?? json?.docdata ?? json?.data ?? {};
  const out: ReturnType<typeof parse2b> = [];
  for (const sup of (doc.b2b ?? []) as Row[]) {
    for (const inv of (sup.inv ?? []) as Row[]) {
      const items = (inv.items ?? inv.itms ?? []) as Row[];
      const sum = (k: string) => round2(items.reduce((s, it) => s + num(it[k] ?? it.itm_det?.[k]), 0));
      out.push({
        gstin: sup.ctin, name: sup.trdnm ?? '', inum: String(inv.inum), date: inv.dt ?? inv.idt ?? '', value: num(inv.val),
        taxable: sum('txval'), igst: sum('igst') || sum('iamt'), cgst: sum('cgst') || sum('camt'), sgst: sum('sgst') || sum('samt'),
        itcAvl: inv.itcavl ?? 'Y',
      });
    }
  }
  return out;
}
