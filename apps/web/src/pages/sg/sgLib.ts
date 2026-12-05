/** Singapore accounts helpers: SG dates, financial year / GST quarters, ledger sync, IRAS corporate tax. */
import { useQuery } from '@tanstack/react-query';
import { rpc, supabase } from '../../lib/supabase';
import type { Row } from '../../lib/data';
import { useActiveCompany } from '../../lib/company';

export const sgd = (v: unknown, d = 2) => `$${Number(v ?? 0).toLocaleString('en-SG', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const num = (v: unknown) => Number(v ?? 0) || 0;
/** Today's date in Singapore (UTC+8). */
export const sgToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const addMonths = (dateIso: string, n: number) => { const [y, m] = dateIso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(Number(dateIso.slice(8, 10)), lastDay(t.getUTCFullYear(), t.getUTCMonth() + 1))); };
export const monthEnd = (y: number, m: number) => iso(y, m, lastDay(y, m));

/** Financial year containing `d` (fye_month = month the year ends). */
export function finYear(d: string, fyeMonth: number) {
  const [y, m] = d.split('-').map(Number);
  const endYear = m > fyeMonth ? y + 1 : y;
  const end = monthEnd(endYear, fyeMonth);
  const start = addMonths(iso(endYear, fyeMonth, 1), -11);
  return { start, end, label: fyeMonth === 12 ? `FY ${endYear}` : `FY ${start.slice(0, 4)}/${end.slice(2, 4)}`, ya: endYear + 1 };
}
/** GST quarter containing `d` (quarter_start 1 = Jan-Mar, Apr-Jun ...). */
export function gstQuarter(d: string, qStart: number) {
  const [y, m] = d.split('-').map(Number);
  const offset = ((m - qStart) % 3 + 3) % 3;
  let sm = m - offset, sy = y;
  if (sm < 1) { sm += 12; sy -= 1; }
  const start = iso(sy, sm, 1);
  const endD = addMonths(start, 3);
  const end = new Date(Date.UTC(Number(endD.slice(0, 4)), Number(endD.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
  // GST F5 is due one month after the end of the quarter
  const [ey, em] = end.split('-').map(Number);
  const due = em === 12 ? monthEnd(ey + 1, 1) : monthEnd(ey, em + 1);
  const fmt = (x: string) => new Date(`${x}T00:00:00`).toLocaleDateString('en-SG', { month: 'short', year: 'numeric' });
  return { start, end, due, label: `${fmt(start)} – ${fmt(end)}` };
}
export function lastQuarters(qStart: number, n = 8) {
  const out: ReturnType<typeof gstQuarter>[] = [];
  let d = sgToday();
  for (let i = 0; i < n; i++) { const q = gstQuarter(d, qStart); out.push(q); d = addMonths(q.start, -1); }
  return out;
}

export function useSgSettings(companyId: number | null) {
  return useQuery({
    queryKey: ['sg-settings', companyId],
    enabled: !!companyId,
    queryFn: async () => (((await supabase.from('sg_settings').select('*').eq('company_id', companyId!).maybeSingle()).data) ?? { fye_month: 12, gst_quarter_start: 1, cit_rebate_pct: 0, cit_rebate_cap: 0, startup_exemption: false }) as Row,
  });
}
/** Active Singapore company + its ledger brought up to date from the documents. */
export function useSgBooks() {
  const { company, companyId } = useActiveCompany();
  const sync = useQuery({ queryKey: ['sg-sync', companyId], enabled: !!companyId, staleTime: 30_000, queryFn: () => rpc<number>('sg_sync', { p_company: companyId }) });
  const settings = useSgSettings(companyId);
  return { company, companyId, synced: sync.isSuccess, syncError: sync.error as Error | null, settings: settings.data };
}
export function useAccounts(companyId: number | null) {
  return useQuery({
    queryKey: ['sg-accounts', companyId],
    enabled: !!companyId,
    queryFn: async () => ((await supabase.from('sg_accounts').select('*').eq('company_id', companyId!).order('code')).data ?? []) as Row[],
  });
}
export function useTrialBalance(companyId: number | null, from: string | null, to: string, enabled = true) {
  return useQuery({
    queryKey: ['sg-tb', companyId, from, to],
    enabled: !!companyId && enabled,
    queryFn: () => rpc<Row[]>('sg_trial_balance', { p_company: companyId, p_from: from, p_to: to }),
  });
}

// ---------------------------------------------------------------- IRAS corporate income tax (estimate)
/** Partial tax exemption (YA 2020 onwards) or start-up exemption; 17% rate; CIT rebate from settings. */
export function corporateTax(chargeable: number, opts: { startup?: boolean; rebatePct?: number; rebateCap?: number }) {
  const ci = Math.max(0, chargeable);
  const bands = opts.startup ? [[100_000, 0.75], [100_000, 0.5]] : [[10_000, 0.75], [190_000, 0.5]];
  let left = ci, exempt = 0;
  for (const [size, pct] of bands) { const part = Math.min(left, size); exempt += part * pct; left -= part; }
  const taxable = ci - exempt;
  const gross = taxable * 0.17;
  const rebate = Math.min(gross * ((opts.rebatePct ?? 0) / 100), opts.rebateCap || Infinity);
  return { ci, exempt: Math.round(exempt * 100) / 100, taxable: Math.round(taxable * 100) / 100, gross: Math.round(gross * 100) / 100, rebate: Math.round(rebate * 100) / 100, tax: Math.round((gross - rebate) * 100) / 100 };
}
/** Form C-S Lite (revenue <= $200k), Form C-S (<= $5m), otherwise Form C. */
export const taxForm = (revenue: number) => (revenue <= 200_000 ? 'Form C-S (Lite)' : revenue <= 5_000_000 ? 'Form C-S' : 'Form C');
