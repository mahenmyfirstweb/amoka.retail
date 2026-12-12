/**
 * GST e-way bill — direct generation through Masters India (GSP) via the Supabase Edge Function "ewaybill".
 *  - EwbSettings: connection page (Utility → e-Way Bills), like Zoho Books.
 *  - EwbPanel: Generate / Update vehicle (Part-B) / Cancel / Print on the export invoice.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, ExternalLink, Loader2, PlugZap, Printer, Send, Truck, XCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Row } from '../lib/data';
import { dateFmt, dateTimeFmt } from '../lib/format';
import { Badge, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';
import { useAuth } from '../lib/auth';
import { buildEwayBillJson, downloadEwayBillJson } from './ewayBillJson';

/** Call the Edge Function; throws with the readable error message. */
export async function ewb(body: Row): Promise<Row> {
  const { data, error } = await supabase.functions.invoke('ewaybill', { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx) msg = (await ctx.json())?.error ?? msg;
    } catch { /* keep message */ }
    if (/Failed to send a request|not found|404/i.test(msg)) msg = 'The e-way bill server function is not installed yet (Supabase → Edge Functions → ewaybill).';
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data as Row;
}

// ---------------------------------------------------------------------------------------------
// Connection page
// ---------------------------------------------------------------------------------------------
export function EwbSettings() {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useAuth();
  const status = useQuery({ queryKey: ['ewb-status'], queryFn: async () => (await ewb({ action: 'status' })).settings as Row | null, retry: false });
  const [edit, setEdit] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = status.data;

  async function run(body: Row, done: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await ewb(body);
      qc.setQueryData(['ewb-status'], r.settings);
      if (r.settings?.connected || body.action === 'disable') { toast('ok', done); setEdit(null); }
      else setError(r.settings?.last_error || 'Could not connect');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="e-Way Bills"
        subtitle="Connect amoka.retail with the GST e-way bill portal through Masters India (GST Suvidha Provider)"
        actions={can('settings') && s?.enabled ? <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'disable' }, 'E-way bill connection disabled')}>Disable</button> : undefined}
      />
      <ErrorBox error={error || (status.error as Error | null)?.message} />

      <div className="card mb-5 overflow-hidden">
        <div className="border-b border-ink-100 px-5 py-4 text-sm font-semibold text-ink-900">e-Way Bill Connection Status</div>
        {status.isLoading ? <Loading /> : (
          <table className="table">
            <thead><tr><th>GSTIN</th><th>Username</th><th>Environment</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              <tr>
                <td className="font-medium">{s?.gstin || '—'}</td>
                <td>{s?.auth_mode === 'api_key' ? 'API key' : s?.username || '—'}</td>
                <td>{s ? (s.environment === 'production' ? <Badge color="green">Production (live)</Badge> : <Badge color="gold">Sandbox (test)</Badge>) : '—'}</td>
                <td>
                  {s?.enabled && s.connected
                    ? <span className="inline-flex items-center gap-1.5 text-emerald-700"><CheckCircle2 size={16} /> Connected</span>
                    : s?.enabled ? <span className="inline-flex items-center gap-1.5 text-rose-600"><XCircle size={16} /> Not connected</span>
                      : <span className="text-ink-400">Not set up</span>}
                  {s?.checked_at && <div className="text-[11px] text-ink-400">checked {dateTimeFmt(s.checked_at)}</div>}
                </td>
                <td className="text-right">
                  {can('settings') && (
                    <div className="flex justify-end gap-2">
                      {s?.enabled && <button className="btn-secondary btn-sm" disabled={busy} onClick={() => run({ action: 'test' }, 'Connected')}><PlugZap size={14} /> Test</button>}
                      <button className="btn-primary btn-sm" onClick={() => setEdit({ environment: 'sandbox', api_url: 'https://sandb-api.mastersindia.co', auth_mode: 'password', ...s, password: '', api_key: '' })}>
                        {s?.enabled ? 'Configure' : 'Connect'}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
              {s?.last_error && !s.connected && <tr><td colSpan={5} className="text-xs text-rose-600">{s.last_error}</td></tr>}
            </tbody>
          </table>
        )}
      </div>

      <div className="card p-5 text-sm text-ink-600">
        <div className="mb-2 font-semibold text-ink-900">How to connect</div>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sign up for the Masters India e-way bill API. You get a <b>sandbox</b> (test) login and later a <b>production</b> login / API key, and the API address.</li>
          <li>On <b>ewaybillgst.gov.in → Registration → For GSP</b>, choose <b>Masters India</b> and create the API username / password for your GSTIN, then add them in your Masters India account (as Masters India instructs).</li>
          <li>Click <b>Connect</b> here, enter the GSTIN and your Masters India login (or API key), and save. The status turns <b>Connected</b>.</li>
          <li>Test with the sandbox first; then switch Environment to <b>Production</b> with the live API address and login.</li>
          <li>On any export invoice → <b>E-way Bill Invoice</b> tab → <b>Generate e-way bill</b>.</li>
        </ol>
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Connect to Masters India"
        footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn-gold" disabled={busy} onClick={() => run({ action: 'save_settings', settings: edit }, 'Connected to the e-way bill portal')}>{busy ? <Loader2 size={15} className="animate-spin" /> : null} Save & connect</button></>}>
        {edit && (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Environment">
              <select className="input" value={edit.environment} onChange={(e) => setEdit({ ...edit, environment: e.target.value, api_url: e.target.value === 'sandbox' ? 'https://sandb-api.mastersindia.co' : !edit.api_url || /sandb/.test(edit.api_url) ? 'https://prod-api.mastersindia.co' : edit.api_url })}>
                <option value="sandbox">Sandbox (test)</option><option value="production">Production (live)</option>
              </select>
            </Field>
            <Field label="API address" hint="Given by Masters India"><input className="input" value={edit.api_url ?? ''} onChange={(e) => setEdit({ ...edit, api_url: e.target.value })} /></Field>
            <Field label="GSTIN"><input className="input uppercase" value={edit.gstin ?? ''} placeholder="33BDYPN5124Q1ZQ" onChange={(e) => setEdit({ ...edit, gstin: e.target.value.toUpperCase() })} /></Field>
            <Field label="Login with">
              <select className="input" value={edit.auth_mode} onChange={(e) => setEdit({ ...edit, auth_mode: e.target.value })}>
                <option value="password">Masters India username & password</option><option value="api_key">API key</option>
              </select>
            </Field>
            {edit.auth_mode === 'api_key' ? (
              <Field label="API key" hint={edit.has_api_key ? 'Leave empty to keep the saved key' : undefined} className="md:col-span-2">
                <input className="input" type="password" autoComplete="off" value={edit.api_key ?? ''} onChange={(e) => setEdit({ ...edit, api_key: e.target.value })} />
              </Field>
            ) : (
              <>
                <Field label="Username"><input className="input" autoComplete="off" value={edit.username ?? ''} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></Field>
                <Field label="Password" hint={edit.has_password ? 'Leave empty to keep the saved password' : undefined}>
                  <input className="input" type="password" autoComplete="new-password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
                </Field>
              </>
            )}
            <p className="text-xs text-ink-400 md:col-span-2">The password / key is kept only on the server (Supabase). It is never sent back to the browser.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Panel on the export invoice
// ---------------------------------------------------------------------------------------------
const CANCEL_REASONS = ['Duplicate', 'Order Cancelled', 'Data Entry mistake', 'Others'];
const VEHICLE_REASONS = ['Due to Break Down', 'Due to Transhipment', 'First Time', 'Others'];

export function EwbPanel({ inv }: { inv: Row }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [cancel, setCancel] = useState<Row | null>(null);
  const [vehicle, setVehicle] = useState<Row | null>(null);
  const active = inv.ewb_no && inv.ewb_status !== 'CANCELLED';
  const refresh = () => { qc.invalidateQueries({ queryKey: ['export-invoice'] }); qc.invalidateQueries({ queryKey: ['export-invoices'] }); };

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setErrors([]);
    try {
      await fn();
      toast('ok', done);
      refresh();
      return true;
    } catch (e) {
      setErrors([(e as Error).message]);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function generate() {
    const { json, errors: errs } = buildEwayBillJson(inv);
    if (!json) return setErrors(errs);
    if (!confirm(`Generate the e-way bill for ${inv.invoice_no} now? This is sent to the GST portal.`)) return;
    await act(() => ewb({ action: 'generate', invoice_id: inv.id, bill: (json as Row).billLists[0] }), 'E-way bill generated');
  }
  const within24h = inv.ewb_date && Date.now() - new Date(`${inv.ewb_date}T00:00:00`).getTime() < 48 * 3600_000;

  return (
    <div className="no-print mb-4 rounded-2xl bg-white p-4 ring-1 ring-ink-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Truck size={20} className="text-gold-600" />
          <div>
            <div className="text-sm font-semibold text-ink-900">GST e-way bill</div>
            {inv.ewb_no ? (
              <div className="text-sm text-ink-600">
                <b className="text-ink-900">{inv.ewb_no}</b> · {dateFmt(inv.ewb_date)} · valid upto <b>{dateFmt(inv.ewb_valid_upto)}</b>
                {inv.vehicle_no && <> · {inv.vehicle_no}</>}{' '}
                {inv.ewb_status === 'CANCELLED' ? <Badge color="red">Cancelled</Badge> : <Badge color="green">Active</Badge>}
              </div>
            ) : <div className="text-xs text-ink-400">Not generated yet</div>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!active && <button className="btn-gold" disabled={busy} onClick={generate}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Generate e-way bill</button>}
          {active && inv.ewb_pdf_url && <a className="btn-secondary" href={inv.ewb_pdf_url} target="_blank" rel="noreferrer"><Printer size={15} /> Print EWB <ExternalLink size={12} /></a>}
          {active && <button className="btn-secondary" disabled={busy} onClick={() => setVehicle({ vehicle_no: '', reason: VEHICLE_REASONS[0], remark: '', place: inv.ew_loading ?? '', trans_doc_no: '', trans_doc_date: '' })}><Truck size={15} /> Update vehicle</button>}
          {active && within24h && <button className="btn-ghost text-rose-600" disabled={busy} onClick={() => setCancel({ reason: CANCEL_REASONS[1], remark: '' })}><Ban size={15} /> Cancel EWB</button>}
          <button className="btn-ghost text-xs" title="File for the portal's Generate Bulk (no API)" onClick={() => setErrors(downloadEwayBillJson(inv))}>JSON file</button>
        </div>
      </div>
      {errors.length > 0 && (
        <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-rose-200">
          <ul className="list-disc space-y-0.5 pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      <Modal open={!!cancel} onClose={() => setCancel(null)} title={`Cancel e-way bill ${inv.ewb_no ?? ''}`}
        footer={<><button className="btn-secondary" onClick={() => setCancel(null)}>Close</button><button className="btn-primary bg-rose-600" disabled={busy} onClick={async () => { if (await act(() => ewb({ action: 'cancel', invoice_id: inv.id, ...cancel }), 'E-way bill cancelled')) setCancel(null); }}>Cancel e-way bill</button></>}>
        {cancel && (
          <div className="grid gap-4">
            <p className="text-sm text-ink-500">An e-way bill can be cancelled only within 24 hours of generating it, and only if it has not been verified on the road.</p>
            <Field label="Reason"><select className="input" value={cancel.reason} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })}>{CANCEL_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <Field label="Remark"><input className="input" value={cancel.remark} onChange={(e) => setCancel({ ...cancel, remark: e.target.value })} /></Field>
          </div>
        )}
      </Modal>

      <Modal open={!!vehicle} onClose={() => setVehicle(null)} title={`Update vehicle (Part-B) · ${inv.ewb_no ?? ''}`}
        footer={<><button className="btn-secondary" onClick={() => setVehicle(null)}>Close</button><button className="btn-gold" disabled={busy} onClick={async () => { if (await act(() => ewb({ action: 'update_vehicle', invoice_id: inv.id, mode: inv.trans_mode || 1, ...vehicle }), 'Vehicle updated')) setVehicle(null); }}>Update vehicle</button></>}>
        {vehicle && (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="New vehicle no"><input className="input uppercase" value={vehicle.vehicle_no} placeholder="TN59AB1234" onChange={(e) => setVehicle({ ...vehicle, vehicle_no: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /></Field>
            <Field label="Reason"><select className="input" value={vehicle.reason} onChange={(e) => setVehicle({ ...vehicle, reason: e.target.value })}>{VEHICLE_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <Field label="From place (where the vehicle changes)"><input className="input" value={vehicle.place} onChange={(e) => setVehicle({ ...vehicle, place: e.target.value })} /></Field>
            <Field label="Remark"><input className="input" value={vehicle.remark} onChange={(e) => setVehicle({ ...vehicle, remark: e.target.value })} /></Field>
            <Field label="Transport doc no (optional)"><input className="input" value={vehicle.trans_doc_no} onChange={(e) => setVehicle({ ...vehicle, trans_doc_no: e.target.value })} /></Field>
            <Field label="Transport doc date (dd/mm/yyyy)"><input className="input" value={vehicle.trans_doc_date} placeholder="03/12/2026" onChange={(e) => setVehicle({ ...vehicle, trans_doc_date: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
