/**
 * Add / Edit Product — full page, laid out like the old system:
 * main fields on top (4 columns), photo, then tabs: Details (costs & prices), Stock Settings,
 * Barcode Settings, UOM Settings, Bin, Customer Supplier Info, Product Location, Customer Price,
 * Transaction History, Additional Info, Price Change Log.
 */
import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Save, Trash2 } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import { useLookup, useSettings, type Row } from '../lib/data';
import { useAuth, useHidePrices } from '../lib/auth';
import { usePageCan } from '../lib/pageCan';
import { dateTimeFmt, money, qtyFmt } from '../lib/format';
import { Badge, Loading, PageHeader, useToast } from '../components/ui';
import { ProductImages } from '../components/ProductImages';
import { useCategories } from '../components/CategorySelect';

const COUNTRIES = ['Singapore', 'Malaysia', 'India', 'Indonesia', 'Thailand', 'Vietnam', 'Philippines', 'Myanmar', 'Sri Lanka', 'Bangladesh', 'Pakistan', 'Nepal', 'China', 'Taiwan', 'Hong Kong', 'Japan', 'South Korea', 'Australia', 'New Zealand', 'United Arab Emirates', 'Saudi Arabia', 'Turkey', 'United Kingdom', 'United States', 'Other'];
const NUM_KEYS = ['margin_pct', 'pcs_per_carton', 'tax_rate', 'incentive', 'display_order', 'cost_price', 'carton_cost', 'sell_price', 'sell_price_carton', 'min_price', 'min_price_carton', 'outlet_price', 'min_outlet_price', 'wholesale_price', 'min_stock'];
const SAVE_KEYS = ['code', 'barcode', 'name', 'description', 'parent_code', 'category_id', 'supplier_id', 'uom_id', 'carton_uom_id', 'brand_id', 'weight', 'department', 'country_of_origin', 'specification', 'product_group', 'image_url', 'show_product', 'is_active', 'taxable', 'track_stock', ...NUM_KEYS];

const TABS = [
  ['details', 'Details'], ['stock', 'Stock Settings'], ['barcode', 'Barcode Settings'], ['uom', 'UOM Settings'], ['bin', 'Bin'],
  ['cs', 'Customer Supplier Info'], ['location', 'Product Location'], ['cprice', 'Customer Price'],
  ['history', 'Transaction History'], ['info', 'Additional Info'], ['log', 'Price Change Log'],
] as const;
type Tab = (typeof TABS)[number][0];
/** On the view page these are already shown in the summary above the tabs. */
const VIEW_HIDDEN: string[] = ['details', 'stock', 'barcode', 'uom'];
/** Not shown when prices are hidden (store keeper). */
const PRICE_TABS: string[] = ['details', 'cs', 'cprice', 'log'];

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === '' || v === null || v === undefined ? 0 : Number(v));

