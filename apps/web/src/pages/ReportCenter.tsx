/**
 * Report Management — like the old system: choose a Report Module, choose a report, Run.
 * "New Window" opens the report in a new browser tab; "PDF" opens it ready to print / save as PDF.
 * Reports that already have their own page open that page; the rest run here through one small engine
 * (date / location / search filters, totals, Excel / PDF export).
 * Which reports a user group sees is set in Security → User Roles → Reports (role_menu_hidden path "report:<id>").
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronRight, FileBarChart } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useActiveCompany } from '../lib/company';
import { useLookup } from '../lib/data';
import { dateFmt, isoDate, money, qtyFmt } from '../lib/format';
import { Empty, ErrorBox, Field, Loading, PageHeader } from '../components/ui';
import { ExportButtons } from '../components/ExportButtons';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Fmt = 'text' | 'money' | 'qty' | 'date' | 'pct' | 'int';
interface Col { k: string; l: string; f?: Fmt; sum?: boolean; link?: (r: Row) => string | undefined }
interface Filters { from: string; to: string; location: string; companyId: number | null }
type Filter = 'date' | 'location';

export interface ReportDef {
  id: string;
  module: string;
  name: string;
  /** permission needed (default 'reports') */
  need?: string;
  region?: 'SG' | 'IN';
  /** report that already has its own page */
  to?: string;
  filters?: Filter[];
  /** group-by choices for line reports: [key, label] */
  groups?: [string, string][];
  load?: (f: Filters, group: string) => Promise<Row[]>;
  cols?: Col[] | ((group: string) => Col[]);
  note?: string;
}

export const REPORT_MODULES = ['Analysis', 'Customized Report', 'GST Report', 'Master', 'Pos Report', 'Products', 'Purchase', 'Sales', 'Stock Update', 'Transfers', 'Accounts'];

// ---------------------------------------------------------------- data helpers
/** PostgREST returns at most 1000 rows per call — page through. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function all(build: () => any, max = 50000): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
const day = (f: Filters) => [`${f.from}T00:00:00`, `${f.to}T23:59:59`] as const;
const month = (d: string) => (d ?? '').slice(0, 7);

/** One normalised line of a sales or purchase document (amount = after doc discount, before tax; negative for returns). */
interface Line { doc_id: number; doc_no: string; type: string; date: string; party: string; salesman: string; location: string; code: string; product: string; category: string; brand: string; qty: number; amount: number; cost: number; tax: number }

async function salesLines(f: Filters, types: string[], opt: { pos?: boolean } = {}): Promise<Line[]> {
  const [a, b] = day(f);
  const rows = await all(() => {
    let q = supabase.from('sales_lines')
      .select('doc_id, qty, line_total, cost, tax_rate, product:products(code, name, category:categories(name), brand:brands(name)), doc:sales_docs!inner(id, doc_no, type, doc_date, status, subtotal, discount, tax, total, is_pos, location_id, company_id, customer:customers(name), user:profiles(full_name), location:locations(name))')
      .in('doc.type', types).neq('doc.status', 'VOID').gte('doc.doc_date', a).lte('doc.doc_date', b).order('id');
    if (f.companyId) q = q.eq('doc.company_id', f.companyId);
    if (f.location) q = q.eq('doc.location_id', Number(f.location));
    if (opt.pos !== undefined) q = q.eq('doc.is_pos', opt.pos);
    return q;
  });
  return normalise(rows, (d) => d.customer?.name ?? 'Walk-in', (d) => d.user?.full_name ?? '');
}

async function purchaseLines(f: Filters, types: string[]): Promise<Line[]> {
  const [a, b] = day(f);
  const rows = await all(() => {
    let q = supabase.from('purchase_lines')
      .select('doc_id, qty, line_total, cost, tax_rate, product:products(code, name, category:categories(name), brand:brands(name)), doc:purchase_docs!inner(id, doc_no, type, doc_date, status, subtotal, discount, tax, total, location_id, company_id, supplier:suppliers(name), user:profiles(full_name), location:locations(name))')
      .in('doc.type', types).neq('doc.status', 'VOID').gte('doc.doc_date', a).lte('doc.doc_date', b).order('id');
    if (f.companyId) q = q.eq('doc.company_id', f.companyId);
    if (f.location) q = q.eq('doc.location_id', Number(f.location));
    return q;
  });
  return normalise(rows, (d) => d.supplier?.name ?? '', (d) => d.user?.full_name ?? '');
}

function normalise(rows: Row[], party: (d: Row) => string, salesman: (d: Row) => string): Line[] {
  const sumLines = new Map<number, number>();
  for (const r of rows) sumLines.set(r.doc_id, (sumLines.get(r.doc_id) ?? 0) + Number(r.line_total));
  return rows.map((r) => {
    const d = r.doc;
    const s = d.type === 'RETURN' ? -1 : 1;
    const base = sumLines.get(r.doc_id) || 0;
    const factor = base ? (Number(d.total) - Number(d.tax)) / base : 1;
    const amount = Number(r.line_total) * factor;
    return {
      doc_id: d.id, doc_no: d.doc_no, type: d.type, date: d.doc_date, party: party(d), salesman: salesman(d), location: d.location?.name ?? '',
      code: r.product?.code ?? '', product: r.product?.name ?? '', category: r.product?.category?.name ?? 'Uncategorised', brand: r.product?.brand?.name ?? '',
      qty: s * Number(r.qty), amount: s * amount, cost: s * Number(r.qty) * Number(r.cost ?? 0), tax: s * amount * Number(r.tax_rate ?? 0) / 100,
    };
  });
}

const GROUPS: Record<string, [string, (l: Line) => string]> = {
  doc: ['Invoice', (l) => `${l.doc_no}`],
  day: ['Date', (l) => l.date.slice(0, 10)],
  month: ['Month', (l) => month(l.date)],
  party: ['Customer', (l) => l.party],
  product: ['Product', (l) => `${l.code} - ${l.product}`],
  category: ['Category', (l) => l.category],
  brand: ['Brand', (l) => l.brand || '—'],
  salesman: ['Salesman', (l) => l.salesman],
  location: ['Location', (l) => l.location],
  partyProduct: ['Customer / Product', (l) => `${l.party} · ${l.code} - ${l.product}`],
};

/** Sum lines by a group key. */
function groupLines(lines: Line[], g: string, sortBy: 'amount' | 'key' = 'amount'): Row[] {
  const [, keyOf] = GROUPS[g] ?? GROUPS.day;
  const m = new Map<string, Row>();
  for (const l of lines) {
    const k = keyOf(l);
    const r = m.get(k) ?? { key: k, label: k, docs: new Set<number>(), qty: 0, amount: 0, cost: 0, tax: 0, doc_id: l.doc_id, date: l.date, party: l.party };
    r.docs.add(l.doc_id); r.qty += l.qty; r.amount += l.amount; r.cost += l.cost; r.tax += l.tax;
    m.set(k, r);
  }
  const out: Row[] = [...m.values()].map((r) => ({ ...r, docs: r.docs.size, profit: r.amount - r.cost, margin: r.amount ? ((r.amount - r.cost) / r.amount) * 100 : null }));
  const byKey = ['day', 'month', 'doc'].includes(g) || sortBy === 'key';
  return out.sort((a, b) => (byKey ? String(a.key).localeCompare(String(b.key)) : b.amount - a.amount));
}

