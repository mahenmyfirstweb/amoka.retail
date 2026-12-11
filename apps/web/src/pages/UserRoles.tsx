/**
 * User Roles — one grid per user group, like the old system:
 * Module (menu group) → Sub Module (menu page) with Have View / Add / Edit / Delete / Conversion / Approve.
 * View = the menu page is shown. The other columns switch the matching permission for the whole group
 * (blank cell = that page has no separate permission for it).
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { PageHeader, useToast } from '../components/ui';
import { INDIA_ROLES, itemRegion, MENU, menuVisible, type Group, type Item } from '../components/Layout';
import { AREAS, ROLES } from './Admin';
import { REPORT_MODULES, REPORTS, reportKey, type ReportDef } from './ReportCenter';
import { CheckSquare, Square } from 'lucide-react';
import { actArea, READ_ONLY, type Act } from '../lib/pageCan';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Col = Act;
const COLS: [Col, string][] = [['add', 'Have Add'], ['edit', 'Have Edit'], ['delete', 'Have Delete'], ['conv', 'Have Conversion'], ['approve', 'Have Approve']];

const KEEP_ADMIN = ['users', 'web_portal'];
/** restrictions, not access: Select all / Clear all leave them as they are */
const RESTRICT = ['hide_prices'];
/** permissions that are not one page's View / Add / Edit / Delete — ticked on their own */
const OTHER: [string, string][] = (() => {
  const used = new Set<string>();
  for (const g of MENU) for (const i of g.items) {
    [g.need, i.need].forEach((a) => a && used.add(a));
    for (const [c] of COLS) { const a = actArea(i.to, c); if (a) used.add(a); }
  }
  return AREAS.filter(([a]) => !used.has(a) || ['web_portal', 'mobile_app'].includes(a));
})();
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

type Work = ReturnType<typeof mkWork>;
/** All tick rules, working on the group's permission set P and hidden / denied keys H. */
function mkWork(role: string, P: Set<string>, H: Set<string>) {
  const can = (area: string) => P.has(area);
  const shows = (g: Group, i: Item) => menuVisible(role, can, g, i, H);
  const acts = (i: Item) => COLS.map(([c]) => c).filter((c) => actArea(i.to, c));
  const actOn = (i: Item, c: Col) => { const ar = actArea(i.to, c); return !!ar && can(ar) && !H.has(`${c}:${i.to}`); };
  /** India groups cannot open Singapore data (database rule), so Singapore pages are not offered to them */
  const na = (g: Group, i: Item) => INDIA_ROLES.includes(role) && itemRegion(g, i) === 'SG';
  const rowAllOn = (g: Group, i: Item) => shows(g, i) && acts(i).every((c) => actOn(i, c));
  const usable = (g: Group) => g.items.filter((i) => !na(g, i));
  const groupAllOn = (g: Group) => usable(g).length > 0 && usable(g).every((i) => rowAllOn(g, i));
  const repShows = (r: ReportDef) => can(r.need ?? 'reports') && !H.has(reportKey(r.id));

  /** Show / hide one menu page (turning on adds its permission but keeps other pages it would open hidden). */
  function setView(g: Group, i: Item, on: boolean) {
    if (on === shows(g, i)) return;
    if (!on) { H.add(i.to); return; }
    for (const area of [g.need, i.need].filter(Boolean) as string[]) {
      if (can(area) || area === 'web_portal' || area === 'mobile_app') continue;
      for (const gg of MENU) for (const ii of gg.items) if ((gg.need === area || ii.need === area) && ii.to !== i.to) H.add(ii.to);
      P.add(area);
    }
    H.delete(i.to);
  }
  /** Switch one action on one page only (other pages that share the permission keep their own tick). */
  function setAct(g: Group, i: Item, c: Col, on: boolean) {
    const area = actArea(i.to, c);
    if (!area || on === actOn(i, c)) return;
    const key = `${c}:${i.to}`;
    if (!on) { H.add(key); return; }
    if (!shows(g, i)) setView(g, i, true);
    if (!can(area)) {
      // the permission is new for this group: keep it off on every other page / action that uses it
      for (const gg of MENU) for (const ii of gg.items) {
        for (const [cc] of COLS) { const k = `${cc}:${ii.to}`; if (k !== key && actArea(ii.to, cc) === area) H.add(k); }
        if (ii.to !== i.to && (gg.need === area || ii.need === area) && !shows(gg, ii)) H.add(ii.to);
      }
      P.add(area);
    }
    H.delete(key);
  }
  function setRow(g: Group, i: Item, on: boolean) {
    if (na(g, i)) return;
    if (on) { setView(g, i, true); for (const c of acts(i)) setAct(g, i, c, true); }
    else { for (const c of acts(i)) setAct(g, i, c, false); setView(g, i, false); }
  }
  /** Show / hide reports (turning on adds their permission but keeps the other reports of that permission hidden). */
  function setReports(list: ReportDef[], on: boolean) {
    const todo = list.filter((r) => repShows(r) !== on);
    const keys = todo.map((r) => reportKey(r.id));
    if (!on) { keys.forEach((k) => H.add(k)); return; }
    for (const area of [...new Set(todo.map((r) => r.need ?? 'reports'))].filter((x) => !can(x))) {
      for (const x of REPORTS) if ((x.need ?? 'reports') === area && !keys.includes(reportKey(x.id))) H.add(reportKey(x.id));
      if (area !== 'reports') for (const g of MENU) for (const i of g.items) if ((g.need === area || i.need === area) && !shows(g, i)) H.add(i.to);
      P.add(area);
    }
    keys.forEach((k) => H.delete(k));
  }
  function selectAll(on: boolean) {
    if (on) {
      AREAS.forEach(([a]) => { if (!RESTRICT.includes(a)) P.add(a); }); H.clear();
      for (const g of MENU) for (const i of g.items) if (na(g, i)) H.add(i.to);
      return;
    }
    const keep = ['web_portal', 'mobile_app', ...RESTRICT, ...(role === 'ADMIN' ? KEEP_ADMIN : [])];
    for (const a of [...P]) if (!keep.includes(a) && !a.startsWith('m_')) P.delete(a);
    // pages without their own permission would still show: hide every page and report (Admin keeps User Management)
    for (const g of MENU) for (const i of g.items) {
      if (role === 'ADMIN' && [g.need, i.need].some((a) => a && KEEP_ADMIN.includes(a))) continue;
      H.add(i.to);
    }
    for (const r of REPORTS) H.add(reportKey(r.id));
  }
  return { P, H, can, na, usable, shows, acts, actOn, rowAllOn, groupAllOn, repShows, setView, setAct, setRow, setReports, selectAll };
}

