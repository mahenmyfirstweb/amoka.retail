import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { AlertCircle, CheckCircle2, ChevronLeft, ClipboardList, FileDown, Home, LayoutGrid, Menu, MessageCircle, Plus, Printer, Search, ShoppingCart, Store as StoreIcon, WifiOff, X } from 'lucide-react';
import { useStore, type Row } from './lib/store';
import { supabase } from './lib/supabase';
import { price } from './lib/format';
import { daysSince, overdueAge } from '../../../packages/shared/receipts';
import { startTracking, stopTracking } from './lib/location';
import { SunToggle } from './lib/sun';

// ---------- toast ----------
const ToastCtx = createContext<(kind: 'ok' | 'err', text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ id: number; kind: 'ok' | 'err'; text: string }[]>([]);
  const push = useCallback((kind: 'ok' | 'err', text: string) => {
    const id = Date.now() + Math.random();
    setT((x) => [...x, { id, kind, text }]);
    setTimeout(() => setT((x) => x.filter((y) => y.id !== id)), kind === 'err' ? 5000 : 2500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex flex-col items-center gap-2 px-4 safe-top">
        {t.map((x) => (
          <div key={x.id} className={`flex max-w-md items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium shadow-xl ${x.kind === 'ok' ? 'bg-brand-700 text-white' : 'bg-rose-600 text-white'}`}>
            {x.kind === 'ok' ? <CheckCircle2 size={18} className="text-gold-300" /> : <AlertCircle size={18} />}
            {x.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function TopBar({ title, back, right }: { title: ReactNode; back?: boolean | string; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="sticky top-0 z-30 bg-gradient-to-r from-brand-800 to-brand-600 text-white safe-top">
      <div className="flex h-14 items-center gap-2 px-3">
        {back && (
          <button className="-ml-1 rounded-full p-2 active:bg-white/10" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
            <ChevronLeft size={22} />
          </button>
        )}
        <div className="min-w-0 flex-1 truncate font-display text-lg tracking-wide">{title}</div>
        <SunToggle />
        {right}
      </div>
    </header>
  );
}

/** Shows the selected customer; tap to change. */
export function CustomerBar() {
  const { customer } = useStore();
  const [open, setOpen] = useState(false);
  return (
    <>
    <ShopPicker open={open} onClose={() => setOpen(false)} />
    <button onClick={() => setOpen(true)} className="flex w-full items-center gap-3 border-b border-ink-100 bg-white px-4 py-2.5 text-left active:bg-ink-50">
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${customer ? 'bg-gold-100 text-gold-700' : 'bg-ink-100 text-ink-400'}`}>
        <StoreIcon size={17} />
      </div>
      <div className="min-w-0 flex-1">
        {customer ? (
          <>
            <div className="truncate text-sm font-semibold text-ink-900">{customer.name}</div>
            <div className="truncate text-xs text-ink-400">{[customer.area?.name, customer.group?.name, customer.phone].filter(Boolean).join(' · ')}</div>
          </>
        ) : (
          <div className="text-sm font-semibold text-brand-700">Select customer to start the sales order</div>
        )}
      </div>
      <span className="text-xs font-semibold text-gold-600">{customer ? 'Change' : 'Select'}</span>
    </button>
    </>
  );
}

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/50 backdrop-blur-[2px] sm:items-center" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white sm:max-w-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <div className="text-base font-semibold text-ink-900">{title}</div>
          <button className="rounded-full p-1.5 text-ink-400 active:bg-ink-100" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="border-t border-ink-100 p-4 safe-bottom">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * Quantity box: the number can be cleared and retyped without removing the item.
 * Only a real number above 0 changes the cart; leaving the box empty (or 0) puts the old quantity back.
 * The item is removed only with the − button.
 */
/**
 * Number box that keeps what is typed ("12.", "0.5") while editing — a plain value={number} drops the dot.
 * Zero shows as empty (placeholder) unless showZero.
 */
export function NumInput({ value, onValue, showZero = false, className = 'input', ...rest }:
  { value: number; onValue: (v: number) => void; showZero?: boolean; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value || showZero ? String(value) : '');
  return (
    <input {...rest} className={className} inputMode="decimal" value={shown}
      onFocus={(e) => { setDraft(shown); rest.onFocus?.(e); }}
      onBlur={(e) => { setDraft(null); rest.onBlur?.(e); }}
      onChange={(e) => {
        let t = e.target.value.replace(/,/g, '.').replace(/[^0-9.]/g, '');
        const i = t.indexOf('.');
        if (i >= 0) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, '');
        setDraft(t);
        onValue(Number(t) || 0);
      }} />
  );
}

function QtyInput({ value, onChange, full }: { value: number; onChange: (v: number) => void; full?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      inputMode="decimal"
      className={`${full ? 'min-w-0 flex-1' : 'w-11'} mx-0.5 rounded-full bg-transparent py-1 text-center text-sm font-bold text-ink-900 caret-ink-900 outline-none ring-2 ring-transparent selection:bg-gold-300 selection:text-ink-900 focus:ring-gold-400`}
      value={draft ?? String(value)}
      onClick={(e) => e.stopPropagation()}
      onFocus={(e) => { setDraft(String(value)); e.target.select(); }}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.]/g, '');
        setDraft(t);
        const n = Number(t);
        if (t && n > 0) onChange(n);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

/** `full` = stretch to the width of its container (product cards in the grid). */
export function Stepper({ value, onChange, step = 1, size = 'md', full = false }: { value: number; onChange: (v: number) => void; step?: number; size?: 'sm' | 'md'; full?: boolean }) {
  const s = size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  const btn = `stepper-btn ${s} flex shrink-0 items-center justify-center rounded-full bg-white text-lg font-bold shadow-sm ring-1 ring-ink-100 transition active:scale-90`;
  return (
    <div className={`stepper flex items-center rounded-full p-0.5 ring-1 transition ${value > 0 ? 'bg-gold-50 ring-gold-300' : 'bg-ink-50 ring-ink-100'} ${full ? 'w-full justify-between' : ''}`} onClick={(e) => e.stopPropagation()}>
      <button className={`${btn} ${value > 0 ? 'text-brand-700' : 'text-ink-300'}`} onClick={(e) => { e.stopPropagation(); onChange(Math.max(0, value - step)); }}>−</button>
      <QtyInput value={value} onChange={onChange} full={full} />
      <button className={`${btn} text-brand-700`} onClick={(e) => { e.stopPropagation(); onChange(value + step); }}>+</button>
    </div>
  );
}

/**
 * Quantity as cartons + pieces for products with a carton size. The cart keeps the total in pieces;
 * extra pieces that make a full carton roll over automatically.
 */
export function CtnPcs({ per, value, onChange, unit = 'PCS', size = 'sm' }: { per: number; value: number; onChange: (v: number) => void; unit?: string; size?: 'sm' | 'md' }) {
  const ctn = Math.floor(value / per + 1e-9);
  const pcs = Math.round((value - ctn * per) * 1000) / 1000;
  const row = (label: string, v: number, set: (n: number) => void) => (
    <div className="flex items-center gap-1.5">
      <span className="w-8 shrink-0 text-right text-[11px] font-bold text-ink-500">{label}</span>
      <div className="min-w-0 flex-1"><Stepper size={size} full value={v} onChange={set} /></div>
    </div>
  );
  return (
    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
      {row('CTN', ctn, (n) => onChange(Math.max(0, n) * per + pcs))}
      {row('PCS', pcs, (n) => onChange(ctn * per + Math.max(0, n)))}
      <div className="text-center text-[10px] text-ink-400">1 CTN = {per} PCS · total {Math.round(value * 1000) / 1000}</div>
    </div>
  );
}

export function ProductImage({ p, className = '' }: { p: Row; className?: string }) {
  const [broken, setBroken] = useState(false);
  const src = p.image_url ?? p.images?.[0]?.url;
  if (src && !broken) return <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className={`bg-white object-contain p-1 ${className}`} />;
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-ink-50 via-white to-gold-50 ${className}`}>
      <span className="font-display text-4xl text-gold-400/70">{String(p.name ?? '?').slice(0, 1)}</span>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-8 py-16 text-center">
      {icon && <div className="mb-3 text-ink-200">{icon}</div>}
      <div className="font-semibold text-ink-700">{title}</div>
      {children && <div className="mt-1 text-sm text-ink-400">{children}</div>}
    </div>
  );
}

/** Feature switched on for this user group (admin: Security → Mobile User Roles). */
export function useCan() {
  const { permissions } = useStore();
  return (area: string) => permissions.has(area);
}

const TABS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/catalog', label: 'Product Catalog', icon: LayoutGrid, need: 'm_catalog' },
  { to: '/cart', label: 'Cart', icon: ShoppingCart },
  { to: '/orders', label: 'Invoices', icon: ClipboardList },
  { to: '/more', label: 'More', icon: Menu },
];

// Vercel builds use the Supabase cloud database, which is now the test copy.
const IS_TEST_SITE = /supabase\.co/.test((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '');

export function AppShell() {
  const can = useCan();
  const { cart, online, pending, profile, settings } = useStore();
  // Share location for the admin Live Map while the app is open (company setting).
  useEffect(() => {
    if (!profile?.id || settings?.track_location === false) return;
    startTracking(profile.id);
    return () => stopTracking();
  }, [profile?.id, settings?.track_location]);
  const loc = useLocation();
  const count = cart.length;
  const total = cart.reduce((s, l) => s + l.qty * l.price - l.discount, 0);
  const showCartBar = count > 0 && loc.pathname.startsWith('/catalog');
  return (
    <div className="flex h-full flex-col">
      {!online && (
        <div className="flex items-center justify-center gap-2 bg-amber-500 px-3 py-1 text-xs font-semibold text-ink-950 safe-top">
          <WifiOff size={13} /> Offline — orders are saved on this device and sent automatically{pending.length ? ` (${pending.length} waiting)` : ''}
        </div>
      )}
      {IS_TEST_SITE && (
        <div className="bg-red-600 px-3 py-1 text-center text-xs font-bold text-white safe-top">
          TEST SITE: practice only. Real orders go in sales.amoka.online
        </div>
      )}
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>
      {showCartBar && (
        <NavLink to="/cart" className="mx-3 mb-2 flex items-center justify-between rounded-2xl bg-gradient-to-r from-brand-700 to-sea-600 px-5 py-3.5 text-white shadow-xl">
          <span className="text-sm"><b>{count}</b> item{count === 1 ? '' : 's'}</span>
          <span className="font-semibold">View cart · {price(total)}</span>
        </NavLink>
      )}
      <nav className="grid grid-cols-5 border-t border-ink-100 bg-white safe-bottom">
        {TABS.filter((t) => !t.need || can(t.need)).map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `relative flex flex-col items-center gap-0.5 py-2 text-center text-[11px] font-medium leading-tight ${isActive ? 'text-ink-900' : 'text-ink-400'}`}>
            {({ isActive }) => (
              <>
                <t.icon size={22} strokeWidth={isActive ? 2.4 : 1.8} className={isActive ? 'text-gold-600' : ''} />
                {t.label}
                {t.to === '/cart' && count > 0 && <span className="absolute right-[22%] top-1 min-w-[18px] rounded-full bg-gold-500 px-1 text-center text-[10px] font-bold text-white">{count}</span>}
                {t.to === '/orders' && pending.length > 0 && <span className="absolute right-[22%] top-1 h-2.5 w-2.5 rounded-full bg-amber-500" />}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

// ---------- Credit limit / overdue pop-up ----------
export const isCreditBlock = (msg: string) => msg.startsWith('CREDIT_BLOCK');
export const creditText = (msg: string) => msg.replace(/^CREDIT_BLOCK:\s*/, '');

export function CreditBlockSheet({ message, customerId, onClose, onSaveAsOrder }: {
  message: string | null;
  customerId?: number | null;
  onClose: () => void;
  onSaveAsOrder?: () => void;
}) {
  const nav = useNavigate();
  if (!message) return null;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Credit limit reached"
      footer={
        <div className="space-y-2">
          {customerId && (
            <button className="btn-gold w-full py-3.5" onClick={() => { onClose(); nav(`/collect/${customerId}`); }}>
              Collect payment now
            </button>
          )}
          {onSaveAsOrder && <button className="btn-secondary w-full" onClick={() => { onClose(); onSaveAsOrder(); }}>Save as sales order instead</button>}
          <button className="btn-ghost w-full" onClick={onClose}>Close</button>
        </div>
      }
    >
      <div className="flex items-start gap-3 rounded-2xl bg-rose-50 p-4 text-rose-800 ring-1 ring-rose-200">
        <AlertCircle size={22} className="mt-0.5 shrink-0" />
        <p className="text-sm leading-relaxed">{creditText(message)}</p>
      </div>
      <p className="mt-3 text-xs text-ink-400">New credit invoices are allowed again once the payment is collected. Invoices paid in full now, and sales orders, can still be created.</p>
    </Sheet>
  );
}

// ---------- Print preview ----------
/** Shows the exact 80mm / 58mm printout before printing; Print / PDF / WhatsApp from here. */
export function PrintPreview({ html, title = 'Print preview', onClose, onPrint, onPdf, onWhatsapp }: {
  html: string | null;
  title?: string;
  onClose: () => void;
  onPrint: () => Promise<unknown> | void;
  onPdf?: () => Promise<unknown> | void;
  onWhatsapp?: () => Promise<unknown> | void;
}) {
  const can = useCan();
  const [height, setHeight] = useState(600);
  const [busy, setBusy] = useState('');
  const toast = useToast();
  if (!html) return null;
  const run = async (key: string, fn?: () => Promise<unknown> | void) => {
    if (!fn) return;
    setBusy(key);
    try { await fn(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(''); }
  };
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink-950/80 backdrop-blur-sm">
      <div className="flex items-center justify-between px-4 py-3 text-white safe-top">
        <span className="font-semibold">{title}</span>
        <button className="rounded-full p-2 active:bg-white/10" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="mx-auto w-fit rounded-md bg-white p-2 shadow-2xl">
          <iframe
            title="preview"
            srcDoc={html.replace('<body>', '<body style="margin:0 auto">')}
            className="block w-[310px] border-0 bg-white"
            style={{ height }}
            onLoad={(e) => {
              const doc = e.currentTarget.contentDocument;
              if (doc) setHeight(Math.max(300, doc.documentElement.scrollHeight + 8));
            }}
          />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 bg-white p-3 safe-bottom">
        {can('m_print') && <button className="btn-primary" disabled={!!busy} onClick={() => run('print', onPrint)}><Printer size={17} /> {busy === 'print' ? '…' : 'Print'}</button>}
        {can('m_whatsapp') && <button className="btn-secondary" disabled={!!busy || !onPdf} onClick={() => run('pdf', onPdf)}><FileDown size={17} /> PDF</button>}
        {can('m_whatsapp') && <button className="btn-secondary !text-emerald-700" disabled={!!busy || !onWhatsapp} onClick={() => run('wa', onWhatsapp)}><MessageCircle size={17} /> WhatsApp</button>}
      </div>
    </div>
  );
}

/** Highlighted outstanding + overdue panel for a shop. */
export function OutstandingPanel({ status }: { status: Row | null | undefined }) {
  if (!status) return null;
  const overdue = Number(status.overdue_amount) > 0.004;
  return (
    <div className={`overflow-hidden rounded-2xl ring-1 ${overdue ? 'bg-rose-50 ring-rose-200' : 'bg-brand-700 ring-brand-700'}`}>
      <div className={`flex items-end justify-between px-4 py-3 ${overdue ? 'bg-rose-600 text-white' : 'text-white'}`}>
        <div>
          <div className="text-[11px] uppercase tracking-wider opacity-80">Shop total outstanding</div>
          <div className="text-3xl font-bold tracking-tight tabular-nums">{price(status.outstanding)}</div>
        </div>
        {Number(status.credit_limit) > 0 && (
          <div className="text-right text-xs opacity-90">Limit {price(status.credit_limit)}<br />Available {price(status.available)}</div>
        )}
      </div>
      {overdue ? (
        <div className="grid grid-cols-2 gap-3 px-4 py-3 text-sm text-rose-800">
          <div><div className="text-[11px] text-rose-500">Overdue amount</div><div className="text-lg font-semibold tabular-nums">{price(status.overdue_amount)}</div></div>
          <div><div className="text-[11px] text-rose-500">Overdue invoices</div><div className="text-lg font-semibold">{status.overdue_count}</div></div>
          <div className="col-span-2 rounded-xl bg-white px-3 py-2 ring-1 ring-rose-200">
            <div className="text-[11px] text-rose-500">Overdue for (oldest, due {status.oldest_due ? new Date(status.oldest_due).toLocaleDateString('en-GB') : '—'})</div>
            <div className="text-base font-bold">{overdueAge(status.oldest_due)} <span className="text-xs font-medium text-rose-500">({daysSince(status.oldest_due)} days)</span></div>
          </div>
        </div>
      ) : (
        <div className="px-4 pb-3 text-xs text-emerald-300">No overdue invoices</div>
      )}
    </div>
  );
}

/** "Sell from": Amoka or Star Lucents Pte Ltd — invoice header, GST and warehouse follow the choice. */
export function CompanyPicker({ dark = false }: { dark?: boolean }) {
  const { companies, company, setCompanyId, cart } = useStore();
  if (companies.length < 2) return null;
  const short = (n: string) => String(n).replace(/\s*PTE\.?\s*LTD\.?$/i, '');
  return (
    <div className={`flex items-center gap-2 ${dark ? 'text-white' : 'text-ink-600'}`}>
      <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider">Sell from</span>
      <div className={`inline-flex rounded-full p-0.5 text-xs ${dark ? 'bg-white/20 ring-1 ring-white/30' : 'bg-ink-100'}`}>
        {companies.map((c) => {
          const on = company?.id === c.id;
          return (
            <button key={c.id} onClick={() => {
              if (on) return;
              if (cart.length && !confirm(`Switch to ${c.name}? The cart stays, prices and GST follow the new company.`)) return;
              setCompanyId(c.id);
            }} className={`rounded-full px-3 py-1 font-semibold ${on ? (dark ? 'bg-gold-400 text-ink-950 shadow' : 'bg-white text-ink-900 shadow-sm') : (dark ? 'text-white' : 'text-ink-600')}`}>
              {short(c.name)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Shop list (all shops; the current one on top). */
export function ShopPicker({ open, onClose, onPicked }: { open: boolean; onClose: () => void; onPicked?: (c: Row) => void }) {
  const { customers, customer, setCustomer, profile, online, refreshData } = useStore();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const t = q.trim().toLowerCase();
  const list = customers.filter((c) => !t || c.name.toLowerCase().includes(t) || c.code.toLowerCase().includes(t) || (c.phone ?? '').includes(t) || (c.area?.name ?? '').toLowerCase().includes(t)).slice(0, 300);
  // onPicked runs first (e.g. adds the product), then the shop is set, which prices the whole cart for that shop
  const choose = async (c: Row) => { onPicked?.(c); setQ(''); onClose(); await setCustomer(c); };
  if (adding) return <AddCustomer open onClose={() => setAdding(false)} onSaved={async (c) => { setAdding(false); await refreshData(true); choose(c); }} />;
  return (
    <Sheet open={open} onClose={onClose} title="Select the shop">
      <div className="relative mb-3">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300" />
        <input className="input rounded-full py-2.5 pl-10" placeholder="Search shop name, code, phone or area" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      {online && (
        <button className="mb-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gold-300 py-2.5 text-sm font-semibold text-gold-700 active:bg-gold-50" onClick={() => setAdding(true)}>
          <Plus size={17} /> Add new customer
        </button>
      )}
      {customer && !t && (
        <button className="mb-2 w-full rounded-2xl bg-gold-50 p-3 text-left ring-1 ring-gold-200 active:scale-[0.99]" onClick={onClose}>
          <div className="text-xs text-gold-700">Continue with</div>
          <div className="font-semibold text-ink-900">{customer.name}</div>
        </button>
      )}
      <div className="divide-y divide-ink-100">
        {list.map((c) => (
          <button key={c.id} className={`block w-full py-2.5 text-left active:bg-ink-50 ${customer?.id === c.id ? 'text-gold-700' : ''}`} onClick={() => choose(c)}>
            <div className="font-medium">{c.name}</div>
            <div className="text-xs text-ink-400">{[c.code, c.area?.name, c.phone].filter(Boolean).join(' · ')}{c.created_by_name ? ` · added by ${c.created_by === profile?.id ? 'you' : c.created_by_name}` : ''}</div>
          </button>
        ))}
        {!list.length && <div className="py-6 text-center text-sm text-ink-400">No shops found</div>}
      </div>
    </Sheet>
  );
}

/** New retail shop form (shop list screen and the shop picker). */
export function AddCustomer({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (c: Row) => void }) {
  const toast = useToast();
  const { profile } = useStore();
  const [f, setF] = useState<Row>({});
  const [busy, setBusy] = useState(false);
  async function save() {
    const t = (k: string) => (f[k] ?? '').toString().trim();
    if (!t('name')) return toast('err', 'Enter the shop name');
    if (!t('contact_person')) return toast('err', 'Enter the contact person');
    if (!t('phone')) return toast('err', 'Enter the phone number');
    if (!t('address')) return toast('err', 'Enter the address');
    if (!t('postal_code')) return toast('err', 'Enter the postal code');
    setBusy(true);
    const code = f.code?.trim() ? f.code.trim().toUpperCase() : null; // empty = made automatically
    const { data, error } = await supabase
      .from('customers')
      .insert({ code, name: t('name').toUpperCase(), contact_person: t('contact_person'), phone: t('phone'), address: t('address'), postal_code: t('postal_code'), salesman_id: profile?.id })
      .select()
      .single();
    setBusy(false);
    if (error) return toast('err', error.message);
    toast('ok', 'Shop added');
    setF({});
    onSaved(data);
  }
  const field = (k: string, label: string, type = 'text', upper = false) => (
    <label className="block"><span className="label">{label}</span>
      {type === 'textarea'
        ? <textarea className="input" rows={2} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input className="input" type={type} inputMode={type === 'tel' ? 'tel' : undefined} autoCapitalize={upper ? 'characters' : undefined} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: upper ? e.target.value.toUpperCase() : e.target.value })} />}
    </label>
  );
  return (
    <Sheet open={open} onClose={onClose} title="New retail shop" footer={<button className="btn-primary w-full" onClick={save} disabled={busy}>Save shop</button>}>
      <div className="space-y-3">
        {field('name', 'Shop name *', 'text', true)}
        {field('contact_person', 'Contact person *')}
        {field('phone', 'Phone *', 'tel')}
        {field('address', 'Address *', 'textarea')}
        {field('postal_code', 'Postal code *')}
        {field('code', 'Code (optional — auto if empty)')}
      </div>
    </Sheet>
  );
}