const lineCols = (party: string, profit: boolean) => (g: string): Col[] => [
  { k: 'label', l: g === 'party' ? party : (GROUPS[g]?.[0] ?? 'Group'), f: g === 'day' ? 'date' : 'text', link: g === 'doc' ? (r) => (party === 'Supplier' ? `/purchase/doc/${r.doc_id}` : `/sales/doc/${r.doc_id}`) : undefined },
  ...(g === 'doc' ? [{ k: 'date', l: 'Date', f: 'date' as Fmt }, { k: 'party', l: party }] : [{ k: 'docs', l: 'Docs', f: 'int' as Fmt, sum: true }]),
  { k: 'qty', l: 'Qty', f: 'qty', sum: true },
  { k: 'amount', l: 'Amount (before tax)', f: 'money', sum: true },
  ...(profit ? [{ k: 'cost', l: 'Cost', f: 'money' as Fmt, sum: true }, { k: 'profit', l: 'Profit', f: 'money' as Fmt, sum: true }, { k: 'margin', l: 'Margin %', f: 'pct' as Fmt }] : [{ k: 'tax', l: 'Tax', f: 'money' as Fmt, sum: true }]),
];

const SALES_GROUPS: [string, string][] = [['doc', 'Invoice'], ['day', 'Day'], ['month', 'Month'], ['party', 'Customer'], ['product', 'Product'], ['category', 'Category'], ['brand', 'Brand'], ['salesman', 'Salesman'], ['location', 'Location'], ['partyProduct', 'Customer + Product']];
const PURCHASE_GROUPS: [string, string][] = [['doc', 'GRN'], ['day', 'Day'], ['month', 'Month'], ['party', 'Supplier'], ['product', 'Product'], ['category', 'Category'], ['brand', 'Brand'], ['location', 'Location']];

/** Document register (one row per document). */
function docRegister(table: 'sales_docs' | 'purchase_docs', types: string[], extra?: (q: any) => any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  return async (f: Filters): Promise<Row[]> => {
    const [a, b] = day(f);
    const party = table === 'sales_docs' ? 'party:customers(name)' : 'party:suppliers(name)';
    const rows = await all(() => {
      let q = supabase.from(table).select(`id, doc_no, type, status, doc_date, due_date, subtotal, discount, tax, total, paid, credited, ref_no, ${party}, user:profiles(full_name), location:locations(name)`)
        .in('type', types).gte('doc_date', a).lte('doc_date', b).order('doc_date');
      if (f.companyId) q = q.eq('company_id', f.companyId);
      if (f.location) q = q.eq('location_id', Number(f.location));
      return extra ? extra(q) : q.neq('status', 'VOID');
    });
    return rows.map((r) => {
      const s = r.type === 'RETURN' ? -1 : 1;
      return { ...r, party: r.party?.name ?? 'Walk-in', user: r.user?.full_name ?? '', location: r.location?.name ?? '', subtotal: s * r.subtotal, tax: s * r.tax, total: s * r.total, balance: ['INVOICE', 'GRN'].includes(r.type) ? r.total - r.paid - r.credited : null };
    });
  };
}
const docCols = (party: string, kind: 'sales' | 'purchase'): Col[] => [
  { k: 'doc_no', l: 'No.', link: (r) => `/${kind}/doc/${r.id}` }, { k: 'doc_date', l: 'Date', f: 'date' }, { k: 'party', l: party }, { k: 'user', l: 'User' },
  { k: 'location', l: 'Location' }, { k: 'status', l: 'Status' }, { k: 'subtotal', l: 'Before tax', f: 'money', sum: true }, { k: 'tax', l: 'Tax', f: 'money', sum: true },
  { k: 'total', l: 'Total', f: 'money', sum: true }, { k: 'balance', l: 'Balance', f: 'money', sum: true },
];

