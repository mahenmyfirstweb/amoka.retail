/**
 * Sticker / packing cover inward & outward — list of past entries (like Stock Adjustment Management)
 * and the details of one entry. "New" opens the entry page (PackingRegister).
 *  /india/stickers/inward        list      /india/stickers/inward/new   entry      /india/stickers/inward/12   details
 */
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, ImageUp, Plus, Trash2, Pencil } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { useAuth } from '../lib/auth';
import { usePageCan } from '../lib/pageCan';
import { dateFmt, dateTimeFmt, isoDate } from '../lib/format';
import { Empty, ErrorBox, Loading, PageHeader, useToast } from '../components/ui';
import { useUrlState } from '../lib/urlState';

const KIND: Record<string, { cat: string; title: string; one: string }> = {
  stickers: { cat: 'STICKER', title: 'Sticker', one: 'sticker' },
  covers: { cat: 'COVER', title: 'Packing Cover', one: 'cover' },
};
const qty = (v: unknown) => Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const inr = (v: unknown, d = 2) => `₹ ${Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const unitPrice = (v: number) => inr(v, v > 0 && v < 1 ? 4 : 2);
const isPdf = (u?: string | null) => !!u && /\.pdf($|\?)/i.test(u);
const ITEM = 'item:india_items!inner(id, code, name, for_product, size, unit, image_url, category)';

function Pic({ url, size = 'h-9 w-9' }: { url?: string | null; size?: string }) {
  if (!url) return <span className={`${size} flex shrink-0 items-center justify-center rounded-md border border-ink-100 bg-ink-50 text-ink-300`}><ImageUp size={14} /></span>;
  if (isPdf(url)) return <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className={`${size} flex shrink-0 items-center justify-center rounded-md bg-rose-50 text-rose-600`}><FileText size={15} /></a>;
  return <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="shrink-0"><img src={url} alt="" className={`${size} rounded-md border border-ink-100 bg-white object-contain`} /></a>;
}

function useDocs(kind: string, inward: boolean, from: string, to: string) {
  const k = KIND[kind] ?? KIND.stickers;
  return useQuery({
    queryKey: [inward ? 'india-purchases' : 'india-releases', 'packing', k.cat, from, to],
    queryFn: async () => {
      let q = inward
        ? supabase.from('india_purchases').select(`id, doc_no, purchase_date, supplier, bill_no, notes, created_at, lines:india_batches!inner(id, qty, rate, value, ${ITEM})`).is('adjustment_id', null)
        : supabase.from('india_releases').select(`id, doc_no, release_date, notes, created_at, lines:india_release_lines!inner(id, qty, value, remarks, ${ITEM})`);
      q = q.eq('lines.item.category', k.cat);
      const dateCol = inward ? 'purchase_date' : 'release_date';
      if (from) q = q.gte(dateCol, from);
      if (to) q = q.lte(dateCol, to);
      const { data, error } = await q.order(dateCol, { ascending: false }).order('id', { ascending: false }).limit(500);
      if (error) throw new Error(errorMessage(error));
      return (data ?? []) as Row[];
    },
  });
}

export function PackingList() {
  const { kind = 'stickers', dir = 'inward' } = useParams();
  const k = KIND[kind] ?? KIND.stickers;
  const inward = dir !== 'outward';
  const nav = useNavigate();
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const [search, setSearch] = useUrlState('q');
  const [from, setFrom] = useUrlState('from', isoDate(new Date(Date.now() - 90 * 86400_000)));
  const [to, setTo] = useUrlState('to');
  const docs = useDocs(kind, inward, from, to);
  const rows = (docs.data ?? []).filter((d) => !search || `${d.doc_no} ${d.supplier ?? ''} ${d.bill_no ?? ''} ${(d.lines as Row[]).map((l) => `${l.item?.for_product} ${l.item?.name}`).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const sum = (d: Row, f: string) => (d.lines as Row[]).reduce((s, l) => s + Number(l[f] ?? 0), 0);
  const totQty = rows.reduce((s, d) => s + sum(d, 'qty'), 0);
  const totVal = rows.reduce((s, d) => s + sum(d, 'value'), 0);
  const base = `/india/${kind}/${dir}`;
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={`${k.title} ${inward ? 'Inward' : 'Outward'}`} subtitle={`${rows.length} entries · ${qty(totQty)} pcs${totVal ? ` · ${inr(totVal)}` : ''}`}
        actions={<>
          <Link className="btn-secondary" to={`/india/${kind}/${inward ? 'outward' : 'inward'}`}>{inward ? 'Go to outward' : 'Go to inward'}</Link>
          {canDo('add', 'india_packing') && <button className={inward ? 'btn-primary' : 'btn-gold'} onClick={() => nav(`${base}/new`)}><Plus size={16} /> New {k.one} {inward ? 'inward' : 'outward'}</button>}
        </>} />
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-3">
        <input className="input w-64" placeholder={`Doc no, ${inward ? 'supplier, ' : ''}product…`} value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-ink-500">From <input type="date" className="input w-40" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm text-ink-500">To <input type="date" className="input w-40" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn-secondary btn-sm" onClick={() => { setFrom('2000-01-01'); setTo(''); setSearch(''); }}>Show all</button>
      </div>
      <ErrorBox error={docs.error} />
      <div className="card overflow-x-auto">
        {docs.isLoading ? <Loading /> : !rows.length ? <Empty>No {k.one} {inward ? 'inward' : 'outward'} in these dates. Click “New”.</Empty> : (
          <table className="table">
            <thead><tr>
              <th>Doc no</th><th>Date</th>{inward && <><th>Supplier</th><th>Bill no</th></>}<th>{k.title}s</th>
              <th className="num">Qty</th>{inward && <><th className="num">Total value</th><th className="num">Avg price</th></>}<th>Entered</th>
            </tr></thead>
            <tbody>
              {rows.map((d) => {
                const lines = d.lines as Row[];
                const q = sum(d, 'qty'), v = sum(d, 'value');
                return (
                  <tr key={d.id} className="cursor-pointer" onClick={() => nav(`${base}/${d.id}`)}>
                    <td className="font-medium text-brand-700">{d.doc_no}</td>
                    <td className="whitespace-nowrap">{dateFmt(inward ? d.purchase_date : d.release_date)}</td>
                    {inward && <><td>{d.supplier || '—'}</td><td>{d.bill_no || '—'}</td></>}
                    <td>
                      <div className="flex items-center gap-1.5">
                        {lines.slice(0, 4).map((l) => <Pic key={l.id} url={l.item?.image_url} size="h-8 w-8" />)}
                        <span className="ml-1 text-xs text-ink-500">{lines.length} {lines.length === 1 ? k.one : `${k.one}s`}{lines.length > 4 ? ` (+${lines.length - 4})` : ''}</span>
                      </div>
                    </td>
                    <td className="num font-semibold">{qty(q)}</td>
                    {inward && <><td className="num">{v ? inr(v) : '—'}</td><td className="num">{v && q ? unitPrice(v / q) : '—'}</td></>}
                    <td className="whitespace-nowrap text-xs text-ink-400">{dateTimeFmt(d.created_at)}</td>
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

export function PackingDocView() {
  const { kind = 'stickers', dir = 'inward', docId } = useParams();
  const k = KIND[kind] ?? KIND.stickers;
  const inward = dir !== 'outward';
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const base = `/india/${kind}/${dir}`;
  const doc = useQuery({
    queryKey: [inward ? 'india-purchases' : 'india-releases', 'packing-doc', docId],
    queryFn: async () => {
      const { data, error } = inward
        ? await supabase.from('india_purchases').select(`*, lines:india_batches(id, line_no, qty, rate, value, remaining_qty, ${ITEM.replace('!inner', '')})`).eq('id', Number(docId)).single()
        : await supabase.from('india_releases').select(`*, lines:india_release_lines(id, line_no, qty, value, remarks, ${ITEM.replace('!inner', '')})`).eq('id', Number(docId)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  if (doc.isLoading) return <Loading />;
  if (doc.error || !doc.data) return <div className="p-6"><ErrorBox error={doc.error ?? 'Not found'} /></div>;
  const d = doc.data;
  const lines = ((d.lines ?? []) as Row[]).sort((a, b) => Number(a.line_no) - Number(b.line_no));
  const totQ = lines.reduce((s, l) => s + Number(l.qty), 0);
  const totV = lines.reduce((s, l) => s + Number(l.value), 0);
  async function remove() {
    if (!confirm(`Delete ${d.doc_no}? The stock goes back as it was before.`)) return;
    try {
      await rpc(inward ? 'india_delete_purchase' : 'india_delete_release', { p_id: d.id });
      for (const key of ['india-balance', 'india-items-cat', 'india-purchases', 'india-releases', 'india-ledger', 'india-history', 'india-old-stock']) qc.invalidateQueries({ queryKey: [key] });
      toast('ok', `${d.doc_no} deleted`);
      nav(base, { replace: true });
    } catch (e) { toast('err', (e as Error).message); }
  }
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`${k.title} ${inward ? 'Inward' : 'Outward'} · ${d.doc_no}`} subtitle={`${dateFmt(inward ? d.purchase_date : d.release_date)} · entered ${dateTimeFmt(d.created_at)}`} back={base}
        actions={<>
          {canDo('edit', 'india_packing') && <button className="btn-secondary" onClick={() => nav(`${base}/${d.id}/edit`)}><Pencil size={15} /> Edit</button>}
          {canDo('delete', 'india_packing') && <button className="btn-secondary text-rose-600" onClick={remove}><Trash2 size={15} /> Delete</button>}
          {canDo('add', 'india_packing') && <button className={inward ? 'btn-primary' : 'btn-gold'} onClick={() => nav(`${base}/new`)}><Plus size={16} /> New {inward ? 'inward' : 'outward'}</button>}
        </>} />
      <div className="card mb-4 grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
        <Info label="Date" value={dateFmt(inward ? d.purchase_date : d.release_date)} />
        {inward && <Info label="Supplier" value={d.supplier} />}
        {inward && <Info label="Bill no" value={d.bill_no} />}
        <Info label={`${k.title}s`} value={`${lines.length} · ${qty(totQ)} pcs`} />
        {inward && <Info label="Total value" value={totV ? inr(totV) : null} />}
        {!inward && d.notes && <Info label="Note" value={d.notes} />}
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr>
            <th className="w-12">S.No</th><th className="w-16">Image</th><th>Product</th><th>{k.title} size</th>
            <th className="num">{inward ? 'Qty received' : 'Qty used'}</th>
            {inward ? <><th className="num">Price per {k.one}</th><th className="num">Total value</th><th className="num">Still in stock</th></> : <><th className="num">Cost</th><th>Note</th></>}
          </tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id}>
                <td className="text-ink-400">{i + 1}</td>
                <td><Pic url={l.item?.image_url} size="h-12 w-12" /></td>
                <td><div className="font-medium text-ink-900">{l.item?.for_product || l.item?.name}</div><div className="text-xs text-ink-400">{l.item?.code}</div></td>
                <td>{l.item?.size || '—'}</td>
                <td className="num font-semibold">{qty(l.qty)}</td>
                {inward ? <>
                  <td className="num">{Number(l.rate) ? unitPrice(Number(l.rate)) : '—'}</td>
                  <td className="num">{Number(l.value) ? inr(l.value) : '—'}</td>
                  <td className="num text-ink-500">{qty(l.remaining_qty)}</td>
                </> : <>
                  <td className="num">{Number(l.value) ? inr(l.value) : '—'}</td>
                  <td>{l.remarks || '—'}</td>
                </>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="font-semibold">
            <td colSpan={4} className="text-right">Total</td><td className="num">{qty(totQ)}</td>
            {inward ? <><td className="num">{totV && totQ ? unitPrice(totV / totQ) : ''}</td><td className="num">{totV ? inr(totV) : ''}</td><td /></> : <><td className="num">{totV ? inr(totV) : ''}</td><td /></>}
          </tr></tfoot>
        </table>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><div className="text-xs text-ink-400">{label}</div><div className="mt-0.5 text-sm font-medium text-ink-900">{value || '—'}</div></div>;
}
