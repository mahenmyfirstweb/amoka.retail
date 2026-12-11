import { ExportButtons } from '../components/ExportButtons';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Pencil, Plus, Sparkles } from 'lucide-react';
import { like, useLookup, useSave, useTable, type Row } from '../lib/data';
import { useAuth, useHidePrices } from '../lib/auth';
import { usePageCan } from '../lib/pageCan';
import { dateTimeFmt, money, qtyFmt } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Pager, SearchInput, Tabs, useToast } from '../components/ui';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { ProductPicker } from '../components/Pickers';
import { QtyCells, perCarton } from '../components/CartonQty';
import { RecordForm } from './MasterPage';
import { ProductImages, tidyAllPhotos } from '../components/ProductImages';
import { CategorySelect, useCategories } from '../components/CategorySelect';

const PAGE = 50;

export default function Products() {
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const nav = useNavigate();
  const toast = useToast();
  // Filters live in the address (?q=&category=&page=&inactive=1) so the back arrow returns to the same filtered list.
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const categoryId = params.get('category') ?? '';
  const page = Number(params.get('page') ?? 1) || 1;
  const showInactive = params.get('inactive') === '1';
  const setFilter = (k: string, v: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (v) n.set(k, v); else n.delete(k);
    if (k !== 'page') n.delete('page');
    return n;
  }, { replace: true });
  const setSearch = (v: string) => setFilter('q', v);
  const setCategoryId = (v: string) => setFilter('category', v);
  const setPage = (n: number) => setFilter('page', n > 1 ? String(n) : '');
  const setShowInactive = (v: boolean) => setFilter('inactive', v ? '1' : '');
  const { path: catPath, withSubs } = useCategories();
  const hidePrices = useHidePrices();
  const [tidy, setTidy] = useState('');
  const [zoom, setZoom] = useState<string | null>(null);

  const list = useTable('products', {
    select: '*, category:categories(name), uom:uoms!uom_id(code), stocks(qty)',
    key: [search, categoryId, page, withSubs(Number(categoryId)).length, showInactive],
    build: (q) => {
      if (!showInactive) q = q.eq('is_active', true);
      if (search) q = q.or(`code.ilike.${like(search)},name.ilike.${like(search)},barcode.eq.${search.replace(/[,()]/g, '')}`);
      if (categoryId) q = q.in('category_id', withSubs(Number(categoryId)));
      return q.order('name').range((page - 1) * PAGE, page * PAGE - 1);
    },
  });

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle={`${list.data?.count ?? 0} products`}
        actions={
          canDo('add', 'products') && (
            <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => nav('/products/bulk')}><Plus size={16} /> Add by category</button>
            <button className="btn-secondary" onClick={() => nav('/products/cartons')}>Carton sizes</button>
            <button className="btn-secondary" disabled={!!tidy} title="Cut the empty border around every product photo so the product fills its box" onClick={async () => {
              if (!confirm('Tidy all product photos? The empty white border around each product is cut away so every product fills its box. This can take a few minutes — keep this page open.')) return;
              const r = await tidyAllPhotos((d, t, f) => setTidy(`${d}/${t}${f ? ` (${f} failed)` : ''}`));
              setTidy('');
              list.refetch();
              toast(r.failed ? 'err' : 'ok', r.total ? `${r.total - r.failed} photos tidied${r.failed ? `, ${r.failed} could not be opened` : ''}` : 'All photos are already tidy');
            }}><Sparkles size={16} /> {tidy ? `Tidying ${tidy}…` : 'Tidy photos'}</button>
            <button className="btn-primary" onClick={() => nav('/products/new')}>
              <Plus size={16} /> New Product
            </button>
            </div>
          )
        }
      />
      <div className="card overflow-hidden">
        <div className="flex flex-wrap gap-2 border-b border-ink-100 p-3">
          <div className="w-72"><SearchInput value={search} onChange={(v) => setSearch(v)} placeholder="Code, name or barcode…" /></div>
          <CategorySelect className="input w-64" value={categoryId} onChange={(v) => setCategoryId(v)} />
          <label className="flex items-center gap-2 text-xs text-ink-500"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
        </div>
        {list.isLoading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox error={list.error} /></div> : !list.data?.items.length ? <Empty /> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th />
                  <th>Code</th>
                  <th>Name</th>
                  <th>Category</th>
                  <th>UOM</th>
                  {!hidePrices && <><th className="num">Cost</th>
                  <th className="num">Retail</th>
                  <th className="num">Wholesale</th></>}
                  <th className="num">Stock (all)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((p) => {
                  const qty = (p.stocks ?? []).reduce((s: number, x: Row) => s + Number(x.qty), 0);
                  const low = p.track_stock && qty <= p.min_stock;
                  return (
                    <tr key={p.id} className="cursor-pointer" onClick={() => nav(`/products/view/${p.id}`)}>
                      <td className="w-16 py-1.5">
                        {p.image_url ? (
                          <img src={p.image_url} alt="" loading="lazy" title="Click to enlarge" onClick={(e) => { e.stopPropagation(); setZoom(p.image_url); }}
                            className="h-14 w-14 cursor-zoom-in rounded-lg border border-ink-100 bg-white object-contain transition hover:scale-105 hover:shadow-md" />
                        ) : (
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-50 text-xs font-semibold text-ink-300">{p.name.slice(0, 2)}</div>
                        )}
                      </td>
                      <td className="font-medium text-ink-900">{p.code}</td>
                      <td>
                        {p.name}
                        {!p.is_active && <span className="ml-2"><Badge>Inactive</Badge></span>}
                        {p.barcode && <div className="text-xs text-ink-400">{p.barcode}</div>}
                      </td>
                      <td className="whitespace-nowrap">{catPath(p.category_id)}</td>
                      <td>{p.uom?.code}</td>
                      {!hidePrices && <><td className="num">{money(p.cost_price)}</td>
                      <td className="num font-medium">{money(p.sell_price)}</td>
                      <td className="num">{money(p.wholesale_price)}</td></>}
                      <td className="num">{p.track_stock ? <span className={low ? 'font-semibold text-rose-600' : ''}>{qtyFmt(qty)}</span> : '—'}</td>
                      <td className="w-10 text-ink-300"><Pencil size={14} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} pageSize={PAGE} count={list.data?.count ?? 0} onPage={setPage} />
      </div>
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/70 p-6" onClick={() => setZoom(null)}>
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-2xl bg-white object-contain p-4 shadow-2xl" />
        </div>
      )}
    </div>
  );
}