// ---------------------------------------------------------------- the reports
const adjCols: Col[] = [{ k: 'doc_no', l: 'No.' }, { k: 'doc_date', l: 'Date', f: 'date' }, { k: 'location', l: 'Location' }, { k: 'reason', l: 'Reason' }, { k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'system_qty', l: 'System qty', f: 'qty' }, { k: 'counted_qty', l: 'Counted', f: 'qty' }, { k: 'qty', l: 'Difference', f: 'qty', sum: true }, { k: 'value', l: 'Value (cost)', f: 'money', sum: true }];
export const REPORTS: ReportDef[] = [
  // Analysis
  { id: 'profit', module: 'Analysis', name: 'Profit Analysis', to: '/reports/profit' },
  { id: 'profit-lines', module: 'Analysis', name: 'Profit by Invoice / Customer / Product (detail)', filters: ['date', 'location'], groups: SALES_GROUPS, load: async (f, g) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), g), cols: lineCols('Customer', true) },
  { id: 'top-customers', module: 'Analysis', name: 'Top Customers', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'party'), cols: () => lineCols('Customer', true)('party') },
  { id: 'top-products', module: 'Analysis', name: 'Top Selling Products', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'product'), cols: () => lineCols('Customer', true)('product') },
  { id: 'monthly-sales', module: 'Analysis', name: 'Monthly Sales Trend', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'month'), cols: () => lineCols('Customer', true)('month') },
  { id: 'salesman-perf', module: 'Analysis', name: 'Salesman Performance (sales + collection)', filters: ['date', 'location'], load: salesmanPerformance, cols: [{ k: 'label', l: 'Salesman' }, { k: 'docs', l: 'Invoices', f: 'int', sum: true }, { k: 'amount', l: 'Sales (before tax)', f: 'money', sum: true }, { k: 'profit', l: 'Profit', f: 'money', sum: true }, { k: 'collected', l: 'Collected', f: 'money', sum: true }, { k: 'customers', l: 'Customers', f: 'int', sum: true }] },
  { id: 'slow-moving', module: 'Analysis', name: 'Slow Moving Products (stock, no sales in period)', filters: ['date', 'location'], load: slowMoving, cols: [{ k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'category', l: 'Category' }, { k: 'qty', l: 'Stock', f: 'qty', sum: true }, { k: 'value', l: 'Stock value (cost)', f: 'money', sum: true }, { k: 'last', l: 'Last sold', f: 'date' }] },
  { id: 'receivable', module: 'Analysis', name: 'Receivable Aging', to: '/reports/receivable' },
  { id: 'payable', module: 'Analysis', name: 'Payable Aging', to: '/reports/payable', need: 'purchase' },

  // Customized
  { id: 'custom-sales', module: 'Customized Report', name: 'Sales — choose your grouping', filters: ['date', 'location'], groups: SALES_GROUPS, load: async (f, g) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), g), cols: lineCols('Customer', true), note: 'Pick how to group: by invoice, day, month, customer, product, category, brand, salesman, location or customer + product.' },
  { id: 'custom-purchase', module: 'Customized Report', name: 'Purchase — choose your grouping', need: 'purchase', filters: ['date', 'location'], groups: PURCHASE_GROUPS, load: async (f, g) => groupLines(await purchaseLines(f, ['GRN', 'RETURN']), g), cols: lineCols('Supplier', false) },
  { id: 'custom-orders', module: 'Customized Report', name: 'Sales Orders — choose your grouping', filters: ['date', 'location'], groups: SALES_GROUPS, load: async (f, g) => groupLines(await salesLines(f, ['ORDER']), g), cols: lineCols('Customer', false) },

  // GST
  { id: 'gst-sales', module: 'GST Report', name: 'Output Tax (Sales GST) by Invoice', region: 'SG', filters: ['date', 'location'], load: docRegister('sales_docs', ['INVOICE', 'RETURN']), cols: docCols('Customer', 'sales') },
  { id: 'gst-purchase', module: 'GST Report', name: 'Input Tax (Purchase GST) by GRN', region: 'SG', need: 'purchase', filters: ['date', 'location'], load: docRegister('purchase_docs', ['GRN', 'RETURN']), cols: docCols('Supplier', 'purchase') },
  { id: 'gst-month', module: 'GST Report', name: 'GST Summary by Month', region: 'SG', filters: ['date', 'location'], load: gstByMonth, cols: [{ k: 'label', l: 'Month' }, { k: 'sales', l: 'Sales (before tax)', f: 'money', sum: true }, { k: 'out', l: 'Output tax', f: 'money', sum: true }, { k: 'purchase', l: 'Purchase (before tax)', f: 'money', sum: true }, { k: 'in', l: 'Input tax', f: 'money', sum: true }, { k: 'net', l: 'Net GST payable', f: 'money', sum: true }] },
  { id: 'gst-f5', module: 'GST Report', name: 'GST F5 (Quarterly return)', region: 'SG', need: 'sg_accounts', to: '/sg/gst-f5' },
  { id: 'gstr1', module: 'GST Report', name: 'GSTR-1 (India)', region: 'IN', need: 'india_accounts', to: '/gst/gstr1' },
  { id: 'gstr3b', module: 'GST Report', name: 'GSTR-3B (India)', region: 'IN', need: 'india_accounts', to: '/gst/gstr3b' },
  { id: 'gstr2b', module: 'GST Report', name: 'GSTR-2B Reconciliation (India)', region: 'IN', need: 'india_accounts', to: '/gst/gstr2b' },
  { id: 'gst-sales-reg', module: 'GST Report', name: 'Sales Register (India)', region: 'IN', need: 'india_accounts', to: '/gst/sales-register' },
  { id: 'gst-purch-reg', module: 'GST Report', name: 'Purchase Register (India)', region: 'IN', need: 'india_accounts', to: '/gst/purchase-register' },

  // Master
  { id: 'customers', module: 'Master', name: 'Customer List', load: customerList, cols: [{ k: 'code', l: 'Code' }, { k: 'name', l: 'Customer' }, { k: 'contact_person', l: 'Contact' }, { k: 'phone', l: 'Phone' }, { k: 'address', l: 'Address' }, { k: 'postal_code', l: 'Postal' }, { k: 'group', l: 'Group' }, { k: 'area', l: 'Area' }, { k: 'salesman', l: 'Salesman' }, { k: 'terms_days', l: 'Terms (days)', f: 'int' }, { k: 'credit_limit', l: 'Credit limit', f: 'money' }] },
  { id: 'suppliers', module: 'Master', name: 'Supplier List', need: 'suppliers', load: async () => (await all(() => supabase.from('suppliers').select('code, name, contact_person, phone, email, address, tax_reg_no, currency_code, terms_days').eq('is_active', true).order('name'))), cols: [{ k: 'code', l: 'Code' }, { k: 'name', l: 'Supplier' }, { k: 'contact_person', l: 'Contact' }, { k: 'phone', l: 'Phone' }, { k: 'email', l: 'Email' }, { k: 'address', l: 'Address' }, { k: 'tax_reg_no', l: 'Tax reg.' }, { k: 'currency_code', l: 'Currency' }, { k: 'terms_days', l: 'Terms', f: 'int' }] },
  { id: 'customer-prices', module: 'Master', name: 'Customer Price List', need: 'prices', to: '/prices/customer' },
  { id: 'supplier-prices', module: 'Master', name: 'Supplier Price List', need: 'prices', to: '/prices/supplier' },
  { id: 'users', module: 'Master', name: 'User List', need: 'users', load: async () => (await all(() => supabase.from('profiles').select('full_name, username, phone, role, is_active, location:locations(name)').order('full_name'))).map((r) => ({ ...r, location: r.location?.name ?? '', active: r.is_active ? 'Yes' : 'No' })), cols: [{ k: 'full_name', l: 'Name' }, { k: 'username', l: 'Username' }, { k: 'phone', l: 'Phone' }, { k: 'role', l: 'User group' }, { k: 'location', l: 'Location' }, { k: 'active', l: 'Active' }] },

  // POS
  { id: 'pos-sales', module: 'Pos Report', name: 'POS Sales (by bill)', filters: ['date', 'location'], groups: SALES_GROUPS, load: async (f, g) => groupLines(await salesLines(f, ['INVOICE', 'RETURN'], { pos: true }), g), cols: lineCols('Customer', true) },
  { id: 'pos-daily', module: 'Pos Report', name: 'POS Daily Sales', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN'], { pos: true }), 'day'), cols: () => lineCols('Customer', true)('day') },
  { id: 'pos-sessions', module: 'Pos Report', name: 'POS Settlements (cash sessions)', need: 'pos', to: '/pos/sessions' },

  // Products
  { id: 'product-list', module: 'Products', name: 'Product List (prices & margin)', load: productList, cols: [{ k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'category', l: 'Category' }, { k: 'brand', l: 'Brand' }, { k: 'uom', l: 'UOM' }, { k: 'pcs_per_carton', l: 'Pcs/CTN', f: 'int' }, { k: 'cost_price', l: 'Cost', f: 'money' }, { k: 'sell_price', l: 'Selling', f: 'money' }, { k: 'min_price', l: 'Min price', f: 'money' }, { k: 'sell_price_carton', l: 'CTN price', f: 'money' }, { k: 'margin', l: 'Margin % (ex GST)', f: 'pct' }] },
  { id: 'stock', module: 'Products', name: 'Product Stock', to: '/products/stock' },
  { id: 'stock-location', module: 'Products', name: 'Stock by Location (with value)', filters: ['location'], load: stockByLocation, cols: [{ k: 'location', l: 'Location' }, { k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'category', l: 'Category' }, { k: 'qty', l: 'Qty', f: 'qty', sum: true }, { k: 'cost', l: 'Cost', f: 'money' }, { k: 'value', l: 'Value (cost)', f: 'money', sum: true }, { k: 'sell_value', l: 'Value (selling)', f: 'money', sum: true }] },
  { id: 'stock-value', module: 'Products', name: 'Stock Valuation by Category', filters: ['location'], load: async (f) => sumBy(await stockByLocation(f), 'category', ['qty', 'value', 'sell_value']), cols: [{ k: 'label', l: 'Category' }, { k: 'count', l: 'Products', f: 'int', sum: true }, { k: 'qty', l: 'Qty', f: 'qty', sum: true }, { k: 'value', l: 'Value (cost)', f: 'money', sum: true }, { k: 'sell_value', l: 'Value (selling)', f: 'money', sum: true }] },
  { id: 'low-stock', module: 'Products', name: 'Low Stock / Re-order', filters: ['location'], load: lowStock, cols: [{ k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'category', l: 'Category' }, { k: 'qty', l: 'Stock', f: 'qty' }, { k: 'min_stock', l: 'Min stock', f: 'qty' }, { k: 'short', l: 'Short by', f: 'qty', sum: true }] },
  { id: 'negative-stock', module: 'Products', name: 'Negative Stock', filters: ['location'], load: async (f) => (await stockByLocation(f)).filter((r) => r.qty < 0), cols: [{ k: 'location', l: 'Location' }, { k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'qty', l: 'Qty', f: 'qty', sum: true }] },
  { id: 'no-carton', module: 'Products', name: 'Products without Carton Size', to: '/products/cartons' },
  { id: 'price-changes', module: 'Products', name: 'Price Change Log', to: '/products/price-changes' },

  // Purchase
  { id: 'grn-register', module: 'Purchase', name: 'Goods Receive Register', need: 'purchase', filters: ['date', 'location'], load: docRegister('purchase_docs', ['GRN', 'RETURN']), cols: docCols('Supplier', 'purchase') },
  { id: 'purchase-supplier', module: 'Purchase', name: 'Purchase by Supplier', need: 'purchase', filters: ['date', 'location'], load: async (f) => groupLines(await purchaseLines(f, ['GRN', 'RETURN']), 'party'), cols: () => lineCols('Supplier', false)('party') },
  { id: 'purchase-product', module: 'Purchase', name: 'Purchase by Product', need: 'purchase', filters: ['date', 'location'], load: async (f) => groupLines(await purchaseLines(f, ['GRN', 'RETURN']), 'product'), cols: () => lineCols('Supplier', false)('product') },
  { id: 'po-register', module: 'Purchase', name: 'Purchase Order Register', need: 'purchase', filters: ['date', 'location'], load: docRegister('purchase_docs', ['ORDER']), cols: docCols('Supplier', 'purchase') },
  { id: 'po-pending', module: 'Purchase', name: 'Pending Purchase Orders', need: 'purchase', filters: ['date', 'location'], load: docRegister('purchase_docs', ['ORDER'], (q) => q.eq('status', 'OPEN')), cols: docCols('Supplier', 'purchase') },
  { id: 'purchase-returns', module: 'Purchase', name: 'Purchase Return Register', need: 'purchase', filters: ['date', 'location'], load: docRegister('purchase_docs', ['RETURN']), cols: docCols('Supplier', 'purchase') },
  { id: 'supplier-payments', module: 'Purchase', name: 'Supplier Payment Report', need: 'payments', filters: ['date'], load: supplierPayments, cols: [{ k: 'payment_no', l: 'No.', link: (r) => `/payments/${r.id}` }, { k: 'payment_date', l: 'Date', f: 'date' }, { k: 'supplier', l: 'Supplier' }, { k: 'paymode', l: 'Paymode' }, { k: 'reference', l: 'Reference' }, { k: 'amount', l: 'Amount', f: 'money', sum: true }] },
  { id: 'payable2', module: 'Purchase', name: 'Account Payable (aging)', need: 'purchase', to: '/reports/payable' },

  // Sales
  { id: 'sales', module: 'Sales', name: 'Sales Report (summary)', to: '/reports/sales' },
  { id: 'invoice-register', module: 'Sales', name: 'Sales Invoice Register', filters: ['date', 'location'], load: docRegister('sales_docs', ['INVOICE', 'RETURN']), cols: docCols('Customer', 'sales') },
  { id: 'sales-customer', module: 'Sales', name: 'Sales by Customer', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'party'), cols: () => lineCols('Customer', false)('party') },
  { id: 'sales-product', module: 'Sales', name: 'Sales by Product', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'product'), cols: () => lineCols('Customer', false)('product') },
  { id: 'sales-category', module: 'Sales', name: 'Sales by Category', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'category'), cols: () => lineCols('Customer', false)('category') },
  { id: 'sales-salesman', module: 'Sales', name: 'Sales by Salesman', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'salesman'), cols: () => lineCols('Customer', false)('salesman') },
  { id: 'sales-cust-product', module: 'Sales', name: 'Customer-wise Product Sales', filters: ['date', 'location'], load: async (f) => groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'partyProduct', 'key'), cols: () => lineCols('Customer', false)('partyProduct') },
  { id: 'sales-returns', module: 'Sales', name: 'Sales Return Register', filters: ['date', 'location'], load: docRegister('sales_docs', ['RETURN']), cols: docCols('Customer', 'sales') },
  { id: 'sales-orders', module: 'Sales', name: 'Sales Order Register', filters: ['date', 'location'], load: docRegister('sales_docs', ['ORDER']), cols: docCols('Customer', 'sales') },
  { id: 'orders-pending', module: 'Sales', name: 'Pending Sales Orders', filters: ['date', 'location'], load: docRegister('sales_docs', ['ORDER'], (q) => q.eq('status', 'OPEN')), cols: docCols('Customer', 'sales') },
  { id: 'quotes', module: 'Sales', name: 'Sales Quote Register', filters: ['date', 'location'], load: docRegister('sales_docs', ['QUOTE']), cols: docCols('Customer', 'sales') },
  { id: 'deliveries', module: 'Sales', name: 'Delivery Order Register', filters: ['date', 'location'], load: docRegister('sales_docs', ['DELIVERY']), cols: docCols('Customer', 'sales') },
  { id: 'void-invoices', module: 'Sales', name: 'Deleted / Void Invoices', need: 'void_docs', filters: ['date', 'location'], load: docRegister('sales_docs', ['INVOICE', 'RETURN', 'ORDER'], (q) => q.eq('status', 'VOID')), cols: docCols('Customer', 'sales') },
  { id: 'receipts', module: 'Sales', name: 'Receipt Report', to: '/reports/receipts' },
  { id: 'outstanding', module: 'Sales', name: 'Customer Outstanding', to: '/reports/customer-outstanding' },
  { id: 'statement', module: 'Sales', name: 'Customer Statement', to: '/statement' },
  { id: 'receivable2', module: 'Sales', name: 'Account Receivable (aging)', to: '/reports/receivable' },

  // Stock update
  { id: 'adjustments', module: 'Stock Update', name: 'Stock Adjustment Report', need: 'stock', filters: ['date', 'location'], load: (f) => adjustLines(f, 'ADJUST'), cols: adjCols },
  { id: 'stocktake', module: 'Stock Update', name: 'Stock Take Report (differences)', need: 'stock', filters: ['date', 'location'], load: (f) => adjustLines(f, 'STOCKTAKE'), cols: adjCols },
  { id: 'movements', module: 'Stock Update', name: 'Stock Movements', need: 'stock', to: '/stock/movements' },
  { id: 'movement-summary', module: 'Stock Update', name: 'Stock Movement Summary (in / out by product)', need: 'stock', filters: ['date', 'location'], load: movementSummary, cols: [{ k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'inq', l: 'In', f: 'qty', sum: true }, { k: 'outq', l: 'Out', f: 'qty', sum: true }, { k: 'net', l: 'Net', f: 'qty', sum: true }, { k: 'moves', l: 'Moves', f: 'int', sum: true }] },
  { id: 'intake', module: 'Stock Update', name: 'Stock Intake (Export) Report', need: 'stock_intake', filters: ['date'], load: intakeReport, cols: [{ k: 'intake_no', l: 'Intake', link: (r) => `/intake/${r.id}` }, { k: 'ready_date', l: 'Ready', f: 'date' }, { k: 'arrival_date', l: 'Arrival', f: 'date' }, { k: 'container_no', l: 'Container' }, { k: 'status', l: 'Status' }, { k: 'lines', l: 'Lines', f: 'int', sum: true }, { k: 'qty', l: 'Qty sent', f: 'qty', sum: true }, { k: 'received', l: 'Qty received', f: 'qty', sum: true }] },

  // Transfers
  { id: 'transfers', module: 'Transfers', name: 'Product Transfer Report', need: 'stock', filters: ['date'], load: transferLines, cols: [{ k: 'doc_no', l: 'Transfer', link: (r) => `/stock/transfers/${r.id}` }, { k: 'doc_date', l: 'Date', f: 'date' }, { k: 'from', l: 'From' }, { k: 'to', l: 'To' }, { k: 'code', l: 'Code' }, { k: 'name', l: 'Product' }, { k: 'qty', l: 'Qty', f: 'qty', sum: true }] },
  { id: 'transfer-summary', module: 'Transfers', name: 'Transfer Summary (from → to)', need: 'stock', filters: ['date'], load: async (f) => sumBy((await transferLines(f)).map((r) => ({ ...r, route: `${r.from} → ${r.to}` })), 'route', ['qty']), cols: [{ k: 'label', l: 'From → To' }, { k: 'count', l: 'Lines', f: 'int', sum: true }, { k: 'qty', l: 'Qty', f: 'qty', sum: true }] },
  { id: 'requests', module: 'Transfers', name: 'Stock Request Report', filters: ['date'], load: requestReport, cols: [{ k: 'doc_no', l: 'Request', link: (r) => `/stock/requests/${r.id}` }, { k: 'doc_date', l: 'Date', f: 'date' }, { k: 'from', l: 'Send from' }, { k: 'to', l: 'Needed at' }, { k: 'status', l: 'Status' }, { k: 'lines', l: 'Lines', f: 'int', sum: true }, { k: 'qty', l: 'Qty', f: 'qty', sum: true }] },

  // Accounts
  { id: 'vouchers', module: 'Accounts', name: 'Voucher Report', need: 'vouchers', filters: ['date'], load: voucherReport, cols: [{ k: 'voucher_no', l: 'No.', link: (r) => `/vouchers/view/${r.id}` }, { k: 'voucher_date', l: 'Date', f: 'date' }, { k: 'type', l: 'Type' }, { k: 'party_name', l: 'Party' }, { k: 'paymode', l: 'Paymode' }, { k: 'reference', l: 'Reference' }, { k: 'amount', l: 'Amount', f: 'money', sum: true }] },
  { id: 'claims', module: 'Accounts', name: 'Salesman Expense Claims', need: 'vouchers', filters: ['date'], load: claimReport, cols: [{ k: 'claim_no', l: 'Claim' }, { k: 'claim_date', l: 'Date', f: 'date' }, { k: 'user', l: 'Salesman' }, { k: 'category', l: 'Category' }, { k: 'description', l: 'Description' }, { k: 'status', l: 'Status' }, { k: 'amount', l: 'Amount', f: 'money', sum: true }] },
  { id: 'fuel', module: 'Accounts', name: 'Diesel / Fuel Report', to: '/reports/fuel' },
  { id: 'trial-balance', module: 'Accounts', name: 'Trial Balance', need: 'sg_accounts', region: 'SG', to: '/sg/trial-balance' },
  { id: 'pl', module: 'Accounts', name: 'Profit & Loss', need: 'sg_accounts', region: 'SG', to: '/sg/pl' },
  { id: 'balance-sheet', module: 'Accounts', name: 'Balance Sheet', need: 'sg_accounts', region: 'SG', to: '/sg/balance-sheet' },
  { id: 'ledger', module: 'Accounts', name: 'General Ledger', need: 'sg_accounts', region: 'SG', to: '/sg/ledger' },
  { id: 'aging-sg', module: 'Accounts', name: 'Debtors & Creditors Ageing', need: 'sg_accounts', region: 'SG', to: '/sg/aging' },
  { id: 'india-pl', module: 'Accounts', name: 'Profit & Loss (India)', need: 'india_accounts', region: 'IN', to: '/gst/pl' },
  { id: 'india-bank', module: 'Accounts', name: 'Bank / Cash Book (India)', need: 'india_accounts', region: 'IN', to: '/gst/bank-book' },

  // ---- India stock & export (Star Lucents India)
  { id: 'in-stock', module: 'India Stock', name: 'Product Stock Balance (India)', need: 'india_stock', region: 'IN', to: '/india/stock' },
  { id: 'in-inward', module: 'India Stock', name: 'Product Inward (Purchase) Register', need: 'india_stock', region: 'IN', to: '/india/purchases' },
  { id: 'in-outward', module: 'India Stock', name: 'Product Outward (Release) Register', need: 'india_stock', region: 'IN', to: '/india/releases' },
  { id: 'in-ledger', module: 'India Stock', name: 'Product Stock Ledger', need: 'india_stock', region: 'IN', to: '/india/ledger' },
  { id: 'in-stickers', module: 'India Stock', name: 'Sticker Stock', need: 'india_packing', region: 'IN', to: '/india/items/stickers' },
  { id: 'in-covers', module: 'India Stock', name: 'Packing Cover Stock', need: 'india_packing', region: 'IN', to: '/india/items/covers' },
  { id: 'in-export-inv', module: 'Export', name: 'Commercial Invoice & Packing List Register', need: 'export_invoice', region: 'IN', to: '/export-invoices' },
  { id: 'in-eway-inv', module: 'Export', name: 'E-way Bill Invoices', need: 'export_invoice', region: 'IN', to: '/eway-invoices' },
];
export const reportKey = (id: string) => `report:${id}`;

