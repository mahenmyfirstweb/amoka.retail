import { BrandLogo, GoldRule } from './Brand';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import {
  BarChart3,
  Boxes,
  ChevronDown,
  Database,
  FileSignature,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  Package,
  Receipt,
  Repeat,
  Settings2,
  IndianRupee,
  Tag,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Wallet,
  Warehouse,
  Wrench,
  X,
  Landmark,
  Award,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useLookup } from '../lib/data';
import { SunToggle } from '../lib/sun';
import { useActiveCompany } from '../lib/company';

// Vercel builds use the Supabase cloud database, which is now the test copy.
const IS_TEST_SITE = /supabase\.co/.test((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '');

export type Region = 'IN' | 'SG';
export interface Item {
  to: string;
  label: string;
  need?: string;
  region?: Region | 'ALL';   // overrides the group's region
}
export interface Group {
  label: string;
  icon: ReactNode;
  items: Item[];
  need?: string;
  region: Region | 'ALL';
}

const IN_PATHS = ['/india', '/shipping-instructions', '/gst', '/export-invoices', '/eway-invoices', '/settings/ewaybill', '/m/india_'];
/** Which side a page belongs to (null = both). */
export const regionOfPath = (p: string): Region | null => (IN_PATHS.some((x) => p.startsWith(x)) ? 'IN' : p === '/' || p.startsWith('/intake') || p.startsWith('/users') || p.startsWith('/roles') || p.startsWith('/account') ? null : 'SG');
export const itemRegion = (g: Group, i: Item) => i.region ?? g.region;
/** India-side roles: they see only the menus they are explicitly given. */
export const INDIA_ROLES = ['EXPORTER', 'FINANCE', 'OPERATIONS'];
/** Does this role see this menu item? (the same rule the sidebar uses) */
export const menuVisible = (role: string, can: (area: string) => boolean, g: Group, i: Item, hidden?: Set<string>) =>
  (!g.need || can(g.need)) && (i.need ? can(i.need) : !INDIA_ROLES.includes(role)) && !hidden?.has(i.to);
const REGION_KEY = 'amoka.region';
const readRegion = (): Region => { try { return localStorage.getItem(REGION_KEY) === 'IN' ? 'IN' : 'SG'; } catch { return 'SG'; } };

export const MENU: Group[] = [
  {
    label: 'Master',
    region: 'SG',
    icon: <Database size={17} />,
    items: [
      { to: '/settings', label: 'Company', need: 'settings' },
      { to: '/m/locations', label: 'Location' },
      { to: '/m/customers', label: 'Customer' },
      { to: '/m/customer_groups', label: 'Customer Group' },
      { to: '/m/suppliers', label: 'Supplier', need: 'suppliers' },
      { to: '/m/terms', label: 'Day Terms' },
      { to: '/m/currencies', label: 'Currency' },
      { to: '/m/banks', label: 'Bank' },
      { to: '/m/paymodes', label: 'Paymode' },
      { to: '/m/taxes', label: 'Tax' },
      { to: '/m/areas', label: 'Area' },
      { to: '/m/bins', label: 'Bin' },
      { to: '/m/vehicles', label: 'Vehicles' },
      { to: '/india/master/goods', label: 'Products', need: 'india_stock', region: 'IN' },
      { to: '/india/master/stickers', label: 'Stickers', need: 'india_packing', region: 'IN' },
      { to: '/india/master/covers', label: 'Packing Covers', need: 'india_packing', region: 'IN' },
      { to: '/m/india_suppliers', label: 'Suppliers (India)', need: 'india_accounts', region: 'IN' },
      { to: '/m/india_customers', label: 'Customers (India)', need: 'india_accounts', region: 'IN' },
      { to: '/m/india_bank_accounts', label: 'Bank Accounts (India)', need: 'india_accounts', region: 'IN' },
    ],
  },
  {
    label: 'Products',
    region: 'SG',
    icon: <Package size={17} />,
    items: [
      { to: '/categories', label: 'Category & Sub Category' },
      { to: '/m/uoms', label: 'UOM' },
      { to: '/m/brands', label: 'Brand' },
      { to: '/products', label: 'Products' },
      { to: '/products/cartons', label: 'Carton Sizes (CTN)' },
      { to: '/products/stock', label: 'Product Stock' },
      { to: '/products/price-changes', label: 'Price Change' },
      { to: '/prices/customer', label: 'Customer Price', need: 'prices' },
      { to: '/prices/supplier', label: 'Supplier Price', need: 'prices' },
    ],
  },
  {
    label: 'Purchase',
    region: 'SG',
    icon: <Truck size={17} />,
    need: 'purchase',
    items: [
      { to: '/purchase/QUOTE', label: 'Purchase Quote' },
      { to: '/purchase/ORDER', label: 'Purchase Order' },
      { to: '/purchase/GRN', label: 'Goods Receive' },
      { to: '/purchase/RETURN', label: 'Purchase Return / CN' },
      { to: '/payments', label: 'Payments' },
      { to: '/reports/payable', label: 'Account Payable' },
    ],
  },
  {
    label: 'Sales',
    region: 'SG',
    icon: <ShoppingCart size={17} />,
    items: [
      { to: '/sales/QUOTE', label: 'Sales Quote' },
      { to: '/sales/ORDER', label: 'Sales Order' },
      { to: '/sales/INVOICE', label: 'Sales Invoice' },
      { to: '/sales/DELIVERY', label: 'Delivery Order' },
      { to: '/sales/RETURN', label: 'Sales Return' },
      { to: '/receipts', label: 'Receipts' },
      { to: '/reports/receivable', label: 'Account Receivable' },
      { to: '/statement', label: 'Customer Statement' },
    ],
  },
  {
    label: 'Transfers',
    region: 'SG',
    icon: <Repeat size={17} />,
    items: [
      { to: '/stock/requests', label: 'Stock Request' },
      { to: '/stock/transfers', label: 'Product Transfer', need: 'stock' },
    ],
  },
  {
    label: 'Stock Update',
    region: 'SG',
    icon: <Boxes size={17} />,
    items: [
      { to: '/intake', label: 'Stock Intake (Export)', need: 'stock_intake', region: 'ALL' },
      { to: '/stock/ADJUST', label: 'Stock Adjustment', need: 'stock' },
      { to: '/stock/STOCKTAKE', label: 'Stock Take', need: 'stock' },
      { to: '/stock/movements', label: 'Stock Movements', need: 'stock' },
    ],
  },
  {
    label: 'Invoice',
    region: 'IN',
    icon: <FileText size={17} />,
    items: [
      { to: '/export-invoices', label: 'Commercial Invoice & Packing List', need: 'export_invoice' },
      { to: '/eway-invoices', label: 'E-way Bill Invoice', need: 'export_invoice' },
      { to: '/shipping-instructions', label: 'Shipping Instruction', need: 'export_invoice' },
    ],
  },
  {
    label: 'Product Stock',
    region: 'IN',
    icon: <Warehouse size={17} />,
    items: [
      { to: '/india/stock', label: 'Stock Balance', need: 'india_stock' },
      { to: '/india/purchases', label: 'Inward (Purchase)', need: 'india_stock' },
      { to: '/india/releases', label: 'Outward (Release)', need: 'india_stock' },
      { to: '/india/adjustments', label: 'Stock Adjustment', need: 'india_stock' },
      { to: '/india/ledger', label: 'Stock Ledger', need: 'india_stock' },
      { to: '/india/old-stock', label: 'Old Stock (not used)', need: 'india_stock' },
    ],
  },
  {
    label: 'Sticker & Cover Stock',
    region: 'IN',
    icon: <Tag size={17} />,
    items: [
      { to: '/india/items/stickers', label: 'Sticker Stock', need: 'india_packing' },
      { to: '/india/stickers/inward', label: 'Sticker Inward', need: 'india_packing' },
      { to: '/india/stickers/outward', label: 'Sticker Outward', need: 'india_packing' },
      { to: '/india/items/covers', label: 'Packing Cover Stock', need: 'india_packing' },
      { to: '/india/covers/inward', label: 'Packing Cover Inward', need: 'india_packing' },
      { to: '/india/covers/outward', label: 'Packing Cover Outward', need: 'india_packing' },
    ],
  },
  {
    label: 'India Accounts (GST)',
    region: 'IN',
    icon: <IndianRupee size={17} />,
    items: [
      { to: '/gst', label: 'GST Dashboard', need: 'india_accounts' },
      { to: '/gst/sales', label: 'Sales Invoices (India)', need: 'india_accounts' },
      { to: '/gst/expenses', label: 'Expenses', need: 'india_accounts' },
      { to: '/gst/payments', label: 'Payments & Receipts', need: 'india_accounts' },
      { to: '/gst/bank-book', label: 'Bank / Cash Book', need: 'india_accounts' },
      { to: '/gst/ledgers', label: 'Ledgers', need: 'india_accounts' },
      { to: '/gst/sales-register', label: 'Sales Register', need: 'india_accounts' },
      { to: '/gst/purchase-register', label: 'Purchase Register', need: 'india_accounts' },
      { to: '/gst/gstr1', label: 'GSTR-1', need: 'india_accounts' },
      { to: '/gst/gstr3b', label: 'GSTR-3B', need: 'india_accounts' },
      { to: '/gst/gstr2b', label: 'GSTR-2B Reconciliation', need: 'india_accounts' },
      { to: '/gst/refund', label: 'Export Refund (RFD-01)', need: 'india_accounts' },
      { to: '/gst/pl', label: 'Profit & Loss', need: 'india_accounts' },
      { to: '/gst/settings', label: 'GST Settings', need: 'india_accounts' },
    ],
  },
  {
    label: 'Invoices',
    region: 'SG',
    icon: <FileText size={17} />,
    items: [
      { to: '/sl/internal-invoices', label: 'Internal Invoice', need: 'sales_invoice' },
      { to: '/sl/invoices', label: 'Customer Invoice', need: 'sg_invoices' },
      { to: '/sl/receipts', label: 'Customer Receipts', need: 'sg_invoices' },
    ],
  },
  {
    label: 'LOA',
    region: 'SG',
    icon: <FileSignature size={17} />,
    items: [
      { to: '/sl/loa', label: 'LOA – Authorisation Letter', need: 'loa' },
    ],
  },
  {
    label: 'Finance & GST (SG)',
    region: 'SG',
    icon: <Landmark size={17} />,
    need: 'sg_accounts',
    items: [
      { to: '/sg', label: 'Finance Dashboard' },
      { to: '/sg/bills', label: 'Bills & Import GST' },
      { to: '/sg/journals', label: 'Journals' },
      { to: '/sg/ledger', label: 'General Ledger' },
      { to: '/sg/trial-balance', label: 'Trial Balance' },
      { to: '/sg/pl', label: 'Profit & Loss' },
      { to: '/sg/balance-sheet', label: 'Balance Sheet' },
      { to: '/sg/aging', label: 'Debtors & Creditors Ageing' },
      { to: '/sg/bank-rec', label: 'Bank Reconciliation' },
      { to: '/sg/gst-f5', label: 'GST F5 (Quarterly)' },
      { to: '/sg/corporate-tax', label: 'Corporate Tax (Yearly)' },
      { to: '/sg/accounts', label: 'Chart of Accounts' },
      { to: '/sg/settings', label: 'Finance Settings' },
    ],
  },
  {
    label: 'Accounts',
    region: 'SG',
    icon: <Wallet size={17} />,
    need: 'vouchers',
    items: [
      { to: '/m/accounts', label: 'Chart of Accounts' },
      { to: '/vouchers/PAYMENT', label: 'Payment Voucher' },
      { to: '/vouchers/RECEIPT', label: 'Receipt Voucher' },
      { to: '/vouchers/EXPENSE', label: 'Expense Voucher' },
      { to: '/claims', label: 'Salesman Expense Claims' },
    ],
  },
  {
    label: 'Security',
    region: 'ALL',
    icon: <ShieldCheck size={17} />,
    need: 'users',
    items: [
      { to: '/user-groups', label: 'User Group' },
      { to: '/users', label: 'User Master' },
      { to: '/user-roles', label: 'User Roles' },
      { to: '/mobile-roles', label: 'Mobile User Roles' },
    ],
  },
  {
    label: 'Utility',
    region: 'SG',
    icon: <Wrench size={17} />,
    items: [
      { to: '/import', label: 'Data Import', need: 'masters' },
      { to: '/settings/ewaybill', label: 'e-Way Bills (GST)', need: 'settings', region: 'IN' },
      { to: '/opening-balances', label: 'Opening Balance', need: 'opening_balance' },
      { to: '/deleted', label: 'Deleted Invoices', need: 'void_docs' },
      { to: '/pos/sessions', label: 'POS Settlements', need: 'pos' },
      { to: '/live-map', label: 'Live Map (Salesmen)', need: 'track_staff' },
    ],
  },
  {
    label: 'Salesman Rewards',
    region: 'SG',
    icon: <Award size={17} />,
    need: 'rewards',
    items: [
      { to: '/rewards', label: 'Targets & Rewards', need: 'rewards' },
    ],
  },
  {
    label: 'Reports',
    region: 'ALL',
    icon: <BarChart3 size={17} />,
    need: 'reports',
    items: [
      { to: '/reports', label: 'Report Management', need: 'reports' },
    ],
  },
];

function NavGroup({ g, onNavigate, region }: { g: Group; onNavigate: () => void; region: Region }) {
  const { can } = useAuth();
  const loc = useLocation();
  const { profile } = useAuth();
  // Exporter / Finance / Operations only see menu items they have an explicit permission for.
  const restricted = ['EXPORTER', 'FINANCE', 'OPERATIONS'].includes(profile?.role ?? '');
  const items = g.items.filter((i) => (i.need ? can(i.need) : !restricted) && [region, 'ALL'].includes(itemRegion(g, i)));
  const active = items.some((i) => loc.pathname.startsWith(i.to));
  const [open, setOpen] = useState(active);
  if (!items.length) return null;
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
          active ? 'text-white' : 'text-white/90 hover:bg-white/5 hover:text-white'
        }`}
      >
        <span className={active ? 'text-gold-300' : ''}>{g.icon}</span>
        <span className="flex-1 text-left">{g.label}</span>
        <ChevronDown size={14} className={`transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mb-1 ml-[22px] border-l border-white/10 pl-3">
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              onClick={onNavigate}
              className={({ isActive }) =>
                `block rounded-md px-2.5 py-1.5 text-[13px] transition ${
                  isActive ? 'bg-gold-400/15 font-medium text-gold-200' : 'text-white/90 hover:text-white'
                }`
              }
            >
              {i.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const { profile, can, signOut, locationId, setLocationId, menuHidden } = useAuth();
  const exporter = INDIA_ROLES.includes(profile?.role ?? '');
  const nav = useNavigate();
  const loc = useLocation();
  // India / Singapore: which sides does this user have menus for?
  const visible = (g: Group, i: Item) => menuVisible(profile?.role ?? '', can, g, i, menuHidden);
  // Singapore: Amoka / Star Lucents Pte Ltd — the working location decides the company
  const { company: sgCompany, companies: allCompanies, locations: compLocations } = useActiveCompany();
  // Sides the user's locations allow (locations are filtered by the database: only the ones this user may access).
  // Only Madurai ticked -> India side only; only Singapore warehouses -> Singapore side only.
  const sideOk = (r: Region) => !compLocations.length || compLocations.some((l) => (l.country ?? 'SG') === r);
  const has = (r: Region) => sideOk(r) && MENU.some((g) => g.items.some((i) => visible(g, i) && itemRegion(g, i) === r));
  const regions = (['SG', 'IN'] as Region[]).filter(has);
  const [regionState, setRegionState] = useState<Region>(readRegion);
  const region: Region = regions.includes(regionState) ? regionState : regions[0] ?? 'SG';
  const setRegion = (r: Region) => { setRegionState(r); try { localStorage.setItem(REGION_KEY, r); } catch { /* ignore */ } };
  // Opening a page of the other country switches the menu with it
  useEffect(() => {
    const r = regionOfPath(loc.pathname);
    if (r && r !== regionState && regions.includes(r)) setRegion(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname]);
  // Report opened from Report Management with "IsPdf": print (save as PDF) once nothing is loading any more
  useEffect(() => {
    if (new URLSearchParams(loc.search).get('pdf') !== '1' || loc.pathname.startsWith('/reports/run/')) return;
    let quiet = 0;
    const t = setInterval(() => {
      if (document.querySelector('.animate-spin')) quiet = 0;
      else if (++quiet >= 3) { clearInterval(t); window.print(); }
    }, 400);
    return () => clearInterval(t);
  }, [loc.pathname, loc.search]);
  const inHome = can('india_stock') || can('india_packing') || can('export_invoice') ? '/india/home' : can('india_accounts') ? '/gst' : '/india/home';
  const homeOf = (r: Region) => (r === 'IN' && !exporter ? inHome : '/');
  const switchTo = (r: Region) => { setRegion(r); nav(homeOf(r)); };
  // Only the companies whose Singapore warehouse this user may access
  const companies = allCompanies.filter((c) => compLocations.some((l) => l.company_id === c.id && (l.country ?? 'SG') === 'SG'));
  // India side only: never land on the Singapore dashboard
  useEffect(() => {
    if (regions.length && !regions.includes('SG') && loc.pathname === '/' && !exporter) nav(inHome, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regions.join(), loc.pathname]);
  // Working location no longer allowed for this user: move to an allowed one
  useEffect(() => {
    if (!compLocations.length || compLocations.some((l) => l.id === locationId)) return;
    const own = compLocations.find((l) => l.id === profile?.location_id);
    setLocationId((own ?? compLocations[0]).id as number);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compLocations, locationId]);
  // Singapore side with an India working location (e.g. admin whose own location is Madurai):
  // work in a Singapore warehouse instead, so Singapore lists, stock and the company tabs are right.
  useEffect(() => {
    if (region !== 'SG' || !compLocations.length) return;
    const cur = compLocations.find((l) => l.id === locationId);
    if (cur && (cur.country ?? 'SG') === 'SG') return;
    const sg = compLocations.filter((l) => (l.country ?? 'SG') === 'SG');
    const pick = sg.find((l) => l.id === profile?.location_id) ?? sg.find((l) => allCompanies.some((c) => c.is_default && c.default_location_id === l.id)) ?? sg[0];
    if (pick) setLocationId(pick.id as number);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, compLocations, allCompanies, locationId]);
  const switchCompany = (c: { id: number; default_location_id?: number | null }) => {
    if (c.default_location_id) setLocationId(c.default_location_id);
    setRegion('SG');
    nav('/');
  };
  const { data: locations } = useLookup('locations');
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebar = (
    <aside className="relative flex h-full w-64 flex-col overflow-hidden bg-gradient-to-b from-brand-500 via-brand-600 to-grape-500 text-white">
      <div className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-gold-400/10 blur-3xl" />
      <div className="relative flex flex-col items-center px-5 pb-4 pt-6">
        {region === 'IN' ? (
          <>
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-white shadow-lg ring-4 ring-white/20">
              <img src="/logos/star-lucents.png" alt="Star Lucents" className="h-14 w-auto object-contain" />
            </div>
            <div className="mt-2 text-center text-base font-extrabold tracking-wide text-white">STAR LUCENTS</div>
            <div className="text-[10px] font-medium uppercase tracking-[0.35em] text-gold-300/80">India · Export</div>
          </>
        ) : (
          <>
            <BrandLogo className="h-16" light />
            <div className="mt-2 text-[10px] font-medium uppercase tracking-[0.35em] text-gold-300/80">ERP · POS</div>
          </>
        )}
        <GoldRule className="mt-4 w-full" />
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {(regions.length > 1 || companies.length > 1) && (
          <div className="mb-2 flex items-center gap-2 px-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-300/90">
            {region === 'IN' ? '🇮🇳 Star Lucents · India' : `🇸🇬 ${sgCompany?.name ?? 'Singapore'}`}
          </div>
        )}
        <NavLink
          to={homeOf(region)}
          end
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
              isActive ? 'bg-white/10 text-white' : 'text-white/90 hover:bg-white/5 hover:text-white'
            }`
          }
        >
          <LayoutDashboard size={17} /> {exporter || region === 'IN' ? 'Home' : 'Dashboard'}
        </NavLink>
        {can('pos') && region === 'SG' && (
          <NavLink
            to="/pos"
            className="my-1 flex items-center gap-3 rounded-lg bg-gradient-to-r from-gold-400 to-gold-300 px-3 py-2 text-sm font-semibold text-ink-950 shadow"
          >
            <MonitorSmartphone size={17} /> Web POS
          </NavLink>
        )}
        {MENU.filter((g) => !g.need || can(g.need)).map((g) => (
          <NavGroup key={g.label} g={g} region={region} onNavigate={() => setMobileOpen(false)} />
        ))}
      </nav>
      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-sm font-semibold text-gold-200">
            {(profile?.full_name || '?').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{profile?.full_name}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/80">{profile?.role}</div>
          </div>
          <NavLink to="/account" className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white" title="My account">
            <Settings2 size={16} />
          </NavLink>
          <button onClick={signOut} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white" title="Sign out">
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="flex h-screen overflow-hidden">
      <div className="no-print hidden lg:block">{sidebar}</div>
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          {sidebar}
          <button className="flex-1 bg-ink-950/50" onClick={() => setMobileOpen(false)} aria-label="Close menu" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-3 border-b border-ink-100 bg-white/80 px-4 backdrop-blur lg:px-8">
          <button className="btn-ghost p-1.5 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Menu">
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="flex-1" />
          <SunToggle className="text-ink-700" />
          {(regions.length > 1 || companies.length > 1) && (
            <div className="inline-flex rounded-xl bg-ink-100 p-1 text-sm" role="tablist" aria-label="Company">
              {regions.includes('IN') && (
                <button role="tab" aria-selected={region === 'IN'} onClick={() => switchTo('IN')}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${region === 'IN' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}>
                  🇮🇳 Star Lucents
                </button>
              )}
              {regions.includes('SG') && companies.map((c) => {
                const on = region === 'SG' && sgCompany?.id === c.id;
                return (
                  <button key={c.id} role="tab" aria-selected={on} onClick={() => switchCompany(c as { id: number; default_location_id?: number | null })}
                    className={`rounded-lg px-3 py-1.5 font-medium transition ${on ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}>
                    🇸🇬 {String(c.name).replace(/\s*PTE\.?\s*LTD\.?$/i, '').replace(/\b(\w)(\w*)/g, (_m: string, a: string, b: string) => a + b.toLowerCase())}{c.is_default ? '' : ' Pte Ltd'}
                  </button>
                );
              })}
            </div>
          )}
          {region === 'SG' && <Receipt size={15} className="text-ink-300" />}
          {region === 'SG' && !exporter && <select
            className="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-sm"
            value={locationId ?? ''}
            onChange={(e) => setLocationId(Number(e.target.value))}
            title="Working location"
          >
            {!locationId && <option value="">Select location</option>}
            {(compLocations.length ? compLocations.filter((l) => !sgCompany || l.company_id === sgCompany.id) : locations ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>}
        </header>
        {IS_TEST_SITE && (
          <div className="bg-red-600 px-3 py-1 text-center text-xs font-bold text-white">
            TEST SITE: practice data only. The real system is admin.amoka.online
          </div>
        )}
        <main className="flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
