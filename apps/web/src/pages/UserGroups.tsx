/** User Group — the user groups (roles), who is in each, and whether they may log in to the website / sales app. */
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Monitor, Smartphone } from 'lucide-react';
import { errorMessage, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { PageHeader, useToast } from '../components/ui';
import { ROLES } from './Admin';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const INFO: Record<string, string> = {
  ADMIN: 'Owner / administrator — everything, including users and roles',
  ACCOUNTS: 'Singapore accounts — invoices, receipts, payments, finance',
  MANAGER: 'Singapore manager — sales, purchase, stock and approvals',
  CASHIER: 'Singapore shop counter — POS and receipts',
  SALESMAN: 'Salesman on the road — uses the sales app',
  STOREKEEPER: 'Singapore warehouse — stock, deliveries and transfers',
  EXPORTER: 'Madurai export team',
  FINANCE: 'Madurai finance / GST',
  OPERATIONS: 'Madurai operations',
};

export default function UserGroups() {
  const toast = useToast();
  const nav = useNavigate();
  const { reload } = useAuth();
  const { data: perms = [], refetch } = useQuery({
    queryKey: ['role_permissions'],
    queryFn: async () => ((await supabase.from('role_permissions').select('*')).data ?? []) as Row[],
  });
  const { data: people = [] } = useQuery({
    queryKey: ['users-roles'],
    queryFn: async () => ((await supabase.from('profiles').select('id, role, full_name, is_active')).data ?? []) as Row[],
  });
  const has = (r: string, a: string) => perms.some((p) => p.role === r && p.area === a);
  async function flip(r: string, a: string) {
    if (r === 'ADMIN' && a === 'web_portal') return toast('err', 'Admin must keep website login');
    const { error } = has(r, a) ? await supabase.from('role_permissions').delete().eq('role', r).eq('area', a) : await supabase.from('role_permissions').insert({ role: r, area: a });
    if (error) return toast('err', errorMessage(error));
    await refetch();
    reload();
  }
  return (
    <div>
      <PageHeader title="User Group" subtitle="Each user belongs to one group. The group decides the menus (User Roles) and sales app features (Mobile User Roles)." />
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>User Group</th><th>Meant for</th><th>Users</th><th className="text-center">Website login</th><th className="text-center">Sales app login</th><th /></tr></thead>
          <tbody>
            {ROLES.map((r) => {
              const users = people.filter((p) => p.role === r && p.is_active);
              return (
                <tr key={r}>
                  <td className="font-semibold text-ink-900">{r}</td>
                  <td className="text-ink-600">{INFO[r]}</td>
                  <td>{users.length ? <span title={users.map((u) => u.full_name).join(', ')}>{users.length} · <span className="text-xs text-ink-400">{users.slice(0, 3).map((u) => u.full_name).join(', ')}{users.length > 3 ? '…' : ''}</span></span> : <span className="text-ink-300">—</span>}</td>
                  <td className="text-center"><button onClick={() => flip(r, 'web_portal')} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${has(r, 'web_portal') ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-ink-50 text-ink-400 ring-1 ring-ink-100'}`}><Monitor size={13} /> {has(r, 'web_portal') ? 'Allowed' : 'Off'}</button></td>
                  <td className="text-center"><button onClick={() => flip(r, 'mobile_app')} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${has(r, 'mobile_app') ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-ink-50 text-ink-400 ring-1 ring-ink-100'}`}><Smartphone size={13} /> {has(r, 'mobile_app') ? 'Allowed' : 'Off'}</button></td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-ghost text-xs" onClick={() => nav('/user-roles')}>User Roles</button>
                    <button className="btn-ghost text-xs" onClick={() => nav('/mobile-roles')}>Mobile Roles</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-500">To compare all groups side by side, open <button className="font-semibold text-brand-700 underline" onClick={() => nav('/roles')}>Roles comparison</button>.</p>
    </div>
  );
}