/** view = read-only product page (after Save, or opened from the list); Edit opens the edit page. */
export default function ProductForm({ view = false }: { view?: boolean }) {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const { canDo } = usePageCan();
  const canEdit = canDo(isNew ? 'add' : 'edit', 'products');
  const editable = canEdit && !view;
  const hidePrices = useHidePrices();
  // store keeper: may change photos on the product page, nothing else
  const photoOnly = !canEdit && can('product_photos') && !isNew;
  async function savePhoto(url: string | null) {
    const { error } = await supabase.rpc('set_product_photo', { p_product: Number(id), p_url: url ?? '' });
    if (error) return toast('err', errorMessage(error));
    setP((x) => ({ ...(x ?? {}), image_url: url }));
    qc.invalidateQueries({ queryKey: ['table', 'products'] });
  }
  const { data: settings } = useSettings();
  const { categories } = useCategories();
  const { data: uoms = [] } = useLookup('uoms');
  const { data: brands = [] } = useLookup('brands');
  const { data: suppliers = [] } = useLookup('suppliers');
  const [p, setP] = useState<Row | null>(isNew ? { is_active: true, taxable: true, track_stock: true, show_product: true, pcs_per_carton: 1 } : null);
  const [main, setMain] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(view ? 'location' : 'details');

  const loaded = useQuery({
    queryKey: ['product-form', id],
    enabled: !isNew,
    queryFn: async () => {
      const { data, error } = await supabase.from('products').select('*').eq('id', Number(id)).single();
      if (error) throw error;
      return data as Row;
    },
  });
  useEffect(() => { if (loaded.data) setP({ ...loaded.data }); }, [loaded.data]);
  // Category / sub category from the saved category
  useEffect(() => {
    if (!p?.category_id || main) return;
    const c = categories.find((x) => x.id === p.category_id);
    if (c) setMain(String(c.parent_id ?? c.id));
  }, [p?.category_id, categories, main]);

  const { data: avgCost } = useQuery({
    queryKey: ['avg-cost', id],
    enabled: !isNew,
    queryFn: async () => Number((await supabase.rpc('product_avg_cost', { p_product: Number(id) })).data ?? 0),
  });
  const { data: stockTotal } = useQuery({
    queryKey: ['product-stock-total', id],
    enabled: !isNew && view,
    queryFn: async () => ((await supabase.from('stocks').select('qty').eq('product_id', Number(id))).data ?? []).reduce((a, r) => a + Number(r.qty), 0),
  });
  // Suggestions for free-text masters
  const { data: suggest } = useQuery({
    queryKey: ['product-suggest'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from('products').select('department, product_group').limit(5000);
      const d = new Set<string>(), g = new Set<string>();
      for (const r of data ?? []) { if (r.department) d.add(r.department); if (r.product_group) g.add(r.product_group); }
      return { departments: [...d].sort(), groups: [...g].sort() };
    },
  });

  // prices hidden (store keeper): only the read-only product page
  if (hidePrices && !view) return <Navigate to={isNew ? '/products' : `/products/view/${id}`} replace />;
  if (!isNew && loaded.isLoading) return <Loading />;
  if (!p) return <div className="p-6 text-sm text-rose-600">{loaded.error ? errorMessage(loaded.error) : 'Product not found'}</div>;

  const set = (k: string, v: unknown) => setP((x) => ({ ...(x ?? {}), [k]: v }));
  const per = num(p.pcs_per_carton) > 1 ? num(p.pcs_per_carton) : 1;
  const mains = categories.filter((c) => !c.parent_id);
  const subs = categories.filter((c) => main && c.parent_id === Number(main));
  const gst = Number(settings?.tax_rate ?? 0);
  const itemTax = p.tax_rate === null || p.tax_rate === undefined || p.tax_rate === '' ? gst : Number(p.tax_rate);
  const exTax = (v: number) => (settings?.tax_inclusive && p.taxable ? v / (1 + itemTax / 100) : v);
  /** Prices follow each other: cost <-> carton cost; margin % -> sales price; sales price -> margin % and carton price (pieces x price). */
  const recalc = (x: Row, k: string): Row => {
    const y = { ...x };
    const pc = num(y.pcs_per_carton) > 1 ? num(y.pcs_per_carton) : 1;
    const tax = y.tax_rate === null || y.tax_rate === undefined || y.tax_rate === '' ? gst : Number(y.tax_rate);
    const incl = !!(settings?.tax_inclusive && y.taxable);
    if (k === 'cost_price' && pc > 1) y.carton_cost = String(r2(num(y.cost_price) * pc));
    if (k === 'carton_cost' && pc > 1) y.cost_price = String(r2(num(y.carton_cost) / pc));
    const pct = y.margin_pct === '' || y.margin_pct === null || y.margin_pct === undefined ? null : num(y.margin_pct);
    // typing a Margin % sets the sales price
    if (k === 'margin_pct' && pct !== null && pct < 100 && num(y.cost_price) > 0) {
      const ex = num(y.cost_price) / (1 - pct / 100);
      y.sell_price = String(r2(incl ? ex * (1 + tax / 100) : ex));
    }
    // changing the cost or the sales price keeps the sales price and shows the new Margin %
    if (['sell_price', 'cost_price', 'carton_cost', 'tax_rate', 'taxable', 'pcs_per_carton'].includes(k)) {
      const sell = incl ? num(y.sell_price) / (1 + tax / 100) : num(y.sell_price);
      y.margin_pct = sell > 0 && num(y.cost_price) > 0 ? String(r2(((sell - num(y.cost_price)) / sell) * 100)) : '';
    }
    if (pc > 1 && ['margin_pct', 'sell_price', 'pcs_per_carton'].includes(k)) y.sell_price_carton = String(r2(num(y.sell_price) * pc));
    if (pc > 1 && ['min_price', 'pcs_per_carton'].includes(k)) y.min_price_carton = String(r2(num(y.min_price) * pc));
    if (k === 'pcs_per_carton' && pc > 1) y.carton_cost = String(r2(num(y.cost_price) * pc));
    return y;
  };
  const upd = (k: string, v: unknown) => setP((x) => recalc({ ...(x ?? {}), [k]: v }, k));
  const margin = (() => {
    const sell = exTax(num(p.sell_price)), cost = num(p.cost_price);
    if (!sell) return null;
    return { pct: ((sell - cost) / sell) * 100, amt: sell - cost };
  })();

  async function save() {
    if (!p) return;
    if (!String(p.name ?? '').trim()) return toast('err', 'Enter the product name');
    if (num(p.min_price) && num(p.sell_price) && num(p.min_price) > num(p.sell_price)) return toast('err', 'Minimum selling price is above the sales price');
    const row: Row = {};
    for (const k of SAVE_KEYS) {
      let v = p[k];
      if (typeof v === 'string') v = v.trim() || null;
      if (NUM_KEYS.includes(k)) v = k === 'tax_rate' || k === 'display_order' || k === 'margin_pct' ? (v === null || v === undefined || v === '' ? null : Number(v)) : num(v);
      if (k === 'pcs_per_carton') v = num(v) >= 1 ? num(v) : 1;
      if (['show_product', 'is_active', 'taxable', 'track_stock'].includes(k)) v = !!v;
      row[k] = v;
    }
    row.code = row.code ? String(row.code).toUpperCase() : null; // empty = made automatically from the category (BEV-0029)
    setBusy(true);
    const q = isNew ? supabase.from('products').insert(row).select().single() : supabase.from('products').update(row).eq('id', Number(id)).select().single();
    const { data, error } = await q;
    setBusy(false);
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'Product saved');
    qc.invalidateQueries({ queryKey: ['table', 'products'] });
    qc.invalidateQueries({ queryKey: ['product-form'] });
    nav(`/products/view/${data.id}`, { replace: true });
  }

  // ---------- small field helpers ----------
  const text = (k: string, upper = false) => (
    <input className="input" value={p[k] ?? ''} onChange={(e) => set(k, upper ? e.target.value.toUpperCase() : e.target.value)} />
  );
  const numIn = (k: string, onVal?: (v: string) => void) => (
    <input className="input tabular-nums" inputMode="decimal" value={p[k] ?? ''} onChange={(e) => { const v = e.target.value.replace(/[^0-9.]/g, ''); upd(k, v); onVal?.(v); }} />
  );
  const select = (k: string, list: Row[], label = (r: Row) => r.name) => (
    <select className="input" value={p[k] ?? ''} onChange={(e) => set(k, e.target.value ? Number(e.target.value) : null)}>
      <option value="">— Select —</option>
      {list.map((r) => <option key={r.id} value={r.id}>{label(r)}</option>)}
    </select>
  );
  const check = (k: string, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!p[k]} onChange={(e) => upd(k, e.target.checked)} /> {label}</label>
  );
  const uomLabel = (r: Row) => `${r.code}${r.name && r.name !== r.code ? ` · ${r.name}` : ''}`;
  const unit = uoms.find((u) => u.id === p.uom_id)?.code ?? 'PCS';
  const ctnUnit = uoms.find((u) => u.id === p.carton_uom_id)?.code ?? 'CTN';

  return (
    <div className="mx-auto max-w-7xl pb-10">
      <PageHeader
        title={isNew ? 'Add Product' : `${view ? 'Product' : 'Edit Product'} · ${p.code ?? ''}`}
        subtitle={isNew ? 'Fill the details and Save' : p.name}
        back="/products"
        actions={
          <div className="flex gap-2">
            {view && canEdit && <button className="btn-primary" onClick={() => nav(`/products/edit/${id}`, { replace: true })}><Pencil size={16} /> Edit</button>}
            {editable && <button className="btn-primary" disabled={busy} onClick={save}><Save size={16} /> {busy ? 'Saving…' : 'Save'}</button>}
          </div>
        }
      />
      {view ? (() => {
        const cat = categories.find((c) => c.id === p.category_id);
        const parent = cat?.parent_id ? categories.find((c) => c.id === cat.parent_id) : null;
        const sup = suppliers.find((s) => s.id === p.supplier_id);
        const brand = brands.find((b) => b.id === p.brand_id);
        const uom = uoms.find((u) => u.id === p.uom_id);
        const m = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : money(Number(v)));
        return (
          <div className="space-y-4">
            <div className="card flex flex-col gap-5 p-5 md:flex-row">
              <div className="shrink-0"><ProductImages product={p} editable={photoOnly} autoSave large onMainChange={savePhoto} />{photoOnly && <div className="mt-1 text-center text-xs text-ink-400">Click the photo to change it</div>}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-ink-100 px-2 py-0.5 font-mono text-xs font-semibold text-ink-600">{p.code}</span>
                  {p.is_active ? <Badge color="green">Active</Badge> : <Badge color="red">Inactive</Badge>}
                  {p.show_product ? <Badge color="green">In sales app</Badge> : <Badge color="amber">Hidden in sales app</Badge>}
                  {p.taxable ? <Badge>GST {itemTax}%</Badge> : <Badge>No GST</Badge>}
                  {p.track_stock && <Badge>Stock tracked</Badge>}
                </div>
                <h2 className="mt-2 text-xl font-semibold text-ink-900">{p.name}</h2>
                <div className="mt-0.5 text-sm text-ink-500">{parent ? <>{parent.name} › <b className="text-ink-700">{cat?.name}</b></> : cat?.name ?? 'No category'}</div>
                <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
                  <V label="Supplier" value={sup?.name} />
                  <V label="Brand" value={brand?.name} />
                  <V label="Unit" value={uom ? uomLabel(uom) : null} />
                  <V label="Carton" value={per > 1 ? `1 ${ctnUnit} = ${per} ${unit}` : 'No carton'} />
                  <V label="Barcode" value={p.barcode} />
                  <V label="Parent code" value={p.parent_code} />
                  <V label="Weight" value={p.weight} />
                  <V label="Country of origin" value={p.country_of_origin} />
                  <V label="Department" value={p.department} />
                  <V label="Product group" value={p.product_group} />
                  <V label="Display order" value={p.display_order} />
                  {p.specification && <div className="col-span-full"><V label="Specification" value={p.specification} /></div>}
                </dl>
              </div>
            </div>
            <div className="card p-5">
              <div className="mb-3 text-sm font-semibold text-ink-700">Stock</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Tile label={`Stock now (all warehouses)`} value={p.track_stock ? `${qtyFmt(stockTotal ?? 0)} ${unit}` : 'Not tracked'}
                  sub={p.track_stock && per > 1 ? `${qtyFmt(Math.floor((stockTotal ?? 0) / per))} ${ctnUnit} + ${qtyFmt((stockTotal ?? 0) % per)} ${unit}` : undefined}
                  tone={p.track_stock && num(p.min_stock) > 0 && (stockTotal ?? 0) <= num(p.min_stock) ? 'bad' : undefined} strong />
                <Tile label="Minimum stock alert" value={num(p.min_stock) > 0 ? `${qtyFmt(p.min_stock)} ${unit}` : 'Not set'}
                  sub={p.track_stock && num(p.min_stock) > 0 ? ((stockTotal ?? 0) <= num(p.min_stock) ? 'Low stock — reorder' : 'Stock is OK') : undefined}
                  tone={p.track_stock && num(p.min_stock) > 0 ? ((stockTotal ?? 0) <= num(p.min_stock) ? 'bad' : 'good') : undefined} />
              </div>
            </div>
            {!hidePrices && <div className="card p-5">
              <div className="mb-3 text-sm font-semibold text-ink-700">Cost &amp; prices</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Tile label={`Unit cost (${unit})`} value={m(p.cost_price)} />
                <Tile label="Carton cost" value={per > 1 ? m(p.carton_cost) : '—'} />
                <Tile label="Average cost" value={money(avgCost ?? 0)} />
                <Tile label="Margin" value={margin ? `${margin.pct.toFixed(1)}%` : '—'} sub={margin ? `${money(margin.amt)} per ${unit}` : undefined} tone={margin && margin.pct < 0 ? 'bad' : 'good'} />
                <Tile label={`Sales price (${unit})`} value={m(p.sell_price)} strong />
                <Tile label="Sales price (carton)" value={per > 1 ? m(p.sell_price_carton) : '—'} strong />
                <Tile label={`Min price (${unit})`} value={m(p.min_price)} />
                <Tile label="Min price (carton)" value={per > 1 ? m(p.min_price_carton) : '—'} />
                <Tile label="Outlet price" value={m(p.outlet_price)} />
                <Tile label="Min outlet price" value={m(p.min_outlet_price)} />
                <Tile label="Wholesale price" value={m(p.wholesale_price)} />
                <Tile label="Incentive" value={m(p.incentive)} />
              </div>
            </div>}
          </div>
        );
      })() : (
      <fieldset disabled={!editable} className="space-y-4">
        <div className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <F label="Product Name *">{text('name')}</F>
          <F label="Product Code (empty = automatic)">{text('code', true)}</F>
          <F label="Parent Product Code">{text('parent_code', true)}</F>
          <F label="Category">
            <select className="input" value={main} onChange={(e) => { setMain(e.target.value); set('category_id', e.target.value ? Number(e.target.value) : null); }}>
              <option value="">— Select category —</option>
              {mains.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </F>
          <F label="Subcategory">
            <select className="input" value={subs.some((s) => s.id === p.category_id) ? p.category_id : ''} disabled={!subs.length}
              onChange={(e) => set('category_id', e.target.value ? Number(e.target.value) : main ? Number(main) : null)}>
              <option value="">{subs.length ? '— Select subcategory —' : 'No subcategories'}</option>
              {subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </F>
          <F label="Supplier">{select('supplier_id', suppliers, (r) => `${r.code} · ${r.name}`)}</F>
          <F label="UOM">{select('uom_id', uoms, uomLabel)}</F>
          <F label="Carton UOM">{select('carton_uom_id', uoms, uomLabel)}</F>
          <F label="Pieces Per Carton">{numIn('pcs_per_carton')}</F>
          <F label="Weight">{text('weight')}</F>
          <F label="Brand">{select('brand_id', brands)}</F>
          <F label={`Item Wise Tax % (empty = GST ${gst}%)`}>{numIn('tax_rate')}</F>
          <F label="Incentive">{numIn('incentive')}</F>
          <F label="Department">
            <input className="input" list="dl-dept" value={p.department ?? ''} onChange={(e) => set('department', e.target.value)} />
            <datalist id="dl-dept">{suggest?.departments.map((d) => <option key={d} value={d} />)}</datalist>
          </F>
          <F label="Country Of Origin">
            <select className="input" value={p.country_of_origin ?? ''} onChange={(e) => set('country_of_origin', e.target.value || null)}>
              <option value="">— Select country —</option>
              {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </F>
          <F label="Specification"><textarea className="input" rows={1} value={p.specification ?? ''} onChange={(e) => set('specification', e.target.value)} /></F>
          <F label="Product Group">
            <input className="input" list="dl-group" value={p.product_group ?? ''} onChange={(e) => set('product_group', e.target.value)} />
            <datalist id="dl-group">{suggest?.groups.map((d) => <option key={d} value={d} />)}</datalist>
          </F>
          <F label="Display Order">{numIn('display_order')}</F>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2 pb-2 sm:col-span-2">
            {check('show_product', 'Show Product (sales app)')}
            {check('is_active', 'Active')}
            {check('taxable', 'Taxable (GST)')}
            {check('track_stock', 'Track stock')}
          </div>
        </div>

        <div className="card p-5">
          <ProductImages product={p} editable={editable && !isNew} onMainChange={(url) => set('image_url', url)} />
          {isNew && <p className="mt-2 text-xs text-ink-400">Save the product first, then add photos.</p>}
        </div>
      </fieldset>
      )}

      <div className="card mt-4">
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-ink-100 px-3 pt-3">
          {TABS.filter(([k]) => (!view || !VIEW_HIDDEN.includes(k)) && !(hidePrices && PRICE_TABS.includes(k))).map(([k, l]) => (
            <button key={k} className={`shrink-0 rounded-t-lg px-3 py-2 text-sm font-medium ${tab === k ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-50'}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        <div className="p-5">
          <fieldset disabled={!editable}>
            {tab === 'details' && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <F label={`Unit Cost (per ${unit})`}>{numIn('cost_price')}</F>
                <F label={`Carton Cost (${per} ${unit})`}>{numIn('carton_cost')}</F>
                <F label="Average Cost (from goods received)"><input className="input bg-ink-50 tabular-nums" readOnly value={isNew ? '—' : money(avgCost ?? 0)} /></F>
                <F label="Margin % (sets sales price)">
                  <div className="flex gap-2">
                    <div className="relative w-28 shrink-0">{numIn('margin_pct')}<span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">%</span></div>
                  <input className={`input bg-ink-50 font-semibold tabular-nums ${margin && margin.pct < 0 ? 'text-rose-600' : 'text-emerald-700'}`} readOnly
                    value={margin ? `${money(margin.amt)} per ${unit}` : '—'} title={margin ? `Actual margin ${margin.pct.toFixed(1)}%` : ''} />
                  </div>
                </F>
                <F label={`Sales Price (${unit})`}>{numIn('sell_price')}</F>
                <F label={`Sales Price (carton)`}>
                  <div className="flex gap-2">
                    {numIn('sell_price_carton')}
                    {per > 1 && <button type="button" className="btn-secondary shrink-0 px-2 text-xs" title="Pieces × price" onClick={() => set('sell_price_carton', String(r2(num(p.sell_price) * per)))}>= {per}×</button>}
                  </div>
                </F>
                <F label={`Minimum Selling Price (${unit})`}>{numIn('min_price')}</F>
                <F label="Min Selling Price (carton)">{numIn('min_price_carton')}</F>
                <F label="Outlet Price">{numIn('outlet_price')}</F>
                <F label="Min Outlet Price">{numIn('min_outlet_price')}</F>
                <F label="Wholesale Price">{numIn('wholesale_price')}</F>
                <F label="Incentive (per unit)">{numIn('incentive')}</F>
                <p className="text-xs text-ink-400 sm:col-span-2 lg:col-span-4">
                  Type a Margin % and the sales price is worked out from the unit cost. Change the cost or the sales price and the Margin % updates; the carton price is always pieces × sales price (you can still overwrite it). Margin = (sales price{settings?.tax_inclusive && p.taxable ? ` without ${itemTax}% GST` : ''} − unit cost) ÷ that price. Unit cost changes by itself to the latest cost when goods are received (GRN) — the Margin % then updates by itself (sales price stays).
                </p>
              </div>
            )}
            {tab === 'stock' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <F label={`Minimum stock alert (${unit})`}>{numIn('min_stock')}</F>
                <div className="flex items-end pb-2">{check('track_stock', 'Track stock for this product')}</div>
                <div className="flex items-end pb-2 text-xs text-ink-400">Stock per warehouse is on the Product Location tab.</div>
              </div>
            )}
            {tab === 'barcode' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <F label="Barcode">{text('barcode')}</F>
                <div className="flex items-end pb-2 text-xs text-ink-400 sm:col-span-2">Scanning this barcode in the sales app or POS finds the product.</div>
              </div>
            )}
            {tab === 'uom' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <F label="UOM (selling unit)">{select('uom_id', uoms, uomLabel)}</F>
                <F label="Carton UOM">{select('carton_uom_id', uoms, uomLabel)}</F>
                <F label="Pieces per carton">{numIn('pcs_per_carton')}</F>
                <div className="rounded-xl bg-ink-50 p-3 text-sm sm:col-span-3">
                  {per > 1 ? <>1 <b>{ctnUnit}</b> = <b>{per} {unit}</b>. The sales app lets salesmen enter CTN + {unit}.</> : <>No carton size — set Pieces per carton to sell by carton.</>}
                </div>
              </div>
            )}
          </fieldset>
          {tab === 'bin' && (isNew ? <SaveFirst /> : <BinTab productId={Number(id)} editable={editable} />)}
          {tab === 'cs' && (isNew ? <SaveFirst /> : <PriceList productId={Number(id)} kind="supplier" editable={!view && can('prices')} />)}
          {tab === 'cprice' && (isNew ? <SaveFirst /> : <PriceList productId={Number(id)} kind="customer" editable={!view && can('prices')} />)}
          {tab === 'location' && (isNew ? <SaveFirst /> : <LocationTab productId={Number(id)} unit={unit} per={per} />)}
          {tab === 'history' && (isNew ? <SaveFirst /> : <HistoryTab productId={Number(id)} />)}
          {tab === 'log' && (isNew ? <SaveFirst /> : <PriceLog productId={Number(id)} />)}
          {tab === 'info' && view && (
            <dl className="grid gap-4 sm:grid-cols-2">
              <V label="Description" value={p.description} />
              <V label="Specification" value={p.specification} />
              <div className="text-xs text-ink-400 sm:col-span-2">Created {dateTimeFmt(p.created_at)}{p.updated_at ? ` · last changed ${dateTimeFmt(p.updated_at)}` : ''}</div>
            </dl>
          )}
          {tab === 'info' && !view && (
            <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
              <F label="Description" span><textarea className="input" rows={3} value={p.description ?? ''} onChange={(e) => set('description', e.target.value)} /></F>
              <F label="Specification" span><textarea className="input" rows={3} value={p.specification ?? ''} onChange={(e) => set('specification', e.target.value)} /></F>
              <F label="Main photo URL" span>{text('image_url')}</F>
              {!isNew && <div className="text-xs text-ink-400 sm:col-span-2">Created {dateTimeFmt(p.created_at)}{p.updated_at ? ` · last changed ${dateTimeFmt(p.updated_at)}` : ''}</div>}
            </fieldset>
          )}
        </div>
      </div>
      {editable && (
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => (isNew ? nav(-1) : nav(`/products/view/${id}`, { replace: true }))}>Cancel</button>
          <button className="btn-primary" disabled={busy} onClick={save}><Save size={16} /> {busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </div>
  );
}

/** Labelled field (module level so inputs keep focus while typing). */
function F({ label, children, span }: { label: string; children: React.ReactNode; span?: boolean }) {
  return <label className={`block ${span ? 'md:col-span-2' : ''}`}><span className="label">{label}</span>{children}</label>;
}

/** Read-only value for the view page. */
function V({ label, value }: { label: string; value: React.ReactNode }) {
  const empty = value === null || value === undefined || value === '';
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd className={`mt-0.5 break-words text-sm ${empty ? 'text-ink-300' : 'font-medium text-ink-800'}`}>{empty ? '—' : value}</dd>
    </div>
  );
}
function Tile({ label, value, sub, strong, tone }: { label: string; value: string; sub?: string; strong?: boolean; tone?: 'good' | 'bad' }) {
  const color = tone === 'bad' ? 'text-rose-600' : tone === 'good' ? 'text-emerald-700' : strong ? 'text-brand-700' : 'text-ink-800';
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${strong ? 'border-brand-200 bg-brand-50/50' : 'border-ink-100 bg-ink-50/60'}`}>
      <div className="text-[11px] text-ink-400">{label}</div>
      <div className={`mt-0.5 text-base font-semibold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="text-[11px] text-ink-400">{sub}</div>}
    </div>
  );
}

const SaveFirst = () => <div className="p-4 text-sm text-ink-400">Save the product first.</div>;

function BinTab({ productId, editable }: { productId: number; editable: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: locations = [] } = useLookup('locations', 'id, code, name');
  const { data: bins = [] } = useLookup('bins', 'id, code, name, location_id');
  const { data: current = [] } = useQuery({
    queryKey: ['product-bins', productId],
    queryFn: async () => (await supabase.from('product_bins').select('*').eq('product_id', productId)).data ?? [],
  });
  async function setBin(locationId: number, binId: number | null) {
    const { error } = binId
      ? await supabase.from('product_bins').upsert({ product_id: productId, location_id: locationId, bin_id: binId })
      : await supabase.from('product_bins').delete().eq('product_id', productId).eq('location_id', locationId);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['product-bins', productId] });
    toast('ok', 'Bin saved');
  }
  return (
    <table className="table">
      <thead><tr><th>Warehouse</th><th>Bin / shelf</th></tr></thead>
      <tbody>
        {locations.map((l) => {
          const opts = bins.filter((b) => b.location_id === l.id);
          const cur = (current as Row[]).find((c) => c.location_id === l.id)?.bin_id ?? '';
          return (
            <tr key={l.id}>
              <td>{l.name}</td>
              <td>
                {opts.length ? (
                  <select className="input w-64" disabled={!editable} value={cur} onChange={(e) => setBin(l.id, e.target.value ? Number(e.target.value) : null)}>
                    <option value="">— No bin —</option>
                    {opts.map((b) => <option key={b.id} value={b.id}>{b.code}{b.name ? ` · ${b.name}` : ''}</option>)}
                  </select>
                ) : <span className="text-xs text-ink-400">No bins set up for this warehouse (Master → Bins)</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PriceList({ productId, kind, editable }: { productId: number; kind: 'customer' | 'supplier'; editable: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const table = kind === 'customer' ? 'customer_prices' : 'supplier_prices';
  const party = kind === 'customer' ? 'customers' : 'suppliers';
  const key = ['product-prices', kind, productId];
  const { data: rows = [] } = useQuery({
    queryKey: key,
    queryFn: async () => (await supabase.from(table).select(`id, price, party:${party}(id, code, name)`).eq('product_id', productId)).data ?? [],
  });
  const { data: parties = [] } = useLookup(party, 'id, code, name');
  const [pick, setPick] = useState('');
  const [price, setPrice] = useState('');
  const used = useMemo(() => new Set((rows as Row[]).map((r) => r.party?.id)), [rows]);
  async function add() {
    if (!pick || !price) return toast('err', `Choose the ${kind} and enter the price`);
    const { error } = await supabase.from(table).upsert({ [`${kind}_id`]: Number(pick), product_id: productId, price: Number(price) }, { onConflict: `${kind}_id,product_id` });
    if (error) return toast('err', errorMessage(error));
    setPick(''); setPrice('');
    qc.invalidateQueries({ queryKey: key });
  }
  async function remove(id: number) {
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: key });
  }
  return (
    <div>
      <div className="mb-2 text-sm font-semibold text-ink-700">{kind === 'customer' ? 'Special price for a customer' : 'Supplier and their price'}</div>
      {editable && (
        <div className="mb-3 flex flex-wrap gap-2">
          <select className="input w-72" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">— Select {kind} —</option>
            {parties.filter((x) => !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
          </select>
          <input className="input w-32" inputMode="decimal" placeholder="Price" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ''))} />
          <button className="btn-primary" onClick={add}>Add</button>
        </div>
      )}
      <table className="table">
        <thead><tr><th>{kind === 'customer' ? 'Customer' : 'Supplier'}</th><th className="num">Price</th><th /></tr></thead>
        <tbody>
          {(rows as Row[]).map((r) => (
            <tr key={r.id}><td>{r.party?.code} · {r.party?.name}</td><td className="num">{money(r.price)}</td>
              <td className="w-10">{editable && <button className="text-ink-300 hover:text-rose-600" onClick={() => remove(r.id)}><Trash2 size={15} /></button>}</td></tr>
          ))}
          {!rows.length && <tr><td colSpan={3} className="text-center text-ink-400">None yet</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function LocationTab({ productId, unit, per }: { productId: number; unit: string; per: number }) {
  const { data: rows = [] } = useQuery({
    queryKey: ['product-stock', productId],
    queryFn: async () => (await supabase.from('stocks').select('qty, location:locations(name)').eq('product_id', productId)).data ?? [],
  });
  return (
    <table className="table">
      <thead><tr><th>Warehouse</th><th className="num">Stock ({unit})</th>{per > 1 && <th className="num">Cartons</th>}</tr></thead>
      <tbody>
        {(rows as Row[]).map((s, i) => (
          <tr key={i}><td>{s.location?.name}</td><td className="num">{qtyFmt(s.qty)}</td>{per > 1 && <td className="num">{qtyFmt(Math.floor(Number(s.qty) / per))} CTN + {qtyFmt(Number(s.qty) % per)}</td>}</tr>
        ))}
        {!rows.length && <tr><td colSpan={3} className="text-center text-ink-400">No stock yet</td></tr>}
      </tbody>
    </table>
  );
}

function HistoryTab({ productId }: { productId: number }) {
  const { data: rows = [] } = useQuery({
    queryKey: ['product-moves', productId],
    queryFn: async () => (await supabase.from('stock_movements').select('*, location:locations(name)').eq('product_id', productId).order('id', { ascending: false }).limit(200)).data ?? [],
  });
  return (
    <table className="table">
      <thead><tr><th>Date</th><th>Warehouse</th><th>Type</th><th>Ref</th><th className="num">Qty</th><th className="num">Balance</th></tr></thead>
      <tbody>
        {(rows as Row[]).map((m) => (
          <tr key={m.id}>
            <td className="whitespace-nowrap">{dateTimeFmt(m.created_at)}</td><td>{m.location?.name}</td><td><Badge>{m.type}</Badge></td><td>{m.ref_no}</td>
            <td className={`num ${m.qty < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{qtyFmt(m.qty)}</td><td className="num">{qtyFmt(m.balance)}</td>
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={6} className="text-center text-ink-400">No transactions yet</td></tr>}
      </tbody>
    </table>
  );
}

function PriceLog({ productId }: { productId: number }) {
  const { data: rows = [] } = useQuery({
    queryKey: ['product-pricelog', productId],
    queryFn: async () => (await supabase.from('price_changes').select('*').eq('product_id', productId).order('id', { ascending: false }).limit(100)).data ?? [],
  });
  return (
    <table className="table">
      <thead><tr><th className="w-56">Date</th><th className="num w-48">Sales price</th><th className="num w-48">Cost</th><th /></tr></thead>
      <tbody>
        {(rows as Row[]).map((r) => {
          const cell = (a: unknown, b: unknown) => Number(a) === Number(b)
            ? <span className="text-ink-300">{money(Number(b))} · no change</span>
            : <span>{money(Number(a))} → <b className={Number(b) > Number(a) ? 'text-emerald-700' : 'text-rose-600'}>{money(Number(b))}</b></span>;
          return (
            <tr key={r.id}><td className="whitespace-nowrap">{dateTimeFmt(r.created_at)}</td>
              <td className="num">{cell(r.old_sell_price, r.new_sell_price)}</td>
              <td className="num">{cell(r.old_cost_price, r.new_cost_price)}</td><td /></tr>
          );
        })}
        {!rows.length && <tr><td colSpan={4} className="text-center text-ink-400">No price changes yet</td></tr>}
      </tbody>
    </table>
  );
}
