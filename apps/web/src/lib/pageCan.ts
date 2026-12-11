/**
 * Page-level Add / Edit / Delete / Conversion / Approve (User Roles grid).
 * An action is allowed when the group has the permission behind it (role_permissions, checked by the database too)
 * AND it is not switched off for that one page (role_menu_hidden row "<action>:<page path>", e.g. "delete:/sales/QUOTE").
 * So pages that share one permission (Delete on quotes / orders / returns) can still be ticked one by one.
 */
import { useLocation } from 'react-router';
import { useAuth } from './auth';
import { MENU } from '../components/Layout';
import { MASTERS } from '../pages/MasterPage';

export type Act = 'add' | 'edit' | 'delete' | 'conv' | 'approve';
export const ACTS: Act[] = ['add', 'edit', 'delete', 'conv', 'approve'];

/** Permission behind each action, for pages whose actions have their own permission. */
export const ACT: Record<string, Partial<Record<Act, string>>> = {
  '/settings': { edit: 'settings' },
  '/m/customers': { add: 'customers', edit: 'customers_edit', delete: 'customers_delete' },
  '/m/suppliers': { add: 'suppliers', edit: 'suppliers', delete: 'suppliers' },
  '/products': { add: 'products', edit: 'products', delete: 'products' },
  '/prices/customer': { add: 'prices', edit: 'prices', delete: 'prices' },
  '/prices/supplier': { add: 'prices', edit: 'prices', delete: 'prices' },
  '/purchase/QUOTE': { add: 'purchase', edit: 'purchase', delete: 'void_docs', conv: 'purchase' },
  '/purchase/ORDER': { add: 'purchase', edit: 'purchase', conv: 'purchase', delete: 'void_docs' },
  '/purchase/GRN': { add: 'purchase', edit: 'purchase', delete: 'void_docs' },
  '/purchase/RETURN': { add: 'purchase', edit: 'purchase', delete: 'void_docs' },
  '/payments': { add: 'payments', edit: 'payments', delete: 'void_docs' },
  '/sales/QUOTE': { add: 'sales_quote', edit: 'sales_quote', conv: 'sales_order', delete: 'void_docs' },
  '/sales/ORDER': { add: 'sales_order', edit: 'sales_order', conv: 'sales_invoice', delete: 'void_docs' },
  '/sales/INVOICE': { add: 'sales_invoice', edit: 'sales_invoice_edit', delete: 'sales_invoice_delete' },
  '/sales/DELIVERY': { add: 'sales_delivery', edit: 'sales_delivery', conv: 'sales_invoice', delete: 'void_docs' },
  '/sales/RETURN': { add: 'sales_return', edit: 'sales_return', delete: 'void_docs' },
  '/receipts': { add: 'receipts', edit: 'receipts_edit', delete: 'receipts_delete' },
  '/stock/requests': { add: 'stock', edit: 'stock', delete: 'stock', approve: 'stock' },
  '/stock/transfers': { add: 'stock', edit: 'stock', delete: 'stock' },
  '/stock/ADJUST': { add: 'stock', edit: 'stock', delete: 'stock' },
  '/stock/STOCKTAKE': { add: 'stock', edit: 'stock', delete: 'stock' },
  '/intake': { add: 'stock_intake', edit: 'stock_intake', delete: 'stock_intake', approve: 'stock_intake_approve' },
  '/sl/invoices': { add: 'sg_invoices', edit: 'sg_invoices_edit', delete: 'sg_invoices_delete' },
  '/sl/internal-invoices': { add: 'sales_invoice', edit: 'sales_invoice_edit', delete: 'sales_invoice_delete' },
  '/claims': { approve: 'expense_approve' },
  '/opening-balances': { add: 'opening_balance', edit: 'opening_balance', delete: 'opening_balance' },
  '/deleted': { delete: 'void_docs' },
  '/vouchers/PAYMENT': { add: 'vouchers', edit: 'vouchers', delete: 'void_docs' },
  '/vouchers/RECEIPT': { add: 'vouchers', edit: 'vouchers', delete: 'void_docs' },
  '/vouchers/EXPENSE': { add: 'vouchers', edit: 'vouchers', delete: 'void_docs' },
  '/import': { add: 'masters' },
  '/users': { add: 'users', edit: 'users', delete: 'users' },
  '/user-groups': { edit: 'users' },
  '/user-roles': { edit: 'users' },
  '/mobile-roles': { edit: 'users' },
  '/live-map': { add: 'track_staff' },
  '/categories': { add: 'products', edit: 'products', delete: 'products' },
  '/products/cartons': { edit: 'products' },
};

/** Report / balance screens: only "view" makes sense. */
export const READ_ONLY = new Set([
  '/products/stock', '/products/price-changes', '/reports/payable', '/reports/receivable', '/statement', '/stock/movements',
  '/india/stock', '/india/ledger', '/india/old-stock', '/gst', '/gst/sales-register', '/gst/purchase-register', '/gst/gstr1',
  '/gst/gstr3b', '/gst/gstr2b', '/gst/pl', '/sg', '/sg/ledger', '/sg/trial-balance', '/sg/pl', '/sg/balance-sheet', '/sg/aging',
  '/sg/corporate-tax', '/reports', '/pos/sessions', '/india/items/stickers', '/india/items/covers',
]);

/** Permission behind an action on a page (undefined = the action does not exist there). */
export function actArea(path: string, act: Act): string | undefined {
  const own = ACT[path];
  if (own && act in own) return own[act];
  if (act === 'conv' || act === 'approve' || READ_ONLY.has(path)) return undefined;
  const m = path.match(/^\/m\/(\w+)$/);
  if (m && MASTERS[m[1]]) {
    const d = MASTERS[m[1]];
    return act === 'add' ? d.area : act === 'edit' ? d.editArea ?? d.area : d.deleteArea ?? d.editArea ?? d.area;
  }
  if (own) return own.edit ?? own.add;
  const g = MENU.find((x) => x.items.some((i) => i.to === path));
  const i = g?.items.find((x) => x.to === path);
  return i?.need ?? g?.need ?? 'masters';
}

/** The menu page a URL belongs to (longest matching menu path). */
export function menuPathOf(url: string): string {
  let best = '';
  for (const g of MENU) for (const i of g.items) {
    if ((url === i.to || url.startsWith(`${i.to}/`)) && i.to.length > best.length) best = i.to;
  }
  return best || url;
}

/**
 * canDo('add') — may the user do this action on this page? `path` defaults to the current menu page.
 * `area` overrides the permission behind it (e.g. MasterPage uses its own definition).
 */
export function usePageCan(path?: string) {
  const { can, menuHidden } = useAuth();
  const loc = useLocation();
  const page = path ?? menuPathOf(loc.pathname);
  const canDo = (act: Act, area?: string) => {
    const ar = area ?? actArea(page, act);
    return !!ar && can(ar) && !menuHidden.has(`${act}:${page}`);
  };
  return { canDo, page };
}
