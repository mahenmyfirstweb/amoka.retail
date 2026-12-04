/**
 * India warehouse item lists: Goods, Stickers, Packing covers.
 *  - Stickers: which product, size, artwork upload, minimum level.
 *  - Packing covers: size, photo, minimum level.
 *  Stock in / out uses Purchase Intake (inward) and Release (outward) — same as goods.
 *  LowStockAlert: items at or below their minimum level (dashboard + India home), shown in red.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, FileText, ImageUp, Pencil, Plus, Search } from 'lucide-react';
import { supabase, rpc, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { useAuth } from '../lib/auth';
import { dateFmt, isoDate } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';
import { ExportButtons } from '../components/ExportButtons';

export type Category = 'GOODS' | 'STICKER' | 'COVER';
export const CATEGORY: Record<Category, { title: string; one: string; path: string; unit: string }> = {
  GOODS: { title: 'Goods Items', one: 'Item', path: 'goods', unit: 'KG' },
  STICKER: { title: 'Stickers', one: 'Sticker', path: 'stickers', unit: 'PCS' },
  COVER: { title: 'Packing Covers', one: 'Packing cover', path: 'covers', unit: 'PCS' },
};
const UNITS = ['KG', 'PCS', 'CTN', 'BAG', 'BOX', 'LTR', 'NOS', 'PKT'];
const qty = (n: unknown) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const inr = (n: unknown) => `₹ ${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const isPdf = (u?: string | null) => !!u && /\.pdf($|\?)/i.test(u);

function useBalanceToday() {
  return useQuery({ queryKey: ['india-balance', isoDate()], queryFn: () => rpc<Row[]>('india_stock_balance', { p_as_of: isoDate() }) });
}

function Thumb({ url, size = 'h-12 w-12' }: { url?: string | null; size?: string }) {
  if (!url) return <div className={`${size} flex items-center justify-center rounded-lg bg-ink-50 text-ink-300`}><ImageUp size={16} /></div>;
  if (isPdf(url)) return <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className={`${size} flex items-center justify-center rounded-lg bg-rose-50 text-rose-600`}><FileText size={18} /></a>;
  return <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><img src={url} alt="" className={`${size} rounded-lg border border-ink-100 bg-white object-contain`} /></a>;
}

// ---------------------------------------------------------------------------------------------
// Item list per category
// ---------------------------------------------------------------------------------------------
export function IndiaItemsPage() {
  const { cat = 'goods' } = useParams();
  const category = ((Object.keys(CATEGORY) as Category[]).find((k) => CATEGORY[k].path === cat) ?? 'GOODS') as Category;
  const meta = CATEGORY[category];
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [params] = useSearchParams();
  const [onlyLow, setOnlyLow] = useState(params.get('low') === '1');
  useEffect(() => { setOnlyLow(params.get('low') === '1'); setSearch(''); }, [cat, params]);
  const [edit, setEdit] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = useQuery({
    queryKey: ['india-items-cat', category],
    queryFn: async () => ((await supabase.from('india_items').select('*').eq('category', category).order('name')).data ?? []) as Row[],
  });
  const bal = useBalanceToday();
  const stock = new Map((bal.data ?? []).map((b) => [Number(b.item_id), b]));
  const goods = useQuery({
    queryKey: ['india-goods-names'],
    enabled: category !== 'GOODS',
    queryFn: async () => ((await supabase.from('india_items').select('name').eq('category', 'GOODS').eq('is_active', true).order('name')).data ?? []) as Row[],
  });
  const rows = (items.data ?? []).filter((r) => {
    const s = stock.get(r.id);
    const low = s?.is_low;
    return (!search || `${r.code} ${r.name} ${r.for_product ?? ''} ${r.size ?? ''}`.toLowerCase().includes(search.toLowerCase())) && (!onlyLow || low);
  });
  const lowCount = (items.data ?? []).filter((r) => stock.get(r.id)?.is_low).length;

  async function upload(file: File) {
    if (!/^image\/|application\/pdf/.test(file.type)) return toast('err', 'Choose an image (JPG / PNG) or a PDF');
    if (file.size > 10 * 1024 * 1024) return toast('err', 'File is bigger than 10 MB');
    setBusy(true);
    const path = `${meta.path}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
    const { error: e } = await supabase.storage.from('india-items').upload(path, file, { contentType: file.type });
    setBusy(false);
    if (e) return toast('err', `Upload failed: ${e.message}`);
    setEdit((p) => ({ ...p, image_url: supabase.storage.from('india-items').getPublicUrl(path).data.publicUrl }));
  }
  async function save() {
    if (!edit) return;
    setError(null);
    if (!String(edit.code ?? '').trim() || !String(edit.name ?? '').trim()) return setError('Enter the code and name');
    const rec: Row = {
      code: String(edit.code).trim().toUpperCase(), name: String(edit.name).trim(), category,
      unit: edit.unit || meta.unit, hsn: edit.hsn || null, gst_rate: Number(edit.gst_rate) || 0, min_stock: Number(edit.min_stock) || 0,
      for_product: edit.for_product || null, size: edit.size || null, image_url: edit.image_url || null, notes: edit.notes || null,
      is_active: edit.is_active !== false,
    };
    setBusy(true);
    const { error: e } = edit.id ? await supabase.from('india_items').update(rec).eq('id', edit.id) : await supabase.from('india_items').insert(rec);
    setBusy(false);
    if (e) return setError(/duplicate|unique/i.test(e.message) ? `Code ${rec.code} is already used` : errorMessage(e));
    toast('ok', `${meta.one} saved`);
    setEdit(null);
    for (const k of ['india-items-cat', 'india-items', 'india-balance', 'india-goods-names']) qc.invalidateQueries({ queryKey: [k] });
  }

  const packing = category !== 'GOODS';
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={meta.title} subtitle={lowCount ? `${lowCount} below minimum level — order now` : `${items.data?.length ?? 0} ${meta.title.toLowerCase()}`}
        actions={<>
          <button className="btn-secondary" onClick={() => nav('/india/purchases/new')}><ArrowDownToLine size={15} /> Inward</button>
          <button className="btn-secondary" onClick={() => nav('/india/releases/new')}><ArrowUpFromLine size={15} /> Outward</button>
          {can('india_stock') && <button className="btn-primary" onClick={() => setEdit({ unit: meta.unit, is_active: true, gst_rate: packing ? 18 : 5 })}><Plus size={16} /> New {meta.one.toLowerCase()}</button>}
        </>} />
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-4">
        <div className="relative w-72"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-300" /><input className="input pl-9" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Only below minimum</label>
      </div>
      <ErrorBox error={items.error} />
      <div className="card overflow-x-auto">
        {items.isLoading ? <Loading /> : !rows.length ? <Empty>No {meta.title.toLowerCase()} yet.</Empty> : (
          <table className="table">
            <thead><tr>
              {packing && <th className="w-16" />}<th>Code</th><th>Name</th>{packing && <th>For product</th>}{packing && <th>Size</th>}
              <th className="num">Available</th><th className="num">Minimum</th><th className="num">Last price</th><th>Last inward</th><th>Last outward</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const s = stock.get(r.id);
                const low = !!s?.is_low;
                return (
                  <tr key={r.id} className={`cursor-pointer ${low ? 'bg-rose-50 hover:bg-rose-100' : 'hover:bg-ink-50'}`} onClick={() => nav(`/india/ledger?item=${r.id}`)}>
                    {packing && <td><Thumb url={r.image_url} /></td>}
                    <td>{r.code}</td>
                    <td className={`font-medium ${low ? 'text-rose-700' : 'text-ink-900'}`}>{r.name}{!r.is_active && <span className="ml-2 text-xs text-ink-400">(inactive)</span>}</td>
                    {packing && <td>{r.for_product}</td>}
                    {packing && <td>{r.size}</td>}
                    <td className={`num font-semibold ${low ? 'text-rose-600' : ''}`}>{qty(s?.available)} {r.unit}</td>
                    <td className="num">{Number(r.min_stock) ? `${qty(r.min_stock)} ${r.unit}` : '—'}</td>
                    <td className="num">{Number(s?.last_rate) ? inr(s?.last_rate) : '—'}</td>
                    <td>{dateFmt(s?.last_purchase)}</td>
                    <td>{dateFmt(s?.last_release)}</td>
                    <td className="whitespace-nowrap">
                      {low && <Badge color="red">Low — order</Badge>}
                      {can('india_stock') && <button className="btn-ghost ml-1 p-1.5" onClick={(e) => { e.stopPropagation(); setEdit({ ...r }); }}><Pencil size={14} /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${meta.one.toLowerCase()}` : `New ${meta.one.toLowerCase()}`} size="lg"
        footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn-gold" disabled={busy} onClick={save}>Save</button></>}>
        {edit && (
          <div className="grid gap-4 md:grid-cols-2">
            <ErrorBox error={error} />
            <Field label="Code *"><input className="input uppercase" value={edit.code ?? ''} placeholder={category === 'STICKER' ? 'STK-TAM-1KG' : category === 'COVER' ? 'CVR-5KG' : 'TAM'} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Name *"><input className="input" value={edit.name ?? ''} placeholder={category === 'STICKER' ? 'Tamarind 1 kg front sticker' : category === 'COVER' ? '5 kg printed cover' : 'Tamarind'} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            {packing && (
              <>
                <Field label="For which product">
                  <input className="input" list="india-goods" value={edit.for_product ?? ''} onChange={(e) => setEdit({ ...edit, for_product: e.target.value })} />
                  <datalist id="india-goods">{(goods.data ?? []).map((g) => <option key={g.name} value={g.name} />)}</datalist>
                </Field>
                <Field label="Size"><input className="input" value={edit.size ?? ''} placeholder={category === 'STICKER' ? '10 x 15 cm' : '30 x 45 cm, 5 kg'} onChange={(e) => setEdit({ ...edit, size: e.target.value })} /></Field>
                <div className="md:col-span-2">
                  <div className="mb-1 text-xs font-medium tracking-wide text-ink-500">{category === 'STICKER' ? 'Sticker artwork' : 'Photo'} (JPG / PNG / PDF, up to 10 MB)</div>
                  <div className="flex items-center gap-3">
                    <Thumb url={edit.image_url} size="h-20 w-20" />
                    <label className="btn-secondary btn-sm cursor-pointer"><ImageUp size={14} /> {edit.image_url ? 'Change' : 'Upload'}
                      <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
                    </label>
                    {edit.image_url && <button className="btn-ghost btn-sm text-rose-600" onClick={() => setEdit({ ...edit, image_url: null })}>Remove</button>}
                    {busy && <span className="text-xs text-ink-400">Uploading…</span>}
                  </div>
                </div>
              </>
            )}
            <Field label="Unit"><select className="input" value={edit.unit ?? meta.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="Minimum level (alert below this)"><input className="input" inputMode="decimal" value={edit.min_stock ?? ''} onChange={(e) => setEdit({ ...edit, min_stock: e.target.value })} /></Field>
            <Field label="HSN code"><input className="input" value={edit.hsn ?? ''} onChange={(e) => setEdit({ ...edit, hsn: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="GST %"><input className="input" inputMode="decimal" value={edit.gst_rate ?? ''} onChange={(e) => setEdit({ ...edit, gst_rate: e.target.value })} /></Field>
            <Field label="Notes" className="md:col-span-2"><input className="input" value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_active !== false} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active</label>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Low stock alert (dashboard + India home)
// ---------------------------------------------------------------------------------------------
export function LowStockAlert() {
  const { can } = useAuth();
  const allowed = can('india_stock');
  const { data = [] } = useQuery({
    queryKey: ['india-balance', isoDate()],
    enabled: allowed,
    queryFn: () => rpc<Row[]>('india_stock_balance', { p_as_of: isoDate() }),
  });
  if (!allowed) return null;
  const low = data.filter((r) => r.is_low);
  if (!low.length) return null;
  // Summary only — the item details are on each page (opened already filtered to the low items).
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-rose-50 px-5 py-4 ring-1 ring-rose-200">
      <AlertTriangle size={18} className="text-rose-600" />
      <span className="font-semibold text-rose-800">India warehouse: {low.length} item{low.length > 1 ? 's' : ''} below minimum — please order</span>
      <div className="flex flex-wrap gap-2">
        {(['STICKER', 'COVER', 'GOODS'] as Category[]).map((c) => {
          const k = low.filter((r) => (r.category ?? 'GOODS') === c).length;
          return k ? (
            <Link key={c} to={`/india/items/${CATEGORY[c].path}?low=1`} className="rounded-full bg-white px-3 py-1 text-sm font-medium text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
              {CATEGORY[c].title}: {k} →
            </Link>
          ) : null;
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Export shipments (Stock Intake) — status summary for the home page / dashboard
// ---------------------------------------------------------------------------------------------
const SHIP: Record<string, { label: string; color: 'gray' | 'gold' | 'green' | 'red'; tone: string }> = {
  DRAFT: { label: 'Preparing', color: 'gray', tone: 'text-ink-700' },
  SUBMITTED: { label: 'Sent / in transit', color: 'gold', tone: 'text-gold-700' },
  APPROVED: { label: 'Received in Singapore', color: 'green', tone: 'text-emerald-700' },
  REJECTED: { label: 'Sent back', color: 'red', tone: 'text-rose-700' },
};
export function ExportShipmentStatus() {
  const { can } = useAuth();
  const allowed = can('stock_intake');
  const { data = [] } = useQuery({
    queryKey: ['intakes', 'home'],
    enabled: allowed,
    refetchInterval: 60_000,
    queryFn: async () => ((await supabase.from('stock_intakes')
      .select('id, intake_no, status, ready_date, shipment_ref, origin, container_no, arrival_date, submitted_at, approved_at, lines:stock_intake_lines(qty)')
      .order('id', { ascending: false }).limit(200)).data ?? []) as Row[],
  });
  if (!allowed) return null;
  const count = (st: string) => data.filter((r) => r.status === st).length;
  const recent = data.slice(0, 5);
  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-semibold text-ink-900">Export shipments → Singapore</div>
        <Link to="/intake" className="text-xs font-medium text-gold-700 hover:underline">All shipments →</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const).map((st) => (
          <Link key={st} to={`/intake?status=${st}`} className="rounded-xl bg-ink-50 p-3 hover:bg-ink-100">
            <div className={`text-2xl font-semibold ${SHIP[st].tone}`}>{count(st)}</div>
            <div className="text-xs text-ink-500">{SHIP[st].label}</div>
          </Link>
        ))}
      </div>
      {recent.length > 0 && (
        <table className="table mt-4">
          <thead><tr><th>Shipment</th><th>Ready / sent</th><th>Container</th><th className="num">Items</th><th>Status</th></tr></thead>
          <tbody>
            {recent.map((r) => (
              <tr key={r.id}>
                <td><Link to={`/intake/${r.id}`} className="font-medium text-ink-900 hover:underline">{r.intake_no}</Link>{r.shipment_ref && <span className="text-xs text-ink-400"> · {r.shipment_ref}</span>}</td>
                <td>{dateFmt(r.ready_date)}{r.origin && <span className="text-xs text-ink-400"> · {r.origin}</span>}</td>
                <td>{r.container_no || '—'}</td>
                <td className="num">{(r.lines as Row[] | null)?.length ?? 0}</td>
                <td>
                  <Badge color={SHIP[r.status]?.color ?? 'gray'}>{SHIP[r.status]?.label ?? r.status}</Badge>
                  {r.status === 'APPROVED' && r.arrival_date && <div className="text-[11px] text-ink-400">arrived {dateFmt(r.arrival_date)}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Home page for exporter / warehouse staff. */