// ---------------------------------------------------------------- report loaders
function sumBy(rows: Row[], key: string, fields: string[]): Row[] {
  const m = new Map<string, Row>();
  for (const r of rows) {
    const k = String(r[key] ?? '—');
    const o = m.get(k) ?? { label: k, count: 0, ...Object.fromEntries(fields.map((x) => [x, 0])) };
    o.count += 1;
    for (const x of fields) o[x] += Number(r[x] ?? 0);
    m.set(k, o);
  }
  return [...m.values()].sort((a, b) => String(a.label).localeCompare(String(b.label)));
}

async function customerList() {
  const rows = await all(() => supabase.from('customers').select('code, name, contact_person, phone, address, postal_code, terms_days, credit_limit, group:customer_groups(name), area:areas(name), salesman:profiles!salesman_id(full_name)').eq('is_active', true).order('name'));
  return rows.map((r) => ({ ...r, group: r.group?.name ?? '', area: r.area?.name ?? '', salesman: r.salesman?.full_name ?? '' }));
}

async function productList() {
  const rows = await all(() => supabase.from('products').select('code, name, pcs_per_carton, cost_price, sell_price, min_price, sell_price_carton, taxable, category:categories(name), brand:brands(name), uom:uoms!uom_id(name)').eq('is_active', true).order('name'));
  return rows.map((r) => ({ ...r, category: r.category?.name ?? '', brand: r.brand?.name ?? '', uom: r.uom?.name ?? '', margin: Number(r.sell_price) ? ((Number(r.sell_price) - Number(r.cost_price)) / Number(r.sell_price)) * 100 : null }));
}

