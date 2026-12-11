/**
 * Sticker / packing cover register — simple inward and outward entry.
 *  Inward : Date, then rows of  S.No | Product name | Size | Qty received | Total value | Per piece price (auto)
 *  Outward: Date, then rows of  S.No | Product name | Size | In stock | Qty used | Note
 * A sticker / cover is identified by product + size; new combinations are created automatically.
 */
import { useMemo, useState } from 'react';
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
  const [lines, setLines] = useState<Line[]>(() => Array.from({ length: 8 }, blank));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<number | null>(null);

  /** Sticker photo for one row; saved into the sticker master when the page is saved. */
  async function uploadPhoto(i: number, file: File) {
    if (!/^image\/|application\/pdf/.test(file.type)) return setError('Choose an image (JPG / PNG) or a PDF');
    if (file.size > 10 * 1024 * 1024) return setError('File is bigger than 10 MB');
    setUploading(i);
    const path = `${kind}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
    const { error: e } = await supabase.storage.from('india-items').upload(path, file, { contentType: file.type });
    setUploading(null);
    if (e) return setError(`Upload failed: ${e.message}`);
    const url = supabase.storage.from('india-items').getPublicUrl(path).data.publicUrl;
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, image: url } : l)));
  }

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

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.product.trim() && n(l.qty) > 0);
  const totQty = filled.reduce((s, l) => s + n(l.qty), 0);
  const totVal = filled.reduce((s, l) => s + n(l.total), 0);

  /** Find the sticker / cover for product + size, or create it. */
  async function ensureItem(l: Line, used: Set<string>): Promise<Row> {
    const hit = find(l.product, l.size);
    if (hit) {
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
      const used = new Set<string>();
      const resolved: { item: Row; l: Line }[] = [];
      for (const l of filled) resolved.push({ item: inward ? await ensureItem(l, used) : find(l.product, l.size)!, l });
      if (inward) {
        await rpc('india_save_purchase', { p: { purchase_date: date, supplier, bill_no: billNo, notes: `${k.title} inward`,
          lines: resolved.map(({ item, l }) => ({ item_id: item.id, qty: n(l.qty), rate: '', value: l.total === '' ? '' : n(l.total), gst_rate: 0 })) } });
      } else {
        await rpc('india_save_release', { p: { release_date: date, notes: `${k.title} outward`,
          lines: resolved.map(({ item, l }) => ({ item_id: item.id, qty: n(l.qty), remarks: l.note })) } });
      }
      for (const key of ['india-balance', 'india-items-cat', 'india-items', 'india-old-stock', 'india-purchases', 'india-releases', 'india-ledger', 'india-history']) qc.invalidateQueries({ queryKey: [key] });
      toast('ok', `${k.title} ${inward ? 'inward' : 'outward'} saved — ${qty(totQty)} pcs`);
      nav(k.back);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`${k.title} ${inward ? 'Inward' : 'Outward'}`} subtitle={inward ? `${k.title}s received — the price per piece is worked out from the total value` : `${k.title}s taken for packing`} back={k.back}
        actions={<>
          <Link className="btn-secondary" to={`/india/${kind}/${inward ? 'outward' : 'inward'}`}>{inward ? 'Go to outward' : 'Go to inward'}</Link>
          <button className={inward ? 'btn-primary' : 'btn-gold'} disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : 'Save'}</button>
        </>} />
      <div className="space-y-4">
        <ErrorBox error={error} />
        <div className="card grid gap-4 p-5 md:grid-cols-4">
          <Field label="Date *"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          {inward && <Field label="Supplier (optional)"><input className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>}
          {inward && <Field label="Bill no (optional)"><input className="input" value={billNo} onChange={(e) => setBillNo(e.target.value)} /></Field>}
        </div>

        <datalist id="pk-products">{products.map((p) => <option key={p} value={p} />)}</datalist>
        <div className="card overflow-x-auto">
          <table className="table min-w-[940px] table-fixed">
            <colgroup>
              <col style={{ width: 56 }} /><col /><col style={{ width: 170 }} />
              {inward ? <><col style={{ width: 150 }} /><col style={{ width: 160 }} /><col style={{ width: 150 }} /></> : <><col style={{ width: 130 }} /><col style={{ width: 150 }} /><col style={{ width: 200 }} /></>}
              {inward && <col style={{ width: 84 }} />}
              <col style={{ width: 44 }} />
            </colgroup>
            <thead>
              <tr>
                <th>S.No</th><th>Product name</th><th>{k.title} size</th>
                {inward ? <><th className="num">Qty received</th><th className="num">Total value (₹)</th><th className="num">Price per {k.one}</th></>
                  : <><th className="num">In stock</th><th className="num">Qty used</th><th>Note</th></>}
                {inward && <th className="text-center">Image</th>}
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
                  <tr key={i}>
                    <td className="text-center text-ink-400">{i + 1}</td>
                    <td className="px-1 py-1"><input className="input w-full py-1.5" list="pk-products" placeholder="e.g. Tamarind" value={l.product} onChange={(e) => setLine(i, { product: e.target.value })} /></td>
                    <td className="px-1 py-1">
                      <input className="input w-full py-1.5" list={`pk-sizes-${i}`} placeholder="e.g. 10 x 15 cm" value={l.size} onChange={(e) => setLine(i, { size: e.target.value })} />
                      <datalist id={`pk-sizes-${i}`}>{sizes.map((s) => <option key={s} value={s} />)}</datalist>
                    </td>
                    {inward ? (
                      <>
                        <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                        <td className="px-1 py-1"><input className="input num w-full py-1.5" inputMode="decimal" placeholder="optional" value={l.total} onChange={(e) => setLine(i, { total: e.target.value })} /></td>
                        <td className="num font-medium">{per ? unitPrice(per) : ''}</td>
                      </>
                    ) : (
                      <>
                        <td className={`num ${avail !== null && avail <= 0 ? 'text-rose-600' : 'text-ink-600'}`}>{l.product.trim() ? (avail === null ? <span className="text-xs text-rose-600">not found</span> : qty(avail)) : ''}</td>
                        <td className="px-1 py-1"><input className={`input num w-full py-1.5 ${over ? 'border-rose-400 text-rose-700' : ''}`} inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                        <td className="px-1 py-1"><input className="input w-full py-1.5" value={l.note} onChange={(e) => setLine(i, { note: e.target.value })} /></td>
                      </>
                    )}
                    {inward && (
                      <td className="px-1 py-1">
                        {(() => {
                          const url = l.image || it?.image_url;
                          return (
                            <label title="Upload sticker image" className="mx-auto flex h-10 w-16 cursor-pointer items-center justify-center gap-1 overflow-hidden rounded-lg border border-dashed border-ink-300 bg-white text-[11px] text-ink-400 hover:border-brand-400 hover:bg-brand-50">
                              {uploading === i ? <Loader2 size={15} className="animate-spin" />
                                : url ? (isPdf(url) ? <span className="font-semibold text-rose-600">PDF</span> : <img src={url} alt="" className="h-full w-full object-contain" />)
                                : <><ImageUp size={14} /> Upload</>}
                              <input type="file" tabIndex={-1} accept="image/*,application/pdf" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadPhoto(i, file); e.target.value = ''; }} />
                            </label>
                          );
                        })()}
                      </td>
                    )}
                    <td><button tabIndex={-1} className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]))}><Trash2 size={15} /></button></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={3} className="text-right">Total</td>
                {inward ? (
                  <>
                    <td className="num">{qty(totQty)}</td>
                    <td className="num">{totVal ? inr(totVal) : ''}</td>
                    <td className="num">{totQty && totVal ? <span title="Average price per piece">{unitPrice(totVal / totQty)}</span> : ''}</td>
                  </>
                ) : <><td /><td className="num">{qty(totQty)}</td><td /></>}
                {inward && <td />}
                <td />
              </tr>
            </tfoot>
          </table>
          <div className="border-t border-ink-100 px-4 py-3">
            <button className="btn-secondary btn-sm" onClick={() => setLines((ls) => [...ls, blank()])}><Plus size={14} /> Add row</button>
          </div>
        </div>
      </div>
    </div>
  );
}
