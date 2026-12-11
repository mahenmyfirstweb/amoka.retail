import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { supabase } from '../lib/supabase';
import { LayoutGrid, List, PackageSearch, RefreshCw, Search, X } from 'lucide-react';
import { stockAt, useStore, type Row } from '../lib/store';
import { price, qtyFmt } from '../lib/format';
import { CustomerBar, ShopPicker, Empty, ProductImage, Sheet, Stepper, TopBar, CtnPcs , useCan } from '../ui';

/** Pieces per carton (0 when the product is not sold by carton). */
const perOf = (p: Row) => (Number(p.pcs_per_carton) > 1 ? Number(p.pcs_per_carton) : 0);

export default function Catalog() {
  const { products: allProducts, categories, priceFor, cartQty, addToCart: addNow, setQty, profile, refreshData, refreshStock, syncing, customer, settings } = useStore();
  // A product can only be added once the shop is chosen: the shop picker opens on the first add.
  const [waiting, setWaiting] = useState<{ p: Row; qty?: number } | null>(null);
  const addToCart = (p: Row, qty?: number) => (customer ? addNow(p, qty) : setWaiting({ p, qty }));
  /** CTN / PCS boxes: first tap above 0 adds the product, 0 + 0 takes it out of the cart. */
  const change = (p: Row, v: number) => (cartQty(p.id) ? setQty(p.id, v) : v > 0 && addToCart(p, v));
  // Always show fresh stock: on open and every 2 minutes.
  useEffect(() => {
    refreshStock();
    const t = setInterval(refreshStock, 120_000);
    return () => clearInterval(t);
  }, [refreshStock]);
  // The chosen category is kept in the address (?cat=&sub=), so Refresh / reload / going back keeps the same page.
  const [sp, setSp] = useSearchParams();
  const cat = sp.get('cat') ? Number(sp.get('cat')) : null;
  const sub = sp.get('sub') ? Number(sp.get('sub')) : null;
  const go = (c: number | null, s: number | null) => {
    const n = new URLSearchParams(sp);
    if (c) n.set('cat', String(c)); else n.delete('cat');
    if (s) n.set('sub', String(s)); else n.delete('sub');
    setSp(n, { replace: true });
  };
  const setCat = (c: number | null) => go(c, null);
  const setSub = (s: number | null) => go(cat, s);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('amoka.sales.view') as 'grid' | 'list') ?? 'grid');
  const [detail, setDetail] = useState<Row | null>(null);
  const loc = profile?.location_id;
  // Stock filter: the office can allow only products with stock (Company settings); otherwise the salesman can tick "with stock only".
  const forced = !!settings?.sales_stock_only;
  const [stockOnly, setStockOnly] = useState(() => localStorage.getItem('amoka.sales.stockOnly') === '1');
  const onlyStock = forced || stockOnly;
  const products = useMemo(() => (onlyStock ? allProducts.filter((p) => stockAt(p, loc) > 0) : allProducts), [allProducts, onlyStock, loc]);

  const mains = categories.filter((c) => !c.parent_id);
  const subs = cat ? categories.filter((c) => c.parent_id === cat) : [];
  /** products per sub category (its own id) */
  const subCounts = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of products) if (p.category_id) m.set(p.category_id, (m.get(p.category_id) ?? 0) + 1);
    return m;
  }, [products]);
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    const parentOf = new Map(categories.map((c) => [c.id, c.parent_id ?? c.id]));
    for (const p of products) {
      const top = parentOf.get(p.category_id) ?? p.category_id;
      m.set(top, (m.get(top) ?? 0) + 1);
    }
    return m;
  }, [products, categories]);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    const allowed = sub ? new Set([sub]) : cat ? new Set([cat, ...subs.map((s) => s.id)]) : null;
    return products.filter(
      (p) =>
        (!allowed || allowed.has(p.category_id)) &&
        (!term || p.name.toLowerCase().includes(term) || p.code.toLowerCase().includes(term) || p.barcode === q.trim()),
    );
  }, [products, cat, sub, subs, q]);

  function toggleView(v: 'grid' | 'list') {
    setView(v);
    localStorage.setItem('amoka.sales.view', v);
  }

  return (
    <div className="pb-4">
      <TopBar
        title="Product Catalog"
        back="/"
        right={
          <div className="flex gap-1">
            <button className="rounded-full p-2 active:bg-white/10" onClick={() => { refreshData(true); refreshStock(); }} title="Refresh">
              <RefreshCw size={19} className={syncing ? 'animate-spin' : ''} />
            </button>
            <button className="rounded-full p-2 active:bg-white/10" onClick={() => toggleView(view === 'grid' ? 'list' : 'grid')}>
              {view === 'grid' ? <List size={20} /> : <LayoutGrid size={20} />}
            </button>
          </div>
        }
      />
      <CustomerBar />
      <div className="sticky top-14 z-20 space-y-2 bg-ink-50/95 px-3 pb-2 pt-3 backdrop-blur">
        <div className="relative">
          <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300" />
          <input className="input rounded-full py-2.5 pl-10" placeholder="Search products or scan barcode" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" onClick={() => setQ('')}><X size={17} /></button>}
        </div>
        {forced ? (
          <div className="px-1 text-xs font-medium text-emerald-700">Showing products with stock only</div>
        ) : (
          <label className="flex items-center gap-2 px-1 text-sm text-ink-600">
            <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={stockOnly} onChange={(e) => { setStockOnly(e.target.checked); localStorage.setItem('amoka.sales.stockOnly', e.target.checked ? '1' : '0'); }} />
            Show only products with stock <span className="text-xs text-ink-400">({allProducts.filter((p) => stockAt(p, loc) > 0).length} of {allProducts.length})</span>
          </label>
        )}
        <div className="no-scrollbar -mx-3 flex gap-2.5 overflow-x-auto px-3 pb-1 pt-1">
          <CatChip active={!cat} onClick={() => setCat(null)}>All · {products.length}</CatChip>
          {mains.map((c) => (
            <CatChip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)}>
              {c.name} <span className="font-medium opacity-60">{counts.get(c.id) ?? 0}</span>
            </CatChip>
          ))}
        </div>
        {subs.length > 0 && (
          <div className="!mt-3 rounded-2xl bg-gold-50 p-2 ring-1 ring-gold-200">
            <div className="mb-1.5 flex items-center gap-1 px-1 text-[10px] font-bold uppercase tracking-wider text-gold-700">
              <span className="rounded bg-gold-200 px-1.5 py-0.5 text-gold-800">Sub category</span> <span className="truncate">of {mains.find((m) => m.id === cat)?.name} ›</span>
            </div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
              <SubChip active={!sub} onClick={() => setSub(null)}>All <span className="opacity-60">{counts.get(cat!) ?? 0}</span></SubChip>
              {subs.map((s) => <SubChip key={s.id} active={sub === s.id} onClick={() => setSub(s.id)}>{s.name} <span className="opacity-60">{subCounts.get(s.id) ?? 0}</span></SubChip>)}
            </div>
          </div>
        )}
      </div>

      {!allProducts.length ? (
        <Empty icon={<PackageSearch size={44} />} title="No products loaded">Connect to the internet and tap refresh.</Empty>
      ) : !list.length ? (
        <Empty icon={<PackageSearch size={44} />} title="No products match" />
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 px-3 pt-1 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((p) => {
            const qty = cartQty(p.id);
            const stock = stockAt(p, loc);
            return (
              <div key={p.id} onClick={() => setDetail(p)} className={`card flex flex-col overflow-hidden active:scale-[0.99] ${qty ? 'ring-2 ring-gold-400' : ''}`}>
                <div className="relative">
                  <ProductImage p={p} className="aspect-square w-full" />
                </div>
                <div className="flex flex-1 flex-col p-3">
                  <div className="line-clamp-2 text-[13px] font-medium leading-snug text-ink-900">{p.name}</div>
                  <StockLine p={p} loc={loc} />
                  {qty || perOf(p) ? (
                    // in the cart, or sold by carton (CTN / PCS boxes start at 0): price on its own line, full-width quantity control below
                    <div className="mt-auto pt-2.5">
                      <div className="mb-2 font-semibold tabular-nums text-ink-900">{price(priceFor(p))}</div>
                      {perOf(p) ? <CtnPcs per={perOf(p)} unit={p.uom?.code ?? 'PCS'} value={qty} onChange={(v) => change(p, v)} />
                        : <Stepper size="sm" full value={qty} onChange={(v) => setQty(p.id, v)} />}
                    </div>
                  ) : (
                    <div className="mt-auto pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 truncate font-semibold tabular-nums text-ink-900">{price(priceFor(p))}</div>
                        <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-700 text-lg text-white active:scale-90" onClick={(e) => { e.stopPropagation(); addToCart(p); }}>+</button>
                      </div>
                      {perOf(p) > 0 && (
                        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] font-bold">
                          <button className="rounded-full bg-gold-50 py-1.5 text-gold-700 ring-1 ring-gold-200 active:scale-95" onClick={(e) => { e.stopPropagation(); addToCart(p, perOf(p)); }}>+1 CTN</button>
                          <button className="rounded-full bg-ink-50 py-1.5 text-ink-700 ring-1 ring-ink-100 active:scale-95" onClick={(e) => { e.stopPropagation(); addToCart(p, 1); }}>+1 PCS</button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="divide-y divide-ink-100 bg-white">
          {list.map((p) => {
            const qty = cartQty(p.id);
            const stock = stockAt(p, loc);
            return (
              <div key={p.id} onClick={() => setDetail(p)} className="flex items-center gap-3 px-3 py-2.5 active:bg-ink-50">
                <ProductImage p={p} className="h-14 w-14 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink-900">{p.name}</div>
                  <StockLine p={p} loc={loc} />
                  <div className="text-sm font-semibold tabular-nums">{price(priceFor(p))}</div>
                </div>
                {qty || perOf(p) ? (perOf(p) ? <div className="w-36 shrink-0"><CtnPcs per={perOf(p)} unit={p.uom?.code ?? 'PCS'} value={qty} onChange={(v) => change(p, v)} /></div> : <Stepper size="sm" value={qty} onChange={(v) => setQty(p.id, v)} />) : perOf(p) ? (
                  <div className="flex shrink-0 flex-col gap-1.5 text-[11px] font-bold">
                    <button className="rounded-full bg-gold-50 px-3 py-1.5 text-gold-700 ring-1 ring-gold-200" onClick={(e) => { e.stopPropagation(); addToCart(p, perOf(p)); }}>+1 CTN</button>
                    <button className="rounded-full bg-ink-50 px-3 py-1.5 text-ink-700 ring-1 ring-ink-100" onClick={(e) => { e.stopPropagation(); addToCart(p, 1); }}>+1 PCS</button>
                  </div>
                ) : (
                  <button className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-700 text-lg text-white" onClick={(e) => { e.stopPropagation(); addToCart(p); }}>+</button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ProductSheet p={detail} onClose={() => setDetail(null)} onAdd={addToCart} />
      <ShopPicker open={!!waiting} onClose={() => setWaiting(null)} onPicked={() => { if (waiting) addNow(waiting.p, waiting.qty); }} />
    </div>
  );
}

function CatChip({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`shrink-0 rounded-xl px-4 py-2.5 text-[15px] font-extrabold tracking-tight transition ${active ? 'bg-brand-700 text-gold-300 shadow-md' : 'bg-white text-ink-900 ring-2 ring-ink-200'}`}>
      {children}
    </button>
  );
}
function SubChip({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-bold transition ${active ? 'bg-gradient-to-r from-gold-500 to-gold-400 text-white shadow-md' : 'bg-white text-ink-800 ring-1 ring-gold-300'}`}>
      {children}
    </button>
  );
}

function ProductSheet({ p, onClose, onAdd: addToCart }: { p: Row | null; onClose: () => void; onAdd: (p: Row, qty?: number) => void }) {
  const can = useCan();
  const { priceFor, cartQty, setQty, profile, customer } = useStore();
  const [img, setImg] = useState(0);
  if (!p) return null;
  const qty = cartQty(p.id);
  const gallery = [p.image_url, ...(p.images ?? []).sort((a: Row, b: Row) => a.sort_order - b.sort_order).map((i: Row) => i.url)].filter(Boolean);
  const carton = Number(p.pcs_per_carton) > 1 ? Number(p.pcs_per_carton) : 0;
  const unitPrice = priceFor(p);
  return (
    <Sheet
      open
      onClose={() => { setImg(0); onClose(); }}
      footer={
        <div className="flex items-center gap-3">
          {qty && !carton ? <Stepper value={qty} onChange={(v) => setQty(p.id, v)} /> : null}
          <button className="btn-gold flex-1" onClick={() => { if (!qty) addToCart(p); onClose(); }}>
            {qty ? `Done · ${price(qty * unitPrice)}` : `Add to cart · ${price(unitPrice)}`}
          </button>
        </div>
      }
    >
      <div className="-mx-5 mb-4">
        {gallery.length ? (
          <img src={gallery[img]} alt="" className="aspect-[4/3] w-full bg-white object-contain p-3" />
        ) : (
          <ProductImage p={p} className="aspect-[4/3] w-full" />
        )}
        {gallery.length > 1 && (
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-5 pt-2">
            {gallery.map((g, i) => (
              <img key={i} src={g} alt="" onClick={() => setImg(i)} className={`h-14 w-14 shrink-0 rounded-lg bg-white object-contain ${i === img ? 'ring-2 ring-gold-400' : 'opacity-60'}`} />
            ))}
          </div>
        )}
      </div>
      {p.brand?.name && <div className="text-xs font-medium uppercase tracking-wider text-gold-600">{p.brand.name}</div>}
      <h2 className="mt-1 font-display text-2xl leading-tight text-ink-900">{p.name}</h2>
      <div className="mt-3 flex items-end gap-3">
        <div className="text-2xl font-semibold tabular-nums">{price(unitPrice)}</div>
        {unitPrice !== Number(p.sell_price) && <div className="pb-0.5 text-sm text-ink-400 line-through">{price(p.sell_price)}</div>}
        {customer && unitPrice !== Number(p.sell_price) && <span className="pb-1 text-xs font-medium text-emerald-600">price for {customer.name}</span>}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
        <Info label="Stock here" value={qtyFmt(stockAt(p, profile?.location_id))} />
        <Info label="Unit" value={p.uom?.code ?? '—'} />
        <Info label="Per carton" value={carton ? qtyFmt(carton) : '—'} />
      </div>
      {can('m_stock_all') && <LocationStock p={p} myLoc={profile?.location_id} />}
      {p.description && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink-600">{p.description}</p>}
      {carton > 0 && (
        <div className="mt-4 rounded-2xl bg-ink-50 p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Quantity · CTN + PCS</div>
          <CtnPcs size="md" per={carton} unit={p.uom?.code ?? 'PCS'} value={qty} onChange={(v) => (qty ? setQty(p.id, v) : v > 0 && addToCart(p, v))} />
        </div>
      )}
    </Sheet>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-ink-50 px-2 py-2.5">
      <div className="text-ink-400">{label}</div>
      <div className="mt-0.5 font-semibold text-ink-800">{value}</div>
    </div>
  );
}

/** Stock under the product name: here + other locations (e.g. warehouse). */
function StockLine({ p, loc }: { p: Row; loc?: number | null }) {
  const here = stockAt(p, loc);
  const total = stockAt(p, null);
  const other = Math.round((total - here) * 1000) / 1000;
  if (total <= 0) return <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-rose-600"><span className="h-1.5 w-1.5 rounded-full bg-rose-500" />Out of stock</div>;
  return (
    <div className={`mt-1 flex flex-wrap items-center gap-x-1 text-[11px] font-medium ${here > 0 ? 'text-emerald-700' : 'text-amber-600'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${here > 0 ? 'bg-emerald-500' : 'bg-amber-500'}`} />
      {loc ? `${qtyFmt(here)} in stock` : `${qtyFmt(total)} in stock`}
      {loc && other > 0 && <span className="text-ink-400">· +{qtyFmt(other)} other locations</span>}
    </div>
  );
}

/** Per-location stock list in the product pop-up. */
function LocationStock({ p, myLoc }: { p: Row; myLoc?: number | null }) {
  const { data: locations = [] } = useQuery({
    queryKey: ['locations-names'],
    staleTime: 10 * 60_000,
    queryFn: async () => (await supabase.from('locations').select('id, name').eq('is_active', true).order('name')).data ?? [],
  });
  const rows = (p.stocks ?? []).filter((s: Row) => Number(s.qty) !== 0);
  if (!rows.length) return null;
  return (
    <div className="mt-3 rounded-xl bg-ink-50 p-3 text-xs">
      <div className="mb-1 font-semibold text-ink-500">Stock by location</div>
      {rows.map((s: Row) => (
        <div key={s.location_id} className={`flex justify-between py-0.5 ${s.location_id === myLoc ? 'font-semibold text-ink-900' : 'text-ink-600'}`}>
          <span>{locations.find((l) => l.id === s.location_id)?.name ?? `Location ${s.location_id}`}{s.location_id === myLoc ? ' (mine)' : ''}</span>
          <span className="tabular-nums">{qtyFmt(s.qty)}</span>
        </div>
      ))}
    </div>
  );
}
