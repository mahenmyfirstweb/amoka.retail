import { useEffect, useState } from 'react';
import { CategorySelect } from '../components/CategorySelect';
import { useParams } from 'react-router';
import { Pencil, Plus } from 'lucide-react';
import { like, useLookup, useSave, useTable, type Row } from '../lib/data';
import { money } from '../lib/format';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Pager, SearchInput, useToast } from '../components/ui';
import { errorMessage, rpc, supabase } from '../lib/supabase';
import { usePageCan } from '../lib/pageCan';
import { STATES } from './gst/gstLib';
import { useQuery } from '@tanstack/react-query';

type FieldType = 'text' | 'number' | 'int' | 'bool' | 'textarea' | 'lookup' | 'currency' | 'salesman' | 'enum';
interface FieldDef {
  key: string;
  label: string;
  type?: FieldType;
  table?: string; // for lookup
  required?: boolean;
  options?: string[];
  upper?: boolean;
  span?: 2;
}
interface ColDef {
  key: string;
  label: string;
  render?: (r: Row) => React.ReactNode;
  num?: boolean;
}
interface MasterDef {
  title: string;
  singular: string;
  area: string;
  select?: string;
  search: string[];
  columns: ColDef[];
  fields: FieldDef[];
  idKey?: string; // currencies use code as key
  /** Separate permission to edit existing records (default: same as `area`). */
  editArea?: string;
  /** Delete through this function (p_id) when the user has `deleteArea`. */
  deleteFn?: string;
  deleteArea?: string;
  order?: string;
}

/** Code: made automatically when left empty (database). Currencies / India masters keep a typed code. */
const code: FieldDef = { key: 'code', label: 'Code (leave empty — made automatically)', upper: true };
const typedCode: FieldDef = { key: 'code', label: 'Code', required: true, upper: true };
const name: FieldDef = { key: 'name', label: 'Name', required: true, upper: true };
const active: FieldDef = { key: 'is_active', label: 'Active', type: 'bool' };
const simpleCols: ColDef[] = [
  { key: 'name', label: 'Name' },
  { key: 'code', label: 'Code' },
];
const simple = (title: string, singular: string, area = 'masters', extra: FieldDef[] = [], extraCols: ColDef[] = []): MasterDef => ({
  title,
  singular,
  area,
  search: ['code', 'name'],
  columns: [...simpleCols, ...extraCols],
  fields: [name, code, ...extra, active],
});