export default function UserRoles() {
  const toast = useToast();
  const { reload } = useAuth();
  const [role, setRoleRaw] = useState('SALESMAN');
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
  // saved state of the chosen group
  const savedP = useMemo(() => new Set(perms.filter((p) => p.role === role).map((p) => p.area as string)), [perms, role]);
  const savedH = useMemo(() => new Set(hiddenRows.filter((h) => h.role === role).map((h) => h.path as string)), [hiddenRows, role]);
  // working copy: ticks change only this until Save
  const [draft, setDraft] = useState<{ role: string; P: Set<string>; H: Set<string> } | null>(null);
  const P = draft?.role === role ? draft.P : savedP;
  const hidden = draft?.role === role ? draft.H : savedH;
  const dirty = draft?.role === role && (!sameSet(draft.P, savedP) || !sameSet(draft.H, savedH));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function setRole(r: string) {
    if (dirty && !confirm('You have changes that are not saved. Leave them?')) return;
    setDraft(null); setRoleRaw(r);
  }
  /** Change the working copy (nothing is saved until Save). */
  function edit(fn: (w: Work) => void) {
    const w = mkWork(role, new Set(P), new Set(hidden));
    fn(w);
    setDraft({ role, P: w.P, H: w.H });
  }

  async function save() {
    if (!dirty || !draft) return;
    if (role === 'ADMIN' && KEEP_ADMIN.some((a) => !draft.P.has(a))) { toast('err', 'Admin must keep user management and website login'); return; }
    setBusy(true);
    try {
      const addP = [...draft.P].filter((a) => !savedP.has(a));
      const delP = [...savedP].filter((a) => !draft.P.has(a));
      const addH = [...draft.H].filter((p) => !savedH.has(p));
      const delH = [...savedH].filter((p) => !draft.H.has(p));
      const chunks = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / 60) }, (_, n) => a.slice(n * 60, n * 60 + 60));
      const steps = [
        ...chunks(addP).map((c) => () => supabase.from('role_permissions').upsert(c.map((area) => ({ area, role })), { onConflict: 'area,role', ignoreDuplicates: true })),
        ...chunks(addH).map((c) => () => supabase.from('role_menu_hidden').upsert(c.map((path) => ({ role, path })), { onConflict: 'role,path', ignoreDuplicates: true })),
        ...chunks(delP).map((c) => () => supabase.from('role_permissions').delete().eq('role', role).in('area', c)),
        ...chunks(delH).map((c) => () => supabase.from('role_menu_hidden').delete().eq('role', role).in('path', c)),
      ];
      for (const st of steps) {
        const { error } = await st();
        if (error) { toast('err', `Not saved: ${errorMessage(error)}`); await Promise.all([refetch(), refetchHidden()]); return; }
      }
      // read back and check every tick really stuck
      const [rp, rh] = await Promise.all([refetch(), refetchHidden()]);
      const gotP = new Set((rp.data ?? []).filter((p) => p.role === role).map((p) => p.area as string));
      const gotH = new Set((rh.data ?? []).filter((h) => h.role === role).map((h) => h.path as string));
      if (!sameSet(gotP, draft.P) || !sameSet(gotH, draft.H)) {
        toast('err', 'Some ticks did not save — please press Save again (your ticks are kept)');
        setDraft({ role, P: draft.P, H: draft.H });
        return;
      }
      setDraft(null);
      reload();
      toast('ok', `Saved access for ${role}`);
    } finally { setBusy(false); }
  }

  const W = mkWork(role, P, hidden);
  const groups = MENU.filter((g) => (tab === 'reports') === /report/i.test(g.label));
  const allOn = AREAS.every(([a]) => RESTRICT.includes(a) || P.has(a)) && MENU.every((g) => W.usable(g).every((i) => W.rowAllOn(g, i))) && REPORTS.every(W.repShows);

  return (
    <div>
      <PageHeader title="User Roles" subtitle="Choose a user group, tick what it may see and do, then press Save." />
      <div className="card mb-3 flex flex-wrap items-end gap-4 p-4">
        <label className="block w-64"><span className="label">User Group</span>
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-2 pb-1">
          <button className="btn-secondary" disabled={busy || allOn} onClick={() => edit((w) => w.selectAll(true))}><CheckSquare size={15} /> Select all</button>
          <button className="btn-secondary text-rose-600" disabled={busy} onClick={() => edit((w) => w.selectAll(false))}><Square size={15} /> Clear all</button>
        </div>
        <div className="ml-auto flex items-center gap-2 pb-1">
          {dirty && <span className="text-xs font-semibold text-amber-600">Not saved yet</span>}
          <button className="btn-secondary" disabled={busy || !dirty} onClick={() => setDraft(null)}>Cancel</button>
          <button className="btn-primary" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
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
                <tr className="border-t border-ink-200 bg-ink-50/60"><td colSpan={8} className="px-3 py-2 font-bold text-ink-900">
                  <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy || !W.usable(g).length} checked={W.groupAllOn(g)} onChange={(e) => edit((w) => { for (const i of g.items) w.setRow(g, i, e.target.checked); })} /> {g.label}</label>
                </td></tr>
                {g.items.map((i) => {
                  if (W.na(g, i)) return (
                    <tr key={i.to} className="border-t border-ink-100 text-ink-300">
                      <td /><td className="px-3 py-2 pl-9">{i.label}</td>
                      <td colSpan={6} className="px-3 py-2 text-xs">Singapore page — India groups cannot open Singapore data</td>
                    </tr>
                  );
                  return (
                    <tr key={i.to} className="border-t border-ink-100 hover:bg-gold-50/30">
                      <td />
                      <td className="px-3 py-2">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy} checked={W.rowAllOn(g, i)}
                            onChange={(e) => edit((w) => w.setRow(g, i, e.target.checked))} />
                          {i.label}
                        </label>
                      </td>
                      <td className="px-3 py-2 text-center"><input type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={busy} checked={W.shows(g, i)} onChange={(e) => edit((w) => w.setView(g, i, e.target.checked))} /></td>
                      {COLS.map(([c]) => (
                        <td key={c} className="px-3 py-2 text-center">
                          {actArea(i.to, c) ? <input type="checkbox" title={AREAS.find(([k]) => k === actArea(i.to, c))?.[1]} className="h-4 w-4 accent-emerald-600" disabled={busy} checked={W.actOn(i, c)} onChange={(e) => edit((w) => w.setAct(g, i, c, e.target.checked))} />
                            : c === 'add' && READ_ONLY.has(i.to) ? <span className="text-[10px] text-ink-300">view only</span> : null}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
            {tab === 'module' && (
              <>
                <tr className="border-t border-ink-200 bg-ink-50/60"><td colSpan={8} className="px-3 py-2 font-bold text-ink-900">Other access</td></tr>
                {OTHER.map(([a, label]) => (
                  <tr key={a} className="border-t border-ink-100 hover:bg-gold-50/30">
                    <td />
                    <td className="px-3 py-2" colSpan={7}>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy} checked={P.has(a)}
                          onChange={(e) => edit((w) => { if (e.target.checked) w.P.add(a); else w.P.delete(a); })} />
                        {label}
                      </label>
                    </td>
                  </tr>
                ))}
              </>
            )}
            {tab === 'reports' && REPORT_MODULES.map((m) => {
              const list = REPORTS.filter((r) => r.module === m);
              if (!list.length) return null;
              return (
                <Fragment key={m}>
                  <tr className="border-t border-ink-200 bg-ink-50/60">
                    <td colSpan={8} className="px-3 py-2 font-bold text-ink-900">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 accent-brand-600" disabled={busy} checked={list.every(W.repShows)}
                          onChange={(e) => edit((w) => w.setReports(list, e.target.checked))} />
                        {m}
                      </label>
                    </td>
                  </tr>
                  {list.map((r) => (
                    <tr key={r.id} className="border-t border-ink-100 hover:bg-gold-50/30">
                      <td />
                      <td className="px-3 py-2">{r.name}{r.region && <span className="ml-2 text-[10px] font-semibold text-ink-400">{r.region === 'IN' ? 'INDIA' : 'SINGAPORE'}</span>}</td>
                      <td className="px-3 py-2 text-center"><input type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={busy} checked={W.repShows(r)} onChange={(e) => edit((w) => w.setReports([r], e.target.checked))} /></td>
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
        Every tick is for that page only (Delete on Quotes does not change Delete on Orders). Tick a module name to select / unselect all its pages, or the page name for all its boxes.
        “view only” = a report / balance screen. Hover a box to see the permission behind it. Sales app features are under <b>Mobile User Roles</b>.
      </p>
    </div>
  );
}

