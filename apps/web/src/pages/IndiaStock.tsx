/**
 * India warehouse (Madurai) stock.
 *  Purchase intake  : date, supplier, bill no, items with qty, rate (without GST), GST.
 *  Release (outtake): what was taken for packing, when and how much — FIFO from the oldest purchase.
 *  Stock balance    : available quantity / value on any date (today, past or future), low stock.
 *  Item ledger      : every in / out with running balance.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { dateFmt, isoDate, round2 } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, SearchInput, useToast } from '../components/ui';
import { ExportButtons } from '../components/ExportButtons';

const inr = (n: unknown) => `₹ ${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qty = (n: unknown) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;

function useItems() {
  return useQuery({
    queryKey: ['india-items'],
    queryFn: async () => ((await supabase.from('india_items').select('id, code, name, unit, hsn, gst_rate, min_stock, is_active, category, size, for_product, purchase_price, purchase_cgst, purchase_sgst, purchase_igst, sell_price').order('name')).data ?? []) as Row[],
  });
}
function useBalance(asOf: string) {
  return useQuery({
    queryKey: ['india-balance', asOf],
    queryFn: () => rpc<Row[]>('india_stock_balance', { p_as_of: asOf }),
  });
}
const invalidateAll = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of ['india-balance', 'india-purchases', 'india-releases', 'india-ledger']) qc.invalidateQueries({ queryKey: [k] });
};

function ItemSelect({ items, value, onChange }: { items: Row[]; value: number | ''; onChange: (id: number | '') => void }) {
  return (
    <select className="input w-full py-1.5" value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>
      <option value="">Select item…</option>
      {([['GOODS', 'Goods']] as const).map(([c, label]) => { // products only — stickers / covers: Sticker & Cover Stock menu
        const list = items.filter((i) => (i.category ?? 'GOODS') === c && (i.is_active || i.id === value));
        return list.length ? <optgroup key={c} label={label}>{list.map((i) => <option key={i.id} value={i.id}>{i.name}{i.size ? ` · ${i.size}` : ''} ({i.unit})</option>)}</optgroup> : null;
      })}
    </select>
  );
}

// =============================================================================================
// Purchase intake
// =============================================================================================
export function IndiaPurchaseList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - 30 * 86400_000)));
  const [to, setTo] = useState(isoDate());
  const [open, setOpen] = useState<Row | null>(null);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['india-purchases', from, to],
    queryFn: async () => {
      const { data, error } = await supabase.from('india_purchases')
        .select('*, lines:india_batches(id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty, item:india_items(name, unit, hsn, category))')
        .is('adjustment_id', null).gte('purchase_date', from).lte('purchase_date', to).order('purchase_date', { ascending: false }).order('id', { ascending: false });
      if (error) throw new Error(errorMessage(error));
      // Products only: keep goods lines; documents with only stickers / covers are left out
      return (data as Row[]).map((r) => {
        const lines = (r.lines as Row[]).filter((l) => (l.item?.category ?? 'GOODS') === 'GOODS');
        const sum = (k: string) => lines.reduce((a, l) => a + Number(l[k] ?? 0), 0);
        return { ...r, lines, value: sum('value'), gst_amount: sum('gst_amount'), total: sum('total') } as Row;
      }).filter((r) => (r.lines as Row[]).length);
    },
  });
  const tot = data.reduce((a, r) => ({ v: a.v + Number(r.value), g: a.g + Number(r.gst_amount), t: a.t + Number(r.total) }), { v: 0, g: 0, t: 0 });
  async function remove(r: Row) {
    if (!confirm(`Delete purchase ${r.doc_no}?`)) return;
    try { await rpc('india_delete_purchase', { p_id: r.id }); toast('ok', 'Purchase deleted'); setOpen(null); invalidateAll(qc); }
    catch (e) { toast('err', (e as Error).message); }
  }
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Purchase Intake" subtitle="Stock received into the India warehouse (value without GST + GST)"
        actions={<><ExportButtons title="Purchase Intake" subtitle={`${dateFmt(from)} – ${dateFmt(to)}`} landscape /><button className="btn-primary" onClick={() => nav('/india/purchases/new')}><Plus size={16} /> New Purchase</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No purchases in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Doc no</th><th>Date</th><th>Supplier</th><th>Bill no</th><th>Items</th><th className="num">Value (excl. GST)</th><th className="num">GST</th><th className="num">Total</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setOpen(r)}>
                  <td className="font-medium text-ink-900">{r.doc_no}</td>
                  <td>{dateFmt(r.purchase_date)}</td>
                  <td>{r.supplier}</td>
                  <td>{r.bill_no}</td>
                  <td className="max-w-80 truncate">{(r.lines as Row[]).map((l) => `${l.item?.name} ${qty(l.qty)} ${l.item?.unit}`).join(', ')}</td>
                  <td className="num">{inr(r.value)}</td>
                  <td className="num">{inr(r.gst_amount)}</td>
                  <td className="num font-medium">{inr(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={5} className="text-right">Total</td><td className="num">{inr(tot.v)}</td><td className="num">{inr(tot.g)}</td><td className="num">{inr(tot.t)}</td></tr></tfoot>
          </table>
        )}
      </div>

      <Modal open={!!open} onClose={() => setOpen(null)} title={`Purchase ${open?.doc_no ?? ''}`} size="lg"
        footer={<><button className="btn-ghost mr-auto text-rose-600" onClick={() => open && remove(open)}><Trash2 size={15} /> Delete</button><button className="btn-secondary" onClick={() => open && nav(`/india/purchases/${open.id}/edit`)}><Pencil size={15} /> Edit</button><button className="btn-secondary" onClick={() => setOpen(null)}>Close</button></>}>
        {open && (
          <div className="space-y-3 text-sm">
            <div className="text-ink-600">{dateFmt(open.purchase_date)} · {open.supplier || '—'} {open.bill_no && `· Bill ${open.bill_no}`}{open.notes && ` · ${open.notes}`}</div>
            <table className="table">
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Value</th><th className="num">GST</th><th className="num">Total</th><th className="num">Still in stock</th></tr></thead>
              <tbody>
                {(open.lines as Row[]).map((l) => (
                  <tr key={l.id}>
                    <td>{l.item?.name} <span className="text-xs text-ink-400">{l.item?.hsn}</span></td>
                    <td className="num">{qty(l.qty)} {l.item?.unit}</td>
                    <td className="num">{inr(l.rate)}</td>
                    <td className="num">{inr(l.value)}</td>
                    <td className="num">{inr(l.gst_amount)} <span className="text-xs text-ink-400">({Number(l.gst_rate)}%)</span></td>
                    <td className="num">{inr(l.total)}</td>
                    <td className="num">{qty(l.remaining_qty)} {l.item?.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}

interface PLine { batch_id?: number; item_id: number | ''; qty: string; rate: string; value: string; valueTyped: boolean; cgst: string; sgst: string; igst: string }
const blankP = (): PLine => ({ item_id: '', qty: '', rate: '', value: '', valueTyped: false, cgst: '', sgst: '', igst: '' });

export function IndiaPurchaseNew() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: items = [] } = useItems();
  const [h, setH] = useState({ purchase_date: isoDate(), bill_date: isoDate(), supplier: '', bill_no: '', notes: '' });
  const [lines, setLines] = useState<PLine[]>(() => Array.from({ length: 5 }, blankP));
  const suppliers = useQuery({ queryKey: ['india-suppliers'], queryFn: async () => ((await supabase.from('india_suppliers').select('id, name, gstin, state').eq('is_active', true).order('name')).data ?? []) as Row[] });
  const supplier = (suppliers.data ?? []).find((x) => String(x.name).toLowerCase() === h.supplier.trim().toLowerCase());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const existing = useQuery({
    queryKey: ['india-purchase-edit', editId], enabled: !!editId, gcTime: 0,
    queryFn: async () => {
      const { data, error: e } = await supabase.from('india_purchases').select('*, lines:india_batches(*)').eq('id', editId!).single();
      if (e) throw new Error(errorMessage(e));
      return data as Row;
    },
  });
  const [docNo, setDocNo] = useState('');
  useEffect(() => {
    const d = existing.data;
    if (!d || docNo) return;
    setDocNo(String(d.doc_no));
    setH({ purchase_date: String(d.purchase_date), bill_date: String(d.bill_date ?? d.purchase_date), supplier: String(d.supplier ?? ''), bill_no: String(d.bill_no ?? ''), notes: String(d.notes ?? '') });
    setLines([...((d.lines ?? []) as Row[]).sort((a, b) => Number(a.line_no) - Number(b.line_no)).map((l) => ({
      batch_id: Number(l.id), item_id: Number(l.item_id), qty: String(Number(l.qty)), rate: Number(l.rate) ? String(Number(l.rate)) : '', value: '', valueTyped: false,
      cgst: String(Number(l.cgst_rate ?? 0)), sgst: String(Number(l.sgst_rate ?? 0)), igst: String(Number(l.igst_rate ?? 0)),
    })), blankP()]);
  }, [existing.data, docNo]);

  const calc = (l: PLine) => {
    // Price is optional: per unit (rate) or the total (value)
    const value = l.valueTyped ? round2(n(l.value)) : round2(n(l.qty) * n(l.rate));
    const c = round2((value * n(l.cgst)) / 100), s = round2((value * n(l.sgst)) / 100), g = round2((value * n(l.igst)) / 100);
    return { value, c, s, g, gst: c + s + g, total: round2(value + c + s + g) };
  };
  const setLine = (i: number, patch: Partial<PLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  /** Picking a product brings its purchase price and GST % from the product master. */
  const pick = (i: number, id: number | '') => {
    const x = items.find((y) => y.id === id);
    setLine(i, x ? {
      item_id: id, valueTyped: false, value: '',
      rate: Number(x.purchase_price) ? String(Number(x.purchase_price)) : '',
      cgst: String(Number(x.purchase_cgst ?? 0)), sgst: String(Number(x.purchase_sgst ?? 0)), igst: String(Number(x.purchase_igst ?? 0)),
    } : { item_id: id });
  };
  const filled = lines.filter((l) => l.item_id && n(l.qty) > 0);
  const tot = filled.reduce((a, l) => { const c = calc(l); return { v: a.v + c.value, c: a.c + c.c, s: a.s + c.s, g: a.g + c.g, t: a.t + c.total }; }, { v: 0, c: 0, s: 0, g: 0, t: 0 });
  const changed = filled.filter((l) => {
    const x = items.find((y) => y.id === l.item_id);
    const rate = l.valueTyped && n(l.qty) ? n(l.value) / n(l.qty) : n(l.rate);
    return x && rate > 0 && (Math.abs(rate - Number(x.purchase_price)) > 0.0001 || n(l.cgst) !== Number(x.purchase_cgst) || n(l.sgst) !== Number(x.purchase_sgst) || n(l.igst) !== Number(x.purchase_igst));
  });

  async function save() {
    setError(null);
    if (!filled.length) return setError('Enter at least one item with quantity');
    setSaving(true);
    try {
      const r = await rpc<Row>(editId ? 'india_edit_purchase' : 'india_save_purchase', {
        p: { ...h, id: editId ?? undefined, supplier_id: supplier?.id ?? null, lines: filled.map((l) => ({ batch_id: l.batch_id ?? null, item_id: l.item_id, qty: n(l.qty), rate: l.valueTyped ? '' : l.rate === '' ? '' : n(l.rate), value: l.valueTyped ? n(l.value) : '', cgst_rate: n(l.cgst), sgst_rate: n(l.sgst), igst_rate: n(l.igst) })) },
      });
      invalidateAll(qc);
      for (const k of ['india-items', 'india-items-cat']) qc.invalidateQueries({ queryKey: [k] });
      toast('ok', `Inward ${r.doc_no} ${editId ? 'updated' : 'saved'}${changed.length ? ` · price updated for ${changed.length} product(s)` : ''}`);
      nav('/india/purchases');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={editId ? `Edit Inward ${docNo}` : 'New Inward (Purchase)'} back="/india/purchases"
        actions={<button className="btn-gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : 'Save inward'}</button>} />
      <div className="space-y-4">
        <ErrorBox error={error ?? existing.error} />
        {editId && <div className="rounded-lg bg-sky-50 px-4 py-2 text-sm text-sky-800">If some of this stock was already released, the quantity can't go below what was released, and that line can't be removed or changed to another item.</div>}
        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <Field label="Goods received date *"><input type="date" className="input" value={h.purchase_date} onChange={(e) => setH({ ...h, purchase_date: e.target.value })} /></Field>
          <Field label="Supplier" hint={supplier ? (supplier.gstin ? `GSTIN ${supplier.gstin} · ${supplier.state}` : 'No GSTIN — no ITC') : h.supplier ? 'Not in the supplier list — add it in Master → Suppliers (India) for GST' : undefined}>
            <input className="input" list="india-sup" value={h.supplier} onChange={(e) => setH({ ...h, supplier: e.target.value })} />
            <datalist id="india-sup">{(suppliers.data ?? []).map((x) => <option key={x.id} value={x.name}>{x.gstin ?? ''}</option>)}</datalist>
          </Field>
          <Field label="Supplier bill no"><input className="input" value={h.bill_no} onChange={(e) => setH({ ...h, bill_no: e.target.value })} /></Field>
          <Field label="Supplier bill date" hint="Used for GST (purchase register / ITC)"><input type="date" className="input" value={h.bill_date} onChange={(e) => setH({ ...h, bill_date: e.target.value })} /></Field>
          <Field label="Notes" className="md:col-span-4"><input className="input" value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} /></Field>
        </div>
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 text-sm">
            <span className="text-ink-500">Price and GST % come from the product. Change them here if the price changed — the product is <b>updated for next time</b>. Price is without GST; CGST + SGST within Tamil Nadu, IGST from other states.</span>
            <div className="flex gap-2">
              <Link to="/india/master/goods" className="btn-secondary btn-sm">Products</Link>
              <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blankP()])}><Plus size={14} /> Row</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="table min-w-[1150px] table-fixed">
              <colgroup>
                <col style={{ width: 36 }} /><col /><col style={{ width: 130 }} /><col style={{ width: 115 }} /><col style={{ width: 125 }} />
                <col style={{ width: 72 }} /><col style={{ width: 72 }} /><col style={{ width: 72 }} /><col style={{ width: 110 }} /><col style={{ width: 125 }} /><col style={{ width: 40 }} />
              </colgroup>
              <thead><tr><th>#</th><th>Item</th><th className="num">Qty</th><th className="num">Rate / unit ₹</th><th className="num">Total value ₹</th><th className="num">CGST %</th><th className="num">SGST %</th><th className="num">IGST %</th><th className="num">GST ₹</th><th className="num">Total ₹</th><th /></tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const it = items.find((x) => x.id === l.item_id);
                  const c = calc(l);
                  const pct = (k: 'cgst' | 'sgst' | 'igst') => <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="decimal" value={l[k]} onChange={(e) => setLine(i, { [k]: e.target.value } as Partial<PLine>)} /></td>;
                  return (
                    <tr key={i}>
                      <td className="text-ink-400">{i + 1}</td>
                      <td className="px-1 py-1"><ItemSelect items={items} value={l.item_id} onChange={(id) => pick(i, id)} /></td>
                      <td className="px-1 py-1"><div className="flex items-center gap-1"><input className="input num w-full py-1.5" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /><span className="w-8 shrink-0 text-xs text-ink-400">{it?.unit}</span></div></td>
                      <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="decimal" value={l.rate} placeholder={l.valueTyped && n(l.qty) ? (n(l.value) / n(l.qty)).toFixed(2) : 'optional'} onChange={(e) => setLine(i, { rate: e.target.value, valueTyped: false })} /></td>
                      <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="decimal" placeholder="total" value={l.valueTyped ? l.value : c.value ? String(c.value) : ''} onChange={(e) => setLine(i, { value: e.target.value, valueTyped: e.target.value !== '' })} /></td>
                      {pct('cgst')}{pct('sgst')}{pct('igst')}
                      <td className="num whitespace-nowrap">{c.gst ? inr(c.gst) : ''}</td>
                      <td className="num whitespace-nowrap font-medium">{c.total ? inr(c.total) : ''}</td>
                      <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blankP()]))}><Trash2 size={15} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td colSpan={4} className="text-right">Total</td>
                  <td className="num whitespace-nowrap">{inr(tot.v)}</td>
                  <td className="num whitespace-nowrap text-xs" colSpan={3}>{[tot.c && `CGST ${inr(tot.c)}`, tot.s && `SGST ${inr(tot.s)}`, tot.g && `IGST ${inr(tot.g)}`].filter(Boolean).join(' · ')}</td>
                  <td className="num whitespace-nowrap">{inr(tot.c + tot.s + tot.g)}</td>
                  <td className="num whitespace-nowrap">{inr(tot.t)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          {changed.length > 0 && <div className="border-t border-ink-100 bg-gold-50 px-4 py-2 text-xs text-gold-800">New price / GST for {changed.length} product(s) — the product master will be updated when you save.</div>}
        </div>
      </div>
    </div>
  );
}