export const MASTERS: Record<string, MasterDef> = {
  locations: simple('Locations', 'Location', 'masters', [
    { key: 'address', label: 'Address', type: 'textarea', span: 2 },
    { key: 'phone', label: 'Phone' },
  ]),
  customer_groups: simple('Customer Groups', 'Customer Group', 'masters', [{ key: 'discount_pct', label: 'Discount %', type: 'number' }], [
    { key: 'discount_pct', label: 'Discount %', num: true },
  ]),
  terms: { ...simple('Day Terms', 'Day Term', 'masters',
    [{ key: 'days', label: 'Credit days (0 = Bill to Bill: one unpaid invoice at a time)', type: 'int' }],
    [{ key: 'days', label: 'Days', num: true, render: (r) => (r.days ? `${r.days} days` : 'Bill to Bill') }]), order: 'days' },
  currencies: {
    title: 'Currencies',
    singular: 'Currency',
    area: 'masters',
    idKey: 'code',
    search: ['code', 'name'],
    columns: [...simpleCols, { key: 'rate', label: 'Rate', num: true }],
    fields: [typedCode, name, { key: 'rate', label: 'Exchange rate (to base)', type: 'number' }, active],
  },
  banks: simple('Banks', 'Bank', 'masters', [
    { key: 'account_no', label: 'Account no.' },
    { key: 'branch', label: 'Branch' },
  ], [{ key: 'account_no', label: 'Account no.' }]),
  paymodes: {
    ...simple('Paymodes', 'Paymode', 'masters', [
      { key: 'is_cash', label: 'Is cash (goes into cash drawer)', type: 'bool' },
      { key: 'sort_order', label: 'Sort order', type: 'int' },
    ], [{ key: 'is_cash', label: 'Cash', render: (r) => (r.is_cash ? <Badge color="gold">Cash</Badge> : '') }]),
    order: 'sort_order',
  },
  taxes: simple('Taxes', 'Tax', 'masters', [{ key: 'rate', label: 'Rate %', type: 'number' }], [{ key: 'rate', label: 'Rate %', num: true }]),
  areas: simple('Areas', 'Area'),
  bins: {
    title: 'Bins',
    singular: 'Bin',
    area: 'stock',
    select: '*, location:locations(name)',
    search: ['code', 'name'],
    order: 'code',
    columns: [...simpleCols, { key: 'location', label: 'Location', render: (r) => r.location?.name }],
    fields: [{ key: 'location_id', label: 'Location', type: 'lookup', table: 'locations', required: true }, { key: 'name', label: 'Name', required: true, upper: true }, code, active],
  },
  categories: {
    ...simple('Categories & Sub Categories', 'Category', 'products', [
      { key: 'parent_id', label: 'Parent category (leave empty for main category)', type: 'lookup', table: 'categories', span: 2 },
    ]),
    select: '*, parent:categories!parent_id(name)',
    columns: [...simpleCols, { key: 'parent', label: 'Parent', render: (r) => r.parent?.name ?? <span className="text-ink-300">Main</span> }],
  },
  brands: simple('Brands', 'Brand', 'products'),
  india_suppliers: {
    title: 'Suppliers (India)', singular: 'Supplier', area: 'india_accounts', search: ['code', 'name', 'gstin'],
    columns: [...simpleCols, { key: 'gstin', label: 'GSTIN' }, { key: 'state', label: 'State' }, { key: 'phone', label: 'Phone' }],
    fields: [name, typedCode, { key: 'gstin', label: 'GSTIN (needed for ITC)', upper: true }, { key: 'state', label: 'State', type: 'enum', options: STATES, required: true },
      { key: 'address', label: 'Address', type: 'textarea', span: 2 }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, active],
  },
  india_customers: {
    title: 'Customers (India)', singular: 'Customer', area: 'india_accounts', search: ['code', 'name', 'gstin'],
    columns: [...simpleCols, { key: 'gstin', label: 'GSTIN' }, { key: 'state', label: 'State' }, { key: 'phone', label: 'Phone' }],
    fields: [name, typedCode, { key: 'gstin', label: 'GSTIN (empty = unregistered)', upper: true }, { key: 'state', label: 'State (place of supply)', type: 'enum', options: STATES, required: true },
      { key: 'address', label: 'Address', type: 'textarea', span: 2 }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, active],
  },
  india_bank_accounts: {
    title: 'Bank Accounts (India)', singular: 'Bank / cash account', area: 'india_accounts', search: ['name', 'account_no'],
    columns: [{ key: 'name', label: 'Name' }, { key: 'kind', label: 'Type' }, { key: 'account_no', label: 'Account no' }, { key: 'opening_balance', label: 'Opening balance', num: true }],
    fields: [{ key: 'name', label: 'Name (e.g. Axis Bank CA)', required: true }, { key: 'kind', label: 'Type', type: 'enum', options: ['BANK', 'CASH'], required: true },
      { key: 'account_no', label: 'Account no' }, { key: 'ifsc', label: 'IFSC' }, { key: 'opening_balance', label: 'Opening balance ₹', type: 'number' }, active],
  },
  india_items: {
    title: 'India Items',
    singular: 'Item',
    area: 'india_stock',
    search: ['code', 'name', 'hsn'],
    columns: [...simpleCols, { key: 'unit', label: 'Unit' }, { key: 'hsn', label: 'HSN' }, { key: 'gst_rate', label: 'GST %', num: true }, { key: 'min_stock', label: 'Min stock', num: true }],
    fields: [name, typedCode, { key: 'unit', label: 'Unit', type: 'enum', options: ['KG', 'PCS', 'CTN', 'BAG', 'BOX', 'LTR', 'NOS', 'PKT'], required: true }, { key: 'hsn', label: 'HSN code' }, { key: 'gst_rate', label: 'GST %', type: 'number' }, { key: 'min_stock', label: 'Minimum stock (alert)', type: 'number' }, active],
  },
  uoms: simple('Units of Measure', 'UOM', 'products'),
  accounts: {
    ...simple('Chart of Accounts', 'Account', 'vouchers', [
      { key: 'type', label: 'Type', type: 'enum', options: ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'], required: true },
      { key: 'parent_id', label: 'Parent account', type: 'lookup', table: 'accounts' },
    ], [{ key: 'type', label: 'Type', render: (r) => <Badge>{r.type}</Badge> }]),
    order: 'code',
  },
  vehicles: {
    title: 'Vehicles',
    singular: 'Vehicle',
    area: 'masters',
    select: '*, driver:profiles(full_name)',
    search: ['code', 'name'],
    order: 'code',
    columns: [
      { key: 'code', label: 'Vehicle no.' },
      { key: 'name', label: 'Model / description' },
      { key: 'fuel_type', label: 'Fuel', render: (r) => <Badge>{r.fuel_type}</Badge> },
      { key: 'driver', label: 'Driver / salesman', render: (r) => r.driver?.full_name },
    ],
    fields: [
      { key: 'code', label: 'Vehicle no. (e.g. GBA1234X)', required: true, upper: true },
      { key: 'name', label: 'Model / description', required: true },
      { key: 'fuel_type', label: 'Fuel type', type: 'enum', options: ['DIESEL', 'PETROL', 'ELECTRIC'], required: true },
      { key: 'assigned_to', label: 'Driver / salesman', type: 'salesman' },
      active,
    ],
  },
  customers: {
    title: 'Customers',
    singular: 'Customer',
    area: 'customers',
    editArea: 'customers_edit',
    deleteArea: 'customers_delete',
    deleteFn: 'delete_customer',
    select: '*, group:customer_groups(name), area:areas(name), salesman:profiles(full_name), term:terms(name)',
    search: ['code', 'name', 'phone', 'email', 'created_by_name'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'code', label: 'Code' },
      { key: 'phone', label: 'Phone' },
      { key: 'group', label: 'Group', render: (r) => r.group?.name },
      { key: 'area', label: 'Area', render: (r) => r.area?.name },
      { key: 'salesman', label: 'Salesman', render: (r) => r.salesman?.full_name },
      { key: 'created_by_name', label: 'Created by', render: (r) => (r.created_by_name ? `${r.created_by_name} · ${new Date(r.created_at).toLocaleDateString('en-SG')}` : '—') },
      { key: 'term', label: 'Day terms', render: (r) => r.term?.name ?? (r.terms_days ? `${r.terms_days} days` : 'BILL TO BILL') },
      { key: 'credit_limit', label: 'Credit limit', num: true, render: (r) => (Number(r.credit_limit) ? money(r.credit_limit) : 'No limit') },
    ],
    fields: [
      { ...name, label: 'Customer / shop name', upper: true },
      code,
      { key: 'contact_person', label: 'Contact person', required: true },
      { key: 'phone', label: 'Phone', required: true },
      { key: 'email', label: 'Email' },
      { key: 'tax_reg_no', label: 'GST / UEN no.' },
      { key: 'address', label: 'Billing address', type: 'textarea', span: 2, required: true },
      { key: 'postal_code', label: 'Postal code', required: true },
      { key: 'delivery_address', label: 'Delivery address', type: 'textarea', span: 2 },
      { key: 'group_id', label: 'Customer group', type: 'lookup', table: 'customer_groups' },
      { key: 'area_id', label: 'Area', type: 'lookup', table: 'areas' },
      { key: 'salesman_id', label: 'Salesman', type: 'salesman' },
      { key: 'currency_code', label: 'Currency', type: 'currency' },
      { key: 'term_id', label: 'Day terms (Bill to Bill / 7 / 14 / 30 … days)', type: 'lookup', table: 'terms', required: true },
      { key: 'credit_limit', label: 'Credit limit $ (amount — 0 = no limit)', type: 'number' },
      active,
    ],
  },
  suppliers: {
    title: 'Suppliers',
    singular: 'Supplier',
    area: 'suppliers',
    search: ['code', 'name', 'phone', 'email'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'code', label: 'Code' },
      { key: 'contact_person', label: 'Contact' },
      { key: 'phone', label: 'Phone' },
      { key: 'terms_days', label: 'Terms', num: true, render: (r) => (r.terms_days ? `${r.terms_days} d` : 'COD') },
    ],
    fields: [
      name,
      code,
      { key: 'contact_person', label: 'Contact person' },
      { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' },
      { key: 'tax_reg_no', label: 'GST / UEN no.' },
      { key: 'address', label: 'Address', type: 'textarea', span: 2 },
      { key: 'currency_code', label: 'Currency', type: 'currency' },
      { key: 'terms_days', label: 'Credit terms in days (0 = cash / bill to bill)', type: 'int' },
      active,
    ],
  },
};

