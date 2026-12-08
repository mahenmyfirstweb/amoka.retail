/**
 * India Accounts (GST): dashboard, registers, GSTR-1 file, GSTR-3B summary, GSTR-2B reconciliation,
 * export refund (RFD-01 Statement 3) and GST settings / period lock. Monthly filer, Tamil Nadu (33).
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, Download, FileJson, FileSpreadsheet, Lock, Unlock, Upload } from 'lucide-react';
import { supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { useAuth } from '../../lib/auth';
import { dateFmt, round2 } from '../../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, PageHeader, useToast } from '../../components/ui';
import { ExportButtons } from '../../components/ExportButtons';
import {
  B2CL_LIMIT, HOME_STATE, STATES, currentPeriod, ddMonyyyy, ddmmyyyy, dueDates, fp, inr, invKey, lastMonths, loadPurchases, loadSales,
  monthEnd, monthStart, num, parse2b, periodLabel, previousPeriod, stateCode, type PurchaseRow, type SaleRow,
} from './gstLib';

// ---------------------------------------------------------------------------------------------
// shared
// ---------------------------------------------------------------------------------------------
export function PeriodPicker({ value, onChange, label = 'Month' }: { value: string; onChange: (p: string) => void; label?: string }) {
  return (
    <Field label={label}>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {lastMonths(18).map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
      </select>
    </Field>
  );
}
const useSales = (from: string, to: string, cancelled = false) =>
  useQuery({ queryKey: ['gst-sales', from, to, cancelled], queryFn: () => loadSales(from, to, cancelled) });
const usePurchases = (from: string, to: string) => useQuery({ queryKey: ['gst-purchases', from, to], queryFn: () => loadPurchases(from, to) });
const useSettings = () => useQuery({ queryKey: ['gst-settings'], queryFn: async () => ((await supabase.from('gst_settings').select('*').eq('id', 1).maybeSingle()).data ?? {}) as Row });
const sum = <T,>(rows: T[], f: (r: T) => number) => round2(rows.reduce((s, r) => s + f(r), 0));

function download(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------------------------------------------------------------------------------------------
// GSTR-3B computation (also used on the dashboard)
// ---------------------------------------------------------------------------------------------
export function compute3b(sales: SaleRow[], purchases: PurchaseRow[], matched?: Set<string>) {
  const dom = sales.filter((s) => s.source === 'DOMESTIC' && s.status !== 'CANCELLED');
  const exp = sales.filter((s) => s.source === 'EXPORT');
  const domLines = dom.flatMap((s) => s.lines.map((l) => ({ ...l, inter: stateCode(s.pos) !== stateCode(HOME_STATE), reg: !!s.gstin, pos: s.pos })));
  const taxed = domLines.filter((l) => l.rate > 0);
  const nil = domLines.filter((l) => l.rate === 0);
  const a = { taxable: sum(taxed, (l) => l.taxable), igst: sum(taxed, (l) => l.igst), cgst: sum(taxed, (l) => l.cgst), sgst: sum(taxed, (l) => l.sgst) };
  const b = { taxable: sum(exp, (s) => s.taxable), igst: sum(exp, (s) => s.igst) };
  const c = { taxable: sum(nil, (l) => l.taxable) };
  const posMap = new Map<string, { taxable: number; igst: number }>();
  for (const l of taxed.filter((x) => x.inter && !x.reg)) {
    const m = posMap.get(l.pos) ?? { taxable: 0, igst: 0 };
    m.taxable = round2(m.taxable + l.taxable); m.igst = round2(m.igst + l.igst); posMap.set(l.pos, m);
  }
  const itcRows = purchases.filter((p) => p.itc && (!matched || matched.has(invKey(p.gstin, p.bill_no))));
  const itc = { igst: sum(itcRows, (p) => p.igst), cgst: sum(itcRows, (p) => p.cgst), sgst: sum(itcRows, (p) => p.sgst) };
  // Liability = outward tax; set-off order: IGST credit -> IGST, CGST, SGST; CGST -> CGST, IGST; SGST -> SGST, IGST.
  const L = { igst: round2(a.igst + b.igst), cgst: a.cgst, sgst: a.sgst };
  const C = { ...itc };
  const used: Record<string, number> = {};
  const use = (from: keyof typeof C, to: keyof typeof L) => {
    const x = round2(Math.min(C[from], L[to]));
    if (x > 0) { C[from] = round2(C[from] - x); L[to] = round2(L[to] - x); used[`${from}>${to}`] = x; }
  };
  use('igst', 'igst'); use('igst', 'cgst'); use('igst', 'sgst'); use('cgst', 'cgst'); use('cgst', 'igst'); use('sgst', 'sgst'); use('sgst', 'igst');
  return { a, b, c, pos: [...posMap.entries()], itc, itcCount: itcRows.length, liability: { igst: round2(a.igst + b.igst), cgst: a.cgst, sgst: a.sgst }, cash: L, carry: C, used };
}

// ---------------------------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------------------------
export function GstDashboard() {
  const [period, setPeriod] = useState(previousPeriod());
  const from = monthStart(period), to = monthEnd(period);
  const sales = useSales(from, to);
  const purchases = usePurchases(from, to);
  const per = useQuery({ queryKey: ['gst-periods'], queryFn: async () => ((await supabase.from('gst_periods').select('*')).data ?? []) as Row[] });
  const settings = useSettings();
  const r = sales.data && purchases.data ? compute3b(sales.data, purchases.data) : null;
  const pr = (per.data ?? []).find((x) => x.period === period);
  const due = dueDates(period);
  const exp = (sales.data ?? []).filter((s) => s.source === 'EXPORT');
  const noSb = exp.filter((s) => !s.exp?.sbNo).length;
  const noGstin = (purchases.data ?? []).filter((p) => !p.gstin).length;
  const lut = settings.data?.lut_to as string | undefined;
  const Card = ({ label, value, sub, tone = '' }: { label: string; value: string; sub?: string; tone?: string }) => (
    <div className="card p-4"><div className="text-xs uppercase tracking-wide text-ink-400">{label}</div><div className={`mt-1 text-xl font-semibold ${tone || 'text-ink-900'}`}>{value}</div>{sub && <div className="text-xs text-ink-500">{sub}</div>}</div>
  );
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHeader title="GST Dashboard" subtitle={`${settings.data?.legal_name ?? ''} · GSTIN ${settings.data?.gstin ?? '—'} · Tamil Nadu (33) · monthly filer`} />
      <div className="card flex flex-wrap items-end gap-4 p-4">
        <PeriodPicker value={period} onChange={setPeriod} label="Return period" />
        <div className="text-sm text-ink-600">
          <div className="flex items-center gap-2"><CalendarClock size={15} /> GSTR-1 due <b>{dateFmt(due.gstr1)}</b> {pr?.gstr1_filed ? <Badge color="green">Filed {dateFmt(pr.gstr1_filed)}</Badge> : <Badge color="gold">Not filed</Badge>}</div>
          <div className="mt-1 flex items-center gap-2"><CalendarClock size={15} /> GSTR-3B due <b>{dateFmt(due.gstr3b)}</b> {pr?.gstr3b_filed ? <Badge color="green">Filed {dateFmt(pr.gstr3b_filed)}</Badge> : <Badge color="gold">Not filed</Badge>}</div>
        </div>
        <div className="ml-auto">{pr?.locked ? <Badge color="gray"><Lock size={12} className="mr-1 inline" />Period locked</Badge> : <Link to="/gst/settings" className="text-xs text-gold-700 hover:underline">Lock after filing →</Link>}</div>
      </div>
      <ErrorBox error={sales.error || purchases.error} />
      {!r ? <Loading /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card label="Export sales (zero-rated)" value={inr(r.b.taxable)} sub={`${exp.length} invoices${r.b.igst ? ` · IGST ${inr(r.b.igst)}` : ' · under LUT'}`} />
            <Card label="Domestic taxable sales" value={inr(r.a.taxable)} sub={`IGST ${inr(r.a.igst)} · CGST ${inr(r.a.cgst)} · SGST ${inr(r.a.sgst)}`} />
            <Card label="Input tax credit (ITC)" value={inr(r.itc.igst + r.itc.cgst + r.itc.sgst)} sub={`IGST ${inr(r.itc.igst)} · CGST ${inr(r.itc.cgst)} · SGST ${inr(r.itc.sgst)}`} />
            <Card label="Cash to pay (GSTR-3B)" value={inr(r.cash.igst + r.cash.cgst + r.cash.sgst)} tone={r.cash.igst + r.cash.cgst + r.cash.sgst > 0 ? 'text-rose-600' : 'text-emerald-700'}
              sub={`ITC carried forward ${inr(r.carry.igst + r.carry.cgst + r.carry.sgst)}`} />
          </div>
          <div className="card p-5">
            <div className="mb-2 text-sm font-semibold text-ink-900">Checks before filing</div>
            <ul className="space-y-1 text-sm">
              <li className={noSb ? 'text-rose-700' : 'text-emerald-700'}>{noSb ? `${noSb} export invoice(s) without shipping bill no — add it in the Commercial Invoice (needed for GSTR-1 table 6A)` : 'All export invoices have shipping bill details'}</li>
              <li className={noGstin ? 'text-amber-700' : 'text-emerald-700'}>{noGstin ? `${noGstin} purchase / expense bill(s) without supplier GSTIN — no ITC for them` : 'All purchases have a supplier GSTIN'}</li>
              <li className={!lut ? 'text-rose-700' : lut < to ? 'text-rose-700' : 'text-emerald-700'}>{!lut ? 'LUT details not entered (GST Settings)' : lut < to ? `LUT expired on ${dateFmt(lut)} — renew it on the GST portal` : `LUT valid till ${dateFmt(lut)}`}</li>
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className="btn-primary" to="/gst/gstr1"><FileJson size={15} /> GSTR-1 file</Link>
            <Link className="btn-secondary" to="/gst/gstr3b">GSTR-3B summary</Link>
            <Link className="btn-secondary" to="/gst/gstr2b">GSTR-2B reconciliation</Link>
            <Link className="btn-secondary" to="/gst/sales-register">Sales register</Link>
            <Link className="btn-secondary" to="/gst/purchase-register">Purchase register</Link>
            <Link className="btn-secondary" to="/gst/refund">Export refund</Link>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Registers
// ---------------------------------------------------------------------------------------------
export function SalesRegister() {
  const [from, setFrom] = useState(monthStart(previousPeriod()));
  const [to, setTo] = useState(monthEnd(previousPeriod()));
  const [type, setType] = useState('');
  const { data = [], isLoading, error } = useSales(from, to, true);
  const rows = data.filter((r) => !type || r.type === type);
  const live = rows.filter((r) => r.status !== 'CANCELLED');
  const sub = `${dateFmt(from)} – ${dateFmt(to)}`;
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Sales Register" subtitle={sub} actions={<ExportButtons title="Sales Register" subtitle={sub} landscape />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Type"><select className="input" value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option><option value="EXP">Exports</option><option value="B2B">B2B (registered)</option><option value="B2CL">B2C large</option><option value="B2CS">B2C small</option></select></Field>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !rows.length ? <Empty>No sales in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Invoice</th><th>Type</th><th>Party</th><th>GSTIN</th><th>Place of supply</th><th>Shipping bill</th><th className="num">Taxable</th><th className="num">IGST</th><th className="num">CGST</th><th className="num">SGST</th><th className="num">Total</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.status === 'CANCELLED' ? 'text-ink-300 line-through' : ''}>
                  <td>{dateFmt(r.date)}</td><td className="font-medium">{r.doc_no}</td>
                  <td><Badge color={r.type === 'EXP' ? 'gold' : r.type === 'B2B' ? 'green' : 'gray'}>{r.type === 'EXP' ? `Export ${r.exp?.type}` : r.type}</Badge></td>
                  <td>{r.party}</td><td>{r.gstin}</td><td>{r.pos}</td>
                  <td className="text-xs">{r.exp ? [r.exp.sbNo, ddmmyyyy(r.exp.sbDate), r.exp.port].filter(Boolean).join(' · ') || <span className="text-rose-600">missing</span> : ''}</td>
                  <td className="num">{inr(r.taxable)}</td><td className="num">{inr(r.igst)}</td><td className="num">{inr(r.cgst)}</td><td className="num">{inr(r.sgst)}</td><td className="num font-medium">{inr(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={7} className="text-right">Total ({live.length} invoices)</td>
              <td className="num">{inr(sum(live, (r) => r.taxable))}</td><td className="num">{inr(sum(live, (r) => r.igst))}</td><td className="num">{inr(sum(live, (r) => r.cgst))}</td><td className="num">{inr(sum(live, (r) => r.sgst))}</td><td className="num">{inr(sum(live, (r) => r.total))}</td></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  );
}

export function PurchaseRegister() {
  const [from, setFrom] = useState(monthStart(previousPeriod()));
  const [to, setTo] = useState(monthEnd(previousPeriod()));
  const { data = [], isLoading, error } = usePurchases(from, to);
  const sub = `${dateFmt(from)} – ${dateFmt(to)} · by supplier bill date`;
  const itc = data.filter((r) => r.itc);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Purchase Register" subtitle={sub} actions={<ExportButtons title="Purchase Register" subtitle={sub} landscape />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="pb-2 text-sm text-ink-500">ITC eligible: <b>{inr(sum(itc, (r) => r.igst + r.cgst + r.sgst))}</b> from {itc.length} bills</div>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No purchases or expenses in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Bill date</th><th>Bill no</th><th>Our ref</th><th>Supplier</th><th>GSTIN</th><th>Type</th><th className="num">Taxable</th><th className="num">IGST</th><th className="num">CGST</th><th className="num">SGST</th><th className="num">Total</th><th>ITC</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>{dateFmt(r.bill_date)}</td><td>{r.bill_no}</td><td className="text-xs text-ink-500">{r.doc_no}</td><td>{r.supplier}</td>
                  <td className={r.gstin ? '' : 'text-rose-600'}>{r.gstin || 'no GSTIN'}</td><td>{r.head}</td>
                  <td className="num">{inr(r.taxable)}</td><td className="num">{inr(r.igst)}</td><td className="num">{inr(r.cgst)}</td><td className="num">{inr(r.sgst)}</td><td className="num font-medium">{inr(r.total)}</td>
                  <td>{r.itc ? <Badge color="green">Yes</Badge> : <Badge color="gray">No</Badge>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={6} className="text-right">Total</td><td className="num">{inr(sum(data, (r) => r.taxable))}</td><td className="num">{inr(sum(data, (r) => r.igst))}</td><td className="num">{inr(sum(data, (r) => r.cgst))}</td><td className="num">{inr(sum(data, (r) => r.sgst))}</td><td className="num">{inr(sum(data, (r) => r.total))}</td><td /></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// GSTR-1
// ---------------------------------------------------------------------------------------------
type Itm = { rt: number; txval: number; iamt: number; camt: number; samt: number };
const byRate = (lines: SaleRow['lines']) => {
  const m = new Map<number, Itm>();
  for (const l of lines) {
    const x = m.get(l.rate) ?? { rt: l.rate, txval: 0, iamt: 0, camt: 0, samt: 0 };
    x.txval = round2(x.txval + l.taxable); x.iamt = round2(x.iamt + l.igst); x.camt = round2(x.camt + l.cgst); x.samt = round2(x.samt + l.sgst);
    m.set(l.rate, x);
  }
  return [...m.values()];
};
function hsnSummary(rows: SaleRow[]) {
  const m = new Map<string, { hsn: string; desc: string; uqc: string; qty: number; rt: number; txval: number; iamt: number; camt: number; samt: number; val: number }>();
  for (const r of rows) for (const l of r.lines) {
    const k = `${l.hsn}|${l.uqc}|${l.rate}`;
    const x = m.get(k) ?? { hsn: l.hsn, desc: l.desc.slice(0, 30), uqc: l.uqc, qty: 0, rt: l.rate, txval: 0, iamt: 0, camt: 0, samt: 0, val: 0 };
    x.qty = round2(x.qty + l.qty); x.txval = round2(x.txval + l.taxable); x.iamt = round2(x.iamt + l.igst); x.camt = round2(x.camt + l.cgst); x.samt = round2(x.samt + l.sgst);
    x.val = round2(x.txval + x.iamt + x.camt + x.samt);
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => a.hsn.localeCompare(b.hsn));
}
function docSeries(rows: SaleRow[]) {
  const groups = new Map<string, SaleRow[]>();
  for (const r of rows) {
    const prefix = r.doc_no.replace(/\d+\D*$/, '');
    groups.set(prefix, [...(groups.get(prefix) ?? []), r]);
  }
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort((a, b) => a.doc_no.localeCompare(b.doc_no, undefined, { numeric: true }));
    const cancel = list.filter((r) => r.status === 'CANCELLED').length;
    return { from: sorted[0].doc_no, to: sorted[sorted.length - 1].doc_no, totnum: list.length, cancel, net_issue: list.length - cancel };
  });
}

export function buildGstr1(gstin: string, period: string, all: SaleRow[]) {
  const live = all.filter((r) => r.status !== 'CANCELLED');
  const pos2 = (p: string) => stateCode(p);
  const b2bMap = new Map<string, SaleRow[]>();
  for (const r of live.filter((r) => r.type === 'B2B')) b2bMap.set(r.gstin, [...(b2bMap.get(r.gstin) ?? []), r]);
  const b2clMap = new Map<string, SaleRow[]>();
  for (const r of live.filter((r) => r.type === 'B2CL')) b2clMap.set(pos2(r.pos), [...(b2clMap.get(pos2(r.pos)) ?? []), r]);
  const b2csMap = new Map<string, Row>();
  for (const r of live.filter((r) => r.type === 'B2CS')) for (const it of byRate(r.lines)) {
    const inter = pos2(r.pos) !== stateCode(HOME_STATE);
    const k = `${pos2(r.pos)}|${it.rt}|${inter}`;
    const x = b2csMap.get(k) ?? { sply_ty: inter ? 'INTER' : 'INTRA', pos: pos2(r.pos), typ: 'OE', rt: it.rt, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
    x.txval = round2(x.txval + it.txval); x.iamt = round2(x.iamt + it.iamt); x.camt = round2(x.camt + it.camt); x.samt = round2(x.samt + it.samt);
    b2csMap.set(k, x);
  }
  const expRows = live.filter((r) => r.type === 'EXP');
  const expTypes = ['WOPAY', 'WPAY'].map((t) => ({ t, rows: expRows.filter((r) => r.exp?.type === t) })).filter((g) => g.rows.length);
  const hsnB2b = hsnSummary(live.filter((r) => r.type === 'B2B' || r.type === 'EXP'));
  const hsnB2c = hsnSummary(live.filter((r) => r.type === 'B2CL' || r.type === 'B2CS'));
  const hsnJson = (list: ReturnType<typeof hsnSummary>) => list.map((h, i) => ({ num: i + 1, hsn_sc: h.hsn, desc: h.desc, uqc: h.uqc, qty: h.qty, rt: h.rt, txval: h.txval, iamt: h.iamt, camt: h.camt, samt: h.samt, csamt: 0 }));
  const docs = docSeries(all);
  const json: Row = {
    gstin, fp: fp(period), version: 'GST3.2.1', hash: 'hash',
    b2b: [...b2bMap.entries()].map(([ctin, rows]) => ({
      ctin, inv: rows.map((r) => ({ inum: r.doc_no, idt: ddmmyyyy(r.date), val: r.total, pos: pos2(r.pos), rchrg: 'N', inv_typ: 'R',
        itms: byRate(r.lines).map((it, i) => ({ num: i + 1, itm_det: { txval: it.txval, rt: it.rt, iamt: it.iamt, camt: it.camt, samt: it.samt, csamt: 0 } })) })),
    })),
    b2cl: [...b2clMap.entries()].map(([pos, rows]) => ({
      pos, inv: rows.map((r) => ({ inum: r.doc_no, idt: ddmmyyyy(r.date), val: r.total, itms: byRate(r.lines).map((it, i) => ({ num: i + 1, itm_det: { txval: it.txval, rt: it.rt, iamt: it.iamt, csamt: 0 } })) })),
    })),
    b2cs: [...b2csMap.values()],
    exp: expTypes.map((g) => ({
      exp_typ: g.t, inv: g.rows.map((r) => ({ inum: r.doc_no, idt: ddmmyyyy(r.date), val: r.total, sbpcode: r.exp?.port || undefined, sbnum: r.exp?.sbNo || undefined, sbdt: r.exp?.sbDate ? ddmmyyyy(r.exp.sbDate) : undefined,
        itms: byRate(r.lines).map((it) => ({ txval: it.txval, rt: it.rt, iamt: it.iamt, csamt: 0 })) })),
    })),
    hsn: { hsn_b2b: hsnJson(hsnB2b), hsn_b2c: hsnJson(hsnB2c) },
    doc_issue: { doc_det: [{ doc_num: 1, docs: docs.map((d, i) => ({ num: i + 1, ...d })) }] },
  };
  for (const k of ['b2b', 'b2cl', 'b2cs', 'exp']) if (!(json[k] as unknown[]).length) delete json[k];
  return { json, b2b: [...b2bMap.values()].flat(), b2cl: [...b2clMap.values()].flat(), b2cs: [...b2csMap.values()], exp: expRows, hsnB2b, hsnB2c, docs };
}

async function gstr1Excel(period: string, g: ReturnType<typeof buildGstr1>) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, title: string, head: string[], rows: (string | number)[][]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow([title]); ws.addRow([]); ws.addRow([]);
    const h = ws.addRow(head); h.font = { bold: true }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2E6C9' } };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => { c.width = 18; });
  };
  const posName = (p: string) => STATES.find((s) => s.startsWith(stateCode(p))) ?? p;
  sheet('b2b,sez,de', 'Summary For B2B, SEZ, DE (4A, 4B, 6B, 6C)', ['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Reverse Charge', 'Applicable % of Tax Rate', 'Invoice Type', 'E-Commerce GSTIN', 'Rate', 'Taxable Value', 'Cess Amount'],
    g.b2b.flatMap((r) => byRate(r.lines).map((it) => [r.gstin, r.party, r.doc_no, ddMonyyyy(r.date), r.total, posName(r.pos), 'N', '', 'Regular B2B', '', it.rt, it.txval, 0])));
  sheet('b2cl', 'Summary For B2CL (5)', ['Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
    g.b2cl.flatMap((r) => byRate(r.lines).map((it) => [r.doc_no, ddMonyyyy(r.date), r.total, posName(r.pos), '', it.rt, it.txval, 0, ''])));
  sheet('b2cs', 'Summary For B2CS (7)', ['Type', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
    g.b2cs.map((x) => ['OE', posName(String(x.pos)), '', x.rt, x.txval, 0, '']));
  sheet('exp', 'Summary For EXP (6)', ['Export Type', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Port Code', 'Shipping Bill Number', 'Shipping Bill Date', 'Rate', 'Taxable Value', 'Cess Amount'],
    g.exp.flatMap((r) => byRate(r.lines).map((it) => [r.exp?.type ?? 'WOPAY', r.doc_no, ddMonyyyy(r.date), r.total, r.exp?.port ?? '', r.exp?.sbNo ?? '', r.exp?.sbDate ? ddMonyyyy(r.exp.sbDate) : '', it.rt, it.txval, 0])));
  const hsnHead = ['HSN', 'Description', 'UQC', 'Total Quantity', 'Total Value', 'Rate', 'Taxable Value', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Cess Amount'];
  sheet('hsn(b2b)', 'Summary For HSN (12) - B2B', hsnHead, g.hsnB2b.map((h) => [h.hsn, h.desc, h.uqc, h.qty, h.val, h.rt, h.txval, h.iamt, h.camt, h.samt, 0]));
  sheet('hsn(b2c)', 'Summary For HSN (12) - B2C', hsnHead, g.hsnB2c.map((h) => [h.hsn, h.desc, h.uqc, h.qty, h.val, h.rt, h.txval, h.iamt, h.camt, h.samt, 0]));
  sheet('docs', 'Summary of documents issued during the tax period (13)', ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'],
    g.docs.map((d) => ['Invoices for outward supply', d.from, d.to, d.totnum, d.cancel]));
  download(`GSTR1_${fp(period)}.xlsx`, await wb.xlsx.writeBuffer(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

export function Gstr1Page() {
  const toast = useToast();
  const [period, setPeriod] = useState(previousPeriod());
  const settings = useSettings();
  const sales = useSales(monthStart(period), monthEnd(period), true);
  const g = useMemo(() => (sales.data ? buildGstr1(String(settings.data?.gstin ?? ''), period, sales.data) : null), [sales.data, settings.data, period]);
  const missingSb = g?.exp.filter((r) => !r.exp?.sbNo || !r.exp?.port).length ?? 0;
  const missingHsn = (sales.data ?? []).flatMap((r) => r.lines).filter((l) => !/^\d{4,8}$/.test(l.hsn)).length;
  const Section = ({ title, count, value }: { title: string; count: number; value: number }) => (
    <tr><td>{title}</td><td className="num">{count}</td><td className="num">{inr(value)}</td></tr>
  );
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="GSTR-1" subtitle="Outward supplies — file to upload on the GST portal (Returns → GSTR-1 → Prepare offline → Upload)" />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <PeriodPicker value={period} onChange={setPeriod} label="Return period" />
        {g && <>
          <button className="btn-primary" disabled={!settings.data?.gstin} onClick={() => { download(`GSTR1_${fp(period)}_${settings.data?.gstin}.json`, JSON.stringify(g.json, null, 1), 'application/json'); toast('ok', 'GSTR-1 JSON downloaded'); }}><FileJson size={15} /> Download JSON (portal upload)</button>
          <button className="btn-secondary" onClick={() => gstr1Excel(period, g)}><FileSpreadsheet size={15} /> Excel (offline tool format)</button>
        </>}
      </div>
      {!settings.data?.gstin && <ErrorBox error="Enter your GSTIN in GST Settings first." />}
      <ErrorBox error={sales.error} />
      {!g ? <Loading /> : (
        <div className="space-y-4">
          {(missingSb > 0 || missingHsn > 0) && (
            <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
              {missingSb > 0 && <div>{missingSb} export invoice(s) have no shipping bill no / port code yet — table 6A can still be filed and updated later, but add them as soon as the shipping bill is issued.</div>}
              {missingHsn > 0 && <div>{missingHsn} line(s) have no valid HSN code — the HSN summary (table 12) needs it.</div>}
            </div>
          )}
          <div className="card overflow-x-auto">
            <table className="table">
              <thead><tr><th>Table</th><th className="num">Invoices / rows</th><th className="num">Taxable value</th></tr></thead>
              <tbody>
                <Section title="4A — B2B (registered buyers)" count={g.b2b.length} value={sum(g.b2b, (r) => r.taxable)} />
                <Section title={`5 — B2C large (inter-state, above ${inr(B2CL_LIMIT, 0)})`} count={g.b2cl.length} value={sum(g.b2cl, (r) => r.taxable)} />
                <Section title="6A — Exports" count={g.exp.length} value={sum(g.exp, (r) => r.taxable)} />
                <Section title="7 — B2C others (summary)" count={g.b2cs.length} value={sum(g.b2cs, (r) => num(r.txval))} />
                <Section title="12 — HSN summary (B2B incl. exports)" count={g.hsnB2b.length} value={sum(g.hsnB2b, (h) => h.txval)} />
                <Section title="12 — HSN summary (B2C)" count={g.hsnB2c.length} value={sum(g.hsnB2c, (h) => h.txval)} />
              </tbody>
            </table>
          </div>
          <div className="card overflow-x-auto">
            <div className="border-b border-ink-100 px-4 py-3 text-sm font-semibold text-ink-900">13 — Documents issued</div>
            <table className="table">
              <thead><tr><th>From</th><th>To</th><th className="num">Total</th><th className="num">Cancelled</th><th className="num">Net issued</th></tr></thead>
              <tbody>{g.docs.map((d) => <tr key={d.from}><td>{d.from}</td><td>{d.to}</td><td className="num">{d.totnum}</td><td className="num">{d.cancel}</td><td className="num">{d.net_issue}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="text-xs text-ink-400">Check the first upload in the GST offline tool (Open → Upload JSON / Import Excel) before filing; formats change from time to time. Values are in INR.</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// GSTR-3B
// ---------------------------------------------------------------------------------------------
export function Gstr3bPage() {
  const [period, setPeriod] = useState(previousPeriod());
  const [only2b, setOnly2b] = useState(false);
  const from = monthStart(period), to = monthEnd(period);
  const sales = useSales(from, to);
  const purchases = usePurchases(from, to);
  const twoB = useQuery({ queryKey: ['gst-2b', period], queryFn: async () => ((await supabase.from('gst_2b').select('data').eq('period', period).maybeSingle()).data?.data ?? null) as Row | null });
  const matched = useMemo(() => (twoB.data ? new Set(parse2b(twoB.data).map((x) => invKey(x.gstin, x.inum))) : undefined), [twoB.data]);
  const r = sales.data && purchases.data ? compute3b(sales.data, purchases.data, only2b ? matched ?? new Set() : undefined) : null;
  const T = ({ cols, rows }: { cols: string[]; rows: (string | number)[][] }) => (
    <table className="table"><thead><tr>{cols.map((c, i) => <th key={c} className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} className={j ? 'num' : ''}>{typeof c === 'number' ? inr(c) : c}</td>)}</tr>)}</tbody></table>
  );
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="GSTR-3B" subtitle="Monthly summary — type these figures into GSTR-3B on the GST portal" actions={<ExportButtons title={`GSTR-3B ${periodLabel(period)}`} />} />
      <div className="card mb-4 flex flex-wrap items-end gap-4 p-4">
        <PeriodPicker value={period} onChange={setPeriod} label="Return period" />
        <label className="flex items-center gap-2 pb-2.5 text-sm"><input type="checkbox" checked={only2b} onChange={(e) => setOnly2b(e.target.checked)} /> Claim ITC only for bills found in GSTR-2B {matched ? `(${matched.size} in 2B)` : '(2B not uploaded)'}</label>
      </div>
      <ErrorBox error={sales.error || purchases.error} />
      {!r ? <Loading /> : (
        <div className="space-y-4" data-report>
          <div className="card overflow-x-auto"><div className="border-b border-ink-100 px-4 py-3 text-sm font-semibold">3.1 Outward supplies</div>
            <T cols={['Nature of supplies', 'Taxable value', 'IGST', 'CGST', 'SGST']} rows={[
              ['(a) Outward taxable (other than zero, nil, exempt)', r.a.taxable, r.a.igst, r.a.cgst, r.a.sgst],
              ['(b) Zero rated (exports)', r.b.taxable, r.b.igst, 0, 0],
              ['(c) Nil rated / exempted', r.c.taxable, 0, 0, 0],
            ]} />
          </div>
          {r.pos.length > 0 && <div className="card overflow-x-auto"><div className="border-b border-ink-100 px-4 py-3 text-sm font-semibold">3.2 Inter-state supplies to unregistered persons</div>
            <T cols={['Place of supply', 'Taxable value', 'IGST']} rows={r.pos.map(([p, v]) => [p, v.taxable, v.igst])} /></div>}
          <div className="card overflow-x-auto"><div className="border-b border-ink-100 px-4 py-3 text-sm font-semibold">4 Eligible ITC — (A)(5) All other ITC ({r.itcCount} bills)</div>
            <T cols={['', 'IGST', 'CGST', 'SGST']} rows={[['ITC available', r.itc.igst, r.itc.cgst, r.itc.sgst], ['(C) Net ITC', r.itc.igst, r.itc.cgst, r.itc.sgst]]} /></div>
          <div className="card overflow-x-auto"><div className="border-b border-ink-100 px-4 py-3 text-sm font-semibold">6.1 Payment of tax</div>
            <T cols={['', 'IGST', 'CGST', 'SGST']} rows={[
              ['Tax payable', r.liability.igst, r.liability.cgst, r.liability.sgst],
              ['Paid through ITC', round2(r.liability.igst - r.cash.igst), round2(r.liability.cgst - r.cash.cgst), round2(r.liability.sgst - r.cash.sgst)],
              ['Paid in cash', r.cash.igst, r.cash.cgst, r.cash.sgst],
              ['ITC carried forward', r.carry.igst, r.carry.cgst, r.carry.sgst],
            ]} />
            <div className="px-4 pb-3 text-xs text-ink-400">Set-off order used: IGST credit → IGST, CGST, SGST; CGST credit → CGST, IGST; SGST credit → SGST, IGST. Exporters under LUT usually carry ITC forward and claim a refund (Export Refund page).</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// GSTR-2B reconciliation
// ---------------------------------------------------------------------------------------------
export function Gstr2bPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [period, setPeriod] = useState(previousPeriod());
  const [show, setShow] = useState('');
  const stored = useQuery({ queryKey: ['gst-2b', period], queryFn: async () => ((await supabase.from('gst_2b').select('data, file_name, uploaded_at').eq('period', period).maybeSingle()).data ?? null) as Row | null });
  // 2B can contain bills of earlier months; compare with books of the last 3 months
  const books = usePurchases(monthStart(lastMonths(18)[lastMonths(18).indexOf(period) + 2] ?? period), monthEnd(period));
  async function upload(file: File) {
    try {
      const json = JSON.parse(await file.text());
      const rtn = String(json?.data?.rtnprd ?? json?.rtnprd ?? '');
      if (rtn && rtn.length === 6 && `${rtn.slice(2)}-${rtn.slice(0, 2)}` !== period) {
        if (!confirm(`This file is for ${rtn.slice(0, 2)}/${rtn.slice(2)}. Save it for ${periodLabel(period)} anyway?`)) return;
      }
      if (!parse2b(json).length) return toast('err', 'No B2B invoices found — is this the GSTR-2B JSON from the portal?');
      const { error } = await supabase.from('gst_2b').upsert({ period, data: json, file_name: file.name, uploaded_at: new Date().toISOString() });
      if (error) throw new Error(errorMessage(error));
      qc.invalidateQueries({ queryKey: ['gst-2b'] });
      toast('ok', 'GSTR-2B saved');
    } catch (e) {
      toast('err', `Could not read the file: ${(e as Error).message}`);
    }
  }
  const twoB = stored.data?.data ? parse2b(stored.data.data) : [];
  const rows = useMemo(() => {
    const bookMap = new Map((books.data ?? []).filter((b) => b.gstin).map((b) => [invKey(b.gstin, b.bill_no), b]));
    const out: { key: string; status: 'MATCH' | 'DIFF' | 'ONLY_2B' | 'ONLY_BOOKS'; gstin: string; name: string; inum: string; date: string; tax2b: number; taxBooks: number }[] = [];
    const seen = new Set<string>();
    for (const x of twoB) {
      const k = invKey(x.gstin, x.inum);
      const b = bookMap.get(k);
      seen.add(k);
      const t2 = round2(x.igst + x.cgst + x.sgst);
      const tb = b ? round2(b.igst + b.cgst + b.sgst) : 0;
      out.push({ key: k, status: !b ? 'ONLY_2B' : Math.abs(t2 - tb) <= 1 ? 'MATCH' : 'DIFF', gstin: x.gstin, name: x.name || b?.supplier || '', inum: x.inum, date: x.date, tax2b: t2, taxBooks: tb });
    }
    for (const b of (books.data ?? []).filter((b) => b.gstin && b.bill_date >= monthStart(period) && b.bill_date <= monthEnd(period))) {
      const k = invKey(b.gstin, b.bill_no);
      if (!seen.has(k)) out.push({ key: k, status: 'ONLY_BOOKS', gstin: b.gstin, name: b.supplier, inum: b.bill_no, date: ddmmyyyy(b.bill_date), tax2b: 0, taxBooks: round2(b.igst + b.cgst + b.sgst) });
    }
    return out;
  }, [twoB, books.data, period]);
  const LABEL = { MATCH: ['Matched', 'green'], DIFF: ['Amount differs', 'gold'], ONLY_2B: ['In 2B, not in books', 'red'], ONLY_BOOKS: ['In books, not in 2B', 'red'] } as const;
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const list = rows.filter((r) => !show || r.status === show);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="GSTR-2B Reconciliation" subtitle="Download GSTR-2B (JSON) from the GST portal: Returns → GSTR-2B → Download JSON, then upload it here"
        actions={<ExportButtons title={`GSTR-2B reconciliation ${periodLabel(period)}`} landscape />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <PeriodPicker value={period} onChange={setPeriod} label="GSTR-2B period" />
        <label className="btn-primary cursor-pointer"><Upload size={15} /> Upload GSTR-2B JSON<input type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} /></label>
        {stored.data && <span className="pb-2 text-xs text-ink-400">{stored.data.file_name} · uploaded {dateFmt(stored.data.uploaded_at)}</span>}
      </div>
      {!stored.data ? <div className="card"><Empty>No GSTR-2B uploaded for {periodLabel(period)} yet.</Empty></div> : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <button className={`btn-sm ${!show ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setShow('')}>All {rows.length}</button>
            {(Object.keys(LABEL) as (keyof typeof LABEL)[]).map((s) => <button key={s} className={`btn-sm ${show === s ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setShow(s)}>{LABEL[s][0]} {count(s)}</button>)}
          </div>
          <div className="card overflow-x-auto" data-report>
            <table className="table">
              <thead><tr><th>Supplier</th><th>GSTIN</th><th>Invoice</th><th>Date</th><th className="num">Tax in 2B</th><th className="num">Tax in books</th><th>Status</th></tr></thead>
              <tbody>{list.map((r) => (
                <tr key={r.key + r.status}><td>{r.name}</td><td>{r.gstin}</td><td>{r.inum}</td><td>{r.date}</td><td className="num">{inr(r.tax2b)}</td><td className="num">{inr(r.taxBooks)}</td>
                  <td><Badge color={LABEL[r.status][1]}>{LABEL[r.status][0]}</Badge></td></tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-400">“In books, not in 2B”: the supplier has not filed / reported the bill yet — follow up before claiming ITC. “In 2B, not in books”: enter the bill in Inward or Expenses.</p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Export refund (RFD-01, Statement 3: export of goods without payment of tax)
// ---------------------------------------------------------------------------------------------
export function RefundPage() {
  const [from, setFrom] = useState(monthStart(previousPeriod()));
  const [to, setTo] = useState(monthEnd(previousPeriod()));
  const { data = [], isLoading, error } = useSales(from, to);
  const rows = data.filter((r) => r.type === 'EXP' && r.exp?.type === 'WOPAY');
  const purchases = usePurchases(from, to);
  const itc = sum((purchases.data ?? []).filter((p) => p.itc), (p) => p.igst + p.cgst + p.sgst);
  const sub = `${dateFmt(from)} – ${dateFmt(to)} · exports under LUT`;
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Export Refund — RFD-01 Statement 3" subtitle={sub} actions={<ExportButtons title="RFD-01 Statement 3" subtitle={sub} landscape />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="pb-2 text-sm text-ink-600">Zero-rated turnover <b>{inr(sum(rows, (r) => r.taxable))}</b> · ITC in the period <b>{inr(itc)}</b></div>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !rows.length ? <Empty>No exports under LUT in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Invoice no</th><th>Invoice date</th><th className="num">Invoice value (₹)</th><th>Goods/Services</th><th>Shipping bill no</th><th>Shipping bill date</th><th>Port code</th><th className="num">FOB value (₹)</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td>{r.doc_no}</td><td>{ddmmyyyy(r.date)}</td><td className="num">{inr(r.total)}</td><td>G</td>
                <td className={r.exp?.sbNo ? '' : 'text-rose-600'}>{r.exp?.sbNo || 'missing'}</td><td>{ddmmyyyy(r.exp?.sbDate)}</td><td>{r.exp?.port}</td><td className="num">{inr(r.exp?.fob)}</td></tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={2} className="text-right">Total</td><td className="num">{inr(sum(rows, (r) => r.total))}</td><td colSpan={4} /><td className="num">{inr(sum(rows, (r) => num(r.exp?.fob)))}</td></tr></tfoot>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-ink-400">Refund of unutilised ITC = (zero-rated turnover × net ITC) ÷ adjusted total turnover (Rule 89(4)). Your CA files RFD-01 on the portal with this statement.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// GST settings + period lock
// ---------------------------------------------------------------------------------------------
export function GstSettingsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useAuth();
  const settings = useSettings();
  const periods = useQuery({ queryKey: ['gst-periods'], queryFn: async () => ((await supabase.from('gst_periods').select('*')).data ?? []) as Row[] });
  const [edit, setEdit] = useState<Row | null>(null);
  const [editing, setEditing] = useState(false);
  const s = edit ?? settings.data ?? {};
  const set = (k: string, v: unknown) => setEdit({ ...s, [k]: v });
  async function save() {
    const rec = { ...s }; delete rec.updated_at;
    rec.gstin = String(rec.gstin ?? '').toUpperCase().trim() || null;
    const { error } = await supabase.from('gst_settings').upsert({ ...rec, id: 1, updated_at: new Date().toISOString() });
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'GST settings saved'); setEdit(null); setEditing(false); qc.invalidateQueries({ queryKey: ['gst-settings'] });
  }
  async function setPeriod(period: string, patch: Row) {
    const cur = (periods.data ?? []).find((p) => p.period === period) ?? {};
    const { error } = await supabase.from('gst_periods').upsert({ ...cur, period, ...patch });
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['gst-periods'] });
  }
  const text = (k: string, label: string, extra = '') => <Field label={label} className={extra}><input className="input" value={(s[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>;
  const date = (k: string, label: string) => <Field label={label}><input type="date" className="input" value={(s[k] as string) ?? ''} onChange={(e) => set(k, e.target.value || null)} /></Field>;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="GST Settings" subtitle="Company GST details, LUT and filing status" actions={editing
        ? <><button className="btn-secondary" onClick={() => { setEdit(null); setEditing(false); }}>Cancel</button><button className="btn-gold" onClick={save}><CheckCircle2 size={15} /> Save settings</button></>
        : <button className="btn-primary" onClick={() => setEditing(true)}>Edit</button>} />
      <fieldset disabled={!editing} className="card grid gap-4 p-5 md:grid-cols-3">
        {text('legal_name', 'Legal name')}{text('trade_name', 'Trade name')}{text('gstin', 'GSTIN')}
        <Field label="State"><select className="input" value={(s.state as string) ?? HOME_STATE} onChange={(e) => set('state', e.target.value)}>{STATES.map((x) => <option key={x}>{x}</option>)}</select></Field>
        {text('phone', 'Phone')}{text('email', 'Email')}
        <Field label="Address" className="md:col-span-3"><textarea className="input" rows={2} value={(s.address as string) ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>
        {text('lut_arn', 'LUT ARN (export without IGST)')}{date('lut_from', 'LUT valid from')}{date('lut_to', 'LUT valid to')}
        {text('bank_name', 'Bank name')}{text('bank_account', 'Account no')}{text('bank_ifsc', 'IFSC')}
        {text('sale_prefix', 'Domestic invoice prefix (info)')}
      </fieldset>
      <div className="card overflow-x-auto">
        <div className="border-b border-ink-100 px-4 py-3">
          <div className="text-sm font-semibold text-ink-900">Return filing & period lock</div>
          <div className="text-xs text-ink-400">After filing, lock the month: purchases, sales, expenses, payments and export invoices of that month can no longer be changed.</div>
        </div>
        <table className="table">
          <thead><tr><th>Month</th><th>GSTR-1 filed on</th><th>GSTR-1 ARN</th><th>GSTR-3B filed on</th><th>GSTR-3B ARN</th><th>Lock</th></tr></thead>
          <tbody>
            {lastMonths(13).filter((p) => p !== currentPeriod()).map((p) => {
              const r = (periods.data ?? []).find((x) => x.period === p) ?? {};
              const editable = can('gst_lock');
              return (
                <tr key={p}>
                  <td className="font-medium">{periodLabel(p)}</td>
                  <td><input type="date" className="input py-1" disabled={!editable} value={r.gstr1_filed ?? ''} onChange={(e) => setPeriod(p, { gstr1_filed: e.target.value || null })} /></td>
                  <td><input className="input py-1" disabled={!editable} defaultValue={r.gstr1_arn ?? ''} onBlur={(e) => e.target.value !== (r.gstr1_arn ?? '') && setPeriod(p, { gstr1_arn: e.target.value || null })} /></td>
                  <td><input type="date" className="input py-1" disabled={!editable} value={r.gstr3b_filed ?? ''} onChange={(e) => setPeriod(p, { gstr3b_filed: e.target.value || null })} /></td>
                  <td><input className="input py-1" disabled={!editable} defaultValue={r.gstr3b_arn ?? ''} onBlur={(e) => e.target.value !== (r.gstr3b_arn ?? '') && setPeriod(p, { gstr3b_arn: e.target.value || null })} /></td>
                  <td>{editable ? (r.locked
                    ? <button className="btn-secondary btn-sm" onClick={() => confirm(`Unlock ${periodLabel(p)}? Changes will be possible again.`) && setPeriod(p, { locked: false })}><Unlock size={13} /> Unlock</button>
                    : <button className="btn-secondary btn-sm" onClick={() => setPeriod(p, { locked: true, locked_at: new Date().toISOString() })}><Lock size={13} /> Lock</button>)
                    : r.locked ? <Badge color="gray">Locked</Badge> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-xs text-ink-400"><Download size={12} className="mr-1 inline" />Tip: download GSTR-1 / GSTR-3B / registers as Excel for your CA before locking.</div>
    </div>
  );
}