async function stockByLocation(f: Filters) {
  const rows = await all(() => {
    let q = supabase.from('stocks').select('qty, location_id, location:locations(name), product:products!inner(code, name, cost_price, sell_price, min_stock, is_active, category:categories(name))').eq('product.is_active', true).neq('qty', 0);
    if (f.location) q = q.eq('location_id', Number(f.location));
    return q;
  });
  return rows.map((r) => ({
    location: r.location?.name ?? '', code: r.product?.code, name: r.product?.name, category: r.product?.category?.name ?? 'Uncategorised', min_stock: Number(r.product?.min_stock ?? 0),
    qty: Number(r.qty), cost: Number(r.product?.cost_price ?? 0), value: Number(r.qty) * Number(r.product?.cost_price ?? 0), sell_value: Number(r.qty) * Number(r.product?.sell_price ?? 0),
  })).sort((a, b) => a.location.localeCompare(b.location) || String(a.name).localeCompare(String(b.name)));
}

async function lowStock(f: Filters) {
  const products = await all(() => supabase.from('products').select('id, code, name, min_stock, category:categories(name)').eq('is_active', true).eq('track_stock', true).gt('min_stock', 0));
  const stock = await all(() => { let q = supabase.from('stocks').select('product_id, qty'); if (f.location) q = q.eq('location_id', Number(f.location)); return q; });
  const have = new Map<number, number>();
  for (const s of stock) have.set(s.product_id, (have.get(s.product_id) ?? 0) + Number(s.qty));
  return products.map((p) => ({ code: p.code, name: p.name, category: p.category?.name ?? '', qty: have.get(p.id) ?? 0, min_stock: Number(p.min_stock) }))
    .filter((p) => p.qty <= p.min_stock).map((p) => ({ ...p, short: p.min_stock - p.qty })).sort((a, b) => b.short - a.short);
}

