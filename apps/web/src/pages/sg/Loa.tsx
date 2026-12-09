/**
 * LOA (authorisation letter) — on import, ask the carrier to release the consignment to our hauler.
 * Carriers and haulers are remembered and offered in the drop-down next time.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { supabase, errorMessage } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { dateFmt, isoDate } from '../../lib/format';
import { useActiveCompany, useCompanies } from '../../lib/company';
import { Empty, ErrorBox, Field, Loading, PageHeader, SearchInput, useToast } from '../../components/ui';
import { DEFAULT_BODY, containersOf, dmy } from './loaPdf';

function useParties() {
  return useQuery({
    queryKey: ['loa-parties'],
    queryFn: async () => ((await supabase.from('loa_parties').select('*').order('last_used', { ascending: false })).data ?? []) as Row[],
  });
}

// ---------------------------------------------------------------- list
export function LoaList() {
  const nav = useNavigate();
  const { companyId, company } = useActiveCompany();
  const [q, setQ] = useState('');
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['loa-letters', companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from('loa_letters').select('*').eq('company_id', companyId!).order('letter_date', { ascending: false }).order('id', { ascending: false }).limit(500);
      if (error) throw new Error(errorMessage(error));
      return data as Row[];
    },
  });
  const rows = data.filter((r) => !q || [r.doc_no, r.carrier, r.vessel_voyage, r.bl_no, r.container_no, r.hauler_name].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="LOA – Authorisation Letters" subtitle={`${company?.name ?? ''} · release of import containers to the hauler`}
        actions={<button className="btn-primary" onClick={() => nav('/sl/loa/new')}><Plus size={16} /> New LOA</button>} />
      <div className="card mb-4 p-4"><div className="max-w-sm"><SearchInput value={q} onChange={setQ} placeholder="Container, BL, vessel, carrier…" /></div></div>
      <ErrorBox error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? <Loading /> : !rows.length ? <Empty>No LOA letters yet.</Empty> : (
          <table className="table">
            <thead><tr><th>No</th><th>Date</th><th>Carrier</th><th>Vessel / Voyage</th><th>BL No</th><th>Container No</th><th>Hauler</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer" onClick={() => nav(`/sl/loa/${r.id}`)}>
                  <td className="font-medium text-ink-900">{r.doc_no}</td>
                  <td>{dateFmt(r.letter_date)}</td>
                  <td>{r.carrier}</td>
                  <td>{r.vessel_voyage}</td>
                  <td>{r.bl_no}</td>
                  <td>{containersOf(r.container_no).join(', ')}</td>
                  <td>{r.hauler_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- add / edit
const KEYS = ['letter_date', 'carrier', 'attn', 'subject', 'vessel_voyage', 'bl_no', 'container_no', 'hauler_name', 'hauler_uen', 'body'] as const;

export function LoaEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { companyId } = useActiveCompany();
  const parties = useParties();
  const carriers = (parties.data ?? []).filter((p) => p.kind === 'CARRIER');
  const haulers = (parties.data ?? []).filter((p) => p.kind === 'HAULER');
  const [h, setH] = useState<Row>({ letter_date: isoDate(), attn: 'Import department.', subject: 'AUTHORISATION LETTER', body: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: string, v: unknown) => setH((x) => ({ ...x, [k]: v }));

  const existing = useQuery({
    queryKey: ['loa-edit', id], enabled: !!id, gcTime: 0, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('loa_letters').select('*').eq('id', Number(id)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  useEffect(() => { if (existing.data) setH(existing.data); }, [existing.data]);
  // Last carrier / hauler used are the starting choice for a new letter
  useEffect(() => {
    if (id || !parties.data || h.carrier || h.hauler_name) return;
    setH((x) => ({ ...x, carrier: carriers[0]?.name ?? '', hauler_name: haulers[0]?.name ?? '', hauler_uen: haulers[0]?.uen ?? '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parties.data]);

  function pickHauler(name: string) {
    const p = haulers.find((x) => String(x.name).toUpperCase() === name.trim().toUpperCase());
    setH((x) => ({ ...x, hauler_name: name, hauler_uen: p ? p.uen ?? '' : x.hauler_uen }));
  }

  async function save() {
    setError(null);
    if (!String(h.carrier ?? '').trim()) return setError('Enter or pick the carrier');
    if (!String(h.vessel_voyage ?? '').trim()) return setError('Enter the vessel name and voyage no');
    if (!containersOf(h.container_no).length) return setError('Enter the container number');
    if (!String(h.hauler_name ?? '').trim()) return setError('Enter or pick the authorised hauler');
    setSaving(true);
    try {
      const rec: Row = {};
      for (const k of KEYS) rec[k] = typeof h[k] === 'string' ? (h[k] as string).trim() || null : h[k] ?? null;
      rec.container_no = containersOf(h.container_no).map((c) => c.toUpperCase()).join('\n');
      rec.vessel_voyage = String(h.vessel_voyage).trim().toUpperCase();
      rec.bl_no = rec.bl_no ? String(rec.bl_no).toUpperCase() : null;
      if (!id) rec.company_id = companyId;
      const q = id ? supabase.from('loa_letters').update(rec).eq('id', Number(id)).select('id').single() : supabase.from('loa_letters').insert(rec).select('id').single();
      const { data, error } = await q;
      if (error) throw new Error(errorMessage(error));
      for (const k of ['loa-letters', 'loa-parties']) qc.invalidateQueries({ queryKey: [k] });
      qc.invalidateQueries({ queryKey: ['loa', String(data.id)] });
      toast('ok', 'LOA saved');
      nav(`/sl/loa/${data.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (id && existing.isLoading) return <Loading />;
  const inp = (k: string, ph?: string, list?: string, onChange?: (v: string) => void) => (
    <input className="input" list={list} placeholder={ph} value={(h[k] as string) ?? ''} onChange={(e) => (onChange ? onChange(e.target.value) : set(k, e.target.value))} />
  );
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={id ? `Edit LOA ${h.doc_no ?? ''}` : 'New LOA – Authorisation Letter'} back={id ? `/sl/loa/${id}` : '/sl/loa'}
        actions={<><button className="btn-secondary" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></>} />
      <datalist id="loa-carriers">{carriers.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <datalist id="loa-haulers">{haulers.map((p) => <option key={p.id} value={p.name}>{p.uen ? `UEN ${p.uen}` : ''}</option>)}</datalist>
      <div className="space-y-5">
        <ErrorBox error={error} />
        <div className="card grid gap-4 p-5 md:grid-cols-2">
          <Field label="Date"><input type="date" className="input" value={(h.letter_date as string) ?? ''} onChange={(e) => set('letter_date', e.target.value)} /></Field>
          <Field label="Carrier (shipping line) *" hint="Type a new one or pick from the list — it is remembered">{inp('carrier', 'e.g. TI2 Container lines Pte Ltd.', 'loa-carriers')}</Field>
          <Field label="Attn">{inp('attn')}</Field>
          <Field label="RE">{inp('subject')}</Field>
        </div>
        <div className="card grid gap-4 p-5 md:grid-cols-2">
          <Field label="Vessel name & voyage no *" className="md:col-span-2">{inp('vessel_voyage', 'e.g. DING YUAN HUAN YU / V. 058E')}</Field>
          <Field label="BL no">{inp('bl_no', 'e.g. KATSIN11261290')}</Field>
          <Field label="Container no *" hint="More than one: one per line">
            <textarea className="input uppercase" rows={2} placeholder="e.g. OOLU1841750" value={(h.container_no as string) ?? ''} onChange={(e) => set('container_no', e.target.value)} />
          </Field>
        </div>
        <div className="card grid gap-4 p-5 md:grid-cols-2">
          <Field label="Authorised hauler *" hint="Type a new one or pick from the list — it is remembered">{inp('hauler_name', 'e.g. PALTRANS LOGISTICS PTE LTD', 'loa-haulers', pickHauler)}</Field>
          <Field label="Hauler UEN">{inp('hauler_uen', 'e.g. 201504769D')}</Field>
          <Field label="Letter text" className="md:col-span-2" hint="Empty = the standard sentence">
            <textarea className="input" rows={2} placeholder={DEFAULT_BODY} value={(h.body as string) ?? ''} onChange={(e) => set('body', e.target.value)} />
          </Field>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- view
export function LoaView() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: companies } = useCompanies();
  const [busy, setBusy] = useState<'' | 'pdf' | 'print'>('');
  const { data: loa, isLoading, error } = useQuery({
    queryKey: ['loa', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('loa_letters').select('*').eq('id', Number(id)).single();
      if (error) throw new Error(errorMessage(error));
      return data as Row;
    },
  });
  const co = (companies ?? []).find((c) => c.id === loa?.company_id);
  async function out(kind: 'pdf' | 'print') {
    if (!loa || !co) return;
    setBusy(kind);
    try {
      const m = await import('./loaPdf');
      await (kind === 'pdf' ? m.downloadLoa(loa, co) : m.printLoa(loa, co));
    } catch (e) { toast('err', `Could not make the PDF: ${(e as Error).message}`); } finally { setBusy(''); }
  }
  async function remove() {
    if (!loa || !confirm(`Delete LOA ${loa.doc_no}?`)) return;
    const { error } = await supabase.from('loa_letters').delete().eq('id', loa.id);
    if (error) return toast('err', errorMessage(error));
    qc.invalidateQueries({ queryKey: ['loa-letters'] });
    toast('ok', `${loa.doc_no} deleted`);
    nav('/sl/loa', { replace: true });
  }
  if (isLoading) return <Loading />;
  if (error || !loa) return <ErrorBox error={error ?? 'Not found'} />;
  const row = (k: string, v: unknown, bold = false) => (
    <div className="grid grid-cols-[200px_1fr] gap-3 py-1.5"><div className="text-sm font-semibold text-ink-600">{k}</div><div className={`whitespace-pre-wrap text-sm ${bold ? 'font-bold text-ink-900' : 'text-ink-800'}`}>{(v as string) || '—'}</div></div>
  );
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={`LOA ${loa.doc_no}`} subtitle={`${dmy(loa.letter_date)} · ${co?.name ?? ''}`} back="/sl/loa"
        actions={<>
          <button className="btn-ghost text-rose-600" onClick={remove}><Trash2 size={15} /> Delete</button>
          <button className="btn-secondary" disabled={!!busy || !co} onClick={() => out('print')}><Printer size={15} /> {busy === 'print' ? 'Preparing…' : 'Print'}</button>
          <button className="btn-secondary" disabled={!!busy || !co} onClick={() => out('pdf')}><FileDown size={15} /> {busy === 'pdf' ? 'Preparing…' : 'PDF'}</button>
          <Link className="btn-primary" to={`/sl/loa/${loa.id}/edit`}><Pencil size={15} /> Edit</Link>
        </>} />
      <div className="card divide-y divide-ink-100 p-5">
        {row('Carrier', loa.carrier, true)}
        {row('Attn', loa.attn)}
        {row('RE', loa.subject)}
        {row('Vessel name & voyage no', loa.vessel_voyage, true)}
        {row('BL no', loa.bl_no, true)}
        {row('Container no', containersOf(loa.container_no).join('\n'), true)}
        {row('Release to (hauler)', loa.hauler_name, true)}
        {row('Hauler UEN', loa.hauler_uen)}
        {row('Letter text', loa.body || DEFAULT_BODY)}
      </div>
    </div>
  );
}