function LookupSelect({ table, value, onChange, exclude }: { table: string; value: unknown; onChange: (v: number | null) => void; exclude?: number }) {
  const { data } = useLookup(table);
  return (
    <select className="input" value={(value as number) ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">—</option>
      {data?.filter((o) => o.id !== exclude).map((o) => (
        <option key={o.id} value={o.id}>
          {o.code ? `${o.code} · ` : ''}
          {o.name}
        </option>
      ))}
    </select>
  );
}

function SalesmanSelect({ value, onChange }: { value: unknown; onChange: (v: string | null) => void }) {
  const { data } = useQuery({
    queryKey: ['salesmen'],
    queryFn: async () => (await supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name')).data ?? [],
  });
  return (
    <select className="input" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">—</option>
      {data?.map((o) => (
        <option key={o.id} value={o.id}>
          {o.full_name}
        </option>
      ))}
    </select>
  );
}

function CurrencySelect({ value, onChange }: { value: unknown; onChange: (v: string | null) => void }) {
  const { data } = useQuery({
    queryKey: ['currencies'],
    queryFn: async () => (await supabase.from('currencies').select('code, name').eq('is_active', true).order('code')).data ?? [],
  });
  return (
    <select className="input" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">—</option>
      {data?.map((o) => (
        <option key={o.code} value={o.code}>
          {o.code} · {o.name}
        </option>
      ))}
    </select>
  );
}

export function RecordForm({ fields, value, onChange, selfId }: { fields: FieldDef[]; value: Row; onChange: (v: Row) => void; selfId?: number }) {
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map((f) => {
        const v = value[f.key];
        const cls = f.span === 2 || f.type === 'textarea' ? 'sm:col-span-2' : '';
        if (f.type === 'bool')
          return (
            <label key={f.key} className={`flex items-center gap-2 pt-1 text-sm font-medium sm:col-span-2 ${cls}`}>
              <input type="checkbox" className="h-4 w-4 accent-ink-900" checked={!!v} onChange={(e) => set(f.key, e.target.checked)} />
              {f.label}
            </label>
          );
        let input: React.ReactNode;
        switch (f.type) {
          case 'textarea':
            input = <textarea className="input" rows={2} value={v ?? ''} required={f.required} onChange={(e) => set(f.key, f.upper ? e.target.value.toUpperCase() : e.target.value)} />;
            break;
          case 'number':
          case 'int':
            input = (
              <input
                className="input"
                type="number"
                step={f.type === 'int' ? 1 : 'any'}
                value={v ?? ''}
                onChange={(e) => set(f.key, e.target.value === '' ? null : Number(e.target.value))}
              />
            );
            break;
          case 'lookup':
            input = f.table === 'categories' && f.key !== 'parent_id'
              ? <CategorySelect allLabel="—" value={v as number} onChange={(x) => set(f.key, x ? Number(x) : null)} />
              : <LookupSelect table={f.table!} value={v} onChange={(x) => set(f.key, x)} exclude={selfId} />;
            break;
          case 'salesman':
            input = <SalesmanSelect value={v} onChange={(x) => set(f.key, x)} />;
            break;
          case 'currency':
            input = <CurrencySelect value={v} onChange={(x) => set(f.key, x)} />;
            break;
          case 'enum':
            input = (
              <select className="input" value={v ?? ''} onChange={(e) => set(f.key, e.target.value)}>
                <option value="">—</option>
                {f.options!.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            );
            break;
          default:
            input = (
              <input
                className="input"
                value={v ?? ''}
                required={f.required}
                onChange={(e) => set(f.key, f.upper ? e.target.value.toUpperCase() : e.target.value)}
              />
            );
        }
        return (
          <Field key={f.key} label={f.label + (f.required ? ' *' : '')} className={cls}>
            {input}
          </Field>
        );
      })}
    </div>
  );
}

const PAGE = 50;

export default function MasterPage() {
  const { entity = '' } = useParams();
  const def = MASTERS[entity];
  const { canDo } = usePageCan(`/m/${entity}`);
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const save = useSave(entity);
  const idKey = def?.idKey ?? 'id';

  useEffect(() => {
    setPage(1);
    setSearch('');
    setShowInactive(false);
  }, [entity]);
  const hasActive = !!def?.fields.some((f) => f.key === 'is_active');

  const list = useTable(def ? entity : null, {
    select: def?.select,
    key: [search, page, showInactive && hasActive],
    build: (q) => {
      if (hasActive && !showInactive) q = q.eq('is_active', true);
      if (search) q = q.or(def.search.map((s) => `${s}.ilike.${like(search)}`).join(','));
      return q.order(def.order ?? 'name').range((page - 1) * PAGE, page * PAGE - 1);
    },
  });

  if (!def) return <ErrorBox error={`Unknown master: ${entity}`} />;
  // permission + the page's own Add / Edit / Delete ticks (User Roles)
  const editable = canDo('add', def.area);
  const canEdit = canDo('edit', def.editArea ?? def.area);
  const canDelete = canDo('delete', def.deleteArea ?? def.editArea ?? def.area);

  async function remove() {
    if (!editing) return;
    if (!confirm(`Delete ${def.singular.toLowerCase()} "${editing.name ?? editing.code}"? This cannot be undone.`)) return;
    try {
      if (def.deleteFn) await rpc(def.deleteFn, { p_id: editing.id });
      else {
        const { error } = await supabase.from(entity).delete().eq(idKey, editing[idKey]);
        if (error) throw new Error(error.code === '23503' ? `This ${def.singular.toLowerCase()} is used in other records — switch it to inactive instead` : errorMessage(error));
      }
      toast('ok', `${def.singular} deleted`);
      setEditing(null);
      list.refetch();
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const row: Row = {};
    for (const f of def.fields) {
      let v = editing[f.key];
      if (typeof v === 'string') v = v.trim() || null;
      if (typeof v === 'string' && f.upper) v = v.toUpperCase();
      if (f.required && (v === null || v === undefined) && f.type !== 'number' && f.type !== 'int' && f.type !== 'bool') {
        toast('err', `Enter ${f.label.replace(/\s*\(.*\)$/, '').toLowerCase()}`);
        return;
      }
      if ((f.type === 'number' || f.type === 'int') && v === null) v = 0;
      if (f.type === 'bool') v = !!v;
      row[f.key] = v;
    }
    if (idKey === 'id' && editing.id) row.id = editing.id;
    try {
      if (idKey !== 'id' && editing.__existing) {
        const { error } = await supabase.from(entity).update(row).eq(idKey, editing[idKey]);
        if (error) throw error;
        list.refetch();
      } else {
        await save.mutateAsync(row);
      }
      toast('ok', `${def.singular} saved`);
      setEditing(null);
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  const narrow = def.columns.length <= 4;
  return (
    <div className={narrow ? 'mx-auto max-w-4xl' : ''}>
      <PageHeader
        title={def.title}
        subtitle={`${list.data?.count ?? 0} records`}
        actions={
          editable && (
            <button className="btn-primary" onClick={() => setEditing({ is_active: true })}>
              <Plus size={16} /> New {def.singular}
            </button>
          )
        }
      />
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-ink-100 px-3 py-2.5">
          <div className="w-full max-w-xs">
            <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} />
          </div>
          {hasActive && <label className="flex items-center gap-2 text-xs text-ink-500"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={showInactive} onChange={(e) => { setShowInactive(e.target.checked); setPage(1); }} /> Show inactive</label>}
        </div>
        {list.isLoading ? (
          <Loading />
        ) : list.error ? (
          <div className="p-4"><ErrorBox error={list.error} /></div>
        ) : !list.data?.items.length ? (
          <Empty />
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  {def.columns.map((c) => (
                    <th key={c.key} className={c.num ? 'num w-32' : c.key === 'code' ? 'w-28' : ''}>{c.label}</th>
                  ))}
                  <th className="w-24">Status</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((r) => (
                  <tr key={r[idKey]} className="cursor-pointer" onClick={() => (canEdit || canDelete) && setEditing({ ...r, __existing: true })}>
                    {def.columns.map((c) => (
                      <td key={c.key} className={c.num ? 'num' : c.key === 'name' ? 'font-medium text-ink-900' : c.key === 'code' ? 'text-ink-500' : ''}>
                        {c.render ? c.render(r) : r[c.key]}
                      </td>
                    ))}
                    <td>{r.is_active ? <Badge color="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                    <td className="w-10 text-ink-300">{canEdit && <Pencil size={14} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} pageSize={PAGE} count={list.data?.count ?? 0} onPage={setPage} />
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.__existing ? `Edit ${def.singular}` : `New ${def.singular}`}
        size={def.fields.length > 8 ? 'lg' : 'md'}
        footer={
          <>
            {editing?.__existing && canDelete && <button className="btn-ghost mr-auto text-rose-600" onClick={remove}>Delete</button>}
            <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            {(!editing?.__existing || canEdit) && <button className="btn-primary" form="master-form" disabled={save.isPending}>Save</button>}
          </>
        }
      >
        {editing && (
          <form id="master-form" onSubmit={submit}>
            <fieldset disabled={!!editing.__existing && !canEdit}>
            <RecordForm
              fields={idKey !== 'id' && editing.__existing ? def.fields.map((f) => (f.key === idKey ? { ...f, type: 'text' } : f)) : def.fields}
              value={editing}
              onChange={setEditing}
              selfId={editing.id}
            />
            </fieldset>
          </form>
        )}
      </Modal>
    </div>
  );
}