async function slowMoving(f: Filters) {
  const stock = await stockByLocation(f);
  const sold = await salesLines(f, ['INVOICE']);
  const last = new Map<string, string>();
  for (const l of sold) if (!last.has(l.code) || last.get(l.code)! < l.date) last.set(l.code, l.date);
  const agg = sumBy(stock.filter((s) => s.qty > 0).map((s) => ({ ...s, k: `${s.code}|${s.name}|${s.category}` })), 'k', ['qty', 'value']);
  return agg.map((r) => { const [code, name, category] = String(r.label).split('|'); return { code, name, category, qty: r.qty, value: r.value, last: last.get(code) ?? null }; })
    .filter((r) => !r.last).sort((a, b) => b.value - a.value);
}

async function salesmanPerformance(f: Filters) {
  const g = groupLines(await salesLines(f, ['INVOICE', 'RETURN']), 'salesman');
  const lines = await salesLines(f, ['INVOICE']);
  const custs = new Map<string, Set<string>>();
  for (const l of lines) { const s = custs.get(l.salesman) ?? new Set(); s.add(l.party); custs.set(l.salesman, s); }
  const [a, b] = day(f);
  const rec = await all(() => { let q = supabase.from('receipts').select('amount, user:profiles(full_name)').eq('status', 'ACTIVE').gte('receipt_date', a).lte('receipt_date', b); if (f.companyId) q = q.eq('company_id', f.companyId); if (f.location) q = q.eq('location_id', Number(f.location)); return q; });
  const col = new Map<string, number>();
  for (const r of rec) col.set(r.user?.full_name ?? '', (col.get(r.user?.full_name ?? '') ?? 0) + Number(r.amount));
  const names = new Set([...g.map((r) => r.label), ...col.keys()]);
  return [...names].map((n) => { const r = g.find((x) => x.label === n); return { label: n || '—', docs: r?.docs ?? 0, amount: r?.amount ?? 0, profit: r?.profit ?? 0, collected: col.get(n) ?? 0, customers: custs.get(n)?.size ?? 0 }; })
    .sort((x, y) => y.amount - x.amount);
}

async function gstByMonth(f: Filters) {
  const s = await docRegister('sales_docs', ['INVOICE', 'RETURN'])(f);
  const p = await docRegister('purchase_docs', ['GRN', 'RETURN'])(f).catch(() => [] as Row[]);
  const m = new Map<string, Row>();
  const get = (k: string) => m.get(k) ?? m.set(k, { label: k, sales: 0, out: 0, purchase: 0, in: 0 }).get(k)!;
  for (const r of s) { const o = get(month(r.doc_date)); o.sales += r.subtotal; o.out += r.tax; }
  for (const r of p) { const o = get(month(r.doc_date)); o.purchase += r.subtotal; o.in += r.tax; }
  return [...m.values()].map((o): Row => ({ ...o, net: o.out - o.in })).sort((a, b) => String(a.label).localeCompare(String(b.label)));
}

