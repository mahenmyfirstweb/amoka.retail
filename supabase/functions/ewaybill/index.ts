// =====================================================================
// amoka.retail — Edge Function "ewaybill"
// Generates / cancels / updates (Part-B) GST e-way bills through Masters India (GSP).
// Credentials live in table ewb_settings (service role only). Called from the web portal with
// supabase.functions.invoke('ewaybill', { body: { action, ... } }).
//
// Actions
//   status                       -> connection info (no password)
//   save_settings  {settings}    -> admin only ("settings" permission); then tests the login
//   test                         -> log in again, update status
//   disable                      -> turn off and forget the token
//   generate       {invoice_id, bill}            bill = NIC e-way bill JSON (billLists[0]) built by the portal
//   cancel         {invoice_id, reason, remark}
//   update_vehicle {invoice_id, vehicle_no, reason, remark, place, state_code, mode, trans_doc_no, trans_doc_date}
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const STATES: Record<number, string> = {
  1: 'JAMMU AND KASHMIR', 2: 'HIMACHAL PRADESH', 3: 'PUNJAB', 4: 'CHANDIGARH', 5: 'UTTARAKHAND', 6: 'HARYANA', 7: 'DELHI',
  8: 'RAJASTHAN', 9: 'UTTAR PRADESH', 10: 'BIHAR', 11: 'SIKKIM', 12: 'ARUNACHAL PRADESH', 13: 'NAGALAND', 14: 'MANIPUR',
  15: 'MIZORAM', 16: 'TRIPURA', 17: 'MEGHALAYA', 18: 'ASSAM', 19: 'WEST BENGAL', 20: 'JHARKHAND', 21: 'ODISHA',
  22: 'CHHATTISGARH', 23: 'MADHYA PRADESH', 24: 'GUJARAT', 26: 'DADRA AND NAGAR HAVELI AND DAMAN AND DIU', 27: 'MAHARASHTRA',
  29: 'KARNATAKA', 30: 'GOA', 31: 'LAKSHADWEEP', 32: 'KERALA', 33: 'TAMIL NADU', 34: 'PUDUCHERRY',
  35: 'ANDAMAN AND NICOBAR ISLANDS', 36: 'TELANGANA', 37: 'ANDHRA PRADESH', 38: 'LADAKH', 97: 'OTHER TERRITORY', 99: 'OTHER COUNTRIES',
};
const MODES: Record<number, string> = { 1: 'Road', 2: 'Rail', 3: 'Air', 4: 'Ship' };

type Row = Record<string, any>;