export function ProductStock() {
  const hidePrices = useHidePrices();
  const { data: locations } = useLookup('locations');
  const { withSubs } = useCategories();
  const [categoryId, setCategoryId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const list = useTable('products', {
    select: 'id, code, name, cost_price, sell_price, min_stock, category:categories(name), uom:uoms!uom_id(code), stocks(qty, location_id)',
    key: [search, categoryId, withSubs(Number(categoryId)).length],
    build: (q) => {
      q = q.eq('track_stock', true).eq('is_active', true);
      if (categoryId) q = q.in('category_id', withSubs(Number(categoryId)));
      if (search) q = q.or(`code.ilike.${like(search)},name.ilike.${like(search)}`);
      return q.order('name').limit(2000);
    },
  });
  const rows = (list.data?.items ?? [])
    .map((p) => {
      const qty = (p.stocks ?? [])
        .filter((s: Row) => !locationId || s.location_id === Number(locationId))
        .reduce((a: number, s: Row) => a + Number(s.qty), 0);
      return { ...p, qty, value: qty * p.cost_price } as Row;
    })
    .filter((p) => !lowOnly || p.qty <= p.min_stock);
  const totalValue = rows.reduce((s, r) => s + r.value, 0);

  return (
    <div>
      <PageHeader title="Product Stock Report" subtitle={hidePrices ? `${rows.length} products` : `Stock value at cost: ${money(totalValue)}`} actions={<ExportButtons title="Product Stock Report" subtitle={hidePrices ? undefined : `Stock value at cost: ${money(totalValue)}`} />} />
      <div className="card overflow-hidden" data-report>
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <div className="w-72"><SearchInput value={search} onChange={setSearch} /></div>
          <CategorySelect className="input w-56" value={categoryId} onChange={setCategoryId} />
          <select className="input w-52" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All locations</option>
            {locations?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only</label>
        </div>
        {list.isLoading ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Code</th><th>Name</th><th>UOM</th><th className="num">Min</th><th className="num">Qty</th>{!hidePrices && <><th className="num">Cost</th><th className="num">Value</th></>}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium">{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.uom?.code}</td>
                  <td className="num">{qtyFmt(r.min_stock)}</td>
                  <td className={`num font-medium ${r.qty <= r.min_stock ? 'text-rose-600' : ''}`}>{qtyFmt(r.qty)}</td>
                  {!hidePrices && <><td className="num">{money(r.cost_price)}</td>
                  <td className="num">{money(r.value)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function PriceChanges() {
  const list = useTable('price_changes', {
    select: '*, product:products(code, name)',
    build: (q) => q.order('id', { ascending: false }).limit(300),
  });
  return (
    <div>
      <PageHeader title="Price Change History" subtitle="Every change to retail or cost price is logged automatically. Edit prices from Products." />
      <div className="card overflow-hidden">
        {list.isLoading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox error={list.error} /></div> : !list.data?.items.length ? <Empty>No price changes yet</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Product</th><th className="num">Retail price</th><th className="num">Cost price</th></tr></thead>
            <tbody>
              {list.data.items.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap">{dateTimeFmt(p.created_at)}</td>
                  <td>{p.product?.code} · {p.product?.name}</td>
                  <td className="num">{money(p.old_sell_price)} → <b>{money(p.new_sell_price)}</b></td>
                  <td className="num">{money(p.old_cost_price)} → <b>{money(p.new_cost_price)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function StockMovements() {
  const { data: locations } = useLookup('locations');
  const { data: categories } = useLookup('categories', 'id, code, name, parent_id');
  const [locationId, setLocationId] = useState('');
  const [type, setType] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [product, setProduct] = useState<Row | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const reset = () => setPage(1);

  // Category filter: the category itself + its sub categories.
  const catIds = categoryId ? [Number(categoryId), ...(categories ?? []).filter((c) => c.parent_id === Number(categoryId)).map((c) => c.id)] : null;

  const applyFilters = <T,>(q: T): T => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let x = q as any;
    if (locationId) x = x.eq('location_id', Number(locationId));
    if (type) x = x.eq('type', type);
    if (product) x = x.eq('product_id', product.id);
    if (catIds) x = x.in('product.category_id', catIds);
    if (from) x = x.gte('created_at', `${from}T00:00:00+08:00`);
    if (to) x = x.lte('created_at', `${to}T23:59:59+08:00`);
    return x as T;
  };

  const list = useTable('stock_movements', {
    select: '*, product:products!inner(code, name, category_id, pcs_per_carton, category:categories(name)), location:locations(name)',
    key: [locationId, type, categoryId, product?.id, from, to, page],
    build: (q) => applyFilters(q).order('id', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
  });

  // Totals for ALL filtered rows (not just this page).
  const { data: totals } = useQuery({
    queryKey: ['movement-totals', locationId, type, categoryId, product?.id, from, to],
    queryFn: async () => {
      const q = applyFilters(supabase.from('stock_movements').select('qty, product:products!inner(category_id)')).limit(100000);
      const { data } = await q;
      let inQ = 0;
      let outQ = 0;
      for (const r of (data ?? []) as Row[]) {
        const n = Number(r.qty);
        if (n > 0) inQ += n; else outQ += n;
      }
      return { inQ, outQ, net: inQ + outQ, count: (data ?? []).length };
    },
  });

  // Current balance per location for the chosen product.
  const { data: balance = [] } = useQuery({
    queryKey: ['product-balance', product?.id],
    enabled: !!product,
    queryFn: async () => (await supabase.from('stocks').select('qty, location:locations(id, name)').eq('product_id', product!.id)).data ?? [],
  });
  const pcs = perCarton(product);

  return (
    <div>
      <PageHeader
        title="Stock Movements"
        subtitle="Every stock in / out with running balance — filter by category, product, location, type and date"
        actions={<ExportButtons title="Stock Movements" subtitle={[product ? `${product.code} ${product.name}` : '', categoryId ? categories?.find((c) => c.id === Number(categoryId))?.name : '', from && `from ${from}`, to && `to ${to}`].filter(Boolean).join(' · ')} landscape />}
      />
      <div className="card no-print mb-4 grid gap-3 p-3 md:grid-cols-6">
        <Field label="Category">
          <select className="input" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setProduct(null); reset(); }}>
            <option value="">All categories</option>
            {categories?.filter((c) => !c.parent_id).map((c) => (
              <optgroup key={c.id} label={c.name}>
                <option value={c.id}>{c.name} (all)</option>
                {categories.filter((s) => s.parent_id === c.id).map((s) => <option key={s.id} value={s.id}>— {s.name}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Product" className="md:col-span-2">
          {product ? (
            <div className="flex items-center gap-2">
              <div className="input flex-1 truncate"><b>{product.code}</b> · {product.name}</div>
              <button className="btn-ghost btn-sm" onClick={() => { setProduct(null); reset(); }}>Clear</button>
            </div>
          ) : <ProductPicker onPick={(p) => { setProduct(p); reset(); }} placeholder="All products — search to filter" />}
        </Field>
        <Field label="Location">
          <select className="input" value={locationId} onChange={(e) => { setLocationId(e.target.value); reset(); }}>
            <option value="">All locations</option>
            {locations?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="Type">
          <select className="input" value={type} onChange={(e) => { setType(e.target.value); reset(); }}>
            <option value="">All types</option>
            {['SALE', 'SALE_RETURN', 'GRN', 'PURCHASE_RETURN', 'INTAKE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUST', 'STOCKTAKE', 'WRITE_OFF', 'VOID'].map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="From"><input type="date" className="input px-2" value={from} onChange={(e) => { setFrom(e.target.value); reset(); }} /></Field>
          <Field label="To"><input type="date" className="input px-2" value={to} onChange={(e) => { setTo(e.target.value); reset(); }} /></Field>
        </div>
      </div>

      <div className="no-print mb-4 grid gap-3 sm:grid-cols-4">
        <div className="card p-4"><div className="text-xs text-ink-400">Movements</div><div className="text-xl font-semibold">{totals?.count ?? '—'}</div></div>
        <div className="card p-4"><div className="text-xs text-ink-400">Total in</div><div className="text-xl font-semibold text-emerald-700">+{qtyFmt(totals?.inQ ?? 0)}</div></div>
        <div className="card p-4"><div className="text-xs text-ink-400">Total out</div><div className="text-xl font-semibold text-rose-600">{qtyFmt(totals?.outQ ?? 0)}</div></div>
        <div className="card p-4"><div className="text-xs text-ink-400">Net change</div><div className="text-xl font-semibold">{(totals?.net ?? 0) > 0 ? '+' : ''}{qtyFmt(totals?.net ?? 0)}</div></div>
      </div>

      {product && (
        <div className="card no-print mb-4 overflow-hidden">
          <div className="flex items-center justify-between bg-brand-700 px-4 py-2.5 text-white">
            <span className="font-semibold">Current stock balance · {product.code} {product.name}</span>
            <span className="text-xs text-gold-300">PcsPerCarton: {pcs}</span>
          </div>
          <table className="table">
            <thead><tr><th>Location</th><th className="num">CQty</th><th className="num">LQty</th><th className="num">Qty</th></tr></thead>
            <tbody>
              {balance.map((b: Row) => <tr key={b.location?.id}><td>{b.location?.name}</td><QtyCells qty={Number(b.qty)} pcs={pcs} /></tr>)}
              {!balance.length && <tr><td colSpan={4} className="py-4 text-center text-ink-400">No stock recorded</td></tr>}
            </tbody>
            {balance.length > 1 && (
              <tfoot><tr className="font-semibold"><td className="px-3 py-2.5">Total</td><QtyCells qty={balance.reduce((s: number, b: Row) => s + Number(b.qty), 0)} pcs={pcs} /></tr></tfoot>
            )}
          </table>
        </div>
      )}

      <div className="card overflow-hidden" data-report>
        {list.isLoading ? <Loading /> : list.error ? <div className="p-4"><ErrorBox error={list.error} /></div> : !list.data?.items.length ? <Empty>No movements for these filters</Empty> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Product</th><th>Category</th><th>Location</th><th>Type</th><th>Ref</th><th>Note</th><th className="num">Qty</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {list.data.items.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{dateTimeFmt(m.created_at)}</td>
                  <td>{m.product?.code} · {m.product?.name}</td>
                  <td>{m.product?.category?.name}</td>
                  <td>{m.location?.name}</td>
                  <td><Badge>{m.type}</Badge></td>
                  <td>{m.ref_no}</td>
                  <td className="max-w-xs truncate text-xs text-ink-500" title={m.note ?? ''}>{m.note}</td>
                  <td className={`num ${m.qty < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{m.qty > 0 ? '+' : ''}{qtyFmt(m.qty)}</td>
                  <td className="num font-medium">{qtyFmt(m.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager page={page} pageSize={PAGE} count={list.data?.count ?? 0} onPage={setPage} />
      </div>
    </div>
  );
}
