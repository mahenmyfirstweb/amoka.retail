/**
 * India (Madurai warehouse) stock adjustment — damaged, expired, found, count corrections.
 *  + adds stock at the last purchase rate, − takes it out oldest-first (FIFO).
 *  Not a purchase or release: kept out of GST registers and supplier balances.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2, XCircle } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import type { Row } from '../lib/data';
import { dateFmt, isoDate } from '../lib/format';
import { Empty, ErrorBox, Field, Loading, PageHeader, useToast } from '../components/ui';

export const MADURAI_WAREHOUSE = 'Madurai Warehouse';
const TYPES = ['Damaged', 'Expired', 'Found / Extra', 'Stock count correction', 'Sample / Free issue', 'Internal use', 'Other'];
const inr = (n: unknown) => `₹ ${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qtyFmt = (n: unknown) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const num = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
const CAT: Record<string, string> = { GOODS: 'Product', STICKER: 'Sticker', COVER: 'Packing cover' };

function useInvalidate() {
  const qc = useQueryClient();
  return () => { for (const k of ['india-balance', 'india-ledger', 'india-adjustments', 'india-adjustment', 'india-old-stock']) qc.invalidateQueries({ queryKey: [k] }); };
}

// ---------------------------------------------------------------- list
export function IndiaAdjustList() {
  const nav = useNavigate();
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - 90 * 86400_000)));
  const [to, setTo] = useState(isoDate());
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['india-adjustments', from, to],
    queryFn: async () => {
      const { data, error } = await supabase.from('india_adjustments')
        .select('*, ins:india_purchases(lines:india_batches(qty, item:india_items(name, unit))), outs:india_releases(lines:india_release_lines(qty, item:india_items(name, unit)))')
        .gte('adj_date', from).lte('adj_date', to).order('adj_date', { ascending: false }).order('id', { ascending: false });
      if (error) throw new Error(errorMessage(error));
      return data as Row[];
    },
  });
  const summary = (r: Row) => [
    ...(r.ins as Row[] ?? []).flatMap((p) => (p.lines as Row[]).map((l) => `+${qtyFmt(l.qty)} ${l.item?.unit} ${l.item?.name}`)),
    ...(r.outs as Row[] ?? []).flatMap((p) => (p.lines as Row[]).map((l) => `−${qtyFmt(l.qty)} ${l.item?.unit} ${l.item?.name}`)),
  ].join(', ');
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Stock Adjustments" subtitle={`${MADURAI_WAREHOUSE} · damaged, expired, found or count corrections`}
        actions={<button className="btn-primary" onClick={() => nav('/india/adjustments/new')}><Plus size={16} /> Add Stock Adjustment</button>} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? <Loading /> : !data.length ? <Empty>No stock adjustments in this period.</Empty> : (
          <table className="table">
            <thead><tr><th>StockAdj No</th><th>Date</th><th>Location</th><th>Type</th><th>Items</th><th className="num">Added (cost)</th><th className="num">Removed (cost)</th><th>By</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="cursor-pointer" onClick={() => nav(`/india/adjustments/${r.id}`)}>
                  <td className="font-medium text-ink-900">{r.doc_no}</td>
                  <td>{dateFmt(r.adj_date)}</td>
                  <td>{MADURAI_WAREHOUSE}</td>
                  <td>{r.reason}</td>
                  <td className="max-w-96 truncate">{summary(r)}</td>
                  <td className="num text-emerald-700">{Number(r.value_in) ? inr(r.value_in) : ''}</td>
                  <td className="num text-rose-600">{Number(r.value_out) ? inr(r.value_out) : ''}</td>
                  <td>{r.created_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- item search (type name / code)
function ItemSearch({ items, onPick, autoFocus, placeholder }: { items: Row[]; onPick: (it: Row) => void; autoFocus?: boolean; placeholder?: string }) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const t = term.trim().toLowerCase();
  const list = useMemo(() => (t ? items.filter((i) => `${i.code ?? ''} ${i.name} ${i.size ?? ''} ${i.for_product ?? ''}`.toLowerCase().includes(t)) : items).slice(0, 30), [items, t]);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const pick = (it: Row) => { onPick(it); setTerm(''); setHi(0); };
  return (
    <div ref={ref} className="relative">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
      <input className="input pl-9" autoFocus={autoFocus} placeholder={placeholder ?? 'Search item name / code…'} value={term}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setTerm(e.target.value); setOpen(true); setHi(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter' && list[hi]) { e.preventDefault(); pick(list[hi]); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {open && list.length > 0 && (
        <div className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-ink-200 bg-white py-1 shadow-xl">
          {list.map((it, k) => (
            <button key={it.id} type="button" onMouseDown={(e) => { e.preventDefault(); pick(it); }} onMouseEnter={() => setHi(k)}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${k === hi ? 'bg-gold-50' : ''}`}>
              <span><span className="font-medium text-ink-900">{it.name}</span>{it.size && <span className="text-ink-500"> · {it.size}</span>}
                <span className="ml-2 text-xs text-ink-400">{[it.code, CAT[it.category ?? 'GOODS']].filter(Boolean).join(' · ')}</span></span>
              <span className={`shrink-0 text-xs font-semibold ${it.available > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{qtyFmt(it.available)} {it.unit}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- add
interface Line { item_id: number; code: string; name: string; unit: string; inHand: number; sign: 1 | -1; qty: string; remarks: string }

export function IndiaAdjustNew() {
  const nav = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const { can } = useAuth();
  const [date, setDate] = useState(isoDate());
  const [type, setType] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const bal = useQuery({ queryKey: ['india-balance', date], queryFn: () => rpc<Row[]>('india_stock_balance', { p_as_of: date }) });
  const items = useMemo(() => (bal.data ?? [])
    .filter((b) => ((b.category ?? 'GOODS') === 'GOODS' ? can('india_stock') : can('india_packing')))
    .map((b) => ({ ...b, id: Number(b.item_id), available: Number(b.available) })), [bal.data, can]);
  const avail = useMemo(() => new Map(items.map((i) => [i.id, i.available])), [items]);
  // stock in hand follows the date
  useEffect(() => { setLines((ls) => ls.map((l) => ({ ...l, inHand: avail.get(l.item_id) ?? 0 }))); }, [avail]);

  const add = (it: Row) => {
    if (lines.some((l) => l.item_id === it.id)) return toast('err', `${it.name} is already in the list`);
    setLines((ls) => [...ls, { item_id: it.id, code: it.code ?? '', name: it.size ? `${it.name} · ${it.size}` : it.name, unit: it.unit, inHand: it.available, sign: 1, qty: '', remarks: '' }]);
  };
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save() {
    setError(null);
    if (!type) return setError('Select the stock adjustment type');
    const active = lines.filter((l) => num(l.qty) > 0);
    if (!active.length) return setError('Enter the adjust quantity for at least one item');
    const short = active.find((l) => l.sign < 0 && num(l.qty) > l.inHand + 0.0005);
    if (short) return setError(`${short.name}: only ${qtyFmt(short.inHand)} ${short.unit} in stock on ${dateFmt(date)}`);
    setSaving(true);
    try {
      const r = await rpc<Row>('india_save_adjustment', {
        p: { adj_date: date, reason: type, notes: remarks, lines: active.map((l) => ({ item_id: l.item_id, qty: l.sign * num(l.qty), remarks: l.remarks })) },
      });
      invalidate();
      toast('ok', `${r.doc_no} saved`);
      nav(`/india/adjustments/${r.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Add Stock Adjustment" back="/india/adjustments"
        actions={<><button className="btn-secondary" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></>} />
      <div className="space-y-5">
        <ErrorBox error={error} />
        <div className="card p-5">
          <div className="mb-4 inline-block rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">Stock Adjustment</div>
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="StockAdj No"><input className="input" disabled value="Auto" /></Field>
            <Field label="StockAdj Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value || isoDate())} /></Field>
            <Field label="Location Name"><input className="input font-semibold" disabled value={MADURAI_WAREHOUSE} /></Field>
            <Field label="StockAdj Type">
              <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Select Stock Adjustment</option>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Remarks" className="md:col-span-2"><textarea className="input" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          </div>
        </div>

        <div className="card overflow-visible p-5">
          <div className="mb-4 inline-block rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">Products Info</div>
          <div className="mb-3"><ItemSearch items={items} onPick={add} autoFocus placeholder="+ Search item name / code to add…" /></div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead className="[&_th]:bg-brand-700 [&_th]:text-white">
                <tr>
                  <th>SNo</th><th>Product Name</th><th className="num">Stock In Hand</th><th>Type</th><th className="num">Adjust Qty</th><th className="num">New Stock</th><th>Remarks</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {!lines.length && <tr><td colSpan={8} className="py-10 text-center text-ink-400">Search an item above, or click + below</td></tr>}
                {lines.map((l, i) => {
                  const after = l.inHand + l.sign * num(l.qty);
                  return (
                    <tr key={l.item_id}>
                      <td className="text-ink-400">{i + 1}</td>
                      <td><div className="font-medium text-ink-900">{l.name}</div>{l.code && <div className="text-xs text-gold-700">Code: {l.code}</div>}</td>
                      <td className="num text-ink-600">{qtyFmt(l.inHand)} {l.unit}</td>
                      <td>
                        <select className={`input w-16 py-1.5 font-bold ${l.sign > 0 ? 'text-emerald-700' : 'text-rose-600'}`} value={l.sign} onChange={(e) => set(i, { sign: Number(e.target.value) as 1 | -1 })}>
                          <option value={1}>+</option>
                          <option value={-1}>−</option>
                        </select>
                      </td>
                      <td className="num"><div className="flex items-center justify-end gap-1"><input className="input num w-28 py-1.5" inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} /><span className="w-9 text-left text-xs text-ink-500">{l.unit}</span></div></td>
                      <td className={`num font-semibold ${after < 0 ? 'text-rose-600' : 'text-ink-900'}`}>{qtyFmt(after)} {l.unit}</td>
                      <td><input className="input py-1.5" value={l.remarks} onChange={(e) => set(i, { remarks: e.target.value })} /></td>
                      <td><button className="btn-ghost p-1.5 text-ink-400 hover:text-rose-600" title="Remove" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={15} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button type="button" title="Add product" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold-500 text-white shadow hover:bg-gold-600"
              onClick={() => setAdding((a) => !a)}>{adding ? <XCircle size={18} /> : <Plus size={18} />}</button>
            {adding
              ? <div className="flex-1"><ItemSearch items={items} onPick={add} autoFocus placeholder="Search item to add…" /></div>
              : <button type="button" className="text-sm font-medium text-ink-500 hover:text-ink-800" onClick={() => setAdding(true)}>Add product</button>}
          </div>
          <p className="mt-3 text-xs text-ink-500">+ adds stock at the last purchase rate. − takes stock out from the oldest purchase first.</p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- view
export function IndiaAdjustView() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const { data: r, isLoading, error } = useQuery({
    queryKey: ['india-adjustment', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('india_adjustments')
        .select('*, ins:india_purchases(lines:india_batches(id, qty, rate, value, item:india_items(code, name, size, unit))), outs:india_releases(lines:india_release_lines(id, qty, value, remarks, item:india_items(code, name, size, unit)))')
        .eq('id', Number(id)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  async function remove() {
    if (!r || !confirm(`Delete stock adjustment ${r.doc_no}? The stock goes back to how it was.`)) return;
    try { await rpc('india_delete_adjustment', { p_id: r.id }); invalidate(); toast('ok', `${r.doc_no} deleted`); nav('/india/adjustments', { replace: true }); }
    catch (e) { toast('err', (e as Error).message); }
  }
  if (isLoading) return <Loading />;
  if (error || !r) return <ErrorBox error={error ?? 'Not found'} />;
  const rows = [
    ...(r.ins as Row[]).flatMap((p) => (p.lines as Row[]).map((l): Row => ({ ...l, sign: 1, rate: Number(l.rate) }))),
    ...(r.outs as Row[]).flatMap((p) => (p.lines as Row[]).map((l): Row => ({ ...l, sign: -1, rate: Number(l.qty) ? Number(l.value) / Number(l.qty) : 0 }))),
  ];
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`Stock Adjustment ${r.doc_no}`} back="/india/adjustments"
        actions={<><button className="btn-ghost text-rose-600" onClick={remove}><Trash2 size={15} /> Delete</button><Link className="btn-primary" to="/india/adjustments/new"><Plus size={16} /> New</Link></>} />
      <div className="space-y-5">
        <div className="card grid gap-4 p-5 text-sm md:grid-cols-4">
          <div><div className="label">StockAdj No</div><div className="font-semibold text-ink-900">{r.doc_no}</div></div>
          <div><div className="label">StockAdj Date</div><div className="font-semibold text-ink-900">{dateFmt(r.adj_date)}</div></div>
          <div><div className="label">Location Name</div><div className="font-semibold text-ink-900">{MADURAI_WAREHOUSE}</div></div>
          <div><div className="label">StockAdj Type</div><div className="font-semibold text-ink-900">{r.reason}</div></div>
          {r.notes && <div className="md:col-span-4"><div className="label">Remarks</div><div className="whitespace-pre-wrap text-ink-800">{r.notes}</div></div>}
          <div className="md:col-span-4 text-xs text-ink-500">Entered by {r.created_by_name ?? '—'} on {dateFmt(r.created_at)}</div>
        </div>
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>SNo</th><th>Product Name</th><th>Type</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Value</th><th>Remarks</th></tr></thead>
            <tbody>
              {rows.map((l, i) => (
                <tr key={`${l.sign}-${l.id}`}>
                  <td className="text-ink-400">{i + 1}</td>
                  <td><div className="font-medium text-ink-900">{l.item?.name}{l.item?.size && ` · ${l.item.size}`}</div>{l.item?.code && <div className="text-xs text-gold-700">Code: {l.item.code}</div>}</td>
                  <td className={`text-lg font-bold ${l.sign > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{l.sign > 0 ? '+' : '−'}</td>
                  <td className="num font-semibold">{qtyFmt(l.qty)} {l.item?.unit}</td>
                  <td className="num">{inr(l.rate)}</td>
                  <td className="num">{inr(l.value)}</td>
                  <td>{l.remarks}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold"><td colSpan={5} className="text-right">Added</td><td className="num text-emerald-700">{inr(r.value_in)}</td><td /></tr>
              <tr className="font-semibold"><td colSpan={5} className="text-right">Removed</td><td className="num text-rose-600">{inr(r.value_out)}</td><td /></tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
