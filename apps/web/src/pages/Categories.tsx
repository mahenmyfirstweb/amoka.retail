/**
 * Category & Sub Category — two panels:
 * left = main categories (Beverages, Groceries …), right = the sub categories of the one you pick.
 * Add / rename / move / switch off / delete, with product counts. Use the ▲ ▼ arrows to set the order categories and sub categories show in the sales app, POS and lists. Codes are made automatically.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronRight, FolderOpen, Package, Pencil, Plus, Trash2, X, Check } from 'lucide-react';
import { errorMessage, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { type Row } from '../lib/data';
import { ErrorBox, Loading, PageHeader, useToast } from '../components/ui';

/** Code from a name: main "Personal Care" -> "PER"; sub of GRO "Spices" -> "GRO-SPI" (number added if taken). */
function makeCode(name: string, parentCode: string | null, taken: Set<string>) {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const base = `${parentCode ? `${parentCode.split('-')[0]}-` : ''}${letters.slice(0, 3) || 'CAT'}`;
  let code = base;
  for (let i = 2; taken.has(code); i++) code = `${base}${i}`;
  return code;
}

export default function Categories() {
  const toast = useToast();
  const nav = useNavigate();
  const { can } = useAuth();
  const editable = can('products');
  const [sel, setSel] = useState<number | null>(null);
  const [showOff, setShowOff] = useState(false);
  const [newMain, setNewMain] = useState('');
  const [newSub, setNewSub] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['categories-page'],
    queryFn: async () => {
      const [c, p] = await Promise.all([
        supabase.from('categories').select('id, code, name, parent_id, is_active, sort_order').order('sort_order', { nullsFirst: false }).order('name'),
        supabase.from('products').select('category_id').eq('is_active', true).limit(20000),
      ]);
      if (c.error) throw c.error;
      const count = new Map<number, number>();
      for (const r of p.data ?? []) if (r.category_id) count.set(r.category_id, (count.get(r.category_id) ?? 0) + 1);
      return { cats: (c.data ?? []) as Row[], count };
    },
  });
  const cats = useMemo(() => (data?.cats ?? []).filter((c) => showOff || c.is_active), [data, showOff]);
  const count = (id: number) => data?.count.get(id) ?? 0;
  const mains = cats.filter((c) => !c.parent_id);
  const subsOf = (id: number) => cats.filter((c) => c.parent_id === id);
  const total = (m: Row) => count(m.id) + subsOf(m.id).reduce((s, x) => s + count(x.id), 0);
  const main = mains.find((m) => m.id === sel) ?? mains[0] ?? null;
  const taken = new Set((data?.cats ?? []).map((c) => String(c.code).toUpperCase()));

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) { toast('err', errorMessage(error)); return false; }
    toast('ok', ok);
    await refetch();
    return true;
  }
  async function add(name: string, parent: Row | null) {
    const n = name.trim().toUpperCase();
    if (!n) return;
    if ((data?.cats ?? []).some((c) => c.name.toLowerCase() === n.toLowerCase() && (c.parent_id ?? null) === (parent?.id ?? null))) return toast('err', `"${n}" is already there`);
    const code = makeCode(n, parent?.code ?? null, taken);
    const done = await run(() => supabase.from('categories').insert({ code, name: n, parent_id: parent?.id ?? null, is_active: true, sort_order: Math.max(0, ...(data?.cats ?? []).filter((c) => (c.parent_id ?? null) === (parent?.id ?? null)).map((c) => Number(c.sort_order ?? 0))) + 10 }).select().single(), `${parent ? 'Sub category' : 'Category'} "${n}" added`);
    if (done) { if (parent) setNewSub(''); else setNewMain(''); }
  }
  async function rename(c: Row) {
    const n = editName.trim().toUpperCase();
    setEditId(null);
    if (!n || n === c.name) return;
    await run(() => supabase.from('categories').update({ name: n }).eq('id', c.id), 'Name changed');
  }
  const toggle = (c: Row) => run(() => supabase.from('categories').update({ is_active: !c.is_active }).eq('id', c.id), c.is_active ? `"${c.name}" switched off` : `"${c.name}" switched on`);
  /** Show earlier / later: renumber the level 10, 20, 30 … with this one swapped with its neighbour. */
  async function shift(c: Row, dir: -1 | 1) {
    const level = (data?.cats ?? []).filter((x) => (x.parent_id ?? null) === (c.parent_id ?? null));
    const i = level.findIndex((x) => x.id === c.id), j = i + dir;
    if (j < 0 || j >= level.length) return;
    [level[i], level[j]] = [level[j], level[i]];
    setBusy(true);
    const changes = level.map((x, k) => ({ id: x.id, n: (k + 1) * 10 })).filter((x, k) => Number(level[k].sort_order) !== x.n);
    for (const x of changes) {
      const { error } = await supabase.from('categories').update({ sort_order: x.n }).eq('id', x.id);
      if (error) { setBusy(false); toast('err', errorMessage(error)); return; }
    }
    setBusy(false);
    await refetch();
  }
  const move = (c: Row, parentId: number) => run(() => supabase.from('categories').update({ parent_id: parentId }).eq('id', c.id), `"${c.name}" moved`);
  async function remove(c: Row) {
    const n = count(c.id) + (c.parent_id ? 0 : subsOf(c.id).length);
    if (n) return toast('err', c.parent_id ? `"${c.name}" has ${count(c.id)} products — move them first, or switch it off` : `"${c.name}" still has sub categories or products`);
    if (!confirm(`Delete "${c.name}"?`)) return;
    if (await run(() => supabase.from('categories').delete().eq('id', c.id), `"${c.name}" deleted`) && c.id === main?.id) setSel(null);
  }

  const nameCell = (c: Row, big = false) => editId === c.id ? (
    <div className="flex flex-1 items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <input autoFocus className="input py-1" value={editName} onChange={(e) => setEditName(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === 'Enter') rename(c); if (e.key === 'Escape') setEditId(null); }} />
      <button className="btn-ghost p-1.5 text-emerald-600" onClick={() => rename(c)}><Check size={16} /></button>
      <button className="btn-ghost p-1.5" onClick={() => setEditId(null)}><X size={16} /></button>
    </div>
  ) : (
    <span className={`flex-1 truncate ${big ? 'font-semibold' : 'text-[15px] font-semibold tracking-wide'} ${c.is_active ? 'text-ink-900' : 'text-ink-400 line-through'}`}>{c.name}</span>
  );
  const tools = (c: Row) => editable && editId !== c.id && (
    <span className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      <button className="btn-ghost p-1 text-ink-400 hover:text-brand-700" title="Show earlier" disabled={busy} onClick={() => shift(c, -1)}><ArrowUp size={15} /></button>
      <button className="btn-ghost p-1 text-ink-400 hover:text-brand-700" title="Show later" disabled={busy} onClick={() => shift(c, 1)}><ArrowDown size={15} /></button>
      <button className="btn-ghost p-1.5 text-ink-400 hover:text-ink-700" title="Rename" onClick={() => { setEditId(c.id); setEditName(c.name); }}><Pencil size={14} /></button>
      <button className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${c.is_active ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-ink-50 text-ink-400 ring-ink-200'}`} title="Switch on / off" disabled={busy} onClick={() => toggle(c)}>{c.is_active ? 'Active' : 'Off'}</button>
      <button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" title="Delete" disabled={busy} onClick={() => remove(c)}><Trash2 size={14} /></button>
    </span>
  );

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const subs = main ? subsOf(main.id) : [];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Category & Sub Category" subtitle="Pick a main category on the left; its sub categories show on the right" />
      <label className="mb-3 flex items-center gap-2 text-xs text-ink-500"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> Show switched-off categories</label>
      <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {/* main categories */}
        <div className="card overflow-hidden">
          <div className="border-b border-ink-100 bg-ink-50/60 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink-500">Main categories ({mains.length})</div>
          <div className="divide-y divide-ink-100">
            {mains.map((m) => (
              <div key={m.id} onClick={() => setSel(m.id)} className={`flex cursor-pointer items-center gap-2 px-4 py-3 ${main?.id === m.id ? 'bg-gold-50 ring-1 ring-inset ring-gold-300' : 'hover:bg-ink-50/60'}`}>
                <FolderOpen size={18} className={main?.id === m.id ? 'text-gold-600' : 'text-ink-300'} />
                {nameCell(m, true)}
                <span className="shrink-0 text-xs text-ink-400">{subsOf(m.id).length} sub · {total(m)} products</span>
                {tools(m)}
                <ChevronRight size={16} className="shrink-0 text-ink-300" />
              </div>
            ))}
          </div>
          {editable && (
            <form className="flex gap-2 border-t border-ink-100 p-3" onSubmit={(e) => { e.preventDefault(); add(newMain, null); }}>
              <input className="input" placeholder="New main category name" value={newMain} onChange={(e) => setNewMain(e.target.value.toUpperCase())} />
              <button className="btn-primary shrink-0" disabled={busy || !newMain.trim()}><Plus size={16} /> Add</button>
            </form>
          )}
        </div>

        {/* sub categories */}
        <div className="card overflow-hidden">
          {!main ? <div className="p-6 text-sm text-ink-400">Add a main category first.</div> : (
            <>
              <div className="flex items-center justify-between bg-gradient-to-r from-brand-600 to-grape-500 px-5 py-4 text-white">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">Sub categories of</div>
                  <div className="font-display text-2xl leading-tight">{main.name}</div>
                  <div className="mt-0.5 text-xs text-white/80">{subs.length} sub categories · {total(main)} products</div>
                </div>
                <button className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/30 hover:bg-white/25" onClick={() => nav(`/products?category=${main.id}`)}>View all products</button>
              </div>
              {count(main.id) > 0 && (
                <div className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">{count(main.id)} products are directly under "{main.name}" without a sub category.</div>
              )}
              <div className="divide-y divide-ink-100">
                {subs.map((s, i) => (
                  <div key={s.id} className="flex items-center gap-3 px-5 py-3.5 even:bg-ink-50/40 hover:bg-gold-50/60">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">{i + 1}</span>
                    {nameCell(s)}
                    <button className="flex shrink-0 items-center gap-1 text-xs text-ink-500 hover:text-gold-700" title="View products" onClick={() => nav(`/products?category=${s.id}`)}><span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200"><Package size={13} /> {count(s.id)} products</span></button>
                    {editable && editId !== s.id && (
                      <select className="input w-36 shrink-0 py-1 text-xs" title="Move to another main category" value={s.parent_id} disabled={busy} onChange={(e) => move(s, Number(e.target.value))}>
                        {mains.map((m) => <option key={m.id} value={m.id}>{m.id === s.parent_id ? `In ${m.name}` : `Move to ${m.name}`}</option>)}
                      </select>
                    )}
                    {tools(s)}
                  </div>
                ))}
                {!subs.length && <div className="px-4 py-6 text-center text-sm text-ink-400">No sub categories yet</div>}
              </div>
              {editable && (
                <form className="flex gap-2 border-t border-ink-100 p-3" onSubmit={(e) => { e.preventDefault(); add(newSub, main); }}>
                  <input className="input" placeholder={`New sub category in ${main.name}`} value={newSub} onChange={(e) => setNewSub(e.target.value.toUpperCase())} />
                  <button className="btn-primary shrink-0" disabled={busy || !newSub.trim()}><Plus size={16} /> Add</button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-ink-500">Codes are made automatically. A category with products cannot be deleted — move its products or switch it off instead (switched-off categories are hidden everywhere).</p>
    </div>
  );
}