async function supplierPayments(f: Filters) {
  const [a, b] = day(f);
  const rows = await all(() => { let q = supabase.from('supplier_payments').select('id, payment_no, payment_date, amount, reference, status, supplier:suppliers(name), paymode:paymodes(name)').neq('status', 'VOID').gte('payment_date', a).lte('payment_date', b).order('payment_date'); if (f.companyId) q = q.eq('company_id', f.companyId); return q; });
  return rows.map((r) => ({ ...r, supplier: r.supplier?.name ?? '', paymode: r.paymode?.name ?? '' }));
}

async function adjustLines(f: Filters, type: string) {
  const [a, b] = day(f);
  const rows = await all(() => {
    let q = supabase.from('stock_adjustment_lines').select('system_qty, counted_qty, qty, product:products(code, name, cost_price), adj:stock_adjustments!inner(id, doc_no, type, doc_date, reason, status, location_id, location:locations(name))')
      .eq('adj.type', type).gte('adj.doc_date', a).lte('adj.doc_date', b).order('id');
    if (f.location) q = q.eq('adj.location_id', Number(f.location));
    return q;
  });
  return rows.map((r) => ({ doc_no: r.adj.doc_no, doc_date: r.adj.doc_date, location: r.adj.location?.name ?? '', reason: r.adj.reason ?? '', code: r.product?.code, name: r.product?.name, system_qty: r.system_qty, counted_qty: r.counted_qty, qty: Number(r.qty), value: Number(r.qty) * Number(r.product?.cost_price ?? 0) }));
}

async function movementSummary(f: Filters) {
  const [a, b] = day(f);
  const rows = await all(() => { let q = supabase.from('stock_movements').select('qty, product:products(code, name)').gte('created_at', a).lte('created_at', b); if (f.location) q = q.eq('location_id', Number(f.location)); return q; });
  const m = new Map<string, Row>();
  for (const r of rows) {
    const k = r.product?.code ?? '?';
    const o = m.get(k) ?? { code: k, name: r.product?.name, inq: 0, outq: 0, net: 0, moves: 0 };
    const q = Number(r.qty);
    if (q > 0) o.inq += q; else o.outq += -q;
    o.net += q; o.moves += 1;
    m.set(k, o);
  }
  return [...m.values()].sort((x, y) => String(x.name).localeCompare(String(y.name)));
}

async function intakeReport(f: Filters) {
  const rows = await all(() => supabase.from('stock_intakes').select('id, intake_no, status, ready_date, arrival_date, container_no, lines:stock_intake_lines(qty, received_qty)').gte('ready_date', f.from).lte('ready_date', f.to).order('ready_date'));
  return rows.map((r) => ({ ...r, lines: r.lines?.length ?? 0, qty: (r.lines ?? []).reduce((s: number, l: Row) => s + Number(l.qty ?? 0), 0), received: (r.lines ?? []).reduce((s: number, l: Row) => s + Number(l.received_qty ?? 0), 0) }));
}

async function transferLines(f: Filters) {
  const [a, b] = day(f);
  const rows = await all(() => supabase.from('stock_transfer_lines').select('qty, product:products(code, name), t:stock_transfers!inner(id, doc_no, doc_date, status, from:locations!from_location_id(name), to:locations!to_location_id(name))').gte('t.doc_date', a).lte('t.doc_date', b).order('id'));
  return rows.map((r) => ({ id: r.t.id, doc_no: r.t.doc_no, doc_date: r.t.doc_date, from: r.t.from?.name ?? '', to: r.t.to?.name ?? '', code: r.product?.code, name: r.product?.name, qty: Number(r.qty) }));
}

async function requestReport(f: Filters) {
  const [a, b] = day(f);
  const rows = await all(() => supabase.from('stock_requests').select('id, doc_no, doc_date, status, from:locations!from_location_id(name), to:locations!to_location_id(name), lines:stock_request_lines(qty)').gte('doc_date', a).lte('doc_date', b).order('doc_date'));
  return rows.map((r) => ({ ...r, from: r.from?.name ?? '', to: r.to?.name ?? '', lines: r.lines?.length ?? 0, qty: (r.lines ?? []).reduce((s: number, l: Row) => s + Number(l.qty), 0) }));
}

async function voucherReport(f: Filters) {
  const rows = await all(() => supabase.from('vouchers').select('id, voucher_no, type, voucher_date, party_name, reference, amount, status, paymode:paymodes(name)').neq('status', 'VOID').gte('voucher_date', f.from).lte('voucher_date', `${f.to}T23:59:59`).order('voucher_date'));
  return rows.map((r) => ({ ...r, paymode: r.paymode?.name ?? '' }));
}

async function claimReport(f: Filters) {
  const rows = await all(() => supabase.from('expense_claims').select('claim_no, claim_date, category, description, amount, status, user:profiles!expense_claims_user_id_fkey(full_name)').gte('claim_date', f.from).lte('claim_date', `${f.to}T23:59:59`).order('claim_date'));
  return rows.map((r) => ({ ...r, user: r.user?.full_name ?? '' }));
}

// ---------------------------------------------------------------- pages
/** Reports this user may open (permission + region + not switched off for the group). */
export function useMyReports() {
  const { can, menuHidden } = useAuth();
  const region = (() => { try { return localStorage.getItem('amoka.region') === 'IN' ? 'IN' : 'SG'; } catch { return 'SG'; } })();
  return REPORTS.filter((r) => can(r.need ?? 'reports') && (r.region ?? 'SG') === region && !menuHidden.has(reportKey(r.id)));
}

