/**
 * User Roles — one grid per user group, like the old system:
 * Module (menu group) → Sub Module (menu page) with Have View / Add / Edit / Delete / Conversion / Approve.
 * View = the menu page is shown. The other columns switch the matching permission for the whole group
 * (blank cell = that page has no separate permission for it).
 */
import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { PageHeader, useToast } from '../components/ui';
import { MENU, menuVisible, type Group, type Item } from '../components/Layout';
import { AREAS, ROLES } from './Admin';
import { REPORT_MODULES, REPORTS, reportKey, type ReportDef } from './ReportCenter';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Col = 'add' | 'edit' | 'delete' | 'conv' | 'approve';
const COLS: [Col, string][] = [['add', 'Have Add'], ['edit', 'Have Edit'], ['delete', 'Have Delete'], ['conv', 'Have Conversion'], ['approve', 'Have Approve']];

/** Which permission each column switches, per menu page. */
const ACT: Record<string, Partial<Record<Col, string>>> = {
  '/settings': { edit: 'settings' },
  '/m/customers': { add: 'customers', edit: 'customers_edit', delete: 'customers_delete' },
  '/m/suppliers': { add: 'suppliers', edit: 'suppliers' },
  '/products': { add: 'products', edit: 'products' },
  '/prices/customer': { add: 'prices', edit: 'prices' },
  '/prices/supplier': { add: 'prices', edit: 'prices' },
  '/purchase/QUOTE': { add: 'purchase', delete: 'void_docs' },
  '/purchase/ORDER': { add: 'purchase', conv: 'purchase', delete: 'void_docs' },
  '/purchase/GRN': { add: 'purchase', delete: 'void_docs' },
  '/purchase/RETURN': { add: 'purchase', delete: 'void_docs' },
  '/payments': { add: 'payments', delete: 'void_docs' },
  '/sales/QUOTE': { add: 'sales_quote', conv: 'sales_order', delete: 'void_docs' },
  '/sales/ORDER': { add: 'sales_order', conv: 'sales_invoice', delete: 'void_docs' },
  '/sales/INVOICE': { add: 'sales_invoice', edit: 'sales_invoice_edit', delete: 'sales_invoice_delete' },
  '/sales/DELIVERY': { add: 'sales_delivery', conv: 'sales_invoice', delete: 'void_docs' },
  '/sales/RETURN': { add: 'sales_return', delete: 'void_docs' },
  '/receipts': { add: 'receipts', edit: 'receipts_edit', delete: 'receipts_delete' },
  '/stock/requests': { add: 'stock', approve: 'stock' },
  '/stock/transfers': { add: 'stock' },
  '/stock/ADJUST': { add: 'stock' },
  '/stock/STOCKTAKE': { add: 'stock' },
  '/intake': { add: 'stock_intake', approve: 'stock_intake_approve' },
  '/sl/invoices': { add: 'sg_invoices', edit: 'sg_invoices_edit', delete: 'sg_invoices_delete' },
  '/sl/internal-invoices': { add: 'sales_invoice', edit: 'sales_invoice_edit', delete: 'sales_invoice_delete' },
  '/claims': { approve: 'expense_approve' },
  '/opening-balances': { add: 'opening_balance', edit: 'opening_balance' },
  '/deleted': { delete: 'void_docs' },
  '/vouchers/PAYMENT': { add: 'vouchers', edit: 'vouchers' },
  '/vouchers/RECEIPT': { add: 'vouchers', edit: 'vouchers' },
  '/vouchers/EXPENSE': { add: 'vouchers', edit: 'vouchers' },
  '/import': { add: 'masters' },
  '/users': { add: 'users', edit: 'users' },
  '/user-groups': { edit: 'users' },
  '/user-roles': { edit: 'users' },
  '/mobile-roles': { edit: 'users' },
  '/live-map': { add: 'track_staff' },
};
const KEEP_ADMIN = ['users', 'web_portal'];

