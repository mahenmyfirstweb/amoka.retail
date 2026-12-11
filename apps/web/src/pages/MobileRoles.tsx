/**
 * Mobile User Roles — which sales app features a user group may use ("Have View"), like the old system.
 * Tick / untick, then Save Settings.
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { errorMessage, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { PageHeader, useToast } from '../components/ui';
import { ROLES } from './Admin';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Sales app features: [permission, name, note]. Notes mark permissions shared with the admin website. */
export const MOBILE_FEATURES: [string, string, string?][] = [
  ['mobile_app', 'Login to sales app'],
  ['m_dashboard', 'Dashboard (sales figures)'],
  ['m_catalog', 'Catalog'],
  ['sales_order', 'Add Sales Order', 'also admin website'],
  ['sales_invoice', 'Add Invoice', 'also admin website'],
  ['sales_team', 'Invoice / Receipts / Sales Return — Show All salesmen'],
  ['receipts', 'Receipts (receive payment)', 'also admin website'],
  ['sales_return', 'Sales Return', 'also admin website'],
  ['m_customers', 'Customer List'],
  ['customers', 'Add Customer', 'also admin website'],
  ['m_edit_price', 'Edit Price / discount in cart'],
  ['credit_override', 'Override credit limit', 'also admin website'],
  ['m_statement', 'Customer Statement'],
  ['m_print', 'Print'],
  ['m_whatsapp', 'WhatsApp / PDF share'],
  ['m_rewards', 'My Rewards (targets & points)'],
  ['m_stock_all', 'Show All Location stock'],
  ['m_expense', 'Expense claims'],
  ['m_fuel', 'Diesel top-up'],
];

export default function MobileRoles() {
  const toast = useToast();
  const { reload } = useAuth();
  const [role, setRole] = useState('SALESMAN');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const { data: perms = [], refetch } = useQuery({
    queryKey: ['role_permissions'],
    queryFn: async () => ((await supabase.from('role_permissions').select('*')).data ?? []) as Row[],
  });
  const saved = useMemo(() => new Set(perms.filter((p) => p.role === role).map((p) => p.area as string)), [perms, role]);
  useEffect(() => { setSel(new Set(MOBILE_FEATURES.map(([a]) => a).filter((a) => saved.has(a)))); }, [saved]);
  const dirty = MOBILE_FEATURES.some(([a]) => sel.has(a) !== saved.has(a));
  const allOn = MOBILE_FEATURES.every(([a]) => sel.has(a));
  const flip = (a: string) => setSel((s) => { const n = new Set(s); if (n.has(a)) n.delete(a); else n.add(a); return n; });

  async function save() {
    setBusy(true);
    const add = MOBILE_FEATURES.map(([a]) => a).filter((a) => sel.has(a) && !saved.has(a));
    const del = MOBILE_FEATURES.map(([a]) => a).filter((a) => !sel.has(a) && saved.has(a));
    let error = add.length ? (await supabase.from('role_permissions').insert(add.map((area) => ({ area, role })))).error : null;
    if (!error && del.length) error = (await supabase.from('role_permissions').delete().eq('role', role).in('area', del)).error;
    setBusy(false);
    if (error) return toast('err', errorMessage(error));
    toast('ok', 'Settings saved — salesmen get them next time they open the app');
    await refetch();
    reload();
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="Mobile User Roles" subtitle="What each user group can use in the sales app" />
      <div className="card mb-3 flex flex-wrap items-end gap-4 p-4">
        <label className="block w-64"><span className="label">Mobile User Group</span>
          <select className="input" value={role} onChange={(e) => { if (dirty && !confirm('Changes are not saved. Switch group anyway?')) return; setRole(e.target.value); }}>
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={allOn} onChange={(e) => setSel(e.target.checked ? new Set(MOBILE_FEATURES.map(([a]) => a)) : new Set())} /> Select All
        </label>
        <div className="flex-1" />
        <button className="btn-primary" disabled={busy || !dirty} onClick={save}><Save size={16} /> {busy ? 'Saving…' : 'Save Settings'}</button>
      </div>
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-brand-600 text-left text-xs font-semibold text-white">
            <tr><th className="px-4 py-2.5">Form Collections</th><th className="w-32 px-4 py-2.5 text-center">Have View</th></tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {MOBILE_FEATURES.map(([a, label, note]) => (
              <tr key={a} className="hover:bg-gold-50/30">
                <td className="px-4 py-2.5">{label}{note && <span className="ml-2 text-xs text-ink-400">({note})</span>}</td>
                <td className="px-4 py-2.5 text-center"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={sel.has(a)} onChange={() => flip(a)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dirty && <p className="mt-2 text-sm font-medium text-amber-700">You have changes — press Save Settings.</p>}
    </div>
  );
}
