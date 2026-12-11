/**
 * Sticker / packing cover register — simple inward and outward entry.
 *  Inward : Date, then rows of  S.No | Product name | Size | Qty received | Total value | Per piece price (auto)
 *  Outward: Date, then rows of  S.No | Product name | Size | In stock | Qty used | Note
 * A sticker / cover is identified by product + size; new combinations are created automatically.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageUp, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { isoDate } from '../lib/format';
import { ErrorBox, Field, PageHeader, useToast } from '../components/ui';

type Kind = 'STICKER' | 'COVER';
const KIND: Record<string, { cat: Kind; title: string; one: string; prefix: string; back: string }> = {
  stickers: { cat: 'STICKER', title: 'Sticker', one: 'sticker', prefix: 'STK', back: '/india/items/stickers' },
  covers: { cat: 'COVER', title: 'Packing Cover', one: 'cover', prefix: 'CVR', back: '/india/items/covers' },
};
const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
const inr = (v: number, digits = 2) => `₹ ${v.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const unitPrice = (v: number) => inr(v, v > 0 && v < 1 ? 4 : 2);
const qty = (v: unknown) => Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/×/g, 'x');

interface Line { product: string; size: string; qty: string; total: string; note: string; image: string }
const blank = (): Line => ({ product: '', size: '', qty: '', total: '', note: '', image: '' });
/** Strong, easy-to-see highlight on the box being typed in (Tab moves it to the next box). */
const CELL = 'input w-full py-1.5 focus:border-brand-500 focus:bg-brand-50/40 focus:ring-4 focus:ring-brand-200';
const isPdf = (u?: string | null) => !!u && /\.pdf($|\?)/i.test(u);