export function IndiaHome() {
  const { profile } = useAuth();
  const bal = useBalanceToday();
  const rows = bal.data ?? [];
  const sum = (c: Category) => rows.filter((r) => (r.category ?? 'GOODS') === c);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title={`Welcome${profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}`} subtitle={`India warehouse · ${dateFmt(new Date())}`} />
      <LowStockAlert />
      <ExportShipmentStatus />
      <OldStockSummary />
      <div className="grid gap-4 md:grid-cols-3">
        {(['GOODS', 'STICKER', 'COVER'] as Category[]).map((c) => {
          const list = sum(c);
          const low = list.filter((r) => r.is_low).length;
          return (
            <Link key={c} to={`/india/items/${CATEGORY[c].path}`} className="card block p-5 hover:ring-2 hover:ring-gold-200">
              <div className="text-xs font-semibold uppercase tracking-wide text-ink-400">{CATEGORY[c].title}</div>
              <div className="mt-1 text-2xl font-semibold text-ink-900">{list.length}</div>
              <div className={`text-sm ${low ? 'font-medium text-rose-600' : 'text-ink-500'}`}>{low ? `${low} below minimum` : 'All above minimum'}</div>
            </Link>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link className="btn-primary" to="/india/purchases/new"><ArrowDownToLine size={15} /> Inward (purchase)</Link>
        <Link className="btn-secondary" to="/india/releases/new"><ArrowUpFromLine size={15} /> Outward (release)</Link>
        <Link className="btn-secondary" to="/india/stock">Stock balance</Link>
        <Link className="btn-secondary" to="/export-invoices">Commercial invoices</Link>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Old stock: inward batches still in the warehouse (not yet released for packing) for many days
// ---------------------------------------------------------------------------------------------
const AGE_KEY = 'amoka.india.oldDays';
const AGE_OPTIONS = [15, 30, 45, 60, 90];
const getAgeDays = () => { try { return Number(localStorage.getItem(AGE_KEY)) || 30; } catch { return 30; } };
const daysSince = (d: string) => Math.floor((new Date(isoDate()).getTime() - new Date(d).getTime()) / 86400_000);

function useOldStock(minDays: number) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ['india-old-stock', minDays],
    enabled: can('india_stock'),
    queryFn: async () => {
      const cutoff = isoDate(new Date(Date.now() - minDays * 86400_000));
      const { data, error } = await supabase.from('india_batches')
        .select('id, qty, remaining_qty, rate, item:india_items(id, name, unit, category, size, for_product), purchase:india_purchases!inner(doc_no, purchase_date, supplier, bill_no)')
        .gt('remaining_qty', 0).lte('purchase.purchase_date', cutoff).limit(2000);
      if (error) throw new Error(errorMessage(error));
      return ((data ?? []) as Row[])
        .map((b): Row => ({ ...b, days: daysSince(b.purchase.purchase_date), value: Number(b.remaining_qty) * Number(b.rate) }))
        .sort((x, y) => Number(y.days) - Number(x.days));
    },
  });
}

/** Home / dashboard: the oldest unused stock, with inward date and days in the warehouse. */
export function OldStockSummary() {
  const { can } = useAuth();
  const days = getAgeDays();
  const { data = [] } = useOldStock(days);
  if (!can('india_stock') || !data.length) return null;
  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-ink-900">Old stock not used for packing</div>
          <div className="text-xs text-amber-700">{data.length} inward lot{data.length > 1 ? 's' : ''} in the warehouse for more than {days} days</div>
        </div>
        <Link to="/india/old-stock" className="text-xs font-medium text-gold-700 hover:underline">See all →</Link>
      </div>
      <table className="table">
        <thead><tr><th>Item</th><th>Inward date</th><th className="num">Days in warehouse</th><th className="num">Still in stock</th></tr></thead>
        <tbody>
          {data.slice(0, 5).map((b) => (
            <tr key={b.id}>
              <td><Link to={`/india/ledger?item=${b.item?.id}`} className="font-medium text-ink-900 hover:underline">{b.item?.name}</Link>{b.item?.size && <span className="text-xs text-ink-400"> · {b.item.size}</span>}</td>
              <td>{dateFmt(b.purchase.purchase_date)} <span className="text-xs text-ink-400">{b.purchase.doc_no}</span></td>
              <td className={`num font-semibold ${b.days >= days * 2 ? 'text-rose-600' : 'text-amber-600'}`}>{b.days} days</td>
              <td className="num">{qty(b.remaining_qty)} {b.item?.unit} <span className="text-xs text-ink-400">of {qty(b.qty)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Full list of old stock with filters. */
export function OldStockPage() {
  const [days, setDays] = useState(getAgeDays());
  const [cat, setCat] = useState('');
  const { data = [], isLoading, error } = useOldStock(days);
  const rows = data.filter((b) => !cat || (b.item?.category ?? 'GOODS') === cat);
  const totalValue = rows.reduce((s, b) => s + b.value, 0);
  const changeDays = (d: number) => { setDays(d); try { localStorage.setItem(AGE_KEY, String(d)); } catch { /* ignore */ } };
  const sub = `In the warehouse for more than ${days} days · ${rows.length} lots · value ${inr(totalValue)} (excl. GST)`;
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Old Stock (not used for packing)" subtitle={sub} actions={<ExportButtons title="Old Stock" subtitle={sub} landscape />} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Older than" hint="Also used for the home page">
          <select className="input" value={days} onChange={(e) => changeDays(Number(e.target.value))}>{AGE_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}</select>
        </Field>
        <Field label="Type">
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option><option value="GOODS">Goods</option><option value="STICKER">Stickers</option><option value="COVER">Packing covers</option></select>
        </Field>
      </div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto" data-report>
        {isLoading ? <Loading /> : !rows.length ? <Empty>Nothing older than {days} days — all stock is moving.</Empty> : (
          <table className="table">
            <thead><tr><th>Item</th><th>Type</th><th>Inward date</th><th>Purchase</th><th>Supplier</th><th className="num">Days in warehouse</th><th className="num">Bought</th><th className="num">Still in stock</th><th className="num">Value</th></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className={b.days >= days * 2 ? 'bg-rose-50' : ''}>
                  <td><Link to={`/india/ledger?item=${b.item?.id}`} className="font-medium text-ink-900 hover:underline">{b.item?.name}</Link>{(b.item?.size || b.item?.for_product) && <div className="text-xs text-ink-400">{[b.item?.for_product, b.item?.size].filter(Boolean).join(' · ')}</div>}</td>
                  <td>{CATEGORY[(b.item?.category ?? 'GOODS') as Category]?.one}</td>
                  <td>{dateFmt(b.purchase.purchase_date)}</td>
                  <td>{b.purchase.doc_no}{b.purchase.bill_no && <span className="text-xs text-ink-400"> · Bill {b.purchase.bill_no}</span>}</td>
                  <td>{b.purchase.supplier}</td>
                  <td className={`num font-semibold ${b.days >= days * 2 ? 'text-rose-600' : 'text-amber-600'}`}>{b.days}</td>
                  <td className="num">{qty(b.qty)} {b.item?.unit}</td>
                  <td className="num font-medium">{qty(b.remaining_qty)} {b.item?.unit}</td>
                  <td className="num">{inr(b.value)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={8} className="text-right">Total</td><td className="num">{inr(totalValue)}</td></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  );
}
