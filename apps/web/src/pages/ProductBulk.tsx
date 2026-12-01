/**
 * Add many products to one category at once.
 * Pick category / sub-category + defaults, fill a grid (or paste from Excel), save all with one click.
 * Product codes are generated per category (e.g. BEV-0001) when left empty.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste, Plus, Save, Trash2 } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import { useLookup, type Row } from '../lib/data';
import { money } from '../lib/format';
import { ErrorBox, Field, PageHeader, useToast } from '../components/ui';

/** Next free product codes for a prefix, e.g. BEV-0007, BEV-0008 … */
export async function nextProductCodes(prefix: string, count: number): Promise<string[]> {
  const p = (prefix || 'P').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'P';
  const { data } = await supabase.from('products').select('code').ilike('code', `${p}-%`).limit(20000);
  let max = 0;
  const re = new RegExp(`^${p}-(\\d+)$`);
  for (const r of data ?? []) {
    const m = String(r.code).match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return Array.from({ length: count }, (_, i) => `${p}-${String(max + i + 1).padStart(4, '0')}`);
}

interface GridRow {
  code: string; name: string; barcode: string; uom_id: number | ''; pcs: string;
  cost: string; sell: string; wholesale: string; min: string;
}
// Column order for typing and for pasting from Excel.
const COLS: { key: keyof GridRow; label: string; width: string; num?: boolean }[] = [
  { key: 'code', label: 'Code (auto)', width: 'w-28' },
  { key: 'name', label: 'Product name *', width: 'min-w-56' },
  { key: 'barcode', label: 'Barcode', width: 'w-36' },
  { key: 'pcs', label: 'Pcs/Ctn', width: 'w-20', num: true },
  { key: 'cost', label: 'Cost', width: 'w-24', num: true },
  { key: 'sell', label: 'Retail', width: 'w-24', num: true },
  { key: 'wholesale', label: 'Wholesale', width: 'w-24', num: true },
  { key: 'min', label: 'Min stock', width: 'w-24', num: true },
];

export default function ProductBulk() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: categories = [] } = useLookup('categories', 'id, code, name, parent_id');
  const { data: brands = [] } = useLookup('brands');
  const { data: uoms = [] } = useLookup('uoms');
  const [catId, setCatId] = useState<number | ''>('');
  const [subId, setSubId] = useState<number | ''>('');
  const [brandId, setBrandId] = useState<number | ''>('');
  const [uomId, setUomId] = useState<number | ''>('');
  const [pcsDefault, setPcsDefault] = useState('1');
  const [taxable, setTaxable] = useState(true);
  const blank = (): GridRow => ({ code: '', name: '', barcode: '', uom_id: '', pcs: '', cost: '', sell: '', wholesale: '', min: '' });
  const [rows, setRows] = useState<GridRow[]>(() => Array.from({ length: 10 }, blank));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const mains = categories.filter((c) => !c.parent_id);
  const subs = categories.filter((c) => catId && c.parent_id === catId);
  const targetId = subId || catId;
  const target = categories.find((c) => c.id === targetId);

  // Products already in this category (to avoid adding twice).
  const { data: existing = [] } = useQuery({
    queryKey: ['cat-products', targetId],
    enabled: !!targetId,
    queryFn: async () => (await supabase.from('products').select('id, code, name, barcode, sell_price').eq('category_id', targetId as number).order('name').limit(1000)).data ?? [],
  });

  const filled = rows.filter((r) => r.name.trim());
  const setCell = (i: number, key: keyof GridRow, v: string | number) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [key]: v } : r)));

  /** Paste a block copied from Excel (tab-separated) starting at the cell that received the paste. */
  function onPaste(e: React.ClipboardEvent<HTMLInputElement>, row: number, col: number) {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text)) return; // normal single-value paste
    e.preventDefault();
    const lines = text.replace(/\r/g, '').split('\n').filter((l, i, a) => l.trim() || i < a.length - 1).filter((l) => l.length);
    setRows((rs) => {
      const next = [...rs];
      while (next.length < row + lines.length) next.push(blank());
      lines.forEach((line, li) => {
        const cells = line.split('\t');
        const r = { ...next[row + li] };
        cells.forEach((v, ci) => {
          const c = COLS[col + ci];
          if (!c) return;
          const val = v.trim();
          (r as Record<string, string | number>)[c.key] = c.num ? val.replace(/[^0-9.\-]/g, '') : val;
        });
        next[row + li] = r;
      });
      return next;
    });
    toast('ok', `Pasted ${lines.length} row(s)`);
  }

  async function save() {
    setError(null);
    if (!targetId || !target) return setError('Choose the category first');
    if (!filled.length) return setError('Enter at least one product name');
    const barcodes = filled.map((r) => r.barcode.trim()).filter(Boolean);
    const dup = barcodes.find((b, i) => barcodes.indexOf(b) !== i);
    if (dup) return setError(`Barcode ${dup} is entered twice`);
    setSaving(true);
    try {
      const prefixCat = categories.find((c) => c.id === catId) ?? target;
      const needCodes = filled.filter((r) => !r.code.trim()).length;
      const codes = needCodes ? await nextProductCodes(prefixCat.code, needCodes) : [];
      let k = 0;
      const payload = filled.map((r) => ({
        code: (r.code.trim() || codes[k++]).toUpperCase(),
        name: r.name.trim(),
        barcode: r.barcode.trim() || null,
        category_id: targetId,
        brand_id: brandId || null,
        uom_id: r.uom_id || uomId || null,
        pcs_per_carton: Number(r.pcs || pcsDefault) || 1,
        cost_price: Number(r.cost) || 0,
        sell_price: Number(r.sell) || 0,
        wholesale_price: Number(r.wholesale) || 0,
        min_stock: Number(r.min) || 0,
        taxable,
        track_stock: true,
        is_active: true,
      }));
      const { error: e } = await supabase.from('products').insert(payload);
      if (e) throw new Error(errorMessage(e).includes('already exists') ? 'A product code or barcode already exists. Check the codes / barcodes and try again.' : errorMessage(e));
      qc.invalidateQueries();
      toast('ok', `${payload.length} products added to ${target.name}`);
      setRows(Array.from({ length: 10 }, blank));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const preview = useMemo(() => (target ? `${(categories.find((c) => c.id === catId) ?? target).code}-0001…` : ''), [target, categories, catId]);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Add Products by Category"
        subtitle="Choose a category, then type or paste many products and save them together"
        back="/products"
        actions={<><button className="btn-secondary" onClick={() => nav('/products')}>Done</button><button className="btn-gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'Saving…' : `Save ${filled.length || ''} products`}</button></>}
      />
      <div className="space-y-4">
        <ErrorBox error={error} />
        <div className="card grid gap-4 p-5 md:grid-cols-6">
          <Field label="Category *">
            <select className="input" value={catId} onChange={(e) => { setCatId(e.target.value ? Number(e.target.value) : ''); setSubId(''); }}>
              <option value="">Select…</option>
              {mains.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Sub category">
            <select className="input" value={subId} onChange={(e) => setSubId(e.target.value ? Number(e.target.value) : '')} disabled={!subs.length}>
              <option value="">{subs.length ? '— none —' : 'No sub categories'}</option>
              {subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Brand (all rows)">
            <select className="input" value={brandId} onChange={(e) => setBrandId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">—</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Default UOM">
            <select className="input" value={uomId} onChange={(e) => setUomId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">—</option>
              {uoms.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
            </select>
          </Field>
          <Field label="Default Pcs/Ctn"><input className="input" inputMode="numeric" value={pcsDefault} onChange={(e) => setPcsDefault(e.target.value.replace(/[^0-9]/g, ''))} /></Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm"><input type="checkbox" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} /> Taxable (GST)</label>
          {target && <p className="text-xs text-ink-400 md:col-span-6">Adding to <b>{target.name}</b>{subId ? ` (in ${categories.find((c) => c.id === catId)?.name})` : ''}. Empty codes become <b>{preview}</b>. {existing.length} product(s) already in this category.</p>}
        </div>

        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 text-ink-500"><ClipboardPaste size={16} /> Tip: copy rows in Excel in this column order — <b>Code, Name, Barcode, Pcs/Ctn, Cost, Retail, Wholesale, Min stock</b> — click a cell and press <b>Ctrl+V</b>. (Leave Code empty to auto-number; start pasting in the Name column if you have no codes.)</span>
            <div className="flex gap-2">
              <button className="btn-secondary btn-sm" onClick={() => setRows((r) => [...r, blank()])}><Plus size={14} /> Row</button>
              <button className="btn-secondary btn-sm" onClick={() => setRows((r) => [...r, ...Array.from({ length: 10 }, blank)])}><Plus size={14} /> 10 rows</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-8">#</th>
                  {COLS.slice(0, 3).map((c) => <th key={c.key}>{c.label}</th>)}
                  <th>UOM</th>
                  {COLS.slice(3).map((c) => <th key={c.key} className="num">{c.label}</th>)}
                  <th className="num">Margin</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const margin = Number(r.sell) > 0 && Number(r.cost) > 0 ? ((Number(r.sell) - Number(r.cost)) / Number(r.sell)) * 100 : null;
                  const cell = (ci: number) => {
                    const c = COLS[ci];
                    return (
                      <td key={c.key} className="px-1 py-1">
                        <input
                          className={`input py-1.5 ${c.width} ${c.num ? 'num' : ''}`}
                          inputMode={c.num ? 'decimal' : undefined}
                          placeholder={c.key === 'code' ? 'auto' : c.key === 'pcs' ? pcsDefault : ''}
                          value={r[c.key] as string}
                          onChange={(e) => setCell(i, c.key, c.key === 'code' ? e.target.value.toUpperCase() : e.target.value)}
                          onPaste={(e) => onPaste(e, i, ci)}
                        />
                      </td>
                    );
                  };
                  return (
                    <tr key={i} className={r.name.trim() ? '' : 'opacity-70'}>
                      <td className="text-ink-400">{i + 1}</td>
                      {cell(0)}{cell(1)}{cell(2)}
                      <td className="px-1 py-1">
                        <select className="input w-24 py-1.5" value={r.uom_id} onChange={(e) => setCell(i, 'uom_id', e.target.value ? Number(e.target.value) : '')}>
                          <option value="">{uoms.find((u) => u.id === uomId)?.code ?? '—'}</option>
                          {uoms.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}
                        </select>
                      </td>
                      {cell(3)}{cell(4)}{cell(5)}{cell(6)}{cell(7)}
                      <td className={`num text-xs ${margin !== null && margin < 0 ? 'text-rose-600' : 'text-ink-500'}`}>{margin === null ? '' : `${margin.toFixed(0)}%`}</td>
                      <td><button className="btn-ghost p-1.5 text-ink-300 hover:text-rose-600" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blank()]))}><Trash2 size={15} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {existing.length > 0 && (
          <div className="card p-4">
            <div className="mb-2 text-sm font-semibold text-ink-900">Already in {target?.name} ({existing.length})</div>
            <div className="flex flex-wrap gap-2 text-xs">
              {existing.map((p: Row) => <span key={p.id} className="rounded-full bg-ink-50 px-2.5 py-1 text-ink-600">{p.code} · {p.name} · {money(p.sell_price)}</span>)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
