/** Category dropdown grouped as main category → sub categories (Groceries → Dall, Spices ...). */
import { useLookup, type Row } from '../lib/data';

export function useCategories() {
  const { data: raw = [] } = useLookup('categories', 'id, code, name, parent_id, sort_order');
  // display order set on the Category page (then name)
  const data = [...raw].sort((a, b) => (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9) || String(a.name).localeCompare(String(b.name)));
  const byId = new Map<number, Row>(data.map((c) => [c.id, c]));
  /** "Groceries › Dall" for a sub category, the name for a main one. */
  const path = (id: number | null | undefined) => {
    const c = id ? byId.get(id) : undefined;
    if (!c) return '';
    const p = c.parent_id ? byId.get(c.parent_id) : undefined;
    return p ? `${p.name} › ${c.name}` : c.name;
  };
  /** The category itself plus its sub categories (for filtering). */
  const withSubs = (id: number) => [id, ...data.filter((c) => c.parent_id === id).map((c) => c.id)];
  return { categories: data, path, withSubs };
}

/** Options grouped by main category. `allLabel` = text of the empty option; `pickMain` lets a main category be chosen. */
export function CategorySelect({ value, onChange, allLabel = 'All categories', pickMain = true, className = 'input' }: {
  value: string | number | null | undefined; onChange: (v: string) => void; allLabel?: string; pickMain?: boolean; className?: string;
}) {
  const { categories } = useCategories();
  const mains = categories.filter((c) => !c.parent_id);
  return (
    <select className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{allLabel}</option>
      {mains.map((m) => {
        const subs = categories.filter((s) => s.parent_id === m.id);
        if (!subs.length) return <option key={m.id} value={m.id}>{m.name}</option>;
        return (
          <optgroup key={m.id} label={m.name}>
            {pickMain && <option value={m.id}>{m.name} (all)</option>}
            {subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </optgroup>
        );
      })}
    </select>
  );
}
