/**
 * Carton sizes: every product in one list with its "pieces per carton". Type a number and it is saved.
 * Products with a carton size get CTN + PCS quantity entry in the sales app.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import { type Row } from '../lib/data';
import { ErrorBox, PageHeader, useToast } from '../components/ui';
import { CategorySelect, useCategories } from '../components/CategorySelect';

export default function CartonSizes() {
  const toast = useToast();
  const qc = useQueryClient();
  const { path, withSubs } = useCategories();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [only, setOnly] = useState<'all' | 'missing' | 'set'>('all');
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState<Record<number, boolean>>({});
  const [bulk, setBulk] = useState('');
  const [busy, setBusy] = useState(false);

  const { data = [], error, isLoading } = useQuery({
    queryKey: ['carton-sizes'],
    queryFn: async () => {
      const { data, error } = await supabase.from('products').select('id, code, name, category_id, pcs_per_carton, uom:uoms!uom_id(code)').eq('is_active', true).order('name').limit(5000);
      if (error) throw error;
      return data as Row[];
    },
  });

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const cats = cat ? withSubs(Number(cat)) : null;
    return data.filter((p) =>
      (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t)) &&
      (!cats || cats.includes(p.category_id)) &&
      (only === 'all' || (only === 'set' ? Number(p.pcs_per_carton) > 1 : !(Number(p.pcs_per_carton) > 1))));
  }, [data, q, cat, only, withSubs]);
  const setCount = data.filter((p) => Number(p.pcs_per_carton) > 1).length;

  async function save(p: Row) {
    const raw = draft[p.id];
    if (raw === undefined) return;
    const n = raw.trim() === '' ? 1 : Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1) { toast('err', 'Enter a whole number (1 = not sold by carton)'); return; }
    if (n === Number(p.pcs_per_carton)) return;
    const { error } = await supabase.from('products').update({ pcs_per_carton: n }).eq('id', p.id);
    if (error) { toast('err', errorMessage(error)); return; }
    qc.setQueryData<Row[]>(['carton-sizes'], (old) => (old ?? []).map((x) => (x.id === p.id ? { ...x, pcs_per_carton: n } : x)));
    setSaved((s) => ({ ...s, [p.id]: true }));
    setTimeout(() => setSaved((s) => ({ ...s, [p.id]: false })), 1500);
  }

  /** Give every product in the list (search / category / filter) the same carton size. */
  async function setAll() {
    const n = Math.floor(Number(bulk));
    if (!Number.isFinite(n) || n < 2) { toast('err', 'Enter the pieces per carton (2 or more)'); return; }
    const ids = list.map((p) => p.id as number);
    if (!ids.length || !confirm(`Set ${n} pieces per carton for the ${ids.length} products in the list?`)) return;
    setBusy(true);
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabase.from('products').update({ pcs_per_carton: n }).in('id', ids.slice(i, i + 200));
      if (error) { setBusy(false); toast('err', errorMessage(error)); return; }
    }
    setBusy(false);
    qc.setQueryData<Row[]>(['carton-sizes'], (old) => (old ?? []).map((x) => (ids.includes(x.id) ? { ...x, pcs_per_carton: n } : x)));
    setDraft({});
    setBulk('');
    toast('ok', `${ids.length} products now have ${n} pieces per carton`);
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Carton Sizes" subtitle={`${setCount} of ${data.length} products have a carton size · type the pieces per carton, it saves by itself`} />
      <div className="card mb-3 grid gap-3 p-4 md:grid-cols-3">
        <input className="input" placeholder="Search name / code" value={q} onChange={(e) => setQ(e.target.value)} />
        <CategorySelect value={cat} onChange={setCat} />
        <select className="input" value={only} onChange={(e) => setOnly(e.target.value as typeof only)}>
          <option value="all">All products</option>
          <option value="missing">Carton size missing</option>
          <option value="set">Carton size set</option>
        </select>
      </div>
      <div className="card mb-3 flex flex-wrap items-center gap-3 p-4 text-sm">
        <span className="text-ink-600">Same size for all <b>{list.length}</b> products in the list:</span>
        <input className="input w-24 py-1.5 text-right tabular-nums" inputMode="numeric" placeholder="e.g. 24" value={bulk} onChange={(e) => setBulk(e.target.value.replace(/[^0-9]/g, ''))} />
        <button className="btn-primary" disabled={busy || !bulk || !list.length} onClick={setAll}>{busy ? 'Saving…' : 'Set for all shown'}</button>
        <span className="text-xs text-ink-400">Tip: choose a category and "Carton size missing" first.</span>
      </div>
      {error ? <ErrorBox error={error} /> : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-ink-50 text-[11px] uppercase tracking-wider text-ink-500">
              <tr><th className="px-4 py-2 text-left">Product</th><th className="px-4 py-2 text-left">Unit</th><th className="w-44 px-4 py-2 text-left">Pieces per carton</th></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {isLoading && <tr><td colSpan={3} className="p-6 text-center text-ink-400">Loading…</td></tr>}
              {list.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2"><div className="font-medium text-ink-900">{p.name}</div><div className="text-xs text-ink-400">{p.code}{p.category_id ? ` · ${path(p.category_id)}` : ''}</div></td>
                  <td className="px-4 py-2 text-ink-500">{p.uom?.code ?? '—'}</td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <input
                        className="input w-24 py-1.5 text-right tabular-nums" inputMode="numeric"
                        value={draft[p.id] ?? (Number(p.pcs_per_carton) > 1 ? String(Number(p.pcs_per_carton)) : '')}
                        placeholder="—"
                        onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value.replace(/[^0-9]/g, '') }))}
                        onBlur={() => save(p)}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                      />
                      {saved[p.id] && <Check size={16} className="text-emerald-600" />}
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && !list.length && <tr><td colSpan={3} className="p-6 text-center text-ink-400">No products</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