export function ReportManagement() {
  const nav = useNavigate();
  const mine = useMyReports();
  const [module, setModule] = useState(() => sessionStorage.getItem('amoka.reportModule') ?? '');
  const [rep, setRep] = useState('');
  const [pdf, setPdf] = useState(false);
  const [newWin, setNewWin] = useState(true);
  const list = mine.filter((r) => r.module === module);
  useEffect(() => { sessionStorage.setItem('amoka.reportModule', module); setRep(''); }, [module]);

  function run(id = rep) {
    const r = REPORTS.find((x) => x.id === id);
    if (!r) return;
    const url = `${r.to ?? `/reports/run/${r.id}`}${pdf ? `${(r.to ?? '').includes('?') ? '&' : '?'}pdf=1` : ''}`;
    if (newWin) window.open(url, '_blank'); else nav(url);
  }

  return (
    <div className="max-w-5xl">
      <PageHeader title="Report Management" subtitle="Choose a report module, then a report, then Run" />
      <div className="card mb-4 flex flex-wrap items-end gap-4 p-4">
        <label className="block w-60"><span className="label">Report Modules</span>
          <select className="input" value={module} onChange={(e) => setModule(e.target.value)}>
            <option value="">Select Menu</option>
            {REPORT_MODULES.filter((m) => mine.some((r) => r.module === m)).map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label className="block min-w-72 flex-1"><span className="label">Report</span>
          <select className="input" value={rep} onChange={(e) => setRep(e.target.value)} disabled={!module}>
            <option value="">{module ? 'Select report' : '— choose a module first —'}</option>
            {list.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={pdf} onChange={(e) => setPdf(e.target.checked)} /> IsPdf</label>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={newWin} onChange={(e) => setNewWin(e.target.checked)} /> New Window</label>
        <button className="btn-primary bg-emerald-600 hover:bg-emerald-700" disabled={!rep} onClick={() => run()}><Check size={16} /> Run</button>
      </div>

      {module ? (
        <div className="card divide-y divide-ink-100">
          {list.map((r) => (
            <button key={r.id} onClick={() => run(r.id)} className={`flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-gold-50/40 ${rep === r.id ? 'bg-gold-50/60' : ''}`}>
              <FileBarChart size={16} className="text-brand-600" />
              <span className="flex-1 font-medium text-ink-800">{r.name}</span>
              <ChevronRight size={16} className="text-ink-300" />
            </button>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {REPORT_MODULES.filter((m) => mine.some((r) => r.module === m)).map((m) => (
            <button key={m} onClick={() => setModule(m)} className="card flex items-center justify-between p-4 text-left hover:ring-2 hover:ring-gold-300">
              <span><span className="block font-semibold text-ink-900">{m}</span><span className="text-xs text-ink-500">{mine.filter((r) => r.module === m).length} reports</span></span>
              <ChevronRight size={18} className="text-ink-300" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function monthStart() { const d = new Date(); return isoDate(new Date(d.getFullYear(), d.getMonth(), 1)); }

function cell(v: unknown, f: Fmt = 'text') {
  if (v === null || v === undefined || v === '') return '';
  switch (f) {
    case 'money': return money(Number(v));
    case 'qty': return qtyFmt(Number(v));
    case 'date': return dateFmt(String(v));
    case 'pct': return `${Number(v).toFixed(1)}%`;
    case 'int': return String(Math.round(Number(v)));
    default: return String(v);
  }
}

/** Runs one report from the registry. */
export function ReportRun() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const def = REPORTS.find((r) => r.id === id);
  const mine = useMyReports();
  const allowed = mine.some((r) => r.id === id);
  const { companyId } = useActiveCompany();
  const { data: locations } = useLookup('locations');
  const [from, setFrom] = useState(sp.get('from') ?? monthStart());
  const [to, setTo] = useState(sp.get('to') ?? isoDate());
  const [loc, setLoc] = useState(sp.get('location') ?? '');
  const [group, setGroup] = useState(sp.get('group') ?? def?.groups?.[0]?.[0] ?? '');
  const [search, setSearch] = useState('');
  const { data = [], isLoading, error, isFetched } = useQuery({
    queryKey: ['report-run', id, from, to, loc, group, companyId],
    enabled: !!def?.load && allowed,
    queryFn: () => def!.load!({ from, to, location: loc, companyId }, group),
  });
  const cols = useMemo(() => (typeof def?.cols === 'function' ? def.cols(group) : def?.cols ?? []), [def, group]);
  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return t ? data.filter((r) => cols.some((c) => String(r[c.k] ?? '').toLowerCase().includes(t))) : data;
  }, [data, search, cols]);
  // Opened with "IsPdf": print (save as PDF) once the data is on screen.
  useEffect(() => {
    if (sp.get('pdf') === '1' && isFetched && !isLoading) { const t = setTimeout(() => window.print(), 600); return () => clearTimeout(t); }
  }, [isFetched, isLoading, sp]);

  if (!def) return <Empty>Report not found. <Link className="text-gold-600 underline" to="/reports">Back to reports</Link></Empty>;
  if (!allowed) return <Empty>You do not have access to this report.</Empty>;
  const has = (f: Filter) => def.filters?.includes(f);
  const subtitle = [has('date') ? `${dateFmt(from)} – ${dateFmt(to)}` : `As of ${dateFmt(isoDate())}`, loc ? locations?.find((l) => String(l.id) === loc)?.name : '', def.groups ? `by ${def.groups.find(([k]) => k === group)?.[1]}` : ''].filter(Boolean).join(' · ');

  return (
    <div>
      <PageHeader title={def.name} subtitle={`${def.module} · ${subtitle}`} actions={<ExportButtons title={def.name} subtitle={subtitle} landscape={cols.length > 7} />} />
      <div className="card overflow-hidden" data-report>
        <div className="no-print flex flex-wrap items-end gap-3 border-b border-ink-100 p-3">
          <Link to="/reports" className="btn-ghost mr-2 text-xs">← All reports</Link>
          {has('date') && <><Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field></>}
          {has('location') && (
            <Field label="Location">
              <select className="input w-48" value={loc} onChange={(e) => setLoc(e.target.value)}>
                <option value="">All locations</option>
                {locations?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
          )}
          {def.groups && (
            <Field label="Group by">
              <select className="input w-48" value={group} onChange={(e) => setGroup(e.target.value)}>
                {def.groups.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
          )}
          <Field label="Search"><input className="input w-56" placeholder="Filter rows…" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
          <span className="pb-2 text-xs text-ink-400">{rows.length} rows</span>
        </div>
        {def.note && <p className="no-print border-b border-ink-100 px-3 py-2 text-xs text-ink-500">{def.note}</p>}
        <div className="hidden p-4 text-sm print:block"><b>{def.name}</b> · {subtitle}</div>
        {isLoading ? <Loading /> : error ? <div className="p-4"><ErrorBox error={error} /></div> : !rows.length ? <Empty>No data for this selection</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr>{cols.map((c) => <th key={c.k} className={c.f && c.f !== 'text' && c.f !== 'date' ? 'num' : ''}>{c.l}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {cols.map((c) => {
                      const v = cell(r[c.k], c.f);
                      const num = c.f && c.f !== 'text' && c.f !== 'date';
                      const neg = num && Number(r[c.k]) < 0;
                      const href = c.link?.(r);
                      return <td key={c.k} className={`${num ? 'num' : ''} ${neg ? 'text-rose-600' : ''}`}>{href ? <Link className="font-medium hover:text-gold-600" to={href}>{v}</Link> : v}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
              {cols.some((c) => c.sum) && (
                <tfoot>
                  <tr className="font-semibold">
                    {cols.map((c, i) => <td key={c.k} className={`px-3 py-2.5 ${c.sum ? 'num' : ''}`}>{c.sum ? cell(rows.reduce((s, r) => s + Number(r[c.k] ?? 0), 0), c.f) : i === 0 ? 'Total' : ''}</td>)}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
