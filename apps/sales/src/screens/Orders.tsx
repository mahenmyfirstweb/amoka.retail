import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, CloudUpload, FileDown, FileText, HandCoins, MessageCircle, Printer, RefreshCw, ScrollText, Undo2 } from 'lucide-react';
import { useStore, type Row } from '../lib/store';
import { rpc, supabase } from '../lib/supabase';
import { dateFmt, dateTimeFmt, price, qtyFmt, round2 } from '../lib/format';
import { downloadInvoicePdf, invoiceDataFromDoc, invoiceHtml, printReceipt, whatsappInvoice } from '../lib/printer';
import { CreditBlockSheet, Empty, OutstandingPanel, PrintPreview, Sheet, TopBar, isCreditBlock, useToast } from '../ui';

const LABEL: Record<string, string> = { ORDER: 'Order', INVOICE: 'Invoice', QUOTE: 'Quote', RETURN: 'Return', DELIVERY: 'Delivery' };

function statusOf(d: Row) {
  if (d.status === 'VOID') return ['Void', 'bg-rose-50 text-rose-600'];
  if (d.status === 'CONVERTED') return ['Invoiced', 'bg-sky-50 text-sky-700'];
  if (d.type === 'INVOICE') {
    const bal = d.total - d.paid - d.credited;
    if (bal <= 0.004) return ['Paid', 'bg-emerald-50 text-emerald-700'];
    if (d.paid > 0) return ['Partial', 'bg-amber-50 text-amber-700'];
    return ['Unpaid', 'bg-gold-50 text-gold-700'];
  }
  return ['Open', 'bg-gold-50 text-gold-700'];
}