export function PackingRegister() {
  const { kind = 'stickers', dir = 'inward' } = useParams();
  const k = KIND[kind] ?? KIND.stickers;
  const inward = dir !== 'outward';
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [date, setDate] = useState(isoDate());
  const [supplier, setSupplier] = useState('');
  const [billNo, setBillNo] = useState('');
  const [lines, setLines] = useState<Line[]>(() => Array.from({ length: 3 }, blank));
  const [uploading, setUploading] = useState<number | null>(null);
  const focusRow = useRef<number | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  // after "Add row", put the cursor in the new row's product box
  useEffect(() => {
    if (focusRow.current === null) return;
    tableRef.current?.querySelector<HTMLInputElement>(`[data-row="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  }, [lines.length]);
  const addRow = () => { focusRow.current = lines.length; setLines((ls) => [...ls, blank()]); };
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const items = useQuery({
    queryKey: ['india-items-cat', k.cat],
    queryFn: async () => ((await supabase.from('india_items').select('*').eq('category', k.cat).order('name')).data ?? []) as Row[],
  });
  const goods = useQuery({
    queryKey: ['india-goods-names'],
    queryFn: async () => ((await supabase.from('india_items').select('name').eq('category', 'GOODS').eq('is_active', true).order('name')).data ?? []) as Row[],
  });
  const bal = useQuery({ queryKey: ['india-balance', date], queryFn: () => rpc<Row[]>('india_stock_balance', { p_as_of: date }) });
  const stock = useMemo(() => new Map((bal.data ?? []).map((b) => [Number(b.item_id), Number(b.available)])), [bal.data]);

  const find = (product: string, size: string) => (items.data ?? []).find((i) => norm(i.for_product || i.name) === norm(product) && norm(i.size) === norm(size));
  const products = useMemo(() => [...new Set([...(goods.data ?? []).map((g) => g.name), ...(items.data ?? []).map((i) => i.for_product).filter(Boolean)])].sort(), [goods.data, items.data]);
  const sizesFor = (product: string) => [...new Set((items.data ?? []).filter((i) => norm(i.for_product) === norm(product)).map((i) => i.size).filter(Boolean))];

  // typing in the last row adds a fresh empty row below it, so there is always one more row ready
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => {
    const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
    const last = next[next.length - 1];
    return last.product.trim() ? [...next, blank()] : next;
  });
  async function uploadPhoto(i: number, file: File) {
    if (!/^image\/|application\/pdf/.test(file.type)) return setError('Choose an image (JPG / PNG) or a PDF');
    if (file.size > 10 * 1024 * 1024) return setError('File is bigger than 10 MB');
    setUploading(i);
    const path = `${kind}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
    const { error: e } = await supabase.storage.from('india-items').upload(path, file, { contentType: file.type });
    setUploading(null);
    if (e) return setError(`Upload failed: ${e.message}`);
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, image: supabase.storage.from('india-items').getPublicUrl(path).data.publicUrl } : l)));
  }
  const filled = lines.filter((l) => l.product.trim() && n(l.qty) > 0);
  const totQty = filled.reduce((s, l) => s + n(l.qty), 0);
  const totVal = filled.reduce((s, l) => s + n(l.total), 0);

  /** Find the sticker / cover for product + size, or create it. */
  async function ensureItem(l: Line, used: Set<string>): Promise<Row> {
    const hit = find(l.product, l.size);
    if (hit) {
      // a new photo chosen on this row replaces the sticker's photo in the master
      if (l.image && l.image !== hit.image_url) await supabase.from('india_items').update({ image_url: l.image }).eq('id', hit.id);
      return hit;
    }
    const existing = new Set([...(items.data ?? []).map((i) => String(i.code)), ...used]);
    let no = (items.data ?? []).length + used.size + 1;
    let code = `${k.prefix}-${String(no).padStart(4, '0')}`;
    while (existing.has(code)) code = `${k.prefix}-${String(++no).padStart(4, '0')}`;
    used.add(code);
    const rec = { code, name: `${l.product.trim()} ${k.one}${l.size.trim() ? ` ${l.size.trim()}` : ''}`, category: k.cat, unit: 'PCS', for_product: l.product.trim(), size: l.size.trim() || null, image_url: l.image || null, gst_rate: 0, min_stock: 0, is_active: true };
    const { data, error: e } = await supabase.from('india_items').insert(rec).select('*').single();
    if (e) throw new Error(errorMessage(e));
    return data as Row;
  }

  async function save() {
    setError(null);
    if (!filled.length) return setError(`Enter at least one ${k.one}: product name and quantity`);
    if (!inward) {
      for (const l of filled) {
        const it = find(l.product, l.size);
        if (!it) return setError(`No ${k.one} "${l.product} ${l.size}" in stock`);
        if (n(l.qty) > (stock.get(it.id) ?? 0) + 0.0005) return setError(`${l.product} ${l.size}: only ${qty(stock.get(it.id))} in stock`);
      }
    }
    setSaving(true);
    try {
      let saved: Row | null = null;
      const used = new Set<string>();
      const resolved: { item: Row; l: Line }[] = [];
      for (const l of filled) resolved.push({ item: inward ? await ensureItem(l, used) : find(l.product, l.size)!, l });
      if (inward) {
        saved = await rpc<Row>('india_save_purchase', { p: { purchase_date: date, supplier, bill_no: billNo, notes: `${k.title} inward`,
          lines: resolved.map(({ item, l }) => ({ item_id: item.id, qty: n(l.qty), rate: '', value: l.total === '' ? '' : n(l.total), gst_rate: 0 })) } });
      } else {
        saved = await rpc<Row>('india_save_release', { p: { release_date: date, notes: `${k.title} outward`,
          lines: resolved.map(({ item, l }) => ({ item_id: item.id, qty: n(l.qty), remarks: l.note })) } });
      }
      for (const key of ['india-balance', 'india-items-cat', 'india-items', 'india-old-stock', 'india-purchases', 'india-releases', 'india-ledger', 'india-history']) qc.invalidateQueries({ queryKey: [key] });
      toast('ok', `${k.title} ${inward ? 'inward' : 'outward'} saved — ${qty(totQty)} pcs`);
      nav(saved?.id ? `/india/${kind}/${dir}/${saved.id}` : `/india/${kind}/${dir}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`New ${k.title} ${inward ? 'Inward' : 'Outward'}`} subtitle={inward ? `${k.title}s received — the price per piece is worked out from the total value` : `${k.title}s taken for packing`} back={`/india/${kind}/${dir}`}
        actions={<>
          <Link className="btn-secondary" to={`/india/${kind}/${dir}`}>{inward ? 'Past inward entries' : 'Past outward entries'}</Link>
          <button className={inward ? 'btn-primary' : 'btn-gold'} disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : 'Save'}</button>
        </>} />
      <div className="space-y-4">
        <ErrorBox error={error} />
        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <Field label="Date *"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          {inward && <Field label="Supplier (optional)"><input className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>}
          {inward && <Field label="Bill no (optional)"><input className="input" value={billNo} onChange={(e) => setBillNo(e.target.value)} /></Field>}
        </div>

        <div className="card overflow-visible">
          <table ref={tableRef} className="table min-w-[920px] table-fixed">
            <colgroup>
              <col style={{ width: 48 }} /><col style={{ width: 64 }} /><col /><col style={{ width: 170 }} />
              {inward ? <><col style={{ width: 130 }} /><col style={{ width: 140 }} /><col style={{ width: 150 }} /><col style={{ width: 140 }} /></> : <><col style={{ width: 130 }} /><col style={{ width: 150 }} /><col style={{ width: 200 }} /></>}
              <col style={{ width: 44 }} />
            </colgroup>
            <thead>
              <tr>
                <th>S.No</th><th>Photo</th><th>Product name</th><th>{k.title} size</th>
                {inward ? <><th className="num">Old stock</th><th className="num">Qty received</th><th className="num">Total value (₹)</th><th className="num">Price per {k.one}</th></>
                  : <><th className="num">In stock</th><th className="num">Qty used</th><th>Note</th></>}
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const it = l.product.trim() ? find(l.product, l.size) : undefined;
                const per = n(l.qty) > 0 && n(l.total) > 0 ? n(l.total) / n(l.qty) : 0;
                const avail = it ? stock.get(it.id) ?? 0 : null;
                const over = !inward && avail !== null && n(l.qty) > avail + 0.0005;
                const sizes = sizesFor(l.product);
                return (
                  <tr key={i} data-row={i} className="transition-colors focus-within:bg-gold-50">
                    <td className="text-center text-ink-400">{i + 1}</td>
                    <td className="px-1 py-1">
                      {(() => {
                        const url = l.image || it?.image_url;
                        return (
                          <label title={inward ? 'Upload the sticker photo' : ''} className={`flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg border bg-white ${inward ? 'cursor-pointer border-dashed border-ink-300 hover:border-brand-400 hover:bg-brand-50' : 'border-ink-100'}`}>
                            {uploading === i ? <Loader2 size={16} className="animate-spin text-ink-400" />
                              : url ? (isPdf(url) ? <span className="text-[10px] font-semibold text-rose-600">PDF</span> : <img src={url} alt="" className="h-full w-full object-contain" />)
                              : <ImageUp size={16} className="text-ink-300" />}
                            {inward && <input type="file" tabIndex={-1} accept="image/*,application/pdf" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadPhoto(i, file); e.target.value = ''; }} />}
                          </label>
                        );
                      })()}
                    </td>
                    <td className="px-1 py-1">
                      <ProductCombo value={l.product} items={items.data ?? []} products={products} stock={stock}
                        onChange={(v) => setLine(i, { product: v })} onPick={(product, size) => setLine(i, { product, size })} />
                    </td>
                    <td className="px-1 py-1">
                      <input className={CELL} list={`pk-sizes-${i}`} placeholder="e.g. 10 x 15 cm" value={l.size} onChange={(e) => setLine(i, { size: e.target.value })} />
                      <datalist id={`pk-sizes-${i}`}>{sizes.map((s) => <option key={s} value={s} />)}</datalist>
                    </td>
                    {inward ? (
                      <>
                        <td className="num">
                          {!l.product.trim() ? '' : avail === null
                            ? <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">New {k.one}</span>
                            : <div><span className="font-semibold text-ink-800">{qty(avail)}</span>
                                {n(l.qty) > 0 && <div className="text-[11px] text-emerald-700">after: <b>{qty(avail + n(l.qty))}</b></div>}</div>}
                        </td>
                        <td className="px-1 py-1"><input className={`${CELL} num`} inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                        <td className="px-1 py-1"><input className={`${CELL} num`} inputMode="decimal" placeholder="optional" value={l.total} onChange={(e) => setLine(i, { total: e.target.value })} /></td>
                        <td className="num font-medium">{per ? unitPrice(per) : ''}</td>
                      </>
                    ) : (
                      <>
                        <td className={`num ${avail !== null && avail <= 0 ? 'text-rose-600' : 'text-ink-600'}`}>{l.product.trim() ? (avail === null ? <span className="text-xs text-rose-600">not found</span> : qty(avail)) : ''}</td>
                        <td className="px-1 py-1"><input className={`${CELL} num ${over ? 'border-rose-400 text-rose-700' : ''}`} inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                        <td className="px-1 py-1"><input className={CELL} value={l.note} onChange={(e) => setLine(i, { note: e.target.value })} /></td>
                      </>
                    )}
                    <td><button tabIndex={-1} title="Remove row" className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]))}><Trash2 size={15} /></button></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4} className="text-right">Total</td>
                {inward ? (
                  <>
                    <td />
                    <td className="num">{qty(totQty)}</td>
                    <td className="num">{totVal ? inr(totVal) : ''}</td>
                    <td className="num">{totQty && totVal ? <span title="Average price per piece">{unitPrice(totVal / totQty)}</span> : ''}</td>
                  </>
                ) : <><td /><td className="num">{qty(totQty)}</td><td /></>}
                <td />
              </tr>
            </tfoot>
          </table>
          <div className="border-t border-ink-100 px-4 py-3">
            <button className="btn-secondary btn-sm" onClick={addRow}><Plus size={14} /> Add row</button>
            <span className="ml-3 text-xs text-ink-400">A new empty row appears by itself when you type in the last row. Type the first letters of a product to pick a saved {k.one}.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Product box with suggestions from the server: type the first letters and saved stickers / covers
 * (with size, photo and stock) and product names show below. Arrow keys + Enter pick one; picking a saved
 * sticker also fills its size.
 */
function ProductCombo({ value, items, products, stock, onChange, onPick }: {
  value: string; items: Row[]; products: string[]; stock: Map<number, number>;
  onChange: (v: string) => void; onPick: (product: string, size: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const q = value.trim().toLowerCase();
  const options = useMemo(() => {
    const saved = items.filter((i) => i.is_active !== false).map((i) => ({ product: String(i.for_product || i.name), size: String(i.size ?? ''), image: i.image_url as string | null, stock: stock.get(Number(i.id)), saved: true }));
    const names = products.filter((p) => !saved.some((x) => x.product.toLowerCase() === p.toLowerCase())).map((p) => ({ product: p, size: '', image: null, stock: undefined, saved: false }));
    const all = [...saved, ...names];
    if (!q) return all.slice(0, 12);
    const starts = all.filter((o) => o.product.toLowerCase().startsWith(q));
    const has = all.filter((o) => !o.product.toLowerCase().startsWith(q) && `${o.product} ${o.size}`.toLowerCase().includes(q));
    return [...starts, ...has].slice(0, 12);
  }, [items, products, stock, q]);
  const pick = (o: { product: string; size: string }) => { onPick(o.product, o.size); setOpen(false); };
  return (
    <div className="relative">
      <input className={CELL} placeholder="Type first letters…" value={value} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !options.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(options.length - 1, h + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); pick(options[hi]); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {open && q && options.length > 0 && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-72 w-[26rem] overflow-y-auto rounded-xl border border-ink-200 bg-white py-1 shadow-xl">
          {options.map((o, j) => (
            <button type="button" key={`${o.product}|${o.size}|${j}`} tabIndex={-1}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHi(j)}
              className={`flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm ${j === hi ? 'bg-brand-50' : ''}`}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-ink-100 bg-white">
                {o.image && !isPdf(o.image) ? <img src={o.image} alt="" className="h-full w-full object-contain" /> : <ImageUp size={14} className="text-ink-200" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink-900">{o.product}</span>
                <span className="block text-xs text-ink-400">{o.saved ? (o.size ? `Size ${o.size}` : 'No size') : 'Product (new sticker)'}</span>
              </span>
              {o.stock !== undefined && <span className="shrink-0 text-xs text-ink-500">{qty(o.stock)} in stock</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
