import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Lock, Smartphone, Monitor, X } from 'lucide-react';
import { errorMessage, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { PageHeader, useToast } from '../components/ui';
import { MENU, INDIA_ROLES, itemRegion, menuVisible, type Group, type Item } from '../components/Layout';
import { AREAS, ROLES } from './Admin';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What each role is meant for, in plain words. */
const ROLE_INFO: Record<string, string> = {
  ADMIN: 'Owner / administrator — everything, including users and roles.',
  ACCOUNTS: 'Singapore accounts — invoices, receipts, payments, finance.',
  MANAGER: 'Singapore manager — sales, purchase, stock and approvals.',
  CASHIER: 'Singapore shop counter — POS and receipts.',
  SALESMAN: 'Salesman on the road — uses the phone app; sees only his own sales.',
  STOREKEEPER: 'Singapore warehouse — stock, deliveries and transfers.',
  EXPORTER: 'Madurai export team — sees ONLY the menus switched on below.',
  FINANCE: 'Madurai finance — sees ONLY the menus switched on below.',
  OPERATIONS: 'Madurai operations — sees ONLY the menus switched on below.',
};

const LABEL = Object.fromEntries(AREAS);
const MENU_AREAS = new Set(MENU.flatMap((g) => [g.need, ...g.items.map((i) => i.need)]).filter(Boolean) as string[]);

export default function RolesAccess() {
  const toast = useToast();
  const { reload } = useAuth();
  const [role, setRole] = useState('OPERATIONS');
  const [tab, setTab] = useState<'role' | 'all'>('role');
  const { data: perms = [], refetch } = useQuery({
    queryKey: ['role_permissions'],
    queryFn: async () => ((await supabase.from('role_permissions').select('*')).data ?? []) as Row[],
  });
  const { data: people = [] } = useQuery({
    queryKey: ['users-roles'],
    queryFn: async () => ((await supabase.from('profiles').select('id, role, full_name, is_active')).data ?? []) as Row[],
  });
  const { data: hiddenRows = [], refetch: refetchHidden } = useQuery({
    queryKey: ['role_menu_hidden'],
    queryFn: async () => ((await supabase.from('role_menu_hidden').select('*')).data ?? []) as Row[],
  });
  const has = (area: string, r: string) => perms.some((p) => p.area === area && p.role === r);
  const can = (area: string) => has(area, role);
  const hidden = new Set(hiddenRows.filter((h) => h.role === role).map((h) => h.path as string));
  const shows = (g: Group, i: Item) => menuVisible(role, can, g, i, hidden);

  /** Switch ONE menu on or off for the selected role. */
  async function toggleMenu(g: Group, i: Item) {
    const fail = (e: { message: string } | null) => { if (e) { toast('err', errorMessage(e)); return true; } return false; };
    if (shows(g, i)) {
      if (fail((await supabase.from('role_menu_hidden').insert({ role, path: i.to })).error)) return;
    } else {
      // Turning on: its permission may also open other menus — keep those off, so only this one appears.
      const inserts: { role: string; path: string }[] = [];
      for (const area of [g.need, i.need].filter(Boolean) as string[]) {
        if (can(area)) continue;
        if (area === 'web_portal' || area === 'mobile_app') continue;
        for (const gg of MENU) for (const ii of gg.items) {
          const opens = gg.need === area || ii.need === area;
          if (opens && ii.to !== i.to && !hidden.has(ii.to)) inserts.push({ role, path: ii.to });
        }
        if (fail((await supabase.from('role_permissions').insert({ area, role })).error)) return;
      }
      if (inserts.length && fail((await supabase.from('role_menu_hidden').upsert(inserts, { onConflict: 'role,path', ignoreDuplicates: true })).error)) return;
      if (hidden.has(i.to) && fail((await supabase.from('role_menu_hidden').delete().eq('role', role).eq('path', i.to)).error)) return;
    }
    await Promise.all([refetch(), refetchHidden()]);
    reload();
  }

  async function toggle(area: string, r: string) {
    if (r === 'ADMIN' && (area === 'users' || area === 'web_portal')) return toast('err', 'Admin must keep user management and portal access');
    const { error } = has(area, r)
      ? await supabase.from('role_permissions').delete().eq('area', area).eq('role', r)
      : await supabase.from('role_permissions').insert({ area, role: r });
    if (error) toast('err', errorMessage(error));
    await refetch();
    reload();
  }

  const india = INDIA_ROLES.includes(role);
  const usersOf = (r: string) => people.filter((p) => p.role === r && p.is_active);
  const sides: { key: 'SG' | 'IN'; title: string }[] = [
    { key: 'SG', title: '🇸🇬 Singapore menus' },
    { key: 'IN', title: '🇮🇳 India (Madurai) menus' },
  ];
  const groupsOf = (side: 'SG' | 'IN') =>
    MENU.map((g) => ({ g, items: g.items.filter((i) => { const r = itemRegion(g, i); return r === side || (r === 'ALL' && side === 'SG'); }) }))
      .filter((x) => x.items.length);
  const visibleCount = MENU.reduce((n, g) => n + g.items.filter((i) => shows(g, i)).length, 0);

  return (
    <div>
      <PageHeader title="Roles & Menu Access" subtitle="Choose a role to see exactly which menus its users get — switch menus on or off right here." />

      <div className="mb-4 flex gap-2">
        <button className={tab === 'role' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('role')}>One role</button>
        <button className={tab === 'all' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('all')}>Compare all roles</button>
      </div>

      {tab === 'role' ? (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {ROLES.map((r) => (
              <button key={r} onClick={() => setRole(r)}
                className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${r === role ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-ink-700 ring-ink-200 hover:ring-brand-400'}`}>
                {r} <span className={r === role ? 'text-white/70' : 'text-ink-400'}>· {usersOf(r).length}</span>
              </button>
            ))}
          </div>

          <div className="card mb-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-lg font-bold text-ink-900">{role}</div>
                <div className="text-sm text-ink-600">{ROLE_INFO[role]}</div>
                <div className="mt-1 text-xs text-ink-500">
                  {usersOf(role).length ? <>Users: {usersOf(role).map((u) => u.full_name).join(', ')}</> : 'No active users with this role'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Switch on={can('web_portal')} onClick={() => toggle('web_portal', role)} icon={<Monitor size={15} />} label="Admin website login" />
                <Switch on={can('mobile_app')} onClick={() => toggle('mobile_app', role)} icon={<Smartphone size={15} />} label="Sales app login" />
              </div>
            </div>
            <div className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">
              This role sees <b>{visibleCount}</b> menu pages. Each switch turns on or off just that one menu.
              {india ? ' Madurai roles see only the menus switched on.' : ''}
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            {sides.map((side) => (
              <div key={side.key} className="space-y-3">
                <div className="text-sm font-bold uppercase tracking-wider text-ink-500">{side.title}</div>
                {groupsOf(side.key).map(({ g, items }) => (
                  <div key={g.label} className="card overflow-hidden">
                    <div className="flex items-center gap-2 border-b border-ink-100 bg-brand-50 px-4 py-2 font-semibold text-brand-900">
                      {g.icon} {g.label}
                      {g.need && <span className="ml-auto text-xs font-normal text-brand-700">needs “{LABEL[g.need] ?? g.need}”</span>}
                    </div>
                    <div className="divide-y divide-ink-100">
                      {items.map((i) => <MenuRow key={i.to} role={role} g={g} i={i} on={shows(g, i)} onToggle={() => toggleMenu(g, i)} />)}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div className="card mt-4 p-5">
            <div className="mb-1 font-semibold text-ink-900">Actions inside pages</div>
            <div className="mb-3 text-sm text-ink-500">These don't add menus — they allow edit, delete, approve and similar actions.</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {AREAS.filter(([a]) => !MENU_AREAS.has(a) && a !== 'web_portal' && a !== 'mobile_app').map(([a, label]) => (
                <label key={a} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-ink-50">
                  <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={can(a)} onChange={() => toggle(a, role)} /> {label}
                </label>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>Permission</th>{ROLES.map((r) => <th key={r} className="text-center">{r}</th>)}</tr></thead>
            <tbody>
              {AREAS.map(([a, label]) => (
                <tr key={a}>
                  <td className="font-medium">{label}{MENU_AREAS.has(a) && <span className="ml-2 text-xs text-ink-400">menu</span>}</td>
                  {ROLES.map((r) => (
                    <td key={r} className="text-center"><input type="checkbox" className="h-4 w-4 cursor-pointer accent-brand-700" checked={has(a, r)} onChange={() => toggle(a, r)} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MenuRow({ role, g, i, on, onToggle }: { role: string; g: Group; i: Item; on: boolean; onToggle: () => void }) {
  const area = i.need ?? g.need;
  const locked = !area && INDIA_ROLES.includes(role);
  return (
    <div className="flex items-center gap-3 px-4 py-2 text-sm">
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${on ? 'bg-emerald-500 text-white' : 'bg-ink-100 text-ink-400'}`}>
        {on ? <Check size={13} strokeWidth={3} /> : <X size={12} strokeWidth={3} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className={on ? 'font-medium text-ink-900' : 'text-ink-500'}>{i.label}</div>
        {area && <div className="text-xs text-ink-400">Permission: {LABEL[area] ?? area}</div>}
      </div>
      {locked ? (
        <span className="flex shrink-0 items-center gap-1 text-xs text-ink-400"><Lock size={12} /> Singapore roles only</span>
      ) : (
        <button onClick={onToggle} title={`${on ? 'Hide' : 'Show'} “${i.label}” for ${role}`}
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-brand-600' : 'bg-ink-300'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      )}
    </div>
  );
}

function Switch({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${on ? 'bg-emerald-50 text-emerald-800 ring-emerald-300' : 'bg-ink-50 text-ink-500 ring-ink-200'}`}>
      {icon} {label}: {on ? 'Yes' : 'No'}
    </button>
  );
}