export default function UserRoles() {
  const toast = useToast();
  const { reload } = useAuth();
  const [role, setRole] = useState('SALESMAN');
  const [tab, setTab] = useState<'module' | 'reports'>('module');
  const [busy, setBusy] = useState(false);
  const { data: perms = [], refetch } = useQuery({
    queryKey: ['role_permissions'],
    queryFn: async () => ((await supabase.from('role_permissions').select('*')).data ?? []) as Row[],
  });
  const { data: hiddenRows = [], refetch: refetchHidden } = useQuery({
    queryKey: ['role_menu_hidden'],
    queryFn: async () => ((await supabase.from('role_menu_hidden').select('*')).data ?? []) as Row[],
  });
  const can = (area: string) => perms.some((p) => p.area === area && p.role === role);
  const hidden = new Set(hiddenRows.filter((h) => h.role === role).map((h) => h.path as string));
  const shows = (g: Group, i: Item) => menuVisible(role, can, g, i, hidden);
  const fail = (e: { message: string } | null) => { if (e) { toast('err', errorMessage(e)); return true; } return false; };
  const done = async () => { await Promise.all([refetch(), refetchHidden()]); reload(); };

  /** Show / hide one menu page for the group (turning on adds its permission but keeps other pages it would open hidden). */
  async function setView(g: Group, i: Item, on: boolean) {
    if (on === shows(g, i)) return;
    if (!on) { fail((await supabase.from('role_menu_hidden').insert({ role, path: i.to })).error); return; }
    const inserts: { role: string; path: string }[] = [];
    for (const area of [g.need, i.need].filter(Boolean) as string[]) {
      if (can(area) || area === 'web_portal' || area === 'mobile_app') continue;
      for (const gg of MENU) for (const ii of gg.items) {
        if ((gg.need === area || ii.need === area) && ii.to !== i.to && !hidden.has(ii.to)) inserts.push({ role, path: ii.to });
      }
      if (fail((await supabase.from('role_permissions').insert({ area, role })).error)) return;
    }
    if (inserts.length && fail((await supabase.from('role_menu_hidden').upsert(inserts, { onConflict: 'role,path', ignoreDuplicates: true })).error)) return;
    if (hidden.has(i.to)) fail((await supabase.from('role_menu_hidden').delete().eq('role', role).eq('path', i.to)).error);
  }
  async function setArea(area: string, on: boolean) {
    if (on === can(area)) return;
    if (!on && role === 'ADMIN' && KEEP_ADMIN.includes(area)) { toast('err', 'Admin must keep user management and website login'); return; }
    fail((on ? await supabase.from('role_permissions').insert({ area, role }) : await supabase.from('role_permissions').delete().eq('area', area).eq('role', role)).error);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); } finally { await done(); setBusy(false); }
  }

  const groups = MENU.filter((g) => (tab === 'reports') === /report/i.test(g.label));
  const rowAreas = (i: Item) => Object.values(ACT[i.to] ?? {}).filter(Boolean) as string[];
  const rowAllOn = (g: Group, i: Item) => shows(g, i) && rowAreas(i).every(can);
  const repShows = (r: ReportDef) => can(r.need ?? 'reports') && !hidden.has(reportKey(r.id));
  const allOn = MENU.every((g) => g.items.every((i) => rowAllOn(g, i))) && REPORTS.every(repShows);

  /** Show / hide reports for the group (turning on adds their permission but keeps the other reports of that permission hidden). */
  async function setReports(list: ReportDef[], on: boolean) {
    const todo = list.filter((r) => repShows(r) !== on);
    if (!todo.length) return;
    const keys = todo.map((r) => reportKey(r.id));
    if (!on) { fail((await supabase.from('role_menu_hidden').upsert(keys.map((path) => ({ role, path })), { onConflict: 'role,path', ignoreDuplicates: true })).error); return; }
    const hide: { role: string; path: string }[] = [];
    for (const area of [...new Set(todo.map((r) => r.need ?? 'reports'))].filter((x) => !can(x))) {
      for (const x of REPORTS) if ((x.need ?? 'reports') === area && !keys.includes(reportKey(x.id)) && !hidden.has(reportKey(x.id))) hide.push({ role, path: reportKey(x.id) });
      if (area !== 'reports') for (const g of MENU) for (const i of g.items) if ((g.need === area || i.need === area) && !hidden.has(i.to)) hide.push({ role, path: i.to });
      if (fail((await supabase.from('role_permissions').insert({ area, role })).error)) return;
    }
    if (hide.length && fail((await supabase.from('role_menu_hidden').upsert(hide, { onConflict: 'role,path', ignoreDuplicates: true })).error)) return;
    const unhide = keys.filter((k) => hidden.has(k));
    if (unhide.length) fail((await supabase.from('role_menu_hidden').delete().eq('role', role).in('path', unhide)).error);
  }

  async function selectAll(on: boolean) {
    if (on) {
      const rows = AREAS.map(([area]) => ({ area, role })).filter((r) => !can(r.area));
      if (rows.length && fail((await supabase.from('role_permissions').insert(rows)).error)) return;
      fail((await supabase.from('role_menu_hidden').delete().eq('role', role)).error);
    } else {
      const keep = ['web_portal', 'mobile_app', ...(role === 'ADMIN' ? KEEP_ADMIN : [])];
      const { error } = await supabase.from('role_permissions').delete().eq('role', role).not('area', 'in', `(${keep.join(',')})`).not('area', 'like', 'm\\_%');
      fail(error);
    }
  }

  return (
    <div>
      <PageHeader title="User Roles" subtitle="Choose a user group, then tick what it may see and do. Changes save at once." />
      <div className="card mb-3 flex flex-wrap items-end gap-4 p-4">
        <label className="block w-64"><span className="label">User Group</span>
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy} checked={allOn} onChange={(e) => run(() => selectAll(e.target.checked))} /> Select All
        </label>
        {busy && <span className="pb-2 text-xs text-ink-400">Saving…</span>}
      </div>

      <div className="mb-0 flex gap-1">
        {(['module', 'reports'] as const).map((t) => (
          <button key={t} className={`rounded-t-lg px-4 py-2 text-sm font-medium ${tab === t ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-50'}`} onClick={() => setTab(t)}>{t === 'module' ? 'Module' : 'Reports'}</button>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-brand-600 text-left text-xs font-semibold text-white">
            <tr><th className="px-3 py-2.5">Module</th><th className="px-3 py-2.5">Sub Module</th><th className="px-3 py-2.5 text-center">Have View</th>{COLS.map(([, l]) => <th key={l} className="px-3 py-2.5 text-center">{l}</th>)}</tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.label}>
                <tr className="border-t border-ink-200 bg-ink-50/60"><td colSpan={8} className="px-3 py-2 font-bold text-ink-900">{g.label}</td></tr>
                {g.items.map((i) => {
                  const a = ACT[i.to] ?? {};
                  return (
                    <tr key={i.to} className="border-t border-ink-100 hover:bg-gold-50/30">
                      <td />
                      <td className="px-3 py-2">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy} checked={rowAllOn(g, i)}
                            onChange={(e) => run(async () => { const on = e.target.checked; await setView(g, i, on); for (const ar of rowAreas(i)) await setArea(ar, on); })} />
                          {i.label}
                        </label>
                      </td>
                      <td className="px-3 py-2 text-center"><input type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={busy} checked={shows(g, i)} onChange={(e) => run(() => setView(g, i, e.target.checked))} /></td>
                      {COLS.map(([c]) => (
                        <td key={c} className="px-3 py-2 text-center">
                          {a[c] ? <input type="checkbox" title={AREAS.find(([k]) => k === a[c])?.[1]} className="h-4 w-4 accent-emerald-600" disabled={busy} checked={can(a[c]!)} onChange={(e) => run(() => setArea(a[c]!, e.target.checked))} /> : null}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
            {tab === 'reports' && REPORT_MODULES.map((m) => {
              const list = REPORTS.filter((r) => r.module === m);
              if (!list.length) return null;
              return (
                <Fragment key={m}>
                  <tr className="border-t border-ink-200 bg-ink-50/60">
                    <td colSpan={8} className="px-3 py-2 font-bold text-ink-900">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy} checked={list.every(repShows)}
                          onChange={(e) => run(() => setReports(list, e.target.checked))} />
                        {m}
                      </label>
                    </td>
                  </tr>
                  {list.map((r) => (
                    <tr key={r.id} className="border-t border-ink-100 hover:bg-gold-50/30">
                      <td />
                      <td className="px-3 py-2">{r.name}{r.region && <span className="ml-2 text-[10px] font-semibold text-ink-400">{r.region === 'IN' ? 'INDIA' : 'SINGAPORE'}</span>}</td>
                      <td className="px-3 py-2 text-center"><input type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={busy} checked={repShows(r)} onChange={(e) => run(() => setReports([r], e.target.checked))} /></td>
                      <td colSpan={5} />
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-500">
        Add / Edit / Delete / Conversion / Approve apply to the whole group. Some share one permission (for example Delete on quotes, orders and returns),
        so ticking one ticks the others too. Hover a box to see what it controls. Sales app features are under <b>Mobile User Roles</b>.
      </p>
    </div>
  );
}