/** "15/09/2023 02:36:00 PM" -> "2023-09-15" */
const isoDate = (s: unknown) => {
  const m = String(s ?? '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const withScheme = (u: unknown) => (u ? (/^https?:\/\//.test(String(u)) ? String(u) : `https://${u}`) : null);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') ?? '';
    const asUser = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const admin = createClient(url, service);

    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ error: 'Please sign in again' }, 401);
    const can = async (area: string) => !!(await asUser.rpc('can', { p_area: area })).data;
    if (!(await can('export_invoice'))) return json({ error: 'You do not have permission for e-way bills' }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? '');

    const loadSettings = async () => ((await admin.from('ewb_settings').select('*').eq('id', 1).maybeSingle()).data ?? null) as Row | null;
    const publicSettings = (s: Row | null) => s && ({
      enabled: s.enabled, provider: s.provider, environment: s.environment, api_url: s.api_url, gstin: s.gstin, auth_mode: s.auth_mode,
      username: s.username, has_password: !!s.password, has_api_key: !!s.api_key, connected: s.connected, last_error: s.last_error, checked_at: s.checked_at,
    });
    const log = (invoice_id: number | null, act: string, ok: boolean, message: string, request: unknown, response: unknown) =>
      admin.from('ewb_log').insert({ invoice_id, action: act, ok, message, request, response, user_id: user.id });

    /** Masters India auth header (token cached ~23 h, or the API key). */
    async function authHeaders(s: Row, force = false): Promise<Record<string, string>> {
      if (s.auth_mode === 'api_key') return { api_key: String(s.api_key ?? '') };
      if (!force && s.token && s.token_expires && new Date(s.token_expires).getTime() > Date.now() + 60_000) return { Authorization: `JWT ${s.token}` };
      const res = await fetch(`${s.api_url.replace(/\/$/, '')}/api/v1/token-auth/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: s.username, password: s.password }),
      });
      const j = await res.json().catch(() => ({}));
      if (!j?.token) {
        const msg = j?.error || j?.detail || `Login failed (HTTP ${res.status})`;
        await admin.from('ewb_settings').update({ connected: false, last_error: String(msg), checked_at: new Date().toISOString() }).eq('id', 1);
        throw new Error(`Masters India login failed: ${msg}`);
      }
      await admin.from('ewb_settings').update({ token: j.token, token_expires: new Date(Date.now() + 23 * 3600_000).toISOString(), connected: true, last_error: null, checked_at: new Date().toISOString() }).eq('id', 1);
      return { Authorization: `JWT ${j.token}` };
    }
    /** POST to Masters India; retries once with a fresh token on 401. Returns results object. */
    async function call(s: Row, path: string, payload: Row) {
      let headers = await authHeaders(s);
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(`${s.api_url.replace(/\/$/, '')}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload) });
        if (res.status === 401 && attempt === 0 && s.auth_mode !== 'api_key') { headers = await authHeaders(s, true); continue; }
        const j = await res.json().catch(() => ({ results: { message: `HTTP ${res.status}`, code: res.status } }));
        return (j?.results ?? j) as Row;
      }
      throw new Error('Masters India did not accept the login');
    }
    const okResult = (r: Row) => Number(r?.code) === 200 && r?.message && typeof r.message === 'object' && !r.message.error;
    const errText = (r: Row) => (typeof r?.message === 'string' ? r.message : r?.message?.error_message || r?.message?.alert || r?.status || 'E-way bill request failed');

    // ---------------- settings ----------------
    if (action === 'status') return json({ settings: publicSettings(await loadSettings()) });

    if (action === 'save_settings' || action === 'test' || action === 'disable') {
      if (!(await can('settings'))) return json({ error: 'Only an admin can change the e-way bill connection' }, 403);
      if (action === 'disable') {
        await admin.from('ewb_settings').upsert({ id: 1, enabled: false, connected: false, token: null, token_expires: null, updated_at: new Date().toISOString() });
        return json({ settings: publicSettings(await loadSettings()) });
      }
      if (action === 'save_settings') {
        const n = body.settings ?? {};
        const cur = (await loadSettings()) ?? {};
        const rec: Row = {
          id: 1, enabled: true, provider: 'MASTERS_INDIA',
          environment: n.environment === 'production' ? 'production' : 'sandbox',
          api_url: (() => { const prod = n.environment === 'production'; const u = String(n.api_url || cur.api_url || '').trim(); return prod ? (!u || /sandb/.test(u) ? 'https://prod-api.mastersindia.co' : u) : u || 'https://sandb-api.mastersindia.co'; })(),
          gstin: String(n.gstin ?? '').trim().toUpperCase(),
          auth_mode: n.auth_mode === 'api_key' ? 'api_key' : 'password',
          username: String(n.username ?? '').trim(),
          password: n.password ? String(n.password) : cur.password ?? null,     // empty = keep the saved one
          api_key: n.api_key ? String(n.api_key) : cur.api_key ?? null,
          token: null, token_expires: null, updated_at: new Date().toISOString(),
        };
        if (!/^\d{2}[A-Z0-9]{13}$/.test(rec.gstin)) return json({ error: 'Enter a valid 15-character GSTIN' }, 400);
        await admin.from('ewb_settings').upsert(rec);
      }
      const s = await loadSettings();
      try {
        if (s?.auth_mode === 'api_key') {
          if (!s.api_key) throw new Error('Enter the API key');
          await admin.from('ewb_settings').update({ connected: true, last_error: null, checked_at: new Date().toISOString() }).eq('id', 1);
        } else {
          await authHeaders(s!, true);
        }
        await log(null, 'TEST', true, 'Connected', { username: s?.username, api_url: s?.api_url }, null);
      } catch (e) {
        await log(null, 'TEST', false, (e as Error).message, { username: s?.username, api_url: s?.api_url }, null);
      }
      return json({ settings: publicSettings(await loadSettings()) });
    }

    // ---------------- e-way bill actions ----------------
    const s = await loadSettings();
    if (!s?.enabled) return json({ error: 'The e-way bill connection is not set up. Ask the admin: Utility → e-Way Bills.' }, 400);
    const invoiceId = Number(body.invoice_id);
    const { data: inv } = await admin.from('export_invoices').select('*').eq('id', invoiceId).maybeSingle();
    if (!inv) return json({ error: 'Invoice not found' }, 404);

    if (action === 'generate') {
      if (inv.ewb_no && inv.ewb_status !== 'CANCELLED') return json({ error: `E-way bill ${inv.ewb_no} already exists for this invoice` }, 400);
      const b = body.bill as Row;
      if (!b?.itemList?.length) return json({ error: 'Missing e-way bill data' }, 400);
      const payload: Row = {
        userGstin: s.gstin,
        supply_type: 'outward',
        sub_supply_type: 'Export',
        sub_supply_description: '',
        document_type: 'Tax Invoice',
        document_number: b.docNo,
        document_date: b.docDate,
        gstin_of_consignor: b.fromGstin,
        legal_name_of_consignor: b.fromTrdName,
        address1_of_consignor: b.fromAddr1,
        address2_of_consignor: b.fromAddr2,
        place_of_consignor: b.fromPlace,
        pincode_of_consignor: b.fromPincode,
        state_of_consignor: STATES[b.fromStateCode] ?? '',
        actual_from_state_name: STATES[b.actualFromStateCode] ?? '',
        gstin_of_consignee: b.toGstin,
        legal_name_of_consignee: b.toTrdName,
        address1_of_consignee: b.toAddr1,
        address2_of_consignee: b.toAddr2,
        place_of_consignee: b.toPlace,
        pincode_of_consignee: b.toPincode,
        state_of_supply: STATES[b.toStateCode] ?? 'OTHER COUNTRIES',
        actual_to_state_name: STATES[b.actualToStateCode] ?? '',
        transaction_type: b.transType,
        other_value: b.OthValue ?? 0,
        total_invoice_value: b.totInvValue,
        taxable_amount: b.totalValue,
        cgst_amount: 0, sgst_amount: 0, igst_amount: 0, cess_amount: 0, cess_nonadvol_value: 0,
        transporter_id: b.transporterId ?? '',
        transporter_name: b.transporterName ?? '',
        transporter_document_number: b.transDocNo ?? '',
        transporter_document_date: b.transDocDate ?? '',
        transportation_mode: MODES[b.transMode] ?? 'Road',
        transportation_distance: String(b.transDistance ?? ''),
        vehicle_number: b.vehicleNo ?? '',
        vehicle_type: b.vehicleType === 'O' ? 'ODC' : 'Regular',
        generate_status: 1,
        data_source: 'erp',
        user_ref: String(invoiceId),
        location_code: '',
        eway_bill_status: 'ABC',
        auto_print: 'N',
        email: '',
        delete_record: 'N',
        itemList: (b.itemList as Row[]).map((it, i) => ({
          product_name: it.productName,
          product_description: it.productDesc,
          // HSN exactly as typed on the invoice line (keeps a leading 0, e.g. 08134010)
          hsn_code: String((inv.lines as Row[] | null)?.[i]?.hsn || it.hsnCode),
          quantity: it.quantity,
          unit_of_product: it.qtyUnit,
          cgst_rate: 0, sgst_rate: 0, igst_rate: 0, cess_rate: 0, cessNonAdvol: 0,
          taxable_amount: it.taxableAmount,
        })),
      };
      const r = await call(s, '/api/v1/ewayBillsGenerate/', payload);
      if (!okResult(r)) {
        await log(invoiceId, 'GENERATE', false, errText(r), payload, r);
        return json({ error: errText(r) }, 400);
      }
      const m = r.message;
      const upd = {
        ewb_no: String(m.ewayBillNo), ewb_date: isoDate(m.ewayBillDate), ewb_valid_upto: isoDate(m.validUpto),
        ewb_pdf_url: withScheme(m.url), ewb_status: 'ACTIVE', ewb_cancelled_at: null, updated_at: new Date().toISOString(),
      };
      await admin.from('export_invoices').update(upd).eq('id', invoiceId);
      await log(invoiceId, 'GENERATE', true, `EWB ${m.ewayBillNo}`, payload, r);
      return json({ ok: true, ...upd, alert: m.alert || null });
    }

    if (action === 'cancel') {
      if (!inv.ewb_no || inv.ewb_status === 'CANCELLED') return json({ error: 'There is no active e-way bill on this invoice' }, 400);
      const payload = { userGstin: s.gstin, eway_bill_number: Number(inv.ewb_no), reason_of_cancel: body.reason || 'Others', cancel_remark: body.remark || 'Cancelled', data_source: 'erp' };
      const r = await call(s, '/api/v1/ewayBillCancel/', payload);
      if (!okResult(r)) { await log(invoiceId, 'CANCEL', false, errText(r), payload, r); return json({ error: errText(r) }, 400); }
      await admin.from('export_invoices').update({ ewb_status: 'CANCELLED', ewb_cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', invoiceId);
      await log(invoiceId, 'CANCEL', true, `Cancelled ${inv.ewb_no}`, payload, r);
      return json({ ok: true });
    }

    if (action === 'update_vehicle') {
      if (!inv.ewb_no || inv.ewb_status === 'CANCELLED') return json({ error: 'There is no active e-way bill on this invoice' }, 400);
      const vehicle = String(body.vehicle_no ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!vehicle) return json({ error: 'Enter the new vehicle number' }, 400);
      const payload = {
        userGstin: s.gstin, eway_bill_number: Number(inv.ewb_no), vehicle_number: vehicle, vehicle_type: 'R',
        place_of_consignor: body.place || inv.ew_loading || '', state_of_consignor: STATES[Number(body.state_code) || Number(String(s.gstin).slice(0, 2))] ?? '',
        reason_code_for_vehicle_updation: body.reason || 'Due to Break Down', reason_for_vehicle_updation: body.remark || '',
        transporter_document_number: body.trans_doc_no || '', transporter_document_date: body.trans_doc_date || '',
        mode_of_transport: Number(body.mode || 1), data_source: 'erp',
      };
      const r = await call(s, '/api/v1/updateVehicleNumber/', payload);
      if (!okResult(r)) { await log(invoiceId, 'UPDATE_VEHICLE', false, errText(r), payload, r); return json({ error: errText(r) }, 400); }
      const upd: Row = { vehicle_no: vehicle, updated_at: new Date().toISOString() };
      if (r.message.validUpto) upd.ewb_valid_upto = isoDate(r.message.validUpto);
      if (r.message.url) upd.ewb_pdf_url = withScheme(r.message.url);
      await admin.from('export_invoices').update(upd).eq('id', invoiceId);
      await log(invoiceId, 'UPDATE_VEHICLE', true, `Vehicle ${vehicle}`, payload, r);
      return json({ ok: true, ...upd });
    }

    return json({ error: `Unknown action ${action}` }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