// =============================================================================================
// Release for packing (outtake)
// =============================================================================================
export function IndiaReleaseList() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - 30 * 86400_000)));
  const [to, setTo] = useState(isoDate());
  const [open, setOpen] = useState<Row | null>(null);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['india-releases', from, to],
    queryFn: async () => {
      const { data, error } = await supabase.from('india_releases')
        .select('*, lines:india_release_lines(id, qty, value, remarks, item:india_items(name, unit, category), alloc:india_release_alloc(qty, rate, batch:india_batches(purchase:india_purchases(doc_no, purchase_date, supplier))))')
        .is('adjustment_id', null).gte('release_date', from).lte('release_date', to).order('release_date', { ascending: false }).order('id', { ascending: false });
      if (error) throw new Error(errorMessage(error));
      // Products only (stickers / covers: Sticker & Cover Stock menu)
      return (data as Row[]).map((r) => { const lines = (r.lines as Row[]).filter((l) => (l.item?.category ?? 'GOODS') === 'GOODS'); return { ...r, lines, value: lines.reduce((a, l) => a + Number(l.value ?? 0), 0) } as Row; }).filter((r) => (r.lines as Row[]).length);
    },
  });
  async function remove(r: Row) {
    if (!confirm(`Delete release ${r.doc_no}? The quantities go back into stock.`)) return;
    try { await rpc('india_delete_release', { p_id: r.id }); toast('ok', 'Release deleted'); setOpen(null); invalidateAll(qc); }
    catch (e) { toast('err', (e as Error).message); }
  }
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Release for Packing" subtitle="Stock taken out of the India warehouse for packing (oldest purchase used first)"
        actions={<><ExportButtons title="Release for Packing" subtitle={`${dateFmt(from)} – ${dateFmt(to)}`} landscape /><button className="btn-primary" onClick={() => nav('/india/releases/new')}><Plus size={16} /> New Release</button></>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !data.length ? <Empty>No releases in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>Doc no</th><th>Date</th><th>Items released</th><th>Notes</th><th className="num">Value (cost)</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setOpen(r)}>
                  <td className="font-medium text-ink-900">{r.doc_no}</td>
                  <td>{dateFmt(r.release_date)}</td>
                  <td className="max-w-96 truncate">{(r.lines as Row[]).map((l) => `${l.item?.name} ${qty(l.qty)} ${l.item?.unit}`).join(', ')}</td>
                  <td>{r.notes}</td>
                  <td className="num">{inr(r.value)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={4} className="text-right">Total</td><td className="num">{inr(data.reduce((s, r) => s + Number(r.value), 0))}</td></tr></tfoot>
          </table>
        )}
      </div>

      <Modal open={!!open} onClose={() => setOpen(null)} title={`Release ${open?.doc_no ?? ''}`} size="lg"
        footer={<><button className="btn-ghost mr-auto text-rose-600" onClick={() => open && remove(open)}><Trash2 size={15} /> Delete</button><button className="btn-secondary" onClick={() => open && nav(`/india/releases/${open.id}/edit`)}><Pencil size={15} /> Edit</button><button className="btn-secondary" onClick={() => setOpen(null)}>Close</button></>}>
        {open && (
          <div className="space-y-3 text-sm">
            <div className="text-ink-600">{dateFmt(open.release_date)}{open.notes && ` · ${open.notes}`}</div>
            <table className="table">
              <thead><tr><th>Item</th><th className="num">Qty</th><th>Taken from purchase (FIFO)</th><th className="num">Cost</th></tr></thead>
              <tbody>
                {(open.lines as Row[]).map((l) => (
                  <tr key={l.id}>
                    <td>{l.item?.name}{l.remarks && <div className="text-xs text-ink-400">{l.remarks}</div>}</td>
                    <td className="num">{qty(l.qty)} {l.item?.unit}</td>
                    <td className="text-xs">{(l.alloc as Row[]).map((a, k) => <div key={k}>{a.batch?.purchase?.doc_no} ({dateFmt(a.batch?.purchase?.purchase_date)}{a.batch?.purchase?.supplier && `, ${a.batch.purchase.supplier}`}): {qty(a.qty)} × {inr(a.rate)}</div>)}</td>
                    <td className="num">{inr(l.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}

interface RLine { item_id: number | ''; qty: string; remarks: string }
const blankR = (): RLine => ({ item_id: '', qty: '', remarks: '' });

export function IndiaReleaseNew() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: items = [] } = useItems();
  const [h, setH] = useState({ release_date: isoDate(), notes: '' });
  const [lines, setLines] = useState<RLine[]>(() => Array.from({ length: 5 }, blankR));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const existing = useQuery({
    queryKey: ['india-release-edit', editId], enabled: !!editId, gcTime: 0,
    queryFn: async () => {
      const { data, error: e } = await supabase.from('india_releases').select('*, lines:india_release_lines(*)').eq('id', editId!).single();
      if (e) throw new Error(errorMessage(e));
      return data as Row;
    },
  });
  const [loaded, setLoaded] = useState<Row | null>(null);
  useEffect(() => {
    const d = existing.data;
    if (!d || loaded) return;
    setLoaded(d);
    setH({ release_date: String(d.release_date), notes: String(d.notes ?? '') });
    setLines([...((d.lines ?? []) as Row[]).sort((a, b) => Number(a.line_no) - Number(b.line_no)).map((l) => ({ item_id: Number(l.item_id), qty: String(Number(l.qty)), remarks: String(l.remarks ?? '') })), blankR()]);
  }, [existing.data, loaded]);
  const bal = useBalance(h.release_date);
  // when editing, this release's own quantities go back to stock first
  const avail = useMemo(() => {
    const m = new Map((bal.data ?? []).map((b) => [Number(b.item_id), Number(b.available)]));
    for (const l of (loaded?.lines ?? []) as Row[]) m.set(Number(l.item_id), (m.get(Number(l.item_id)) ?? 0) + Number(l.qty));
    return m;
  }, [bal.data, loaded]);
  const setLine = (i: number, patch: Partial<RLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.item_id && n(l.qty) > 0);
  // Same item on several rows counts together
  const asked = filled.reduce((m, l) => m.set(Number(l.item_id), (m.get(Number(l.item_id)) ?? 0) + n(l.qty)), new Map<number, number>());
  const over = [...asked].filter(([id, q]) => q > (avail.get(id) ?? 0) + 0.0005);

  async function save() {
    setError(null);
    if (!filled.length) return setError('Enter at least one item with quantity');
    if (over.length) return setError(`Not enough stock: ${over.map(([id]) => items.find((x) => x.id === id)?.name).join(', ')}`);
    setSaving(true);
    try {
      const r = await rpc<Row>(editId ? 'india_edit_release' : 'india_save_release', { p: { ...h, id: editId ?? undefined, lines: filled.map((l) => ({ item_id: l.item_id, qty: n(l.qty), remarks: l.remarks })) } });
      invalidateAll(qc);
      toast('ok', `Release ${r.doc_no} ${editId ? 'updated' : 'saved'}`);
      nav('/india/releases');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={editId ? `Edit Release ${loaded?.doc_no ?? ''}` : 'New Release for Packing'} back="/india/releases"
        actions={<button className="btn-gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : 'Save release'}</button>} />
      <div className="space-y-4">
        <ErrorBox error={error ?? existing.error} />
        <div className="card grid gap-4 p-5 md:grid-cols-3">
          <Field label="Release date *"><input type="date" className="input" value={h.release_date} onChange={(e) => setH({ ...h, release_date: e.target.value })} /></Field>
          <Field label="Notes (e.g. packing for container / shipment)" className="md:col-span-2"><input className="input" value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} /></Field>
        </div>
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 text-sm">
            <span className="text-ink-500">Available = stock on the release date. The oldest purchase is used first.</span>
            <button className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blankR()])}><Plus size={14} /> Row</button>
          </div>
          <div className="overflow-x-auto">
            <table className="table min-w-[800px] table-fixed">
              <colgroup><col style={{ width: 40 }} /><col /><col style={{ width: 150 }} /><col style={{ width: 170 }} /><col style={{ width: 260 }} /><col style={{ width: 44 }} /></colgroup>
              <thead><tr><th>#</th><th>Item</th><th className="num">Available</th><th className="num">Qty to release</th><th>Remarks</th><th /></tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const it = items.find((x) => x.id === l.item_id);
                  const a = l.item_id ? avail.get(Number(l.item_id)) ?? 0 : null;
                  const bad = l.item_id && (asked.get(Number(l.item_id)) ?? 0) > (a ?? 0) + 0.0005;
                  return (
                    <tr key={i}>
                      <td className="text-ink-400">{i + 1}</td>
                      <td className="px-1 py-1"><ItemSelect items={items} value={l.item_id} onChange={(id) => setLine(i, { item_id: id })} /></td>
                      <td className={`num ${a !== null && a <= 0 ? 'text-rose-600' : 'text-ink-600'}`}>{a === null ? '' : `${qty(a)} ${it?.unit ?? ''}`}</td>
                      <td className="px-1 py-1"><div className="flex items-center justify-end gap-1"><input className={`input num w-full py-1.5 ${bad ? 'border-rose-400 text-rose-700' : ''}`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /><span className="w-8 shrink-0 text-xs text-ink-400">{it?.unit}</span></div></td>
                      <td className="px-1 py-1"><input className="input w-full py-1.5" value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></td>
                      <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blankR()]))}><Trash2 size={15} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================================================
// Stock balance & ledger
// =============================================================================================
export function IndiaStockBalance() {
  const nav = useNavigate();
  const [asOf, setAsOf] = useState(isoDate());
  const [search, setSearch] = useState('');
  const [onlyStock, setOnlyStock] = useState(false);
  const [onlyLow, setOnlyLow] = useState(false);
  // Products only: stickers and packing covers have their own Sticker & Cover Stock menu.
  const { data = [], isLoading, error } = useBalance(asOf);
  const rows = data.filter((r) => (!search || `${r.code} ${r.name}`.toLowerCase().includes(search.toLowerCase())) && (r.category ?? 'GOODS') === 'GOODS' && (!onlyLow || r.is_low) && (!onlyStock || Number(r.available) > 0));
  const totalValue = rows.reduce((s, r) => s + Number(r.value), 0);
  const today = asOf === isoDate();
  const sub = `${today ? 'Today' : asOf > isoDate() ? 'Planned for' : 'As of'} ${dateFmt(asOf)} · stock value ${inr(totalValue)} (excl. GST)`;
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="India Stock Balance" subtitle={sub} actions={<ExportButtons title="India Stock Balance" subtitle={sub} landscape />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Stock on date" hint="Pick a future date to see what is available for packing then (includes purchases already entered for that date)">
          <input type="date" className="input" value={asOf} onChange={(e) => setAsOf(e.target.value || isoDate())} />
        </Field>
        <div className="w-64"><SearchInput value={search} onChange={setSearch} placeholder="Item…" /></div>
        <label className="flex items-center gap-2 pb-2.5 text-sm"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} /> Only items in stock</label>
        <label className="flex items-center gap-2 pb-2.5 text-sm text-rose-700"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Only below minimum</label>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !rows.length ? <Empty>No items yet. Add them in the Items list.</Empty> : (
          <table className="table">
            <thead><tr><th>Code</th><th>Item</th><th>HSN</th><th className="num">Purchased</th><th className="num">Released</th><th className="num">Available</th><th className="num">Value (FIFO)</th><th>Last purchase</th><th>Last release</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const low = !!r.is_low;
                return (
                  <tr key={r.item_id} className={`cursor-pointer ${low ? 'bg-rose-50 hover:bg-rose-100' : 'hover:bg-ink-50'}`} onClick={() => nav(`/india/ledger?item=${r.item_id}`)}>
                    <td>{r.code}</td>
                    <td className={`font-medium ${low ? 'text-rose-700' : 'text-ink-900'}`}>{r.name}{(r.size || r.for_product) && <div className="text-xs font-normal text-ink-400">{[r.for_product, r.size].filter(Boolean).join(' · ')}</div>}</td>
                    <td>{r.hsn}</td>
                    <td className="num">{qty(r.purchased)} {r.unit}</td>
                    <td className="num">{qty(r.released)} {r.unit}</td>
                    <td className={`num font-semibold ${Number(r.available) <= 0 ? 'text-rose-600' : 'text-ink-900'}`}>{qty(r.available)} {r.unit}</td>
                    <td className="num">{inr(r.value)}</td>
                    <td>{dateFmt(r.last_purchase)}</td>
                    <td>{dateFmt(r.last_release)}</td>
                    <td>{low && <Badge color="red">Low — order</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={6} className="text-right">Total value</td><td className="num">{inr(totalValue)}</td><td colSpan={3} /></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  );
}

export function IndiaLedger() {
  const [params, setParams] = useSearchParams();
  const { data: items = [] } = useItems();
  const itemId = Number(params.get('item')) || '';
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - 90 * 86400_000)));
  const [to, setTo] = useState(isoDate(new Date(Date.now() + 365 * 86400_000)));
  const item = items.find((i) => i.id === itemId);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['india-ledger', itemId, from, to],
    enabled: !!itemId,
    queryFn: () => rpc<Row[]>('india_stock_ledger', { p_item: itemId, p_from: from, p_to: to }),
  });
  const sub = item ? `${item.name} (${item.unit}) · ${dateFmt(from)} – ${dateFmt(to)}` : '';
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="India Stock Ledger" subtitle={sub} actions={item ? <ExportButtons title="India Stock Ledger" subtitle={sub} /> : undefined} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Item"><ItemSelect items={items} value={itemId} onChange={(id) => setParams(id ? { item: String(id) } : {})} /></Field>
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBox error={error} />
      {!itemId ? <div className="card"><Empty>Choose an item to see every purchase and release.</Empty></div> : (
        <div className="card overflow-x-auto" data-report>
          {isLoading ? <Loading /> : (
            <table className="table">
              <thead><tr><th>Date</th><th>Doc no</th><th>Type</th><th>Supplier / note</th><th className="num">In</th><th className="num">Out</th><th className="num">Rate</th><th className="num">Value</th><th className="num">Balance</th></tr></thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.seq} className={r.kind === 'OPENING' ? 'bg-ink-50 font-medium' : ''}>
                    <td>{r.kind === 'OPENING' ? '' : dateFmt(r.tx_date)}</td>
                    <td>{r.kind === 'OPENING' ? 'Opening balance' : r.doc_no}</td>
                    <td>{r.kind === 'IN' ? <Badge color="green">Purchase</Badge> : r.kind === 'OUT' ? <Badge color="gold">Release</Badge> : r.kind === 'ADJ_IN' ? <Badge color="blue">Adjust +</Badge> : r.kind === 'ADJ_OUT' ? <Badge color="red">Adjust −</Badge> : ''}</td>
                    <td>{r.party}</td>
                    <td className="num">{Number(r.qty_in) ? qty(r.qty_in) : ''}</td>
                    <td className="num">{Number(r.qty_out) ? qty(r.qty_out) : ''}</td>
                    <td className="num">{r.rate ? inr(r.rate) : ''}</td>
                    <td className="num">{r.value ? inr(r.value) : ''}</td>
                    <td className="num font-semibold">{qty(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
