import { BrandLogo } from '../Brand';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Award, Bluetooth, CalendarDays, CheckCircle2, ChevronRight, Eye, EyeOff, KeyRound, Lock, Mail, ClipboardList, CloudUpload, Fuel as FuelIcon, HandCoins, LayoutGrid, LogOut, Printer, Receipt, RefreshCw, ScrollText, Store as StoreIcon, Undo2, UserRound, Wallet } from 'lucide-react';
import { forgotPassword } from '../../../../packages/shared/login';
import { useStore } from '../lib/store';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { dateTimeFmt, longDate, money } from '../lib/format';
import { bluetoothSupported, connectSerialPrinter, serialSupported, connectPrinter, forgetPrinter, paperWidth, printMode, printReceipt, printerName, setPaperWidth, setPrintMode, type PrintMode } from '../lib/printer';
import { SunToggle } from '../lib/sun';
import { LoginScene } from './LoginScene';
import { Sheet, TopBar, useToast, CompanyPicker , useCan } from '../ui';

export function Home() {
  const can = useCan();
  const { profile, customer, pending, online, products, customers, lastSync, settings, permissions, company } = useStore();
  const isAdmin = String(profile?.role ?? '').toUpperCase() === 'ADMIN';
  // Admin: the same company figures as the office dashboard (today / this week / this month)
  const { data: dash } = useQuery({
    queryKey: ['admin-dash', company?.id],
    enabled: online && !!profile, // admin: all figures; salesmen: total receivable only
    refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('dashboard_summary', { p_location: null, p_company: company?.id ?? null });
      if (error) throw error;
      return data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    },
  });
  const team = permissions.has('sales_team'); // admin / manager: figures of all salesmen
  const nav = useNavigate();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const { data: stats } = useQuery({
    queryKey: ['my-today', team],
    enabled: online && !!profile,
    queryFn: async () => {
      let dq = supabase.from('sales_docs').select('type, total').neq('status', 'VOID').neq('status', 'CONVERTED').gte('doc_date', today.toISOString());
      let rq = supabase.from('receipts').select('amount').eq('status', 'ACTIVE').gte('receipt_date', today.toISOString());
      if (!team) { dq = dq.eq('user_id', profile!.id); rq = rq.eq('user_id', profile!.id); }
      const [docs, rec] = await Promise.all([dq, rq]);
      const d = docs.data ?? [];
      return {
        orders: d.filter((x) => x.type === 'ORDER').length,
        invoices: d.filter((x) => x.type === 'INVOICE').length,
        sales: d.filter((x) => x.type === 'INVOICE' || x.type === 'ORDER').reduce((s, x) => s + Number(x.total), 0),
        collected: (rec.data ?? []).reduce((s, x) => s + Number(x.amount), 0),
      };
    },
  });
  const hour = new Date().getHours();
  return (
    <div className="pb-6">
      <div className="relative overflow-hidden bg-gradient-to-br from-brand-800 via-brand-600 to-sea-500 px-5 pb-8 pt-6 text-white safe-top">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-gold-400/20 blur-3xl" />
        <div className="flex items-start justify-between gap-3"><div className="min-w-0 pt-1 text-[11px] font-medium uppercase tracking-[0.25em] text-gold-300">{longDate()}</div><div className="flex shrink-0 items-center gap-2"><SunToggle /><BrandLogo className="h-14 min-w-[80px]" light /></div></div>
        <h1 className="mt-2 font-display text-3xl">Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'},<br />{profile?.full_name?.split(' ')[0]}</h1>
        <div className="mt-3"><CompanyPicker dark /></div>
        {can('m_dashboard') && <div className="mt-5 grid grid-cols-2 gap-3">
          {team && <div className="col-span-2 -mb-1 text-[11px] font-semibold uppercase tracking-wider text-white/80">All salesmen · today</div>}
          <Stat label="Today's sales" value={money(stats?.sales ?? 0)} onClick={() => nav('/orders?day=today')} />
          <Stat label="Collected today" value={money(stats?.collected ?? 0)} onClick={() => nav('/receipts?day=today')} />
          <Stat label="Orders" value={String(stats?.orders ?? 0)} onClick={() => nav('/orders?type=ORDER&day=today')} />
          <Stat label="Invoices" value={String(stats?.invoices ?? 0)} onClick={() => nav('/orders?type=INVOICE&day=today')} />
        </div>}
      </div>
      <div className="-mt-4 overflow-hidden rounded-t-3xl bg-ink-50">
        {!isAdmin && dash?.receivable && (
          <div className="px-4 pt-4">
            <div className="flex items-center justify-between rounded-2xl border border-ink-100 bg-white p-3 shadow-sm">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Total receivable{company?.name ? ` · ${company.name}` : ''}</div>
                <div className="mt-1 text-lg font-bold leading-tight tabular-nums text-ink-900">{settings?.currency ?? ''} {money(Number(dash.receivable.total ?? 0))}</div>
              </div>
              <div className={`text-right text-xs font-semibold ${Number(dash.receivable.overdue) > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                {Number(dash.receivable.overdue) > 0 ? <>{money(Number(dash.receivable.overdue))}<div className="text-[10px] font-medium uppercase tracking-wide">overdue</div></> : 'Nothing overdue'}
              </div>
            </div>
          </div>
        )}
        {isAdmin && dash?.sales && (
          <div className="px-4 pt-4">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Company sales{company?.name ? ` · ${company.name}` : ''}</div>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['Today', dash.sales.today, `${dash.sales.today_count ?? 0} inv`, '/orders?day=today'],
                ['This week', dash.sales.week, '', ''],
                ['This month', dash.sales.month, `${dash.sales.month_count ?? 0} inv`, ''],
                [`Year ${new Date().getFullYear()}`, dash.sales.year, `${dash.sales.year_count ?? 0} inv`, ''],
              ].map(([l, v, sub, to]) => (
                <button key={l as string} disabled={!to} onClick={() => to && nav(to as string)}
                  className="rounded-2xl border border-ink-100 bg-white p-3 text-left shadow-sm">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{l}</div>
                  <div className="mt-1 text-[15px] font-bold leading-tight tabular-nums text-ink-900">{settings?.currency ?? ''} {money(Number(v ?? 0))}</div>
                  {sub && <div className="mt-0.5 text-[11px] text-ink-400">{sub}</div>}
                </button>
              ))}
            </div>
            {dash.receivable && (
              <div className="mt-2 flex items-center justify-between rounded-2xl border border-ink-100 bg-white p-3 shadow-sm">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Receivable (to collect)</div>
                  <div className="mt-1 text-lg font-bold leading-tight tabular-nums text-ink-900">{settings?.currency ?? ''} {money(Number(dash.receivable.total ?? 0))}</div>
                </div>
                <div className={`text-right text-xs font-semibold ${Number(dash.receivable.overdue) > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                  {Number(dash.receivable.overdue) > 0 ? <>{money(Number(dash.receivable.overdue))}<div className="text-[10px] font-medium uppercase tracking-wide">overdue</div></> : 'Nothing overdue'}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="grid auto-rows-fr grid-cols-2 gap-3 p-4">
          {can('m_catalog') && <Tile icon={<LayoutGrid size={22} />} title="Product Catalog" sub={`${products.length} products`} onClick={() => nav('/catalog')} />}
          <Tile icon={<ClipboardList size={22} />} title={team ? 'All invoices' : 'My invoices'} sub={pending.length ? `${pending.length} waiting to send` : 'History & print'} onClick={() => nav('/orders')} />
          <Tile icon={<CalendarDays size={22} />} title="Today invoices" sub="All salesmen · by date" onClick={() => nav('/orders?scope=day')} />
          {can('m_customers') && <Tile icon={<StoreIcon size={22} />} title="Customers" sub={`${customers.length} customers`} onClick={() => nav('/customers')} />}
          {can('receipts') && <Tile icon={<Wallet size={22} />} title="Receive payment" sub="Receipt against invoices" onClick={() => nav('/pick/collect')} />}
          {can('sales_return') && <Tile icon={<Undo2 size={22} />} title="Sales returns" sub="New return & returns list" onClick={() => nav('/orders?type=RETURN')} />}
          {(can('m_statement') || String(profile?.role ?? '').toUpperCase() === 'ADMIN') && <Tile icon={<ScrollText size={22} />} title="Statement" sub="Outstanding by date range" onClick={() => nav('/pick/statement')} />}
          {can('receipts') && <Tile icon={<HandCoins size={22} />} title={team ? 'All receipts' : 'My receipts'} sub="Payments collected" onClick={() => nav('/receipts')} />}
          {(can('m_rewards') || isAdmin) && <Tile icon={<Award size={22} />} title={isAdmin ? 'Salesman rewards' : 'My Rewards'} sub="Targets & points" onClick={() => nav('/rewards')} />}
          {can('m_expense') && <Tile icon={<Receipt size={22} />} title="My expenses" sub="Claim with receipt photo" onClick={() => nav('/expenses')} />}
          {can('m_fuel') && <Tile icon={<FuelIcon size={22} />} title="Diesel top-up" sub="Litres, time & proof" onClick={() => nav('/fuel')} />}
        </div>
        <div className="px-4 text-center text-xs text-ink-400">{lastSync ? `Catalog updated ${dateTimeFmt(lastSync)}` : 'Catalog not downloaded yet'}</div>
        {settings?.track_location !== false && <div className="mt-1 px-4 text-center text-[11px] text-ink-400">📍 Location sharing is on while the app is open (for the office live map)</div>}
      </div>
    </div>
  );
}

const Stat = ({ label, value, onClick }: { label: string; value: string; onClick?: () => void }) => (
  <button onClick={onClick} className="rounded-2xl bg-white/15 p-3 text-left ring-1 ring-white/25 active:bg-white/25"><div className="flex items-center justify-between text-[11px] text-brand-100">{label}{onClick && <span className="text-gold-300">›</span>}</div><div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div></button>
);
const Tile = ({ icon, title, sub, onClick }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void }) => (
  <button onClick={onClick} className="card flex h-full w-full min-w-0 flex-col items-start gap-2.5 overflow-hidden p-3.5 text-left active:scale-[0.98]">
    <div className="shrink-0 rounded-xl bg-gradient-to-br from-brand-600 to-sea-500 p-2.5 text-white">{icon}</div>
    <div className="w-full min-w-0">
      <div className="truncate text-[15px] font-semibold leading-tight text-ink-900">{title}</div>
      <div className="mt-1 line-clamp-2 min-h-[2rem] text-xs leading-4 text-ink-400">{sub}</div>
    </div>
  </button>
);

export function More() {
  const nav = useNavigate();
  const { profile, signOut, refreshData, syncing, lastSync, pending, syncPending, online, settings } = useStore();
  const toast = useToast();
  const [printer, setPrinter] = useState(printerName());
  const [mode, setMode] = useState<PrintMode>(printMode());
  const chooseMode = (m: PrintMode) => { setPrintMode(m); setMode(m); if (m === 'ble' && !printer) pair(); if (m === 'serial') pairSerial(); };
  async function pairSerial() {
    try {
      setPrinter(await connectSerialPrinter());
      setMode('serial');
      toast('ok', 'Printer connected');
    } catch (e) {
      const err = e as Error;
      if (err.name === 'NotFoundError' || /cancel|no port/i.test(err.message)) setPrinterHelp('SERIAL_NOT_FOUND');
      else setPrinterHelp(err.message);
    }
  }
  const [paper, setPaper] = useState(paperWidth());
  const [auto, setAuto] = useState(localStorage.getItem('amoka.sales.autoprint') === '1');

  const [printerHelp, setPrinterHelp] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  async function pair() {
    try {
      setPrinter(await connectPrinter());
      setMode('ble');
      toast('ok', 'Printer connected');
    } catch (e) {
      const err = e as Error;
      // Chooser closed / no printer found / Bluetooth off / not supported -> show the help sheet instead of a raw error.
      if (err.name === 'NotFoundError' || /cancel/i.test(err.message)) setPrinterHelp('NOT_FOUND');
      else if (err.message === 'BLUETOOTH_OFF') setPrinterHelp('BLUETOOTH_OFF');
      else if (err.message === 'NO_WEB_BLUETOOTH' || err.name === 'NotSupportedError') setPrinterHelp('UNSUPPORTED');
      else if (err.name === 'SecurityError') setPrinterHelp('PERMISSION');
      else if (err.message === 'NO_BLE_SERVICE' || err.name === 'NetworkError') setPrinterHelp('CLASSIC');
      else setPrinterHelp(err.message);
    }
  }
  function usePhonePrint() {
    forgetPrinter();
    setPrinter(null);
    setPrinterHelp(null);
    chooseMode('system');
    toast('ok', 'Print will use the phone print screen');
  }
  function useRawBT() {
    setPrinterHelp(null);
    chooseMode('rawbt');
    toast('ok', 'Print will go to the RawBT app');
  }
  async function changePw() {
    if (pw.length < 8) return toast("err", "Password must be at least 8 characters");
    setPwBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setPwBusy(false);
    if (error) return toast("err", error.message);
    toast("ok", "Password changed");
    setPwOpen(false);
  }
  async function test() {
    try {
      await printReceipt({
        settings, customer: null, salesman: profile?.full_name, title: 'TEST PRINT',
        doc: { doc_no: 'TEST', doc_date: new Date().toISOString(), type: 'TEST', subtotal: 1, tax: 0, total: 1, discount: 0 },
        lines: [{ description: 'Printer test line', qty: 1, price: 1, line_total: 1 }],
      });
    } catch (e) { toast('err', (e as Error).message); }
  }

  return (
    <div className="pb-6">
      <TopBar title="More" />
      <div className="space-y-4 p-3">
        <div className="card flex items-center gap-3 p-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 font-display text-xl text-gold-300">{profile?.full_name?.slice(0, 1)}</div>
          <div><div className="font-semibold">{profile?.full_name}</div><div className="text-xs text-ink-400">{profile?.role} · {profile?.location?.name}</div></div>
        </div>

        <Section title="Printer">
          <div className="p-4">
            <div className="mb-3 flex items-center gap-3">
              <div className={`flex h-11 w-11 items-center justify-center rounded-full ${mode === 'system' ? 'bg-ink-50 text-ink-400' : 'bg-emerald-50 text-emerald-600'}`}><Printer size={22} /></div>
              <div className="min-w-0">
                <div className="font-semibold text-ink-900">{mode === 'serial' || mode === 'ble' ? (printer ?? 'Bluetooth printer') : mode === 'rawbt' ? 'RawBT app' : 'No printer connected'}</div>
                <div className="text-xs text-ink-500">{mode === 'system' ? 'Using the phone print screen' : `Ready · ${paper} mm paper`}</div>
              </div>
            </div>
            <button className="btn-gold w-full py-3.5" onClick={() => nav('/printer')}><Bluetooth size={18} /> {mode === 'system' ? 'Connect printer' : 'Connect another printer'}</button>
          </div>
          <details className="border-t border-ink-100">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink-600">More printer options</summary>
          <div className="px-4 pt-1 text-xs font-semibold uppercase tracking-wider text-ink-400">How to print</div>
          <div className="space-y-2 px-4 py-3">
            {([
              ...(serialSupported() ? [['serial', 'Bluetooth printer (most printers)', 'Pair in phone Bluetooth settings, then pick it here'] as const] : []),
              ['ble', 'Bluetooth direct (BLE)', printer && mode === 'ble' ? `Paired: ${printer}` : bluetoothSupported() ? 'Search BLE thermal printers from the app' : 'Not available in this browser'],
              ['rawbt', 'RawBT app — any printer', 'Classic Bluetooth, BLE, USB or Wi-Fi printers (free app)'],
              ['system', 'Phone print screen', 'Android print / AirPrint'],
            ] as const).map(([k, l, sub]) => (
              <button key={k} className={`block w-full rounded-xl px-3 py-2.5 text-left ring-1 ${mode === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-ink-800 ring-ink-100'}`} onClick={() => chooseMode(k)}>
                <div className="text-sm font-semibold">{l}{mode === k ? ' ✓' : ''}</div>
                <div className={`text-xs ${mode === k ? 'text-gold-200' : 'text-ink-400'}`}>{sub}</div>
              </button>
            ))}
          </div>
          {mode === 'ble' && <Item icon={<Bluetooth size={18} />} label={printer ? `Paired: ${printer} — pair another` : 'Pair printer'} sub="Printer on, near the phone, not connected to another phone" onClick={pair} />}
          {mode === 'serial' && (
            <>
              <p className="px-4 pb-2 text-xs leading-relaxed text-ink-500">
                1. Switch the printer on. 2. Phone <b>Settings → Bluetooth</b> → pair the printer (PIN is usually <b>0000</b> or <b>1234</b>). 3. Tap <b>Choose printer</b> and pick it.
              </p>
              <Item icon={<Bluetooth size={18} />} label="Choose printer" sub="From the phone's paired Bluetooth devices" onClick={pairSerial} />
            </>
          )}
          {mode === 'rawbt' && (
            <p className="px-4 pb-3 text-xs leading-relaxed text-ink-500">
              1. Install <b>RawBT</b> from Play Store. 2. Pair the printer in <b>Android Settings → Bluetooth</b>. 3. Open RawBT → Settings → choose the printer and paper width. Then <b>Test print</b> below.
            </p>
          )}
          <div className="flex items-center justify-between px-4 py-3 text-sm">
            <span>Paper width</span>
            <div className="flex rounded-lg bg-ink-50 p-0.5 text-xs font-semibold">
              {([58, 80] as const).map((w) => <button key={w} className={`rounded-md px-3 py-1.5 ${paper === w ? 'bg-white shadow-sm' : 'text-ink-400'}`} onClick={() => { setPaperWidth(w); setPaper(w); }}>{w} mm</button>)}
            </div>
          </div>
          <label className="flex items-center justify-between px-4 py-3 text-sm">
            <span>Auto-print new invoices</span>
            <input type="checkbox" className="h-5 w-5 accent-ink-900" checked={auto} onChange={(e) => { setAuto(e.target.checked); localStorage.setItem('amoka.sales.autoprint', e.target.checked ? '1' : '0'); }} />
          </label>
          <Item icon={<Printer size={18} />} label="Test print" onClick={test} />
          </details>
        </Section>

        <Section title="Account">
          <Item icon={<KeyRound size={18} />} label="Change password" sub="Set a new password for this login" onClick={() => { setPw(""); setPwOpen(true); }} />
        </Section>

        <Section title="Data">
          <Item icon={<RefreshCw size={18} className={syncing ? 'animate-spin' : ''} />} label="Refresh catalog & shops" sub={lastSync ? `Last: ${dateTimeFmt(lastSync)}` : undefined} onClick={() => refreshData(true).then(() => toast('ok', 'Updated')).catch((e) => toast('err', e.message))} />
          <Item icon={<CloudUpload size={18} />} label="Send offline orders" sub={`${pending.length} waiting${online ? '' : ' · offline'}`} onClick={() => syncPending()} />
        </Section>

        <Section title="Install on this device">
          <p className="px-4 py-3 text-xs leading-relaxed text-ink-500">
            Android (Chrome): tap ⋮ menu → <b>Install app</b> / <b>Add to Home screen</b>.<br />
            iPhone / iPad (Safari): tap Share → <b>Add to Home Screen</b>.
          </p>
        </Section>

        <Sheet open={pwOpen} onClose={() => setPwOpen(false)} title="Change password"
          footer={<button className="btn-primary w-full" disabled={pwBusy} onClick={changePw}>{pwBusy ? "Saving…" : "Save new password"}</button>}>
          <input className="input" type="text" autoComplete="new-password" placeholder="New password (at least 8 characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Sheet>
        <PrinterHelp reason={printerHelp} onClose={() => setPrinterHelp(null)} onRetry={() => { const r = printerHelp; setPrinterHelp(null); if (r === 'SERIAL_NOT_FOUND' || (r === 'CLASSIC' && serialSupported())) { chooseMode('serial'); } else pair(); }} onPhonePrint={usePhonePrint} onRawBT={useRawBT} />
        <button className="btn-secondary w-full text-rose-600" onClick={() => (pending.length && !confirm(`${pending.length} offline orders are not sent yet. Sign out anyway?`) ? null : signOut())}><LogOut size={17} /> Sign out</button>
      </div>
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div><div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-ink-400">{title}</div><div className="card divide-y divide-ink-100">{children}</div></div>
);
const Item = ({ icon, label, sub, onClick }: { icon: React.ReactNode; label: string; sub?: string; onClick: () => void }) => (
  <button onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-ink-50">
    <span className="text-ink-500">{icon}</span>
    <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{label}</span>{sub && <span className="block truncate text-xs text-ink-400">{sub}</span>}</span>
    <ChevronRight size={16} className="text-ink-300" />
  </button>
);

export function Login() {
  const { session, profile, permissions, signIn, signOut, ready } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotStep, setForgotStep] = useState<'ask' | 'email' | 'sent' | 'pending'>('ask');
  const [forgotAddr, setForgotAddr] = useState('');
  const toast = useToast();
  if (ready && session && profile?.is_active && permissions.has('mobile_app')) return <Navigate to="/" replace />;
  const blocked = ready && session && profile && (!profile.is_active || !permissions.has('mobile_app'));

  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning!' : hour < 17 ? 'Good afternoon!' : 'Good evening!';

  return (
    <div className="relative flex min-h-full flex-col overflow-hidden bg-white text-ink-900">
      <LoginScene />
      <div className="relative z-10 flex flex-1 flex-col px-6 safe-top">
        <div className="flex h-[30vh] min-h-[190px] items-end justify-center pb-2">
          <div className="login-pop rounded-full bg-white p-2 shadow-[0_12px_40px_-8px_rgba(26,75,196,0.45)]">
            <BrandLogo className="h-24" />
          </div>
        </div>
        <div className="mx-auto w-full max-w-sm pt-3">
          <div className="mb-6 text-center">
            <h1 className="text-[26px] font-bold tracking-tight text-ink-900">{hello} Let's get started</h1>
            <p className="mt-1 text-sm font-medium text-ink-500">Sign in to take orders and collect payments</p>
          </div>
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setError(null);
            try { await signIn(email.trim(), password); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
          }}>
            {!supabaseConfigured && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-rose-200">Supabase is not configured (apps/sales/.env).</div>}
            {error && <div className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-700 ring-1 ring-rose-200">{error}</div>}
            {blocked && (
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
                {!profile!.is_active ? 'Your account is waiting for activation by the office.' : 'Your role does not have access to the sales app. Ask the admin to enable "salesman app" for your role.'}
                <button type="button" className="mt-2 block font-semibold underline" onClick={signOut}>Use another account</button>
              </div>
            )}
            <div className="relative">
              <UserRound size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-brand-600" />
              <input className="input rounded-2xl border-2 border-brand-100 bg-white py-3.5 pl-11 shadow-sm focus:border-brand-500 focus:ring-brand-100" type="text" placeholder="Username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="relative">
              <Lock size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-brand-600" />
              <input className="input rounded-2xl border-2 border-brand-100 bg-white py-3.5 pl-11 pr-12 shadow-sm focus:border-brand-500 focus:ring-brand-100" type={showPw ? 'text' : 'password'} placeholder="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-ink-500" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <div className="flex justify-end">
              <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => { setForgotEmail(email); setForgotAddr(''); setForgotStep('ask'); setForgot(true); }}>Forgot password?</button>
            </div>
            <button className="btn w-full rounded-2xl bg-gradient-to-r from-brand-700 to-sea-500 py-3.5 text-base text-white shadow-lg shadow-brand-500/30" disabled={busy}>
              {busy ? 'Signing in…' : <>Sign in <ArrowRight size={18} /></>}
            </button>
          </form>
        </div>
        <div className="mt-auto pb-6 pt-8 text-center text-xs font-medium text-ink-500 safe-bottom">
          © {new Date().getFullYear()} AMOKA TRADING PTE LTD · All rights reserved
        </div>
      </div>

      <Sheet open={forgot} onClose={() => setForgot(false)} title="Forgot password"
        footer={forgotStep === 'sent' || forgotStep === 'pending'
          ? <button className="btn-primary w-full" onClick={() => setForgot(false)}>OK</button>
          : <button className="btn-primary w-full" disabled={forgotBusy} onClick={sendForgot}>{forgotBusy ? 'Sending…' : forgotStep === 'email' ? 'Send request' : 'Send reset link'}</button>}>
        {forgotStep === 'sent' ? (
          <div className="space-y-2 py-2 text-center">
            <Mail size={44} className="mx-auto text-emerald-600" />
            <div className="text-base font-semibold">Check your email</div>
            <p className="text-sm text-ink-600">A link to set a new password was sent to your registered email. Open it on this phone (check spam too).</p>
          </div>
        ) : forgotStep === 'pending' ? (
          <div className="space-y-2 py-2 text-center">
            <CheckCircle2 size={44} className="mx-auto text-emerald-600" />
            <div className="text-base font-semibold">Request sent</div>
            <p className="text-sm text-ink-600">The office will check your email <b>{forgotAddr.trim()}</b>. Once approved, the reset link is sent to it — then set your new password.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink-600">Enter your username. A link to set a new password is sent to your registered email.</p>
            <input className="input" placeholder="Your username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={forgotEmail} disabled={forgotStep === 'email'} onChange={(e) => setForgotEmail(e.target.value)} />
            {forgotStep === 'email' && (
              <>
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">Your account has no email yet. Enter your email — after the office approves it, the reset link is sent there.</p>
                <input className="input" type="email" placeholder="Your email" autoCapitalize="none" value={forgotAddr} onChange={(e) => setForgotAddr(e.target.value)} autoFocus />
              </>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );

  async function sendForgot() {
    if (!forgotEmail.trim()) return toast('err', 'Enter your username');
    if (forgotStep === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(forgotAddr.trim())) return toast('err', 'Enter your email');
    setForgotBusy(true);
    try {
      const r = await forgotPassword(supabase, forgotEmail, 'sales app', forgotStep === 'email' ? forgotAddr : undefined);
      setForgotStep(r === 'needs_email' ? 'email' : r);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setForgotBusy(false);
    }
  }
}

/** Shown when pairing fails: what to check, and the phone-print (RawBT) alternative. */
function PrinterHelp({ reason, onClose, onRetry, onPhonePrint, onRawBT }: { reason: string | null; onClose: () => void; onRetry: () => void; onPhonePrint: () => void; onRawBT: () => void }) {
  if (!reason) return null;
  const title =
    reason === 'BLUETOOTH_OFF' ? 'Bluetooth is off' :
    reason === 'UNSUPPORTED' ? 'Bluetooth printing not available in this browser' :
    reason === 'PERMISSION' ? 'Bluetooth permission needed' :
    reason === 'CLASSIC' ? (serialSupported() ? 'Use "Bluetooth printer (most printers)"' : 'This printer needs the RawBT app') :
    reason === 'SERIAL_NOT_FOUND' ? 'Printer not in the list' :
    'Printer not found';
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <div className="space-y-2">
          <button className="btn-gold w-full" onClick={onRawBT}>Use RawBT app (works with any printer)</button>
          {reason !== 'UNSUPPORTED' && (reason !== 'CLASSIC' || serialSupported()) && <button className="btn-primary w-full" onClick={onRetry}>{reason === 'CLASSIC' ? 'Use Bluetooth printer (paired in phone settings)' : 'Try again'}</button>}
          <button className="btn-secondary w-full" onClick={onPhonePrint}>Use phone print screen</button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-ink-700">
        {reason === 'SERIAL_NOT_FOUND' ? (
          <ol className="list-decimal space-y-1 pl-5">
            <li>Switch the printer on and keep it near the phone.</li>
            <li>Open phone <b>Settings → Bluetooth</b>, tap the printer name and pair it (PIN usually <b>0000</b> or <b>1234</b>).</li>
            <li>Come back here and tap <b>Choose printer</b> again — the printer now appears in the list.</li>
          </ol>
        ) : reason === 'UNSUPPORTED' ? (
          <p>Direct Bluetooth printing works in <b>Chrome on Android</b>. On iPhone or other browsers, use <b>phone print</b> below — invoices still print in 80 mm format.</p>
        ) : (
          <>
            <div>
              <div className="mb-1 font-semibold text-ink-900">Check on the phone</div>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Turn on <b>Bluetooth</b> and <b>Location (GPS)</b> — Android needs Location to find printers.</li>
                <li>Android Settings → Apps → <b>Chrome</b> → Permissions → allow <b>Nearby devices</b> and <b>Location</b>.</li>
                <li>Switch the printer <b>on</b>, and disconnect it from any other phone or app.</li>
                <li>Tap <b>Try again</b>, wait <b>5–10 seconds</b> for the printer name to appear in the list, tap it, then tap <b>Pair</b>.</li>
              </ol>
            </div>
            <div className="rounded-xl bg-gold-50 p-3 ring-1 ring-gold-200">
              <div className="mb-1 font-semibold text-ink-900">Printer never appears in the list?</div>
              <p>Many thermal printers use <b>classic Bluetooth</b>, which Chrome cannot reach. The RawBT app can:</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Install the free <b>RawBT</b> app from Play Store.</li>
                <li>Pair the printer in <b>Android Settings → Bluetooth</b>, then select it in RawBT (80 mm).</li>
                <li>Tap <b>Use RawBT app</b> below. Invoices then print straight away.</li>
              </ol>
            </div>
          </>
        )}
        {!['NOT_FOUND', 'BLUETOOTH_OFF', 'UNSUPPORTED', 'PERMISSION'].includes(reason) && <p className="text-xs text-ink-400">Details: {reason}</p>}
      </div>
    </Sheet>
  );
}

/** Opened from the password reset email: set a new password. */
export function ResetPassword() {
  const nav = useNavigate();
  const toast = useToast();
  const [ok, setOk] = useState(false);
  const [waited, setWaited] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const linkError = new URLSearchParams(window.location.hash.slice(1)).get('error_description');
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { if (data.session) setOk(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { if (s) setOk(true); });
    const t = setTimeout(() => setWaited(true), 5000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(t); };
  }, []);
  async function save() {
    if (pw.length < 8) return toast('err', 'Password must be at least 8 characters');
    if (pw !== pw2) return toast('err', 'The two passwords do not match');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast('err', error.message);
    toast('ok', 'Password changed');
    nav('/', { replace: true });
  }
  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-gradient-to-b from-sky-100 to-white p-6">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-6 shadow-xl ring-1 ring-brand-100">
        <div className="flex justify-center"><div className="rounded-full bg-brand-50 p-3"><KeyRound size={30} className="text-brand-700" /></div></div>
        <h1 className="text-center text-xl font-bold text-ink-900">Set a new password</h1>
        {linkError || (waited && !ok) ? (
          <>
            <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-rose-200">{linkError ?? 'This reset link is not valid or has expired.'} Ask for a new link with “Forgot password?”.</p>
            <button className="btn-primary w-full" onClick={() => nav('/login', { replace: true })}>Back to sign in</button>
          </>
        ) : !ok ? (
          <p className="text-center text-sm text-ink-500">Checking the link…</p>
        ) : (
          <>
            <input className="input" type="password" placeholder="New password (min 8)" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <input className="input" type="password" placeholder="Type it again" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            <button className="btn w-full rounded-2xl bg-gradient-to-r from-brand-700 to-sea-500 py-3 text-white" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save new password'}</button>
          </>
        )}
      </div>
    </div>
  );
}