export default function Orders() {
  const { pending, syncPending, online, profile } = useStore();
  const nav = useNavigate();
  // ?type=INVOICE&day=today (from the home screen figures)
  const [sp] = useSearchParams();
  const [type, setType] = useState(sp.get('type') ?? '');
  const [todayOnly, setTodayOnly] = useState(sp.get('day') === 'today');
  // "My orders" = this salesman's documents; "Day orders" = every salesman's documents of one date
  const [scope, setScope] = useState<'mine' | 'day'>(sp.get('scope') === 'day' ? 'day' : 'mine');
  const [day, setDay] = useState(() => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; });
  const { data = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['my-docs', scope, type, todayOnly, day, profile?.id],
    enabled: online && !!profile?.id,
    queryFn: async () => {
      let q = supabase.from('sales_docs').select('id, doc_no, type, status, doc_date, total, paid, credited, customer:customers(name), user:profiles(full_name)').order('id', { ascending: false }).limit(scope === 'day' ? 500 : 150);
      if (type) q = q.eq('type', type);
      if (scope === 'day') {
        const start = new Date(`${day}T00:00:00`); const end = new Date(start); end.setDate(end.getDate() + 1);
        q = q.gte('doc_date', start.toISOString()).lt('doc_date', end.toISOString()).neq('status', 'VOID');
      } else {
        q = q.eq('user_id', profile!.id);
        if (todayOnly) {
          const start = new Date(); start.setHours(0, 0, 0, 0);
          q = q.gte('doc_date', start.toISOString()).neq('status', 'VOID');
        }
      }
      return (await q).data ?? [];
    },
  });

  return (
    <div>
      <TopBar title={scope === 'day' ? 'Day orders · all salesmen' : 'My orders'} back="/" right={<button className="rounded-full p-2 active:bg-white/10" onClick={() => refetch()}><RefreshCw size={19} className={isFetching ? 'animate-spin' : ''} /></button>} />
      <div className="mx-3 mt-3 grid grid-cols-2 rounded-2xl bg-white p-1 ring-1 ring-ink-100">
        {([['mine', 'My orders'], ['day', 'Day orders (all)']] as const).map(([k, l]) => (
          <button key={k} className={`rounded-xl py-2 text-sm font-semibold ${scope === k ? 'bg-brand-700 text-white shadow' : 'text-ink-600'}`} onClick={() => setScope(k)}>{l}</button>
        ))}
      </div>
      {scope === 'day' && (
        <div className="mx-3 mt-2 flex items-center gap-2">
          <input type="date" className="input flex-1" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <div className="shrink-0 text-right text-xs text-ink-500">{data.length} docs<br /><b className="text-sm text-ink-900">{price(data.reduce((n: number, d: Row) => n + (d.type === 'RETURN' ? -1 : d.type === 'QUOTE' ? 0 : 1) * Number(d.total), 0))}</b></div>
        </div>
      )}
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-3 pt-3">
        {scope === 'mine' && <button className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold ${todayOnly ? 'bg-gold-400 text-ink-950' : 'bg-white text-ink-600 ring-1 ring-ink-100'}`} onClick={() => setTodayOnly(!todayOnly)}>Today{todayOnly ? ' ✕' : ''}</button>}
        {[['', 'All'], ['ORDER', 'Orders'], ['INVOICE', 'Invoices'], ['RETURN', 'Returns'], ['QUOTE', 'Quotes']].map(([k, l]) => (
          <button key={k} className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold ${type === k ? 'bg-brand-700 text-white' : 'bg-white text-ink-600 ring-1 ring-ink-100'}`} onClick={() => setType(k)}>{l}</button>
        ))}
      </div>

      {pending.length > 0 && (
        <div className="m-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-amber-800">{pending.length} order(s) waiting to send</div>
            <button className="btn-primary px-3 py-2 text-xs" disabled={!online} onClick={() => syncPending()}><CloudUpload size={15} /> Send now</button>
          </div>
          {pending.map((p) => (
            <div key={p.client_ref} className="mt-2 text-xs text-amber-900">
              {p.customer?.name} · {dateTimeFmt(p.created_at)} · {p.payload.lines.length} items
              {p.error && <div className="text-rose-600">Error: {p.error}</div>}
            </div>
          ))}
        </div>
      )}

      {!online ? <Empty icon={<ClipboardList size={44} />} title="Offline">Order history appears when you are back online.</Empty>
        : isLoading ? <div className="p-6 text-center text-sm text-ink-400">Loading…</div>
        : !data.length ? <Empty icon={<ClipboardList size={44} />} title={todayOnly ? 'Nothing created today' : 'No orders yet'} />
        : (
          <div className="mt-3 divide-y divide-ink-100 bg-white">
            {data.map((d: Row) => {
              const [st, cls] = statusOf(d);
              return (
                <button key={d.id} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-ink-50" onClick={() => nav(`/orders/${d.id}`)}>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink-50 text-ink-500"><FileText size={18} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-ink-900">{d.customer?.name ?? 'Walk-in'}</div>
                    <div className="text-xs text-ink-400">{d.doc_no} · {LABEL[d.type]} · {dateFmt(d.doc_date)}</div>
                    {scope === 'day' && <div className="text-xs font-medium text-brand-700">by {d.user?.full_name ?? '—'}</div>}
                  </div>
                  <div className="text-right">
                    <div className="font-semibold tabular-nums">{price(d.total)}</div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${cls}`}>{st}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
    </div>
  );
}

export function OrderView() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { settings, profile, permissions , settingsFor } = useStore();
  const [busy, setBusy] = useState(false);
  const [creditBlock, setCreditBlock] = useState<string | null>(null);

  const { data: d, refetch } = useQuery({
    queryKey: ['doc', id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sales_docs')
        .select('*, customer:customers(*), user:profiles(full_name, username), lines:sales_lines(*, product:products(code, image_url, uom:uoms(code))), allocations:receipt_allocations(amount, receipt:receipts(status, paymode:paymodes(name)))')
        .eq('id', Number(id))
        .single();
      if (error) throw new Error(error.message);
      return data as Row;
    },
  });

  // Shop's total outstanding (invoices - returns - receipts), printed on invoices and returns.
  const { data: credit } = useQuery({
    queryKey: ['credit-status', d?.customer_id, d?.updated_at],
    enabled: !!d?.customer_id,
    queryFn: () => rpc<Row>('customer_credit_status', { p_customer: d!.customer_id, p_new_amount: 0 }),
  });
  const custBal = credit && ['INVOICE', 'RETURN'].includes(d?.type) ? Number(credit.outstanding) : undefined;
  const [preview, setPreview] = useState(false);

  const receiptData = useMemo(() => {
    if (!d) return null;
    const data = invoiceDataFromDoc(d, settingsFor(d.company_id), custBal);
    data.salesman = data.salesman ?? profile?.full_name;
    data.username = data.username ?? profile?.username;
    return data;
  }, [d, settings, profile, custBal]);

  async function print() {
    try { await printReceipt(receiptData!); } catch (e) { toast('err', (e as Error).message); }
  }

  // Auto-print right after a new invoice is created if a printer is paired.
  useEffect(() => {
    if (sp.get('new') && d?.type === 'INVOICE' && localStorage.getItem('amoka.sales.autoprint') === '1') print();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d?.id]);

  if (!d) return <div><TopBar title="Order" back="/orders" /><div className="p-6 text-center text-sm text-ink-400">Loading…</div></div>;
  const [st, cls] = statusOf(d);
  const bal = round2(d.total - d.paid - d.credited);

  /** WhatsApp: share sheet with the PDF attached (pick contact or group). */
  async function share() {
    setBusy(true);
    try {
      const r = await whatsappInvoice(receiptData!);
      if (r === 'fallback') toast('ok', 'PDF downloaded — attach it in WhatsApp (auto-attach needs the HTTPS app address)');
    } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); }
  }
  async function pdf() {
    try { await downloadInvoicePdf(receiptData!); } catch (e) { toast('err', (e as Error).message); }
  }

  async function convert() {
    if (!confirm('Convert this order into an invoice now? Stock will be deducted.')) return;
    setBusy(true);
    try {
      const inv = await rpc<Row>('convert_sales_doc', { p_id: d!.id, p_type: 'INVOICE' });
      toast('ok', `${inv.doc_no} created`);
      qc.invalidateQueries();
      nav(`/orders/${inv.id}?new=1`, { replace: true });
    } catch (e) { const m = (e as Error).message; if (isCreditBlock(m)) setCreditBlock(m); else toast('err', m); } finally { setBusy(false); }
  }

  return (
    <div className="pb-6">
      <TopBar title={d.doc_no} back="/orders" right={<button className="rounded-full p-2 active:bg-white/10" onClick={() => refetch()}><RefreshCw size={18} /></button>} />
      <div className="space-y-3 p-3">
        <div className="card p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-gold-600">{LABEL[d.type]}</div>
              <div className="mt-0.5 text-lg font-semibold text-ink-900">{d.customer?.name ?? 'Walk-in'}</div>
              <div className="text-xs text-ink-400">{dateTimeFmt(d.doc_date)}{d.ref_no ? ` · Ref ${d.ref_no}` : ''}</div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{st}</span>
          </div>
          {d.notes && <p className="mt-2 rounded-xl bg-ink-50 p-2 text-xs text-ink-600">{d.notes}</p>}
        </div>

        <div className="card divide-y divide-ink-100">
          {[...d.lines].sort((a: Row, b: Row) => a.line_no - b.line_no).map((l: Row) => (
            <div key={l.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="truncate font-medium text-ink-900">{l.description}</div>
                <div className="text-xs text-ink-400">{qtyFmt(l.qty)} {l.product?.uom?.code ?? ''} × {price(l.price)}{Number(l.discount) ? ` − ${price(l.discount)}` : ''}</div>
              </div>
              <div className="font-semibold tabular-nums">{price(l.line_total)}</div>
            </div>
          ))}
          <div className="space-y-1 px-4 py-3 text-sm">
            {Number(d.discount) > 0 && <div className="flex justify-between text-ink-500"><span>Discount</span><span>-{price(d.discount)}</span></div>}
            {settings?.show_tax && (
              <>
                <div className="flex justify-between text-ink-500"><span>Subtotal</span><span className="tabular-nums">{price(d.subtotal)}</span></div>
                <div className="flex justify-between text-ink-500"><span>{settings?.tax_name}</span><span className="tabular-nums">{price(d.tax)}</span></div>
              </>
            )}
            <div className="flex justify-between text-base font-semibold"><span>Total</span><span className="tabular-nums">{price(d.total)}</span></div>
            {d.type === 'INVOICE' && (
              <>
                <div className="flex justify-between text-ink-500"><span>Paid</span><span className="tabular-nums">{price(d.paid)}</span></div>
                <div className={`flex justify-between font-semibold ${bal > 0 ? 'text-rose-600' : 'text-emerald-700'}`}><span>Balance</span><span className="tabular-nums">{price(bal)}</span></div>
              </>
            )}
            {d.type === 'RETURN' && (
              <div className="text-xs text-ink-500">Reason: {String(d.return_reason ?? '—').replace('_', ' ').toLowerCase()} · {d.restock ? 'back to stock' : 'written off'}</div>
            )}
          </div>
        </div>

        <OutstandingPanel status={credit} />

        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2 grid grid-cols-3 gap-2">
            <button className="btn-primary" onClick={() => setPreview(true)}><Printer size={17} /> Print</button>
            <button className="btn-secondary" onClick={pdf}><FileDown size={17} /> PDF</button>
            <button className="btn-secondary !text-emerald-700" disabled={busy} onClick={share}><MessageCircle size={17} /> WhatsApp</button>
          </div>
          {d.type === 'ORDER' && d.status === 'OPEN' && permissions.has('sales_invoice') && d.user_id === profile?.id && (
            <button className="btn-gold col-span-2" disabled={busy} onClick={convert}><FileText size={17} /> Convert to invoice</button>
          )}
          {d.type === 'INVOICE' && d.status !== 'VOID' && bal > 0.004 && permissions.has('receipts') && d.customer && (
            <button className="btn-gold col-span-2" onClick={() => nav(`/collect/${d.customer.id}?doc=${d.id}`)}><HandCoins size={17} /> Receive payment · {price(bal)}</button>
          )}
          {d.type === 'INVOICE' && d.status !== 'VOID' && permissions.has('sales_return') && d.customer && (
            <button className="btn-secondary" onClick={() => nav(`/return/${d.customer.id}?invoice=${d.id}`)}><Undo2 size={17} /> Return items</button>
          )}
          {d.customer && (
            <button className="btn-secondary" onClick={() => nav(`/statement/${d.customer.id}`)}><ScrollText size={17} /> Statement</button>
          )}
        </div>
      </div>
      <CreditBlockSheet message={creditBlock} customerId={d.customer?.id} onClose={() => setCreditBlock(null)} />
      <PrintPreview
        html={preview && receiptData ? invoiceHtml(receiptData) : null}
        title={`${LABEL[d.type] ?? 'Document'} ${d.doc_no}`}
        onClose={() => setPreview(false)}
        onPrint={() => printReceipt(receiptData!)}
        onPdf={pdf}
        onWhatsapp={share}
      />
    </div>
  );
}
